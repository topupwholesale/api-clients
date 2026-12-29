<?php
// Copy this file to config.php and fill it in. The folder shop/ lies NEXT TO public_html, the web server does not reach it.
return [
    // Your shop
    'name' => 'My Top-up Shop',
    'url' => 'https://shop.example.com',      // without a slash at the end
    'color' => '#2563eb',                     // buttons and links
    'contact' => 'https://t.me/your_support', // the "Contact us" link on every page

    // What you sell: ids of products from https://topupwholesale.com/api-docs, in the order of the home page
    'products' => ['top-ups/pubg-mobile', 'top-ups/free-fire', 'top-ups/mobile-legends', 'gift-cards/steam'],
    'markup' => 12, // percent on top of the wholesale price

    // Your account at topupwholesale.com. A test key (twk_test_) runs the whole shop without money.
    'key' => 'twk_test_...',
    'webhook_secret' => 'whsec_...',

    // Way 1. You take payments yourself: the customer sees this text, you press "Payment received" on /admin.
    'pay_text' => "Send the exact amount to:\nName of the bank or wallet, account number\nThen write the transaction number below.",
    // The password for /admin. Make the line with: php public_html/index.php password "your password"
    'admin' => '',

    // Way 2. A payment provider: the customer goes to pay_url, the provider reports to https://your-shop/paid. Fill in both lines to switch it on.
    'pay_url' => '',
    'pay_secret' => '',
];
