// Automatic delivery for a Shopify store: the script reads the paid orders, buys the top-up or the codes from us,
// emails them to the customer through Shopify and marks the lines as fulfilled.
// Node.js 20 or newer, no packages. Written from the Shopify Admin API docs, version 2026-10, as they stood on 2026-12-25.
//   SHOPIFY_SHOP=your-store SHOPIFY_CLIENT_ID=... SHOPIFY_CLIENT_SECRET=... TWS_KEY=twk_test_... node shopify-delivery.mjs
// The goods are in shopify-goods.json: the SKU of the variant, our item id and, if you wish, the highest price you agree to pay us.
// A top-up also needs fields: our field on the left, the line item property of your product page on the right.
//   [ { "sku": "STEAM-10", "item": "<item_id>", "max_usd": "9.80" },
//     { "sku": "PUBG-60", "item": "<item_id>", "max_usd": "0.95", "fields": { "user_id": "Player ID" } } ]
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const API = process.env.TWS_API ?? "https://topupwholesale.com/api/v1";
const KEY = process.env.TWS_KEY ?? "";
const SHOP = (process.env.SHOPIFY_SHOP ?? "").replace(/\.myshopify\.com$/, "");
const CLIENT_ID = process.env.SHOPIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SHOPIFY_CLIENT_SECRET;
if (!SHOP || !CLIENT_ID || !CLIENT_SECRET || !KEY) {
  console.error("Set SHOPIFY_SHOP, SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET and TWS_KEY. The top of this file shows how.");
  process.exit(1);
}
const SHOPIFY = process.env.SHOPIFY_API ?? `https://${SHOP}.myshopify.com`;
const EVERY = Number(process.env.SHOPIFY_EVERY ?? 20) * 1000;
const HOUR = 3600_000;
// With a test key the script serves only the test orders of Shopify, and with a live key only the real ones.
// So a test code never reaches a buyer, and a test order never spends your balance.
const TEST = KEY.startsWith("twk_test_");

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Both sides count requests. After a request to wait the script asks nobody until this moment.
let quiet = 0;
async function call(url, method, headers, body) {
  const res = await fetch(url, {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 429) quiet = Date.now() + (Number(res.headers.get("retry-after")) || 30) * 1000;
  // No answer, a server error or a request to wait: the caller tries again on a later turn.
  if (res.status === 429 || res.status >= 500) throw new Error(`${new URL(url).pathname}: HTTP ${res.status}`);
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const tws = (method, path, body) => call(API + path, method, { Authorization: `Bearer ${KEY}` }, body);

// The app of your own store gets a token for its id and secret. The token lives 24 hours.
let token = { value: "", until: 0 };
async function access() {
  if (Date.now() < token.until) return token.value;
  const { status, data } = await call(`${SHOPIFY}/admin/oauth/access_token`, "POST", {}, { grant_type: "client_credentials", client_id: CLIENT_ID, client_secret: CLIENT_SECRET });
  if (status !== 200 || !data.access_token) throw new Error(`Shopify gave no token, HTTP ${status} ${data.error_description ?? data.error ?? ""}`);
  const scopes = String(data.scope).split(",").map((scope) => scope.trim());
  const missing = ["write_orders", "write_merchant_managed_fulfillment_orders"].filter((scope) => !scopes.includes(scope));
  if (missing.length) throw new Error(`the app has no scope ${missing.join(", ")}. Add it to the app and approve it in the store`);
  token = { value: data.access_token, until: Date.now() + (data.expires_in - 600) * 1000 };
  return token.value;
}
async function shopify(query, variables) {
  const { status, data } = await call(`${SHOPIFY}/admin/api/2026-10/graphql.json`, "POST", { "X-Shopify-Access-Token": await access() }, { query, variables });
  if (status === 401) token.until = 0;
  // GraphQL answers 200 even when it refuses, so the errors are in the body.
  if (data.errors || !data.data) {
    const errors = Array.isArray(data.errors) ? data.errors : [{ message: JSON.stringify(data.errors ?? "") }];
    if (errors.some((error) => error.extensions?.code === "THROTTLED")) quiet = Date.now() + 5000;
    throw new Error(`Shopify: HTTP ${status} ${errors.map((error) => error.message).join("; ")}`);
  }
  return data.data;
}

const LIST = `query Paid($after: String, $filter: String!) {
  orders(first: 50, after: $after, sortKey: CREATED_AT, query: $filter) {
    nodes { id name test }
    pageInfo { hasNextPage endCursor }
  }
}`;
const ONE = `query One($id: ID!) {
  order(id: $id) {
    name test createdAt cancelledAt displayFinancialStatus customerLocale
    risk { recommendation assessments { riskLevel } }
    fulfillmentOrders(first: 10) {
      nodes {
        id status
        lineItems(first: 50) { nodes { id remainingQuantity lineItem { id sku customAttributes { key value } } } }
      }
    }
  }
}`;
const EMAIL = `mutation Email($id: ID!, $email: EmailInput) {
  orderInvoiceSend(id: $id, email: $email) { order { id } userErrors { message } }
}`;
const FULFILL = `mutation Fulfill($fulfillment: FulfillmentInput!) {
  fulfillmentCreate(fulfillment: $fulfillment) { fulfillment { id status } userErrors { message } }
}`;

// Shopify orders in work, by order id. They are saved to a file, so a restart loses nothing.
const FILE = TEST ? "shopify-test.json" : "shopify.json";
const orders = new Map(existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : []);
// The file holds bought codes: only its owner can read it. Written whole and then renamed, so a crash never leaves half a file.
const save = () => {
  writeFileSync(`${FILE}.tmp`, JSON.stringify([...orders]), { mode: 0o600 });
  renameSync(`${FILE}.tmp`, FILE);
};

// One line about an order, printed when it changes and not on every turn.
function say(entry, text) {
  if (entry.note === text) return;
  entry.note = text;
  console.log(`${entry.name}: ${text}`);
}
// The script is done with this order and leaves it to you. What it has already ordered from us is named by number.
function stop(entry, text) {
  entry.stop = Date.now();
  const ours = Object.values(entry.parts).filter((part) => part.number).map((part) => part.number);
  say(entry, `${text.replace(/\.$/, "")}. The script leaves this order to you${ours.length ? `. Our orders for it: ${ours.join(", ")}` : ""}`);
}

// What you sell. Before the start every item is checked, so a mistake shows before the first order.
const goods = new Map();
async function prepare() {
  const file = process.env.SHOPIFY_GOODS ?? "shopify-goods.json";
  for (const good of JSON.parse(readFileSync(file, "utf8"))) {
    const { status, data: item } = await tws("GET", `/items/${good.item}`);
    // The key or the plan can be the reason too, and our answer names it.
    if (status !== 200) throw new Error(`${good.sku}: ${status === 404 ? `there is no item ${good.item}` : item.error?.message ?? `HTTP ${status}`}`);
    const name = `${good.sku}: ${item.product_name}, ${item.name}`;
    if (item.min_quantity > 1) throw new Error(`${name} is sold from ${item.min_quantity} pieces, and a buyer may order one`);
    if (item.delivery_type !== "code" && item.delivery_type !== "direct") throw new Error(`${name} is delivered as ${item.delivery_type}. The script sells top-ups by player id and codes`);
    for (const field of item.fields) {
      // A password in a line item property would stay in the order for all your staff to read.
      if (field.type === "password") throw new Error(`${name} needs the buyer's password. Sell it by hand`);
      if (!good.fields?.[field.key]) throw new Error(`${name}: add "${field.key}" (${field.label}) to fields`);
      if (field.options_url) field.options = (await (await fetch(field.options_url, { signal: AbortSignal.timeout(30_000) })).json()).options;
    }
    // A top-up is one order for each piece. Codes go in one order, as many as the item allows.
    goods.set(String(good.sku), { ...good, each: item.delivery_type === "code" && !item.fields.length ? item.max_quantity : 1, ask: item.fields, codes: item.delivery_type === "code" });
  }
  if (!goods.size) throw new Error(`${file} has no goods`);
  await access();
}

// What the buyer typed on the product page, under the names our item uses. A string says what is wrong.
function fieldsOf(good, typed) {
  const fields = {};
  for (const { key, label, options } of good.ask) {
    const word = String(typed.find((one) => one.key === good.fields[key])?.value ?? "").trim();
    if (!word) return `the order has no "${good.fields[key]}"`;
    // A list on your page shows words and our list takes values, so they are matched by the words.
    const same = (text) => String(text).toLowerCase() === word.toLowerCase();
    const option = options?.find((one) => same(one.value) || same(one.label));
    if (options && !option) return `${label}: our list has no "${word}"`;
    fields[key] = option ? option.value : word;
  }
  return fields;
}

async function handle(id, entry) {
  const { order } = await shopify(ONE, { id });
  if (!order) return stop(entry, "Shopify does not show this order any more");
  const open = order.fulfillmentOrders.nodes.filter((one) => one.status === "OPEN");
  // Our lines by fulfillment order. Lines with other SKUs, such as a T-shirt, stay for you.
  const mine = open.flatMap((one) => one.lineItems.nodes.filter((line) => line.remainingQuantity > 0 && goods.has(String(line.lineItem.sku))).map((line) => ({ box: one.id, line })));

  if (order.cancelledAt) return stop(entry, "the order is cancelled");
  if (order.displayFinancialStatus !== "PAID") return stop(entry, `the order is ${String(order.displayFinancialStatus).toLowerCase().replaceAll("_", " ")}`);
  if (!mine.length) {
    // A hold or a schedule may be lifted later. Everything else means there is nothing left for the script.
    if (entry.mailed) {
      entry.stop = Date.now();
      return say(entry, "delivered");
    }
    if (order.fulfillmentOrders.nodes.some((one) => one.status === "ON_HOLD" || one.status === "SCHEDULED")) return say(entry, "waits, the order is on hold in Shopify");
    return Object.keys(entry.parts).length ? stop(entry, "fulfilled by hand before the script finished") : void (entry.stop = Date.now());
  }
  // A code cannot be taken back, so an order that Shopify calls suspicious waits for a person. The verdict may come
  // a little later than the order, so a fresh order without one waits up to two minutes.
  const levels = order.risk.assessments.map((one) => one.riskLevel);
  if (levels.includes("PENDING") || (!levels.length && Date.now() - new Date(order.createdAt) < 2 * 60_000)) return;
  if (order.risk.recommendation === "CANCEL" || order.risk.recommendation === "INVESTIGATE") return stop(entry, `Shopify advises to ${order.risk.recommendation === "CANCEL" ? "cancel" : "investigate"} this order`);

  // Shopify may split one line between two warehouses, so the pieces are counted by the line of the order.
  const lines = new Map();
  for (const { line } of mine) {
    const seen = lines.get(line.lineItem.id);
    if (seen) seen.need += line.remainingQuantity;
    else lines.set(line.lineItem.id, { ...line.lineItem, need: line.remainingQuantity });
  }
  // What the order needs is written down once. If someone changes it while the script works, a person takes over.
  const need = JSON.stringify([...lines.values()].map((line) => [line.id, line.need]).sort());
  entry.need ??= need;
  if (!entry.mailed && entry.need !== need) return stop(entry, "the order has changed while the script was working");

  // First everything is checked, then bought: a missing player id must not leave half of the order paid.
  const wanted = [];
  for (const line of lines.values()) {
    const good = goods.get(String(line.sku));
    const fields = good.ask.length ? fieldsOf(good, line.customAttributes) : undefined;
    if (typeof fields === "string") return stop(entry, `${good.sku}: ${fields}`);
    for (let done = 0, n = 1; done < line.need; done += good.each, n++) wanted.push({ good, fields, name: `${line.id.split("/").pop()}-${n}`, count: Math.min(good.each, line.need - done) });
  }

  const russian = String(order.customerLocale).toLowerCase().startsWith("ru");
  for (const { good, fields, name, count } of wanted) {
    const part = (entry.parts[name] ??= { order: null, number: null, text: null });
    if (part.text) continue;
    let ours;
    if (!part.order) {
      if (Date.now() < entry.again) return;
      // The reference is made from the Shopify order and its line. One order never buys twice, even if the script
      // restarts halfway: a repeat returns the first order.
      const made = await tws("POST", "/orders", {
        item_id: good.item,
        quantity: count,
        reference: `sh-${id.split("/").pop()}-${name}`,
        ...(fields ? { fields } : {}),
        ...(good.max_usd ? { max_unit_price_usd: good.max_usd } : {}),
      });
      if (made.status !== 200 && made.status !== 201) {
        const code = made.data.error?.code;
        // The buyer typed something our item does not take: a repeat will not help.
        if (code === "bad_fields" || code === "reference_used" || code === "item_not_found") return stop(entry, `${good.sku}: not bought, ${code} ${JSON.stringify(made.data.error.fields ?? "")}`);
        // Refused and not charged: the price is above your cap, the item sold out, the balance is empty. Ask again in a minute.
        entry.again = Date.now() + 60_000;
        return say(entry, `${good.sku}: not bought, ${code}`);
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
    if (ours.status === "refunded" || (ours.status === "completed" && good.codes && ours.delivery?.length !== count)) {
      // We did not fulfil the order in full, and the money for what is missing is back on your balance.
      return stop(entry, `${good.sku}: our order ${ours.number} is not fulfilled: ${ours.error ?? "partly refunded"}`);
    }
    if (ours.status !== "completed") continue; // processing: look again on the next turn
    // customer_text is a ready message: the item, the codes with the activation steps or what was credited.
    const text = ours.customer_text ?? { en: `${ours.item_name}: done`, ru: `${ours.item_name}: готово` };
    part.text = russian ? text.ru : text.en;
    save();
  }
  if (!wanted.every(({ name }) => entry.parts[name]?.text)) return;

  // The answer to the last request was lost: Shopify may still be working on it, so give it a minute before a repeat.
  if (Date.now() - entry.tried < 60_000) return;
  if (!entry.mailed) {
    entry.tried = Date.now();
    save();
    // Without "to" Shopify writes to the email of the order. If this answer is lost, the buyer may get the same message twice.
    const { orderInvoiceSend: res } = await shopify(EMAIL, { id, email: { subject: `${russian ? "Ваш заказ" : "Your order"} ${order.name}`, customMessage: wanted.map(({ name }) => entry.parts[name].text).join("\n\n") } });
    if (res.userErrors.length) return stop(entry, `Shopify did not send the email: ${res.userErrors.map((one) => one.message).join("; ")}`);
    entry.mailed = Date.now();
    save();
    say(entry, "the email is sent");
  }
  entry.tried = Date.now();
  save();
  // Only our lines are fulfilled. The email has already gone, so Shopify does not send one more.
  const boxes = [...new Set(mine.map(({ box }) => box))].map((box) => ({
    fulfillmentOrderId: box,
    fulfillmentOrderLineItems: mine.filter((one) => one.box === box).map(({ line }) => ({ id: line.id, quantity: line.remainingQuantity })),
  }));
  for (const box of boxes) {
    const { fulfillmentCreate: res } = await shopify(FULFILL, { fulfillment: { notifyCustomer: false, lineItemsByFulfillmentOrder: [box] } });
    if (res.userErrors.length) return stop(entry, `the email is sent, but Shopify did not mark the order: ${res.userErrors.map((one) => one.message).join("; ")}`);
  }
  entry.stop = Date.now();
  say(entry, "delivered");
}

async function turn() {
  const since = new Date(Date.now() - 72 * HOUR).toISOString();
  for (let after = null; ; ) {
    const { orders: page } = await shopify(LIST, { after, filter: `financial_status:paid (fulfillment_status:unfulfilled OR fulfillment_status:partial) status:open${TEST ? " test:true" : ""} created_at:>='${since}'` });
    for (const { id, name, test } of page.nodes) if (test === TEST && !orders.has(id)) orders.set(id, { name, parts: {}, tried: 0, mailed: 0, again: 0, stop: 0, note: "" });
    if (!page.pageInfo.hasNextPage) break;
    after = page.pageInfo.endCursor;
  }
  for (const [id, entry] of orders) {
    if (entry.stop) {
      // A finished order is kept for a week: until then it can still be in the list above.
      if (Date.now() - entry.stop > 7 * 24 * HOUR) orders.delete(id);
      continue;
    }
    if (Date.now() < quiet) break;
    try {
      await handle(id, entry);
    } catch (error) {
      // No answer from Shopify or from our API: the order stays for the next turn.
      console.error(`${entry.name}: ${error.message}`);
    }
    save();
  }
  save();
}

try {
  await prepare();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
console.log(TEST ? "started with a test key, only the test orders of Shopify are served" : "started");
for (;;) {
  try {
    if (Date.now() >= quiet) await turn();
  } catch (error) {
    console.error(error.message);
  }
  await sleep(EVERY);
}
