# Topup Wholesale API clients

Clients and ready examples for the [Topup Wholesale](https://topupwholesale.com) API. Topup Wholesale is a wholesale catalog for resellers of digital goods: game top-ups by player ID, gift cards, subscriptions, Telegram Stars, game keys and Steam gifts. Prices are in USD, the balance is topped up in USDT, orders are placed from the dashboard or by API.

| Folder | What is inside | Needs |
| --- | --- | --- |
| [`node`](node) | Client for Node.js with TypeScript types, `import` and `require` | Node.js 20.3 or newer, also Deno and Bun |
| [`python`](python) | Client for Python with types and a second client for asyncio | Python 3.9 or newer |
| [`php`](php) | Client for PHP in one file | PHP 7.4 or newer with curl |
| [`recipes`](recipes) | Working examples: a Telegram bot, a Discord bot, a store on Next.js, delivery for Shopify and OpenCart, a price list export, a counter for a shop | see each file |

The clients have no dependencies. The same methods exist in all three: catalog, price list, player check, orders, customer links, webhooks, balance and USDT top-ups.

## Install

    npm install https://topupwholesale.com/sdk/topup-wholesale-1.0.0.tgz
    pip install https://topupwholesale.com/sdk/topup_wholesale-1.0.0-py3-none-any.whl
    curl -O https://topupwholesale.com/sdk/topup-wholesale-php-1.0.0.zip

## First order

```js
import { TopupWholesale } from "topup-wholesale";

const tws = new TopupWholesale({ apiKey: process.env.TWS_KEY });
const order = await tws.orders.create({
  item_id: "ITEM_ID",
  reference: "your-order-1", // the same reference again returns the first order, nothing is bought twice
  fields: { userid: "PLAYER_ID" },
});
console.log((await tws.orders.wait(order.id)).status);
```

A test key (`twk_test_...`) has its own money and the same catalog, so the whole flow can be checked without spending the balance.

## Postman

The file [postman/topup-wholesale.postman_collection.json](postman/topup-wholesale.postman_collection.json) holds every API request, grouped as in the documentation. Import it into Postman, put a test key into the `api_key` variable and send `GET /balance`.

## For AI agents

The API has a remote MCP server at `https://topupwholesale.com/api/mcp`. It is listed in the official MCP registry as `com.topupwholesale/reseller`. An agent can search the catalog, check a player ID, place an order and read the balance with the same account and limits as an API key.

## Documentation

- API reference: https://topupwholesale.com/api-docs
- Clients and every method: https://topupwholesale.com/api-docs/sdk
- OpenAPI description: https://topupwholesale.com/openapi.json
- Catalog and prices for programs: https://topupwholesale.com/llms.txt

## License

MIT
