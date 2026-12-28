<?php
/**
 * Plugin Name: Topup Wholesale delivery
 * Description: When a WooCommerce order is paid, buys the sold item through the Topup Wholesale API and gives the code to the customer.
 * Version: 1.0.0
 * Requires PHP: 7.4
 * Requires Plugins: woocommerce
 *
 * One file: put it in wp-content/plugins and activate it. Then:
 *   1. In wp-config.php:
 *        define( 'TWS_KEY', 'twk_...' );              // your API key
 *        define( 'TWS_WEBHOOK_SECRET', 'whsec_...' ); // the signing secret of the webhook address
 *   2. In the account add the webhook address https://your-shop.example/wp-json/tws/v1/webhook
 *      (with plain permalinks: https://your-shop.example/?rest_route=/tws/v1/webhook)
 *   3. In a product or in a variation fill in "Topup Wholesale item id": the first column of prices.csv, which pricelist.php writes.
 * The line of an order gets the item id at the checkout. An order you create by hand in the admin, or one that
 * comes through the REST API of WooCommerce, is not delivered by the plugin.
 * Tested with WordPress 7.2 and WooCommerce 11.4 on PHP 7.4 and 8.3, with SQLite and MariaDB.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'before_woocommerce_init', function () {
	if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
		\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', __FILE__, true );
	}
} );

/** One call to the API. Returns the HTTP status and the decoded body. The status is 0 when no answer came. */
function tws_call( string $method, string $path, ?array $body = null ): array {
	$answer = wp_remote_request( ( defined( 'TWS_API' ) && TWS_API ? TWS_API : "https://topupwholesale.com/api/v1" ) . $path, array(
		'method'  => $method,
		'timeout' => 30,
		'headers' => array( 'Authorization' => 'Bearer ' . TWS_KEY, 'Content-Type' => 'application/json' ),
		'body'    => null === $body ? null : wp_json_encode( $body ),
	) );
	if ( is_wp_error( $answer ) ) {
		return array( 0, array() );
	}
	$data = json_decode( wp_remote_retrieve_body( $answer ), true );
	return array( (int) wp_remote_retrieve_response_code( $answer ), is_array( $data ) ? $data : array() );
}

// 1. The product editor: which item of ours the product sells and the highest price you agree to buy it for.

add_action( 'woocommerce_product_options_general_product_data', function () {
	echo '<div class="options_group show_if_simple">';
	woocommerce_wp_text_input( array( 'id' => '_tws_item_id', 'label' => 'Topup Wholesale item id' ) );
	woocommerce_wp_text_input( array( 'id' => '_tws_max_price_usd', 'label' => 'Highest purchase price, USD', 'description' => 'Empty: buy at any price.', 'desc_tip' => true ) );
	echo '</div>';
} );
add_action( 'woocommerce_variation_options_pricing', function ( $loop, $data, $variation ) {
	woocommerce_wp_text_input( array( 'id' => "_tws_var_item_id_$loop", 'name' => "_tws_var_item_id[$loop]", 'value' => get_post_meta( $variation->ID, '_tws_item_id', true ), 'label' => 'Topup Wholesale item id', 'wrapper_class' => 'form-row form-row-first' ) );
	woocommerce_wp_text_input( array( 'id' => "_tws_var_max_price_usd_$loop", 'name' => "_tws_var_max_price_usd[$loop]", 'value' => get_post_meta( $variation->ID, '_tws_max_price_usd', true ), 'label' => 'Highest purchase price, USD', 'wrapper_class' => 'form-row form-row-last' ) );
}, 10, 3 );
// WooCommerce has checked the nonce of the product form before these two actions.
add_action( 'woocommerce_admin_process_product_object', function ( $product ) {
	if ( isset( $_POST['_tws_item_id'] ) && ! is_array( $_POST['_tws_item_id'] ) ) {
		tws_save_item( $product, wp_unslash( $_POST['_tws_item_id'] ), wp_unslash( $_POST['_tws_max_price_usd'] ?? '' ) );
	}
} );
add_action( 'woocommerce_admin_process_variation_object', function ( $variation, $i ) {
	if ( isset( $_POST['_tws_var_item_id'][ $i ] ) ) {
		tws_save_item( $variation, wp_unslash( $_POST['_tws_var_item_id'][ $i ] ), wp_unslash( $_POST['_tws_var_max_price_usd'][ $i ] ?? '' ) );
	}
}, 10, 2 );

