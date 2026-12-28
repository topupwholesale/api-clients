<?php
// Automatic delivery for an OpenCart store: the script finds the paid orders, buys the top-up or the codes from us and adds
// them to the order as a comment. OpenCart emails the comment to the customer and shows it on the order page.
// One file and no changes in the store, so an update of OpenCart does not remove it. Checked with OpenCart 3.0.5.1 and 4.1.0.4.
// PHP 7.4 or newer with the curl and mysqli extensions. Put the file outside the folder of the store and run it every minute:
//   * * * * * php /home/you/delivery/opencart-delivery.php >> /home/you/delivery/log.txt 2>&1
// The settings are in opencart-delivery.json next to the script. Only you should be able to read that file: it holds your key.
//   { "store": "/home/you/public_html", "key": "twk_test_...", "test_email": "you@example.com",
//     "paid": "Processing", "done": "Complete",
//     "goods": [
//       { "model": "STEAM-10", "item": "<item_id>", "max_usd": "9.80" },
//       { "model": "PUBG", "when": { "Amount": "60 UC" }, "item": "<item_id>", "max_usd": "0.95", "fields": { "user_id": "Player ID" } } ] }
// "model" is the model of the product. "when" picks our item by the options of the product, if one product sells several amounts.
// "fields" has our field on the left and the option your buyer fills in on the right.

if (PHP_SAPI !== 'cli') {
    exit; // never from a browser
}
error_reporting(E_ALL);
ini_set('display_errors', 'stderr');

function fail(string $text): void
{
    fwrite(STDERR, date('Y-m-d H:i ') . $text . "\n");
    exit(1);
}

$DIR = getenv('TWS_DIR') ?: __DIR__;
$SETTINGS = "$DIR/opencart-delivery.json";
$text = @file_get_contents($SETTINGS);
$SET = json_decode((string) $text, true);
if (!is_array($SET)) {
    fail($text === false ? "there is no file $SETTINGS. The top of this script shows how it looks" : "$SETTINGS is not valid JSON");
}
foreach (['store', 'key', 'paid', 'done', 'goods'] as $name) {
    if (empty($SET[$name])) {
        fail("add \"$name\" to $SETTINGS");
    }
}
$STORE = realpath($SET['store']);
if (!$STORE || !is_file("$STORE/config.php") || !is_file("$STORE/index.php")) {
    fail("there is no OpenCart store in {$SET['store']}");
}
// Inside the store the settings, the bought codes and the log could be opened from the internet.
if (strpos(realpath($DIR) . '/', "$STORE/") === 0) {
    fail("move the script and its files out of the folder of the store: anyone could open them there");
}
$API = getenv('TWS_API') ?: "https://topupwholesale.com/api/v1";
// With a test key the script serves only the orders made with test_email, so a test code never reaches a buyer.
// With a live key it leaves those orders alone, so a test order never spends your balance.
$TEST = strpos($SET['key'], 'twk_test_') === 0;
if ($TEST && empty($SET['test_email'])) {
    fail('with a test key add "test_email": only the orders made with that email are served');
}

// One run at a time: the next minute does not start while this one is still working.
$lock = fopen("$DIR/opencart-delivery.lock", 'c');
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
    exit;
}

/** One request. Returns the HTTP status and the decoded body. No answer, a 5xx and a 429 are an exception: the next turn asks again. */
function request(string $method, string $url, array $headers, ?string $body): array
{
    $curl = curl_init($url);
    curl_setopt_array($curl, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $headers, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30]);
    if ($body !== null) {
        curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
    }
    $text = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    $path = (string) parse_url($url, PHP_URL_PATH);
    if ($text === false) {
        throw new RuntimeException("$path: " . curl_error($curl));
    }
    if ($status === 429 || $status >= 500) {
        throw new RuntimeException("$path: HTTP $status");
    }
    $data = json_decode($text, true);
    return [$status, is_array($data) ? $data : []];
}
function tws(string $method, string $path, ?array $body = null): array
{
    global $API, $SET;
    return request($method, $API . $path, ['Authorization: Bearer ' . $SET['key'], 'Content-Type: application/json'], $body === null ? null : json_encode($body));
}

