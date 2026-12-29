// A shop as a Telegram Mini App: a page inside Telegram, payment in Telegram Stars, delivery on the page and in the chat.
// Node.js 22.13 or newer and our library: npm install https://topupwholesale.com/sdk/topup-wholesale-1.0.0.tgz
//   TG_TOKEN=123456:ABC... TWS_KEY=twk_test_... APP_URL=https://shop.example.com SHOP_GOODS='[{"item":"<item_id>","title":"PUBG Mobile, 60 UC","stars":90}]' node telegram-mini-app.mjs
// APP_URL is the https address of this server. The bot opens it with a button after /start.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { TopupWholesale, TopupWholesaleError } from "topup-wholesale";

const env = process.env, GOODS = JSON.parse(env.SHOP_GOODS ?? "[]");
if (!env.TG_TOKEN || !env.TWS_KEY || !env.APP_URL || !GOODS.length) {
  console.error("Set TG_TOKEN, TWS_KEY, APP_URL and SHOP_GOODS. The third line of this file shows how.");
  process.exit(1);
}
const tws = new TopupWholesale({ apiKey: env.TWS_KEY, baseUrl: env.TWS_API });
/** For answers someone is waiting for: Telegram gives ten seconds, so no repeats here. */
const quick = new TopupWholesale({ apiKey: env.TWS_KEY, baseUrl: env.TWS_API, retries: 0, timeoutMs: 7000 });
// Telegram pays a developer 0.013 USD for one Star (Bot Developer Terms, 6.2.4). We never buy above that.
const cap = (stars) => (stars * 0.013).toFixed(3);
const TERMS = "Codes and top-ups are delivered in a few minutes. If an order fails, the Stars come back on their own.";
const SUPPORT = "Write here what went wrong and send the order number.";