/** Checks the id against the API and keeps the fields the item asks the customer for, for example the player ID. */
function tws_save_item( $product, string $item_id, string $max_price ): void {
	$item_id = sanitize_text_field( $item_id );
	if ( '' === $item_id ) {
		foreach ( array( '_tws_item_id', '_tws_max_price_usd', '_tws_fields' ) as $key ) {
			$product->delete_meta_data( $key );
		}
		return;
	}
	list( $status, $item ) = tws_call( 'GET', '/items/' . rawurlencode( $item_id ) );
	$fields = 200 === $status ? ( $item['fields'] ?? array() ) : array();
	$problem = 200 !== $status ? ( 404 === $status ? "there is no item with the id $item_id" : rtrim( $item['error']['message'] ?? "the API did not answer (HTTP $status)", '.' ) ) : '';
	foreach ( $fields as $field ) {
		// A password of a game account does not belong in a shop order. Sell such items by hand.
		if ( 'password' === $field['type'] || ( 'select' === $field['type'] && empty( $field['options'] ) ) ) {
			$problem = "the item $item_id asks for \"{$field['label']}\", which this plugin does not collect";
		}
	}
	if ( $problem ) {
		WC_Admin_Meta_Boxes::add_error( "Topup Wholesale: $problem. The item id was not saved." );
		return;
	}
	$product->update_meta_data( '_tws_item_id', $item_id );
	$product->update_meta_data( '_tws_max_price_usd', preg_match( '/\A\d+(\.\d+)?\z/', trim( $max_price ) ) ? trim( $max_price ) : '' );
	$product->update_meta_data( '_tws_fields', $fields );
}

// 2. The product page and the cart: the customer types what the item asks for.

/** The fields of a product. A variable product takes them from its first variation that has an item id. */
function tws_fields_of( $product ): array {
	if ( ! $product ) {
		return array();
	}
	$fields = $product->get_meta( '_tws_fields' );
	if ( ! $fields && $product->is_type( 'variable' ) ) {
		foreach ( $product->get_children() as $id ) {
			$fields = wc_get_product( $id )->get_meta( '_tws_fields' );
			if ( $fields ) {
				break;
			}
		}
	}
	return is_array( $fields ) ? $fields : array();
}

add_action( 'woocommerce_before_add_to_cart_button', function () {
	global $product;
	foreach ( tws_fields_of( $product ) as $field ) {
		$name = 'tws_field[' . esc_attr( $field['key'] ) . ']';
		echo '<p class="form-row"><label>' . esc_html( $field['label'] ) . ' ';
		if ( ! empty( $field['options'] ) ) {
			echo '<select name="' . $name . '" required><option value=""></option>';
			foreach ( $field['options'] as $option ) {
				echo '<option value="' . esc_attr( $option['value'] ) . '">' . esc_html( $option['label'] ) . '</option>';
			}
			echo '</select>';
		} else {
			echo '<input type="text" name="' . $name . '" maxlength="100" required>';
		}
		echo '</label></p>';
	}
} );

