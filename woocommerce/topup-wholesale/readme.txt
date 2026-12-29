=== Topup Wholesale Game Top-ups and Gift Cards ===
Contributors: topupwholesale
Tags: woocommerce, game top-up, gift cards, digital goods, reseller
Requires at least: 6.6
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Sell game top-ups by player ID, gift cards and game keys in WooCommerce. Import products, set a markup, paid orders are delivered through the API.

== Description ==

The plugin connects a WooCommerce store to the wholesale catalog of Topup Wholesale. You choose the games and cards, set your markup, and the store sells them under your name. After the payment the plugin buys the item with your API key and gives the result to the customer: a top-up goes to the player ID typed on the product page, a gift card code comes by email and stays on the order page.

= What it does =

* Imports a game or a gift card as a draft product with a variation for every amount and region.
* Counts the price: the purchase price in US dollars, the exchange rate, your markup, rounding up. Prices and stock are updated every hour. A price you set by hand can stay as it is.
* Puts the fields of the game on the product page, for example player ID and server.
* Checks the player before the item goes to the cart, in the games that answer such a check, and shows the player's name.
* Delivers paid orders in the background. If the connection breaks, the request is repeated with the same reference, so nothing is bought twice.
* Does not buy an item that now costs more than the customer paid. The order waits for you and you get an email.
* Works with High-Performance Order Storage and with the block cart and checkout.

= What you need =

A Topup Wholesale account and an API key. Prices and stock can be seen on the site without an account. The balance is topped up in USDT, and the service has a monthly plan: see [the plans](https://topupwholesale.com/pricing). A test key has play money, so the whole order can be tried before you pay anything.

== Installation ==

1. Install and activate the plugin. WooCommerce has to be active.
2. Create an API key in your account at topupwholesale.com. Start with a test key.
3. Open WooCommerce, Topup Wholesale, paste the key, set the markup and save. The plugin adds the webhook address of your store to the account by itself.
4. Open the tab "Import products", choose the products and regions and import them.
5. Look at the drafts in Products, edit the texts and publish.
6. Make a test order. With a test key the player ID 5123456789 is delivered, and an ID that starts with 0000 is refused, so you see both results.

You can keep the key out of the database. Add it to wp-config.php:

`define( 'TOPUPWS_API_KEY', 'twk_...' );`

== External services ==

The plugin works with the API of Topup Wholesale, https://topupwholesale.com/api/v1. Without it nothing can be imported or delivered. Requests are sent with your API key only after you save it:

* when you open the plugin's page and when you import: the search text and the ids of products;
* every hour: the ids of the products you sell, to get prices and stock;
* when a customer adds an item with a player ID to the cart, if the check is on: the item id and the values typed in the form, for example the player ID and the server;
* after an order is paid: the item id, the quantity, the values typed in the form and a reference made of a random store mark, the order number and the line number;
* when you save the settings: the webhook address of your store.

Names, emails, addresses and payment data of customers are not sent.

[Terms of service](https://topupwholesale.com/terms), [privacy policy](https://topupwholesale.com/privacy).

== Frequently Asked Questions ==

= Which currency can my store use? =

Any currency of WooCommerce for which there is a central bank rate. You can enter your own rate, for example the one at which you buy USDT. If no rate is known, the plugin does not write a price.

= The order stays in Processing. Why? =

Something needs you: there is no money on the balance, the purchase price has grown above the price of the sale, or the supplier refused the player ID. The reason is in the notes of the order and in the email to the store administrator. After you fix it, choose "Try the Topup Wholesale delivery again" in the order actions.

= Does it need a system cron? =

The queue of WooCommerce runs when somebody visits the site. In a store with few visitors set up a system cron for wp-cron.php, otherwise an order waits for the next visit.

= Which items cannot be imported? =

Items that need the password of a game account, items delivered as a Steam trade offer and items with a very long list of servers.

= What happens if I delete the plugin? =

Its settings are removed. Products and orders stay in the store with the codes in them.

== Changelog ==

= 1.0.0 =
* First version.
