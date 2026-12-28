<?php
// A small store of top-ups and codes in one file for ordinary hosting: a catalog, an order, a payment, delivery on the order page.
// PHP 7.4 or newer with curl and pdo_sqlite. Put our library next to this file: https://topupwholesale.com/sdk/topup-wholesale-php-1.0.0.zip
// Settings are in store-config.php ONE FOLDER ABOVE, where the web server does not reach:
//   <?php return ['key' => 'twk_test_...', 'webhook_secret' => 'whsec_...', 'items' => ['<item_id>'], 'markup' => 12, 'pay_url' => 'https://...', 'pay_secret' => '...'];
// Cron, every minute: php /path/to/store.php work
declare(strict_types=1);

require __DIR__ . '/topup-wholesale/TopupWholesale.php';

use TopupWholesale\ApiException;
use TopupWholesale\Client;
use TopupWholesale\Webhook;

function fail(string $why): void
{
    error_log($why); // the reason is for you, not for a visitor
    exit(1);
}

$configFile = getenv('STORE_CONFIG') ?: dirname(__DIR__) . '/store-config.php';
$config = is_file($configFile) ? require $configFile : [];
foreach (['key', 'webhook_secret', 'items', 'pay_url', 'pay_secret'] as $name) {
    if (empty($config[$name])) {
        http_response_code(500);
        fail("store-config.php has no $name");
    }
}

// With these answers nothing was bought and a repeat will not help: the customer gets the money back.
// Any other failure (no connection, an empty balance, a pause) leaves the order in the queue.
const FINAL_CODES = ['out_of_stock', 'price_above_max', 'bad_fields', 'item_not_found', 'bad_quantity', 'bad_request'];
const STATES = [
    'new' => 'Waiting for the payment.',
    'paid' => 'Paid. We are placing the order.',
    'sent' => 'In progress. This page shows the result.',
    'done' => 'Done.',
    'refund' => 'We could not fulfil the order. Your money will be returned.',
    'refunded' => 'Your money has been returned.',
];

$db = new PDO('sqlite:' . ($config['db'] ?? dirname($configFile) . '/store.db'), null, null, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_TIMEOUT => 10, // SQLite lets one writer in at a time, the others wait
]);
$db->exec('CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, item TEXT NOT NULL, title TEXT NOT NULL, fields TEXT NOT NULL,
           price TEXT NOT NULL, state TEXT NOT NULL, tws_order TEXT, message TEXT, looked INTEGER NOT NULL DEFAULT 0, made INTEGER NOT NULL)');
$db->exec('CREATE TABLE IF NOT EXISTS goods (id TEXT PRIMARY KEY, item TEXT NOT NULL)');

function run(string $sql, array $values = []): PDOStatement
{
    global $db;
    $done = $db->prepare($sql);
    $done->execute($values);
    return $done;
}

