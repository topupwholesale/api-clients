# Generated from the description of the API. Version 1.0.0.
from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional, TypedDict


class Balance(TypedDict):
    #: Money available for orders.
    balance_usd: str
    #: Always USD.
    currency: str
    #: Your discount in percent, 0 without one. The prices in the answers already include it.
    discount_percent: float
    #: Your account number, the one support asks for.
    account: int
    #: true with a test key.
    test: bool
    #: The plan of the account. null when the account works without plans.
    plan: Optional[Plan]


class Plan(TypedDict):
    #: trial: the trial at Max plan prices. active: a paid plan. none: no plan is paid, so the catalog, new orders and new links answer plan_required.
    status: Literal["trial", "active", "none"]
    #: The paid plan. null in the trial and without a plan.
    name: Optional[Literal["start", "pro", "max"]]
    #: When the trial or the paid period ends. null without a plan.
    until: Optional[str]
    #: The plan that starts after until, if the balance covers its fee. null: renewal is off or no plan is chosen.
    next: Optional[Literal["start", "pro", "max"]]
    #: What next will cost. Keep at least this much on the balance at until. null when next is null.
    next_fee_usd: Optional[str]


class Product(TypedDict):
    #: Section and slug, for example top-ups/pubg-mobile.
    id: str
    #: Section, the first part of the id.
    kind: str
    #: Second part of the id.
    slug: str
    #: Name of the game, card or service.
    name: str
    #: Region codes that have items.
    regions: List[str]
    #: Items in the product.
    items_count: int
    #: Lowest price of an item in stock, your price.
    min_price_usd: Optional[str]
    #: Highest price of an item in stock, your price.
    max_price_usd: Optional[str]
    #: At least one item can be ordered now.
    in_stock: bool
    #: Half of the orders of the last 14 days were completed within this time. null while there are fewer than 20 of them.
    usual_delivery_seconds: Optional[int]
    #: How the customer activates a code. null for top-ups and where we do not know the steps.
    redeem: Optional[Redeem]
    #: Picture address, WebP.
    image: Optional[str]
    #: Page of the product on our site.
    url: str
    #: When the price range, stock or regions last changed.
    updated_at: str


class ProductWithItems(Product):
    #: Every item of the product.
    items: List[Item]


class Redeem(TypedDict):
    #: Page where the code is entered.
    url: str
    #: Steps in English.
    en: str
    #: Steps in Russian.
    ru: str


class Item(TypedDict):
    #: Send it as item_id in an order. It never changes: if a supplier renames the item, the old id still works.
    id: str
    #: Product the item belongs to.
    product_id: str
    #: Name of the product.
    product_name: str
    #: Name of the item, for example 60 UC.
    name: str
    #: GLOBAL, a country code (US, TR) or a group of countries (EU, SEA, MENA).
    region: str
    #: Region in words.
    region_name: str
    #: Group inside the product: another server, currency or passes.
    section: Optional[str]
    #: Your price for one piece.
    price_usd: str
    #: Can be ordered now.
    in_stock: bool
    #: direct: to the player's account by ID. code: a code or a PIN. link: a link the customer opens. manual: a person does it, it can take hours. steam_trade: a trade offer in Steam.
    delivery_type: str
    #: The least one order can take.
    min_quantity: int
    #: The most one order can take.
    max_quantity: int
    #: What to ask the customer. Empty for most codes.
    fields: List[Field]
    #: Condition to show before the sale, for example a closed region.
    note: Optional[str]
    #: Amount on a gift card, null for other items.
    face: Optional[Face]


class Skin(Item):
    #: The same for one skin in every wear.
    group: str
    #: Exterior. null for items without one.
    wear: Optional[Literal["FN", "MW", "FT", "WW", "BS"]]
    #: null for a regular item.
    quality: Optional[str]


class _FieldMore(TypedDict, total=False):
    #: Values of a select.
    options: List[Option]
    #: A long list is kept here instead of options. No key is needed.
    options_url: str
    #: How many values the long list has.
    options_count: int


class Field(_FieldMore):
    #: Name of the value in fields of an order.
    key: str
    #: What to write next to the input.
    label: str
    #: select takes a value from the list. password: the supplier signs in to the player's account.
    type: str


