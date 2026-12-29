<?php
/**
 * The page of the plugin in the admin and the fields in the product editor.
 *
 * @package TopupWholesale
 */

namespace TopupWholesale\Woo;

defined( 'ABSPATH' ) || exit;

const KINDS = array( 'top-ups', 'gift-cards', 'subscriptions', 'game-keys' );

function kind_name( string $kind ): string {
	$names = array(
		'top-ups'       => __( 'Game top-ups', 'topup-wholesale' ),
		'gift-cards'    => __( 'Gift cards', 'topup-wholesale' ),
		'subscriptions' => __( 'Subscriptions', 'topup-wholesale' ),
		'game-keys'     => __( 'Game keys', 'topup-wholesale' ),
	);
	return $names[ $kind ] ?? $kind;
}

add_action(
	'admin_menu',
	function () {
		add_submenu_page( 'woocommerce', 'Topup Wholesale', 'Topup Wholesale', 'manage_woocommerce', 'topup-wholesale', __NAMESPACE__ . '\\page' );
	}
);

function page_url( array $args = array() ): string {
	return add_query_arg( array_map( 'rawurlencode', $args ), admin_url( 'admin.php?page=topup-wholesale' ) );
}

/** Goes back to the page with a message. The text is kept for a minute and not in the address. */
function back( array $args, string $text, bool $good = true ): void {
	set_transient( 'topupws_notice_' . get_current_user_id(), array( $text, $good ), MINUTE_IN_SECONDS );
	wp_safe_redirect( page_url( $args ) );
	exit;
}

function allow( string $action ): void {
	check_admin_referer( $action );
	if ( ! current_user_can( 'manage_woocommerce' ) ) {
		wp_die( esc_html__( 'You cannot change these settings.', 'topup-wholesale' ), '', array( 'response' => 403 ) );
	}
}

add_action(
	'admin_post_topupws_settings',
	function () {
		allow( 'topupws_settings' );
		$text = function ( string $name ): string {
			// phpcs:ignore WordPress.Security.NonceVerification -- checked by allow() above
			return isset( $_POST[ $name ] ) && is_string( $_POST[ $name ] ) ? trim( sanitize_text_field( wp_unslash( $_POST[ $name ] ) ) ) : '';
		};
		$number = function ( string $name ) use ( $text ): string {
			$value = str_replace( ',', '.', $text( $name ) );
			return preg_match( '/\A\d+(\.\d+)?\z/', $value ) ? $value : '';
		};
		$values = array(
			'markup'       => '' === $number( 'markup' ) ? '0' : $number( 'markup' ),
			'rate'         => $number( 'rate' ),
			'round'        => $number( 'round' ),
			'check_player' => $text( 'check_player' ) ? 'yes' : 'no',
			'no_loss'      => $text( 'no_loss' ) ? 'yes' : 'no',
		);
		if ( '' !== $text( 'api_key' ) ) { // the field comes empty when the key is not changed
			$values['api_key'] = $text( 'api_key' );
			if ( $values['api_key'] !== setting( 'api_key' ) ) {
				$values['webhook_secret'] = ''; // another account has its own webhook
				$values['webhook_url']    = '';
			}
		}
		save_settings( $values );
		delete_transient( 'topupws_rates' );
		list( $status, $answer ) = call( 'GET', '/balance' );
		if ( 200 !== $status ) {
			back( array(), reason( $status, $answer ), false );
		}
		as_enqueue_async_action( 'topupws_sync', array(), GROUP ); // the new markup reaches the products without waiting an hour
		$problem = connect_webhook();
		if ( $problem ) {
			/* translators: %s: reason */
			back( array(), sprintf( __( 'Saved. The webhook was not added: %s Orders are still delivered, the store asks for the result itself.', 'topup-wholesale' ), $problem ), true );
		}
		back( array(), __( 'Saved. The store is connected.', 'topup-wholesale' ) );
	}
);

