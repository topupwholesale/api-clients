<?php
/**
 * The webhook: an order that was still in work has ended. The event only wakes the order up, the result is read from the API.
 *
 * @package TopupWholesale
 */

namespace TopupWholesale\Woo;

defined( 'ABSPATH' ) || exit;

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'topup-wholesale/v1',
			'/webhook',
			array(
				'methods'             => 'POST',
				'permission_callback' => __NAMESPACE__ . '\\signed',
				'callback'            => function ( \WP_REST_Request $request ) {
					$event     = json_decode( $request->get_body(), true );
					$reference = is_array( $event ) && isset( $event['data']['reference'] ) ? (string) $event['data']['reference'] : '';
					if ( preg_match( '/\Awoo-' . preg_quote( store_mark(), '/' ) . '-(\d+)-\d+\z/', $reference, $found ) ) {
						queue( (int) $found[1] );
					}
					return new \WP_REST_Response( null, 200 );
				},
			)
		);
	}
);

/** The signature of the event. A request older than five minutes is refused too. */
function signed( \WP_REST_Request $request ): bool {
	$secret    = (string) setting( 'webhook_secret' );
	$timestamp = (string) $request->get_header( 'x_tws_timestamp' );
	return '' !== $secret && preg_match( '/\A[0-9]{1,12}\z/', $timestamp ) && abs( time() - (int) $timestamp ) <= 300
		&& hash_equals( 'sha256=' . hash_hmac( 'sha256', $timestamp . '.' . $request->get_body(), $secret ), (string) $request->get_header( 'x_tws_signature' ) );
}

/** Adds the address of this store to the account and keeps the signing secret. Returns an error text or an empty string. */
function connect_webhook(): string {
	$url = rest_url( 'topup-wholesale/v1/webhook' );
	if ( setting( 'webhook_secret' ) && ( defined( 'TOPUPWS_WEBHOOK_SECRET' ) || setting( 'webhook_url' ) === $url ) ) {
		return '';
	}
	list( $status, $answer ) = call(
		'POST',
		'/webhooks',
		array(
			'url'        => $url,
			'events'     => array( 'order.completed', 'order.refunded' ),
			'with_codes' => false,
		)
	);
	if ( 409 === $status && ! empty( $answer['error']['webhook_id'] ) ) {
		// The address is on the account from an earlier setup, and its secret is shown only once: ask for a new one.
		list( $status, $answer ) = call( 'POST', '/webhooks/' . rawurlencode( $answer['error']['webhook_id'] ) . '/secret' );
	}
	if ( $status < 200 || $status >= 300 || empty( $answer['secret'] ) ) {
		return reason( $status, $answer );
	}
	save_settings(
		array(
			'webhook_secret' => $answer['secret'],
			'webhook_url'    => $url,
		)
	);
	return '';
}
