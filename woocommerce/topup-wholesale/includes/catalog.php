<?php
/**
 * Import: one product of ours in one region becomes a WooCommerce product with a variation for every amount.
 *
 * @package TopupWholesale
 */

namespace TopupWholesale\Woo;

defined( 'ABSPATH' ) || exit;

const MAX_VARIATIONS = 100;

/** Why the plugin cannot sell the item on its own, or an empty string. */
function not_for_store( array $item ): string {
	foreach ( $item['fields'] as $field ) {
		if ( 'password' === $field['type'] ) {
			return __( 'it needs the password of the game account', 'topup-wholesale' );
		}
		if ( 'select' === $field['type'] && empty( $field['options'] ) ) {
			return __( 'its list of servers is too long for a product page', 'topup-wholesale' );
		}
	}
	if ( 'steam_trade' === $item['delivery_type'] ) {
		return __( 'it is delivered as a Steam trade offer', 'topup-wholesale' );
	}
	return (int) $item['min_quantity'] > 1 ? __( 'it is sold only in packs of several pieces', 'topup-wholesale' ) : '';
}

/** The items of one import: sellable by the plugin and asking the customer for the same fields. An item out of stock comes too and opens when it is back. */
function choose_items( array $items ): array {
	$groups = array();
	foreach ( $items as $item ) {
		if ( (float) $item['price_usd'] > 0 && '' === not_for_store( $item ) ) {
			$groups[ implode( ',', array_column( $item['fields'], 'key' ) ) ][] = $item;
		}
	}
	// One product page has one form, so items that ask for something else stay out. The largest group wins.
	usort(
		$groups,
		function ( $a, $b ) {
			return count( $b ) <=> count( $a );
		}
	);
	$chosen = $groups[0] ?? array();
	usort(
		$chosen,
		function ( $a, $b ) {
			return (float) $a['price_usd'] <=> (float) $b['price_usd'];
		}
	);
	$named = array();
	foreach ( $chosen as $item ) {
		$name = $item['name'];
		if ( isset( $named[ $name ] ) && $item['section'] ) {
			$name .= ' (' . $item['section'] . ')';
		}
		if ( ! isset( $named[ $name ] ) ) { // the same amount from another record: the cheaper one is already in
			$named[ $name ] = $item;
		}
	}
	return array_slice( $named, 0, MAX_VARIATIONS, true );
}

/**
 * Creates a draft. Returns the id of the WooCommerce product or an error.
 *
 * @return int|\WP_Error
 */
function import_product( string $product_id, string $region, bool $with_image = true ) {
	$rate = rate();
	if ( $rate <= 0 ) {
		return new \WP_Error( 'topupws_rate', __( 'There is no exchange rate for the currency of your store. Enter your own rate in the settings.', 'topup-wholesale' ) );
	}
	$path = '/products/' . implode( '/', array_map( 'rawurlencode', explode( '/', $product_id ) ) );
	list( $status, $answer ) = call( 'GET', $path . ( $region ? '?region=' . rawurlencode( $region ) : '' ) );
	if ( 200 !== $status ) {
		return new \WP_Error( 'topupws_api', reason( $status, $answer ) );
	}
	$items = choose_items( $answer['items'] );
	if ( ! $items ) {
		return new \WP_Error( 'topupws_empty', __( 'Nothing here can be sold from a store page right now: the items are out of stock or need more than a player ID.', 'topup-wholesale' ) );
	}
	$first  = reset( $items );
	$fields = $first['fields'];
	$notes  = array_unique( array_column( $items, 'note' ) );
	$note   = 1 === count( $notes ) ? (string) reset( $notes ) : null; // one condition for all, or each amount has its own
	$label  = __( 'Amount', 'topup-wholesale' );

	$attribute = new \WC_Product_Attribute();
	$attribute->set_name( $label );
	$attribute->set_options( array_map( 'strval', array_keys( $items ) ) );
	$attribute->set_visible( false );
	$attribute->set_variation( true );

	$parent = new \WC_Product_Variable();
	$parent->set_name( $answer['name'] . ( $region && 'GLOBAL' !== $region ? ', ' . $first['region_name'] : '' ) );
	$parent->set_status( 'draft' );
	$parent->set_attributes( array( $attribute ) );
	$parent->set_short_description( esc_html( (string) $note ) );
	$parent->update_meta_data( '_topupws_fields', $fields );
	$parent->update_meta_data( '_topupws_source', $product_id . '|' . $region );
	$image = $with_image && $answer['image'] ? attach_image( $answer['image'], $answer['name'] ) : 0;
	if ( $image ) {
		$parent->set_image_id( $image );
	}
	$parent_id = $parent->save();

	$slug = sanitize_title( $label );
	foreach ( $items as $name => $item ) {
		$variation = new \WC_Product_Variation();
		$variation->set_parent_id( $parent_id );
		$variation->set_attributes( array( $slug => (string) $name ) );
		$variation->set_virtual( true );
		$variation->set_description( null === $note ? esc_html( (string) $item['note'] ) : '' ); // shown when the customer chooses the amount
		$variation->update_meta_data( '_topupws_item', $item['id'] );
		$variation->update_meta_data( '_topupws_product', $product_id );
		$variation->update_meta_data( '_topupws_auto', 'yes' );
		apply_item( $variation, $item, $rate );
		$variation->save();
	}
	\WC_Product_Variable::sync( $parent_id );
	return $parent_id;
}

