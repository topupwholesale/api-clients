// Codes for Ozon orders: the script reads the paid orders of a digital goods seller, buys the codes from us
// and uploads them to Ozon, which passes them to the buyer.
// Node.js 20 or newer, no packages. Written from the Ozon Seller API docs as they stood on 2026-12-25.
//   OZON_CLIENT=123456 OZON_KEY=... TWS_KEY=twk_test_... \
//   OZON_GOODS='[{"offer":"steam-10-usd","item":"<item_id>","max_usd":"9.80","stock":20}]' node ozon-codes.mjs
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const API = process.env.TWS_API ?? "https://topupwholesale.com/api/v1";
const KEY = process.env.TWS_KEY ?? "";
const OZON = process.env.OZON_API ?? "https://api-seller.ozon.ru";
const OZON_CLIENT = process.env.OZON_CLIENT;
const OZON_KEY = process.env.OZON_KEY;
const EVERY = Number(process.env.OZON_EVERY ?? 20) * 1000;
const HOUR = 3600_000;

// What you sell: your offer_id on Ozon, our item id and, if you wish, the highest price you agree to pay us.
// Item ids are the first column of prices.csv, which pricelist.mjs writes. Only items delivered as a code fit.
// With stock the script also keeps the quantity on Ozon: this number while we have the item at your price, 0 otherwise.
const GOODS = new Map(JSON.parse(process.env.OZON_GOODS ?? "[]").map((good) => [String(good.offer), { ...good, offer: String(good.offer) }]));
if (!OZON_CLIENT || !OZON_KEY || !KEY || !GOODS.size) {
  console.error("Set OZON_CLIENT, OZON_KEY, TWS_KEY and OZON_GOODS. The top of this file shows how.");
  process.exit(1);
}
// With a test key nothing is changed on Ozon: the script prints what it would send.
// The Ozon docs describe no test orders, and a test code must not reach a real buyer.
const TEST = KEY.startsWith("twk_test_");

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Both sides count requests. After an answer 429 the script asks nobody until this moment.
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
const ozon = (path, body) => call(OZON + path, "POST", { "Client-Id": OZON_CLIENT, "Api-Key": OZON_KEY }, body);
const tws = (method, path, body) => call(API + path, method, { Authorization: `Bearer ${KEY}` }, body);

// Ozon postings in work, by posting number. They are saved to a file, so a restart loses nothing.
// A test run has its own file: test codes must never go to a buyer after you switch to the live key.
const FILE = TEST ? "ozon-test.json" : "ozon.json";
const postings = new Map(existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : []);
// The file holds bought codes: only its owner can read it. Written whole and then renamed, so a crash never leaves half a file.
const save = () => {
  writeFileSync(`${FILE}.tmp`, JSON.stringify([...postings]), { mode: 0o600 });
  renameSync(`${FILE}.tmp`, FILE);
};

// One line about a posting, printed when it changes and not on every turn.
function say(id, entry, text) {
  if (entry.note === text) return;
  entry.note = text;
  console.log(`${id}: ${text}`);
}
// The script is done with this posting and leaves it to you. What it has already ordered from us is named by number.
function stop(id, entry, text) {
  entry.stop = true;
  const ours = Object.values(entry.parts).filter((part) => part.number).map((part) => part.number);
  say(id, entry, `${text.replace(/\.$/, "")}. The script leaves this posting to you${ours.length ? `. Our orders for it: ${ours.join(", ")}` : ""}`);
}

// Before the start every item is checked, so a mistake shows before the first order.
async function prepare() {
  for (const good of GOODS.values()) {
    const { status, data: item } = await tws("GET", `/items/${good.item}`);
    // The key or the plan can be the reason too, and our answer names it.
    if (status !== 200) throw new Error(`${good.offer}: ${status === 404 ? `there is no item ${good.item}` : item.error?.message ?? `HTTP ${status}`}`);
    const name = `${good.offer}: ${item.product_name}, ${item.name}`;
    if (item.delivery_type !== "code" || item.fields.length) throw new Error(`${name} is not a plain code. Ozon takes only codes`);
    if (item.min_quantity > 1) throw new Error(`${name} is sold from ${item.min_quantity} pieces, and an Ozon buyer may order one`);
    good.most = item.max_quantity;
  }
}

