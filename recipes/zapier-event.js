// Code by Zapier, action "Run JavaScript": takes our event after the trigger "Catch Raw Hook" and gives the next steps a finished order.
// Input Data, the names on the left exactly as here:
//   raw        Raw Body of the trigger
//   timestamp  the header x-tws-timestamp of the trigger
//   signature  the header x-tws-signature of the trigger
//   secret     the signing secret of the webhook address, whsec_...
//   api_key    your key. A read-only key is enough here
const API = "https://topupwholesale.com/api/v1"; // TWS_API
const { createHmac, timingSafeEqual } = require("crypto");
const { raw = "", timestamp = "", signature = "", secret, api_key } = inputData;
if (!secret || !api_key) throw new Error("Fill in secret and api_key in Input Data.");

const want = Buffer.from("sha256=" + createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex")), got = Buffer.from(signature);
if (got.length !== want.length || !timingSafeEqual(got, want)) throw new Error("The signature does not match. This is not our event, or the secret is wrong.");

const event = JSON.parse(raw);
if (event.event !== "order.completed" && event.event !== "order.refunded") {
  output = { result: "skip", event: event.event }; // balance.low and the rest: the next step filters them out
} else {
  // Zapier may hold an event for a while, so the state of the order is asked again: the event only says which order to look at.
  const res = await fetch(`${API}/orders/${event.data.id}`, { headers: { authorization: `Bearer ${api_key}` }, signal: AbortSignal.timeout(10_000) });
  const order = await res.json();
  if (!res.ok) throw new Error(`The order was not read: ${order.error?.code ?? res.status}`);
  output = {
    result: order.status === "completed" ? "deliver" : order.status === "refunded" ? "refund" : "skip",
    event: event.event, reference: order.reference, order_id: order.id, order_number: order.number, item: `${order.product_name}, ${order.item_name}`,
    codes: (order.delivery ?? []).map((code) => [code.value, code.pin && `PIN ${code.pin}`].filter(Boolean).join(" ")).join("\n"),
    message_en: order.customer_text?.en ?? "", message_ru: order.customer_text?.ru ?? "",
    reason: order.error ?? "",
  };
}
