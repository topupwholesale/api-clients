<?php
/**
 * The product page, the cart and the checkout: the customer types what the item asks for.
 *
 * @package TopupWholesale
 */

namespace TopupWholesale\Woo;

defined( 'ABSPATH' ) || exit;

/** What a product asks the customer for. Variations share the form of their product. */
function fields_of( int $product_id ): array {
	$product = wc_get_product( $product_id );
	$fields  = $product ? $product->get_meta( '_topupws_fields' ) : array();
	return is_array( $fields ) ? $fields : array();
}

add_action(
	'woocommerce_before_add_to_cart_button',
	function () {
		global $product;
		if ( ! $product instanceof \WC_Product ) {
			return;
		}
		$typed = typed(); // after a refusal the form comes back with what was typed
		foreach ( fields_of( $product->get_id() ) as $field ) {
			$args = array(
				'type'              => empty( $field['options'] ) ? 'text' : 'select',
				'label'             => $field['label'],
				'required'          => true,
				'id'                => 'topupws_' . $field['key'],
				'custom_attributes' => array( 'maxlength' => 100, 'required' => 'required' ),
			);
			if ( ! empty( $field['options'] ) ) {
				$args['options']           = array( '' => __( 'Choose', 'topup-wholesale' ) ) + array_column( $field['options'], 'label', 'value' );
				$args['custom_attributes'] = array( 'required' => 'required' );
			}
			woocommerce_form_field( 'topupws_field[' . $field['key'] . ']', $args, $typed[ $field['key'] ] ?? '' );
		}
	}
);

/** What the customer typed on the product page, by field key. */
function typed(): array {
	// phpcs:ignore WordPress.Security.NonceVerification, WordPress.Security.ValidatedSanitizedInput -- the public add to cart form of WooCommerce has no nonce, every value is cleaned below
	$raw = isset( $_POST['topupws_field'] ) && is_array( $_POST['topupws_field'] ) ? wp_unslash( $_POST['topupws_field'] ) : array();
	$out = array();
	foreach ( $raw as $key => $value ) {
		$value = is_string( $value ) ? substr( trim( sanitize_text_field( $value ) ), 0, 100 ) : '';
		if ( '' !== $value ) {
			$out[ sanitize_text_field( (string) $key ) ] = $value;
		}
	}
	return $out;
}

/** The first problem with the typed values, or an empty string. */
function problem_with( array $fields, array $values ): string {
	foreach ( $fields as $field ) {
		$value = $values[ $field['key'] ] ?? '';
		if ( '' === $value || ( ! empty( $field['options'] ) && ! in_array( $value, array_map( 'strval', array_column( $field['options'], 'value' ) ), true ) ) ) {
			/* translators: %s: name of the field, for example Player ID */
			return sprintf( __( 'Fill in "%s".', 'topup-wholesale' ), $field['label'] );
		}
	}
	return '';
}

/** The player as the game knows them. An unknown ID is stopped here, before the payment. */
function check_player( string $item_id, array $values ): array {
	$key  = 'topupws_player_' . md5( $item_id . wp_json_encode( $values ) );
	$seen = get_transient( $key );
	if ( is_array( $seen ) ) {
		return $seen;
	}
	list( $status, $answer ) = call( 'POST', '/players/check', array( 'item_id' => $item_id, 'fields' => (object) $values ), 8 );
	if ( 200 !== $status || 'unavailable' === $answer['status'] ) {
		return array( 'status' => 'unavailable', 'name' => '' ); // no answer does not stop the sale
	}
	$result = array( 'status' => $answer['status'], 'name' => (string) $answer['name'] );
	set_transient( $key, $result, 10 * MINUTE_IN_SECONDS );
	return $result;
}

add_filter(
	'woocommerce_add_to_cart_validation',
	function ( $passed, $product_id, $quantity = 1, $variation_id = 0 ) {
		$sold    = wc_get_product( $variation_id ? $variation_id : $product_id );
		$item_id = $sold ? (string) $sold->get_meta( '_topupws_item' ) : '';
		if ( ! $passed || '' === $item_id ) {
			return $passed;
		}
		$max = (int) $sold->get_meta( '_topupws_max' );
		if ( $max > 0 && $quantity > $max ) {
			/* translators: %d: quantity */
			wc_add_notice( sprintf( __( 'One order can take up to %d of this item.', 'topup-wholesale' ), $max ), 'error' );
			return false;
		}
		$fields  = fields_of( (int) $product_id );
		$problem = problem_with( $fields, typed() );
		if ( ! $problem && $fields && 'yes' === setting( 'check_player' ) ) {
			$player = check_player( $item_id, typed() );
			if ( 'not_found' === $player['status'] ) {
				$problem = __( 'The game does not know this player. Check the ID and the server.', 'topup-wholesale' );
			} elseif ( 'wrong_region' === $player['status'] ) {
				$problem = __( 'This account belongs to another region, the item will not reach it.', 'topup-wholesale' );
			}
		}
		if ( $problem ) {
			wc_add_notice( $problem, 'error' );
			return false;
		}
		return $passed;
	},
	10,
	4
);