async function tg(method, params) {
  const res = await fetch(`${env.TG_API ?? "https://api.telegram.org"}/bot${env.TG_TOKEN}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(params), signal: AbortSignal.timeout(40_000) });
  const data = await res.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}

const db = new DatabaseSync(env.SHOP_DB ?? "mini-app.db");
db.exec(`PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, user INTEGER NOT NULL, item TEXT NOT NULL, title TEXT NOT NULL, fields TEXT NOT NULL,
  stars INTEGER NOT NULL, state TEXT NOT NULL, charge TEXT, tws_order TEXT, message TEXT, told INTEGER NOT NULL DEFAULT 0, made INTEGER NOT NULL)`);
const row = (id) => db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
/** Moves an order only from the states in `from`, so a repeat of the same news changes nothing. */
const move = (id, from, to, dmOrder = null, message = null) =>
  db.prepare(`UPDATE orders SET state = ?, tws_order = COALESCE(?, tws_order), message = COALESCE(?, message) WHERE id = ? AND state IN (${from.map(() => "?").join(", ")})`).run(to, dmOrder, message, id, ...from).changes === 1;

/** Who opened the page. Telegram signs initData with the token of the bot, anything else could be typed in by hand. */
const secret = createHmac("sha256", "WebAppData").update(env.TG_TOKEN).digest();
function visitor(initData) {
  const data = new URLSearchParams(initData), hash = Buffer.from(data.get("hash") ?? "", "hex");
  data.delete("hash");
  const text = [...data].map(([key, value]) => `${key}=${value}`).sort().join("\n"), want = createHmac("sha256", secret).update(text).digest();
  if (hash.length !== want.length || !timingSafeEqual(hash, want)) return null;
  if (Date.now() / 1000 - Number(data.get("auth_date")) > 86_400) return null; // older than a day: the page asks to reopen the shop
  return JSON.parse(data.get("user") ?? "null");
}

/** The item as it is now, if the shop can sell it: in stock, our price is under the cap, at most one field to fill in. */
async function sellable(good) {
  const item = await quick.items.get(good.item);
  return item.in_stock && Number(item.price_usd) <= Number(cap(good.stars)) && item.fields.length < 2 && !item.fields.some((f) => f.type !== "text") ? item : null;
}

let shelf = { at: 0, list: [] };
async function goods() {
  if (Date.now() - shelf.at > 60_000) {
    const list = await Promise.all(GOODS.map(async (good) => { const item = await sellable(good).catch(() => null); return item && { item: good.item, title: good.title, stars: good.stars, field: item.fields[0]?.label ?? null }; }));
    shelf = { at: Date.now(), list: list.filter(Boolean) };
  }
  return shelf.list;
}

async function buy(user, { item: id, player }) {
  const good = GOODS.find((g) => g.item === id), item = good && (await sellable(good));
  if (!item) return { error: "This item is not on sale right now." };
  const value = String(player ?? "").trim(), fields = item.fields.length ? { [item.fields[0].key]: value } : {};
  if (item.fields.length) {
    if (!value) return { error: `Fill in: ${item.fields[0].label}` };
    const check = await quick.players.check({ item_id: id, fields });
    if (check.status === "not_found" || check.status === "wrong_region") return { error: "The game does not know this player ID. Check it and try again." };
  }
  const order = randomBytes(12).toString("hex");
  db.prepare("INSERT INTO orders (id, user, item, title, fields, stars, state, made) VALUES (?, ?, ?, ?, ?, ?, 'new', ?)").run(order, user, id, good.title, JSON.stringify(fields), good.stars, Date.now());
  // XTR is the currency code of Telegram Stars.
  return { url: await tg("createInvoiceLink", { title: good.title.slice(0, 32), description: value ? `${good.title}, ${value}`.slice(0, 255) : good.title, payload: order, currency: "XTR", prices: [{ label: good.title.slice(0, 32), amount: good.stars }] }) };
}

/** With these answers nothing was bought and a repeat will not help. Any other failure leaves the order in the queue. */
const FINAL = ["out_of_stock", "price_above_max", "bad_fields", "item_not_found", "bad_quantity", "bad_request"];
async function carry(o) {
  if (o.state === "refund") {
    await tg("refundStarPayment", { user_id: o.user, telegram_payment_charge_id: o.charge }).catch((error) => { if (!/ALREADY_REFUNDED/.test(error.message)) throw error; });
    return move(o.id, ["refund"], "refunded");
  }
  try {
    // A repeat with the same reference returns the first order: a lost answer never buys twice.
    const ours = o.state === "paid"
      ? await tws.orders.create({ item_id: o.item, reference: o.id, max_unit_price_usd: cap(o.stars), fields: JSON.parse(o.fields) })
      : await tws.orders.get(o.tws_order);
    if (ours.status === "completed") move(o.id, ["paid", "sent"], "done", ours.id, ours.customer_text?.en ?? "Done.");
    else if (ours.status === "refunded") move(o.id, ["paid", "sent"], "refund", ours.id);
    else move(o.id, ["paid"], "sent", ours.id);
  } catch (error) {
    if (!(error instanceof TopupWholesaleError)) throw error;
    console.error(`${o.id}: ${error.code}`);
    if (o.state === "paid" && FINAL.includes(error.code)) move(o.id, ["paid"], "refund");
  }
}
let busy = false;
async function work() {
  if (busy) return;
  busy = true;
  try {
    for (const o of db.prepare("SELECT * FROM orders WHERE state IN ('paid', 'sent', 'refund') ORDER BY made").all()) await carry(o).catch((error) => console.error(`${o.id}: ${error.message}`));
    // The same result in the chat: the page may be closed by now.
    for (const o of db.prepare("SELECT * FROM orders WHERE state IN ('done', 'refunded') AND told = 0").all()) {
      await tg("sendMessage", { chat_id: o.user, text: o.state === "done" ? o.message : `${o.title}: we could not fulfil the order, your Stars are back.` }).catch((error) => console.error(error.message));
      db.prepare("UPDATE orders SET told = 1 WHERE id = ?").run(o.id);
    }
  } finally {
    busy = false;
  }
}
setInterval(() => void work().catch((error) => console.error("work:", error)), Number(env.SHOP_EVERY ?? 3) * 1000);

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Shop</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>body{margin:0;padding:16px;font:16px system-ui;background:var(--tg-theme-bg-color,#fff);color:var(--tg-theme-text-color,#111)}
section{padding:12px 0;border-bottom:1px solid var(--tg-theme-section-separator-color,#ddd)}h2{margin:0 0 8px;font-size:16px}
input,button{box-sizing:border-box;width:100%;min-height:44px;font:inherit;border-radius:10px;margin-top:8px}
input{border:1px solid var(--tg-theme-hint-color,#999);padding:0 12px;background:transparent;color:inherit}
button{border:0;background:var(--tg-theme-button-color,#2481cc);color:var(--tg-theme-button-text-color,#fff)}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style></head>
<body><main></main><h1 hidden style="font-size:18px">Your orders</h1><div id="orders"></div><script src="/app.js"></script></body></html>`;
const SCRIPT = `const app = window.Telegram.WebApp, main = document.querySelector("main"), head = document.querySelector("h1"), list = document.querySelector("#orders");
const call = async (path, body) => (await fetch(path, { method: body ? "POST" : "GET", headers: { authorization: "tma " + app.initData, "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
const el = (tag, text = "", props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);
const STATES = { paid: "Paid, we are placing the order", sent: "In progress", refund: "Not fulfilled, the Stars are on their way back", refunded: "The Stars are back" };
async function orders() {
  const rows = (await call("/orders")).orders ?? [];
  head.hidden = !rows.length;
  list.replaceChildren(...rows.map((o) => { const box = el("section"); box.append(el("h2", o.title), o.state === "done" ? el("pre", o.message) : el("p", STATES[o.state])); return box; }));
  if (rows.some((o) => ["paid", "sent", "refund"].includes(o.state))) setTimeout(orders, 3000);
}
async function start() {
  app.ready(); app.expand();
  const { goods, error } = await call("/goods");
  if (error) return main.replaceChildren(el("p", error));
  main.replaceChildren(...goods.map((g) => {
    const box = el("section"), input = g.field && el("input", "", { placeholder: g.field, maxLength: 120, ariaLabel: g.field }), button = el("button", "Buy for " + g.stars + " Stars"), note = el("p");
    button.onclick = async () => {
      button.disabled = true; note.textContent = "";
      const { url, error } = await call("/buy", { item: g.item, player: input?.value }).catch(() => ({ error: "No connection. Try again." }));
      button.disabled = false;
      if (error) return void (note.textContent = error);
      // paid here means that Telegram took the Stars. The order itself starts when the bot gets successful_payment.
      app.openInvoice(url, (status) => { if (status === "paid" || status === "pending") setTimeout(orders, 1500); });
    };
    box.append(el("h2", g.title), ...(input ? [input] : []), button, note);
    return box;
  }));
  if (!goods.length) main.append(el("p", "Nothing is on sale right now."));
  await orders();
}
start();`;

createServer(async (req, res) => {
  const send = (status, body, type = "application/json") => res.writeHead(status, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store", "content-security-policy": "default-src 'self'; script-src 'self' https://telegram.org; style-src 'unsafe-inline'; frame-ancestors https://web.telegram.org" }).end(type === "application/json" ? JSON.stringify(body) : body);
  try {
    if (req.method === "GET" && req.url.split("?")[0] === "/") return send(200, PAGE, "text/html");
    if (req.method === "GET" && req.url === "/app.js") return send(200, SCRIPT, "text/javascript");
    const user = visitor(String(req.headers.authorization ?? "").replace(/^tma /, ""));
    if (!user) return send(401, { error: "Close the shop and open it again from the chat." });
    if (req.method === "GET" && req.url === "/goods") return send(200, { goods: await goods() });
    if (req.method === "GET" && req.url === "/orders") return send(200, { orders: db.prepare("SELECT title, state, message FROM orders WHERE user = ? AND state != 'new' ORDER BY made DESC LIMIT 10").all(user.id) });
    if (req.method === "POST" && req.url === "/buy") {
      let raw = "";
      for await (const part of req) if ((raw += part).length > 10_000) return send(413, { error: "Too long." });
      return send(200, await buy(user.id, JSON.parse(raw)));
    }
    send(404, { error: "Not found." });
  } catch (error) {
    console.error("request:", error instanceof TopupWholesaleError ? error.code : error.message);
    if (!res.headersSent) send(500, { error: error instanceof TopupWholesaleError && error.code === "bad_fields" ? "Check the player ID and try again." : "Something went wrong. Try again in a minute." });
  }
}).listen(Number(env.PORT ?? 8080), () => console.log("started"));

// Telegram waits 10 seconds for this answer. Yes only when the item can be bought at once.
async function onPreCheckout(query) {
  const o = row(query.invoice_payload), good = o && GOODS.find((g) => g.item === o.item);
  const fine = o?.state === "new" && o.user === query.from.id && o.stars === query.total_amount && good && (await sellable({ ...good, stars: o.stars }).catch(() => null));
  await tg("answerPreCheckoutQuery", { pre_checkout_query_id: query.id, ok: Boolean(fine), ...(fine ? {} : { error_message: "This item is not on sale any more. Your Stars were not taken." }) });
}
async function onMessage(message) {
  const pay = message.successful_payment;
  if (pay) {
    db.prepare("UPDATE orders SET charge = ? WHERE id = ? AND charge IS NULL").run(pay.telegram_payment_charge_id, pay.invoice_payload);
    if (move(pay.invoice_payload, ["new"], "paid")) void work();
  } else if (message.text === "/terms") await tg("sendMessage", { chat_id: message.chat.id, text: TERMS });
  else if (message.text === "/paysupport") await tg("sendMessage", { chat_id: message.chat.id, text: SUPPORT });
  else if (message.text?.startsWith("/start")) await tg("sendMessage", { chat_id: message.chat.id, text: "Top-ups and gift cards. By paying you accept the /terms.", reply_markup: { inline_keyboard: [[{ text: "Open the shop", web_app: { url: env.APP_URL } }]] } });
}
for (let offset = 0; ; ) {
  let updates = [];
  try {
    updates = await tg("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "pre_checkout_query"] });
  } catch (error) {
    console.error(error.message);
    await new Promise((done) => setTimeout(done, 3000));
  }
  for (const update of updates) {
    // The payment is written to the database before offset moves on: a restart in between brings the update again.
    try {
      if (update.pre_checkout_query) await onPreCheckout(update.pre_checkout_query);
      else if (update.message) await onMessage(update.message);
    } catch (error) {
      console.error("update:", error.message);
    }
    offset = update.update_id + 1;
  }
}
