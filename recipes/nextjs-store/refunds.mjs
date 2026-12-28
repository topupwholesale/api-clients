// Who is waiting for the money:          node refunds.mjs
// After you have sent the money back:    node refunds.mjs <order>
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(process.env.STORE_DB ?? "store.db"), id = process.argv[2];
if (!id) for (const row of db.prepare("SELECT id, price, title FROM orders WHERE state = 'refund' ORDER BY made").all()) console.log(row.id, row.price, row.title);
else if (db.prepare("UPDATE orders SET state = 'refunded' WHERE id = ? AND state = 'refund'").run(id).changes !== 1) { console.error("no such refund"); process.exit(1); }
