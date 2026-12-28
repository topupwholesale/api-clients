// A shop in a Discord server: /buy takes the order, the customer pays on your payment page, the bot sends the code in a direct message.
// Node.js 22.13 or newer and our library: npm install https://topupwholesale.com/sdk/topup-wholesale-1.0.0.tgz
//   1. Set DISCORD_APP_ID, DISCORD_PUBLIC_KEY, DISCORD_TOKEN, TWS_KEY, PAY_URL, PAY_SECRET and SHOP_GOODS='[{"item":"<item_id>","title":"PUBG Mobile, 60 UC","price":"1.20"}]'
//   2. node discord-bot.mjs register      adds /buy and /orders to Discord, repeat it after a change of SHOP_GOODS
//   3. node discord-bot.mjs               then give Discord the address https://your-domain/discord as Interactions Endpoint URL
import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { TopupWholesale, TopupWholesaleError } from "topup-wholesale";

const env = process.env, GOODS = JSON.parse(env.SHOP_GOODS ?? "[]");
const missing = ["DISCORD_APP_ID", "DISCORD_PUBLIC_KEY", "DISCORD_TOKEN", "TWS_KEY", "PAY_URL", "PAY_SECRET"].filter((name) => !env[name]);
if (missing.length || !GOODS.length) {
  console.error(`Set ${[...missing, ...(GOODS.length ? [] : ["SHOP_GOODS"])].join(", ")}. The lines at the top of this file show how.`);
  process.exit(1);
}
const tws = new TopupWholesale({ apiKey: env.TWS_KEY, baseUrl: env.TWS_API });

/** One call to Discord. A 429 says how long to wait, and we wait. */
async function discord(method, path, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${env.DISCORD_API ?? "https://discord.com/api/v10"}${path}`, {
      method, signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bot ${env.DISCORD_TOKEN}`, "content-type": "application/json", "user-agent": "DiscordBot (https://topupwholesale.com, 1.0)" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    if (res.status !== 429 || attempt > 3) throw new Error(`Discord ${method} ${path.replace(/[\w-]{40,}/g, "...")}: ${res.status} ${data.message ?? ""}`);
    await new Promise((done) => setTimeout(done, Number(data.retry_after ?? 1) * 1000));
  }
}

if (process.argv[2] === "register") {
  // Types: 1 is a slash command, 3 is a text option. Discord takes up to 25 choices in one option.
  await discord("PUT", `/applications/${env.DISCORD_APP_ID}/commands`, [
    { type: 1, name: "buy", description: "Buy a top-up or a gift card", options: [
      { type: 3, name: "item", description: "What to buy", required: true, choices: GOODS.slice(0, 25).map((g) => ({ name: g.title, value: g.item })) },
      { type: 3, name: "player_id", description: "Your player ID, for top-ups", max_length: 120 },
    ] },
    { type: 1, name: "orders", description: "Your last orders and their codes" },
  ]);
  console.log("commands are registered");
  process.exit(0);
}

const db = new DatabaseSync(env.SHOP_DB ?? "discord-shop.db");
db.exec(`PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, user TEXT NOT NULL, item TEXT NOT NULL, title TEXT NOT NULL, fields TEXT NOT NULL,
  price TEXT NOT NULL, state TEXT NOT NULL, tws_order TEXT, message TEXT, told INTEGER NOT NULL DEFAULT 0, made INTEGER NOT NULL)`);
/** Moves an order only from the states in `from`, so a repeat of the same news changes nothing. */
const move = (id, from, to, dmOrder = null, message = null) =>
  db.prepare(`UPDATE orders SET state = ?, tws_order = COALESCE(?, tws_order), message = COALESCE(?, message) WHERE id = ? AND state IN (${from.map(() => "?").join(", ")})`).run(to, dmOrder, message, id, ...from).changes === 1;

