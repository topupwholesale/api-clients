<?php
// The plugin in a real WordPress with WooCommerce against a test key: import, prices, product form, cart, payment, delivery.
//   wp eval-file tests/check.php
// Needs in wp-config.php: TOPUPWS_API_URL (optional) and TOPUPWS_API_KEY with a test key. Prints OK or FAIL for every check.
namespace TopupWholesale\Woo;

$GLOBALS['calls'] = array();
$GLOBALS['mails'] = array();
$GLOBALS['fake']  = array();
\add_action( 'http_api_debug', function ( $response, $context, $class, $request, $url ) {
	$GLOBALS['calls'][] = $request['method'] . ' ' . \preg_replace( '~^.*/api/v1~', '', $url ) . ' ' . ( \is_wp_error( $response ) ? $response->get_error_message() : \wp_remote_retrieve_response_code( $response ) );
}, 10, 5 );
\add_filter( 'pre_wp_mail', function ( $null, $atts ) {
	$GLOBALS['mails'][] = $atts;
	return true;
}, 10, 2 );
// A test can answer instead of the API: path => [status, body].
\add_filter( 'pre_http_request', function ( $pre, $args, $url ) {
	foreach ( $GLOBALS['fake'] as $path => $answer ) {
		if ( false !== \strpos( $url, $path ) ) {
			return $answer ? array( 'headers' => array(), 'body' => \wp_json_encode( $answer[1] ), 'response' => array( 'code' => $answer[0], 'message' => '' ), 'cookies' => array(), 'filename' => null ) : new \WP_Error( 'cut', 'cut' );
		}
	}
	return $pre;
}, 10, 3 );
$GLOBALS['bad'] = 0;
function ok( string $name, $cond, $detail = '' ): void {
	$GLOBALS['bad'] += $cond ? 0 : 1;
	echo ( $cond ? 'OK ' : 'FAIL ' ) . $name . ( $cond ? '' : ' :: ' . \substr( \is_string( $detail ) ? $detail : \wp_json_encode( $detail ), 0, 500 ) . ' :: ' . \implode( ', ', \array_slice( $GLOBALS['calls'], -6 ) ) ) . "\n";
}
function run( string $hook, ?int $order_id = null ): int {
	$n = 0;
	foreach ( \as_get_scheduled_actions( array( 'hook' => $hook, 'group' => GROUP, 'status' => \ActionScheduler_Store::STATUS_PENDING, 'per_page' => 100 ), 'ids' ) as $id ) {
		$args = \array_values( \ActionScheduler::store()->fetch_action( $id )->get_args() );
		if ( null === $order_id || (int) $args[0] === $order_id ) {
			\ActionScheduler_QueueRunner::instance()->process_action( $id );
			++$n;
		}
	}
	return $n;
}
function notices(): string {
	$text = \implode( ' ', \array_column( \wc_get_notices( 'error' ), 'notice' ) );
	\wc_clear_notices();
	return $text;
}
function add( $variation, array $fields, int $quantity = 1 ) {
	$_POST = $fields ? array( 'topupws_field' => $fields ) : array();
	$id    = $variation->get_parent_id();
	$done  = \apply_filters( 'woocommerce_add_to_cart_validation', true, $id ? $id : $variation->get_id(), $quantity, $id ? $variation->get_id() : 0 )
		? WC()->cart->add_to_cart( $id ? $id : $variation->get_id(), $quantity, $id ? $variation->get_id() : 0, $id ? $variation->get_variation_attributes() : array() ) : false;
	$_POST = array();
	return $done;
}
function pay( bool $empty = true ): \WC_Order {
	$id    = WC()->checkout()->create_order( array( 'billing_email' => 'buyer@test.invalid', 'billing_first_name' => 'Test', 'payment_method' => 'bacs' ) );
	$order = \wc_get_order( $id );
	WC()->cart->empty_cart();
	$order->payment_complete();
	return \wc_get_order( $id );
}
function deliver_all( \WC_Order $order ): \WC_Order {
	for ( $i = 0; $i < 8; $i++ ) {
		run( 'topupws_deliver', $order->get_id() );
		$order = \wc_get_order( $order->get_id() );
		if ( ! \as_has_scheduled_action( 'topupws_deliver', null, GROUP ) ) {
			break;
		}
		\sleep( 2 );
	}
	return $order;
}
function note_texts( \WC_Order $order ): string {
	return \implode( ' | ', \array_column( \wc_get_order_notes( array( 'order_id' => $order->get_id() ) ), 'content' ) );
}

\wc_load_cart();
WC()->cart->empty_cart();
\update_option( 'woocommerce_currency', 'USD' );
\delete_option( 'topupws_settings' );
save_settings( array( 'markup' => '20' ) );
foreach ( array_values( imported() ) as $old ) {
	\wc_get_product( $old )->delete( true );
}

