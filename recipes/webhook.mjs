// Receive our webhooks: check the signature, answer at once, handle each event one time.
// Node.js 20 or newer, no packages.
//   TWS_WEBHOOK_SECRET=whsec_... PORT=8080 node webhook.mjs
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const SECRET = process.env.TWS_WEBHOOK_SECRET;
// With an empty secret anyone could sign an event, so the server does not start without one.
if (!SECRET) {
  console.error("Set TWS_WEBHOOK_SECRET: the signing secret of your webhook address.");
  process.exit(1);
}
// Ids of the events already handled. Here they live in memory: keep them in your database.
const handled = new Set();

// raw is the body exactly as it arrived, before JSON.parse.
function isOurs(raw, headers) {
  const timestamp = String(headers["x-tws-timestamp"] ?? "");
  if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false; // older than five minutes
  const want = "sha256=" + createHmac("sha256", SECRET).update(`${timestamp}.${raw}`).digest("hex");
  const got = String(headers["x-tws-signature"] ?? "");
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

function handle({ event, data, test }) {
  if (event === "order.completed") {
    // Deliver to your customer. data is the order: codes are in delivery, a ready message in customer_text.
    console.log(`completed ${data.reference}${test ? " (test)" : ""}`);
  } else if (event === "order.refunded") {
    // Not fulfilled, the money is back on your balance: refund your customer.
    console.log(`refunded ${data.reference}: ${data.error}`);
  } else if (event === "balance.low") {
    console.log(`balance is low: ${data.balance_usd}`);
  } else {
    // New events may appear. Answer 2xx to the ones you do not know.
    console.log(`skipped ${event}`);
  }
}

createServer((req, res) => {
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > 1_000_000) req.destroy();
    else chunks.push(chunk);
  });
  req.on("end", () => {
    const raw = Buffer.concat(chunks).toString("utf8");
    if (req.method !== "POST" || !isOurs(raw, req.headers)) {
      res.writeHead(401).end();
      return;
    }
    // Answer first: we wait 10 seconds, then send the event again. Do the slow work after.
    res.writeHead(200).end();
    const event = JSON.parse(raw);
    if (handled.has(event.id)) return; // a repeat carries the same id
    handled.add(event.id);
    handle(event);
  });
}).listen(Number(process.env.PORT ?? 8080), () => console.log("listening"));