const TEXT = {
  new: "waiting for the payment", paid: "paid, we are placing the order", sent: "in progress", done: "done",
  refund: "not fulfilled, your money will be returned", refunded: "the money has been returned",
};
/** Codes go into a code block: outside of it Discord reads * and _ as formatting. */
const box = (message) => `done\n\`\`\`\n${message.replaceAll("```", "").slice(0, 1700)}\n\`\`\``;
const EPHEMERAL = 64; // only the customer sees the message

/** The public key of the application comes as 32 bytes in hex, Node.js wants them with this standard beginning. */
const discordKey = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(env.DISCORD_PUBLIC_KEY, "hex")]), format: "der", type: "spki" });
function fromDiscord(req, raw) {
  const signature = Buffer.from(String(req.headers["x-signature-ed25519"] ?? ""), "hex");
  return signature.length === 64 && verify(null, Buffer.concat([Buffer.from(String(req.headers["x-signature-timestamp"] ?? "")), raw]), discordKey, signature);
}

async function buy(event, user) {
  const option = (name) => String(event.data.options?.find((o) => o.name === name)?.value ?? "").trim();
  const say = (content, components = []) => discord("PATCH", `/webhooks/${env.DISCORD_APP_ID}/${event.token}/messages/@original`, { content, components });
  try {
    const good = GOODS.find((g) => g.item === option("item")), item = good && (await tws.items.get(good.item)), player = option("player_id");
    if (!item?.in_stock || Number(item.price_usd) > Number(good.price)) return await say("This item is not on sale right now.");
    if (item.fields.length > 1) return await say("This item needs more than a player ID, ask the owner of the shop."); // a modal window can ask for two fields
    if (item.fields.length && !player) return await say("Fill in player_id: this item is credited to a game account.");
    const fields = item.fields.length ? { [item.fields[0].key]: player } : {};
    let name = "";
    if (item.fields.length) {
      const check = await tws.players.check({ item_id: item.id, fields });
      if (check.status === "not_found" || check.status === "wrong_region") return await say("The game does not know this player ID. Check it and try again.");
      name = check.name ? ` for ${check.name}` : "";
    }
    const id = randomBytes(16).toString("hex");
    db.prepare("INSERT INTO orders (id, user, item, title, fields, price, state, made) VALUES (?, ?, ?, ?, ?, ?, 'new', ?)").run(id, user, item.id, good.title, JSON.stringify(fields), good.price, Date.now());
    // Your payment provider: here it takes the order and the amount in the address. Most of them want an invoice made through their API.
    const url = `${env.PAY_URL}?${new URLSearchParams({ order: id, amount: good.price })}`;
    await say(`${good.title}${name}. After the payment the result comes in a direct message, and /orders shows it too.`, [{ type: 1, components: [{ type: 2, style: 5, label: `Pay ${good.price} USD`, url }] }]);
  } catch (error) {
    console.error("buy:", error instanceof TopupWholesaleError ? error.code : error.message);
    await say(error instanceof TopupWholesaleError && error.code === "bad_fields" ? "Check the player ID and try again." : "Something went wrong. Try again in a minute.").catch(() => {});
  }
}

function orders(user) {
  const rows = db.prepare("SELECT * FROM orders WHERE user = ? ORDER BY made DESC LIMIT 5").all(user);
  let text = "";
  for (const row of rows) {
    const next = `${row.title}: ${row.state === "done" ? box(row.message) : TEXT[row.state]}\n\n`;
    if (text.length + next.length > 2000) break; // a message holds up to 2000 characters
    text += next;
  }
  return text || "You have no orders yet.";
}

