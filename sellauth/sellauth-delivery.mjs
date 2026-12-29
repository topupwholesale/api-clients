// Dynamic delivery for a SellAuth store: SellAuth asks this server for the goods when an invoice is paid, the server buys them
// from us and answers with the codes. Node.js 20 or newer, no packages.
// Written from docs.sellauth.com, pages Dynamic Delivery and How Delivery Works, as they stood on 2026-12-29.
//   SELLAUTH_SECRET=... TWS_KEY=twk_test_... SELLAUTH_TEST_EMAIL=you@example.com node sellauth-delivery.mjs
// It listens on port 8080 (PORT changes it). Put nginx or Caddy with https in front and give SellAuth that address.
// The goods are in sellauth-goods.json: the variant of your product (or "product" instead of "variant"), our item id and, if you
// wish, the highest price you agree to pay us. A top-up also needs fields: our field on the left, your custom field on the right.
//   [ { "variant": 45, "item": "<item_id>", "max_usd": "9.80" },
//     { "variant": 46, "item": "<item_id>", "max_usd": "0.95", "fields": { "userid": "Player ID" } } ]
// ALERT_URL is optional: a Discord webhook. What needs you is written there, without codes and player ids.
import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const env = process.env;
const API = env.TWS_API ?? "https://topupwholesale.com/api/v1";
const KEY = env.TWS_KEY ?? "";
const TEST = KEY.startsWith("twk_test_");
const missing = ["SELLAUTH_SECRET", "TWS_KEY", ...(TEST ? ["SELLAUTH_TEST_EMAIL"] : [])].filter((name) => !env[name]);
if (missing.length) {
  console.error(`Set ${missing.join(", ")}. The top of this file shows how.`);
  process.exit(1);
}
// SellAuth waits ten seconds for an answer and asks three times in all, five seconds apart.
const LIMIT = 8500;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** A failure that a repeat can cure: SellAuth gets 503 and asks again. */
class Later extends Error {}
/** A failure that needs the seller. The customer sees `shown`, the seller sees the message. */
class Stop extends Error {
  constructor(message, shown = "The store is checking this item and will write to you.") {
    super(message);
    this.shown = shown;
  }
}

