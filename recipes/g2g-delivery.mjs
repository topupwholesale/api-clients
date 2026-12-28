// G2G orders without a person: the script takes the webhook of a paid order, buys the top-up or the codes from us
// and reports the delivery to G2G.
// Node.js 20 or newer, no packages. Written from the G2G OpenAPI v2 docs as they stood on 2026-12-25.
//   G2G_KEY=... G2G_SECRET=... G2G_USER=100000 G2G_HOOK_URL=https://shop.example.com/g2g G2G_HOOK_SECRET=... \
//   TWS_KEY=twk_test_... PORT=8080 node g2g-delivery.mjs
// It reads the goods from g2g-goods.json in the same folder:
//   [{ "offer": "G1657548552630BT", "item": "<item_id>", "max_usd": "9.80" },
//    { "offer": "G16704985465TEST", "item": "<item_id>", "max_usd": "0.95",
//      "fields": { "userid": "delivery_info_1", "server": "delivery_info_2" } }]
import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const API = process.env.TWS_API ?? "https://topupwholesale.com/api/v1";
const KEY = process.env.TWS_KEY ?? "";
const G2G = process.env.G2G_API ?? "https://open-api.g2g.com";
// The key, its secret and your user id: account menu, API Integration.
const G2G_KEY = process.env.G2G_KEY;
const G2G_SECRET = process.env.G2G_SECRET;
const G2G_USER = process.env.G2G_USER;
// The callback URL exactly as you typed it there, and its secret token. The address is a part of the signature.
const HOOK_URL = process.env.G2G_HOOK_URL;
const HOOK_SECRET = process.env.G2G_HOOK_SECRET;
if (!KEY || !G2G_KEY || !G2G_SECRET || !G2G_USER || !HOOK_URL || !HOOK_SECRET) {
  console.error("Set TWS_KEY, G2G_KEY, G2G_SECRET, G2G_USER, G2G_HOOK_URL and G2G_HOOK_SECRET. The top of this file shows how.");
  process.exit(1);
}
// With a test key nothing is sent to G2G: the script prints what it would send. G2G has no test orders,
// and a test code must not reach a real buyer.
const TEST = KEY.startsWith("twk_test_");
const EVERY = Number(process.env.G2G_EVERY ?? 5) * 1000;
const HOUR = 3600_000;

// Both sides count requests. After an answer 429 the script asks nobody until this moment.
let quiet = 0;
const busy = (res) => {
  if (res.status === 429) quiet = Date.now() + (Number(res.headers.get("retry-after")) || 30) * 1000;
  return res.status === 429 || res.status >= 500;
};

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const hmac = (secret, text) => createHmac("sha256", secret).update(text).digest("hex");