// 1. Prices.
ok( 'price: markup and rounding up to a cent', '1.13' === selling_price( '0.936', 1.0 ), selling_price( '0.936', 1.0 ) );
ok( 'price: an exact amount is not pushed up', '12.00' === selling_price( '10', 1.0 ) );
save_settings( array( 'round' => '0.5' ) );
ok( 'price: rounding step', '1.50' === selling_price( '0.936', 1.0 ) && '1.00' === selling_price( '0.8', 1.0 ), selling_price( '0.936', 1.0 ) );
save_settings( array( 'round' => '' ) );
ok( 'price: no rate, no price', '' === selling_price( '1', 0.0 ) );
\update_option( 'woocommerce_currency', 'TRY' );
\delete_transient( 'topupws_rates' );
$try = rate();
ok( 'rate: comes from the API', $try > 5, $try );
save_settings( array( 'rate' => '50' ) );
ok( 'rate: your own wins', 50.0 === rate() && 50.0 !== rate( 'EUR' ) && rate( 'EUR' ) > 0 );
save_settings( array( 'rate' => '' ) );
\update_option( 'woocommerce_currency', 'USD' );

// 2. Import.
$games = call( 'GET', '/products?kind=top-ups&q=mobile%20legends' )[1]['products'];
ok( 'catalog: search finds the game', $games && 'top-ups/mobile-legends' === $games[0]['id'], $games );
\as_enqueue_async_action( 'topupws_import', array( 'top-ups/mobile-legends', 'GLOBAL' ), GROUP );
run( 'topupws_import' );
$parent = \wc_get_product( imported()['top-ups/mobile-legends|GLOBAL'] ?? 0 );
ok( 'import: a draft with variations', $parent && 'draft' === $parent->get_status() && count( $parent->get_children() ) > 3, \get_option( 'topupws_import_errors' ) );
\as_enqueue_async_action( 'topupws_import', array( 'top-ups/mobile-legends', 'GLOBAL' ), GROUP );
run( 'topupws_import' );
ok( 'import: the same product is not made twice', 1 === count( linked_products() ) && count( linked_products()['top-ups/mobile-legends'] ) === count( $parent->get_children() ) );
$parent->set_status( 'publish' );
$parent->save();
$variations = \array_map( 'wc_get_product', $parent->get_children() );
$one        = $variations[0];
$item       = call( 'GET', '/items/' . $one->get_meta( '_topupws_item' ) )[1];
ok( 'import: price is ours plus the markup', selling_price( $item['price_usd'], 1.0 ) === \wc_format_decimal( $one->get_regular_price(), 2 ), array( $item['price_usd'], $one->get_regular_price() ) );
ok( 'import: fields of the game', array( 'userid', 'serverid' ) === \array_column( fields_of( $parent->get_id() ), 'key' ) );
$names = \array_map( function ( $v ) { return \implode( ' ', $v->get_attributes() ); }, $variations );
ok( 'import: every amount has its own name', count( $names ) === count( \array_unique( $names ) ), $names );
$empty = import_product( 'top-ups/no-such-game', 'GLOBAL' );
ok( 'import: an unknown product gives an error, not a product', \is_wp_error( $empty ) );

// 3. The page and the cart.
$GLOBALS['product'] = $parent;
\ob_start();
\do_action( 'woocommerce_before_add_to_cart_button' );
$form = \ob_get_clean();
ok( 'page: both fields are on it', false !== \strpos( $form, 'topupws_field[userid]' ) && false !== \strpos( $form, 'topupws_field[serverid]' ), $form );
ok( 'cart: without the ID it does not go in', ! add( $one, array() ) && '' !== notices() );
ok( 'cart: an unknown player is stopped', ! add( $one, array( 'userid' => '0000123', 'serverid' => '2001' ) ) && false !== \strpos( notices(), 'does not know' ) );
ok( 'cart: more pieces than one order takes are refused', ! add( $one, array( 'userid' => '5123456789', 'serverid' => '2001' ), 5 ) && '' !== notices() );
$good = array( 'userid' => '5123456789', 'serverid' => '2001' );
ok( 'cart: a good player goes in', (bool) add( $one, $good ), notices() );
$line = \current( WC()->cart->get_cart() );
$data = \apply_filters( 'woocommerce_get_item_data', array(), $line );
ok( 'cart: the customer sees the ID', in_array( '5123456789', \array_column( $data, 'value' ), true ), $data );
WC()->cart->set_quantity( \key( WC()->cart->get_cart() ), 7 );
\do_action( 'woocommerce_check_cart_items' );
ok( 'cart: a raised quantity does not reach the payment', '' !== notices() );
WC()->cart->set_quantity( \key( WC()->cart->get_cart() ), 1 );
\do_action( 'woocommerce_check_cart_items' );
ok( 'cart: a correct cart passes', '' === notices() );