class Option(TypedDict):
    #: Send this one.
    value: str
    #: Show this one.
    label: str


class Face(TypedDict):
    #: Amount on the card.
    amount: str
    #: Its currency, for example TRY.
    currency: str


Moved = TypedDict("Moved", {"from": str, "to": str})


class Order(TypedDict):
    #: Our id of the order.
    id: str
    #: Short number, name it to support. Methods take it in place of the id.
    number: int
    #: processing, then completed or refunded. A completed order can still become refunded.
    status: Literal["processing", "completed", "refunded"]
    #: The supplier gave no clear answer and a person is checking the order.
    needs_review: bool
    #: trade_sent: the trade offer is waiting for the customer in Steam.
    stage: Optional[str]
    #: The order takes longer than usual.
    delayed: bool
    #: Placed with a test key.
    test: bool
    #: Your own order id.
    reference: Optional[str]
    #: Customer link the order came from, see POST /links.
    link_id: Optional[str]
    #: Item that was ordered. null if the item has been deleted from our database.
    item_id: Optional[str]
    #: Section of the product.
    kind: str
    #: Product at the time of the order.
    product_id: str
    #: Its name at the time of the order.
    product_name: str
    #: Name of the item at the time of the order.
    item_name: str
    #: Region of the item.
    region: str
    #: How many were ordered.
    quantity: int
    #: Price of one piece.
    unit_price_usd: str
    #: Taken from the balance.
    total_usd: str
    #: Whom we deliver to: ID, server. null for codes.
    target: Optional[str]
    #: How this order is delivered, the values are the same as in Item.
    delivery_type: str
    #: Codes, links or account details of a completed order. null for top-ups, in lists and with a read-only key.
    delivery: Optional[List[Code]]
    #: How many were delivered and not paid back.
    delivered_quantity: int
    #: Ready message for the customer. null in the same places as delivery, for accounts and trades.
    customer_text: Optional[CustomerText]
    #: How much of the total came back to the balance.
    refunded_usd: str
    #: Why the order was refunded.
    error: Optional[str]
    #: The last claim on this order.
    claim: Optional[Claim]
    #: Whether you can cancel. null when the order is closed or the trade is with the customer.
    cancel: Optional[Cancel]
    #: When we took the order.
    created_at: str
    #: When it was delivered.
    completed_at: Optional[str]
    #: When the whole amount came back.
    refunded_at: Optional[str]
    #: A public page that confirms the order: the product, the quantity, the time and the first and last characters of the recipient, without the price and without your account. Give it to a marketplace that asks for proof of purchase. null until the order is completed, for a test order and after a full refund.
    receipt_url: Optional[str]


class Link(TypedDict):
    #: Id of the link.
    id: str
    #: Id of the batch it was made in.
    batch_id: str
    #: The address to give to the customer. null with a read-only key, in webhooks and for an order from your shop on Digiseller or GGSel: its customer already has the page.
    url: Optional[str]
    #: free: nobody has used it. waiting: the customer entered the details, but the order cannot go out yet, the reason is in waiting_for. used: the order is placed. cancelled: you switched it off.
    status: Literal["free", "waiting", "used", "cancelled"]
    #: Code of the error that stops the order, for example insufficient_funds or price_above_max. shop_down and shop_key: the marketplace does not confirm the payment.
    waiting_for: Optional[str]
    #: How many pieces the customer gets. More than one only for an order from your shop on Digiseller or GGSel.
    quantity: int
    #: Item the link gives. null if the item has been deleted from our database.
    item_id: Optional[str]
    #: Name of the product when the link was made.
    product_name: str
    #: Name of the item when the link was made.
    item_name: str
    #: Region of the item.
    region: str
    #: Price cap: a dearer order does not go out.
    max_unit_price_usd: str
    #: Your note, the customer does not see it.
    note: Optional[str]
    #: Your own id of the batch.
    reference: Optional[str]
    #: ID and server the customer entered.
    target: Optional[str]
    #: Order placed by the link. If the order was refunded and the customer entered the details again, it is the new one.
    order_id: Optional[str]
    #: Its number.
    order_number: Optional[int]
    #: Its status.
    order_status: Optional[Literal["processing", "completed", "refunded"]]
    #: When the link was made.
    created_at: str
    #: When the customer entered the details.
    entered_at: Optional[str]


