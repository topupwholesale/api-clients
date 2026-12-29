// Code generated from https://topupwholesale.com/openapi.json. DO NOT EDIT.

package topupwholesale

// Balance is an object of the API.
type Balance struct {
	// Money available for orders.
	BalanceUSD string `json:"balance_usd"`
	// Always USD.
	Currency string `json:"currency"`
	// Your discount in percent, 0 without one. The prices in the responses already include it.
	DiscountPercent float64 `json:"discount_percent"`
	// Your account number, the one support asks for.
	Account int64 `json:"account"`
	// true with a test key.
	Test bool `json:"test"`
	// The plan of the account. nil when the account works without plans.
	Plan *Plan `json:"plan"`
}

// Plan is an object of the API.
type Plan struct {
	// trial: the trial at Max plan prices. active: a paid plan. none: no plan is paid, so the catalog,
	// new orders and new links return plan_required.
	Status string `json:"status"`
	// The paid plan. nil in the trial and without a plan.
	Name *string `json:"name"`
	// When the trial or the paid period ends. nil without a plan.
	Until *string `json:"until"`
	// The plan that starts after until, if the balance covers its fee. nil: renewal is off or no plan
	// is chosen.
	Next *string `json:"next"`
	// What next will cost. Keep at least this much on the balance at until. nil when next is nil.
	NextFeeUSD *string `json:"next_fee_usd"`
}

// Product is an object of the API.
type Product struct {
	// Section and slug, for example top-ups/pubg-mobile.
	ID string `json:"id"`
	// Section, the first part of the id.
	Kind string `json:"kind"`
	// Second part of the id.
	Slug string `json:"slug"`
	// Name of the game, card or service.
	Name string `json:"name"`
	// Region codes that have items.
	Regions []string `json:"regions"`
	// Items in the product.
	ItemsCount int64 `json:"items_count"`
	// Lowest price of an item in stock, your price.
	MinPriceUSD *string `json:"min_price_usd"`
	// Highest price of an item in stock, your price.
	MaxPriceUSD *string `json:"max_price_usd"`
	// At least one item can be ordered now.
	InStock bool `json:"in_stock"`
	// Half of the orders of the last 14 days were completed within this time. nil while there are
	// fewer than 20 of them.
	UsualDeliverySeconds *int64 `json:"usual_delivery_seconds"`
	// How the customer activates a code. nil for top-ups and where we do not know the steps.
	Redeem *Redeem `json:"redeem"`
	// Picture URL, WebP.
	Image *string `json:"image"`
	// Page of the product on our site.
	URL string `json:"url"`
	// When the price range, stock or regions last changed.
	UpdatedAt string `json:"updated_at"`
}

// Redeem is an object of the API.
type Redeem struct {
	// Page where the code is entered.
	URL string `json:"url"`
	// Steps in English.
	EN string `json:"en"`
	// Steps in Russian.
	RU string `json:"ru"`
}

// Item is an object of the API.
type Item struct {
	// Send it as item_id in an order. It never changes: if the supplier renames the item, the old id
	// still works.
	ID string `json:"id"`
	// Product the item belongs to.
	ProductID string `json:"product_id"`
	// Name of the product.
	ProductName string `json:"product_name"`
	// Name of the item, for example 60 UC.
	Name string `json:"name"`
	// GLOBAL, a country code (US, TR) or a group of countries (EU, SEA, MENA).
	Region string `json:"region"`
	// Region in words.
	RegionName string `json:"region_name"`
	// Group inside the product: another server, currency or passes.
	Section *string `json:"section"`
	// Your price per item.
	PriceUSD string `json:"price_usd"`
	// Can be ordered now.
	InStock bool `json:"in_stock"`
	// direct: to the player's account by ID. code: a code or a PIN. link: a link the customer opens.
	// manual: a person does it, it can take hours. steam_trade: a trade offer in Steam.
	DeliveryType string `json:"delivery_type"`
	// The least one order can take.
	MinQuantity int64 `json:"min_quantity"`
	// The most one order can take.
	MaxQuantity int64 `json:"max_quantity"`
	// What to ask the customer. Empty for most codes.
	Fields []Field `json:"fields"`
	// Condition to show before the sale, for example a closed region.
	Note *string `json:"note"`
	// Amount on a gift card, nil for other items.
	Face *Face `json:"face"`
}