// The store: its version, its address and its database are taken from its own files.
$VERSION = preg_match("/define\\('VERSION',\\s*'([\\d.]+)/", (string) file_get_contents("$STORE/index.php"), $found) ? $found[1] : '?';
$V4 = version_compare($VERSION, '4.1.0.0', '>=');
if (!$V4 && strpos($VERSION, '3.0.') !== 0) {
    fail("this is OpenCart $VERSION. The script works with 3.0 and with 4.1 or newer");
}
require "$STORE/config.php";
$URL = $SET['url'] ?? (defined('HTTPS_SERVER') && HTTPS_SERVER ? HTTPS_SERVER : HTTP_SERVER);
if (DB_DRIVER !== 'mysqli' && DB_DRIVER !== 'mpdo' && DB_DRIVER !== 'pdo') {
    fail('the store does not use MySQL or MariaDB');
}
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
try {
    $DB = new mysqli(DB_HOSTNAME, DB_USERNAME, DB_PASSWORD, DB_DATABASE, (int) (defined('DB_PORT') && DB_PORT ? DB_PORT : 3306));
    $DB->set_charset('utf8mb4');
} catch (mysqli_sql_exception $error) {
    fail('no connection to the database of the store: ' . $error->getMessage());
}
/** The script only reads the database of the store. All changes go through the API of OpenCart. */
function rows(string $sql, array $values = []): array
{
    global $DB;
    $query = $DB->prepare(str_replace('#', DB_PREFIX, $sql));
    if ($values) {
        $query->bind_param(str_repeat('s', count($values)), ...$values);
    }
    $query->execute();
    return $query->get_result()->fetch_all(MYSQLI_ASSOC);
}
/** A setting of the main store. */
function setting(string $key): string
{
    return (string) (rows("SELECT `value` FROM `#setting` WHERE `key` = ? AND `store_id` = '0'", [$key])[0]['value'] ?? '');
}
function same($a, $b): bool
{
    return mb_strtolower(trim((string) $a)) === mb_strtolower(trim((string) $b));
}
/** Text from the database of OpenCart holds &amp; in place of &. */
function plain($text): string
{
    return trim(html_entity_decode((string) $text, ENT_QUOTES, 'UTF-8'));
}

// Orders in work, by order id, and the goods checked at the start. A restart loses nothing.
$FILE = $DIR . ($TEST ? '/opencart-test.json' : '/opencart.json');
$state = is_file($FILE) ? json_decode((string) file_get_contents($FILE), true) : ['store' => bin2hex(random_bytes(3)), 'since' => null, 'check' => '', 'checked' => 0, 'goods' => [], 'orders' => []];
if (!is_array($state)) {
    fail("$FILE is damaged");
}
/** The file holds bought codes: only its owner can read it. Written whole and then renamed, so a crash never leaves half a file. */
function save(): void
{
    global $FILE, $state;
    $old = umask(0077);
    if (file_put_contents("$FILE.tmp", json_encode($state)) === false || !rename("$FILE.tmp", $FILE)) {
        fail("cannot write $FILE");
    }
    umask($old);
}

/** One line about an order, printed when it changes and not on every turn. */
function say(int $id, array &$entry, string $text): void
{
    if ($entry['note'] !== $text) {
        $entry['note'] = $text;
        echo date('Y-m-d H:i '), "order $id: $text\n";
    }
}
/** The script is done with this order and leaves it to you. What it has already ordered from us is named by number. */
function stop(int $id, array &$entry, string $text): void
{
    $entry['stop'] = time();
    $ours = array_filter(array_column($entry['parts'], 'number'));
    say($id, $entry, rtrim($text, '.') . '. The script leaves this order to you' . ($ours ? '. Our orders for it: ' . implode(', ', $ours) : ''));
}

