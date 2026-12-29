// A shop in a Telegram bot: the buyer pays in Telegram Stars, the bot buys the item from us and delivers it.
// Node.js 20 or newer, no packages.
//   TG_TOKEN=123456:ABC... TWS_KEY=twk_test_... SHOP_GOODS='[{"item":"<item_id>","title":"PUBG Mobile, 60 UC","stars":80}]' node telegram-stars-bot.mjs
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const API = process.env.TWS_API ?? "https://topupwholesale.com/api/v1";
const KEY = process.env.TWS_KEY;
const TG = `${process.env.TG_API ?? "https://api.telegram.org"}/bot${process.env.TG_TOKEN}`;

// What the bot sells: our item id, the title for the buyer and your price in Stars.
// Item ids are the first column of prices.csv, which pricelist.mjs writes.
// The bot fits items that ask for one value (a player ID) and items that ask for nothing (codes).
const GOODS = JSON.parse(process.env.SHOP_GOODS ?? "[]");
if (!process.env.TG_TOKEN || !KEY || !GOODS.length) {
  console.error("Set TG_TOKEN, TWS_KEY and SHOP_GOODS. The third line of this file shows how.");
  process.exit(1);
}
// Telegram pays a developer 0.013 USD for one Star (Bot Developer Terms, 6.2.4). We never buy above that.
const USD_PER_STAR = 0.013;
const cap = (stars) => (stars * USD_PER_STAR).toFixed(3);