// The import runs in the background: an import of twenty products does not hold the page.
add_action(
	'topupws_import',
	function ( $product_id, $region ) {
		if ( isset( imported()[ $product_id . '|' . $region ] ) ) {
			return;
		}
		$result = import_product( (string) $product_id, (string) $region );
		if ( is_wp_error( $result ) ) {
			$errors   = (array) get_option( 'topupws_import_errors', array() );
			$errors[] = $product_id . ', ' . $region . ': ' . $result->get_error_message();
			update_option( 'topupws_import_errors', array_slice( $errors, -10 ), false );
		}
	},
	10,
	2
);

/** The picture of the product goes into the media library once, a second region takes the same file. */
function attach_image( string $url, string $title ): int {
	$known = get_posts(
		array(
			'post_type'   => 'attachment',
			'meta_key'    => '_topupws_image', // phpcs:ignore WordPress.DB.SlowDBQuery -- runs only on an import
			'meta_value'  => $url, // phpcs:ignore WordPress.DB.SlowDBQuery
			'numberposts' => 1,
			'fields'      => 'ids',
		)
	);
	if ( $known ) {
		return (int) $known[0];
	}
	require_once ABSPATH . 'wp-admin/includes/media.php';
	require_once ABSPATH . 'wp-admin/includes/file.php';
	require_once ABSPATH . 'wp-admin/includes/image.php';
	$id = media_sideload_image( $url, 0, $title, 'id' );
	if ( is_wp_error( $id ) ) {
		return 0; // the product is fine without a picture
	}
	update_post_meta( $id, '_topupws_image', $url );
	return (int) $id;
}

/** Drafts and published products made by the import, by "product|region". */
function imported(): array {
	global $wpdb;
	// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- one indexed lookup by meta key on the import page
	$rows = $wpdb->get_results( "SELECT m.post_id, m.meta_value FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id AND p.post_status <> 'trash' WHERE m.meta_key = '_topupws_source'" );
	return array_column( $rows, 'post_id', 'meta_value' );
}

/**
 * Connects a product made by hand to one item of ours. Returns an error text or an empty string.
 */
function link_item( $product, string $item_id, string $markup, bool $auto ): string {
	if ( '' === $item_id ) {
		foreach ( array( '_topupws_item', '_topupws_product', '_topupws_fields', '_topupws_auto', '_topupws_markup', '_topupws_cost', '_topupws_max', '_topupws_min' ) as $key ) {
			$product->delete_meta_data( $key );
		}
		return '';
	}
	$markup = preg_match( '/\A\d+(\.\d+)?\z/', $markup ) ? $markup : '';
	$product->update_meta_data( '_topupws_auto', $auto ? 'yes' : 'no' );
	$product->update_meta_data( '_topupws_markup', $markup );
	list( $status, $item ) = call( 'GET', '/items/' . rawurlencode( $item_id ) );
	if ( 200 !== $status ) {
		/* translators: 1: item id, 2: reason */
		return sprintf( __( 'Item %1$s was not saved. %2$s', 'topup-wholesale' ), $item_id, reason( $status, $item ) );
	}
	$why = not_for_store( $item );
	if ( $why ) {
		/* translators: 1: item id, 2: reason */
		return sprintf( __( 'Item %1$s was not saved: %2$s.', 'topup-wholesale' ), $item_id, $why );
	}
	$product->update_meta_data( '_topupws_item', $item['id'] );
	$product->update_meta_data( '_topupws_product', $item['product_id'] );
	if ( $product->is_type( 'variation' ) ) {
		update_post_meta( $product->get_parent_id(), '_topupws_fields', $item['fields'] ); // the form is on the page of the parent
	} else {
		$product->update_meta_data( '_topupws_fields', $item['fields'] );
	}
	apply_item( $product, $item, rate() );
	return '';
}