add_action(
	'admin_post_topupws_import',
	function () {
		allow( 'topupws_import' );
		// phpcs:ignore WordPress.Security.NonceVerification, WordPress.Security.ValidatedSanitizedInput -- the nonce is checked by allow() above, each value is matched against a pattern
		$picked = isset( $_POST['pick'] ) && is_array( $_POST['pick'] ) ? array_filter( wp_unslash( $_POST['pick'] ), 'is_string' ) : array();
		// phpcs:ignore WordPress.Security.NonceVerification
		$return = array( 'tab' => 'import', 'kind' => isset( $_POST['kind'] ) ? sanitize_key( $_POST['kind'] ) : 'top-ups', 's' => isset( $_POST['s'] ) ? sanitize_text_field( wp_unslash( $_POST['s'] ) ) : '' );
		$known  = imported();
		$count  = 0;
		foreach ( $picked as $value ) {
			if ( ! preg_match( '~\A([a-z-]+/[a-z0-9-]+)\|([A-Z0-9_-]{0,20})\z~', $value, $part ) || isset( $known[ $value ] ) ) {
				continue;
			}
			as_enqueue_async_action( 'topupws_import', array( $part[1], $part[2] ), GROUP );
			++$count;
		}
		if ( ! $count ) {
			back( $return, __( 'Nothing was chosen.', 'topup-wholesale' ), false );
		}
		/* translators: %d: number of products */
		back( $return, sprintf( _n( '%d product is being imported. It will appear in Products as a draft.', '%d products are being imported. They will appear in Products as drafts.', $count, 'topup-wholesale' ), $count ) );
	}
);

function page(): void {
	// phpcs:disable WordPress.Security.NonceVerification -- reading which tab to show
	$tab = isset( $_GET['tab'] ) && 'import' === $_GET['tab'] ? 'import' : 'settings';
	// phpcs:enable
	echo '<div class="wrap"><h1>Topup Wholesale</h1><nav class="nav-tab-wrapper">';
	foreach ( array( 'settings' => __( 'Settings', 'topup-wholesale' ), 'import' => __( 'Import products', 'topup-wholesale' ) ) as $id => $name ) {
		echo '<a class="nav-tab' . ( $id === $tab ? ' nav-tab-active' : '' ) . '" href="' . esc_url( page_url( 'settings' === $id ? array() : array( 'tab' => $id ) ) ) . '">' . esc_html( $name ) . '</a>';
	}
	echo '</nav>';
	$notice = get_transient( 'topupws_notice_' . get_current_user_id() );
	if ( is_array( $notice ) ) {
		delete_transient( 'topupws_notice_' . get_current_user_id() );
		echo '<div class="notice notice-' . ( $notice[1] ? 'success' : 'error' ) . '"><p>' . esc_html( $notice[0] ) . '</p></div>';
	}
	foreach ( (array) get_option( 'topupws_import_errors', array() ) as $line ) {
		echo '<div class="notice notice-warning"><p>' . esc_html( $line ) . '</p></div>';
	}
	delete_option( 'topupws_import_errors' );
	if ( 'import' === $tab ) {
		import_tab();
	} else {
		settings_tab();
	}
	echo '</div>';
}

