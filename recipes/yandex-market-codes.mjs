// Codes for Yandex Market orders: the script reads the paid orders of a DBS shop, buys the codes from us
// and hands them to Market, which sends them to the buyer.
// Node.js 20 or newer, no packages. Written from the Market Partner API docs as they stood on 2026-12-23.
//   MARKET_KEY=ACMA:... MARKET_BUSINESS=1234 MARKET_CAMPAIGN=5678 TWS_KEY=twk_test_... MARKET_TEST=1 \
//   MARKET_GOODS='[{"sku":"steam-10-usd","item":"<item_id>","max_usd":"9.80"}]' node yandex-market-codes.mjs
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const API = process.env.TWS_API ?? "https://topupwholesale.com/api/v1";
const KEY = process.env.TWS_KEY ?? "";
const MARKET = process.env.MARKET_API ?? "https://api.partner.market.yandex.ru";
// The Api-Key token from the seller account: Settings, API and modules. It needs the access
// "inventory-and-order-processing". The business and campaign ids are on the same page.
const MARKET_KEY = process.env.MARKET_KEY;
const BUSINESS = process.env.MARKET_BUSINESS;
const CAMPAIGN = process.env.MARKET_CAMPAIGN;
// MARKET_TEST=1: only the test orders that you make in the seller account (API and modules, Test order).
const TEST = process.env.MARKET_TEST === "1";
const EVERY = Number(process.env.MARKET_EVERY ?? 20) * 1000;

