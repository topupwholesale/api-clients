// Sell one item: place the order, repeat safely after a failure, wait for the result.
// Node.js 20 or newer, no packages.
//   TWS_KEY=twk_test_... node order.mjs <item_id> <your_order_id> <max_price_usd> [field=value ...]
//   TWS_KEY=twk_test_... node order.mjs cmxywpn8r02pirx9eoght53f2 shop-58213 0.95 userid=5123456789
// The item id here is an example. Yours are the first column of prices.csv, which pricelist.mjs writes.

const API = process.env.TWS_API ?? "https://topupwholesale.com/api/v1";
const KEY = process.env.TWS_KEY;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// One call to the API. A lost connection, a 5xx and a 429 are repeated.
// Repeating POST /orders is safe: the same reference returns the first order, a second one is never made.
async function call(method, path, body) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      if (attempt >= 5) throw error;
      await sleep(attempt * 2000);
      continue;
    }
    if (res.status === 429 || (res.status >= 500 && attempt < 5)) {
      await sleep((Number(res.headers.get("retry-after")) || attempt * 2) * 1000);
      continue;
    }
    return { status: res.status, data: await res.json().catch(() => ({})) };
  }
}

// Returns the order: completed, refunded, or still processing after three minutes.
async function buy({ itemId, reference, maxPrice, fields }) {
  const made = await call("POST", "/orders", {
    item_id: itemId,
    reference, // your own order id, it is what makes a repeat safe
    max_unit_price_usd: maxPrice, // if our price is higher now, nothing is bought
    fields, // what the item asks for, see fields of the item. Codes and keys need none
  });
  if (made.status !== 200 && made.status !== 201) {
    // Decide by error.code. price_above_max: error.unit_price_usd is the price now.
    // insufficient_funds: top up the balance. out_of_stock: take the item off sale.
    // bad_fields: error.fields names what the customer typed wrong.
    const failure = new Error(made.data.error?.message ?? `HTTP ${made.status}`);
    failure.code = made.data.error?.code;
    failure.details = made.data.error;
    throw failure;
  }
  let order = made.data;
  const deadline = Date.now() + 180_000;
  while (order.status === "processing" && Date.now() < deadline) {
    await sleep(5000);
    const fresh = await call("GET", `/orders/${order.id}`);
    if (fresh.status === 200) order = fresh.data;
  }
  return order;
}

const [itemId, reference, maxPrice, ...pairs] = process.argv.slice(2);
if (!KEY || !maxPrice) {
  console.error("Set TWS_KEY and pass <item_id> <your_order_id> <max_price_usd>. The third line of this file shows how.");
  process.exit(1);
}
const fields = Object.fromEntries(pairs.map((pair) => pair.split(/=(.*)/s).slice(0, 2)));

try {
  const order = await buy({ itemId, reference, maxPrice, fields });
  if (order.status === "completed") {
    console.log(`completed ${order.number}`);
    // A card or a key: the codes are in delivery. A top-up has none, the game account is already credited.
    for (const code of order.delivery ?? []) console.log(code.value);
    // A ready message for your customer, in English and in Russian.
    if (order.customer_text) console.log(order.customer_text.en);
  } else if (order.status === "refunded") {
    // Not fulfilled. The whole amount is back on your balance, so refund your customer.
    console.log(`refunded ${order.number}: ${order.error}`);
  } else {
    // Still processing. Do not send it again and do not refund your customer yet:
    // the order.completed or order.refunded webhook tells how it ended.
    console.log(`processing ${order.number}`);
  }
} catch (failure) {
  console.log(`not created: ${failure.code ?? failure.message}`);
  process.exitCode = 1;
}