// The request is signed by the path, the key, your user id and the time, as the table of headers and the code samples
// in the G2G docs say. The number printed next to those samples is made from the path alone, so do not compare with it.
// One call to G2G. Throws when there is no answer or G2G asks to wait, returns { ok, status, data, message } otherwise.
async function g2g(method, path, body) {
  const at = String(Date.now()); // milliseconds, G2G takes a request for 5 minutes
  const res = await fetch(G2G + path, {
    method,
    headers: {
      "g2g-api-key": G2G_KEY,
      "g2g-userid": G2G_USER,
      "g2g-timestamp": at,
      "g2g-signature": hmac(G2G_SECRET, path + G2G_KEY + G2G_USER + at),
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (busy(res)) throw new Error(`G2G ${path}: HTTP ${res.status}`);
  const answer = await res.json().catch(() => ({}));
  return { ok: res.status === 200 && answer.code === 20000001, status: res.status, data: answer.payload ?? {}, message: answer.message ?? "" };
}

// One call to our API, by the same rule.
async function tws(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (busy(res)) throw new Error(`${path}: HTTP ${res.status}`);
  return { status: res.status, data: await res.json() };
}

// Deliveries in work, by the delivery id of G2G. They are saved to a file, so a restart loses nothing.
// A test run has its own file: test codes must never go to a buyer after you switch to the live key.
const FILE = TEST ? "g2g-test.json" : "g2g.json";
const jobs = new Map(existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : []);
// The file holds player ids and bought codes: only its owner can read it. Written whole and then renamed, so a crash never leaves half a file.
const save = () => {
  writeFileSync(`${FILE}.tmp`, JSON.stringify([...jobs]), { mode: 0o600 });
  renameSync(`${FILE}.tmp`, FILE);
};
// One line about a delivery, printed when it changes and not on every turn.
function say(id, job, text) {
  if (job.note === text) return;
  job.note = text;
  console.log(`${job.order} ${id}: ${text}`);
}
// The script is done with this delivery and leaves it to you. What it has already ordered from us is named by number.
function stop(id, job, text) {
  job.stop = Date.now();
  const ours = job.parts.filter((part) => part.number).map((part) => part.number);
  say(id, job, `${text.replace(/\.$/, "")}. The script leaves this order to you${ours.length ? `. Our orders for it: ${ours.join(", ")}` : ""}`);
}

// What you sell. Before the start every pair is checked against both sides, so a mistake shows before the first order.
const goods = new Map();
async function prepare() {
  const file = process.env.G2G_GOODS ?? "g2g-goods.json";
  for (const good of JSON.parse(readFileSync(file, "utf8"))) {
    const found = await tws("GET", `/items/${good.item}`);
    // The key or the plan can be the reason too, and our answer names it.
    if (found.status !== 200) throw new Error(`${good.offer}: ${found.status === 404 ? `there is no item ${good.item}` : found.data.error?.message ?? `HTTP ${found.status}`}`);
    const item = found.data;
    const name = `${good.offer}: ${item.product_name}, ${item.name}`;
    if (item.min_quantity > 1) throw new Error(`${name} is sold from ${item.min_quantity} pieces, and a G2G buyer may order one`);
    const offer = await g2g("GET", `/v2/offers/${good.offer}`);
    if (!offer.ok) throw new Error(`${good.offer}: G2G does not show this offer. HTTP ${offer.status} ${offer.message}`);
    if (item.delivery_type === "direct") {
      if (!offer.data.delivery_type?.includes("direct_top_up")) throw new Error(`${name} is a top-up, and the offer is not`);
      for (const field of item.fields) {
        // The buyer's password is asked for only in a manual top-up, and G2G has separate rules for it.
        if (field.type === "password") throw new Error(`${name} needs the buyer's password. Sell it by hand`);
        if (!good.fields?.[field.key]) throw new Error(`${name}: add "${field.key}" (${field.label}) to fields`);
        if (field.options_url) field.options = (await (await fetch(field.options_url, { signal: AbortSignal.timeout(30_000) })).json()).options;
      }
      good.columns = null;
    } else if (item.delivery_type === "code" && !item.fields.length) {
      if (!offer.data.delivery_type?.includes("instant_inventory")) throw new Error(`${name} is a code, and the offer is not`);
      // What G2G wants in one code, for example "Serial Code,Expiry".
      good.columns = (offer.data.code_label || "Code").split(",").map((label) => label.trim());
    } else throw new Error(`${name} is delivered as ${item.delivery_type}. The script sells top-ups by player id and codes`);
    goods.set(good.offer, { ...good, name, each: good.columns ? item.max_quantity : 1, ask: item.fields });
  }
  if (!goods.size) throw new Error(`${file} has no goods`);
}

// The signature covers the address, your user id and the time. It does not cover the body, so the body is a hint:
// the script asks G2G itself about the offer, the quantity and the state of the delivery before it buys.
function isG2G(headers) {
  const at = String(headers["g2g-timestamp"] ?? "");
  // G2G repeats an event for up to 48 hours, and its docs do not say whether a repeat gets a new time.
  if (!/^\d{13}$/.test(at) || Math.abs(Date.now() - Number(at)) > 48 * HOUR) return false;
  const want = Buffer.from(hmac(HOOK_SECRET, HOOK_URL + G2G_USER + at));
  const got = Buffer.from(String(headers["g2g-signature"] ?? "").trim());
  return got.length === want.length && timingSafeEqual(got, want);
}

const GOOD_ID = /^[\w-]{1,24}$/;
function accept(event) {
  if (event.event_type !== "order.api_delivery") return;
  const { order_id: order, offer_id: offer, delivery_summary: summary } = event.payload ?? {};
  const id = summary?.delivery_id;
  if (!GOOD_ID.test(order ?? "") || !GOOD_ID.test(id ?? "")) return console.log("skipped an event without an order or a delivery");
  // The same event may come twice, and the first one counts: a repeat cannot change the player id.
  if (jobs.has(id)) return;
  if (!goods.has(offer)) return console.log(`${order} ${id}: skipped, offer ${offer} is not in the goods`);
  const asked = {};
  for (const row of summary.delivery_method_list ?? []) asked[row.attribute_key] = String(row.value || row.attribute_value || "").trim();
  jobs.set(id, { order, offer, asked, at: Date.now(), parts: [], tried: 0, sent: 0, stop: 0, note: "" });
  save();
}

// What the buyer typed on G2G, under the names our item uses. A string says what is wrong.
function fieldsOf(good, asked) {
  const fields = {};
  for (const { key, label, options } of good.ask) {
    const typed = asked[good.fields[key]] ?? "";
    if (!typed) return `the buyer left ${label} empty`;
    // A list on G2G shows words and our list takes values, so they are matched by the words. values in the goods file translates the rest.
    const word = good.values?.[key]?.[typed] ?? typed;
    const same = (text) => String(text).toLowerCase() === word.toLowerCase();
    const option = options?.find((one) => same(one.value) || same(one.label));
    if (options && !option) return `${label}: our list has no "${typed}". Add it to values`;
    fields[key] = option ? option.value : word;
  }
  return fields;
}

// One code as the offer wants it: the code, then the PIN, the serial number or the date, separated by commas.
function contentOf(columns, code) {
  const row = columns.map((label, i) => {
    if (i === 0) return code.value;
    if (/pin/i.test(label)) return code.pin;
    if (/expir|valid/i.test(label)) return code.expires && new Date(code.expires).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
    return /serial/i.test(label) ? code.serial : null;
  });
  return row.every(Boolean) ? row.join(",") : null;
}

async function handle(id, job) {
  const good = goods.get(job.offer);
  if (!good) return say(id, job, `waits, offer ${job.offer} is not in the goods any more`);
  const path = `/v2/orders/${job.order}/delivery`;
  const seen = await g2g("GET", `${path}/${id}`);
  if (!seen.ok) return seen.status === 404 ? stop(id, job, "G2G does not know this delivery") : say(id, job, `G2G answers HTTP ${seen.status} ${seen.message}`);
  const { offer_id: offer, delivery_summary: now } = seen.data;
  const status = String(now?.delivery_status ?? "").replaceAll(" ", "_"); // the docs write both "in progress" and "in_progress"
  const open = status === "pending" || status === "in_progress";

  if (status === "delivered") {
    job.stop = Date.now();
    return say(id, job, job.tried ? "delivered" : "already delivered, not by the script");
  }
  if (!open) return stop(id, job, `G2G says ${status}${now.delivery_issues?.length ? `: ${now.delivery_issues.join("; ")}` : ""}`);
  if (job.sent) {
    if (Date.now() - job.sent > HOUR / 2) stop(id, job, "the delivery is sent, but G2G still shows it in work");
    return;
  }
  if (offer !== job.offer) return stop(id, job, "the event and G2G name different offers");
  // A replacement is a second code for the same money. Whether the buyer is right, a person decides.
  if (now.delivery_mode === "replacement") return stop(id, job, `the buyer asks for a replacement, case ${now.case_id}`);
  const quantity = now.requested_qty - now.delivered_qty;
  if (!(quantity >= 1 && quantity <= 100)) return stop(id, job, `quantity ${quantity}: one delivery takes from 1 to 100`);

  const fields = good.columns ? undefined : fieldsOf(good, job.asked);
  if (typeof fields === "string") return stop(id, job, fields);
  // A top-up is one order for each piece. Codes go in one order, as many as the item allows.
  if (!job.parts.length) for (let left = quantity; left > 0; left -= good.each) job.parts.push({ count: Math.min(left, good.each), order: null, number: null, done: null });

  for (const [n, part] of job.parts.entries()) {
    if (part.done) continue;
    let ours;
    if (!part.order) {
      // G2G counts an order delivered later than an hour as late, and a code delivery has its own deadline.
      if (Date.now() - job.at > HOUR || (now.expired_at && Date.now() > now.expired_at)) return stop(id, job, `not bought in time${job.note ? `, last answer: ${job.note}` : ""}`);
      // The reference is made from the G2G delivery. One delivery never buys twice, even if the script restarts
      // halfway: a repeat returns the first order.
      const made = await tws("POST", "/orders", {
        item_id: good.item,
        quantity: part.count,
        reference: `g2g-${job.order}-${id}-${n + 1}`,
        ...(fields ? { fields } : {}),
        ...(good.max_usd ? { max_unit_price_usd: good.max_usd } : {}),
      });
      if (made.status !== 200 && made.status !== 201) {
        const code = made.data.error?.code;
        // The buyer typed something our item does not take: a repeat will not help.
        if (code === "bad_fields" || code === "reference_used" || code === "item_not_found") return stop(id, job, `not bought, ${code} ${JSON.stringify(made.data.error.fields ?? "")}`);
        // Refused and not charged: the price is above your cap, the item sold out, the balance is empty. The next turn asks again.
        return say(id, job, `not bought, ${code}`);
      }
      ours = made.data;
      part.order = ours.id;
      part.number = ours.number;
      save();
    } else {
      const fresh = await tws("GET", `/orders/${part.order}`);
      if (fresh.status !== 200) return;
      ours = fresh.data;
    }
    if (ours.status === "refunded" || (ours.status === "completed" && good.columns && ours.delivery?.length !== part.count)) {
      // We did not fulfil the order in full, and the money for what is missing is back on your balance.
      return stop(id, job, `our order ${ours.number} is not fulfilled: ${ours.error ?? "partly refunded"}`);
    }
    if (ours.status !== "completed") continue; // processing: look again on the next turn
    part.done = { codes: good.columns ? ours.delivery : null };
    save();
  }
  if (!job.parts.every((part) => part.done)) return;

  // The answer to the last request was lost: G2G may still be working on it, so give it a minute before a repeat.
  if (Date.now() - job.tried < 60_000) return;
  let method = "PATCH", to = `${path}/${id}`, body = { delivered_qty: now.requested_qty, delivered_at: Date.now(), reference_id: `tws-${job.parts.map((part) => part.number).join("-")}`.slice(0, 60) };
  if (good.columns) {
    const codes = job.parts.flatMap((part) => part.done.codes.map((code, i) => ({ content: contentOf(good.columns, code), content_type: "text/plain", reference_id: `tws-${part.number}-${i + 1}` })));
    if (codes.some((code) => !code.content)) return stop(id, job, `the offer wants "${good.columns.join(", ")}", and our code does not have all of it`);
    [method, to, body] = ["POST", path, { delivery_id: id, codes }];
  }
  if (TEST) {
    job.stop = Date.now();
    return say(id, job, `test key, nothing is sent. The request would be ${method} ${to} ${JSON.stringify(body)}`);
  }
  job.tried = Date.now();
  save();
  const res = await g2g(method, to, body);
  if (!res.ok) return stop(id, job, `G2G refused the delivery, HTTP ${res.status} ${res.message}`);
  // This is not the end yet: the next turns ask G2G whether it took the delivery.
  job.sent = Date.now();
  say(id, job, "sent to G2G");
}

async function turn() {
  for (const [id, job] of jobs) {
    if (job.stop) {
      // A finished delivery is kept for a week, so a late repeat of its event does not start it again.
      if (Date.now() - job.stop > 7 * 24 * HOUR) jobs.delete(id);
      continue;
    }
    if (Date.now() < quiet) break;
    if (Date.now() < (job.next ?? 0)) continue;
    try {
      await handle(id, job);
    } catch (error) {
      // No answer from G2G or from our API: the delivery stays for the next turn.
      console.error(`${job.order} ${id}: ${error.message}`);
    }
    // A fresh delivery is looked at on every turn, an old one more and more rarely, up to once a minute.
    job.next = Date.now() + Math.min((Date.now() - job.at) / 10, 60_000);
    save();
  }
}

try {
  await prepare();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

createServer((req, res) => {
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > 200_000) req.destroy();
    else chunks.push(chunk);
  });
  req.on("end", () => {
    if (req.method !== "POST" || !isG2G(req.headers)) return res.writeHead(401).end();
    try {
      accept(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      res.writeHead(200).end();
    } catch (error) {
      // The delivery is not saved: G2G repeats the event in half an hour.
      console.error(error.message);
      res.writeHead(500).end();
    }
  });
}).listen(Number(process.env.PORT ?? 8080), () => console.log(TEST ? "started with a test key, nothing is sent to G2G" : "started"));
for (;;) {
  await turn();
  await sleep(EVERY);
}
