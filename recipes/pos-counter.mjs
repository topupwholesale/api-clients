// A counter in a shop: the cashier finds an item, takes the money, presses one button and prints a receipt with the code.
// Node.js 22.13 or newer and our library: npm install https://topupwholesale.com/sdk/topup-wholesale-1.0.0.tgz
//   TWS_KEY=twk_test_... CASHIERS='{"Anna":"483920"}' POS_CURRENCY=EUR POS_RATE=0.92 POS_MARKUP=10 node pos-counter.mjs
// Open http://127.0.0.1:8080 on the same computer. For other computers put it behind https: the PIN and the codes travel in the request.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { TopupWholesale, TopupWholesaleError } from "topup-wholesale";

const env = process.env, CASHIERS = JSON.parse(env.CASHIERS ?? "{}"), CURRENCY = env.POS_CURRENCY ?? "USD", RATE = Number(env.POS_RATE ?? 1), MARKUP = Number(env.POS_MARKUP ?? 10);
if (!env.TWS_KEY || !Object.keys(CASHIERS).length || Object.values(CASHIERS).some((pin) => !/^\d{6,}$/.test(pin)) || !(RATE > 0) || !(MARKUP >= 0)) {
  console.error("Set TWS_KEY and CASHIERS, a PIN has six digits or more. The third line of this file shows how.");
  process.exit(1);
}
const tws = new TopupWholesale({ apiKey: env.TWS_KEY, baseUrl: env.TWS_API, retries: 1, timeoutMs: 15_000 });
/** Price at the counter in cents of your currency, rounded up. Your rate is written by hand: change it when the bank changes its own. */
const price = (usd) => Math.ceil(Number((Number(usd) * RATE * (100 + MARKUP)).toFixed(4)));
const money = (cents) => `${(cents / 100).toFixed(2)} ${CURRENCY}`;

const db = new DatabaseSync(env.POS_DB ?? "pos.db");
db.exec(`PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS sales (id TEXT PRIMARY KEY, cashier TEXT NOT NULL, item TEXT NOT NULL, title TEXT NOT NULL, fields TEXT NOT NULL, cents INTEGER NOT NULL,
  cap TEXT NOT NULL, state TEXT NOT NULL, tws_order TEXT, number INTEGER, message TEXT, reason TEXT, made INTEGER NOT NULL)`);
const sale = (id) => db.prepare("SELECT * FROM sales WHERE id = ?").get(id);
const set = (id, state, more = {}) => db.prepare("UPDATE sales SET state = ?, tws_order = COALESCE(?, tws_order), number = COALESCE(?, number), message = COALESCE(?, message), reason = COALESCE(?, reason) WHERE id = ? AND state NOT IN ('refund')")
  .run(state, more.tws_order ?? null, more.number ?? null, more.message ?? null, more.reason ?? null, id);

// The whole price list once, then only what has changed: search at the counter works without asking us each time.
const stock = new Map();
let since;
async function refresh() {
  const list = await tws.pricelist(since ? { since } : {});
  for (const item of list.items) {
    // Passwords of accounts and long lists of servers do not belong to a counter.
    if (item.in_stock && !item.fields.some((f) => f.type === "password" || f.options_url)) stock.set(item.id, { ...item, words: `${item.product_name} ${item.name} ${item.region} ${item.region_name}`.toLowerCase() });
    else stock.delete(item.id);
  }
  for (const id of list.removed) stock.delete(id);
  since = list.next_since;
}
function find(text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean), hits = [];
  if (words.length) for (const item of stock.values()) if (words.every((word) => item.words.includes(word))) hits.push(item);
  return hits.sort((a, b) => a.product_name.localeCompare(b.product_name) || Number(a.price_usd) - Number(b.price_usd)).slice(0, 40)
    .map((i) => ({ id: i.id, title: `${i.product_name}, ${i.name}`, region: i.region_name, price: money(price(i.price_usd)), cents: price(i.price_usd), fields: i.fields }));
}