// Skin is an object of the API.
type Skin struct {
	// Send it as item_id in an order. It never changes: if the supplier renames the item, the old id
	// still works.
	ID string `json:"id"`
	// Product the item belongs to.
	ProductID string `json:"product_id"`
	// Name of the product.
	ProductName string `json:"product_name"`
	// Name of the item, for example 60 UC.
	Name string `json:"name"`
	// GLOBAL, a country code (US, TR) or a group of countries (EU, SEA, MENA).
	Region string `json:"region"`
	// Region in words.
	RegionName string `json:"region_name"`
	// Group inside the product: another server, currency or passes.
	Section *string `json:"section"`
	// Your price per item.
	PriceUSD string `json:"price_usd"`
	// Can be ordered now.
	InStock bool `json:"in_stock"`
	// direct: to the player's account by ID. code: a code or a PIN. link: a link the customer opens.
	// manual: a person does it, it can take hours. steam_trade: a trade offer in Steam.
	DeliveryType string `json:"delivery_type"`
	// The least one order can take.
	MinQuantity int64 `json:"min_quantity"`
	// The most one order can take.
	MaxQuantity int64 `json:"max_quantity"`
	// What to ask the customer. Empty for most codes.
	Fields []Field `json:"fields"`
	// Condition to show before the sale, for example a closed region.
	Note *string `json:"note"`
	// Amount on a gift card, nil for other items.
	Face *Face `json:"face"`
	// The same for one skin in every wear.
	Group string `json:"group"`
	// Exterior. nil for items without one.
	Wear *string `json:"wear"`
	// nil for a regular item.
	Quality *string `json:"quality"`
}

// Field is an object of the API.
type Field struct {
	// Name of the value in fields of an order.
	Key string `json:"key"`
	// What to write next to the input.
	Label string `json:"label"`
	// select takes a value from the list. password: the supplier signs in to the player's account.
	Type string `json:"type"`
	// Values of a select.
	Options []Option `json:"options,omitempty"`
	// A long list is kept here instead of options. No key is needed.
	OptionsURL string `json:"options_url,omitempty"`
	// How many values the long list has.
	OptionsCount int64 `json:"options_count,omitempty"`
}

// Option is an object of the API. Value of a select.
type Option struct {
	// Send this one.
	Value string `json:"value"`
	// Show this one.
	Label string `json:"label"`
}

// Face is an object of the API.
type Face struct {
	// Amount on the card.
	Amount string `json:"amount"`
	// Its currency, for example TRY.
	Currency string `json:"currency"`
}

// Moved is an object of the API.
type Moved struct {
	// The id you have saved.
	From string `json:"from"`
	// The id that has its price and stock now.
	To string `json:"to"`
}

// Order is an object of the API.
type Order struct {
	// Our id of the order.
	ID string `json:"id"`
	// Short number, the one support asks for. Endpoints accept it in place of the id.
	Number int64 `json:"number"`
	// processing, then completed or refunded. A completed order can still become refunded.
	Status string `json:"status"`
	// The supplier gave no clear response and a person is checking the order.
	NeedsReview bool `json:"needs_review"`
	// trade_sent: the trade offer is waiting for the customer in Steam.
	Stage *string `json:"stage"`
	// The order takes longer than usual.
	Delayed bool `json:"delayed"`
	// Placed with a test key.
	Test bool `json:"test"`
	// Your own order id.
	Reference *string `json:"reference"`
	// Customer link the order came from, see POST /links.
	LinkID *string `json:"link_id"`
	// Item that was ordered. nil if the item has been deleted from our database.
	ItemID *string `json:"item_id"`
	// Section of the product.
	Kind string `json:"kind"`
	// Product at the time of the order.
	ProductID string `json:"product_id"`
	// Its name at the time of the order.
	ProductName string `json:"product_name"`
	// Name of the item at the time of the order.
	ItemName string `json:"item_name"`
	// Region of the item.
	Region string `json:"region"`
	// How many were ordered.
	Quantity int64 `json:"quantity"`
	// Price per item.
	UnitPriceUSD string `json:"unit_price_usd"`
	// Taken from the balance.
	TotalUSD string `json:"total_usd"`
	// Where the item is delivered: ID, server. nil for codes.
	Target *string `json:"target"`
	// How this order is delivered, the values are the same as in Item.
	DeliveryType string `json:"delivery_type"`
	// Codes, links or account details of a completed order. nil for top-ups, in lists and with a
	// read-only key.
	Delivery []Code `json:"delivery"`
	// How many were delivered and not refunded.
	DeliveredQuantity int64 `json:"delivered_quantity"`
	// Ready message for the customer. nil in the same places as delivery, for accounts and trades.
	CustomerText *CustomerText `json:"customer_text"`
	// How much of the total came back to the balance.
	RefundedUSD string `json:"refunded_usd"`
	// Why the order was refunded.
	Error *string `json:"error"`
	// The last claim on this order.
	Claim *Claim `json:"claim"`
	// Whether you can cancel. nil when the order is closed or the trade is with the customer.
	Cancel *Cancel `json:"cancel"`
	// When we took the order.
	CreatedAt string `json:"created_at"`
	// When it was delivered.
	CompletedAt *string `json:"completed_at"`
	// When the whole amount came back.
	RefundedAt *string `json:"refunded_at"`
	// A public page that confirms the order: the product, the quantity, the time and the first and
	// last characters of the recipient, without the price and without your account. Give it to a
	// marketplace that asks for proof of purchase. nil until the order is completed, for a test order
	// and after a full refund.
	ReceiptURL *string `json:"receipt_url"`
}

