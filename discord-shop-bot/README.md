# Discord shop bot for gift cards and game top-ups

Free source code of a store for a Discord server. A member types `/buy`, picks an item, pays on your payment page and gets the code in a direct message. The bot buys the item from the [Topup Wholesale](https://topupwholesale.com) API after the payment, so you do not keep a stock of codes.

One file, `discord-bot.mjs`. It needs Node.js 22.13 or newer, our library and a domain with https. No Discord library is needed: commands come as ordinary HTTP requests.

## Start

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications). Copy the Application ID, the Public Key and the token of the bot.
2. Create a test key at topupwholesale.com: open API keys and switch to the Test tab. It has its own money, nothing real is bought.
3. Install the library and set the variables from the top of the file:

```
npm install https://topupwholesale.com/sdk/topup-wholesale-1.0.0.tgz
node discord-bot.mjs register
node discord-bot.mjs
```

4. Enter `https://your-domain/discord` as the Interactions Endpoint URL of the application.

## What the bot does

- `/buy` checks the player ID for games where the check is available and gives a button to your payment page.
- `/orders` shows the last orders of the member and their codes. Nobody else sees them.
- Repeats a request with the same reference when an answer was lost, so nothing is bought twice.
- Keeps orders in SQLite and goes on after a restart.

You choose the payment provider: the bot opens your page and waits for a signed notice about the payment. If an order is not fulfilled, the bot writes a refund line to the log, and you return the money yourself.

The bot was checked on a practice server built from the Discord documentation, not on a live store. Start with a test key.

- [Setup step by step and Discord's rules](https://topupwholesale.com/guides/discord-bot-shop)
- [API documentation](https://topupwholesale.com/api-docs)
