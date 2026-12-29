<?php
// Orders, prices and purchases of the shop. Pages are in public_html/index.php, words are in texts.php, settings are in config.php.
declare(strict_types=1);

use TopupWholesale\ApiException;
use TopupWholesale\Client;

require __DIR__ . '/topup-wholesale/TopupWholesale.php';

function fail(string $why): void
{
    error_log($why); // the reason is for you, not for a visitor
    exit(1);
}

$config = is_file(__DIR__ . '/config.php') ? require __DIR__ . '/config.php' : [];
foreach (['key', 'webhook_secret', 'products'] as $name) {
    if (empty($config[$name])) {
        http_response_code(500);
        fail("shop/config.php has no $name");
    }
}
$texts = require __DIR__ . '/texts.php';

// With these answers nothing was bought and a repeat will not help: the customer gets the money back.
// Any other failure (no connection, an empty balance, a pause) leaves the order in the queue.
const FINAL_CODES = ['out_of_stock', 'price_above_max', 'bad_fields', 'item_not_found', 'bad_quantity', 'bad_request'];

$db = new PDO('sqlite:' . __DIR__ . '/shop.db', null, null, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_TIMEOUT => 10, // SQLite lets one writer in at a time, the others wait
]);
$db->exec('CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, item TEXT NOT NULL, title TEXT NOT NULL, fields TEXT NOT NULL, price TEXT NOT NULL,
           state TEXT NOT NULL, tws_order TEXT, message TEXT, payment TEXT, looked INTEGER NOT NULL DEFAULT 0, made INTEGER NOT NULL)');
$db->exec('CREATE TABLE IF NOT EXISTS goods (id TEXT PRIMARY KEY, place INTEGER NOT NULL, product TEXT NOT NULL)');
$db->exec('CREATE TABLE IF NOT EXISTS tries (who TEXT NOT NULL, at INTEGER NOT NULL)');

function run(string $sql, array $values = []): PDOStatement
{
    global $db;
    $done = $db->prepare($sql);
    $done->execute($values);
    return $done;
}

/** Moves an order only from the states in $old, so a repeat of the same news changes nothing. */
function move(string $id, array $old, string $new, ?string $twsOrder = null, ?string $message = null): bool
{
    $places = implode(', ', array_fill(0, count($old), '?'));
    return run("UPDATE orders SET state = ?, tws_order = COALESCE(?, tws_order), message = COALESCE(?, message) WHERE id = ? AND state IN ($places)",
        array_merge([$new, $twsOrder, $message, $id], $old))->rowCount() === 1;
}

/** Your price in cents, rounded up. Whole numbers only: floats lose cents. */
function cents(string $cost, int $markup): int
{
    [$whole, $part] = array_pad(explode('.', $cost, 2), 2, '');
    $micro = (int) $whole * 1000000 + (int) substr(str_pad($part, 6, '0'), 0, 6);
    return intdiv($micro * (100 + $markup) + 999999, 1000000);
}

function money(int $cents): string
{
    return sprintf('%d.%02d', intdiv($cents, 100), $cents % 100);
}

/** What the shop can sell from a product: in stock, no passwords and no lists that need a page of their own. */
function forSale(array $product): array
{
    return array_values(array_filter($product['items'], static function (array $item): bool {
        foreach ($item['fields'] as $spec) if ($spec['type'] === 'password' || isset($spec['options_url'])) return false;
        return $item['in_stock'] && $item['min_quantity'] <= 1;
    }));
}

/** @return array{0: array, 1: array}|null the product and the item */
function findItem(string $id): ?array
{
    foreach (run('SELECT product FROM goods')->fetchAll(PDO::FETCH_COLUMN) as $json) {
        $product = json_decode($json, true);
        foreach (forSale($product) as $item) if ($item['id'] === $id) return [$product, $item];
    }
    return null;
}

/** $order is our order from the API or from a webhook. reference is the order id of this shop. */
function result(array $order): void
{
    $id = (string) ($order['reference'] ?? '');
    if ($order['status'] === 'completed') {
        move($id, ['paid', 'sent'], 'done', $order['id'], $order['customer_text']['en'] ?? '');
    } elseif ($order['status'] === 'refunded') {
        if (move($id, ['paid', 'sent', 'done'], 'refund', $order['id'])) error_log("refund $id: " . ($order['error'] ?? ''));
    } else {
        move($id, ['paid'], 'sent', $order['id']);
    }
}

/** One step for one order. Two processes at once are safe: the reference is the same, so there is one purchase. */
function carry(Client $tws, array $row): void
{
    try {
        if ($row['state'] === 'paid') {
            // A repeat with the same reference returns the first order: a lost answer never buys twice.
            // The cap is what the customer has paid, so the shop does not sell below cost.
            $order = ['item_id' => $row['item'], 'reference' => $row['id'], 'max_unit_price_usd' => $row['price']];
            $fields = json_decode($row['fields'], true);
            result($tws->orders->create($fields ? $order + ['fields' => $fields] : $order));
        } else {
            result($tws->orders->get($row['tws_order']));
        }
    } catch (ApiException $error) {
        error_log("{$row['id']}: {$error->errorCode}");
        if ($row['state'] === 'paid' && in_array($error->errorCode, FINAL_CODES, true)) move($row['id'], ['paid'], 'refund');
    }
}

/** Cron, once a minute: prices, stock and pictures, then the open orders. */
function work(Client $tws, array $config, string $www): void
{
    if (!is_dir("$www/img")) mkdir("$www/img");
    foreach (array_values($config['products']) as $place => $id) {
        [$kind, $slug] = array_pad(explode('/', $id, 2), 2, '');
        try {
            $product = $tws->products->get($kind, $slug);
        } catch (ApiException $error) {
            error_log("product $id: {$error->errorCode}");
            if ($error->errorCode === 'not_found') run('DELETE FROM goods WHERE id = ?', [$id]);
            continue;
        }
        // The picture is kept in your shop, so pages do not depend on another site.
        $file = "$www/img/$kind-$slug.webp";
        if ($product['image'] && preg_match('/^[a-z0-9-]+$/', $kind . $slug) && (!is_file($file) || filemtime($file) < time() - 604800)) {
            $image = @file_get_contents($product['image'], false, stream_context_create(['http' => ['timeout' => 10]]));
            if (is_string($image) && substr($image, 8, 4) === 'WEBP') file_put_contents($file, $image);
        }
        run('INSERT INTO goods (id, place, product) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET place = excluded.place, product = excluded.product', [$id, $place, json_encode($product)]);
    }
    run('DELETE FROM goods WHERE id NOT IN (' . implode(', ', array_fill(0, count($config['products']), '?')) . ')', array_values($config['products']));
    foreach (run("SELECT * FROM orders WHERE state IN ('paid', 'sent') ORDER BY made")->fetchAll() as $row) carry($tws, $row);
    // An order nobody paid for is closed after two days.
    run("DELETE FROM orders WHERE state = 'new' AND payment IS NULL AND made < ?", [time() - 172800]);
    run('DELETE FROM tries WHERE at < ?', [time() - 3600]);
}

$options = isset($config['api']) ? ['base_url' => $config['api']] : [];