// Link is an object of the API. Customer link. One link creates one order for one customer.
type Link struct {
	// Id of the link.
	ID string `json:"id"`
	// Id of the batch it was made in.
	BatchID string `json:"batch_id"`
	// The URL to give to the customer. nil with a read-only key, in webhooks and for an order from
	// your store on Digiseller or GGSel: its customer already has the page.
	URL *string `json:"url"`
	// The same link as an activation code, for places where a link cannot be sent. The customer enters
	// it at activate_url and lands on the page of the link. nil where url is nil.
	Code *string `json:"code"`
	// The page where the customer enters the code. nil where code is nil.
	ActivateURL *string `json:"activate_url"`
	// free: nobody has used it. waiting: the customer entered the details, but the order cannot be
	// placed yet, the reason is in waiting_for. used: the order is placed. cancelled: you switched it
	// off.
	Status string `json:"status"`
	// Code of the error that stops the order, for example insufficient_funds or price_above_max.
	// shop_down and shop_key: the marketplace does not confirm the payment.
	WaitingFor *string `json:"waiting_for"`
	// How many pieces the customer gets. More than one only for an order from your shop on Digiseller
	// or GGSel.
	Quantity int64 `json:"quantity"`
	// Item the link gives. nil if the item has been deleted from our database.
	ItemID *string `json:"item_id"`
	// Name of the product when the link was made.
	ProductName string `json:"product_name"`
	// Name of the item when the link was made.
	ItemName string `json:"item_name"`
	// Region of the item.
	Region string `json:"region"`
	// Price cap: an order above it is not placed.
	MaxUnitPriceUSD string `json:"max_unit_price_usd"`
	// Your note, the customer does not see it.
	Note *string `json:"note"`
	// Your own id of the batch.
	Reference *string `json:"reference"`
	// ID and server the customer entered.
	Target *string `json:"target"`
	// Order placed by the link. If the order was refunded and the customer entered the details again,
	// it is the new one.
	OrderID *string `json:"order_id"`
	// Its number.
	OrderNumber *int64 `json:"order_number"`
	// Its status.
	OrderStatus *string `json:"order_status"`
	// When the link was made.
	CreatedAt string `json:"created_at"`
	// When the customer entered the details.
	EnteredAt *string `json:"entered_at"`
}

// LinkBatch is an object of the API. Batch of links.
type LinkBatch struct {
	// Id of the batch.
	ID string `json:"id"`
	// Number of the batch in your dashboard.
	Number int64 `json:"number"`
	// Your own id of the batch.
	Reference *string `json:"reference"`
	// Made with a test key.
	Test bool `json:"test"`
	// Links, as many as you asked for.
	Links []Link `json:"links"`
}

// Code is an object of the API. Delivered code. One piece of what was ordered.
type Code struct {
	// The code. For delivery_type link it is the URL, for an account its sign-in details in several
	// lines.
	Value string `json:"value"`
	// PIN, if the card has it apart from the code.
	Pin *string `json:"pin"`
	// Serial number of the card.
	Serial *string `json:"serial"`
	// Expiry date as the supplier writes it.
	Expires *string `json:"expires"`
}

// CustomerText is an object of the API. Message for the customer.
type CustomerText struct {
	// In English.
	EN string `json:"en"`
	// In Russian.
	RU string `json:"ru"`
}

