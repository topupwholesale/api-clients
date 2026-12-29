# Game top-up website template in PHP

Free source code of a website that sells game top-ups and gift cards: Free Fire diamonds, PUBG Mobile UC, Mobile Legends diamonds and other games from the [Topup Wholesale](https://topupwholesale.com) catalog. The customer picks a pack, enters a player ID and pays you. The site buys the pack through the API and shows the result.

![Home page with games and gift cards](images/home.webp)

| Page of a game | Page of an order |
| --- | --- |
| ![Packs and the player ID form](images/game.webp) | ![The amount to pay and the bank details](images/order.webp) |

## What it needs

PHP 8 or newer with curl, pdo_sqlite and mbstring, cron and an address with https. Ordinary hosting is enough. There is no framework, no Composer and no database server: orders are kept in SQLite.

## Setup

1. Upload `public_html/` into the folder of your site and `shop/` next to it, one level above the site. The web server must not reach `shop/`: the API key and the orders are there. Upload `.htaccess` too, file managers often hide it.
2. Copy `shop/config.example.php` to `shop/config.php` and fill it in. Start with a test key: it has its own money, nothing real is bought.
3. Make the password for `/admin` and put the printed line into `admin` in the config:

       php public_html/index.php password "10 characters or more"

4. Add a cron line that runs once a minute. The first run fills the shop with games, prices and pictures:

       php /home/you/public_html/index.php work

5. In your account at topupwholesale.com add the webhook address `https://your-shop/webhook` and put its secret into the config.
6. Buy something with the test key: the player ID `5123456789` gives a finished order.

On your own computer: `php -S localhost:8080 -t public_html public_html/index.php`

With nginx instead of Apache add `try_files $uri /index.php;` to the block of the site.

## What it does

- Shows packs grouped by region with your markup.
- Checks the player ID before the payment in games where the check is available.
- Takes payment by hand: the customer sends a transfer number, you confirm it on `/admin`. A payment provider can be connected at `/paid`.
- Buys nothing above the price the customer paid.
- Marks orders that failed for a refund on `/admin`. The shop does not send refunds by itself.
- Gives every game page its own title, description and a line in `sitemap.xml`.

## More

- [The template step by step, with payments and markup](https://topupwholesale.com/guides/game-top-up-website)
- [A store on Next.js](../nextjs-topup-store) and [a bot in Telegram](../telegram-shop-bot)
- [Price list](https://topupwholesale.com/prices)