// Every text the buyer sees. Translate them here.
const TEXT = {
  menu: "What would you like to buy? By paying you accept the /terms.",
  hint: "Send /start to see the goods.",
  ask: (label) => `Send your ${label}.`,
  noPlayer: "There is no player with this ID. Check it and send it again.",
  gone: "This item is not available now. Send /start to choose again.",
  done: "Done.",
  back: "The order was not fulfilled. Your Stars are back.",
  support: "Write to @your_support about an order or a payment. Telegram support does not handle purchases made in this bot.",
  terms: "The goods are digital and go to the game account you name. If an order is not fulfilled, the Stars come back.",
};

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function tg(method, params = {}) {
  const res = await fetch(`${TG}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(60_000),
  });
  const answer = await res.json();
  if (!answer.ok) throw new Error(`${method}: ${answer.description}`);
  return answer.result;
}

// One call to our API. Throws when there is no answer, returns { status, data } when there is one.
async function tws(method, path, body, timeout = 30_000) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (res.status === 429 || res.status >= 500) throw new Error(`${path}: HTTP ${res.status}`);
  return { status: res.status, data: await res.json() };
}

// Payments by reference. They are saved to a file, so a restart loses nothing.
// A finished payment stays for two days: Telegram keeps an update it could not hand over for 24 hours,
// and the same payment arriving again must not start a second purchase.
const FILE = "paid.json";
const KEEP_MS = 2 * 86_400_000;
const paid = new Map(existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : []);
// Written whole and then renamed, so a crash never leaves half a file. Only the owner of the file can read it.
const save = () => {
  writeFileSync(`${FILE}.tmp`, JSON.stringify([...paid]), { mode: 0o600 });
  renameSync(`${FILE}.tmp`, FILE);
};

// chat id -> the item the buyer chose and the name of the value we wait for
const asked = new Map();

function invoice(chat, good, fields, player) {
  return tg("sendInvoice", {
    chat_id: chat,
    title: good.title.slice(0, 32),
    description: player ? `${good.title}. Player: ${player}`.slice(0, 255) : good.title,
    payload: JSON.stringify({ item: good.item, fields }), // comes back with the payment, up to 128 bytes
    provider_token: "", // empty for Telegram Stars
    currency: "XTR",
    prices: [{ label: good.title, amount: good.stars }], // one line, the amount is in Stars
  });
}

async function onPick(query) {
  await tg("answerCallbackQuery", { callback_query_id: query.id });
  const chat = query.message.chat.id;
  const good = GOODS[Number(query.data)];
  if (!good) return;
  const item = await tws("GET", `/items/${good.item}`);
  if (item.status !== 200 || !item.data.in_stock) return tg("sendMessage", { chat_id: chat, text: TEXT.gone });
  const field = item.data.fields[0];
  if (!field) return invoice(chat, good, {});
  asked.set(chat, { good, key: field.key });
  return tg("sendMessage", { chat_id: chat, text: TEXT.ask(field.label) });
}

async function onMessage(message) {
  const chat = message.chat.id;
  const text = (message.text ?? "").trim();
  if (message.successful_payment) return onPaid(message);
  if (text === "/start") {
    asked.delete(chat);
    const buttons = GOODS.map((good, i) => [{ text: `${good.title}, ${good.stars} Stars`, callback_data: String(i) }]);
    return tg("sendMessage", { chat_id: chat, text: TEXT.menu, reply_markup: { inline_keyboard: buttons } });
  }
  // Telegram requires a bot that takes Stars to answer these three commands.
  if (text === "/paysupport" || text === "/support") return tg("sendMessage", { chat_id: chat, text: TEXT.support });
  if (text === "/terms") return tg("sendMessage", { chat_id: chat, text: TEXT.terms });
  const waiting = asked.get(chat);
  if (!waiting || !text) return tg("sendMessage", { chat_id: chat, text: TEXT.hint });
  if (text.length > 40) return tg("sendMessage", { chat_id: chat, text: TEXT.noPlayer });
  // The buyer sent the player ID. Look the player up before taking the money:
  // a top-up sent to a wrong but existing ID cannot be taken back.
  const fields = { [waiting.key]: text };
  const check = await tws("POST", "/players/check", { item_id: waiting.good.item, fields });
  const status = check.data.status;
  if (status === "not_found" || status === "wrong_region") return tg("sendMessage", { chat_id: chat, text: TEXT.noPlayer });
  asked.delete(chat);
  return invoice(chat, waiting.good, fields, check.data.name);
}

// Telegram waits 10 seconds for this answer, then cancels the payment.
// It is the last look before the money moves: the item is in stock and our price is under your cap.
async function onPreCheckout(query) {
  let fine = false;
  try {
    const { item: id } = JSON.parse(query.invoice_payload);
    const good = GOODS.find((one) => one.item === id);
    const item = await tws("GET", `/items/${id}`, undefined, 7000);
    fine = query.total_amount === good.stars && item.status === 200 && item.data.in_stock && Number(item.data.price_usd) <= Number(cap(good.stars));
  } catch {}
  return tg("answerPreCheckoutQuery", { pre_checkout_query_id: query.id, ok: fine, ...(fine ? {} : { error_message: TEXT.gone }) });
}

// The Stars have arrived. Write the payment down first, then carry it to an end in work().
function onPaid(message) {
  const pay = message.successful_payment;
  const { item, fields } = JSON.parse(pay.invoice_payload);
  // The charge id is one per payment. A reference made from it means one payment never buys twice,
  // even if Telegram sends the update again or the bot restarts halfway.
  const reference = "tg-" + createHash("sha256").update(pay.telegram_payment_charge_id).digest("hex").slice(0, 40);
  if (paid.has(reference)) return work(); // this payment is already written down
  paid.set(reference, {
    item,
    fields,
    cap: cap(pay.total_amount), // counted from the Stars the buyer has paid
    chat: message.chat.id,
    user: message.from.id,
    charge: pay.telegram_payment_charge_id,
    lang: message.from.language_code === "ru" ? "ru" : "en",
    order: null, // our order id, once the order is made
    back: false, // true: the Stars go back, nothing is bought for this payment any more
    reason: "",
    done: 0, // when the payment came to its end
  });
  save();
  return work();
}

async function giveBack(entry) {
  try {
    await tg("refundStarPayment", { user_id: entry.user, telegram_payment_charge_id: entry.charge });
  } catch (error) {
    // The turn before stopped between the refund and the message.
    if (!/ALREADY_REFUNDED/.test(error.message)) throw error;
  }
  await tg("sendMessage", { chat_id: entry.chat, text: entry.reason ? `${TEXT.back} ${entry.reason}` : TEXT.back });
}

// Carries every payment to an end: the item is delivered or the Stars are back.
// A failure of the network or of our API leaves the payment for the next turn.
let busy = false;
async function work() {
  if (busy) return;
  busy = true;
  try {
    for (const [reference, entry] of paid) {
      if (entry.done) {
        if (Date.now() - entry.done > KEEP_MS) paid.delete(reference);
        continue;
      }
      try {
        let order;
        if (entry.back) {
          // The refund began on a turn before and did not finish.
        } else if (!entry.order) {
          const made = await tws("POST", "/orders", { item_id: entry.item, fields: entry.fields, reference, max_unit_price_usd: entry.cap });
          if (made.status === 200 || made.status === 201) {
            order = made.data;
            entry.order = order.id;
          } else {
            // Refused and not charged: the price went above the cap, the item sold out, the balance is empty.
            console.error(`${reference}: ${made.data.error?.code}`);
            entry.back = true;
          }
          save();
        } else {
          const fresh = await tws("GET", `/orders/${entry.order}`);
          if (fresh.status !== 200) continue;
          order = fresh.data;
        }
        if (order?.status === "refunded") {
          // We did not fulfil the order and your balance is whole again, so the buyer gets the Stars back.
          entry.back = true;
          entry.reason = order.error ?? "";
          save();
        }
        if (entry.back) await giveBack(entry);
        // customer_text is a ready message with the codes or with what was credited.
        else if (order.status === "completed") await tg("sendMessage", { chat_id: entry.chat, text: order.customer_text?.[entry.lang] ?? TEXT.done });
        else continue; // processing: look again on the next turn
        entry.done = Date.now();
        save();
      } catch (error) {
        console.error(`${reference}: ${error.message}`);
      }
    }
  } finally {
    busy = false;
  }
}
// With many orders at once, take the order.completed and order.refunded webhooks in place of this timer.
setInterval(work, 5000);

console.log("started");
let offset = 0;
for (;;) {
  let updates = [];
  try {
    updates = await tg("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "callback_query", "pre_checkout_query"] });
  } catch (error) {
    console.error(error.message);
    await sleep(3000);
  }
  for (const update of updates) {
    offset = update.update_id + 1;
    const job = update.pre_checkout_query ? onPreCheckout(update.pre_checkout_query)
      : update.callback_query ? onPick(update.callback_query)
      : update.message ? onMessage(update.message)
      : null;
    job?.catch((error) => console.error(error.message));
  }
}