// 4. Delivery of a top-up.
$order = pay();
ok( 'order: waits in the queue after the payment', \as_has_scheduled_action( 'topupws_deliver', array( $order->get_id() ), GROUP ) && 'processing' === $order->get_status(), $order->get_status() );
$order = deliver_all( $order );
$row   = \current( $order->get_items() );
ok( 'order: delivered and completed', 'completed' === $order->get_status() && 'completed' === $row->get_meta( '_topupws_status' ), array( $order->get_status(), note_texts( $order ) ) );
$reference = 'woo-' . store_mark() . '-' . $order->get_id() . '-' . $row->get_id();
$found     = call( 'GET', '/orders?reference=' . $reference )[1];
ok( 'order: one order with our reference', 1 === ( $found['total'] ?? 0 ), $found );
$before = call( 'GET', '/balance' )[1]['balance_usd'];
queue( $order->get_id() );
run( 'topupws_deliver', $order->get_id() );
ok( 'order: a second run buys nothing', call( 'GET', '/balance' )[1]['balance_usd'] === $before );

// 5. Refusal: the player that passes the check but fails later (test keys refund an ID starting with 0000).
save_settings( array( 'check_player' => 'no' ) );
add( $one, array( 'userid' => '0000777', 'serverid' => '1' ) );
$GLOBALS['mails'] = array();
$order            = deliver_all( pay() );
$alerts = \array_filter( $GLOBALS['mails'], function ( $m ) { return false !== \strpos( $m['subject'], 'needs you' ); } );
ok( 'refund: stays in Processing, the owner gets one email', 'processing' === $order->get_status() && 1 === count( $alerts ) && false !== \strpos( note_texts( $order ), 'Refund the customer' ), array( $order->get_status(), count( $GLOBALS['mails'] ), note_texts( $order ) ) );
save_settings( array( 'check_player' => 'yes' ) );

// 6. The purchase price has grown above the price of the sale.
add( $one, $good );
foreach ( WC()->cart->get_cart() as $c ) {
	$c['data']->set_price( '0.01' );
}
WC()->cart->calculate_totals();
$order = pay();
$row   = \current( $order->get_items() );
ok( 'loss protection: the cap is the price of the sale', '0.010' === price_cap( $order, $row ), price_cap( $order, $row ) );
$order = deliver_all( $order );
ok( 'loss protection: nothing is bought, the order waits', 'processing' === $order->get_status() && false !== \strpos( note_texts( $order ), 'nothing was bought' ), note_texts( $order ) );
$actions = \apply_filters( 'woocommerce_order_actions', array(), $order );
ok( 'loss protection: the order can be tried again', isset( $actions['topupws_retry'] ) );
save_settings( array( 'no_loss' => 'no' ) );
\do_action( 'woocommerce_order_action_topupws_retry', $order );
$order = deliver_all( $order );
ok( 'retry: delivered once the protection is off', 'completed' === $order->get_status(), note_texts( $order ) );
save_settings( array( 'no_loss' => 'yes' ) );

// 7. No answer from the API: the order is asked again and is not lost.
add( $one, $good );
$order            = pay();
$GLOBALS['fake']  = array( '/orders' => null );
$GLOBALS['mails'] = array();
run( 'topupws_deliver', $order->get_id() );
ok( 'cut: a repeat is planned, no email', \as_has_scheduled_action( 'topupws_deliver', array( $order->get_id(), 2 ), GROUP ) && ! $GLOBALS['mails'] );
$GLOBALS['fake'] = array();
$order           = deliver_all( $order );
ok( 'cut: delivered after the connection is back', 'completed' === $order->get_status(), note_texts( $order ) );

