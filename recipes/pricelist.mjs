// Keep the prices of your shop in step with ours: the whole list on the first run, then only what changed.
// Node.js 20 or newer, no packages. Run it every few minutes.
//   TWS_KEY=twk_... node pricelist.mjs [markup_percent] [kind]
//   TWS_KEY=twk_... node pricelist.mjs 12 top-ups
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const API = process.env.TWS_API ?? "https://topupwholesale.com/api/v1";
const KEY = process.env.TWS_KEY;
const MARKUP = Number(process.argv[2] ?? 10);
const KIND = process.argv[3] ?? ""; // one section, for example top-ups or gift-cards. Empty: the whole catalog
const STORE = "prices.json"; // your database stands here: items by id and the mark of the last answer

const store = existsSync(STORE) ? JSON.parse(readFileSync(STORE, "utf8")) : { since: "", items: {} };

const query = new URLSearchParams();
if (KIND) query.set("kind", KIND);
if (store.since) query.set("since", store.since); // only what changed after the last run
const res = await fetch(`${API}/pricelist?${query}`, { headers: { Authorization: `Bearer ${KEY}` } });
if (!res.ok) throw new Error(`pricelist: HTTP ${res.status}`);
const list = await res.json();

// Our price is a string like "0.936". Count in thousandths of a dollar, round your price up to a cent.
const yourPrice = (cost) => (Math.ceil((Math.round(Number(cost) * 1000) * (100 + MARKUP)) / 1000) / 100).toFixed(2);

for (const item of list.items) {
  store.items[item.id] = {
    product: item.product_name,
    name: item.name,
    region: item.region,
    cost_usd: item.price_usd,
    price_usd: yourPrice(item.price_usd),
    in_stock: item.in_stock, // false: hide the item, an order for it is refused
  };
}
// Gone from our catalog: take them off sale.
for (const id of list.removed) delete store.items[id];
// The item has another id now. The old one still works in orders, but prices come under the new one.
for (const { from, to } of list.moved) {
  if (store.items[from] && !store.items[to]) store.items[to] = store.items[from];
  delete store.items[from];
}
store.since = list.next_since;
writeFileSync(STORE, JSON.stringify(store));

const cell = (value) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
const rows = Object.entries(store.items).map(([id, item]) =>
  [id, item.product, item.name, item.region, item.cost_usd, item.price_usd, item.in_stock ? "yes" : "no"].map(cell).join(","));
writeFileSync("prices.csv", ["id,product,item,region,cost_usd,price_usd,in_stock", ...rows].join("\n") + "\n");

console.log(`changed ${list.items.length}, removed ${list.removed.length}, moved ${list.moved.length}, in the shop ${rows.length}`);