// Cancel is an object of the API.
type Cancel struct {
	// available: you can cancel now. later: wait until available_from. requested: we are finding out.
	// declined: the supplier did not stop the order.
	State string `json:"state"`
	// From this time you can ask, or ask again.
	AvailableFrom *string `json:"available_from"`
	// When you asked.
	RequestedAt *string `json:"requested_at"`
	// What the supplier said.
	Answer *string `json:"answer"`
}

// Claim is an object of the API.
type Claim struct {
	// Id of the claim.
	ID string `json:"id"`
	// open until support decides.
	Status string `json:"status"`
	// What you named in the request.
	Reason string `json:"reason"`
	// Codes the claim is about. nil with a read-only key.
	Codes []Code `json:"codes"`
	// Codes given instead of them.
	NewCodes []Code `json:"new_codes"`
	// How much was refunded.
	RefundedUSD string `json:"refunded_usd"`
	// Support's reply.
	Answer *string `json:"answer"`
	// Number of the support request, you can write there.
	SupportRequest *int64 `json:"support_request"`
	// When the claim was opened.
	CreatedAt string `json:"created_at"`
	// When it was decided.
	DecidedAt *string `json:"decided_at"`
	// How many pictures we could not read. Only in the response to a new claim.
	ScreenshotsRejected int64 `json:"screenshots_rejected,omitempty"`
}

// Transaction is an object of the API.
type Transaction struct {
	// Id of the entry.
	ID string `json:"id"`
	// deposit, order, refund, adjustment (made by support), withdrawal, plan (the monthly plan fee) or
	// fee (withheld from a deposit).
	Type string `json:"type"`
	// With a minus when money left the balance.
	AmountUSD string `json:"amount_usd"`
	// Balance after the entry.
	BalanceUSD string `json:"balance_usd"`
	// Order it belongs to.
	OrderID *string `json:"order_id"`
	// Number of that order.
	OrderNumber *int64 `json:"order_number"`
	// Your own id of that order.
	Reference *string `json:"reference"`
	// Network of the deposit.
	Network *string `json:"network"`
	// Hash of the deposit transfer.
	TxHash *string `json:"tx_hash"`
	// When it happened.
	CreatedAt string `json:"created_at"`
}

// Network is an object of the API.
type Network struct {
	// Send it as network in a new invoice.
	ID string `json:"id"`
	// Name of the network.
	Name string `json:"name"`
	// Token standard, for example TRC20.
	Standard string `json:"standard"`
	// Always USDT.
	Token string `json:"token"`
	// Contract of the token we accept.
	Contract string `json:"contract"`
	// How many confirmations we wait for.
	Confirmations int64 `json:"confirmations"`
	// The least amount in this network.
	MinAmountUSD string `json:"min_amount_usd"`
}

// Deposit is an object of the API.
type Deposit struct {
	// Id of the invoice.
	ID string `json:"id"`
	// Network to send in.
	Network string `json:"network"`
	// Always USDT.
	Token string `json:"token"`
	// Your permanent address in this network.
	Address string `json:"address"`
	// Amount you named. Another amount is credited too. nil for an invoice from the site without one.
	AmountUSD *string `json:"amount_usd"`
	// Your own id.
	Reference *string `json:"reference"`
	// open, then paid or expired. canceled: the address is no longer in use.
	Status string `json:"status"`
	// When the invoice closes. The address stays yours.
	ExpiresAt string `json:"expires_at"`
	// When it was created.
	CreatedAt string `json:"created_at"`
	// Transfers received at the address.
	Transfers []Transfer `json:"transfers"`
}

// Transfer is an object of the API.
type Transfer struct {
	// Network it came in.
	Network string `json:"network"`
	// Transaction hash.
	TxHash string `json:"tx_hash"`
	// Amount in USDT.
	AmountUSD string `json:"amount_usd"`
	// below_minimum waits for the next transfer to make up the minimum. in_review is checked by a
	// person.
	Status string `json:"status"`
	// Confirmations so far.
	Confirmations int64 `json:"confirmations"`
	// How many are needed.
	ConfirmationsRequired int64 `json:"confirmations_required"`
}

// TransferSearch is an object of the API.
type TransferSearch struct {
	// pending: the network has not taken the transaction into a block yet. not_credited: we have
	// looked at the transfer and did not credit it, open a ticket from your dashboard.
	Status string `json:"status"`
	// Hash from the request.
	TxHash string `json:"tx_hash"`
	// nil while pending.
	Network *string `json:"network"`
	// nil while pending.
	AmountUSD *string `json:"amount_usd"`
	// nil while pending.
	Confirmations *int64 `json:"confirmations"`
	// nil while pending.
	ConfirmationsRequired *int64 `json:"confirmations_required"`
}