function settings_tab(): void {
	$has_key  = '' !== setting( 'api_key' );
	$fixed    = defined( 'TOPUPWS_API_KEY' );
	$currency = get_woocommerce_currency();
	if ( $has_key ) {
		list( $status, $answer ) = call( 'GET', '/balance' );
		echo '<p>';
		if ( 200 === $status ) {
			/* translators: %s: amount in US dollars */
			echo esc_html( sprintf( __( 'Connected. Balance: $%s.', 'topup-wholesale' ), number_format( (float) $answer['balance_usd'], 2 ) ) );
			if ( ! empty( $answer['test'] ) ) {
				echo ' ' . esc_html__( 'This is a test key: orders spend play money and nothing is really delivered.', 'topup-wholesale' );
			}
		} else {
			echo '<strong>' . esc_html( reason( $status, $answer ) ) . '</strong>';
		}
		echo '</p>';
	} else {
		echo '<p>' . wp_kses(
			/* translators: %s: address of the site */
			sprintf( __( 'Register at <a href="%s" target="_blank" rel="noopener">topupwholesale.com</a>, create an API key in the account and paste it here. Start with a test key: it has play money.', 'topup-wholesale' ), 'https://topupwholesale.com' ),
			array( 'a' => array( 'href' => array(), 'target' => array(), 'rel' => array() ) )
		) . '</p>';
	}
	echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '"><input type="hidden" name="action" value="topupws_settings">';
	wp_nonce_field( 'topupws_settings' );
	echo '<table class="form-table" role="presentation"><tbody>';
	row(
		'topupws_key',
		__( 'API key', 'topup-wholesale' ),
		'<input type="password" autocomplete="off" class="regular-text" id="topupws_key" name="api_key" value=""' . ( $fixed ? ' disabled' : '' ) . ( $has_key ? ' placeholder="' . esc_attr( substr( setting( 'api_key' ), 0, 12 ) . '…' ) . '"' : '' ) . '>',
		$fixed ? __( 'Set by TOPUPWS_API_KEY in wp-config.php.', 'topup-wholesale' ) : ( $has_key ? __( 'Leave it empty to keep the saved key.', 'topup-wholesale' ) : '' )
	);
	row( 'topupws_markup', __( 'Markup, %', 'topup-wholesale' ), '<input type="text" inputmode="decimal" class="small-text" id="topupws_markup" name="markup" value="' . esc_attr( setting( 'markup' ) ) . '">', __( 'Added to the purchase price. A product can have its own markup.', 'topup-wholesale' ) );
	if ( 'USD' !== $currency ) {
		delete_transient( 'topupws_rates' );
		$auto = '' === setting( 'rate' ) && $has_key ? rate() : 0;
		row(
			'topupws_rate',
			/* translators: %s: currency code */
			sprintf( __( '1 USD in %s', 'topup-wholesale' ), $currency ),
			'<input type="text" inputmode="decimal" class="small-text" id="topupws_rate" name="rate" value="' . esc_attr( setting( 'rate' ) ) . '" placeholder="' . esc_attr( $auto ? (string) $auto : '' ) . '">',
			__( 'Empty: the central bank rate, renewed during the day. Enter your own rate if you buy USDT at another price.', 'topup-wholesale' )
		);
	}
	row( 'topupws_round', __( 'Round prices up to', 'topup-wholesale' ), '<input type="text" inputmode="decimal" class="small-text" id="topupws_round" name="round" value="' . esc_attr( setting( 'round' ) ) . '">', __( 'For example 0.5, 1 or 10. Empty: no rounding.', 'topup-wholesale' ) );
	row( '', __( 'Player ID', 'topup-wholesale' ), '<label><input type="checkbox" name="check_player" value="1"' . checked( setting( 'check_player' ), 'yes', false ) . '> ' . esc_html__( 'Check the player before the item goes to the cart and show the name', 'topup-wholesale' ) . '</label>', __( 'Works for the games that answer. For the others the sale goes on without the check.', 'topup-wholesale' ) );
	row( '', __( 'Loss protection', 'topup-wholesale' ), '<label><input type="checkbox" name="no_loss" value="1"' . checked( setting( 'no_loss' ), 'yes', false ) . '> ' . esc_html__( 'Do not buy an item if it now costs more than the customer paid', 'topup-wholesale' ) . '</label>', __( 'The order then waits for you in Processing, and you get an email.', 'topup-wholesale' ) );
	echo '</tbody></table>';
	submit_button();
	echo '</form>';
}

/** One row of the settings. The field is built above from escaped parts. */
function row( string $id, string $title, string $field, string $help ): void {
	$tag = array( 'type' => array(), 'autocomplete' => array(), 'class' => array(), 'id' => array(), 'name' => array(), 'value' => array(), 'placeholder' => array(), 'inputmode' => array(), 'checked' => array(), 'disabled' => array() );
	echo '<tr><th scope="row">' . ( $id ? '<label for="' . esc_attr( $id ) . '">' . esc_html( $title ) . '</label>' : esc_html( $title ) ) . '</th><td>' . wp_kses( $field, array( 'input' => $tag, 'label' => array() ) );
	echo ( $help ? '<p class="description">' . esc_html( $help ) . '</p>' : '' ) . '</td></tr>';
}