add_filter(
	'woocommerce_add_cart_item_data',
	function ( $data, $product_id, $variation_id = 0 ) {
		$sold    = wc_get_product( $variation_id ? $variation_id : $product_id );
		$item_id = $sold ? (string) $sold->get_meta( '_topupws_item' ) : '';
		$typed   = typed();
		if ( '' === $item_id ) {
			return $data;
		}
		foreach ( fields_of( (int) $product_id ) as $field ) {
			if ( isset( $typed[ $field['key'] ] ) ) {
				$data['topupws_fields'][ $field['key'] ] = $typed[ $field['key'] ];
			}
		}
		if ( ! empty( $data['topupws_fields'] ) && 'yes' === setting( 'check_player' ) ) {
			$data['topupws_player'] = check_player( $item_id, $data['topupws_fields'] )['name'];
		}
		return $data;
	},
	10,
	3
);

/** Labels and values of a cart line for people: the server by its name, not by its code. */
function shown_fields( int $product_id, array $values, string $player ): array {
	$shown = array();
	foreach ( fields_of( $product_id ) as $field ) {
		if ( isset( $values[ $field['key'] ] ) ) {
			$labels                   = array_column( $field['options'] ?? array(), 'label', 'value' );
			$shown[ $field['label'] ] = $labels[ $values[ $field['key'] ] ] ?? $values[ $field['key'] ];
		}
	}
	if ( '' !== $player ) {
		$shown[ __( 'Player', 'topup-wholesale' ) ] = $player;
	}
	return $shown;
}

add_filter(
	'woocommerce_get_item_data',
	function ( $shown, $cart_item ) {
		foreach ( shown_fields( $cart_item['product_id'], $cart_item['topupws_fields'] ?? array(), (string) ( $cart_item['topupws_player'] ?? '' ) ) as $label => $value ) {
			$shown[] = array( 'key' => $label, 'value' => $value );
		}
		return $shown;
	},
	10,
	2
);

// The cart page and both checkouts, the block one too: an item without its fields or with too many pieces does not reach the payment.
add_action(
	'woocommerce_check_cart_items',
	function () {
		foreach ( WC()->cart->get_cart() as $cart_item ) {
			$sold = $cart_item['data'];
			if ( ! $sold->get_meta( '_topupws_item' ) ) {
				continue;
			}
			if ( problem_with( fields_of( $cart_item['product_id'] ), $cart_item['topupws_fields'] ?? array() ) ) {
				/* translators: %s: product name */
				wc_add_notice( sprintf( __( '"%s" has no player ID. Remove it from the cart and add it again from its page.', 'topup-wholesale' ), $sold->get_name() ), 'error' );
			}
			$max = (int) $sold->get_meta( '_topupws_max' );
			if ( $max > 0 && $cart_item['quantity'] > $max ) {
				/* translators: 1: product name, 2: quantity */
				wc_add_notice( sprintf( __( '"%1$s": one order can take up to %2$d.', 'topup-wholesale' ), $sold->get_name(), $max ), 'error' );
			}
		}
	}
);
add_filter(
	'woocommerce_quantity_input_max',
	function ( $max, $product ) {
		$ours = $product ? (int) $product->get_meta( '_topupws_max' ) : 0;
		return $ours > 0 ? ( $max > 0 ? min( $max, $ours ) : $ours ) : $max;
	},
	10,
	2
);

// The order line keeps its own copy of the item id and the fields: a later edit of the product does not change a paid order.
add_action(
	'woocommerce_checkout_create_order_line_item',
	function ( $line, $cart_item_key, $values ) {
		$product = $line->get_product(); // the variation, when one was bought
		$item_id = $product ? $product->get_meta( '_topupws_item' ) : '';
		if ( ! $item_id ) {
			return;
		}
		$line->add_meta_data( '_topupws_item', $item_id );
		$line->add_meta_data( '_topupws_fields', $values['topupws_fields'] ?? array() );
		foreach ( shown_fields( $line->get_product_id(), $values['topupws_fields'] ?? array(), (string) ( $values['topupws_player'] ?? '' ) ) as $label => $value ) {
			$line->add_meta_data( $label, $value ); // shown to the customer and to you
		}
	},
	10,
	3
);

// The codes under the item: on the order page of the customer and in the emails sent after the delivery.
add_action(
	'woocommerce_order_item_meta_end',
	function ( $line_id, $line, $order, $plain_text = false ) {
		$codes = $line->get_meta( '_topupws_codes' );
		if ( ! $codes || ! is_array( $codes ) ) {
			return;
		}
		if ( $plain_text ) {
			echo "\n" . esc_html( implode( "\n", $codes ) ) . "\n";
			return;
		}
		foreach ( $codes as $code ) {
			echo '<br><code>' . esc_html( $code ) . '</code>';
		}
	},
	10,
	4
);
