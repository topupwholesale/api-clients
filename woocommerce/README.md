# Topup Wholesale for WooCommerce

A plugin that sells game top-ups by player ID, gift cards and game keys in a WooCommerce store. It imports products from the [Topup Wholesale](https://topupwholesale.com) catalog, counts prices with your markup, asks the customer for the player ID and delivers paid orders through the API.

## Install

1. Download [topup-wholesale.zip](https://github.com/topupwholesale/api-clients/raw/main/woocommerce/topup-wholesale.zip) and upload it in WordPress: Plugins, Add New, Upload Plugin.
2. Create an API key in your account. A test key has play money.
3. Open WooCommerce, Topup Wholesale, paste the key and set the markup.
4. Import products on the second tab. They come as drafts with a variation for every amount.

## How an order goes

| Step | What happens |
| --- | --- |
| Product page | The customer chooses the amount and types the player ID. In the games that answer, the player is checked before the item goes to the cart. |
| Payment | Any payment method of WooCommerce. The purchase starts in the background when the order becomes Processing or Completed. |
| Purchase | One request for each order line. The reference is the same on every repeat, so a lost answer does not buy the item twice. |
| Result | A top-up goes to the player ID. A code is shown in the order and sent by email. The order becomes Completed. |
| Problem | No money on the balance, a price above the sale, a refused player ID: the order stays in Processing, you get an email with the reason. |

The full description, the list of data sent to the API and the questions are in [readme.txt](topup-wholesale/readme.txt).

## Tests

`tests/check.php` runs the plugin in a real store with a test key: `wp eval-file tests/check.php`. Last run: WordPress 7.2, WooCommerce 11.4, PHP 8.3.