/** Before the first order everything is checked, so a mistake in the settings shows at once. */
function check(): array
{
    global $SET;
    $goods = [];
    foreach ($SET['goods'] as $good) {
        [$status, $item] = tws('GET', '/items/' . rawurlencode((string) ($good['item'] ?? '')));
        if ($status !== 200) {
            // The key or the plan can be the reason too, and our answer names it.
            throw new RuntimeException("{$good['model']}: " . ($status === 404 ? 'there is no item ' . ($good['item'] ?? '') : rtrim($item['error']['message'] ?? "HTTP $status", '.')));
        }
        $name = "{$good['model']}: {$item['product_name']}, {$item['name']}";
        if ($item['min_quantity'] > 1) {
            throw new RuntimeException("$name is sold from {$item['min_quantity']} pieces, and a buyer may order one");
        }
        if ($item['delivery_type'] !== 'code' && $item['delivery_type'] !== 'direct') {
            throw new RuntimeException("$name is delivered as {$item['delivery_type']}. The script sells top-ups by player id and codes");
        }
        foreach ($item['fields'] as &$field) {
            if ($field['type'] === 'password') { // it would stay in the order for all your staff to read
                throw new RuntimeException("$name needs the buyer's password. Sell it by hand");
            }
            if (empty($good['fields'][$field['key']])) {
                throw new RuntimeException("$name: add \"{$field['key']}\" ({$field['label']}) to fields");
            }
            if (!empty($field['options_url'])) {
                $field['options'] = request('GET', $field['options_url'], [], null)[1]['options'];
            }
        }
        unset($field);
        $codes = $item['delivery_type'] === 'code';
        // A top-up is one order for each piece. Codes go in one order, as many as the item allows.
        $goods[] = $good + ['each' => $codes && !$item['fields'] ? $item['max_quantity'] : 1, 'ask' => $item['fields'], 'codes' => $codes];
    }
    store('check', 0, 0, '');
    return $goods;
}
/** The id of an order status by its name in any language of the store, or the id itself. */
function status(string $name): int
{
    foreach (rows('SELECT `order_status_id` AS `id`, `name` FROM `#order_status`') as $row) {
        if (same($row['id'], $name) || same(plain($row['name']), $name)) {
            return (int) $row['id'];
        }
    }
    fail("the store has no order status \"$name\"");
}

/** Adds a comment to an order through the API of OpenCart, with the API user chosen in the settings of the store. "check" only signs in. */
function store(string $what, int $id, int $status, string $comment, array $order = []): void
{
    global $URL, $V4;
    $user = rows("SELECT `username`, `key` FROM `#api` WHERE `api_id` = ? AND `status` = '1'", [setting('config_api_id')])[0] ?? null;
    if (!$user) {
        fail('the store has no API user. Choose one in System, Settings, Option');
    }
    $post = ['order_id' => $id, 'order_status_id' => $status, 'comment' => $comment, 'notify' => 1, 'override' => 1];
    $form = ['Content-Type: application/x-www-form-urlencoded'];
    if ($V4) {
        $query = ['route' => 'api/order', 'call' => $what === 'check' ? 'check' : 'history_add', 'username' => $user['username'], 'store_id' => (int) ($order['store_id'] ?? 0),
            'language' => setting('config_language_catalog') ?: setting('config_language'), 'currency' => $order['currency_code'] ?? setting('config_currency'), 'time' => time()];
        // OpenCart signs what it receives after its own cleaning, so the same cleaning is done here.
        $clean = array_map(function ($value) {
            return trim(htmlspecialchars((string) $value, ENT_COMPAT, 'UTF-8'));
        }, $post);
        $at = parse_url($URL);
        $sign = [$query['route'], $query['call'], $query['username'], $at['host'] . (isset($at['port']) ? ":{$at['port']}" : ''), $at['path'] ?? '/', $query['store_id'],
            $query['language'], $query['currency'], md5(http_build_query($clean)), $query['time']];
        $query['signature'] = base64_encode(hash_hmac('sha1', implode("\n", $sign) . "\n", $user['key'], true));
        [$code, $answer] = request('POST', $URL . 'index.php?' . http_build_query($query), $form, http_build_query($post));
        // The check asks for a call that does not exist: 403 means the signature or the address was refused, anything else means we are in.
        if ($code === 403) {
            throw new RuntimeException("OpenCart did not accept the request. Add the IP address of this server to the API user \"{$user['username']}\" in System, Users, API");
        }
        $good = $code === 200;
    } else {
        [$code, $login] = request('POST', $URL . 'index.php?route=api/login', $form, http_build_query(['username' => $user['username'], 'key' => $user['key']]));
        if (empty($login['api_token'])) {
            throw new RuntimeException("OpenCart did not let the script in, HTTP $code " . implode(' ', (array) ($login['error'] ?? '')) . ". The API user is \"{$user['username']}\" in System, Users, API");
        }
        $good = true;
        if ($what !== 'check') {
            [$code, $answer] = request('POST', $URL . 'index.php?route=api/order/history&api_token=' . rawurlencode($login['api_token']) . "&order_id=$id", $form, http_build_query($post));
            $good = $code === 200;
        }
    }
    if (!$good || ($what !== 'check' && empty($answer['success']))) {
        throw new RuntimeException("OpenCart did not add the comment, HTTP $code " . implode(' ', (array) ($answer['error'] ?? '')));
    }
}

