import { TopupWholesaleError, verifyWebhook } from "topup-wholesale";
import { result, settings } from "../../../lib/store";

export async function POST(req: Request) {
  try {
    const event = await verifyWebhook({ body: await req.text(), headers: req.headers, secret: settings().webhookSecret });
    if (event.event === "order.completed" || event.event === "order.refunded") result(event.data);
  } catch (error) {
    if (error instanceof TopupWholesaleError) return new Response(null, { status: 401 });
    throw error;
  }
  return new Response(null, { status: 200 });
}
