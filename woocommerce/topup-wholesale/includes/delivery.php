<?php
/**
 * A paid order: every item of ours is bought in the background, so the customer does not wait on the checkout page.
 *
 * @package TopupWholesale
 */

namespace TopupWholesale\Woo;

defined( 'ABSPATH' ) || exit;

const TRIES = 30;

/** A short mark of this store in the references. Two stores with one key have orders with the same numbers. */
function store_mark(): string {
	$mark = get_option( 'topupws_store' );
	if ( ! $mark ) {
		add_option( 'topupws_store', strtolower( wp_generate_password( 6, false ) ), '', false );
		$mark = get_option( 'topupws_store' );
	}
	return (string) $mark;
}

function queue( $order_id ): void {
	if ( ! as_has_scheduled_action( 'topupws_deliver', array( (int) $order_id ), GROUP ) ) {
		as_enqueue_async_action( 'topupws_deliver', array( (int) $order_id ), GROUP );
	}
}
add_action(
	'woocommerce_order_status_changed',
	function ( $order_id, $from, $to, $order ) {
		if ( ! in_array( $to, array( 'processing', 'completed' ), true ) ) {
			return;
		}
		foreach ( $order->get_items() as $line ) {
			if ( $line->get_meta( '_topupws_item' ) ) {
				queue( $order_id );
				return;
			}
		}
	},
	10,
	4
);
add_action( 'topupws_deliver', __NAMESPACE__ . '\\deliver', 10, 2 );

function deliver( $order_id, $attempt = 1 ): void {
	$order = wc_get_order( $order_id );
	if ( ! $order || ! $order->has_status( array( 'processing', 'completed' ) ) ) {
		return;
	}
	if ( ! setting( 'api_key' ) ) {
		tell_owner( $order, __( 'There is no API key in the settings of the plugin.', 'topup-wholesale' ) );
		return;
	}
	// One run for an order at a time: a webhook and a repeat may come together. A lock older than five minutes is a dead run.
	$lock = 'topupws_lock_' . $order_id;
	if ( ! add_option( $lock, time(), '', false ) ) {
		if ( time() - (int) get_option( $lock ) < 5 * MINUTE_IN_SECONDS ) {
			return;
		}
		update_option( $lock, time(), false );
	}
	try {
		$waiting  = false;
		$problems = array();
		$open     = 0;
		foreach ( $order->get_items() as $line_id => $line ) {
			$state = deliver_line( $order, (int) $line_id, $line, $problems );
			$open += 'done' === $state ? 0 : 1;
			if ( 'waiting' === $state ) {
				$waiting = true;
			}
		}
		if ( $problems ) {
			tell_owner( $order, implode( ' ', $problems ) );
		}
		// A line with a problem does not hold the others: the ones still in work are asked again.
		if ( $waiting && $attempt < TRIES ) {
			as_schedule_single_action( time() + min( MINUTE_IN_SECONDS * $attempt, 15 * MINUTE_IN_SECONDS ), 'topupws_deliver', array( (int) $order_id, $attempt + 1 ), GROUP );
		} elseif ( $waiting ) {
			/* translators: %d: number of tries */
			tell_owner( $order, sprintf( __( 'No result after %d tries. Look at the order in your Topup Wholesale account.', 'topup-wholesale' ), TRIES ) );
		} elseif ( 0 === $open && $order->has_status( 'processing' ) ) {
			$order->update_status( 'completed', __( 'Topup Wholesale delivered every item.', 'topup-wholesale' ) );
		}
	} finally {
		delete_option( $lock );
	}
}

/** The highest price at which the line is not sold at a loss, in US dollars. Empty: no cap. Null: the rate is unknown now. */
function price_cap( $order, $line ): ?string {
	if ( 'yes' !== setting( 'no_loss' ) ) {
		return '';
	}
	$rate = rate( $order->get_currency() );
	// Before coupons: a discount you gave is your decision and does not stop the delivery.
	$unit = (float) $line->get_subtotal() / max( 1, $line->get_quantity() );
	return $rate > 0 ? number_format( $unit / $rate, 3, '.', '' ) : null;
}