// The postings that wait for codes. Ozon gives up to 100 on a page.
async function waiting() {
  const found = [];
  for (let cursor = ""; ; ) {
    const res = await ozon("/v2/posting/digital/list", {
      filter: { since: new Date(Date.now() - 72 * HOUR).toISOString(), to: new Date().toISOString() },
      sort_dir: "ASC",
      limit: 100,
      cursor,
    });
    if (res.status !== 200) throw new Error(`Ozon postings: HTTP ${res.status} ${res.data.message ?? ""}`);
    found.push(...(res.data.postings ?? []));
    if (!res.data.has_next || !res.data.cursor || res.data.cursor === cursor) return found;
    cursor = res.data.cursor;
  }
}

async function handle(posting) {
  const id = posting.posting_number;
  const entry = postings.get(id) ?? { parts: {}, tried: 0, again: 0, stop: false, note: "" };
  postings.set(id, entry);
  if (entry.sent && Date.now() - entry.sent > HOUR) say(id, entry, "the codes are sent, but Ozon still asks for them. Look at the posting in the seller account");
  if (entry.stop) return;
  // Ozon counts codes by SKU, so two lines with one SKU are one line for us.
  const lines = [];
  for (const { sku, offer_id, required_qty_for_digital_code: need } of posting.products) {
    if (!(need > 0)) continue;
    const same = lines.find((line) => line.sku === sku);
    if (same) same.need += need;
    else lines.push({ sku, offer_id, need });
  }
  if (!lines.length) return;
  // Ozon takes the codes of a posting in one request, so a posting with a line we cannot buy is left whole.
  const strange = lines.filter((line) => !GOODS.has(String(line.offer_id)));
  if (strange.length) return say(id, entry, `skipped, no item for offer_id ${strange.map((line) => line.offer_id).join(", ")}`);

  const left = new Date(posting.waiting_deadline_for_digital_code) - Date.now();
  for (const line of lines) {
    const good = GOODS.get(String(line.offer_id));
    // One order takes no more codes than the item allows, so a big line becomes several orders.
    for (let done = 0, n = 1; done < line.need; done += good.most, n++) {
      const count = Math.min(good.most, line.need - done);
      const part = (entry.parts[`${line.sku}-${n}`] ??= { order: null, number: null, codes: null });
      if (part.codes) continue;
      let ours;
      if (!part.order) {
        if (left < 0) return stop(id, entry, "the time Ozon gives for the codes is over");
        if (Date.now() < entry.again) return;
        // The reference is made from the Ozon posting and its line. One posting never buys twice, even if the script
        // restarts halfway: a repeat returns the first order.
        const made = await tws("POST", "/orders", {
          item_id: good.item,
          quantity: count,
          reference: `oz-${id}-${line.sku}-${n}`,
          ...(good.max_usd ? { max_unit_price_usd: good.max_usd } : {}),
        });
        if (made.status !== 200 && made.status !== 201) {
          // Refused and not charged: the price is above your cap, the item sold out, the balance is empty.
          // Ask again in a minute: Ozon gives up to 24 hours, and any of these may change in that time.
          entry.again = Date.now() + 60_000;
          return say(id, entry, `not bought, ${made.data.error?.code}${left < 3 * HOUR ? ". Less than 3 hours are left to upload the codes" : ""}`);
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
      if (ours.status === "refunded" || (ours.status === "completed" && ours.delivery?.length !== count)) {
        // We did not fulfil the order in full, and the money for what is missing is back on your balance.
        return stop(id, entry, `our order ${ours.number} gave ${ours.delivery?.length ?? 0} of ${count} codes: ${ours.error ?? "partly refunded"}`);
      }
      if (ours.status !== "completed") continue; // processing: look again on the next turn
      part.codes = ours.delivery.map((code) => (code.pin ? `${code.value} PIN ${code.pin}` : code.value));
      save();
    }
  }

  const upload = lines.map((line) => {
    const codes = Object.entries(entry.parts).filter(([name]) => name.startsWith(`${line.sku}-`)).flatMap(([, part]) => part.codes ?? []);
    return { sku: line.sku, exemplar_qty: codes.length, not_available_exemplar_qty: 0, exemplar_keys: codes };
  });
  if (upload.some((row, i) => row.exemplar_qty !== lines[i].need)) return;
  // The answer to the last upload was lost: Ozon may still be working on it, so give it a minute before a repeat.
  if (Date.now() - entry.tried < 60_000) return;
  const body = { posting_number: id, exemplars_by_sku: upload };
  if (TEST) {
    entry.stop = true;
    return say(id, entry, `test key, nothing is sent. The request would be POST /v1/posting/digital/codes/upload ${JSON.stringify(body)}`);
  }
  entry.tried = Date.now();
  save();
  const res = await ozon("/v1/posting/digital/codes/upload", body);
  if (res.status !== 200) return stop(id, entry, `Ozon refused the codes, HTTP ${res.status} ${res.data.message ?? ""}`);
  const failed = (res.data.exemplars_by_sku ?? []).flatMap((row) => row.failed_exemplars ?? []);
  // The reasons are printed without the codes themselves.
  if (failed.length) return stop(id, entry, `Ozon did not take ${failed.length} codes: ${[...new Set(failed.map((one) => one.message))].join("; ")}`);
  // Sent: Ozon drops the posting from the list of those that wait for codes.
  entry.stop = true;
  entry.sent = Date.now();
  say(id, entry, "codes sent");
}

// The quantity on Ozon for the goods with stock. A sold out item or a price above your cap turns the offer off
// before a buyer pays for a code that cannot be bought.
const shown = new Map();
let checked = 0;
async function stocks() {
  const mine = [...GOODS.values()].filter((good) => Number.isInteger(good.stock));
  if (!mine.length || Date.now() - checked < 5 * 60_000) return;
  checked = Date.now();
  const change = [];
  for (const good of mine) {
    const { status, data: item } = await tws("GET", `/items/${good.item}`);
    if (status !== 200 && status !== 404) continue;
    const ready = status === 200 && item.in_stock && !(good.max_usd && Number(item.price_usd) > Number(good.max_usd));
    const stock = ready ? good.stock : 0;
    const last = shown.get(good.offer);
    // Ozon lowers the quantity itself as it sells, so once an hour the number is sent again.
    if (last?.stock !== stock || Date.now() - last.at > HOUR) change.push({ offer_id: good.offer, stock });
  }
  if (!change.length) return;
  if (TEST) {
    for (const row of change) shown.set(row.offer_id, { stock: row.stock, at: Date.now() });
    return console.log(`test key, the quantity on Ozon would be ${change.map((row) => `${row.offer_id} ${row.stock}`).join(", ")}`);
  }
  const res = await ozon("/v1/product/digital/stocks/import", { stocks: change });
  if (res.status !== 200) return console.error(`Ozon did not take the quantity, HTTP ${res.status} ${res.data.message ?? ""}`);
  for (const row of res.data.status ?? []) {
    const want = change.find((one) => one.offer_id === row.offer_id);
    if (!want) continue;
    if (row.updated) {
      if (shown.get(row.offer_id)?.stock !== want.stock) console.log(`${row.offer_id}: quantity on Ozon is ${want.stock}`);
      shown.set(row.offer_id, { stock: want.stock, at: Date.now() });
    } else console.error(`${row.offer_id}: Ozon did not take the quantity ${JSON.stringify(row.errors ?? "")}`);
  }
}

async function turn() {
  const open = await waiting();
  for (const posting of open) {
    if (Date.now() < quiet) return;
    try {
      await handle(posting);
    } catch (error) {
      // No answer from Ozon or from our API: the posting stays for the next turn.
      console.error(`${posting.posting_number}: ${error.message}`);
    }
    save();
  }
  // A posting that no longer waits for codes is finished: Ozon has the codes or the order is cancelled.
  // It is kept for three days, so a posting that comes back to the list is not served again.
  const ids = new Set(open.map((posting) => posting.posting_number));
  for (const [id, entry] of postings) {
    if (ids.has(id)) continue;
    if (!entry.stop && entry.tried) {
      entry.stop = true;
      say(id, entry, "Ozon has the codes");
    } else if (!entry.stop) stop(id, entry, "Ozon closed the posting before the codes were sent");
    entry.gone ??= Date.now();
    if (Date.now() - entry.gone > 72 * HOUR) postings.delete(id);
  }
  save();
  await stocks();
}

try {
  await prepare();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
console.log(TEST ? "started with a test key, nothing is sent to Ozon" : "started");
for (;;) {
  try {
    if (Date.now() >= quiet) await turn();
  } catch (error) {
    console.error(error.message);
  }
  await sleep(EVERY);
}