function import_tab(): void {
	// phpcs:disable WordPress.Security.NonceVerification -- a search form that changes nothing
	$kind   = isset( $_GET['kind'] ) && in_array( $_GET['kind'], KINDS, true ) ? sanitize_key( $_GET['kind'] ) : 'top-ups';
	$search = isset( $_GET['s'] ) ? sanitize_text_field( wp_unslash( $_GET['s'] ) ) : '';
	$paged  = isset( $_GET['paged'] ) ? max( 1, absint( $_GET['paged'] ) ) : 1;
	// phpcs:enable
	if ( '' === setting( 'api_key' ) ) {
		echo '<p>' . esc_html__( 'Save the API key first.', 'topup-wholesale' ) . '</p>';
		return;
	}
	echo '<ul class="subsubsub" style="float:none">';
	foreach ( KINDS as $i => $one ) {
		echo '<li>' . ( $i ? ' | ' : '' ) . '<a' . ( $one === $kind ? ' class="current" aria-current="page"' : '' ) . ' href="' . esc_url( page_url( array( 'tab' => 'import', 'kind' => $one ) ) ) . '">' . esc_html( kind_name( $one ) ) . '</a></li>';
	}
	echo '</ul><form method="get"><input type="hidden" name="page" value="topup-wholesale"><input type="hidden" name="tab" value="import"><input type="hidden" name="kind" value="' . esc_attr( $kind ) . '">'
		. '<p><input type="search" name="s" value="' . esc_attr( $search ) . '" aria-label="' . esc_attr__( 'Search by name', 'topup-wholesale' ) . '"> <button class="button">' . esc_html__( 'Search', 'topup-wholesale' ) . '</button></p></form>';

	list( $status, $answer ) = call( 'GET', '/products?limit=50&kind=' . $kind . '&page=' . $paged . ( '' !== $search ? '&q=' . rawurlencode( $search ) : '' ) );
	if ( 200 !== $status ) {
		echo '<p><strong>' . esc_html( reason( $status, $answer ) ) . '</strong></p>';
		return;
	}
	if ( ! $answer['products'] ) {
		echo '<p>' . esc_html__( 'Nothing found.', 'topup-wholesale' ) . '</p>';
		return;
	}
	$known = imported();
	$rate  = rate();
	echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '"><input type="hidden" name="action" value="topupws_import"><input type="hidden" name="kind" value="' . esc_attr( $kind ) . '"><input type="hidden" name="s" value="' . esc_attr( $search ) . '">';
	wp_nonce_field( 'topupws_import' );
	echo '<table class="wp-list-table widefat striped"><thead><tr><th>' . esc_html__( 'Product', 'topup-wholesale' ) . '</th><th>' . esc_html__( 'Regions to import', 'topup-wholesale' ) . '</th><th>' . esc_html__( 'Purchase price', 'topup-wholesale' ) . '</th><th>' . esc_html__( 'In your store', 'topup-wholesale' ) . '</th></tr></thead><tbody>';
	foreach ( $answer['products'] as $product ) {
		$low  = (string) $product['min_price_usd'];
		$high = (string) $product['max_price_usd'];
		echo '<tr><td><a href="' . esc_url( $product['url'] ) . '" target="_blank" rel="noopener">' . esc_html( $product['name'] ) . '</a></td><td>';
		foreach ( $product['regions'] as $region ) {
			$value = $product['id'] . '|' . $region;
			if ( isset( $known[ $value ] ) ) {
				echo '<a href="' . esc_url( (string) get_edit_post_link( (int) $known[ $value ] ) ) . '" style="margin-right:12px">' . esc_html( $region ) . ' ✓</a> ';
			} else {
				echo '<label style="margin-right:12px;white-space:nowrap"><input type="checkbox" name="pick[]" value="' . esc_attr( $value ) . '"' . disabled( ! $product['in_stock'], true, false ) . '> ' . esc_html( $region ) . '</label> ';
			}
		}
		echo '</td><td>' . ( $product['in_stock'] ? esc_html( '$' . number_format( (float) $low, 2 ) . ( $low !== $high ? ' to $' . number_format( (float) $high, 2 ) : '' ) ) : esc_html__( 'Out of stock', 'topup-wholesale' ) ) . '</td><td>';
		$from = $product['in_stock'] ? selling_price( $low, $rate ) : '';
		/* translators: %s: price */
		echo ( '' !== $from ? wp_kses_post( sprintf( __( 'from %s', 'topup-wholesale' ), wc_price( (float) $from ) ) ) : '' ) . '</td></tr>';
	}
	echo '</tbody></table>';
	$pages = (int) ceil( $answer['total'] / 50 );
	if ( $pages > 1 ) {
		echo '<div class="tablenav"><div class="tablenav-pages">' . wp_kses_post( (string) paginate_links( array( 'base' => add_query_arg( 'paged', '%#%', page_url( array( 'tab' => 'import', 'kind' => $kind, 's' => $search ) ) ), 'format' => '', 'current' => $paged, 'total' => $pages ) ) ) . '</div></div>';
	}
	submit_button( __( 'Import as drafts', 'topup-wholesale' ) );
	echo '</form>';
}

