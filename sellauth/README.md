# SellAuth dynamic delivery for gift cards, game keys and top-ups

A small server for the Dynamic product type of [SellAuth](https://sellauth.com). When an invoice is paid, SellAuth asks this server for the goods. The server buys the item from the [Topup Wholesale](https://topupwholesale.com) API and answers with the code, so you do not load serials in advance.

One file, `sellauth-delivery.mjs`. It needs Node.js 20 or newer, no packages and a domain with https.

```
SELLAUTH_SECRET=... TWS_KEY=twk_test_... SELLAUTH_TEST_EMAIL=you@example.com node sellauth-delivery.mjs
```

`sellauth-goods.json` links your products to our items:

```json
[
  { "variant": 45, "item": "<item_id>", "max_usd": "9.80" },
  { "variant": 46, "item": "<item_id>", "max_usd": "0.95", "fields": { "userid": "Player ID" } }
]
```

- The signature of every request is checked.
- A repeated request returns the first order, so nothing is bought twice.
- With a test key only the invoices with your own email are served.
- The purchase never goes above `max_usd`.

Checked on a practice server that sends requests as SellAuth's documentation describes them. It has not been run on a live store yet, so make a test order first.

- [Setup step by step](https://topupwholesale.com/guides/sellauth-auto-delivery)
- [API documentation](https://topupwholesale.com/api-docs)
