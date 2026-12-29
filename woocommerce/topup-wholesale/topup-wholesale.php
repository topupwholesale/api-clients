<?php
/**
 * Plugin Name: Topup Wholesale Game Top-ups and Gift Cards
 * Plugin URI: https://topupwholesale.com/integrations
 * Description: Sell game top-ups by player ID, gift cards and game keys in WooCommerce. The plugin imports the products, keeps the prices and delivers paid orders through the Topup Wholesale API.
 * Version: 1.0.0
 * Requires at least: 6.6
 * Requires PHP: 7.4
 * Requires Plugins: woocommerce
 * Author: Topup Wholesale
 * Author URI: https://topupwholesale.com
 * License: GPLv2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: topup-wholesale
 *
 * @package TopupWholesale
 */

namespace TopupWholesale\Woo;

defined( 'ABSPATH' ) || exit;

const VERSION = '1.0.0';
const GROUP   = 'topup-wholesale'; // the group of our tasks in Action Scheduler

add_action(
	'before_woocommerce_init',
	function () {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', __FILE__, true );
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'cart_checkout_blocks', __FILE__, true );
		}
	}
);

require __DIR__ . '/includes/api.php';
require __DIR__ . '/includes/prices.php';
require __DIR__ . '/includes/catalog.php';
require __DIR__ . '/includes/storefront.php';
require __DIR__ . '/includes/delivery.php';
require __DIR__ . '/includes/webhook.php';
if ( is_admin() ) {
	require __DIR__ . '/includes/admin.php';
}

// The hourly price update. Action Scheduler is a part of WooCommerce and is ready on this hook.
add_action(
	'action_scheduler_init',
	function () {
		if ( ! as_has_scheduled_action( 'topupws_sync', array(), GROUP ) ) {
			as_schedule_recurring_action( time() + HOUR_IN_SECONDS, HOUR_IN_SECONDS, 'topupws_sync', array(), GROUP );
		}
	}
);
register_deactivation_hook(
	__FILE__,
	function () {
		if ( function_exists( 'as_unschedule_all_actions' ) ) {
			as_unschedule_all_actions( 'topupws_sync', array(), GROUP );
		}
	}
);
add_filter(
	'plugin_action_links_' . plugin_basename( __FILE__ ),
	function ( $links ) {
		array_unshift( $links, '<a href="' . esc_url( admin_url( 'admin.php?page=topup-wholesale' ) ) . '">' . esc_html__( 'Settings', 'topup-wholesale' ) . '</a>' );
		return $links;
	}
);