class LinkBatch(TypedDict):
    #: Id of the batch.
    id: str
    #: Number of the batch in the account.
    number: int
    #: Your own id of the batch.
    reference: Optional[str]
    #: Made with a test key.
    test: bool
    #: Links, as many as you asked for.
    links: List[Link]


class Code(TypedDict):
    #: The code. For delivery_type link it is the address, for an account its sign-in details in several lines.
    value: str
    #: PIN, if the card has it apart from the code.
    pin: Optional[str]
    #: Serial number of the card.
    serial: Optional[str]
    #: Expiry date as the supplier writes it.
    expires: Optional[str]


class CustomerText(TypedDict):
    #: In English.
    en: str
    #: In Russian.
    ru: str


class Cancel(TypedDict):
    #: available: you can cancel now. later: wait until available_from. requested: we are finding out. declined: the supplier did not stop the order.
    state: str
    #: From this time you can ask, or ask again.
    available_from: Optional[str]
    #: When you asked.
    requested_at: Optional[str]
    #: What the supplier said.
    answer: Optional[str]


class _ClaimMore(TypedDict, total=False):
    #: How many pictures we could not read. Only in the answer to a new claim.
    screenshots_rejected: int


class Claim(_ClaimMore):
    #: Id of the claim.
    id: str
    #: open until support decides.
    status: Literal["open", "replaced", "refunded", "declined"]
    #: What you named in the request.
    reason: str
    #: Codes the claim is about. null with a read-only key.
    codes: Optional[List[Code]]
    #: Codes given instead of them.
    new_codes: Optional[List[Code]]
    #: How much was paid back.
    refunded_usd: str
    #: Answer of support.
    answer: Optional[str]
    #: Number of the support request, you can write there.
    support_request: Optional[int]
    #: When the claim was opened.
    created_at: str
    #: When it was decided.
    decided_at: Optional[str]


class Transaction(TypedDict):
    #: Id of the entry.
    id: str
    #: deposit, order, refund, adjustment (made by support), withdrawal, plan (the monthly plan fee) or fee (withheld from a top-up).
    type: str
    #: With a minus when money left the balance.
    amount_usd: str
    #: Balance after the entry.
    balance_usd: str
    #: Order it belongs to.
    order_id: Optional[str]
    #: Number of that order.
    order_number: Optional[int]
    #: Your own id of that order.
    reference: Optional[str]
    #: Network of the top-up.
    network: Optional[str]
    #: Transaction of the top-up.
    tx_hash: Optional[str]
    #: When it happened.
    created_at: str


class Network(TypedDict):
    #: Send it as network in a new invoice.
    id: str
    #: Name of the network.
    name: str
    #: Token standard, for example TRC20.
    standard: str
    #: Always USDT.
    token: str
    #: Contract of the token we accept.
    contract: str
    #: How many confirmations we wait for.
    confirmations: int
    #: The least amount in this network.
    min_amount_usd: str


class Deposit(TypedDict):
    #: Id of the invoice.
    id: str
    #: Network to send in.
    network: str
    #: Always USDT.
    token: str
    #: Your permanent address in this network.
    address: str
    #: Amount you named. Another amount is credited too. null for an invoice from the site without one.
    amount_usd: Optional[str]
    #: Your own id.
    reference: Optional[str]
    #: open, then paid or expired. canceled: the address is no longer in use.
    status: Literal["open", "paid", "expired", "canceled"]
    #: When the invoice closes. The address stays yours.
    expires_at: str
    #: When it was created.
    created_at: str
    #: Transfers that came to the address.
    transfers: List[Transfer]


class Transfer(TypedDict):
    #: Network it came in.
    network: str
    #: Transaction hash.
    tx_hash: str
    #: Amount in USDT.
    amount_usd: str
    #: below_minimum waits for the next transfer to make up the minimum. in_review is checked by a person.
    status: str
    #: Confirmations so far.
    confirmations: int
    #: How many are needed.
    confirmations_required: int


