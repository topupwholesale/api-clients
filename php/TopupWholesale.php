<?php
// The hand-written part of the PHP library. The methods are generated from the API description (scripts/sdk-build.ts).
declare(strict_types=1);

namespace TopupWholesale;

/** An answer with an error code, or no answer at all (code "connection"). Decide by $errorCode. */
final class ApiException extends \RuntimeException
{
    /** @var string */
    public $errorCode;
    /** @var int HTTP status, 0 when there was no answer. */
    public $status;
    /** @var array Everything the API put into "error": unit_price_usd, fields, balance_usd and so on. */
    public $details;
    /** @var ?string Name it to support. */
    public $requestId;

    public function __construct(string $errorCode, string $message, int $status = 0, array $details = [])
    {
        parent::__construct($message);
        $this->errorCode = $errorCode;
        $this->status = $status;
        $this->details = $details;
        $this->requestId = $details['request_id'] ?? null;
    }
}

final class Http
{
    private $key;
    private $base;
    private $timeout;
    private $retries;
    private $maxWait;

    /** @param array $options base_url, timeout (seconds), retries, max_wait (seconds) */
    public function __construct(string $apiKey, array $options = [])
    {
        if (!preg_match('/^twk_[A-Za-z0-9_-]{8,}\z/', $apiKey)) throw new \InvalidArgumentException('The API key is missing or is not a Topup Wholesale key: it starts with twk_ or twk_test_.');
        $base = rtrim($options['base_url'] ?? 'https://topupwholesale.com/api/v1', '/');
        if (parse_url($base, PHP_URL_SCHEME) !== 'https' && !in_array(parse_url($base, PHP_URL_HOST), ['localhost', '127.0.0.1', '[::1]'], true)) throw new \InvalidArgumentException('base_url must be https: the key would travel in clear text.');
        $this->key = $apiKey;
        $this->base = $base;
        $this->timeout = (int) ($options['timeout'] ?? 30);
        $this->retries = (int) ($options['retries'] ?? 4);
        $this->maxWait = (int) ($options['max_wait'] ?? 60);
    }

    /** The key never gets into var_dump. */
    public function __debugInfo(): array
    {
        return ['base_url' => $this->base];
    }

