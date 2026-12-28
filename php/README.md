# Topup Wholesale for PHP

Client for the Topup Wholesale API: game top-ups, gift cards and keys at wholesale prices. PHP 7.4 or newer with curl, one file.

    Unpack the archive next to your code.

```php
<?php
require __DIR__ . '/topup-wholesale/TopupWholesale.php';

use TopupWholesale\ApiException;
use TopupWholesale\Client;

// $item: which pack to buy, $orderId: the order of your store, $player: what the customer typed.
function buy(array $item, string $orderId, string $player): string
{
    $tws = new Client(getenv('TWS_KEY'));
    try {
        $order = $tws->orders->create([
            'item_id' => $item['id'],
            'reference' => $orderId, // the same id again returns the first order, nothing is bought twice
            'max_unit_price_usd' => $item['price_usd'], // if our price is higher now, nothing is charged
            'fields' => ['userid' => $player],
        ]);
        $done = $tws->orders->wait($order['id']);
        return $done['status']; // completed, refunded, or processing after three minutes
    } catch (ApiException $error) {
        return $error->errorCode; // out_of_stock, insufficient_funds, bad_fields
    }
}
```

A test key (twk_test_...) has its own money and the same catalog. Every method, webhooks and errors: https://topupwholesale.com/api-docs/sdk