/** With these answers nothing was bought: the cashier gives the money back at once. After any other failure the outcome is not known yet. */
const FINAL = ["out_of_stock", "price_above_max", "bad_fields", "item_not_found", "bad_quantity", "bad_request", "insufficient_funds", "key_limit", "orders_off", "plan_required", "forbidden", "unauthorized", "read_only_key"];
async function carry(id) {
  const row = sale(id);
  if (!row || !["open", "sent"].includes(row.state)) return;
  try {
    // The sale id is the reference: a second press, a lost answer and a restart all lead to the same order.
    const ours = row.state === "open" ? await tws.orders.create({ item_id: row.item, reference: row.id, max_unit_price_usd: row.cap, fields: JSON.parse(row.fields) }) : await tws.orders.get(row.tws_order);
    const facts = { tws_order: ours.id, number: ours.number };
    if (ours.status === "completed") set(id, "done", { ...facts, message: ours.customer_text?.en ?? "Done." });
    else if (ours.status === "refunded") set(id, "refund", { ...facts, reason: ours.error ?? "The supplier declined." });
    else set(id, "sent", facts);
  } catch (error) {
    if (!(error instanceof TopupWholesaleError)) throw error;
    console.error(`${id}: ${error.code}`);
    if (row.state === "open" && FINAL.includes(error.code)) set(id, "refund", { reason: error.code });
  }
}

