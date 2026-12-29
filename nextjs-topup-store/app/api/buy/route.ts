import { randomBytes } from "node:crypto";
import { TopupWholesaleError } from "topup-wholesale";
import { cents, client, db, money, onSale, settings } from "../../../lib/store";

const say = (status: number, text: string) => new Response(text, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: Request) {
  const form = await req.formData().catch(() => new FormData()), text = (name: string) => String(form.get(name) ?? "").trim();
  const item = onSale().find((one) => one.id === text("item"));
  if (!item) return say(409, "This item is not on sale right now.");
  const fields = Object.fromEntries(item.fields.map((f) => [f.key, text(f.key)]));
  if (Object.values(fields).some((value) => !value || value.length > 120)) return say(400, "Fill in every field.");
  if (item.fields.length) {
    // A wrong ID is cheaper to catch before the payment. unsupported and unavailable do not stop the sale.
    try {
      const { status } = await client(true).players.check({ item_id: item.id, fields });
      if (status === "not_found" || status === "wrong_region") return say(400, "The game does not know this player ID. Check it and try again.");
    } catch (error) {
      if (error instanceof TopupWholesaleError && error.code === "bad_fields") return say(400, "Check the player ID and try again.");
    }
  }
  const { markup, payUrl } = settings();
  // The id opens the page with the code, so it is random and long.
  const id = randomBytes(16).toString("base64url"), price = money(cents(item.price_usd, markup));
  db().prepare("INSERT INTO orders (id, item, title, fields, price, state, made) VALUES (?, ?, ?, ?, ?, 'new', ?)")
    .run(id, item.id, `${item.product_name}, ${item.name}`, JSON.stringify(fields), price, Date.now());
  // Your payment provider: here it takes the order and the amount in the address. Most of them want an invoice made through their API.
  return new Response(null, { status: 303, headers: { location: `${payUrl}?${new URLSearchParams({ order: id, amount: price })}` } });
}
