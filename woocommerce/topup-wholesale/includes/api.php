<?php
/**
 * Settings of the plugin and calls to the Topup Wholesale API.
 *
 * @package TopupWholesale
 */

namespace TopupWholesale\Woo;

defined( 'ABSPATH' ) || exit;

/** One setting. The keys can also be kept in wp-config.php, then the database does not hold them. */
function setting( string $name ) {
	if ( 'api_key' === $name && defined( 'TOPUPWS_API_KEY' ) ) {
		return (string) TOPUPWS_API_KEY;
	}
	if ( 'webhook_secret' === $name && defined( 'TOPUPWS_WEBHOOK_SECRET' ) ) {
		return (string) TOPUPWS_WEBHOOK_SECRET;
	}
	$defaults = array(
		'api_key'        => '',
		'webhook_secret' => '',
		'webhook_url'    => '',
		'markup'         => '15',
		'rate'           => '', // how much of the store currency one US dollar costs, empty: the rate of the API
		'round'          => '',
		'check_player'   => 'yes',
		'no_loss'        => 'yes',
	);
	$saved = get_option( 'topupws_settings', array() );
	return is_array( $saved ) && isset( $saved[ $name ] ) ? $saved[ $name ] : ( $defaults[ $name ] ?? '' );
}

function save_settings( array $values ): void {
	$saved = get_option( 'topupws_settings', array() );
	update_option( 'topupws_settings', array_merge( is_array( $saved ) ? $saved : array(), $values ), false );
}

/**
 * One call to the API. Returns the HTTP status and the decoded body. The status is 0 when no answer came.
 *
 * @return array{0:int,1:array}
 */
function call( string $method, string $path, ?array $body = null, int $timeout = 30 ): array {
	$base   = defined( 'TOPUPWS_API_URL' ) ? TOPUPWS_API_URL : 'https://topupwholesale.com/api/v1';
	$answer = wp_remote_request(
		$base . $path,
		array(
			'method'     => $method,
			'timeout'    => $timeout,
			'user-agent' => 'topup-wholesale-woocommerce/' . VERSION,
			'headers'    => array(
				'Authorization' => 'Bearer ' . setting( 'api_key' ),
				'Content-Type'  => 'application/json',
			),
			'body'       => null === $body ? null : wp_json_encode( $body ),
		)
	);
	if ( is_wp_error( $answer ) ) {
		return array( 0, array() );
	}
	$data = json_decode( wp_remote_retrieve_body( $answer ), true );
	return array( (int) wp_remote_retrieve_response_code( $answer ), is_array( $data ) ? $data : array() );
}

/** The reason of a refusal in words. */
function reason( int $status, array $answer ): string {
	if ( ! empty( $answer['error']['message'] ) ) {
		return (string) $answer['error']['message'];
	}
	/* translators: %d: HTTP status code, 0 when there was no answer */
	return sprintf( __( 'The API did not answer (HTTP %d).', 'topup-wholesale' ), $status );
}
