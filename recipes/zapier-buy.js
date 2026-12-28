// Code by Zapier, action "Run JavaScript": buys one item for a paid order of your shop. Paste the whole file into the Code field.
// Input Data, the names on the left exactly as here:
//   api_key        your key, twk_test_... for the first runs
//   item_id        our item id, from the price list or from GET /products/{id}
//   reference      the order number of your shop. A second run with the same number finds the first order and buys nothing
//   max_price_usd  your cap on our price of one piece, for example 1.05
//   field_...      what the item asks for, one row per field: field_player_id for the field player_id. A code needs none
const API = "https://topupwholesale.com/api/v1"; // TWS_API
const { api_key, item_id, reference, max_price_usd } = inputData;
if (!api_key || !item_id || !reference || !max_price_usd) throw new Error("Fill in api_key, item_id, reference and max_price_usd in Input Data.");

const fields = {};
for (const [name, value] of Object.entries(inputData)) if (name.startsWith("field_") && value) fields[name.slice(6)] = String(value).trim();

let status = 0, answer = {};
for (let attempt = 0; attempt < 2; attempt++) {
  if (attempt) await new Promise((done) => setTimeout(done, 2000));
  try {
    const res = await fetch(`${API}/orders`, {
      method: "POST", signal: AbortSignal.timeout(10_000), // two tries fit into the 30 seconds of a Code step
      headers: { authorization: `Bearer ${api_key}`, "content-type": "application/json" },
      body: JSON.stringify({ item_id, reference: String(reference), max_unit_price_usd: String(max_price_usd), fields }),
    });
    status = res.status;
    answer = await res.json();
    if (status < 500 && status !== 429) break;
  } catch (failure) {
    status = 0; // no answer: the order may exist already, so ask again with the same reference
    answer = { error: { code: "no_answer", message: String(failure.message) } };
  }
}
// The step fails, and Zapier can replay it: the reference is the same, so a replay does not buy twice.
if (status === 0 || status === 429 || status >= 500) throw new Error(`Try again later: ${answer.error?.code ?? status}`);

// ordered is "yes" when the order exists. With "no" nothing was bought: tell yourself or refund the customer.
output = status < 300
  ? { ordered: "yes", order_id: answer.id, order_number: answer.number, status: answer.status, total_usd: answer.total_usd, reason: "", explanation: "" }
  : { ordered: "no", order_id: "", order_number: "", status: "", total_usd: "", reason: answer.error?.code ?? String(status), explanation: answer.error?.message ?? "" };