/** What the customer typed on the product page, by field key. */
function tws_typed(): array {
	// The values come from a public product form, which has no nonce.
	$typed = isset( $_POST['tws_field'] ) && is_array( $_POST['tws_field'] ) ? wp_unslash( $_POST['tws_field'] ) : array();
	return array_filter( array_map( function ( $value ) {
		return is_string( $value ) ? substr( trim( sanitize_text_field( $value ) ), 0, 100 ) : '';
	}, $typed ), 'strlen' );
}
add_filter( 'woocommerce_add_to_cart_validation', function ( $passed, $product_id ) {
	$typed = tws_typed();
	foreach ( tws_fields_of( wc_get_product( $product_id ) ) as $field ) {
		// A list takes only its own values: anything else our API would refuse after the payment.
		if ( ! isset( $typed[ $field['key'] ] ) || ( ! empty( $field['options'] ) && ! in_array( $typed[ $field['key'] ], array_column( $field['options'], 'value' ), true ) ) ) {
			wc_add_notice( sprintf( 'Fill in "%s".', $field['label'] ), 'error' );
			$passed = false;
		}
	}
	return $passed;
}, 10, 2 );
add_filter( 'woocommerce_add_cart_item_data', function ( $data, $product_id ) {
	$typed = tws_typed();
	foreach ( tws_fields_of( wc_get_product( $product_id ) ) as $field ) {
		if ( isset( $typed[ $field['key'] ] ) ) {
			$data['tws_fields'][ $field['key'] ] = $typed[ $field['key'] ];
		}
	}
	return $data;
}, 10, 2 );
add_filter( 'woocommerce_get_item_data', function ( $shown, $cart_item ) {
	foreach ( tws_fields_of( wc_get_product( $cart_item['product_id'] ) ) as $field ) {
		if ( isset( $cart_item['tws_fields'][ $field['key'] ] ) ) {
			$shown[] = array( 'key' => $field['label'], 'value' => $cart_item['tws_fields'][ $field['key'] ] );
		}
	}
	return $shown;
}, 10, 2 );
// The cart page and both checkouts, the block one too: an item that came without its fields does not reach the payment.
add_action( 'woocommerce_check_cart_items', function () {
	foreach ( WC()->cart->get_cart() as $cart_item ) {
		foreach ( tws_fields_of( wc_get_product( $cart_item['product_id'] ) ) as $field ) {
			if ( ! isset( $cart_item['tws_fields'][ $field['key'] ] ) ) {
				wc_add_notice( sprintf( '"%1$s" needs "%2$s". Remove it from the cart and add it again from its page.', $cart_item['data']->get_name(), $field['label'] ), 'error' );
			}
		}
	}
} );
// The order line keeps its own copy of the item id and the fields: a later edit of the product does not change a paid order.
add_action( 'woocommerce_checkout_create_order_line_item', function ( $item, $cart_item_key, $values ) {
	$product = $item->get_product(); // the variation, when one was bought
	$item_id = $product ? $product->get_meta( '_tws_item_id' ) : '';
	if ( ! $item_id ) {
		return;
	}
	$item->add_meta_data( '_tws_item_id', $item_id );
	$item->add_meta_data( '_tws_fields', $values['tws_fields'] ?? array() );
	foreach ( tws_fields_of( wc_get_product( $item->get_product_id() ) ) as $field ) {
		if ( isset( $values['tws_fields'][ $field['key'] ] ) ) {
			$item->add_meta_data( $field['label'], $values['tws_fields'][ $field['key'] ] ); // shown to the customer and to you
		}
	}
}, 10, 3 );

// 3. A paid order: buy every item of ours in the background, so the customer does not wait on the checkout page.

// A short mark of this store in the references. Two stores with one key have orders with the same numbers.
add_action( 'init', function () {
	if ( ! get_option( 'tws_store' ) ) {
		add_option( 'tws_store', strtolower( wp_generate_password( 6, false ) ) );
	}
} );

function tws_queue( $order_id ): void {
	if ( ! as_has_scheduled_action( 'tws_deliver', array( (int) $order_id ), 'tws' ) ) {
		as_enqueue_async_action( 'tws_deliver', array( (int) $order_id ), 'tws' );
	}
}
add_action( 'woocommerce_order_status_processing', 'tws_queue' );
add_action( 'woocommerce_order_status_completed', 'tws_queue' );
add_action( 'tws_deliver', 'tws_deliver', 10, 2 );