/** Moves an order only from the states in $old, so a repeat of the same news changes nothing. */
function move(string $id, array $old, string $new, ?string $dmOrder = null, ?string $message = null): bool
{
    $places = implode(', ', array_fill(0, count($old), '?'));
    return run("UPDATE orders SET state = ?, tws_order = COALESCE(?, tws_order), message = COALESCE(?, message) WHERE id = ? AND state IN ($places)",
        array_merge([$new, $dmOrder, $message, $id], $old))->rowCount() === 1;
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

function h(string $text): string
{
    return htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** $order is our order from the API or from a webhook. reference is the order id of this store. */
function result(array $order): void
{
    $id = (string) ($order['reference'] ?? '');
    if ($order['status'] === 'completed') {
        move($id, ['paid', 'sent'], 'done', $order['id'], $order['customer_text']['en'] ?? 'Done.');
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
            // The cap is what the customer has paid, so the store does not sell below cost.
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

$markup = (int) ($config['markup'] ?? 12);
$options = isset($config['api']) ? ['base_url' => $config['api']] : [];

if (PHP_SAPI === 'cli') {
    $command = $argv[1] ?? '';
    if ($command === 'work') {
        $tws = new Client($config['key'], $options);
        foreach ($config['items'] as $id) {
            try {
                run('INSERT INTO goods (id, item) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET item = excluded.item', [$id, json_encode($tws->items->get($id))]);
            } catch (ApiException $error) {
                error_log("item $id: {$error->errorCode}");
                if ($error->errorCode === 'not_found') run('DELETE FROM goods WHERE id = ?', [$id]);
            }
        }
        foreach (run("SELECT * FROM orders WHERE state IN ('paid', 'sent') ORDER BY made")->fetchAll() as $row) carry($tws, $row);
    } elseif ($command === 'refunds') { // who is waiting for the money
        foreach (run("SELECT id, price, title FROM orders WHERE state = 'refund' ORDER BY made") as $row) echo implode(' ', $row), "\n";
    } elseif ($command === 'refunded') { // php store.php refunded <order>: after you have sent the money back
        if (!move($argv[2] ?? '', ['refund'], 'refunded')) fail('no such refund');
    } else {
        fail('php store.php work | refunds | refunded <order>');
    }
    exit;
}

function page(int $status, string $body = ''): void
{
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    header('Referrer-Policy: no-referrer');
    if ($_GET) header('X-Robots-Tag: noindex');
    exit("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Store</title><body>$body</body></html>");
}

/** Sends the answer now and lets the script work on, when the hosting can do it (PHP-FPM, LiteSpeed). */
function answerNow(): bool
{
    if (function_exists('fastcgi_finish_request')) return fastcgi_finish_request();
    if (function_exists('litespeed_finish_request')) return litespeed_finish_request();
    return false;
}

$quick = new Client($config['key'], $options + ['timeout' => 8, 'retries' => 0]); // a page does not wait for long
$self = $_SERVER['SCRIPT_NAME'] === '/index.php' ? '/' : $_SERVER['SCRIPT_NAME'];
$do = (string) ($_GET['do'] ?? '');
$post = $_SERVER['REQUEST_METHOD'] === 'POST';

if ($do === '' && !$post) {
    $cards = '';
    foreach (run('SELECT item FROM goods')->fetchAll(PDO::FETCH_COLUMN) as $json) {
        $item = json_decode($json, true);
        // Passwords and long lists of servers need a page of their own, this store leaves such items out.
        foreach ($item['fields'] as $spec) if ($spec['type'] === 'password' || isset($spec['options_url'])) continue 2;
        if (!$item['in_stock'] || !in_array($item['id'], $config['items'], true)) continue;
        $inputs = '';
        foreach ($item['fields'] as $spec) {
            $choices = '';
            foreach ($spec['options'] ?? [] as $one) $choices .= '<option value="' . h($one['value']) . '">' . h($one['label']) . '</option>';
            $name = h($spec['key']);
            $inputs .= '<label>' . h($spec['label']) . ' ' . ($choices ? "<select name=\"$name\">$choices</select>" : "<input name=\"$name\" maxlength=\"120\" required>") . '</label>';
        }
        $cards .= "<form method=\"post\" action=\"$self?do=buy\"><h2>" . h("{$item['product_name']}, {$item['name']}") . '</h2><input type="hidden" name="item" value="' . h($item['id']) . "\">$inputs<button>Buy for "
            . money(cents($item['price_usd'], $markup)) . ' USD</button></form>';
    }
    page(200, $cards ?: '<p>Nothing is on sale right now.</p>');
}

if ($do === 'buy' && $post) {
    $id = is_string($_POST['item'] ?? null) ? $_POST['item'] : '';
    $json = in_array($id, $config['items'], true) ? run('SELECT item FROM goods WHERE id = ?', [$id])->fetchColumn() : false;
    $item = $json ? json_decode($json, true) : null;
    if (!$item || !$item['in_stock']) page(409, '<p>This item is not on sale right now.</p>');
    $fields = [];
    foreach ($item['fields'] as $spec) {
        $value = $_POST[$spec['key']] ?? '';
        $fields[$spec['key']] = is_string($value) ? trim($value) : '';
        if ($fields[$spec['key']] === '' || strlen($fields[$spec['key']]) > 120) page(400, '<p>Fill in every field.</p>');
    }
    if ($fields) {
        // A wrong ID is cheaper to catch before the payment. unsupported and unavailable do not stop the sale.
        try {
            $found = $quick->players->check(['item_id' => $id, 'fields' => $fields])['status'];
            if ($found === 'not_found' || $found === 'wrong_region') page(400, '<p>The game does not know this player ID. Check it and try again.</p>');
        } catch (ApiException $error) {
            if ($error->errorCode === 'bad_fields') page(400, '<p>Check the player ID and try again.</p>');
        }
    }
    // The id opens the page with the code, so it is random and long.
    $order = bin2hex(random_bytes(16));
    $price = money(cents($item['price_usd'], $markup));
    run("INSERT INTO orders (id, item, title, fields, price, state, made) VALUES (?, ?, ?, ?, ?, 'new', ?)",
        [$order, $id, "{$item['product_name']}, {$item['name']}", json_encode($fields), $price, time()]);
    // Your payment provider: here it takes the order and the amount in the address. Most of them want an invoice made through their API.
    header('Location: ' . $config['pay_url'] . '?' . http_build_query(['order' => $order, 'amount' => $price]), true, 303);
    exit;
}

if ($do === 'paid' && $post) {
    // The answer of the payment provider: {"order": "...", "amount": "1.12"} signed with HMAC-SHA256. Yours may sign it another way.
    $raw = (string) file_get_contents('php://input');
    if (!hash_equals(hash_hmac('sha256', $raw, $config['pay_secret']), (string) ($_SERVER['HTTP_X_PAY_SIGNATURE'] ?? ''))) page(401);
    $news = json_decode($raw, true);
    $row = run('SELECT * FROM orders WHERE id = ?', [(string) ($news['order'] ?? '')])->fetch();
    if (!$row || !preg_match('/^\d+(\.\d+)?$/', (string) ($news['amount'] ?? '')) || cents((string) $news['amount'], 0) !== cents($row['price'], 0)) {
        error_log('payment does not match: ' . (string) ($news['order'] ?? ''));
        page(409);
    }
    if (move($row['id'], ['new'], 'paid') && answerNow()) carry($quick, ['state' => 'paid'] + $row);
    page(200); // without answerNow() the order goes out from the order page or from cron
}

if ($do === 'webhook' && $post) {
    try {
        $event = Webhook::verify((string) file_get_contents('php://input'), $_SERVER, $config['webhook_secret']);
    } catch (ApiException $error) {
        page(401);
    }
    if (in_array($event['event'], ['order.completed', 'order.refunded'], true)) result($event['data']);
    page(200);
}

if ($do === 'order' && !$post) {
    $id = is_string($_GET['id'] ?? null) ? $_GET['id'] : '';
    // The customer is looking: move this order on, but not more often than once in five seconds.
    if (run("UPDATE orders SET looked = ? WHERE id = ? AND state IN ('paid', 'sent') AND looked < ?", [time(), $id, time() - 5])->rowCount()) {
        carry($quick, run('SELECT * FROM orders WHERE id = ?', [$id])->fetch());
    }
    $row = run('SELECT * FROM orders WHERE id = ?', [$id])->fetch();
    if (!$row) page(404, '<p>No such page.</p>');
    $again = in_array($row['state'], ['new', 'paid', 'sent'], true) ? '<meta http-equiv="refresh" content="5">' : '';
    page(200, $again . '<h1>' . h($row['title']) . '</h1><p>' . STATES[$row['state']] . '</p>' . ($row['state'] === 'done' ? '<pre>' . h($row['message']) . '</pre>' : ''));
}

page(404, '<p>No such page.</p>');
