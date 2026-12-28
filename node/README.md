# Topup Wholesale for Node.js

Client for the Topup Wholesale API: game top-ups, gift cards and keys at wholesale prices. Node.js 20.3 or newer, no dependencies, types inside.

    npm install https://topupwholesale.com/sdk/topup-wholesale-1.0.0.tgz

```js
import { TopupWholesale, TopupWholesaleError } from "topup-wholesale";

const tws = new TopupWholesale({ apiKey: process.env.TWS_KEY });

// item: which pack to buy, orderId: the order of your store, player: what the customer typed.
export async function buy(item, orderId, player) {
  try {
    const order = await tws.orders.create({
      item_id: item.id,
      reference: orderId, // the same id again returns the first order, nothing is bought twice
      max_unit_price_usd: item.price_usd, // if our price is higher now, nothing is charged
      fields: { userid: player },
    });
    const done = await tws.orders.wait(order.id);
    return done.status; // completed, refunded, or processing after three minutes
  } catch (error) {
    if (error instanceof TopupWholesaleError) return error.code; // out_of_stock, insufficient_funds, bad_fields
    throw error;
  }
}
```

A test key (twk_test_...) has its own money and the same catalog. Every method, webhooks and errors: https://topupwholesale.com/api-docs/sdk
