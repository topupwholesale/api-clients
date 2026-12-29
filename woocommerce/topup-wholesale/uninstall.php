<?php
/**
 * Removes the settings of the plugin. Products and orders stay with their data.
 *
 * @package TopupWholesale
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

foreach ( array( 'topupws_settings', 'topupws_store', 'topupws_import_errors' ) as $topupws_name ) {
	delete_option( $topupws_name );
}
delete_transient( 'topupws_rates' );