class TransferSearch(TypedDict):
    #: pending: the network has not taken the transaction into a block yet. not_credited: we have looked at the transfer and did not credit it, write to support.
    status: str
    #: Hash from the request.
    tx_hash: str
    #: null while pending.
    network: Optional[str]
    #: null while pending.
    amount_usd: Optional[str]
    #: null while pending.
    confirmations: Optional[int]
    #: null while pending.
    confirmations_required: Optional[int]


class PlayerCheck(TypedDict):
    #: wrong_region: the player exists, but the item is for another region. unsupported: this game cannot be checked. unavailable: no answer right now.
    status: str
    #: Player's name.
    name: Optional[str]
    #: Player's region, if the game tells it.
    region: Optional[str]


class StatusPart(TypedDict):
    #: site, orders, webhooks, prices or network:<id>.
    id: str
    #: Name in English.
    name: str
    #: The same values as the overall status.
    status: str
    #: Short code of the reason.
    note: Optional[str]
    #: Since when it is so.
    since: str
    #: When a network was last read or prices were last updated.
    last_read_at: Optional[str]
    #: Share of time without failures over 30 days, in percent.
    uptime_30d: Optional[float]


class Status(TypedDict):
    #: The worst state among the parts. unknown: there have been no checks for five minutes.
    status: str
    #: When the parts were last checked.
    checked_at: Optional[str]
    #: Site, orders, webhooks, prices and every network.
    parts: List[StatusPart]


class Rates(TypedDict):
    #: Always USD.
    base: str
    #: Day of the rates. null if we have none.
    date: Optional[str]
    #: Currency code and how much of it one dollar costs.
    rates: Dict[str, str]


class ProductList(TypedDict):
    #: How many there are in all.
    total: int
    #: This page, from 1.
    page: int
    #: How many fit on a page.
    limit: int
    #: Products, the most ordered first.
    products: List[Product]


class SkinList(TypedDict):
    #: How many there are in all.
    total: int
    #: This page, from 1.
    page: int
    #: How many fit on a page.
    limit: int
    #: Items in stock.
    items: List[Skin]


class OrderList(TypedDict):
    #: How many there are in all.
    total: int
    #: This page, from 1.
    page: int
    #: How many fit on a page.
    limit: int
    #: Orders, newest first.
    orders: List[Order]


class LinkList(TypedDict):
    #: How many there are in all.
    total: int
    #: This page, from 1.
    page: int
    #: How many fit on a page.
    limit: int
    #: Links, newest first.
    links: List[Link]


class TransactionList(TypedDict):
    #: How many there are in all.
    total: int
    #: This page, from 1.
    page: int
    #: How many fit on a page.
    limit: int
    #: Entries, newest first.
    transactions: List[Transaction]


class NetworkList(TypedDict):
    #: The usual minimum. Some networks have their own.
    min_amount_usd: str
    #: Networks, the cheapest first.
    networks: List[Network]


class Pricelist(TypedDict):
    #: Always USD.
    currency: str
    #: When any price or stock last changed.
    updated_at: Optional[str]
    #: Send it as since next time.
    next_since: str
    #: How many items are in this answer.
    count: int
    #: All items, or only the changed ones when since was sent.
    items: List[Item]
    #: Ids of items to take off sale.
    removed: List[str]
    #: Items that now have another id. Both ids work in orders, but prices come under the new one.
    moved: List[Moved]


class Error(TypedDict):
    #: What went wrong.
    error: ErrorBody