// PlayerCheck is an object of the API.
type PlayerCheck struct {
	// wrong_region: the player exists, but the item is for another region. unsupported: this game
	// cannot be checked. unavailable: no response right now.
	Status string `json:"status"`
	// Player's name.
	Name *string `json:"name"`
	// Player's region, if the game tells it.
	Region *string `json:"region"`
}

// StatusPart is an object of the API. Part of the system.
type StatusPart struct {
	// site, orders, webhooks, prices or network:<id>.
	ID string `json:"id"`
	// Name in English.
	Name string `json:"name"`
	// The same values as the overall status.
	Status string `json:"status"`
	// Short code of the reason.
	Note *string `json:"note"`
	// Since when it is so.
	Since string `json:"since"`
	// When a network was last read or prices were last updated.
	LastReadAt *string `json:"last_read_at"`
	// Share of time without failures over 30 days, in percent.
	Uptime30d *float64 `json:"uptime_30d"`
}

// Status is an object of the API.
type Status struct {
	// The worst state among the parts. unknown: there have been no checks for five minutes.
	Status string `json:"status"`
	// When the parts were last checked.
	CheckedAt *string `json:"checked_at"`
	// Site, orders, webhooks, prices and every network.
	Parts []StatusPart `json:"parts"`
}

// Rates is an object of the API.
type Rates struct {
	// Always USD.
	Base string `json:"base"`
	// Day of the rates. nil if we have none.
	Date *string `json:"date"`
	// Currency code and how much of it one dollar costs.
	Rates map[string]float64 `json:"rates"`
}

// ProductList is an object of the API. Page of products.
type ProductList struct {
	// How many there are in all.
	Total int64 `json:"total"`
	// This page, from 1.
	Page int64 `json:"page"`
	// How many fit on a page.
	Limit int64 `json:"limit"`
	// Products, the most ordered first.
	Products []Product `json:"products"`
}

// SkinList is an object of the API. Page of skins.
type SkinList struct {
	// How many there are in all.
	Total int64 `json:"total"`
	// This page, from 1.
	Page int64 `json:"page"`
	// How many fit on a page.
	Limit int64 `json:"limit"`
	// Items in stock.
	Items []Skin `json:"items"`
}

// OrderList is an object of the API. Page of orders.
type OrderList struct {
	// How many there are in all.
	Total int64 `json:"total"`
	// This page, from 1.
	Page int64 `json:"page"`
	// How many fit on a page.
	Limit int64 `json:"limit"`
	// Orders, newest first.
	Orders []Order `json:"orders"`
}

// LinkList is an object of the API. Page of links.
type LinkList struct {
	// How many there are in all.
	Total int64 `json:"total"`
	// This page, from 1.
	Page int64 `json:"page"`
	// How many fit on a page.
	Limit int64 `json:"limit"`
	// Links, newest first.
	Links []Link `json:"links"`
}

// TransactionList is an object of the API. Page of balance entries.
type TransactionList struct {
	// How many there are in all.
	Total int64 `json:"total"`
	// This page, from 1.
	Page int64 `json:"page"`
	// How many fit on a page.
	Limit int64 `json:"limit"`
	// Entries, newest first.
	Transactions []Transaction `json:"transactions"`
}

// NetworkList is an object of the API.
type NetworkList struct {
	// The usual minimum. Some networks have their own.
	MinAmountUSD string `json:"min_amount_usd"`
	// Networks, the cheapest first.
	Networks []Network `json:"networks"`
}

// Pricelist is an object of the API.
type Pricelist struct {
	// Always USD.
	Currency string `json:"currency"`
	// When any price or stock last changed.
	UpdatedAt *string `json:"updated_at"`
	// Send it as since next time.
	NextSince string `json:"next_since"`
	// How many items are in this response.
	Count int64 `json:"count"`
	// All items, or only the changed ones when since was sent.
	Items []Item `json:"items"`
	// Ids of items to take off sale.
	Removed []string `json:"removed"`
	// Items that now have another id. Both ids work in orders, but prices are returned under the new
	// one.
	Moved []Moved `json:"moved"`
}

