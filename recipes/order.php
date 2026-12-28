<?php
// Sell one item: place the order, repeat safely after a failure, wait for the result.
// PHP 7.4 or newer with the curl extension.
//   TWS_KEY=twk_test_... php order.php <item_id> <your_order_id> <max_price_usd> [field=value ...]
//   TWS_KEY=twk_test_... php order.php cmxywpn8r02pirx9eoght53f2 shop-58213 0.95 userid=5123456789
// The item id here is an example. Yours are the first column of prices.csv, which pricelist.php writes.

$API = getenv('TWS_API') ?: "https://topupwholesale.com/api/v1";
$KEY = getenv('TWS_KEY');

/**
 * One call to the API. A lost connection, a 5xx and a 429 are repeated.
 * Repeating POST /orders is safe: the same reference returns the first order, a second one is never made.
 * Returns the HTTP status and the decoded body.
 */
function call(string $method, string $path, ?array $body = null): array
{
    global $API, $KEY;
    for ($attempt = 1; ; $attempt++) {
        $retryAfter = 0;
        $curl = curl_init($API . $path);
        curl_setopt_array($curl, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $KEY, 'Content-Type: application/json'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 30,
            CURLOPT_HEADERFUNCTION => function ($curl, $line) use (&$retryAfter) {
                if (stripos($line, 'retry-after:') === 0) {
                    $retryAfter = (int) trim(substr($line, 12));
                }
                return strlen($line);
            },
        ]);
        if ($body !== null) {
            curl_setopt($curl, CURLOPT_POSTFIELDS, json_encode($body));
        }
        $text = curl_exec($curl);
        $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        if ($text === false) { // the connection was lost
            if ($attempt >= 5) {
                throw new RuntimeException('no connection to the API');
            }
            sleep($attempt * 2);
            continue;
        }
        if ($status === 429 || ($status >= 500 && $attempt < 5)) {
            sleep($retryAfter ?: $attempt * 2);
            continue;
        }
        $data = json_decode($text, true);
        return [$status, is_array($data) ? $data : []];
    }
}

class NotCreated extends Exception
{
    /** @var string|null */
    public $reason;
    /** @var array */
    public $details;

    public function __construct(array $error, int $status)
    {
        parent::__construct($error['message'] ?? "HTTP $status");
        $this->reason = $error['code'] ?? null;
        $this->details = $error;
    }
}

/** Returns the order: completed, refunded, or still processing after three minutes. */
function buy(string $itemId, string $reference, string $maxPrice, array $fields): array
{
    [$status, $made] = call('POST', '/orders', [
        'item_id' => $itemId,
        'reference' => $reference, // your own order id, it is what makes a repeat safe
        'max_unit_price_usd' => $maxPrice, // if our price is higher now, nothing is bought
        'fields' => (object) $fields, // what the item asks for, see fields of the item. Codes and keys need none
    ]);
    if ($status !== 200 && $status !== 201) {
        // Decide by error.code. price_above_max: error.unit_price_usd is the price now.
        // insufficient_funds: top up the balance. out_of_stock: take the item off sale.
        // bad_fields: error.fields names what the customer typed wrong.
        throw new NotCreated($made['error'] ?? [], $status);
    }
    $order = $made;
    $deadline = time() + 180;
    while ($order['status'] === 'processing' && time() < $deadline) {
        sleep(5);
        [$status, $fresh] = call('GET', '/orders/' . $order['id']);
        if ($status === 200) {
            $order = $fresh;
        }
    }
    return $order;
}

if ($argc < 4) {
    fwrite(STDERR, "Pass <item_id> <your_order_id> <max_price_usd>. The fourth line of this file shows how.\n");
    exit(1);
}
if (!$KEY) {
    fwrite(STDERR, "Set TWS_KEY: your API key from the account.\n");
    exit(1);
}
$fields = [];
foreach (array_slice($argv, 4) as $pair) {
    [$name, $value] = explode('=', $pair, 2) + [1 => ''];
    $fields[$name] = $value;
}
try {
    $order = buy($argv[1], $argv[2], $argv[3], $fields);
} catch (NotCreated $failure) {
    echo 'not created: ' . ($failure->reason ?? $failure->getMessage()) . "\n";
    exit(1);
}
if ($order['status'] === 'completed') {
    echo "completed {$order['number']}\n";
    // A card or a key: the codes are in delivery. A top-up has none, the game account is already credited.
    foreach ($order['delivery'] ?? [] as $code) {
        echo $code['value'] . "\n";
    }
    // A ready message for your customer, in English and in Russian.
    if (!empty($order['customer_text'])) {
        echo $order['customer_text']['en'] . "\n";
    }
} elseif ($order['status'] === 'refunded') {
    // Not fulfilled. The whole amount is back on your balance, so refund your customer.
    echo "refunded {$order['number']}: {$order['error']}\n";
} else {
    // Still processing. Do not send it again and do not refund your customer yet:
    // the order.completed or order.refunded webhook tells how it ended.
    echo "processing {$order['number']}\n";
}