function tws_deliver( $order_id, $attempt = 1 ): void {
	$order = wc_get_order( $order_id );
	if ( ! $order || ! $order->has_status( array( 'processing', 'completed' ) ) ) {
		return;
	}
	if ( ! defined( 'TWS_KEY' ) || ! TWS_KEY ) {
		tws_tell_owner( $order, 'TWS_KEY is not set in wp-config.php.' );
		return;
	}
	// One run for an order at a time: a webhook and a repeat may come together. A lock older than five minutes is a dead run.
	$lock = "tws_lock_$order_id";
	if ( ! add_option( $lock, time(), '', false ) ) {
		if ( time() - (int) get_option( $lock ) < 300 ) {
			return;
		}
		update_option( $lock, time(), false );
	}
	try {
		$waiting = false;
		$problems = array();
		$open = 0;
		foreach ( $order->get_items() as $line_id => $line ) {
			$item_id = $line->get_meta( '_tws_item_id' );
			if ( ! $item_id ) {
				$open++; // not ours: you ship it yourself
				continue;
			}
			if ( $line->get_meta( '_tws_status' ) || $line->get_meta( '_tws_problem' ) ) {
				$open += 'completed' === $line->get_meta( '_tws_status' ) ? 0 : 1;
				continue; // decided on an earlier run, or stopped until you look at it
			}
			$body = array(
				'item_id'   => $item_id,
				'quantity'  => $line->get_quantity(),
				'reference' => 'wc-' . get_option( 'tws_store' ) . "-$order_id-$line_id", // the same on every repeat, so a second order of ours is never made
				'fields'    => (object) ( $line->get_meta( '_tws_fields' ) ?: array() ),
			);
			// The cap is read from the product as it is now: raise it there and the order can be tried again.
			$cap = $line->get_product() ? $line->get_product()->get_meta( '_tws_max_price_usd' ) : '';
			if ( $cap ) {
				$body['max_unit_price_usd'] = $cap; // if our price is higher now, nothing is bought
			}
			list( $status, $ours ) = tws_call( 'POST', '/orders', $body );
			if ( 0 === $status || 429 === $status || $status >= 500 || ( $status < 300 && 'processing' === $ours['status'] ) ) {
				$waiting = true; // no answer yet: ask again later, the reference keeps it safe
				$open++;
			} elseif ( $status >= 300 ) {
				// Not created and nothing charged. price_above_max, insufficient_funds, out_of_stock, bad_fields: see error.code.
				// The line is stopped, so repeats for other lines do not ask and email again. The order action opens it.
				$problems[] = $line->get_name() . ': ' . ( $ours['error']['code'] ?? "HTTP $status" ) . '. ' . ( $ours['error']['message'] ?? '' );
				$line->update_meta_data( '_tws_problem', end( $problems ) );
				$line->save();
				$open++;
			} elseif ( 'completed' === $ours['status'] ) {
				$line->update_meta_data( '_tws_status', 'completed' );
				$line->update_meta_data( '_tws_codes', array_column( $ours['delivery'] ?? array(), 'value' ) );
				$line->save();
				if ( ! empty( $ours['customer_text'] ) ) {
					// A customer note goes to the customer by email: the code with the steps to redeem it.
					$order->add_order_note( $ours['customer_text'][ 0 === strpos( get_locale(), 'ru' ) ? 'ru' : 'en' ], 1 );
				}
			} else {
				// refunded: not fulfilled, the money is back on your balance with us. This line will not be bought again.
				$line->update_meta_data( '_tws_status', 'refunded' );
				$line->save();
				$problems[] = $line->get_name() . ': ' . ( $ours['error'] ?? 'not fulfilled' ) . ' Refund the customer for this line.';
				$open++;
			}
		}
		if ( $problems ) {
			tws_tell_owner( $order, implode( ' ', $problems ) );
		}
		// A line with a problem does not hold the others: the ones still in work are asked again.
		if ( $waiting && $attempt < 30 ) {
			as_schedule_single_action( time() + min( 60 * $attempt, 900 ), 'tws_deliver', array( (int) $order_id, $attempt + 1 ), 'tws' );
		} elseif ( $waiting ) {
			tws_tell_owner( $order, 'No result after 30 tries. Look at the order in the account.' );
		} elseif ( 0 === $open && $order->has_status( 'processing' ) ) {
			$order->update_status( 'completed', 'Topup Wholesale delivered every item.' );
		}
	} finally {
		delete_option( $lock );
	}
}