/** What the buyer filled in, under the names our item uses. A string says what is wrong. */
function fields(array $good, array $options)
{
    $fields = [];
    foreach ($good['ask'] as $field) {
        // In a store with several languages the option has several names: "fields": { "user_id": ["Player ID", "ID игрока"] }
        $names = (array) $good['fields'][$field['key']];
        $word = '';
        foreach ($names as $name) {
            foreach ($options as $title => $value) {
                $word = $word === '' && same($title, $name) ? $value : $word;
            }
        }
        if ($word === '') {
            return "the order has no \"{$names[0]}\"";
        }
        if (isset($field['options'])) {
            // A list in your store shows words and our list takes values, so they are matched by the words.
            foreach ($field['options'] as $option) {
                if (same($option['value'], $word) || same($option['label'], $word)) {
                    $fields[$field['key']] = $option['value'];
                }
            }
            if (!isset($fields[$field['key']])) {
                return "{$field['label']}: our list has no \"$word\"";
            }
        } else {
            $fields[$field['key']] = $word;
        }
    }
    return $fields;
}

function handle(int $id, array &$entry): void
{
    global $PAID, $DONE, $V4, $state;
    $order = rows('SELECT * FROM `#order` WHERE `order_id` = ?', [$id])[0] ?? null;
    if (!$order) {
        stop($id, $entry, 'the order is deleted');
        return;
    }
    // Has the comment reached the store? The database knows it even when the answer was lost.
    $added = function () use ($id, &$entry): bool {
        foreach ($entry['comment'] === '' ? [] : rows("SELECT `comment` FROM `#order_history` WHERE `order_id` = ? AND `order_history_id` > ? AND `notify` = '1'", [$id, $entry['mark']]) as $row) {
            if (preg_replace('/\s+/', ' ', plain($row['comment'])) === preg_replace('/\s+/', ' ', $entry['comment'])) {
                $entry['stop'] = time();
                say($id, $entry, 'delivered');
                return true;
            }
        }
        return false;
    };
    if ($added()) {
        return;
    }
    if ((int) $order['order_status_id'] !== $PAID) {
        stop($id, $entry, 'its status has changed while the script was working');
        return;
    }

    $lines = [];
    $foreign = 0;
    foreach (rows('SELECT `order_product_id` AS `id`, `model`, `quantity` FROM `#order_product` WHERE `order_id` = ? ORDER BY `order_product_id`', [$id]) as $line) {
        $options = [];
        foreach (rows('SELECT `name`, `value` FROM `#order_option` WHERE `order_id` = ? AND `order_product_id` = ?', [$id, $line['id']]) as $option) {
            $options[plain($option['name'])] = plain($option['value']);
        }
        $ours = false;
        foreach ($state['goods'] as $good) {
            if (!same($good['model'], plain($line['model']))) {
                continue;
            }
            $ours = true;
            foreach ($good['when'] ?? [] as $title => $value) {
                foreach ($options as $name => $word) {
                    if (same($name, $title) && in_array(true, array_map(function ($one) use ($word) {
                        return same($one, $word);
                    }, (array) $value), true)) {
                        continue 2;
                    }
                }
                continue 2; // this option is not what the line of goods asks for
            }
            $lines[] = ['id' => $line['id'], 'need' => (int) $line['quantity'], 'good' => $good, 'options' => $options];
            continue 2;
        }
        if ($ours) {
            stop($id, $entry, "{$line['model']}: no line of goods has these options: " . implode(', ', array_keys($options)));
            return;
        }
        $foreign++;
    }
    if (!$lines) {
        $entry['stop'] = time(); // nothing of ours in this order
        return;
    }
    // What the order needs is written down once. If someone changes it while the script works, a person takes over.
    $need = md5(json_encode(array_map(function ($line) {
        return [$line['id'], $line['need'], $line['good']['item'], $line['options']];
    }, $lines)));
    $entry['need'] = $entry['need'] ?? $need;
    if ($entry['need'] !== $need) {
        stop($id, $entry, 'the order or the goods have changed while the script was working');
        return;
    }

    // First everything is checked, then bought: a missing player id must not leave half of the order paid.
    $wanted = [];
    foreach ($lines as $line) {
        $fields = $line['good']['ask'] ? fields($line['good'], $line['options']) : null;
        if (is_string($fields)) {
            stop($id, $entry, "{$line['good']['model']}: $fields");
            return;
        }
        for ($done = 0, $n = 1; $done < $line['need']; $done += $line['good']['each'], $n++) {
            $wanted["{$line['id']}-$n"] = ['good' => $line['good'], 'fields' => $fields, 'count' => min($line['good']['each'], $line['need'] - $done)];
        }
    }

    $language = rows('SELECT `code` FROM `#language` WHERE `language_id` = ?', [$order['language_id']])[0]['code'] ?? $order['language_code'] ?? '';
    $russian = stripos((string) $language, 'ru') === 0;
    foreach ($wanted as $name => $want) {
        $good = $want['good'];
        $part = $entry['parts'][$name] ?? ['order' => null, 'number' => null, 'text' => null];
        if ($part['text'] !== null) {
            continue;
        }
        if (!$part['order']) {
            if (time() < $entry['again']) {
                return;
            }
            // The reference is made from the order and its line. One order never buys twice, even if the script
            // stops halfway: a repeat returns the first order. "store" keeps two stores with one key apart.
            [$status, $ours] = tws('POST', '/orders', array_filter(['item_id' => $good['item'], 'quantity' => $want['count'], 'reference' => "oc-{$state['store']}-$id-$name",
                'fields' => $want['fields'], 'max_unit_price_usd' => isset($good['max_usd']) ? (string) $good['max_usd'] : null], function ($value) {
                    return $value !== null;
                }));
            if ($status !== 200 && $status !== 201) {
                $code = $ours['error']['code'] ?? "HTTP $status";
                // The buyer typed something our item does not take: a repeat will not help.
                if (in_array($code, ['bad_fields', 'reference_used', 'item_not_found'], true)) {
                    stop($id, $entry, "{$good['model']}: not bought, $code" . (empty($ours['error']['fields']) ? '' : ' ' . json_encode($ours['error']['fields'], JSON_UNESCAPED_UNICODE)));
                    return;
                }
                // Refused and not charged: the price is above your cap, the item sold out, the balance is empty. Ask again in a minute.
                $entry['again'] = time() + 60;
                say($id, $entry, "{$good['model']}: not bought, $code");
                return;
            }
            $part = ['order' => $ours['id'], 'number' => $ours['number'], 'text' => null];
            $entry['parts'][$name] = $part;
            save();
        } else {
            [$status, $ours] = tws('GET', "/orders/{$part['order']}");
            if ($status !== 200) {
                return;
            }
        }
        $codes = array_column($ours['delivery'] ?? [], 'value');
        if ($ours['status'] === 'refunded' || ($ours['status'] === 'completed' && $good['codes'] && count($codes) !== $want['count'])) {
            // We did not fulfil the order in full, and the money for what is missing is back on your balance.
            stop($id, $entry, "{$good['model']}: our order {$ours['number']} is not fulfilled: " . ($ours['error'] ?? 'partly refunded'));
            return;
        }
        if ($ours['status'] !== 'completed') {
            continue; // processing: look again on the next turn
        }
        // OpenCart 3 writes &amp; in its emails in place of &, so such a code would arrive broken.
        if (!$V4 && preg_grep('/[&<>"]/', $codes)) {
            stop($id, $entry, "{$good['model']}: the code has characters that the email of OpenCart 3 spoils");
            return;
        }
        // customer_text is a ready message: the item, the codes with the activation steps or what was credited.
        $entry['parts'][$name]['text'] = $ours['customer_text'][$russian ? 'ru' : 'en'] ?? $ours['item_name'];
        save();
    }
    foreach ($wanted as $name => $want) {
        if (($entry['parts'][$name]['text'] ?? null) === null) {
            return;
        }
    }

    // The answer to the last request was lost: the store may still be working on it, so give it a minute before a repeat.
    if (time() - $entry['tried'] < 60) {
        return;
    }
    if ($entry['comment'] === '') {
        $entry['mark'] = (int) rows('SELECT MAX(`order_history_id`) AS `id` FROM `#order_history` WHERE `order_id` = ?', [$id])[0]['id'];
        $entry['comment'] = trim(str_replace('"', "'", implode("\n\n", array_map(function ($name) use ($entry) {
            return $entry['parts'][$name]['text'];
        }, array_keys($wanted)))));
    }
    $entry['tried'] = time();
    save();
    // An order with other goods keeps its status: the rest of it is yours to ship.
    store('add', $id, $foreign ? $PAID : $DONE, $entry['comment'], $order);
    if (!$added()) {
        stop($id, $entry, 'OpenCart answered that the comment is added, but it is not in the order');
    }
}

