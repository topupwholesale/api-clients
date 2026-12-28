<?php
// Keep the prices of your shop in step with ours: the whole list on the first run, then only what changed.
// PHP 7.4 or newer with the curl extension. Run it every few minutes.
//   TWS_KEY=twk_... php pricelist.php [markup_percent] [kind]
//   TWS_KEY=twk_... php pricelist.php 12 top-ups

$API = getenv('TWS_API') ?: "https://topupwholesale.com/api/v1";
$KEY = getenv('TWS_KEY');
$MARKUP = (int) ($argv[1] ?? 10);
$KIND = $argv[2] ?? ''; // one section, for example top-ups or gift-cards. Empty: the whole catalog
$STORE = 'prices.json'; // your database stands here: items by id and the mark of the last answer

/** Our price is a string like "0.936". Count in thousandths of a dollar, round your price up to a cent. */
function your_price(string $cost, int $markup): string
{
    $cents = intdiv((int) round((float) $cost * 1000) * (100 + $markup) + 999, 1000);
    return sprintf('%d.%02d', intdiv($cents, 100), $cents % 100);
}

$store = ['since' => '', 'items' => []];
if (file_exists($STORE)) {
    $store = json_decode(file_get_contents($STORE), true);
}

$query = [];
if ($KIND !== '') {
    $query['kind'] = $KIND;
}
if ($store['since'] !== '') {
    $query['since'] = $store['since']; // only what changed after the last run
}
$curl = curl_init($API . '/pricelist?' . http_build_query($query));
curl_setopt_array($curl, [
    CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $KEY],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 60,
]);
$text = curl_exec($curl);
$status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
if ($text === false || $status !== 200) {
    fwrite(STDERR, "pricelist: HTTP $status\n");
    exit(1);
}
$list = json_decode($text, true);

$items = $store['items'];
foreach ($list['items'] as $item) {
    $items[$item['id']] = [
        'product' => $item['product_name'],
        'name' => $item['name'],
        'region' => $item['region'],
        'cost_usd' => $item['price_usd'],
        'price_usd' => your_price($item['price_usd'], $MARKUP),
        'in_stock' => $item['in_stock'], // false: hide the item, an order for it is refused
    ];
}
// Gone from our catalog: take them off sale.
foreach ($list['removed'] as $id) {
    unset($items[$id]);
}
// The item has another id now. The old one still works in orders, but prices come under the new one.
foreach ($list['moved'] as $move) {
    if (isset($items[$move['from']]) && !isset($items[$move['to']])) {
        $items[$move['to']] = $items[$move['from']];
    }
    unset($items[$move['from']]);
}
file_put_contents($STORE, json_encode(['since' => $list['next_since'], 'items' => (object) $items]));

// A cell with a comma, a quote or a line break goes in quotes. fputcsv also quotes spaces, so the row is built by hand.
$cell = function ($value): string {
    $value = (string) $value;
    return preg_match('/[",\r\n]/', $value) ? '"' . str_replace('"', '""', $value) . '"' : $value;
};
$rows = ['id,product,item,region,cost_usd,price_usd,in_stock'];
foreach ($items as $id => $item) {
    $rows[] = implode(',', array_map($cell, [$id, $item['product'], $item['name'], $item['region'], $item['cost_usd'], $item['price_usd'], $item['in_stock'] ? 'yes' : 'no']));
}
file_put_contents('prices.csv', implode("\n", $rows) . "\n");

printf("changed %d, removed %d, moved %d, in the shop %d\n", count($list['items']), count($list['removed']), count($list['moved']), count($items));