// The product editor: a product made by hand can sell one item of ours too.
function editor_fields( $product, string $suffix = '' ): void {
	$name = function ( string $field ) use ( $suffix ): string {
		return "topupws_$field" . ( '' === $suffix ? '' : "_v[$suffix]" );
	};
	$id = function ( string $field ) use ( $suffix ): string {
		return "topupws_$field" . ( '' === $suffix ? '' : "_v$suffix" );
	};
	$row = '' === $suffix ? '' : 'form-row form-row-full';
	woocommerce_wp_text_input( array( 'id' => $id( 'item' ), 'name' => $name( 'item' ), 'value' => $product->get_meta( '_topupws_item' ), 'label' => __( 'Topup Wholesale item id', 'topup-wholesale' ), 'wrapper_class' => $row ) );
	woocommerce_wp_text_input( array( 'id' => $id( 'markup' ), 'name' => $name( 'markup' ), 'value' => $product->get_meta( '_topupws_markup' ), 'label' => __( 'Markup, %', 'topup-wholesale' ), 'placeholder' => setting( 'markup' ), 'wrapper_class' => $row ) );
	woocommerce_wp_checkbox( array( 'id' => $id( 'auto' ), 'name' => $name( 'auto' ), 'value' => $product->get_meta( '_topupws_auto' ), 'label' => __( 'Keep the price up to date', 'topup-wholesale' ), 'wrapper_class' => $row ) );
}
add_action(
	'woocommerce_product_options_general_product_data',
	function () {
		global $product_object;
		if ( $product_object ) {
			echo '<div class="options_group show_if_simple">';
			editor_fields( $product_object );
			echo '</div>';
		}
	}
);
add_action(
	'woocommerce_variation_options_pricing',
	function ( $loop, $data, $variation ) {
		$product = wc_get_product( $variation->ID );
		if ( $product ) {
			editor_fields( $product, (string) $loop );
		}
	},
	10,
	3
);

/** What came from the editor for one product or one variation. */
function save_from_editor( $product, $item_id, $markup, $auto ): void {
	$item_id = sanitize_text_field( wp_unslash( (string) $item_id ) );
	$markup  = str_replace( ',', '.', sanitize_text_field( wp_unslash( (string) $markup ) ) );
	$same    = $item_id === (string) $product->get_meta( '_topupws_item' ) && $markup === (string) $product->get_meta( '_topupws_markup' ) && $auto === ( 'yes' === $product->get_meta( '_topupws_auto' ) );
	if ( $same ) {
		return; // nothing about us was changed: no request to the API on every save
	}
	$problem = link_item( $product, $item_id, $markup, $auto );
	if ( $problem ) {
		\WC_Admin_Meta_Boxes::add_error( 'Topup Wholesale: ' . $problem );
	}
}
// phpcs:disable WordPress.Security.NonceVerification, WordPress.Security.ValidatedSanitizedInput -- WooCommerce has checked the nonce of the product form before these two actions, save_from_editor() cleans the values
add_action(
	'woocommerce_admin_process_product_object',
	function ( $product ) {
		if ( $product->is_type( 'simple' ) && isset( $_POST['topupws_item'] ) && is_string( $_POST['topupws_item'] ) ) {
			save_from_editor( $product, $_POST['topupws_item'], $_POST['topupws_markup'] ?? '', isset( $_POST['topupws_auto'] ) );
		}
	}
);
add_action(
	'woocommerce_admin_process_variation_object',
	function ( $variation, $i ) {
		if ( isset( $_POST['topupws_item_v'][ $i ] ) && is_string( $_POST['topupws_item_v'][ $i ] ) ) {
			save_from_editor( $variation, $_POST['topupws_item_v'][ $i ], $_POST['topupws_markup_v'][ $i ] ?? '', isset( $_POST['topupws_auto_v'][ $i ] ) );
		}
	},
	10,
	2
);
// phpcs:enable
