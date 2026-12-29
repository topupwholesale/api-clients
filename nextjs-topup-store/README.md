# Next.js store for game top-ups and gift cards

A store in ten TypeScript files: a catalog with your markup, a player ID check, payment, a webhook and an order page with the code. It works with the [Topup Wholesale](https://topupwholesale.com) API. Pages are rendered on the server, so the API key never reaches the browser.

Needs Node.js 22.13 or newer and a server that runs all the time. Orders are kept in SQLite, which is part of Node.js.

| File | What it does |
| --- | --- |
| `lib/store.ts` | Settings, the database, prices with your markup and all order processing |
| `app/page.tsx` | The catalog |
| `app/api/buy/route.ts` | Checks the fields and the player ID, saves the order, sends the customer to payment |
| `app/api/paid/route.ts` | Receives the payment provider's message, checks the signature and the amount |
| `app/api/webhook/route.ts` | Receives our webhook with the result |
| `app/order/[id]/page.tsx` | The order page |
| `instrumentation.ts` | Starts the background worker together with the server |
| `refunds.mjs` | The list of orders that need a refund |

The page of the project has the variables for `.env.local`, a Dockerfile and the payment step: [Build a gift card and top-up store on Next.js](https://topupwholesale.com/guides/nextjs-store).

If you have ordinary PHP hosting, take [the website template in PHP](../game-topup-website-template).