/** One line of an order. Returns done, waiting, stopped, or other for a line that is not ours. */
function deliver_line( $order, int $line_id, $line, array &$problems ): string {
	$item_id = $line->get_meta( '_topupws_item' );
	if ( ! $item_id ) {
		return 'other'; // you ship it yourself
	}
	if ( $line->get_meta( '_topupws_status' ) || $line->get_meta( '_topupws_problem' ) ) {
		return 'completed' === $line->get_meta( '_topupws_status' ) ? 'done' : 'stopped'; // decided on an earlier run
	}
	$fields = $line->get_meta( '_topupws_fields' );
	$body   = array(
		'item_id'   => $item_id,
		'quantity'  => $line->get_quantity(),
		'reference' => 'woo-' . store_mark() . '-' . $order->get_id() . '-' . $line_id, // the same on every repeat, so nothing is bought twice
		'fields'    => (object) ( is_array( $fields ) ? $fields : array() ),
	);
	$cap    = price_cap( $order, $line );
	if ( null === $cap ) {
		return 'waiting'; // without the rate a loss cannot be ruled out
	}
	if ( '' !== $cap ) {
		$body['max_unit_price_usd'] = $cap; // if the price has grown above it, nothing is bought
	}
	list( $status, $ours ) = call( 'POST', '/orders', $body );

	if ( 0 === $status || 429 === $status || $status >= 500 || ( $status < 300 && 'processing' === $ours['status'] ) ) {
		return 'waiting'; // no answer yet: ask again later, the reference keeps it safe
	}
	if ( $status >= 300 ) {
		// Not created and nothing charged. The line is stopped, so repeats for other lines do not ask and email again.
		$problem = $line->get_name() . ': ' . reason( $status, $ours );
		if ( 'price_above_max' === ( $ours['error']['code'] ?? '' ) ) {
			$problem .= ' ' . __( 'The purchase price is now higher than what the customer paid, so nothing was bought.', 'topup-wholesale' );
		}
		$problems[] = $problem;
		$line->update_meta_data( '_topupws_problem', $problem );
		$line->save();
		return 'stopped';
	}
	if ( 'completed' === $ours['status'] ) {
		$line->update_meta_data( '_topupws_status', 'completed' );
		$line->update_meta_data( '_topupws_codes', array_column( $ours['delivery'] ?? array(), 'value' ) );
		$line->save();
		if ( ! empty( $ours['customer_text'] ) ) {
			// A customer note goes to the customer by email: the code with the steps to redeem it.
			$order->add_order_note( $ours['customer_text'][ 0 === strpos( get_locale(), 'ru' ) ? 'ru' : 'en' ], 1 );
		}
		return 'done';
	}
	// Refunded: not fulfilled, the money is back on your balance with us. This line will not be bought again.
	$line->update_meta_data( '_topupws_status', 'refunded' );
	$line->save();
	$problems[] = $line->get_name() . ': ' . ( $ours['error'] ?? '' ) . ' ' . __( 'The money is back on your Topup Wholesale balance. Refund the customer for this line.', 'topup-wholesale' );
	return 'stopped';
}

/**
 * A problem you have to look at. The order stays in Processing, so the customer gets no email about it:
 * you get an email and a note in the order.
 */
function tell_owner( $order, string $text ): void {
	$order->add_order_note( 'Topup Wholesale: ' . $text );
	/* translators: %s: order number */
	wp_mail( get_option( 'admin_email' ), sprintf( __( 'Order %s needs you', 'topup-wholesale' ), $order->get_order_number() ), $text . "\n" . $order->get_edit_order_url() );
}

add_filter(
	'woocommerce_order_actions',
	function ( $actions, $order = null ) {
		foreach ( $order ? $order->get_items() : array() as $line ) {
			if ( $line->get_meta( '_topupws_problem' ) ) {
				$actions['topupws_retry'] = __( 'Try the Topup Wholesale delivery again', 'topup-wholesale' );
			}
		}
		return $actions;
	},
	10,
	2
);
add_action(
	'woocommerce_order_action_topupws_retry',
	function ( $order ) {
		foreach ( $order->get_items() as $line ) {
			if ( $line->get_meta( '_topupws_problem' ) ) {
				$line->delete_meta_data( '_topupws_problem' );
				$line->save();
			}
		}
		queue( $order->get_id() );
	}
);
