# Telegram shop bot for gift cards and game top-ups

Free source code of a store inside Telegram. The customer picks an item, pays in Telegram Stars and gets a gift card code or a top-up of a game account. The bot buys the item from the [Topup Wholesale](https://topupwholesale.com) API after the payment, so you do not keep a stock of codes.

Two files, take the one you need:

| File | What the customer sees | Needs |
| --- | --- | --- |
| `telegram-stars-bot.mjs` | A chat with buttons | Node.js 20 or newer, no packages, no domain |
| `telegram-mini-app.mjs` | A page of the store inside Telegram | Node.js 22.13 or newer, our library, a domain with https |

## Start in test mode

1. Create a bot with [@BotFather](https://t.me/BotFather) and copy its token.
2. Create a test key at topupwholesale.com: open API keys and switch to the Test tab. It has its own money, nothing real is bought.
3. Take the id of an item from the [price list](https://topupwholesale.com/prices).
4. Start the bot:

```
TG_TOKEN=123456:ABC... TWS_KEY=twk_test_... SHOP_GOODS='[{"item":"<item_id>","title":"PUBG Mobile, 60 UC","stars":80}]' node telegram-stars-bot.mjs
```

A Star you pay in the ordinary Telegram is a real Star, even with a test key.

## What the bot does

- Asks for the player ID and checks that the player exists, in games where the check is available.
- Sends an invoice in Stars and buys the item only after Telegram confirms the payment.
- Uses the payment as the reference of the order. A repeat of the same payment returns the first order, so nothing is bought twice.
- Returns the Stars when the order is not fulfilled.
- Keeps payments in a file. After a restart it goes on from the same place.

The bot was checked on a practice server built from the Telegram Bot API documentation, not on a live store. Go through a payment in Telegram's test environment before launch.

## Why only Stars

Telegram's terms for developers allow digital goods in a bot or a mini app to be sold for Stars only. A Star brings the developer 0.013 USD, and the bot never buys an item for more than the Stars you got for it.

- [How to set prices in Stars, Telegram's rules and the payout](https://topupwholesale.com/guides/telegram-bot-shop)
- [The mini app step by step](https://topupwholesale.com/guides/telegram-mini-app-shop)
- [API documentation](https://topupwholesale.com/api-docs)