const sessions = new Map(), tries = { count: 0, till: 0 };
function enter(pin) {
  if (Date.now() < tries.till) return null;
  // Every PIN is compared, whichever fits: the time of the answer does not tell how close a guess was.
  const got = Buffer.from(String(pin).padEnd(32).slice(0, 32)), name = Object.keys(CASHIERS).filter((who) => timingSafeEqual(Buffer.from(CASHIERS[who].padEnd(32).slice(0, 32)), got))[0];
  if (!name) { if (++tries.count >= 5) Object.assign(tries, { count: 0, till: Date.now() + 60_000 }); return null; }
  tries.count = 0;
  const token = randomBytes(24).toString("base64url");
  sessions.set(token, { name, till: Date.now() + 12 * 3600_000 });
  return token;
}
const who = (req) => { const s = sessions.get(/(?:^|; )pos=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1]); return s && s.till > Date.now() ? s.name : null; };
const view = (row) => ({ id: row.id, state: row.state, title: row.title, price: money(row.cents), message: row.state === "done" ? row.message : null, reason: row.reason, number: row.number, cashier: row.cashier, time: new Date(row.made).toLocaleString("en-GB") });

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Counter</title><style>
body{margin:0 auto;max-width:760px;padding:16px;font:16px system-ui;color:#141821;background:#f2f4f8}[hidden]{display:none!important}
input,select,button{box-sizing:border-box;min-height:44px;font:inherit;border-radius:10px;border:1px solid #c9cfda;padding:0 12px;background:#fff;color:inherit}input{width:100%}
button{cursor:pointer}button.main{background:#1d5fe0;border-color:#1d5fe0;color:#fff}.row{display:flex;gap:12px;justify-content:space-between;align-items:center;background:#fff;border-radius:12px;padding:12px;margin-top:8px}
.row span{min-width:0;overflow-wrap:anywhere}small{color:#5b6478}#card{background:#fff;border-radius:16px;padding:16px;margin-top:12px}label{display:block;margin-top:12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:15px ui-monospace,monospace}
@page{margin:4mm}@media print{body{background:#fff;padding:0;font-size:12px}body>*:not(#card),#card .no-print{display:none!important}#card{padding:0;margin:0}pre{font-size:13px}}</style></head>
<body><form id="login"><label>PIN <input id="pin" type="password" inputmode="numeric" autocomplete="off"></label><p><button class="main">Sign in</button></p></form>
<div id="search" hidden><input id="q" type="search" placeholder="Game, card or country" aria-label="Search"><p><button id="day">Sales of today</button></p></div><p id="note" role="status"></p><div id="card" hidden></div><div id="list"></div><script src="/pos.js"></script></body></html>`;
const SCRIPT = `const $ = (s) => document.querySelector(s), el = (tag, text = "", props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);
const call = async (path, body) => { const r = await fetch(path, { method: body ? "POST" : "GET", headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) }); if (r.status === 401) { $("#login").hidden = false; $("#search").hidden = true; } return r.json(); };
const note = (text = "") => { $("#note").textContent = text; };
$("#login").onsubmit = async (e) => { e.preventDefault(); const r = await call("/enter", { pin: $("#pin").value }); $("#pin").value = ""; note(r.error); if (!r.error) open(); };
const open = () => { $("#login").hidden = true; $("#search").hidden = false; $("#q").focus(); };
let timer; $("#q").oninput = () => { clearTimeout(timer); timer = setTimeout(async () => { const { items = [] } = await call("/find?q=" + encodeURIComponent($("#q").value)); $("#card").hidden = true;
  $("#list").replaceChildren(...items.map((i) => { const row = el("div", "", { className: "row" }), text = el("span", i.title + " "), pick = el("button", i.price); text.append(el("small", i.region)); pick.onclick = () => ask(i); row.append(text, pick); return row; })); note(items.length || !$("#q").value ? "" : "Nothing found."); }, 200); };
function ask(item) {
  // The id of the sale is made here, before the first press: two presses are one sale.
  const id = "pos-" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""), card = $("#card"), go = el("button", "Money received, issue", { className: "main" }), inputs = {};
  card.replaceChildren(el("h2", item.title), el("p", item.price + ", " + item.region));
  for (const f of item.fields) { const box = el("label", f.label + " "), input = f.options ? el("select") : el("input", "", { maxLength: 120 }); if (f.options) input.append(...f.options.map((o) => el("option", o.label, { value: o.value }))); box.append(input); inputs[f.key] = input; card.append(box); }
  go.onclick = async () => { go.disabled = true; note(); const r = await call("/sell", { id, item: item.id, cents: item.cents, fields: Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])) }).catch(() => ({ error: "No connection. Press again: the item will not be bought twice." })); if (r.error) { go.disabled = false; return note(r.error); } show(r.sale); };
  const line = el("p"); line.append(go); card.append(line); card.hidden = false; $("#list").replaceChildren(); card.scrollIntoView();
}
function show(s) {
  const card = $("#card"), buttons = el("p", "", { className: "no-print" }); card.hidden = false; $("#list").replaceChildren();
  card.replaceChildren(el("h2", s.title), el("p", s.price + ". " + s.time + ", " + s.cashier + (s.number ? ". Order " + s.number : "")));
  if (s.state === "done") { const print = el("button", "Print", { className: "main" }); print.onclick = () => window.print(); buttons.append(print); card.append(el("pre", s.message), buttons); }
  else if (s.state === "refund") card.append(el("p", "Not issued: " + s.reason + ". Give the money back."));
  else { card.append(el("p", "In progress. Do not give the money back yet.")); setTimeout(async () => { const r = await call("/sale?id=" + s.id).catch(() => ({ sale: s })); if (r.sale && card.querySelector("h2")?.textContent === s.title) show(r.sale); }, 2000); }
}
$("#day").onclick = async () => { const { sales = [], total } = await call("/day"); $("#card").hidden = true; note("Issued today: " + total);
  $("#list").replaceChildren(...sales.map((s) => { const row = el("div", "", { className: "row" }), text = el("span", s.title + " "), again = el("button", "Open"); text.append(el("small", s.price + ", " + s.time + ", " + s.cashier + ", " + s.state)); again.onclick = () => show(s); row.append(text, again); return row; })); };
call("/me").then((r) => { if (!r.error) open(); });`;

const server = createServer(async (req, res) => {
  const send = (status, body, more = {}) => { const text = typeof body === "string"; res.writeHead(status, { "content-type": `${text ? more.type : "application/json"}; charset=utf-8`, "cache-control": "no-store", "content-security-policy": "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'", ...(more.cookie ? { "set-cookie": more.cookie } : {}) }).end(text ? body : JSON.stringify(body)); };
  try {
    const url = new URL(req.url, "http://pos");
    if (req.method === "GET" && url.pathname === "/") return send(200, PAGE, { type: "text/html" });
    if (req.method === "GET" && url.pathname === "/pos.js") return send(200, SCRIPT, { type: "text/javascript" });
    let body = {};
    if (req.method === "POST") {
      let raw = "";
      for await (const part of req) if ((raw += part).length > 10_000) return send(413, { error: "Too long." });
      body = JSON.parse(raw);
    }
    if (req.method === "POST" && url.pathname === "/enter") {
      const token = enter(body.pin);
      return token ? send(200, {}, { cookie: `pos=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200` }) : send(403, { error: "Wrong PIN. After five wrong ones in a row the counter waits a minute." });
    }
    const cashier = who(req);
    if (!cashier) return send(401, { error: "Sign in." });
    if (url.pathname === "/me") return send(200, { cashier });
    if (url.pathname === "/find") return send(200, { items: find(url.searchParams.get("q") ?? "") });
    if (url.pathname === "/sale") { const id = url.searchParams.get("id") ?? ""; await carry(id); const row = sale(id); return row ? send(200, { sale: view(row) }) : send(404, { error: "No such sale." }); }
    if (url.pathname === "/day") {
      const rows = db.prepare("SELECT * FROM sales WHERE made >= ? ORDER BY made DESC").all(new Date().setHours(0, 0, 0, 0));
      return send(200, { sales: rows.map(view), total: money(rows.filter((r) => r.state === "done").reduce((sum, r) => sum + r.cents, 0)) });
    }
    if (req.method === "POST" && url.pathname === "/sell") {
      if (!/^pos-[0-9a-f]{24}$/.test(body.id)) return send(400, { error: "Bad sale id." });
      if (!sale(body.id)) {
        const item = stock.get(body.item);
        if (!item) return send(409, { error: "The item has just gone out of stock." });
        if (price(item.price_usd) !== body.cents) return send(409, { error: `The price has changed: ${money(price(item.price_usd))} now. Find the item again.` });
        const fields = Object.fromEntries(item.fields.map((f) => [f.key, String(body.fields?.[f.key] ?? "").trim()]));
        if (Object.values(fields).some((v) => !v || v.length > 120)) return send(400, { error: "Fill in every field." });
        if (item.fields.length) {
          const check = await tws.players.check({ item_id: item.id, fields }).catch((error) => ({ status: error.code }));
          if (["not_found", "wrong_region", "bad_fields"].includes(check.status)) return send(400, { error: "The game does not know this player ID. Check it with the customer." });
        }
        // Never above the price the cashier has seen: a jump of our price ends with a refusal, not with a loss.
        db.prepare("INSERT OR IGNORE INTO sales (id, cashier, item, title, fields, cents, cap, state, made) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)").run(body.id, cashier, item.id, `${item.product_name}, ${item.name}`, JSON.stringify(fields), body.cents, item.price_usd, Date.now());
      }
      await carry(body.id);
      return send(200, { sale: view(sale(body.id)) });
    }
    send(404, { error: "Not found." });
  } catch (error) {
    console.error("request:", error instanceof TopupWholesaleError ? error.code : error.message);
    if (!res.headersSent) send(500, { error: "Something went wrong. Press again: the item will not be bought twice." });
  }
});

await refresh();
setInterval(() => refresh().catch((error) => console.error("prices:", error.code ?? error.message)), 5 * 60_000);
// Sales whose page was closed before the result.
setInterval(async () => { for (const row of db.prepare("SELECT id FROM sales WHERE state IN ('open', 'sent')").all()) await carry(row.id).catch((error) => console.error(error.message)); }, 5000);
server.listen(Number(env.PORT ?? 8080), env.POS_HOST ?? "127.0.0.1", () => console.log(`started, ${stock.size} items`));