// 8. A gift card: codes for the customer, two pieces.
$card = import_product( 'gift-cards/steam', 'GLOBAL' );
ok( 'card: imported without fields', ! \is_wp_error( $card ) && array() === fields_of( (int) $card ), $card );
$card = \wc_get_product( $card );
$card->set_status( 'publish' );
$card->save();
$sold = null;
foreach ( $card->get_children() as $id ) {
	$v = \wc_get_product( $id );
	if ( $v->is_in_stock() && $v->get_meta( '_topupws_max' ) > 1 ) {
		$sold = $v;
		break;
	}
}
ok( 'card: goes to the cart without questions', (bool) add( $sold, array(), 2 ), notices() );
$GLOBALS['mails'] = array();
$order            = deliver_all( pay() );
$codes            = \current( $order->get_items() )->get_meta( '_topupws_codes' );
ok( 'card: two codes', 'completed' === $order->get_status() && 2 === count( (array) $codes ), array( $codes, note_texts( $order ) ) );
\ob_start();
\do_action( 'woocommerce_order_item_meta_end', 1, \current( $order->get_items() ), $order, false );
$html = \ob_get_clean();
ok( 'card: the customer sees the codes in the order', 2 === \substr_count( $html, '<code>' ), $html );
ok( 'card: and gets a letter', (bool) \array_filter( $GLOBALS['mails'], function ( $m ) use ( $codes ) { return 'buyer@test.invalid' === $m['to'] && false !== \strpos( $m['message'], $codes[0] ); } ), \array_column( $GLOBALS['mails'], 'subject' ) );

// 9. Hourly update.
$first = \wc_get_product( $variations[1]->get_id() );
$own   = \wc_get_product( $variations[2]->get_id() );
$first->set_regular_price( '999' );
$first->save();
$own->update_meta_data( '_topupws_auto', 'no' );
$own->set_regular_price( '777' );
$own->save();
\do_action( 'topupws_sync' );
ok( 'sync: a task for each product of ours', 2 === run( 'topupws_sync_product' ) );
ok( 'sync: the price is back to ours plus the markup', (float) \wc_get_product( $first->get_id() )->get_regular_price() < 100 );
ok( 'sync: a price you set by hand stays', 777.0 === (float) \wc_get_product( $own->get_id() )->get_regular_price() );
$GLOBALS['fake'] = array( '/products/top-ups' => null );
sync_product( 'top-ups/mobile-legends' );
ok( 'sync: no answer changes nothing', \wc_get_product( $one->get_id() )->is_in_stock() );
$GLOBALS['fake'] = array( '/products/top-ups' => array( 404, array() ), '/items/' => array( 404, array() ) );
sync_product( 'top-ups/mobile-legends' );
ok( 'sync: an item that is gone is out of stock', ! \wc_get_product( $one->get_id() )->is_in_stock() && 'outofstock' === \wc_get_product( $parent->get_id() )->get_stock_status() );
$GLOBALS['fake'] = array();
sync_product( 'top-ups/mobile-legends' );
ok( 'sync: and comes back', \wc_get_product( $one->get_id() )->is_in_stock() && \wc_get_product( $parent->get_id() )->is_in_stock() );

// 10. A product made by hand.
$hand = new \WC_Product_Simple();
$hand->set_name( 'By hand' );
$hand->save();
ok( 'editor: a wrong id is refused', '' !== link_item( $hand, 'nothing', '', true ) && ! $hand->get_meta( '_topupws_item' ) );
ok( 'editor: the item is linked with its own markup', '' === link_item( $hand, $item['id'], '100', true ) && (float) selling_price( $item['price_usd'], 1.0, 100.0 ) === (float) $hand->get_regular_price(), $hand->get_regular_price() );
link_item( $hand, '', '', false );
ok( 'editor: and unlinked', ! $hand->get_meta( '_topupws_item' ) && ! fields_of( $hand->get_id() ) );
$hand->delete( true );

// 11. The webhook.
save_settings( array( 'webhook_secret' => 'whsec_test' ) );
function send( string $body, ?string $secret, int $shift = 0 ): int {
	$r = new \WP_REST_Request( 'POST', '/topup-wholesale/v1/webhook' );
	$t = (string) ( \time() + $shift );
	$r->set_body( $body );
	$r->set_header( 'x-tws-timestamp', $t );
	if ( null !== $secret ) {
		$r->set_header( 'x-tws-signature', 'sha256=' . \hash_hmac( 'sha256', $t . '.' . $body, $secret ) );
	}
	return \rest_do_request( $r )->get_status();
}
$event = \wp_json_encode( array( 'event' => 'order.completed', 'data' => array( 'reference' => 'woo-' . store_mark() . '-4242-1' ) ) );
ok( 'webhook: without or with a wrong signature it is refused', 401 === send( $event, null ) && 401 === send( $event, 'other' ) && 401 === send( $event, 'whsec_test', -900 ) );
ok( 'webhook: a signed one wakes the order', 200 === send( $event, 'whsec_test' ) && \as_has_scheduled_action( 'topupws_deliver', array( 4242 ), GROUP ) );
save_settings( array( 'webhook_secret' => '' ) );
ok( 'webhook: without a secret nobody gets in', 401 === send( $event, '' ) );
\as_unschedule_all_actions( 'topupws_deliver', null, GROUP );

echo $GLOBALS['bad'] ? "\n{$GLOBALS['bad']} failed\n" : "\nall passed\n";