try {
    $PAID = status((string) $SET['paid']);
    $DONE = status((string) $SET['done']);
    // These methods take no money at the checkout. If they gave the "paid" status, the script would hand out goods for free.
    foreach (['cod' => 'Cash On Delivery', 'bank_transfer' => 'Bank Transfer', 'cheque' => 'Cheque / Money Order'] as $code => $method) {
        if (setting("payment_{$code}_status") && (int) setting("payment_{$code}_order_status_id") === $PAID) {
            fail("the payment method $method gives new orders the status \"{$SET['paid']}\" before anyone has paid. Choose another status in its settings");
        }
    }
    if (!setting('config_mail_engine')) {
        fail('email is off in the store, so the customer would get nothing. Turn it on in System, Settings, Mail');
    }
    $hash = md5($text . $VERSION . $URL);
    if ($state['check'] !== $hash) {
        $state = ['goods' => check(), 'check' => $hash, 'checked' => time()] + $state;
        echo date('Y-m-d H:i '), "OpenCart $VERSION, ", count($state['goods']), ' goods checked, ', $TEST ? "test key: only the orders of {$SET['test_email']} are served\n" : "live key\n";
    } elseif (time() - $state['checked'] > 24 * 3600) {
        // Once a day the goods are checked again. One item that we no longer sell must not stop the sale of the others.
        $state['checked'] = time();
        try {
            $state['goods'] = check();
        } catch (Exception $error) {
            fwrite(STDERR, date('Y-m-d H:i ') . "daily check: {$error->getMessage()}. Fix the settings, the other goods are served as before\n");
        }
    }
    // Orders made before the first run are left alone: you may have delivered them already.
    $state['since'] = $state['since'] ?? (int) rows('SELECT MAX(`order_id`) AS `id` FROM `#order`')[0]['id'];
    save();
} catch (Exception $error) {
    fail($error->getMessage());
}