    /** $safe: a repeat cannot do the thing twice, so a lost connection is repeated too. */
    public function call(string $method, string $path, array $query = [], ?array $body = null, bool $safe = false): array
    {
        $query = array_filter($query, static function ($value) { return $value !== null; });
        $url = $this->base . $path . ($query ? '?' . http_build_query($query, '', '&', PHP_QUERY_RFC3986) : '');
        for ($attempt = 0; ; $attempt++) {
            $retryAfter = 0;
            $headers = ['Authorization: Bearer ' . $this->key, 'Accept: application/json'];
            if ($body !== null) $headers[] = 'Content-Type: application/json';
            $curl = curl_init($url);
            curl_setopt_array($curl, [
                CURLOPT_CUSTOMREQUEST => $method,
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_FOLLOWLOCATION => false, // a redirect must not carry the key to another address
                CURLOPT_CONNECTTIMEOUT => min(10, $this->timeout),
                CURLOPT_TIMEOUT => $this->timeout,
                CURLOPT_HEADERFUNCTION => static function ($curl, string $line) use (&$retryAfter): int {
                    if (stripos($line, 'retry-after:') === 0) $retryAfter = (int) trim(substr($line, 12));
                    return strlen($line);
                },
            ]);
            // fields is an object in JSON, and an empty PHP array would become a list.
            if ($body !== null) curl_setopt($curl, CURLOPT_POSTFIELDS, json_encode(isset($body['fields']) && $body['fields'] === [] ? ['fields' => new \stdClass()] + $body : ($body ?: new \stdClass()), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
            $text = curl_exec($curl);
            $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
            $lost = $text === false ? curl_error($curl) : null;
            $data = $lost === null ? json_decode((string) $text, true) : null;
            if ($lost === null && $status >= 200 && $status < 300) {
                if (!is_array($data)) throw new ApiException('bad_answer', 'The answer is not JSON.', $status);
                return $data;
            }
            $error = is_array($data) && is_array($data['error'] ?? null) ? $data['error'] : [];
            // 429 means the request was not taken: any method may repeat it. After 5xx and a lost connection only the safe ones may.
            $again = $lost !== null ? $safe : $status === 429 || ($status >= 500 && $safe && ($error['code'] ?? '') !== 'orders_off');
            $asked = (int) ($error['retry_after'] ?? $retryAfter);
            if (!$again || $attempt >= $this->retries || $asked > $this->maxWait) {
                if ($lost !== null) throw new ApiException('connection', 'No answer from ' . parse_url($this->base, PHP_URL_HOST) . ': ' . $lost);
                throw new ApiException($error['code'] ?? "http_$status", $error['message'] ?? "HTTP $status", $status, $error);
            }
            usleep((int) (($asked ?: min(0.5 * 2 ** $attempt, 8)) * 1e6) + random_int(0, 300000));
        }
    }

    /** Walks through all pages. New rows push the old ones to the next page, so a row seen before is skipped. */
    public function pages(string $path, string $key, int $most, array $params): \Generator
    {
        $seen = [];
        $limit = $params['limit'] ?? $most;
        for ($page = $params['page'] ?? 1; ; $page++) {
            $answer = $this->call('GET', $path, ['page' => $page, 'limit' => $limit] + $params, null, true);
            foreach ($answer[$key] as $row) {
                $id = $row['id'] ?? null;
                if ($id !== null && isset($seen[$id])) continue;
                if ($id !== null) $seen[$id] = true;
                yield $row;
            }
            if (!$answer[$key] || $page * $answer['limit'] >= $answer['total']) return;
        }
    }

    public function wait(string $id, int $timeout, int $every): array
    {
        $end = microtime(true) + $timeout;
        for (;;) {
            $order = $this->call('GET', '/orders/' . rawurlencode($id), [], null, true);
            if ($order['status'] !== 'processing' || microtime(true) + $every > $end) return $order;
            sleep($every);
        }
    }
}

final class Webhook
{
    /**
     * Checks the signature of a webhook and returns the event. $body is the raw request body: file_get_contents('php://input').
     * Throws ApiException with the code bad_signature.
     */
    public static function verify(string $body, array $headers, string $secret, int $tolerance = 300): array
    {
        if ($secret === '') throw new \InvalidArgumentException('The secret is empty: anyone could sign an event.');
        $low = [];
        // getallheaders() gives X-TWS-Timestamp, $_SERVER gives HTTP_X_TWS_TIMESTAMP: both fit.
        foreach ($headers as $name => $value) $low[str_replace('_', '-', preg_replace('/^http_/', '', strtolower((string) $name)))] = is_array($value) ? (string) reset($value) : (string) $value;
        $time = $low['x-tws-timestamp'] ?? '';
        if (!preg_match('/^\d{1,12}\z/', $time) || abs(time() - (int) $time) > $tolerance) throw new ApiException('bad_signature', 'The timestamp is missing or too old.');
        if (!hash_equals('sha256=' . hash_hmac('sha256', $time . '.' . $body, $secret), $low['x-tws-signature'] ?? '')) throw new ApiException('bad_signature', 'The signature does not match.');
        return json_decode($body, true, 512, JSON_THROW_ON_ERROR);
    }
}

final class Products
{
    private $http;

    public function __construct(Http $http)
    {
        $this->http = $http;
    }

    /**
     * Games, cards and services without their items. Use it to build your catalog tree.
     *
     * kind (string): Section, the first part of a product id: top-ups, gift-cards, subscriptions, game-keys or steam-gifts.
     * q (string): Search by name.
     * page (int): Page number, from 1.
     * limit (int): Per page, up to 200. 100 by default.
     */
    public function list(array $params = []): array
    {
        return $this->http->call('GET', '/products', $params, null, true);
    }

    /** The same list row by row: the next pages are asked for as you go. */
    public function all(array $params = []): \Generator
    {
        return $this->http->pages('/products', 'products', 200, $params);
    }

    /**
     * One product and every item in it: id, price, stock and the fields to send with an order. A field of type select takes a value from options, a long list opens by options_url. A field of type password means the supplier signs in to the player account.
     *
     * region (string): Only items of this region: US, TR, EU, GLOBAL.
     * lang (string): Language of regions, field labels and notes: en or ru. en by default.
     */
    public function get(string $kind, string $slug, array $params = []): array
    {
        return $this->http->call('GET', '/products/' . rawurlencode((string) $kind) . '/' . rawurlencode((string) $slug), $params, null, true);
    }
}

final class Items
{
    private $http;

    public function __construct(Http $http)
    {
        $this->http = $http;
    }

    /**
     * Current price and stock of a single item. An old id works too: the answer then has the id that replaced it.
     *
     * lang (string): Language of regions, field labels and notes: en or ru. en by default.
     */
    public function get(string $id, array $params = []): array
    {
        return $this->http->call('GET', '/items/' . rawurlencode((string) $id), $params, null, true);
    }
}

final class Skins
{
    private $http;

    public function __construct(Http $http)
    {
        $this->http = $http;
    }

    /**
     * Weapon skins, knives, stickers and other CS2 items. There are more than 36,000 of them, so they are not in /pricelist. Order one with POST /orders: item_id and the field trade_link, the customer's Steam trade link. While the customer has not accepted the trade, the order has stage trade_sent.
     *
     * q (string): Words from the item name, for example ak47 redline.
     * type (string): rifles, snipers, knives, gloves, pistols, smgs, shotguns, machineguns, agents, stickers, slabs, charms, cases or other.
     * wear (string): FN, MW, FT, WW or BS.
     * quality (string): StatTrak or Souvenir.
     * sort (string): price for the cheapest first. name by default.
     * page (int): Page number, from 1.
     * limit (int): Per page, up to 1000. 200 by default.
     * lang (string): Language of regions, field labels and notes: en or ru. en by default.
     */
    public function list(array $params = []): array
    {
        return $this->http->call('GET', '/skins', $params, null, true);
    }

    /** The same list row by row: the next pages are asked for as you go. */
    public function all(array $params = []): \Generator
    {
        return $this->http->pages('/skins', 'items', 1000, $params);
    }
}

final class Players
{
    private $http;

    public function __construct(Http $http)
    {
        $this->http = $http;
    }

    /**
     * Returns the player's name by ID and server, so the customer can confirm the account before paying: a top-up sent to a wrong but existing ID cannot be taken back. Status found, not_found, wrong_region, unsupported (the game cannot be checked) or unavailable (no answer right now). Up to 40 checks a minute. With a test key an ID that starts with 0000 answers not_found and one that starts with 9999 answers unavailable, and the supplier is not asked.
     *
     * item_id (string, required): Item id from the catalog.
     * fields (array, required): The same values as in the order.
     */
    public function check(array $params): array
    {
        return $this->http->call('POST', '/players/check', [], $params, true);
    }
}

final class Orders
{
    private $http;

    public function __construct(Http $http)
    {
        $this->http = $http;
    }

    /**
     * Takes the total from the balance and sends the order to a supplier. The answer comes at once with the status processing. The result arrives by webhook or through GET /orders/{id}. A second request with the same reference returns the first order and charges nothing. The same reference with another item, quantity or player is refused with reference_used.
     *
     * item_id (string, required): Item id from the catalog.
     * reference (string, required): Your own order id, 1 to 64 characters: letters, digits and . _ : -. It is unique in your account: if you have several stores, add a mark of the store to the number, for example eu-58213
     * fields (array): Values for the item fields, by key. Codes and keys usually need none.
     * quantity (int): From min_quantity to max_quantity. 1 by default.
     * max_unit_price_usd (string|float): Price cap per item, a string or a number. If the price is higher, the order is not created.
     */
    public function create(array $params): array
    {
        return $this->http->call('POST', '/orders', [], $params, true);
    }

    /**
     * By our id, by number or by your own reference. The last one helps when the connection broke before you got our answer: not_found means the order was not created and you can send it again. For codes and links, delivery holds the list once the status is completed: the code itself is in value, a PIN and a serial number are apart from it. customer_text is a ready message for your customer in English and Russian: the item, the code and the steps to activate it. It does not name us or your price. Codes that were paid back are no longer in delivery, a replaced code is already the new one.
     */
    public function get($id): array
    {
        return $this->http->call('GET', '/orders/' . rawurlencode((string) $id), [], null, true);
    }

    /** Asks for the order until it is completed or refunded. After $timeout seconds returns it as it is, still processing: do not refund your customer yet. */
    public function wait($id, int $timeout = 180, int $every = 3): array
    {
        return $this->http->wait((string) $id, $timeout, $every);
    }

    /**
     * Newest first. The list never includes codes: they are in GET /orders/{id}.
     *
     * created_from (string): Orders created at this moment or later: 2026-12-01 or 2026-12-01T00:00:00Z.
     * created_to (string): Orders created before this moment.
     * updated_from (string): Orders that have changed at this moment or later. Use it to catch up after your server was down. An order in progress may come although you see nothing new in it.
     * reference (string): Only the order with this id of yours.
     * status (string): processing, completed or refunded.
     * page (int): Page number, from 1.
     * limit (int): Per page, up to 100. 50 by default.
     */
    public function list(array $params = []): array
    {
        return $this->http->call('GET', '/orders', $params, null, true);
    }

    /** The same list row by row: the next pages are asked for as you go. */
    public function all(array $params = []): \Generator
    {
        return $this->http->pages('/orders', 'orders', 100, $params);
    }

    /**
     * Works while the order is not completed. If no supplier has started it, the money returns at once. If a supplier is working on it, you can cancel from the time in cancel.available_from: half an hour after the order, or later for items that usually take longer. Then we find out if the supplier can stop the order: cancel.state becomes requested, and the item may still arrive, so do not return the money to your customer yet. The end is order.refunded, order.completed or order.cancel_declined, the last one has the reason in cancel.answer. When the customer already has the trade offer, cancel is null and the order cannot be cancelled. A repeated request changes nothing.
     */
    public function cancel($id): array
    {
        return $this->http->call('POST', '/orders/' . rawurlencode((string) $id) . '/cancel', [], [], false);
    }

    /**
     * For a completed order when a code or a link does not work, a top-up did not arrive or an account does not open. We accept it for 7 days after delivery, for accounts 24 hours. Support checks it with the supplier and replaces the item, returns the money or declines. The answer comes with the order.claim_decided webhook and in the claim object of GET /orders/{id}. A repeated request returns the open claim. Support may decide on some of the codes first: the rest stay open as a claim with a new id in the same support request. A test key gets the decision at once: used, inactive, partial and login are replaced, invalid and missing are refunded, the rest are declined.
     *
     * reason (string, required): Codes: used, invalid, inactive, region, other. Links: invalid, used, region, other. Top-ups: missing, partial, other. Accounts: login, other.
     * codes (array): The codes that do not work: value of each one from delivery. Not needed when the order has one code.
     * tried_at (string): When the customer tried the code, ISO 8601.
     * message (string): Anything else the supplier should know, up to 2,000 characters.
     * screenshots (array): Up to 3 pictures of the error in base64: JPG, PNG or WebP, 9 MB for the whole request. Suppliers usually ask for one.
     */
    public function claim($id, array $params): array
    {
        return $this->http->call('POST', '/orders/' . rawurlencode((string) $id) . '/claim', [], $params, false);
    }
}

final class Links
{
    private $http;

    public function __construct(Http $http)
    {
        $this->http = $http;
    }

    /**
     * A link for a customer who enters the player ID on our page or takes a code there. Give it out through the automatic delivery of a marketplace: you do not have to ask for the ID in chat. The page does not name us or your price and has no other links. The money leaves the balance only when the customer has confirmed the details, and not above max_unit_price_usd. If the balance is short, the price is above the cap or the item is out of stock at that moment, the customer sees that the order is waiting, you get the link.waiting webhook, and we try again for 24 hours. The result comes with the usual order webhooks, the order has link_id. Quantity is always one piece per link. A second request with the same reference returns the same links.
     *
     * item_id (string, required): Item id from the catalog.
     * count (int): How many links, from 1 to 500. 1 by default.
     * max_unit_price_usd (string|float, required): Price cap for one piece, a string or a number. The link may be used in a month, when the price is different.
     * reference (string, required): Your own id of the batch, 1 to 64 characters: letters, digits and . _ : -
     * note (string): Your note, up to 200 characters. It goes to the orders too, the customer does not see it.
     */
    public function create(array $params): array
    {
        return $this->http->call('POST', '/links', [], $params, true);
    }

    /**
     * Newest first. Ask for status free with your reference to see how many links of a batch are left. Orders from your shops on Digiseller and GGSel are not listed here: every one of their links already belongs to a customer who has paid.
     *
     * status (string): free, waiting, used or cancelled.
     * reference (string): Only the batch with this id of yours.
     * page (int): Page number, from 1.
     * limit (int): Per page, up to 500. 100 by default.
     */
    public function list(array $params = []): array
    {
        return $this->http->call('GET', '/links', $params, null, true);
    }

    /** The same list row by row: the next pages are asked for as you go. */
    public function all(array $params = []): \Generator
    {
        return $this->http->pages('/links', 'links', 500, $params);
    }

    /**
     * The order of a used link is in order_id: its codes are in GET /orders/{id}.
     */
    public function get(string $id): array
    {
        return $this->http->call('GET', '/links/' . rawurlencode((string) $id), [], null, true);
    }

    /**
     * Do it before you return the money to the customer. An unused link and a waiting one can be cancelled. A used one only if its order was refunded: until then the customer may enter the details again, up to 3 times within 24 hours. A repeated request changes nothing.
     */
    public function cancel(string $id): array
    {
        return $this->http->call('POST', '/links/' . rawurlencode((string) $id) . '/cancel', [], [], false);
    }
}

final class Webhooks
{
    private $http;

    public function __construct(Http $http)
    {
        $this->http = $http;
    }

    /**
     * The addresses we send events to. The signing secret is not here: it is shown once, when the address is added or the secret is replaced.
     */
    public function list(): array
    {
        return $this->http->call('GET', '/webhooks', [], null, true);
    }

    /**
     * Up to 5 addresses on an account. The answer has the signing secret, keep it: we do not show it again. A new address added with a live key is reported to the account owner by email and in Telegram. Addresses, their secrets and switches take up to 60 changes an hour.
     *
     * url (string, required): Public https address, port 443, without a login and password.
     * events (array): Events to send. Without it, or with an empty list, every event comes, including the ones we add later.
     * with_codes (bool): false: order.completed and order.claim_decided arrive without delivery and customer_text, the codes are then read with GET /orders/{id}. true by default.
     */
    public function create(array $params): array
    {
        return $this->http->call('POST', '/webhooks', [], $params, false);
    }

    /**
     * One address with its events and switches.
     */
    public function get(string $id): array
    {
        return $this->http->call('GET', '/webhooks/' . rawurlencode((string) $id), [], null, true);
    }

    /**
     * Send only what changes. With active false we stop sending: events are not kept for a paused address, read what you missed with GET /orders?updated_from.
     *
     * url (string): New address. The secret stays the same.
     * events (array): New list of events instead of the old one. An empty list means every event.
     * active (bool): false pauses the address, true turns it on again.
     * with_codes (bool): Whether order events carry the codes.
     */
    public function update(string $id, array $params = []): array
    {
        return $this->http->call('POST', '/webhooks/' . rawurlencode((string) $id), [], $params, false);
    }

    /**
     * The address and its delivery log are removed, what was in the queue for it is not sent.
     */
    public function delete(string $id): array
    {
        return $this->http->call('POST', '/webhooks/' . rawurlencode((string) $id) . '/delete', [], [], false);
    }

    /**
     * The old secret stops working at once. Each attempt is signed when it is sent, so the events that fail the check on your side in the meantime come again with the new secret: we retry for about a day.
     */
    public function replaceSecret(string $id): array
    {
        return $this->http->call('POST', '/webhooks/' . rawurlencode((string) $id) . '/secret', [], [], false);
    }

    /**
     * Puts the event ping in the queue of this address, signed like any other. See how it went in GET /webhooks/deliveries. Up to 10 tests an hour.
     */
    public function test(string $id): array
    {
        return $this->http->call('POST', '/webhooks/' . rawurlencode((string) $id) . '/test', [], [], false);
    }

    /**
     * Every event we sent or are sending, newest first, with the number of attempts and the answer of your server. payload is the body without the codes: they are added when the event is sent. We keep the log for 30 days.
     *
     * webhook_id (string): Only this address.
     * status (string): pending, delivered or failed.
     * event (string): Only this event, for example order.completed.
     * page (int): Page number, from 1.
     * limit (int): Per page, up to 100. 50 by default.
     */
    public function deliveries(array $params = []): array
    {
        return $this->http->call('GET', '/webhooks/deliveries', $params, null, true);
    }

    /** The same list row by row: the next pages are asked for as you go. */
    public function allDeliveries(array $params = []): \Generator
    {
        return $this->http->pages('/webhooks/deliveries', 'deliveries', 100, $params);
    }

    /**
     * For a delivered or failed event: a new delivery with the same data and its own id goes to the same address, the old entry stays as it was. Up to 60 repeats an hour.
     */
    public function retry(string $id): array
    {
        return $this->http->call('POST', '/webhooks/deliveries/' . rawurlencode((string) $id) . '/retry', [], [], false);
    }
}

final class Deposits
{
    private $http;

    public function __construct(Http $http)
    {
        $this->http = $http;
    }

    /**
     * Returns the address to send USDT to. The address is permanent: later transfers to it are credited without a new invoice. If we ever have to change it, the deposit.address_changed webhook tells you.
     *
     * network (string, required): Network id from GET /networks.
     * amount_usd (string|float, required): Amount in USDT, a string or a number.
     * reference (string): Your own id, up to 64 characters. A repeat with it returns the same invoice.
     */
    public function create(array $params): array
    {
        return $this->http->call('POST', '/deposits', [], $params, isset($params['reference']));
    }

    /**
     * Status open, paid, expired or canceled, and every transfer we have seen with its confirmations. An expired invoice does no harm: the address is still yours. Canceled means the address is no longer in use, do not send money to it and create a new invoice with a new reference. A transfer is confirming, credited, in_review or below_minimum: the last one waits until later transfers to the same address bring the total to the minimum.
     */
    public function get(string $id): array
    {
        return $this->http->call('GET', '/deposits/' . rawurlencode((string) $id), [], null, true);
    }

    /**
     * For a transfer that was sent but is not in the balance yet. We look for it in every network we accept; if it went to your address, it is credited in the usual way. Up to 10 searches in 10 minutes.
     *
     * tx_hash (string, required): Transaction hash from the wallet or an explorer.
     */
    public function claim(array $params): array
    {
        return $this->http->call('POST', '/deposits/claim', [], $params, false);
    }
}

final class Transactions
{
    private $http;

    public function __construct(Http $http)
    {
        $this->http = $http;
    }

    /**
     * Every change of the balance, newest first: top-ups, orders, refunds. Each entry has the balance after it, so the sums can be checked against your books.
     *
     * type (string): deposit, order, refund, adjustment, withdrawal, plan or fee.
     * created_from (string): Entries from this moment: 2026-12-01 or 2026-12-01T00:00:00Z.
     * created_to (string): Entries before this moment.
     * page (int): Page number, from 1.
     * limit (int): Per page, up to 200. 100 by default.
     */
    public function list(array $params = []): array
    {
        return $this->http->call('GET', '/transactions', $params, null, true);
    }

    /** The same list row by row: the next pages are asked for as you go. */
    public function all(array $params = []): \Generator
    {
        return $this->http->pages('/transactions', 'transactions', 200, $params);
    }
}

final class Client
{
    const VERSION = '1.0.0';

    private $http;
    /** @var Products */
    public $products;
    /** @var Items */
    public $items;
    /** @var Skins */
    public $skins;
    /** @var Players */
    public $players;
    /** @var Orders */
    public $orders;
    /** @var Links */
    public $links;
    /** @var Webhooks */
    public $webhooks;
    /** @var Deposits */
    public $deposits;
    /** @var Transactions */
    public $transactions;

    /** @param array $options base_url, timeout (seconds, 30), retries (4), max_wait (seconds, 60) */
    public function __construct(string $apiKey, array $options = [])
    {
        $this->http = new Http($apiKey, $options);
        $this->products = new Products($this->http);
        $this->items = new Items($this->http);
        $this->skins = new Skins($this->http);
        $this->players = new Players($this->http);
        $this->orders = new Orders($this->http);
        $this->links = new Links($this->http);
        $this->webhooks = new Webhooks($this->http);
        $this->deposits = new Deposits($this->http);
        $this->transactions = new Transactions($this->http);
    }

    /**
     * The money available for orders right now.
     */
    public function balance(): array
    {
        return $this->http->call('GET', '/balance', [], null, true);
    }

    /**
     * All items in one response, several megabytes. Load it once, then ask every few minutes only for what has changed: send next_since from the last response as since. The answer then holds the new and changed items, removed holds the ids to take off sale, and moved holds the pairs of ids for items that a supplier has moved to another record. Both ids work in orders. The same item may come twice in a row, just write it over. If your discount has changed since that mark, every price is different, so all items come back in items.
     *
     * kind (string): Section, the first part of a product id: top-ups, gift-cards, subscriptions, game-keys or steam-gifts.
     * since (string): next_since from the previous response. Without it the whole list comes.
     * lang (string): Language of regions, field labels and notes: en or ru. en by default.
     */
    public function pricelist(array $params = []): array
    {
        return $this->http->call('GET', '/pricelist', $params, null, true);
    }

    /**
     * How much of each currency one US dollar costs at central bank rates, renewed four times a day. With them you get the price of a card against its face value: price_usd × rate ÷ face.amount. A currency without a fresh rate is left out. Order prices do not depend on these rates.
     */
    public function rates(): array
    {
        return $this->http->call('GET', '/rates', [], null, true);
    }

    /**
     * No key is needed. What works right now: the site, orders, webhooks, prices and every USDT network. Status ok, slow (works with a delay), down or off (paused by us); the overall status takes the worst of them and becomes unknown when there have been no checks for five minutes. note explains the reason: part or all of the suppliers do not answer, job (a failure on our side), off (new orders are closed), test. last_read_at is when a network or the prices were last read, uptime_30d is the share of time without failures. Renewed once a minute.
     */
    public function status(): array
    {
        return $this->http->call('GET', '/status', [], null, true);
    }

    /**
     * Networks that accept USDT now, cheapest first, and the minimum amount in each.
     */
    public function networks(): array
    {
        return $this->http->call('GET', '/networks', [], null, true);
    }
}
