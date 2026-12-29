package topupwholesale

import (
	"context"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// ProductWithItems is a product and every item in it.
type ProductWithItems struct {
	Product
	Items []Item `json:"items"`
}

// Page chooses a page of a list. Zero values mean the first page and the usual size.
type Page struct {
	Page  int
	Limit int
}

type query struct{ url.Values }

func ask(p Page) query {
	q := query{url.Values{}}
	if p.Page > 0 {
		q.Set("page", strconv.Itoa(p.Page))
	}
	if p.Limit > 0 {
		q.Set("limit", strconv.Itoa(p.Limit))
	}
	return q
}

func (q query) with(name, value string) query {
	if value != "" {
		q.Set(name, value)
	}
	return q
}

func (q query) since(name string, t time.Time) query {
	if !t.IsZero() {
		q.Set(name, t.UTC().Format(time.RFC3339))
	}
	return q
}

func part(id string) string { return url.PathEscape(id) }

// Balance returns the money available for orders and the plan of the account.
func (c *Client) Balance(ctx context.Context) (*Balance, error) {
	return get[Balance](ctx, c, "/balance", nil)
}

// Rates returns the exchange rates the site uses to show prices in other currencies.
func (c *Client) Rates(ctx context.Context) (*Rates, error) {
	return get[Rates](ctx, c, "/rates", nil)
}

// Status shows whether orders are taken now.
func (c *Client) Status(ctx context.Context) (*Status, error) {
	return get[Status](ctx, c, "/status", nil)
}

// Networks lists the networks for USDT deposits with their minimum amounts.
func (c *Client) Networks(ctx context.Context) (*NetworkList, error) {
	return get[NetworkList](ctx, c, "/networks", nil)
}

// ProductQuery filters a list of products.
type ProductQuery struct {
	Page
	// Kind is a section: top-ups, gift-cards, subscriptions, game-keys or steam-gifts.
	Kind string
	// Search looks for a name.
	Search string
}

// Products lists games, cards and services without their items.
func (c *Client) Products(ctx context.Context, q ProductQuery) (*ProductList, error) {
	return get[ProductList](ctx, c, "/products", ask(q.Page).with("kind", q.Kind).with("q", q.Search).Values)
}

// Product returns one product and every item in it: price, stock and the fields
// to send with an order. id is the one from the list, for example
// "top-ups/pubg-mobile". region may be empty or a code such as US, TR or GLOBAL.
func (c *Client) Product(ctx context.Context, id, region string) (*ProductWithItems, error) {
	kind, slug, _ := strings.Cut(id, "/")
	return get[ProductWithItems](ctx, c, "/products/"+part(kind)+"/"+part(slug), ask(Page{}).with("region", region).Values)
}

// Item returns the current price and stock of one item. An old id works too: the
// answer then has the id that replaced it.
func (c *Client) Item(ctx context.Context, id string) (*Item, error) {
	return get[Item](ctx, c, "/items/"+part(id), nil)
}

// Pricelist returns every item with its price. Pass NextSince of the last answer
// as since to get only what has changed. kind and since may be empty.
func (c *Client) Pricelist(ctx context.Context, kind, since string) (*Pricelist, error) {
	return get[Pricelist](ctx, c, "/pricelist", ask(Page{}).with("kind", kind).with("since", since).Values)
}

// SkinQuery filters CS2 items.
type SkinQuery struct {
	Page
	// Search has words from the name: "ak47 redline".
	Search string
	// Type is rifles, knives, gloves, stickers and so on.
	Type string
	// Wear is FN, MW, FT, WW or BS.
	Wear string
	// Quality is StatTrak or Souvenir.
	Quality string
	// Sort is price for the cheapest first, name by default.
	Sort string
}

// Skins lists CS2 items. They are not in the price list. An order needs the field
// trade_link, the Steam trade link of the customer.
func (c *Client) Skins(ctx context.Context, q SkinQuery) (*SkinList, error) {
	return get[SkinList](ctx, c, "/skins", ask(q.Page).with("q", q.Search).with("type", q.Type).with("wear", q.Wear).with("quality", q.Quality).with("sort", q.Sort).Values)
}

// CheckPlayer returns the name of a player, so the customer can confirm the
// account before paying: a top-up sent to a wrong but existing ID cannot be taken
// back. Fields are the same as in the order.
func (c *Client) CheckPlayer(ctx context.Context, itemID string, fields map[string]string) (*PlayerCheck, error) {
	return post[PlayerCheck](ctx, c, "/players/check", struct {
		ItemID string            `json:"item_id"`
		Fields map[string]string `json:"fields"`
	}{itemID, filled(fields)}, true)
}

func filled(fields map[string]string) map[string]string {
	if fields == nil {
		return map[string]string{}
	}
	return fields
}

// NewOrder is what CreateOrder needs.
type NewOrder struct {
	ItemID string `json:"item_id"`
	// Reference is your own order id, 1 to 64 characters. A second order with the
	// same reference returns the first one and charges nothing.
	Reference string `json:"reference"`
	// Fields are the values the item asks for, such as the player ID.
	Fields map[string]string `json:"fields,omitempty"`
	// Quantity is 1 when it is 0 here.
	Quantity int `json:"quantity,omitempty"`
	// MaxUnitPriceUSD is a price cap, "4.25". Above it the order is not created.
	MaxUnitPriceUSD string `json:"max_unit_price_usd,omitempty"`
}

// CreateOrder takes the total from the balance and starts the order. The answer
// comes at once with the status processing. Wait for the webhook or call WaitOrder.
func (c *Client) CreateOrder(ctx context.Context, order NewOrder) (*Order, error) {
	return post[Order](ctx, c, "/orders", order, true)
}

// Order finds an order by our id, by its number or by your own reference. The
// codes of a completed order are in Delivery.
func (c *Client) Order(ctx context.Context, id string) (*Order, error) {
	return get[Order](ctx, c, "/orders/"+part(id), nil)
}

// WaitOrder asks for the order every three seconds until it is completed or
// refunded. When timeout passes it returns the order as it is, still processing:
// do not refund your customer yet.
func (c *Client) WaitOrder(ctx context.Context, id string, timeout time.Duration) (*Order, error) {
	return c.waitOrder(ctx, id, timeout, 3*time.Second)
}

func (c *Client) waitOrder(ctx context.Context, id string, timeout, every time.Duration) (*Order, error) {
	end := time.Now().Add(timeout)
	for {
		order, err := c.Order(ctx, id)
		if err != nil || order.Status != "processing" || time.Now().Add(every).After(end) {
			return order, err
		}
		if err := sleep(ctx, every); err != nil {
			return order, err
		}
	}
}

// OrderQuery filters a list of orders.
type OrderQuery struct {
	Page
	CreatedFrom time.Time
	CreatedTo   time.Time
	// UpdatedFrom helps to catch up after your server was down.
	UpdatedFrom time.Time
	Reference   string
	// Status is processing, completed or refunded.
	Status string
}

// Orders lists orders, newest first. The list never includes codes.
func (c *Client) Orders(ctx context.Context, q OrderQuery) (*OrderList, error) {
	return get[OrderList](ctx, c, "/orders", ask(q.Page).since("created_from", q.CreatedFrom).since("created_to", q.CreatedTo).since("updated_from", q.UpdatedFrom).with("reference", q.Reference).with("status", q.Status).Values)
}

// CancelOrder asks to cancel an order that is not completed. If a supplier is
// already working on it, Cancel.State becomes requested and the item may still
// arrive.
func (c *Client) CancelOrder(ctx context.Context, id string) (*Order, error) {
	return post[Order](ctx, c, "/orders/"+part(id)+"/cancel", nil, false)
}

// NewClaim says what is wrong with a completed order.
type NewClaim struct {
	// Reason for codes: used, invalid, inactive, region, other. For links: invalid,
	// used, region, other. For top-ups: missing, partial, other. For accounts:
	// login, other.
	Reason string `json:"reason"`
	// Codes are the ones that do not work. Not needed when the order has one code.
	Codes   []string `json:"codes,omitempty"`
	TriedAt string   `json:"tried_at,omitempty"`
	Message string   `json:"message,omitempty"`
	// Screenshots are up to 3 pictures in base64.
	Screenshots []string `json:"screenshots,omitempty"`
}

// ClaimOrder opens a claim on a completed order within 7 days after delivery, 24
// hours for accounts.
func (c *Client) ClaimOrder(ctx context.Context, id string, claim NewClaim) (*Claim, error) {
	return post[Claim](ctx, c, "/orders/"+part(id)+"/claim", claim, false)
}

// NewLinks is what CreateLinks needs.
type NewLinks struct {
	ItemID string `json:"item_id"`
	// Count is from 1 to 500, 1 when it is 0 here.
	Count int `json:"count,omitempty"`
	// MaxUnitPriceUSD is a price cap for one piece. The link may be used in a month,
	// when the price is different.
	MaxUnitPriceUSD string `json:"max_unit_price_usd"`
	// Reference is your own id of the batch. The same reference returns the same links.
	Reference string `json:"reference"`
	// Note is for you, the customer does not see it.
	Note string `json:"note,omitempty"`
}

// CreateLinks makes links for customers who enter the player ID on our page or
// take a code there. The money leaves the balance when a customer has confirmed
// the details.
func (c *Client) CreateLinks(ctx context.Context, links NewLinks) (*LinkBatch, error) {
	return post[LinkBatch](ctx, c, "/links", links, true)
}

// LinkQuery filters customer links.
type LinkQuery struct {
	Page
	// Status is free, waiting, used or cancelled.
	Status    string
	Reference string
}

// Links lists customer links, newest first.
func (c *Client) Links(ctx context.Context, q LinkQuery) (*LinkList, error) {
	return get[LinkList](ctx, c, "/links", ask(q.Page).with("status", q.Status).with("reference", q.Reference).Values)
}

// Link returns one customer link.
func (c *Client) Link(ctx context.Context, id string) (*Link, error) {
	return get[Link](ctx, c, "/links/"+part(id), nil)
}

// CancelLink cancels a link that has not been used. Do it before you return the
// money to the customer.
func (c *Client) CancelLink(ctx context.Context, id string) (*Link, error) {
	return post[Link](ctx, c, "/links/"+part(id)+"/cancel", nil, false)
}

// Webhooks lists the addresses events are sent to.
func (c *Client) Webhooks(ctx context.Context) (*WebhookEndpointList, error) {
	return get[WebhookEndpointList](ctx, c, "/webhooks", nil)
}

// WebhookSettings adds or changes an address. Nil fields are left as they are.
type WebhookSettings struct {
	URL string `json:"url,omitempty"`
	// Events to send. An empty list means every event.
	Events *[]string `json:"events,omitempty"`
	// Active works only in UpdateWebhook: false pauses the address.
	Active *bool `json:"active,omitempty"`
	// WithCodes false: events come without the codes, read them with Order.
	WithCodes *bool `json:"with_codes,omitempty"`
}

// CreateWebhook adds an address. Keep the signing secret from the answer: it is
// not shown again.
func (c *Client) CreateWebhook(ctx context.Context, settings WebhookSettings) (*WebhookEndpointSecret, error) {
	return post[WebhookEndpointSecret](ctx, c, "/webhooks", settings, false)
}

// Webhook returns one address.
func (c *Client) Webhook(ctx context.Context, id string) (*WebhookEndpoint, error) {
	return get[WebhookEndpoint](ctx, c, "/webhooks/"+part(id), nil)
}

// UpdateWebhook changes an address.
func (c *Client) UpdateWebhook(ctx context.Context, id string, settings WebhookSettings) (*WebhookEndpoint, error) {
	return post[WebhookEndpoint](ctx, c, "/webhooks/"+part(id), settings, false)
}

// DeleteWebhook removes an address and its delivery log.
func (c *Client) DeleteWebhook(ctx context.Context, id string) (*Deleted, error) {
	return post[Deleted](ctx, c, "/webhooks/"+part(id)+"/delete", nil, false)
}

// ReplaceWebhookSecret gives a new signing secret. The old one stops working at once.
func (c *Client) ReplaceWebhookSecret(ctx context.Context, id string) (*WebhookEndpointSecret, error) {
	return post[WebhookEndpointSecret](ctx, c, "/webhooks/"+part(id)+"/secret", nil, false)
}

// TestWebhook sends the event ping to an address.
func (c *Client) TestWebhook(ctx context.Context, id string) (*WebhookDelivery, error) {
	return post[WebhookDelivery](ctx, c, "/webhooks/"+part(id)+"/test", nil, false)
}

// DeliveryQuery filters the log of events.
type DeliveryQuery struct {
	Page
	WebhookID string
	// Status is pending, delivered or failed.
	Status string
	Event  string
}

// WebhookDeliveries lists the events that were sent, newest first.
func (c *Client) WebhookDeliveries(ctx context.Context, q DeliveryQuery) (*WebhookDeliveryList, error) {
	return get[WebhookDeliveryList](ctx, c, "/webhooks/deliveries", ask(q.Page).with("webhook_id", q.WebhookID).with("status", q.Status).with("event", q.Event).Values)
}

// RetryWebhook sends a delivered or failed event once more.
func (c *Client) RetryWebhook(ctx context.Context, deliveryID string) (*WebhookDelivery, error) {
	return post[WebhookDelivery](ctx, c, "/webhooks/deliveries/"+part(deliveryID)+"/retry", nil, false)
}

// NewDeposit is what CreateDeposit needs.
type NewDeposit struct {
	// Network is an id from Networks.
	Network string `json:"network"`
	// AmountUSD is the amount in USDT, "50".
	AmountUSD string `json:"amount_usd"`
	// Reference is your own id. A repeat with it returns the same invoice.
	Reference string `json:"reference,omitempty"`
}

// CreateDeposit returns the address to send USDT to.
func (c *Client) CreateDeposit(ctx context.Context, deposit NewDeposit) (*Deposit, error) {
	return post[Deposit](ctx, c, "/deposits", deposit, deposit.Reference != "")
}

// Deposit returns an invoice and every transfer seen for it.
func (c *Client) Deposit(ctx context.Context, id string) (*Deposit, error) {
	return get[Deposit](ctx, c, "/deposits/"+part(id), nil)
}

// FindTransfer looks for a transfer that was sent but is not on the balance yet.
func (c *Client) FindTransfer(ctx context.Context, txHash string) (*TransferSearch, error) {
	return post[TransferSearch](ctx, c, "/deposits/claim", map[string]string{"tx_hash": txHash}, false)
}

// TransactionQuery filters the changes of the balance.
type TransactionQuery struct {
	Page
	// Type is deposit, order, refund, adjustment, withdrawal, plan or fee.
	Type        string
	CreatedFrom time.Time
	CreatedTo   time.Time
}

// Transactions lists every change of the balance, newest first.
func (c *Client) Transactions(ctx context.Context, q TransactionQuery) (*TransactionList, error) {
	return get[TransactionList](ctx, c, "/transactions", ask(q.Page).with("type", q.Type).since("created_from", q.CreatedFrom).since("created_to", q.CreatedTo).Values)
}
