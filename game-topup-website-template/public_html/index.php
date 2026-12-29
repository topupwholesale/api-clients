<?php
// Every page of the shop goes through this file. Settings are in ../shop/config.php, words are in ../shop/texts.php.
// Cron, once a minute: php public_html/index.php work
declare(strict_types=1);

use TopupWholesale\ApiException;
use TopupWholesale\Client;
use TopupWholesale\Webhook;

$path = rawurldecode((string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH));
if (PHP_SAPI === 'cli-server' && $path !== '/' && is_file(__DIR__ . $path)) return false; // php -S on your computer

require __DIR__ . '/../shop/core.php';

if (PHP_SAPI === 'cli') {
    $command = $argv[1] ?? '';
    if ($command === 'work') {
        work(new Client($config['key'], $options), $config, __DIR__);
    } elseif ($command === 'password' && strlen($argv[2] ?? '') >= 10) {
        echo password_hash($argv[2], PASSWORD_DEFAULT), "\n";
    } elseif ($command === 'refunds') { // who is waiting for the money
        foreach (run("SELECT id, price, title FROM orders WHERE state = 'refund' ORDER BY made") as $row) echo implode(' ', $row), "\n";
    } elseif ($command === 'refunded') { // php index.php refunded <order>: after you have sent the money back
        if (!move($argv[2] ?? '', ['refund'], 'refunded')) fail('no such refund');
    } else {
        fail('php index.php work | password "10 characters or more" | refunds | refunded <order>');
    }
    exit;
}

function h($text): string
{
    return htmlspecialchars((string) $text, ENT_QUOTES);
}

