<?php
/**
 * The price in the store: our price in US dollars, the exchange rate, your markup and the rounding.
 *
 * @package TopupWholesale
 */

namespace TopupWholesale\Woo;

defined( 'ABSPATH' ) || exit;

/** How much of a currency, by default the one of the store, one US dollar costs. 0 when it is unknown: then no price is written. */
function rate( string $currency = '' ): float {
	$store    = get_woocommerce_currency();
	$currency = '' === $currency ? $store : $currency;
	if ( 'USD' === $currency ) {
		return 1.0;
	}
	$own = $currency === $store ? (float) setting( 'rate' ) : 0;
	if ( $own > 0 ) {
		return $own;
	}
	$rates = get_transient( 'topupws_rates' );
	if ( ! is_array( $rates ) ) {
		list( $status, $answer ) = call( 'GET', '/rates' );
		if ( 200 !== $status || empty( $answer['rates'] ) ) {
			return 0.0;
		}
		$rates = $answer['rates'];
		set_transient( 'topupws_rates', $rates, 6 * HOUR_IN_SECONDS );
	}
	return isset( $rates[ $currency ] ) ? (float) $rates[ $currency ] : 0.0;
}

/** The selling price for one piece, or an empty string when the rate is unknown. Always rounded up. */
function selling_price( string $price_usd, float $rate, ?float $markup = null ): string {
	if ( $rate <= 0 || (float) $price_usd <= 0 ) {
		return '';
	}
	$markup   = null === $markup ? (float) setting( 'markup' ) : $markup;
	$decimals = wc_get_price_decimals();
	$step     = max( (float) setting( 'round' ), 1 / ( 10 ** $decimals ) );
	$price    = (float) $price_usd * $rate * ( 1 + max( 0, $markup ) / 100 );
	// A tiny part is taken off before rounding up: 12.000000001 is 12, not 13.
	return wc_format_decimal( ceil( $price / $step - 1e-6 ) * $step, $decimals );
}

/** Product ids in the store that sell our items: simple products and variations, by the id of our product. */
function linked_products(): array {
	global $wpdb;
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- one indexed lookup by meta key once an hour, WC_Product_Query cannot return variations with a meta value
	$rows = $wpdb->get_results( "SELECT m.post_id, m.meta_value FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id AND p.post_status <> 'trash' WHERE m.meta_key = '_topupws_product'" );
	$list = array();
	foreach ( $rows as $row ) {
		$list[ $row->meta_value ][] = (int) $row->post_id;
	}
	return $list;
}

// Every hour: one task for each of our products that the store sells.
add_action(
	'topupws_sync',
	function () {
		if ( ! setting( 'api_key' ) ) {
			return;
		}
		$delay = 0;
		foreach ( array_keys( linked_products() ) as $product_id ) {
			as_schedule_single_action( time() + $delay, 'topupws_sync_product', array( (string) $product_id ), GROUP );
			$delay += 2; // the API takes up to 300 requests a minute, 60 with a test key
		}
	}
);
add_action( 'topupws_sync_product', __NAMESPACE__ . '\\sync_product' );

/** Prices and stock of one of our products in the store. */
function sync_product( string $product_id ): void {
	$linked = linked_products()[ $product_id ] ?? array();
	list( $status, $answer ) = call( 'GET', '/products/' . implode( '/', array_map( 'rawurlencode', explode( '/', $product_id ) ) ) );
	if ( ! $linked || ( 200 !== $status && 404 !== $status ) ) {
		return; // no answer: the prices stay as they are, the next hour asks again
	}
	$items   = array_column( $answer['items'] ?? array(), null, 'id' );
	$rate    = rate();
	$parents = array();
	foreach ( $linked as $post_id ) {
		$product = wc_get_product( $post_id );
		if ( ! $product ) {
			continue;
		}
		$item_id = (string) $product->get_meta( '_topupws_item' );
		$item    = $items[ $item_id ] ?? null;
		if ( ! $item ) {
			// The item may have moved to another record: the API then answers with the new id.
			list( $one, $moved ) = call( 'GET', '/items/' . rawurlencode( $item_id ) );
			if ( 200 === $one ) {
				$item = $moved;
				$product->update_meta_data( '_topupws_item', $moved['id'] );
			} elseif ( 404 !== $one ) {
				continue;
			}
		}
		apply_item( $product, $item, $rate );
		$product->save();
		if ( $product->get_parent_id() ) {
			$parents[ $product->get_parent_id() ] = true;
		}
	}
	foreach ( array_keys( $parents ) as $parent_id ) {
		\WC_Product_Variable::sync( $parent_id );
	}
}

/** Writes the price and the stock of our item into a product or a variation. Null: the item is no longer sold. */
function apply_item( $product, ?array $item, float $rate ): void {
	$product->set_stock_status( $item && $item['in_stock'] ? 'instock' : 'outofstock' );
	if ( ! $item ) {
		return;
	}
	$product->update_meta_data( '_topupws_cost', $item['price_usd'] );
	$product->update_meta_data( '_topupws_max', (int) $item['max_quantity'] );
	$product->update_meta_data( '_topupws_min', (int) $item['min_quantity'] );
	if ( 'yes' === $product->get_meta( '_topupws_auto' ) ) {
		$own   = $product->get_meta( '_topupws_markup' );
		$price = selling_price( $item['price_usd'], $rate, '' === $own ? null : (float) $own );
		if ( '' !== $price ) {
			$product->set_regular_price( $price );
		}
	}
}