/**
 * A problem you have to look at. The order stays in Processing, so the customer gets no email about it:
 * you get an email and a note in the order. After you fix the cause (top up the balance, raise the cap in the product),
 * choose "Try the Topup Wholesale delivery again" in the order actions: the lines that are still open are tried again.
 */
function tws_tell_owner( $order, string $text ): void {
	$order->add_order_note( 'Topup Wholesale: ' . $text );
	wp_mail( get_option( 'admin_email' ), sprintf( 'Order %s needs you', $order->get_order_number() ), $text . "\n" . $order->get_edit_order_url() );
}
add_filter( 'woocommerce_order_actions', function ( $actions ) {
	$actions['tws_retry'] = 'Try the Topup Wholesale delivery again';
	return $actions;
} );
add_action( 'woocommerce_order_action_tws_retry', function ( $order ) {
	foreach ( $order->get_items() as $line ) {
		if ( $line->get_meta( '_tws_problem' ) ) {
			$line->delete_meta_data( '_tws_problem' );
			$line->save();
		}
	}
	tws_queue( $order->get_id() );
} );

// The codes under the item: on the order page of the customer and in the emails sent after the delivery.
add_action( 'woocommerce_order_item_meta_end', function ( $line_id, $line, $order, $plain_text = false ) {
	$codes = $line->get_meta( '_tws_codes' );
	if ( $codes && is_array( $codes ) ) {
		echo $plain_text ? "\n" . implode( "\n", $codes ) . "\n" : '<br><code>' . implode( '</code><br><code>', array_map( 'esc_html', $codes ) ) . '</code>';
	}
}, 10, 4 );

// 4. Our webhook: an order that was still in work has ended. The event only wakes the order up, the result is read from the API.

add_action( 'rest_api_init', function () {
	register_rest_route( 'tws/v1', '/webhook', array(
		'methods'             => 'POST',
		'permission_callback' => '__return_true', // the signature below is the check
		'callback'            => function ( WP_REST_Request $request ) {
			$timestamp = (string) $request->get_header( 'x_tws_timestamp' );
			$raw       = $request->get_body(); // exactly as it arrived, before json_decode
			// Without a secret anyone could sign an event. A request older than five minutes is refused too.
			if ( ! defined( 'TWS_WEBHOOK_SECRET' ) || ! TWS_WEBHOOK_SECRET || ! preg_match( '/\A[0-9]{1,12}\z/', $timestamp ) || abs( time() - (int) $timestamp ) > 300
				|| ! hash_equals( 'sha256=' . hash_hmac( 'sha256', $timestamp . '.' . $raw, TWS_WEBHOOK_SECRET ), (string) $request->get_header( 'x_tws_signature' ) ) ) {
				return new WP_REST_Response( null, 401 );
			}
			$event = json_decode( $raw, true );
			$reference = is_array( $event ) && isset( $event['data']['reference'] ) ? (string) $event['data']['reference'] : '';
			if ( preg_match( '/\Awc-' . get_option( 'tws_store' ) . '-(\d+)-\d+\z/', $reference, $found ) ) {
				tws_queue( (int) $found[1] );
			}
			return new WP_REST_Response( null, 200 );
		},
	) );
} );
