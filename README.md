# Topup Wholesale API clients

Clients and ready examples for the [Topup Wholesale](https://topupwholesale.com) API. Topup Wholesale is a wholesale catalog for resellers of digital goods: game top-ups by player ID, gift cards, subscriptions, Telegram Stars, game keys and Steam gifts. Prices are in USD, the balance is topped up in USDT, orders are placed from the dashboard or by API.

| Folder | What is inside | Needs |
| --- | --- | --- |
| [`node`](node) | Client for Node.js with TypeScript types, `import` and `require` | Node.js 20.3 or newer, also Deno and Bun |
| [`python`](python) | Client for Python with types and a second client for asyncio | Python 3.9 or newer |
| [`php`](php) | Client for PHP in one file | PHP 7.4 or newer with curl |
| [`go`](go) | Client for Go with types, standard library only | Go 1.21 or newer |
| [`woocommerce`](woocommerce) | Plugin for WooCommerce: imports products, counts prices with your markup, checks the player ID, delivers paid orders | WordPress 6.6 or newer with WooCommerce, PHP 7.4 or newer |
| [`game-topup-website-template`](game-topup-website-template) | Website that sells game top-ups and gift cards: home page, game pages, player ID check, orders, admin page | PHP 8 or newer with SQLite, cron |
| [`nextjs-topup-store`](nextjs-topup-store) | The same kind of store on Next.js and TypeScript | Node.js 22.13 or newer |
| [`telegram-shop-bot`](telegram-shop-bot) | Store in Telegram, a chat bot and a mini app: payment in Stars, delivery of codes and top-ups | Node.js 20 or newer |
| [`discord-shop-bot`](discord-shop-bot) | Store in a Discord server: `/buy`, a payment page, the code in a direct message | Node.js 22.13 or newer |
| [`sellauth`](sellauth) | Dynamic delivery for a SellAuth store | Node.js 20 or newer |
| [`recipes`](recipes) | Working examples: a store in one Python or PHP file, delivery for Shopify and OpenCart, a price list export, a counter for a shop | see each file |

The clients have no dependencies. The same methods exist in Node.js, Python, PHP and Go: catalog, price list, player check, orders, customer links, webhooks, balance and USDT top-ups.

## Install

    npm install https://topupwholesale.com/sdk/topup-wholesale-1.0.0.tgz
    pip install https://topupwholesale.com/sdk/topup_wholesale-1.0.0-py3-none-any.whl
    curl -O https://topupwholesale.com/sdk/topup-wholesale-php-1.0.0.zip
    go get github.com/topupwholesale/api-clients/go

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

The open catalog has its own MCP server at `https://topupwholesale.com/api/mcp/catalog`. It needs no account and no key: an agent can search products, read prices in USD and look up the API reference. In the official MCP registry it is `com.topupwholesale/catalog`.

The server for an account is at `https://topupwholesale.com/api/mcp`. It is listed in the official MCP registry as `com.topupwholesale/reseller`. An agent can search the catalog, check a player ID, place an order and read the balance with the same account and limits as an API key.

## Prices

The [price list](https://topupwholesale.com/prices) is open without an account, also as [CSV](https://topupwholesale.com/export/prices.csv?lang=en) and [JSON](https://topupwholesale.com/export/prices.json?lang=en).

On 30 December 2026 our price was the lowest on 82 of 106 items that six other stores sell to resellers too. The [table of supplier prices](https://topupwholesale.com/prices/suppliers) names the stores and shows the rows where another one is cheaper. The same numbers are in the folder [`prices`](prices), as a table and as a CSV file.

| PUBG Mobile, 30 December 2026 | Our price |
| --- | --- |
| 60 UC | $0.88 |
| 325 UC | $4.41 |
| 660 UC | $8.81 |

A new account pays these prices during the 3-day trial, and the Max plan ($10 a month) pays them after it.

## Documentation

- API reference: https://topupwholesale.com/api-docs
- Clients and every method: https://topupwholesale.com/api-docs/sdk
- WooCommerce, Shopify, OpenCart, SellAuth, Telegram, Discord and other ready ways to connect: https://topupwholesale.com/integrations
- Test key and what it answers: https://topupwholesale.com/test-mode
- OpenAPI description: https://topupwholesale.com/openapi.json
- Catalog and prices for programs: https://topupwholesale.com/llms.txt

## License

MIT. The WooCommerce plugin is under GPLv2 or later, as WordPress asks.
