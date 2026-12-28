<?php
// Receive our webhooks: check the signature, answer at once, handle each event one time.
// PHP 7.4 or newer. Put the file on your site and give its address in the account. To try it on your computer:
//   TWS_WEBHOOK_SECRET=whsec_... php -S 127.0.0.1:8080 webhook.php

$SECRET = getenv('TWS_WEBHOOK_SECRET');
// With an empty secret anyone could sign an event, so without one every request is refused.
if (!$SECRET) {
    error_log('Set TWS_WEBHOOK_SECRET: the signing secret of your webhook address.');
    http_response_code(500);
    exit;
}

/** A header that must be a plain number. -1 for anything else. */
function number(string $text): int
{
    return preg_match('/\A[0-9]{1,12}\z/', $text) ? (int) $text : -1;
}

/** $raw is the body exactly as it arrived, before json_decode. */
function is_ours(string $raw, string $secret): bool
{
    $timestamp = $_SERVER['HTTP_X_TWS_TIMESTAMP'] ?? '';
    if (number($timestamp) < 0 || abs(time() - number($timestamp)) > 300) { // older than five minutes
        return false;
    }
    $want = 'sha256=' . hash_hmac('sha256', $timestamp . '.' . $raw, $secret);
    return hash_equals($want, $_SERVER['HTTP_X_TWS_SIGNATURE'] ?? '');
}

/**
 * True the first time an event id is seen. Here the ids live in a file in the temp folder:
 * keep them in your database, in a column with a unique index.
 */
function first_time(string $id): bool
{
    $file = fopen(sys_get_temp_dir() . '/tws-webhook-handled.txt', 'c+');
    flock($file, LOCK_EX);
    $new = !in_array($id, explode("\n", stream_get_contents($file)), true);
    if ($new) {
        fwrite($file, $id . "\n");
    }
    flock($file, LOCK_UN);
    fclose($file);
    return $new;
}

function handle(array $event): void
{
    $name = $event['event'];
    $data = $event['data'] ?? [];
    if ($name === 'order.completed') {
        // Deliver to your customer. data is the order: codes are in delivery, a ready message in customer_text.
        error_log("completed {$data['reference']}" . (!empty($event['test']) ? ' (test)' : ''));
    } elseif ($name === 'order.refunded') {
        // Not fulfilled, the money is back on your balance: refund your customer.
        error_log("refunded {$data['reference']}: {$data['error']}");
    } elseif ($name === 'balance.low') {
        error_log("balance is low: {$data['balance_usd']}");
    } else {
        // New events may appear. Answer 2xx to the ones you do not know.
        error_log("skipped $name");
    }
}

$length = number($_SERVER['CONTENT_LENGTH'] ?? '');
$raw = $length >= 0 && $length <= 1000000 ? (string) file_get_contents('php://input') : '';
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || !is_ours($raw, $SECRET)) {
    http_response_code(401);
    exit;
}
// Answer first: we wait 10 seconds, then send the event again. Do the slow work after.
http_response_code(200);
header('Content-Length: 0');
if (function_exists('fastcgi_finish_request')) {
    fastcgi_finish_request(); // PHP-FPM: the answer leaves now, the script goes on
} else {
    ignore_user_abort(true);
    flush();
}
$event = json_decode($raw, true);
if (!is_array($event) || !isset($event['id'], $event['event'])) {
    exit;
}
if (!first_time((string) $event['id'])) { // a repeat carries the same id
    exit;
}
handle($event);