async function tws(method, path, body, ms = 5000) {
  let res;
  try {
    res = await fetch(API + path, {
      method, signal: AbortSignal.timeout(ms),
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Later("our API did not respond");
  }
  if (res.status === 429 || res.status >= 500) throw new Later(`our API: HTTP ${res.status}`);
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

function tell(text) {
  console.log(text);
  if (env.ALERT_URL) {
    fetch(env.ALERT_URL, { method: "POST", signal: AbortSignal.timeout(10_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: text.slice(0, 1900) }) })
      .catch(() => console.error("the alert was not sent"));
  }
}

// What you sell. Every item is checked before the start, so a mistake shows before the first order.
const goods = [];
async function prepare() {
  const file = env.SELLAUTH_GOODS ?? "sellauth-goods.json";
  for (const good of JSON.parse(readFileSync(file, "utf8"))) {
    const mark = good.variant ? `variant ${good.variant}` : `product ${good.product}`;
    if (!good.variant && !good.product) throw new Error(`${file}: a line has neither "variant" nor "product"`);
    const { status, data: item } = await tws("GET", `/items/${good.item}`, undefined, 30_000);
    if (status !== 200) throw new Error(`${mark}: ${status === 404 ? `there is no item ${good.item}` : item.error?.message ?? `HTTP ${status}`}`);
    const name = `${mark}: ${item.product_name}, ${item.name}`;
    if (item.min_quantity > 1) throw new Error(`${name} is sold from ${item.min_quantity} pieces, and a customer may order one`);
    if (item.delivery_type !== "code" && item.delivery_type !== "direct") throw new Error(`${name} is delivered as ${item.delivery_type}. This file sells codes and top-ups by player id`);
    for (const field of item.fields) {
      // The answers to custom fields stay in the invoice, and that is no place for a password.
      if (field.type === "password") throw new Error(`${name} needs the customer's password. Sell it by hand`);
      if (!good.fields?.[field.key]) throw new Error(`${name}: add "${field.key}" (${field.label}) to fields`);
      if (field.options_url) field.options = (await (await fetch(field.options_url, { signal: AbortSignal.timeout(30_000) })).json()).options;
    }
    const codes = item.delivery_type === "code";
    goods.push({ ...good, mark, ask: item.fields, codes, title: `${item.product_name}, ${item.name}`, each: codes && !item.fields.length ? item.max_quantity : 1 });
  }
  if (!goods.length) throw new Error(`${file} has no goods`);
}

// What the customer typed in the custom fields, under the names our item uses.
function fieldsOf(good, typed) {
  const fields = {};
  for (const { key, label, options } of good.ask) {
    const word = String(typed?.[good.fields[key]] ?? "").trim();
    if (!word) throw new Stop(`the invoice has no "${good.fields[key]}"`, `"${good.fields[key]}" is empty in your order. Please write to the store.`);
    const same = (text) => String(text).toLowerCase() === word.toLowerCase();
    const option = options?.find((one) => same(one.value) || same(one.label));
    if (options && !option) throw new Stop(`${label}: our list has no "${word}"`, `"${word}" is not in the list for "${good.fields[key]}". Please write to the store.`);
    fields[key] = option ? option.value : word;
  }
  return fields;
}

// Our orders that were still in work when SellAuth stopped waiting. The file has no codes in it.
const FILE = TEST ? "sellauth-watch-test.json" : "sellauth-watch.json";
const watch = new Map(existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : []);
function save() {
  writeFileSync(`${FILE}.tmp`, JSON.stringify([...watch]), { mode: 0o600 });
  renameSync(`${FILE}.tmp`, FILE);
}

async function buy(invoice, line, until) {
  const good = goods.find((one) => one.variant && String(one.variant) === String(line.variant_id)) ?? goods.find((one) => !one.variant && String(one.product) === String(line.product_id));
  if (!good) throw new Stop(`sellauth-goods.json has no line for product ${line.product_id}, variant ${line.variant_id}`);
  const quantity = Number(line.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) throw new Stop(`the quantity is ${line.quantity}`);
  const fields = good.ask.length ? fieldsOf(good, line.custom_fields) : undefined;

  // One order for each top-up and as many codes in one order as the item allows. The reference is made from the invoice and
  // its line, so a repeat of the request, or Redo Delivery a day later, returns the first order and buys nothing new.
  const parts = [];
  for (let done = 0; done < quantity; done += good.each) parts.push({ reference: `sa-${invoice.id}-${line.id}-${parts.length + 1}`, count: Math.min(good.each, quantity - done) });
  const orders = await Promise.all(parts.map(async ({ reference, count }) => {
    const { status, data } = await tws("POST", "/orders", { item_id: good.item, quantity: count, reference, ...(fields ? { fields } : {}), ...(good.max_usd ? { max_unit_price_usd: good.max_usd } : {}) });
    if (status !== 200 && status !== 201) throw new Stop(`${good.title}: not bought, ${data.error?.code ?? `HTTP ${status}`}. Fix the cause and press Redo Delivery`);
    let order = data;
    while (order.status === "processing" && Date.now() + 1500 < until) {
      await sleep(1500);
      const fresh = await tws("GET", `/orders/${order.id}`).catch(() => null);
      if (fresh?.status === 200) order = fresh.data;
    }
    return { ...order, count };
  }));

  const back = orders.filter((one) => one.status === "refunded" || (one.status === "completed" && good.codes && one.delivery?.length !== one.count));
  if (back.length) throw new Stop(`${good.title}: our order ${back.map((one) => one.number).join(", ")} is not fulfilled, the money for it is back on your balance. Refund the customer or use Set Deliverables. All our orders for this line: ${orders.map((one) => one.number).join(", ")}`);
  const open = orders.filter((one) => one.status !== "completed");
  if (open.length) {
    watch.set(`${invoice.id}-${line.id}`, { ids: open.map((one) => one.id), codes: good.codes, title: good.title, invoice: invoice.id, asked: Date.now() });
    save();
    // A code that is not here yet cannot be handed out. A top-up goes to the game, so the customer is told that it is on its way.
    if (good.codes) throw new Later(`${good.title}: our order ${open.map((one) => one.number).join(", ")} is still in work`);
  } else if (watch.delete(`${invoice.id}-${line.id}`)) save();

  // SellAuth shows every line of the answer as one delivered piece.
  return orders.flatMap((one) => good.codes
    ? one.delivery.map((code) => [code.value, code.pin && `PIN ${code.pin}`, code.expires && `valid until ${code.expires.slice(0, 10)}`].filter(Boolean).join(", "))
    : `${good.title} for ${one.target}: ${one.status === "completed" ? "credited" : "the top-up is on its way"}. Order ${one.number}`);
}

function signed(raw, given) {
  const ours = Buffer.from(createHmac("sha256", env.SELLAUTH_SECRET).update(raw).digest("hex"));
  const theirs = Buffer.from(String(given ?? ""));
  return ours.length === theirs.length && timingSafeEqual(ours, theirs);
}

const server = createServer(async (req, res) => {
  const until = Date.now() + LIMIT;
  const answer = (status, text) => res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(text);
  if (req.method !== "POST") return answer(200, "ok");
  const parts = [];
  let size = 0;
  try {
    for await (const part of req) {
      size += part.length;
      if (size > 1_000_000) return answer(413, "too large");
      parts.push(part);
    }
  } catch {
    return; // the connection broke before the whole request came
  }
  const raw = Buffer.concat(parts);
  if (!signed(raw, req.headers["x-signature"])) return answer(401, "bad signature");
  let body;
  try {
    body = JSON.parse(raw.toString("utf8"));
  } catch {
    return answer(400, "bad request");
  }
  // SellAuth also tells when a subscription ends. A used code cannot be taken back, so there is nothing to do.
  if (body.event !== "INVOICE.ITEM.DELIVER-DYNAMIC") return answer(200, "ok");
  const name = `invoice ${body.id}`;
  try {
    // A test code must not reach a real customer, so a test key serves only the invoices with your own email.
    if (TEST && String(body.email).toLowerCase() !== env.SELLAUTH_TEST_EMAIL.toLowerCase()) throw new Stop("not served: the key is a test one, and the email is not SELLAUTH_TEST_EMAIL");
    const lines = await buy(body, body.item, until);
    console.log(`${name}: delivered`);
    answer(200, lines.join("\n"));
  } catch (error) {
    if (error instanceof Stop) {
      tell(`${name}: ${error.message}`);
      return answer(400, error.shown);
    }
    console.error(`${name}: ${error.message}`);
    answer(503, "try again");
  }
});

// Orders that SellAuth did not wait for: you hear when a code is ready or when a top-up did not go through.
async function look() {
  for (const [id, entry] of watch) {
    // While SellAuth is still repeating its request there is nothing to tell.
    if (Date.now() - entry.asked < Number(env.WATCH_AFTER ?? 60) * 1000) continue;
    try {
      const all = await Promise.all(entry.ids.map((one) => tws("GET", `/orders/${one}`)));
      if (watch.get(id) !== entry || all.some(({ status, data }) => status !== 200 || data.status === "processing")) continue;
      const back = all.filter(({ data }) => data.status === "refunded").map(({ data }) => data.number);
      if (back.length) tell(`invoice ${entry.invoice}: ${entry.title}: our order ${back.join(", ")} is not fulfilled, the money for it is back on your balance. Refund the customer or agree on a replacement`);
      else if (entry.codes) tell(`invoice ${entry.invoice}: ${entry.title}: the code is ready. Press Redo Delivery in the invoice, nothing is bought a second time`);
      else console.log(`invoice ${entry.invoice}: the top-up is credited`);
      watch.delete(id);
      save();
    } catch {
      // Our API did not respond: look again on the next turn.
    }
  }
}

for (;;) {
  try {
    await prepare();
    break;
  } catch (error) {
    console.error(error.message);
    // Our API is busy: wait and check again. Anything else is a mistake in the settings.
    if (!(error instanceof Later)) process.exit(1);
    goods.length = 0;
    await sleep(10_000);
  }
}
const port = Number(env.PORT ?? 8080);
server.listen(port, () => console.log(`started on port ${port}${TEST ? `, with a test key only the invoices of ${env.SELLAUTH_TEST_EMAIL} are served` : ""}`));
for (;;) {
  await sleep(Number(env.WATCH_EVERY ?? 15) * 1000);
  await look();
}