// WebhookEndpoint is an object of the API.
type WebhookEndpoint struct {
	// Id of the webhook.
	ID string `json:"id"`
	// Where we send the events.
	URL string `json:"url"`
	// Events this webhook receives. An empty list means every event, including the ones added later.
	Events []string `json:"events"`
	// false: the webhook is paused, nothing is sent to it.
	Active bool `json:"active"`
	// Order events carry delivery and customer_text. false for a webhook a teammate added, until the
	// account owner turns the codes on.
	WithCodes bool `json:"with_codes"`
	// When it was added.
	CreatedAt string `json:"created_at"`
	// When it was last changed.
	UpdatedAt string `json:"updated_at"`
}

// WebhookEndpointSecret is an object of the API. Webhook endpoint with its secret.
type WebhookEndpointSecret struct {
	// Id of the webhook.
	ID string `json:"id"`
	// Where we send the events.
	URL string `json:"url"`
	// Events this webhook receives. An empty list means every event, including the ones added later.
	Events []string `json:"events"`
	// false: the webhook is paused, nothing is sent to it.
	Active bool `json:"active"`
	// Order events carry delivery and customer_text. false for a webhook a teammate added, until the
	// account owner turns the codes on.
	WithCodes bool `json:"with_codes"`
	// When it was added.
	CreatedAt string `json:"created_at"`
	// When it was last changed.
	UpdatedAt string `json:"updated_at"`
	// Signing secret. It is shown only in this response.
	Secret string `json:"secret"`
}

// WebhookEndpointList is an object of the API.
type WebhookEndpointList struct {
	// Every webhook of the account, newest first.
	Webhooks []WebhookEndpoint `json:"webhooks"`
}

// WebhookDelivery is an object of the API. Delivery of an event.
type WebhookDelivery struct {
	// Id of the delivery, the same as id in the body and in the X-TWS-Delivery header.
	ID string `json:"id"`
	// The webhook it is sent to.
	WebhookID string `json:"webhook_id"`
	// What happened.
	Event string `json:"event"`
	// pending: in the queue or between attempts. delivered: your server responded with 2xx. failed: 10
	// attempts did not help or the webhook was paused.
	Status string `json:"status"`
	// How many times we tried.
	Attempts int64 `json:"attempts"`
	// HTTP code of your server's last response.
	ResponseCode *int64 `json:"response_code"`
	// Why the last attempt failed: HTTP 500, timeout (no response in 10 seconds), connection failed,
	// private_host, no_dns, https_only or webhook is off.
	Error *string `json:"error"`
	// When the event got into the queue.
	CreatedAt string `json:"created_at"`
	// When your server accepted it.
	DeliveredAt *string `json:"delivered_at"`
	// When we try again. Only while the status is pending.
	NextAttemptAt *string `json:"next_attempt_at"`
	// The body we send, without the codes of the order.
	Payload WebhookEvent `json:"payload"`
}

// WebhookDeliveryList is an object of the API. Page of deliveries.
type WebhookDeliveryList struct {
	// How many there are in all.
	Total int64 `json:"total"`
	// This page, from 1.
	Page int64 `json:"page"`
	// How many fit on a page.
	Limit int64 `json:"limit"`
	// Deliveries, newest first.
	Deliveries []WebhookDelivery `json:"deliveries"`
}

// Deleted is an object of the API.
type Deleted struct {
	// Id of what was deleted.
	ID string `json:"id"`
	// Always true.
	Deleted bool `json:"deleted"`
}

// DepositCredited is an object of the API.
type DepositCredited struct {
	// Network of the transfer.
	Network string `json:"network"`
	// Transaction hash.
	TxHash string `json:"tx_hash"`
	// Credited amount.
	AmountUSD string `json:"amount_usd"`
	// Withheld from it: the origin check and the deposit fee. 0.000 when nothing is withheld.
	FeeUSD string `json:"fee_usd"`
	// Balance after it.
	BalanceUSD string `json:"balance_usd"`
	// Invoice the transfer paid. nil if you sent money without a new invoice.
	DepositID *string `json:"deposit_id"`
}

// AddressChanged is an object of the API.
type AddressChanged struct {
	// Networks where the address has changed.
	Networks []string `json:"networks"`
	// Do not send money to it any more.
	OldAddress string `json:"old_address"`
}

// Ping is an object of the API.
type Ping struct {
	// Text of the test.
	Message string `json:"message"`
}

// BalanceLow is an object of the API.
type BalanceLow struct {
	// Balance now.
	BalanceUSD string `json:"balance_usd"`
	// The amount you set in Settings.
	ThresholdUSD string `json:"threshold_usd"`
}