/** With these answers nothing was bought and a repeat will not help. Any other failure leaves the order in the queue. */
const FINAL = ["out_of_stock", "price_above_max", "bad_fields", "item_not_found", "bad_quantity", "bad_request"];
async function carry(row) {
  try {
    // A repeat with the same reference returns the first order: a lost answer never buys twice. The cap is what the customer has paid.
    const ours = row.state === "paid"
      ? await tws.orders.create({ item_id: row.item, reference: row.id, max_unit_price_usd: row.price, fields: JSON.parse(row.fields) })
      : await tws.orders.get(row.tws_order);
    if (ours.status === "completed") move(row.id, ["paid", "sent"], "done", ours.id, ours.customer_text?.en ?? "Done.");
    else if (ours.status === "refunded") move(row.id, ["paid", "sent"], "refund", ours.id);
    else move(row.id, ["paid"], "sent", ours.id);
  } catch (error) {
    if (!(error instanceof TopupWholesaleError)) throw error;
    console.error(`${row.id}: ${error.code}`);
    if (row.state === "paid" && FINAL.includes(error.code)) move(row.id, ["paid"], "refund");
  }
}
async function tell(row) {
  if (row.state === "refund") console.log(`refund ${row.id} ${row.price}`); // return the money at your payment provider
  try {
    const chat = await discord("POST", "/users/@me/channels", { recipient_id: row.user });
    await discord("POST", `/channels/${chat.id}/messages`, { content: `${row.title}: ${row.state === "done" ? box(row.message) : TEXT.refund}` });
  } catch (error) {
    console.error(error.message); // direct messages can be closed: the customer has /orders
  }
  db.prepare("UPDATE orders SET told = 1 WHERE id = ?").run(row.id);
}
let busy = false;
async function work() {
  if (busy) return;
  busy = true;
  try {
    for (const row of db.prepare("SELECT * FROM orders WHERE state IN ('paid', 'sent') ORDER BY made").all()) await carry(row);
    for (const row of db.prepare("SELECT * FROM orders WHERE state IN ('done', 'refund') AND told = 0").all()) await tell(row);
  } catch (error) {
    console.error("work:", error);
  } finally {
    busy = false;
  }
}
setInterval(work, Number(env.SHOP_EVERY ?? 5) * 1000);

createServer(async (req, res) => {
  const answer = (status, data) => res.writeHead(status, { "content-type": "application/json" }).end(data ? JSON.stringify(data) : "");
  try {
    const parts = [];
    let size = 0;
    for await (const part of req) { size += part.length; if (size > 100_000) return answer(413); parts.push(part); }
    const raw = Buffer.concat(parts);
    if (req.method === "POST" && req.url === "/discord") {
      if (!fromDiscord(req, raw)) return answer(401); // Discord sends wrong signatures on purpose and switches the address off if they pass
      const event = JSON.parse(raw), user = event.member?.user?.id ?? event.user?.id;
      if (event.type === 1) return answer(200, { type: 1 });
      if (event.type !== 2) return answer(400);
      if (event.data.name === "orders") return answer(200, { type: 4, data: { content: orders(user), flags: EPHEMERAL } });
      // Discord waits 3 seconds for the first answer: "thinking" now, the text after our checks.
      answer(200, { type: 5, data: { flags: EPHEMERAL } });
      return await buy(event, user);
    }
    if (req.method === "POST" && req.url === "/paid") {
      // The answer of the payment provider: {"order": "...", "amount": "1.20"} signed with HMAC-SHA256. Yours may sign it another way.
      const want = Buffer.from(createHmac("sha256", env.PAY_SECRET).update(raw).digest("hex")), got = Buffer.from(String(req.headers["x-pay-signature"] ?? ""));
      if (want.length !== got.length || !timingSafeEqual(want, got)) return answer(401);
      const news = JSON.parse(raw), row = db.prepare("SELECT * FROM orders WHERE id = ?").get(String(news.order));
      if (!row || Number(news.amount) !== Number(row.price)) { console.error(`payment does not match: ${news.order}`); return answer(409); }
      if (move(row.id, ["new"], "paid")) void work();
      return answer(200);
    }
    answer(404);
  } catch (error) {
    console.error("request:", error.message);
    if (!res.headersSent) answer(500);
  }
}).listen(Number(env.PORT ?? 8080), () => console.log("started"));
