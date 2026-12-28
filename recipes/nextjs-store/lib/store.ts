// Everything the pages and the routes share: settings, the database, prices and the way of one order.
import { DatabaseSync } from "node:sqlite"; // part of Node.js, there is nothing to install
import { TopupWholesale, TopupWholesaleError, type Item, type Order } from "topup-wholesale";

const need = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in .env.local`);
  return value;
};
export const settings = () => ({
  key: need("TWS_KEY"), webhookSecret: need("TWS_WEBHOOK_SECRET"), payUrl: need("PAY_URL"), paySecret: need("PAY_SECRET"),
  items: need("STORE_ITEMS").split(",").map((id) => id.trim()).filter(Boolean),
  markup: Number(process.env.STORE_MARKUP ?? 12), // percent on top of our price
});
/** Pages use { retries: 0 }: a visitor does not wait for repeats. The watcher uses the usual four. */
export const client = (quick = false) => new TopupWholesale({ apiKey: settings().key, baseUrl: process.env.TWS_API, ...(quick ? { retries: 0, timeoutMs: 8000 } : {}) });

export type State = "new" | "paid" | "sent" | "done" | "refund" | "refunded";
export type Row = { id: string; item: string; title: string; fields: string; price: string; state: State; tws_order: string | null; message: string | null; made: number };

let opened: DatabaseSync | undefined;
export function db(): DatabaseSync {
  if (opened) return opened;
  opened = new DatabaseSync(process.env.STORE_DB ?? "store.db");
  opened.exec(`PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, item TEXT NOT NULL, title TEXT NOT NULL, fields TEXT NOT NULL,
      price TEXT NOT NULL, state TEXT NOT NULL, tws_order TEXT, message TEXT, made INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS goods (id TEXT PRIMARY KEY, item TEXT NOT NULL);`);
  return opened;
}
export const order = (id: string) => db().prepare("SELECT * FROM orders WHERE id = ?").get(id) as Row | undefined;

/** Moves an order only from the states in `from`, so a repeat of the same news changes nothing. */
export function move(id: string, from: State[], to: State, dmOrder: string | null = null, message: string | null = null): boolean {
  const places = from.map(() => "?").join(", ");
  return db().prepare(`UPDATE orders SET state = ?, tws_order = COALESCE(?, tws_order), message = COALESCE(?, message) WHERE id = ? AND state IN (${places})`)
    .run(to, dmOrder, message, id, ...from).changes === 1;
}

/** Your price in cents, rounded up. Counted in millionths of a dollar: floats lose cents. */
export function cents(cost: string, markup: number): number {
  const [whole, part = ""] = cost.split(".");
  const micro = Number(whole) * 1_000_000 + Number(part.padEnd(6, "0").slice(0, 6));
  return Math.ceil((micro * (100 + markup)) / 1_000_000);
}
export const money = (c: number) => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;

/** What is on sale now. Passwords and long lists of servers need a page of their own, this store leaves such items out. */
export function onSale(): Item[] {
  const wanted = settings().items;
  return (db().prepare("SELECT item FROM goods").all() as { item: string }[]).map((row) => JSON.parse(row.item) as Item)
    .filter((item) => wanted.includes(item.id) && item.in_stock && !item.fields.some((f) => f.type === "password" || f.options_url));
}

/** `ours` is our order from the API or from a webhook. reference is the order id of this store. */
export function result(ours: Order): void {
  const id = ours.reference ?? "";
  if (ours.status === "completed") move(id, ["paid", "sent"], "done", ours.id, ours.customer_text?.en ?? "Done.");
  else if (ours.status === "refunded") {
    if (move(id, ["paid", "sent", "done"], "refund", ours.id)) console.error(`refund ${id}: ${ours.error}`);
  } else move(id, ["paid"], "sent", ours.id);
}

// With these answers nothing was bought and a repeat will not help: the customer gets the money back.
// Any other failure (no connection, an empty balance, a pause) leaves the order in the queue.
const FINAL = ["out_of_stock", "price_above_max", "bad_fields", "item_not_found", "bad_quantity", "bad_request"];

/** One step for one order. Two at once are safe: the reference is the same, so there is one purchase. */
export async function carry(tws: TopupWholesale, row: Row): Promise<void> {
  try {
    // A repeat with the same reference returns the first order: a lost answer never buys twice.
    // The cap is what the customer has paid, so the store does not sell below cost.
    if (row.state === "paid") result(await tws.orders.create({ item_id: row.item, reference: row.id, max_unit_price_usd: row.price, fields: JSON.parse(row.fields) }));
    else if (row.tws_order) result(await tws.orders.get(row.tws_order));
  } catch (error) {
    if (!(error instanceof TopupWholesaleError)) throw error;
    console.error(`${row.id}: ${error.code}`);
    if (row.state === "paid" && FINAL.includes(error.code)) move(row.id, ["paid"], "refund");
  }
}

/** Runs while the server runs: prices once in five minutes, open orders every few seconds. */
export async function watch(): Promise<never> {
  const tws = client(), every = Number(process.env.STORE_EVERY ?? 5) * 1000;
  for (let fresh = 0; ; ) {
    try {
      if (Date.now() - fresh > 300_000) {
        for (const id of settings().items) {
          try {
            db().prepare("INSERT INTO goods (id, item) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET item = excluded.item").run(id, JSON.stringify(await tws.items.get(id)));
          } catch (error) {
            if (!(error instanceof TopupWholesaleError)) throw error;
            console.error(`item ${id}: ${error.code}`);
            if (error.code === "not_found") db().prepare("DELETE FROM goods WHERE id = ?").run(id);
          }
        }
        fresh = Date.now();
      }
      for (const row of db().prepare("SELECT * FROM orders WHERE state IN ('paid', 'sent') ORDER BY made").all() as Row[]) await carry(tws, row);
    } catch (error) {
      console.error("watch:", error); // the watcher must outlive any surprise
    }
    await new Promise((done) => setTimeout(done, every));
  }
}