/** $head: title, description, path for search engines (without it the page stays out of search), refresh (seconds and address). */
function page(int $status, string $body, array $head = []): void
{
    global $config, $texts;
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    header('Referrer-Policy: no-referrer');
    header('X-Content-Type-Options: nosniff');
    header("Content-Security-Policy: default-src 'none'; img-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'");
    $name = h($config['name'] ?? 'Shop');
    $color = preg_match('/^#[0-9a-f]{6}$/i', $config['color'] ?? '') ? $config['color'] : '#2563eb';
    $title = isset($head['title']) ? h($head['title']) . " | $name" : $name;
    $meta = isset($head['path']) ? '<link rel="canonical" href="' . h(rtrim($config['url'] ?? '', '/') . $head['path']) . '">' : '<meta name="robots" content="noindex">';
    if (isset($head['description'])) $meta .= '<meta name="description" content="' . h($head['description']) . '">';
    if (isset($head['refresh'])) $meta .= '<meta http-equiv="refresh" content="' . h($head['refresh']) . '">';
    if (isset($head['data'])) $meta .= '<script type="application/ld+json">' . json_encode($head['data'], JSON_HEX_TAG | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . '</script>';
    $contact = empty($config['contact']) ? '' : '<a href="' . h($config['contact']) . '">' . h($texts['contact']) . '</a>';
    exit('<!doctype html><html lang="' . h($texts['lang']) . "\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>$title</title>$meta"
        . "<link rel=\"stylesheet\" href=\"/style.css\"><style>:root{--main:$color}</style><script src=\"/app.js\" defer></script></head>"
        . "<body><header><div><a class=\"logo\" href=\"/\">$name</a><nav><a href=\"/\">" . h($texts['home']) . "</a>$contact</nav></div></header><main>$body</main><footer><div>$name$contact</div></footer></body></html>");
}

function lost(): void
{
    global $texts;
    page(404, '<h1>' . h($texts['errors']['not_found']) . '</h1>');
}

/** Sends the answer now and lets the script work on, when the hosting can do it (PHP-FPM, LiteSpeed). */
function answerNow(): bool
{
    if (function_exists('fastcgi_finish_request')) return fastcgi_finish_request();
    if (function_exists('litespeed_finish_request')) return litespeed_finish_request();
    return false;
}

/** Too many tries from one address in ten minutes. */
function tooMany(string $what, int $most): bool
{
    $who = $what . ' ' . ($_SERVER['REMOTE_ADDR'] ?? '');
    if (run('SELECT COUNT(*) FROM tries WHERE who = ? AND at > ?', [$who, time() - 600])->fetchColumn() >= $most) return true;
    run('INSERT INTO tries (who, at) VALUES (?, ?)', [$who, time()]);
    return false;
}

function name(array $product): string
{
    global $texts;
    return sprintf($texts['titles'][$product['kind']] ?? '%s', $product['name']);
}

function picture(array $product): string
{
    $file = "/img/{$product['kind']}-{$product['slug']}.webp";
    return is_file(__DIR__ . $file) ? "<img src=\"$file\" alt=\"\" width=\"96\" height=\"96\">" : '<i>' . h(mb_substr($product['name'], 0, 1)) . '</i>';
}

$markup = (int) ($config['markup'] ?? 0);
$quick = new Client($config['key'], $options + ['timeout' => 8, 'retries' => 0]); // a page does not wait for long
$post = $_SERVER['REQUEST_METHOD'] === 'POST';
$parts = explode('/', trim($path, '/'));
$byProvider = !empty($config['pay_url']) && !empty($config['pay_secret']);
$errors = $texts['errors'];

if ($path === '/' && !$post) {
    $cards = '';
    foreach (run('SELECT product FROM goods ORDER BY place')->fetchAll(PDO::FETCH_COLUMN) as $json) {
        $product = json_decode($json, true);
        $prices = array_map(static function (array $item) use ($markup): int { return cents($item['price_usd'], $markup); }, forSale($product));
        if (!$prices) continue;
        $cards .= '<a class="card" href="/' . h($product['id']) . '" data-name="' . h(mb_strtolower($product['name'])) . '">' . picture($product)
            . '<span><b>' . h($product['name']) . '</b><small>' . h(sprintf($texts['from'], money(min($prices)))) . '</small></span></a>';
    }
    $search = '<input id="search" type="search" placeholder="' . h($texts['search']) . '" aria-label="' . h($texts['search']) . '" hidden>';
    page(200, '<h1>' . h($texts['home_title']) . '</h1><p>' . h($texts['home_text']) . '</p>' . ($cards ? "$search<div class=\"grid\">$cards</div>" : '<p>' . h($texts['nothing']) . '</p>'),
        ['title' => $texts['home_title'], 'description' => $texts['home_text'], 'path' => '/']);
}

if ($path === '/robots.txt' || $path === '/sitemap.xml') {
    $site = rtrim($config['url'], '/');
    if ($path === '/robots.txt') {
        header('Content-Type: text/plain');
        exit("User-agent: *\nDisallow: /order/\nDisallow: /admin\nSitemap: $site/sitemap.xml\n");
    }
    header('Content-Type: application/xml');
    echo '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>', h("$site/"), '</loc></url>';
    foreach (run('SELECT product FROM goods ORDER BY place')->fetchAll(PDO::FETCH_COLUMN) as $json) {
        $product = json_decode($json, true);
        if (forSale($product)) echo '<url><loc>', h("$site/{$product['id']}"), '</loc></url>';
    }
    exit('</urlset>');
}

if (count($parts) === 2 && !$post && ($json = run('SELECT product FROM goods WHERE id = ?', [ltrim($path, '/')])->fetchColumn())) {
    showProduct(json_decode($json, true), is_string($_GET['pack'] ?? null) ? $_GET['pack'] : '');
}

/** The page of a game or a card. Packs are plain links, so it works without scripts too. */
function showProduct(array $product, string $chosen, int $status = 200, string $error = '', array $typed = []): void
{
    global $texts, $markup, $config;
    $groups = [];
    $pack = null;
    $prices = [];
    foreach (forSale($product) as $item) {
        $groups[implode(', ', array_filter([$item['region_name'], $item['section']]))][] = $item;
        $prices[] = cents($item['price_usd'], $markup);
        if ($item['id'] === $chosen) $pack = $item;
    }
    $title = name($product);
    if (!$groups) page(200, '<h1>' . h($title) . '</h1><p>' . h($texts['errors']['gone']) . '</p>', ['title' => $title, 'path' => "/{$product['id']}"]);
    $list = '';
    foreach ($groups as $name => $items) {
        if (count($groups) > 1) $list .= '<h3>' . h($name) . '</h3>';
        $list .= '<div class="packs">';
        foreach ($items as $item) {
            $on = $pack && $pack['id'] === $item['id'];
            $list .= '<a rel="nofollow"' . ($on ? ' class="on" aria-current="true"' : '') . ' href="/' . h($product['id']) . '?pack=' . h(rawurlencode($item['id'])) . '#buy"><b>' . h($item['name']) . '</b><span>$' . money(cents($item['price_usd'], $markup)) . '</span></a>';
        }
        $list .= '</div>';
    }
    $form = '<p>' . h($texts['buy_first']) . '</p>';
    if ($pack) {
        $inputs = '';
        foreach ($pack['fields'] as $spec) {
            $key = h($spec['key']);
            $was = $typed[$spec['key']] ?? '';
            $choices = '';
            foreach ($spec['options'] ?? [] as $one) $choices .= '<option value="' . h($one['value']) . '"' . ($one['value'] === $was ? ' selected' : '') . '>' . h($one['label']) . '</option>';
            $inputs .= '<label>' . h($spec['label']) . ($choices ? "<select name=\"$key\">$choices</select>" : "<input name=\"$key\" maxlength=\"120\" required" . ($error && !$inputs ? ' autofocus' : '') . ' value="' . h($was) . '">') . '</label>';
        }
        $form = '<p><b>' . h($pack['name']) . '</b><br>' . h($texts['region']) . ': ' . h($pack['region_name']) . '</p>'
            . ($pack['note'] ? '<p class="note">' . h($pack['note']) . '</p>' : '')
            . ($error ? '<p class="error" role="alert">' . h($error) . '</p>' : '')
            . '<form method="post" action="/buy"><input type="hidden" name="item" value="' . h($pack['id']) . "\">$inputs<p class=\"small\">" . h($pack['fields'] ? $texts['checked'] : $texts['code_note'])
            . '</p><button>' . h(sprintf($texts['buy'], money(cents($pack['price_usd'], $markup)))) . '</button></form>';
    }
    $low = money(min($prices));
    page($status, '<div class="head">' . picture($product) . '<h1>' . h($title) . '</h1></div><div class="product"><section><h2>' . h($texts['choose']) . "</h2>$list</section><section class=\"buy\" id=\"buy\"><h2>" . h($texts['details']) . "</h2>$form</section></div>", [
        'title' => $title,
        'description' => sprintf($texts['description'], $title, $low),
        'path' => "/{$product['id']}",
        'data' => ['@context' => 'https://schema.org', '@type' => 'Product', 'name' => $title, 'image' => rtrim($config['url'], '/') . "/img/{$product['kind']}-{$product['slug']}.webp",
            'offers' => ['@type' => 'AggregateOffer', 'priceCurrency' => 'USD', 'lowPrice' => $low, 'highPrice' => money(max($prices)), 'offerCount' => count($prices), 'availability' => 'https://schema.org/InStock']],
    ]);
}

if ($path === '/buy' && $post) {
    $found = findItem(is_string($_POST['item'] ?? null) ? $_POST['item'] : '');
    if (!$found) page(409, '<h1>' . h($errors['gone']) . '</h1><p><a href="/">' . h($texts['home']) . '</a></p>');
    [$product, $item] = $found;
    $fields = [];
    foreach ($item['fields'] as $spec) {
        $value = $_POST[$spec['key']] ?? '';
        $fields[$spec['key']] = is_string($value) ? trim($value) : '';
    }
    foreach ($fields as $value) if ($value === '' || strlen($value) > 120) showProduct($product, $item['id'], 400, $errors['empty'], $fields);
    if (tooMany('buy', 20)) showProduct($product, $item['id'], 429, $errors['too_many'], $fields);
    if ($fields) {
        // A wrong ID is cheaper to catch before the payment. unsupported and unavailable do not stop the sale.
        try {
            $check = $quick->players->check(['item_id' => $item['id'], 'fields' => $fields])['status'];
            if ($check === 'not_found' || $check === 'wrong_region') showProduct($product, $item['id'], 400, $errors['unknown_id'], $fields);
        } catch (ApiException $error) {
            if ($error->errorCode === 'bad_fields') showProduct($product, $item['id'], 400, $errors['bad_id'], $fields);
        }
    }
    // The id opens the page with the code, so it is random and long.
    $order = bin2hex(random_bytes(16));
    $price = money(cents($item['price_usd'], $markup));
    run("INSERT INTO orders (id, item, title, fields, price, state, made) VALUES (?, ?, ?, ?, ?, 'new', ?)",
        [$order, $item['id'], "{$item['product_name']}, {$item['name']}", json_encode($fields), $price, time()]);
    // Your payment provider: here it takes the order and the amount in the address. Most of them want an invoice made through their API.
    header('Location: ' . ($byProvider ? $config['pay_url'] . '?' . http_build_query(['order' => $order, 'amount' => $price]) : "/order/$order"), true, 303);
    exit;
}

if ($path === '/paid' && $post && $byProvider) {
    // The answer of the payment provider: {"order": "...", "amount": "1.12"} signed with HMAC-SHA256. Yours may sign it another way.
    $raw = (string) file_get_contents('php://input');
    if (!hash_equals(hash_hmac('sha256', $raw, $config['pay_secret']), (string) ($_SERVER['HTTP_X_PAY_SIGNATURE'] ?? ''))) page(401, '');
    $news = json_decode($raw, true);
    $row = run('SELECT * FROM orders WHERE id = ?', [(string) ($news['order'] ?? '')])->fetch();
    if (!$row || !preg_match('/^\d+(\.\d+)?$/', (string) ($news['amount'] ?? '')) || cents((string) $news['amount'], 0) !== cents($row['price'], 0)) {
        error_log('payment does not match: ' . (string) ($news['order'] ?? ''));
        page(409, '');
    }
    if (move($row['id'], ['new'], 'paid') && answerNow()) carry($quick, ['state' => 'paid'] + $row);
    page(200, ''); // without answerNow() the order goes out from the order page or from cron
}

if ($path === '/webhook' && $post) {
    try {
        $event = Webhook::verify((string) file_get_contents('php://input'), $_SERVER, $config['webhook_secret']);
    } catch (ApiException $error) {
        page(401, '');
    }
    if (in_array($event['event'], ['order.completed', 'order.refunded'], true)) result($event['data']);
    page(200, '');
}

if ($parts[0] === 'order' && count($parts) === 2) {
    $id = $parts[1];
    if ($post) { // the customer has paid by hand and sends the number of the transaction
        $number = is_string($_POST['payment'] ?? null) ? trim($_POST['payment']) : '';
        if ($number !== '' && strlen($number) <= 120 && !tooMany('payment', 20)) run("UPDATE orders SET payment = ? WHERE id = ? AND state = 'new'", [$number, $id]);
        header("Location: /order/" . rawurlencode($id), true, 303);
        exit;
    }
    // The customer is looking: move this order on, but not more often than once in five seconds.
    if (run("UPDATE orders SET looked = ? WHERE id = ? AND state IN ('paid', 'sent') AND looked < ?", [time(), $id, time() - 5])->rowCount()) {
        carry($quick, run('SELECT * FROM orders WHERE id = ?', [$id])->fetch());
    }
    $row = run('SELECT * FROM orders WHERE id = ?', [$id])->fetch();
    if (!$row) lost();
    $body = '<h1>' . h($row['title']) . '</h1><p class="small">' . h(sprintf($texts['order'], substr($row['id'], 0, 8))) . '</p>';
    $body .= '<p class="value">' . h(implode(', ', json_decode($row['fields'], true))) . '</p>';
    $byHand = $row['state'] === 'new' && !$byProvider;
    if ($byHand && $row['payment'] === null) {
        $body .= '<p class="sum">' . h(sprintf($texts['amount'], $row['price'])) . '</p><p class="pay">' . nl2br(h($config['pay_text'] ?? '')) . '</p>'
            . '<form method="post"><label>' . h($texts['reference']) . '<input name="payment" maxlength="120" required></label><button>' . h($texts['send']) . '</button></form>';
    } else {
        $body .= '<p class="state ' . h($row['state']) . '">' . h($byHand ? $texts['payment_sent'] : $texts['states'][$row['state']]) . '</p>';
        if ($row['state'] === 'done' && $row['message'] !== '') $body .= '<pre>' . h($row['message']) . '</pre><button id="copy" class="plain" hidden>' . h($texts['copy']) . '</button>';
    }
    $wait = in_array($row['state'], ['paid', 'sent'], true) ? 5 : ($row['state'] === 'new' && ($byProvider || $row['payment'] !== null) ? 15 : null);
    page(200, "<div class=\"order\">$body<p class=\"small\">" . h($texts['keep']) . '</p></div>', ['title' => $row['title']] + ($wait ? ['refresh' => "$wait;url=/order/$id"] : []));
}

if ($path === '/admin' && !empty($config['admin'])) {
    session_set_cookie_params(['httponly' => true, 'samesite' => 'Strict', 'secure' => strpos($config['url'], 'https://') === 0, 'path' => '/admin']);
    session_start();
    $token = $_SESSION['token'] ?? null;
    if (!$token) {
        if ($post && !tooMany('admin', 10) && is_string($_POST['password'] ?? null) && password_verify($_POST['password'], $config['admin'])) {
            session_regenerate_id(true);
            $_SESSION['token'] = bin2hex(random_bytes(16));
            header('Location: /admin', true, 303);
            exit;
        }
        page($post ? 401 : 200, '<div class="order"><h1>Orders</h1><form method="post"><label>Password<input type="password" name="password" required></label><button>Sign in</button></form></div>');
    }
    if ($post) {
        if (!hash_equals($token, is_string($_POST['token'] ?? null) ? $_POST['token'] : '')) page(403, '');
        $id = is_string($_POST['order'] ?? null) ? $_POST['order'] : '';
        $do = $_POST['do'] ?? '';
        if ($do === 'paid') move($id, ['new'], 'paid'); // cron or the page of the customer buys it
        if ($do === 'reject') run("UPDATE orders SET payment = NULL WHERE id = ? AND state = 'new'", [$id]);
        if ($do === 'refunded') move($id, ['refund'], 'refunded');
        header('Location: /admin', true, 303);
        exit;
    }
    $rows = '';
    $buttons = ['new' => ['paid' => 'Payment received', 'reject' => 'No such payment'], 'refund' => ['refunded' => 'Money sent back']];
    // Payments to check and refunds go first.
    foreach (run("SELECT *, (SELECT COUNT(*) FROM orders AS o WHERE o.payment = orders.payment) AS same FROM orders WHERE state != 'new' OR payment IS NOT NULL
                  ORDER BY state = 'new' DESC, state = 'refund' DESC, made DESC LIMIT 200") as $row) {
        $do = '';
        foreach ($buttons[$row['state']] ?? [] as $value => $label) $do .= "<button class=\"plain\" name=\"do\" value=\"$value\">$label</button>";
        if ($do) $do = '<form method="post"><input type="hidden" name="token" value="' . h($token) . '"><input type="hidden" name="order" value="' . h($row['id']) . "\">$do</form>";
        $rows .= '<tr><td>' . gmdate('d.m H:i', (int) $row['made']) . '</td><td><a href="/order/' . h($row['id']) . '">' . h($row['title']) . '</a><br><small>' . h(implode(', ', json_decode($row['fields'], true))) . '</small></td><td>$' . h($row['price'])
            . '</td><td>' . h($row['payment']) . ($row['same'] > 1 ? '<br><strong>This number is used in ' . (int) $row['same'] . ' orders</strong>' : '') . '</td><td>' . h($row['state']) . "$do</td></tr>";
    }
    page(200, '<h1>Orders</h1>' . ($rows ? "<div class=\"table\"><table><tr><th>UTC</th><th>Order</th><th>Price</th><th>Payment</th><th>State</th></tr>$rows</table></div>" : '<p>No orders yet.</p>'));
}

lost();