// The codes of an order that was finished a week ago are erased from the file. Its number stays, so it is never served again.
foreach ($state['orders'] as &$entry) {
    if ($entry['stop'] && time() - $entry['stop'] > 7 * 24 * 3600) {
        $entry = ['stop' => $entry['stop']];
    }
}
unset($entry);

for ($end = time() + 40; ; sleep(4)) {
    try {
        foreach (rows('SELECT `order_id` AS `id`, `email` FROM `#order` WHERE `order_id` > ? AND `order_status_id` = ? ORDER BY `order_id`', [$state['since'], $PAID]) as $row) {
            if (same($row['email'], $SET['test_email'] ?? '') === $TEST && !isset($state['orders'][$row['id']])) {
                $state['orders'][$row['id']] = ['parts' => [], 'comment' => '', 'mark' => 0, 'tried' => 0, 'again' => 0, 'stop' => 0, 'note' => ''];
            }
        }
    } catch (Exception $error) {
        fail($error->getMessage());
    }
    $busy = false;
    foreach (array_keys($state['orders']) as $id) {
        if ($state['orders'][$id]['stop']) {
            continue;
        }
        try {
            handle((int) $id, $state['orders'][$id]);
        } catch (Exception $error) {
            // No answer from the store or from our API: the order stays for the next turn.
            fwrite(STDERR, date('Y-m-d H:i ') . "order $id: {$error->getMessage()}\n");
        }
        save();
        $busy = $busy || !$state['orders'][$id]['stop'];
    }
    // While an order is in work the script stays for up to 40 seconds, then the next minute goes on.
    if (!$busy || time() > $end) {
        break;
    }
}