class _ErrorBodyMore(TypedDict, total=False):
    #: bad_fields: the key of each field and what is wrong with it. required: empty. too_long: more than 120 characters. not_in_list: not one of the options. bad_trade_link: not a Steam trade link. bad_steam_login: not a Steam login, for example an email or a profile link.
    fields: Dict[str, str]
    #: unknown_parameter: the name the method does not know.
    parameter: str
    #: rate_limited: wait this many seconds.
    retry_after: int
    #: price_above_max: the price now.
    unit_price_usd: str
    #: reference_used: the order that has this reference.
    order_number: int
    #: reference_used: the invoice that has this reference.
    deposit_id: str
    #: insufficient_funds: money on the balance.
    balance_usd: str
    #: insufficient_funds and key_limit: total of the order.
    total_usd: str
    #: key_limit: limit of the key.
    day_limit_usd: str
    #: key_limit: spent in the last 24 hours.
    spent_usd: str
    #: below_min: the least amount.
    min_amount_usd: str
    #: cancel_too_early and cancel_not_possible: when you can ask.
    available_from: str
    #: bad_webhook_url: what is wrong with the address. bad_url: not an address. https_only: not https on port 443 or has a login. private_host: the name leads to a private network. no_dns: the domain was not found.
    reason: str
    #: webhook_exists: the endpoint that already has this address.
    webhook_id: str


class ErrorBody(_ErrorBodyMore):
    #: Decide by this one.
    code: str
    #: Explanation for a person, the wording can change.
    message: str
    #: The same value is in the x-request-id header. Name it to support.
    request_id: str


class WebhookEndpoint(TypedDict):
    #: Id of the address.
    id: str
    #: Where we send the events.
    url: str
    #: Events this address takes. An empty list means every event, including the ones added later.
    events: List[str]
    #: false: the address is paused, nothing is sent to it.
    active: bool
    #: Order events carry delivery and customer_text. false for an address a teammate added, until the account owner turns the codes on.
    with_codes: bool
    #: When it was added.
    created_at: str
    #: When it was last changed.
    updated_at: str


class WebhookEndpointSecret(WebhookEndpoint):
    #: Signing secret. It is shown only in this answer.
    secret: str


class WebhookEndpointList(TypedDict):
    #: Every address of the account, newest first.
    webhooks: List[WebhookEndpoint]


class WebhookDelivery(TypedDict):
    #: Id of the delivery, the same as id in the body and in the X-TWS-Delivery header.
    id: str
    #: The address it goes to.
    webhook_id: str
    #: What happened.
    event: str
    #: pending: in the queue or between attempts. delivered: your server answered 2xx. failed: 10 attempts did not help or the address was paused.
    status: Literal["pending", "delivered", "failed"]
    #: How many times we tried.
    attempts: int
    #: HTTP code of the last answer of your server.
    response_code: Optional[int]
    #: Why the last attempt failed: HTTP 500, timeout (no answer in 10 seconds), connection failed, private_host, no_dns, https_only or webhook is off.
    error: Optional[str]
    #: When the event got into the queue.
    created_at: str
    #: When your server accepted it.
    delivered_at: Optional[str]
    #: When we try again. Only while the status is pending.
    next_attempt_at: Optional[str]
    #: The body we send, without the codes of the order.
    payload: WebhookEvent


class WebhookDeliveryList(TypedDict):
    #: How many there are in all.
    total: int
    #: This page, from 1.
    page: int
    #: How many fit on a page.
    limit: int
    #: Deliveries, newest first.
    deliveries: List[WebhookDelivery]


class Deleted(TypedDict):
    #: Id of what was deleted.
    id: str
    #: Always true.
    deleted: bool


class WebhookEvent(TypedDict):
    #: Id of the delivery. A repeat has the same one.
    id: str
    #: What happened.
    event: str
    #: When it happened.
    created_at: str
    #: The event is about a test order.
    test: bool
    #: Order for order events. The other events have their own object, see below.
    data: Dict[str, Any]


class DepositCredited(TypedDict):
    #: Network of the transfer.
    network: str
    #: Transaction hash.
    tx_hash: str
    #: Credited amount.
    amount_usd: str
    #: Withheld from it: the origin check and the top-up fee. 0.000 when nothing is withheld.
    fee_usd: str
    #: Balance after it.
    balance_usd: str
    #: Invoice the transfer paid. null if you sent money without a new invoice.
    deposit_id: Optional[str]


class AddressChanged(TypedDict):
    #: Networks where the address has changed.
    networks: List[str]
    #: Do not send money to it any more.
    old_address: str


class Ping(TypedDict):
    #: Text of the test.
    message: str


class BalanceLow(TypedDict):
    #: Balance now.
    balance_usd: str
    #: The amount you set in Settings.
    threshold_usd: str
