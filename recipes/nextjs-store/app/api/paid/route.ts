import { createHmac, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { carry, cents, client, move, order, settings } from "../../../lib/store";

// The answer of the payment provider: {"order": "...", "amount": "1.12"} signed with HMAC-SHA256. Yours may sign it another way.
export async function POST(req: Request) {
  const raw = await req.text(); // the signature covers the body as it arrived
  const want = Buffer.from(createHmac("sha256", settings().paySecret).update(raw).digest("hex")), got = Buffer.from(req.headers.get("x-pay-signature") ?? "");
  if (want.length !== got.length || !timingSafeEqual(want, got)) return new Response(null, { status: 401 });
  const news = JSON.parse(raw) as { order: string; amount: string }, row = order(String(news.order));
  if (!row || !/^\d+(\.\d+)?$/.test(String(news.amount)) || cents(String(news.amount), 0) !== cents(row.price, 0)) {
    console.error(`payment does not match: ${news.order}`);
    return new Response(null, { status: 409 });
  }
  // The provider gets its answer at once, the purchase goes after it. If the server stops here, the watcher picks the order up.
  if (move(row.id, ["new"], "paid")) after(() => carry(client(true), { ...row, state: "paid" }));
  return new Response(null, { status: 200 });
}