// What the shop sells: your SKU on Market, our item id and, if you wish, the highest price you agree to pay us.
// Item ids are the first column of prices.csv, which pricelist.mjs writes. Only items delivered as a code fit.
// slip is the activation steps for the buyer. Without it the script takes the steps we keep for the product.
const GOODS = new Map(JSON.parse(process.env.MARKET_GOODS ?? "[]").map((good) => [String(good.sku), good]));
if (!MARKET_KEY || !BUSINESS || !CAMPAIGN || !KEY || !GOODS.size) {
  console.error("Set MARKET_KEY, MARKET_BUSINESS, MARKET_CAMPAIGN, TWS_KEY and MARKET_GOODS. The fourth line of this file shows how.");
  process.exit(1);
}
// A test key gives test codes and a live key spends the balance, so the key and the kind of orders must match.
if (KEY.startsWith("twk_test_") !== TEST) {
  console.error(TEST ? "MARKET_TEST=1 needs a test key: a test order of Market must not spend your balance." : "A test key gives test codes. Set MARKET_TEST=1 to try the script on test orders of Market, or use a live key.");
  process.exit(1);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// One call to Market. Throws when there is no answer or Market asks to wait, returns { status, data } otherwise.
// Market allows four requests at a time and answers 420 above that. This script sends them one by one.
async function market(method, path, body) {
  const res = await fetch(MARKET + path, {
    method,
    headers: { "Api-Key": MARKET_KEY, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 420 || res.status >= 500) throw new Error(`Market ${path}: HTTP ${res.status}`);
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

// One call to our API, by the same rule.
async function tws(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 429 || res.status >= 500) throw new Error(`${path}: HTTP ${res.status}`);
  return { status: res.status, data: await res.json() };
}

// Market orders in work, by order id. They are saved to a file, so a restart loses nothing.
const FILE = "market.json";
const orders = new Map(existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : []);
// The file holds bought codes: only its owner can read it. Written whole and then renamed, so a crash never leaves half a file.
const save = () => {
  writeFileSync(`${FILE}.tmp`, JSON.stringify([...orders]), { mode: 0o600 });
  renameSync(`${FILE}.tmp`, FILE);
};

// One line about an order, printed when it changes and not on every turn.
function say(id, entry, text) {
  if (entry.note === text) return;
  entry.note = text;
  console.log(`${id}: ${text}`);
}

// Market shows the slip to the buyer next to the code. It takes a few HTML tags, <p> among them.
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
async function prepare() {
  for (const good of GOODS.values()) {
    const item = await tws("GET", `/items/${good.item}`);
    // The key or the plan can be the reason too, and our answer names it.
    if (item.status !== 200) throw new Error(`${good.sku}: ${item.status === 404 ? `there is no item ${good.item}` : item.data.error?.message ?? `HTTP ${item.status}`}`);
    if (item.data.delivery_type !== "code") throw new Error(`${good.sku}: ${item.data.product_name}, ${item.data.name} is not delivered as a code`);
    if (!good.slip) {
      const product = await tws("GET", `/products/${item.data.product_id}`);
      good.slip = `<p>${escape(product.data.redeem?.ru ?? "Введите код в сервисе, для которого он куплен.")}</p>`;
    }
  }
}

// All paid orders of the shop that wait for the seller. Market gives 50 on a page.
async function waiting() {
  const found = [];
  for (let page = ""; ; ) {
    const res = await market("POST", `/v1/businesses/${BUSINESS}/orders?limit=50${page && `&pageToken=${encodeURIComponent(page)}`}`, {
      campaignIds: [Number(CAMPAIGN)],
      statuses: ["PROCESSING"],
      fake: TEST, // without it Market leaves the test orders out
    });
    if (res.status !== 200) throw new Error(`Market orders: HTTP ${res.status} ${JSON.stringify(res.data.errors ?? "")}`);
    found.push(...(res.data.orders ?? []));
    page = res.data.paging?.nextPageToken ?? "";
    if (!page) return found;
  }
}

async function handle(order) {
  const id = String(order.orderId);
  const kind = order.delivery?.type;
  const way = order.delivery?.digitalGoods?.type ?? "EMAIL";
  const entry = orders.get(id) ?? { at: Date.now(), parts: {}, sent: 0, stop: false, note: "", odd: false };
  // A code by email or a code in the order. Steam gifts and goods in the chat are handed over by a person,
  // and an order that is not digital is not ours at all.
  if (kind === "DIGITAL" ? way !== "EMAIL" && way !== "ACTIVATION_CODE" : !TEST) {
    if (TEST) say(id, orders.set(id, entry).get(id), `skipped, delivery DIGITAL ${way}`);
    return;
  }
  orders.set(id, entry);
  // The test order form of Market offers a pickup point or a courier, so a test order may come without
  // the DIGITAL mark. The script tries it all the same: a test key spends nothing, and you see what Market answers.
  if (kind !== "DIGITAL" && !entry.odd) {
    entry.odd = true;
    console.log(`${id}: delivery ${kind}, not DIGITAL. The script skips a real order like this and tries a test one`);
  }
  if (entry.stop) return;
  if (entry.sent) {
    // 200 from Market is not the end: it moves the order to DELIVERED after its message reaches the buyer.
    if (Date.now() - entry.sent > 30 * 60_000) say(id, entry, "the codes are sent, but Market still keeps the order in work. Look at it in the seller account");
    return;
  }
  // Market takes the codes of an order in one request, so an order with a line we cannot buy is left whole.
  const strange = order.items.filter((line) => !GOODS.has(String(line.offerId)));
  if (strange.length) return say(id, entry, `skipped, no item for SKU ${strange.map((line) => line.offerId).join(", ")}`);

  for (const line of order.items) {
    const good = GOODS.get(String(line.offerId));
    const part = (entry.parts[line.id] ??= { order: null, codes: null, till: null });
    if (part.codes) continue;
    let ours;
    if (!part.order) {
      // The reference is made from the Market order and its line. One Market order never buys twice,
      // even if the script restarts halfway: a repeat returns the first order.
      const made = await tws("POST", "/orders", {
        item_id: good.item,
        quantity: line.count,
        reference: `ym-${id}-${line.id}`,
        ...(good.max_usd ? { max_unit_price_usd: good.max_usd } : {}),
      });
      if (made.status !== 200 && made.status !== 201) {
        // Refused and not charged: the price is above your cap, the item sold out, the balance is empty.
        // The next turn asks again: Market gives 30 minutes, and any of these may change in that time.
        say(id, entry, `not bought, ${made.data.error?.code}`);
        continue;
      }
      ours = made.data;
      part.order = ours.id;
      save();
    } else {
      const fresh = await tws("GET", `/orders/${part.order}`);
      if (fresh.status !== 200) continue;
      ours = fresh.data;
    }
    if (ours.status === "refunded" || (ours.status === "completed" && ours.delivery?.length !== line.count)) {
      // We did not fulfil the order in full and the money for the rest is back on your balance.
      entry.stop = true;
      say(id, entry, `our order ${ours.number} gave ${ours.delivery?.length ?? 0} of ${line.count} codes: ${ours.error ?? "partly refunded"}. The script leaves this order to you: cancel it on Market or find the missing codes`);
      break;
    }
    if (ours.status !== "completed") continue; // processing: look again on the next turn
    part.codes = ours.delivery.map((code) => (code.pin ? `${code.value} PIN ${code.pin}` : code.value));
    // The earliest date among the codes. Market asks for a far date when a code has none.
    part.till = ours.delivery.map((code) => code.expires).filter(Boolean).sort()[0]?.slice(0, 10) ?? good.till ?? "2099-12-31";
    save();
  }

  if (!entry.stop && order.items.every((line) => entry.parts[line.id]?.codes)) {
    const items = order.items.map((line) => ({
      id: line.id,
      codes: entry.parts[line.id].codes,
      slip: GOODS.get(String(line.offerId)).slip,
      activate_till: entry.parts[line.id].till,
    }));
    const res = await market("POST", `/v2/campaigns/${CAMPAIGN}/orders/${id}/deliverDigitalGoods`, { items });
    if (res.status === 200) {
      entry.sent = Date.now();
      say(id, entry, "codes sent");
    } else {
      // Market did not take the codes. They stay in our orders, so nothing is bought again for this order.
      entry.stop = true;
      say(id, entry, `Market refused the codes, HTTP ${res.status} ${JSON.stringify(res.data.errors ?? "")}. The script will not send them again. They are in our orders with the reference ym-${id}-`);
    }
  } else if (!entry.stop && Date.now() - entry.at > 20 * 60_000) {
    say(id, entry, "20 minutes without codes. Market waits 30 after the payment");
  }
  save();
}

async function turn() {
  const open = await waiting();
  for (const order of open) {
    try {
      await handle(order);
    } catch (error) {
      // No answer from Market or from our API: the order stays for the next turn.
      console.error(`${order.orderId}: ${error.message}`);
    }
  }
  // An order that Market no longer keeps in work is finished: delivered or cancelled.
  const ids = new Set(open.map((order) => String(order.orderId)));
  for (const [id, entry] of orders) {
    if (ids.has(id)) continue;
    const bought = Object.values(entry.parts ?? {}).filter((part) => part.order).length;
    if (!entry.sent && bought) console.log(`${id}: Market closed the order before the codes were sent. ${bought} of our orders hold the codes`);
    orders.delete(id);
  }
  save();
}

try {
  await prepare();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
console.log("started");
for (;;) {
  try {
    await turn();
  } catch (error) {
    console.error(error.message);
  }
  await sleep(EVERY);
}
