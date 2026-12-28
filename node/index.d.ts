// Generated from the description of the API. Version 1.0.0.
export interface Options {
  /** The key from your account, section API keys: twk_... or twk_test_... */
  apiKey: string;
  /** Another address of the API, for your own tests. */
  baseUrl?: string;
  /** How long to wait for one answer. 30 seconds by default. */
  timeoutMs?: number;
  /** How many times to repeat after a lost connection, 429 and 5xx. 4 by default, 0 switches repeats off. */
  retries?: number;
  /** If the API asks to wait longer than this, the error comes at once. 60 seconds by default. */
  maxWaitMs?: number;
  /** Your own fetch, for example through a proxy. */
  fetch?: typeof fetch;
}
export interface Call { signal?: AbortSignal }
export interface Balance {
  /** Money available for orders. */
  balance_usd: string;
  /** Always USD. */
  currency: string;
  /** Your discount in percent, 0 without one. The prices in the answers already include it. */
  discount_percent: number;
  /** Your account number, the one support asks for. */
  account: number;
  /** true with a test key. */
  test: boolean;
  /** The plan of the account. null when the account works without plans. */
  plan: Plan | null;
}
export interface Plan {
  /** trial: the trial at Max plan prices. active: a paid plan. none: no plan is paid, so the catalog, new orders and new links answer plan_required. */
  status: "trial" | "active" | "none";
  /** The paid plan. null in the trial and without a plan. */
  name: "start" | "pro" | "max" | null;
  /** When the trial or the paid period ends. null without a plan. */
  until: string | null;
  /** The plan that starts after until, if the balance covers its fee. null: renewal is off or no plan is chosen. */
  next: "start" | "pro" | "max" | null;
  /** What next will cost. Keep at least this much on the balance at until. null when next is null. */
  next_fee_usd: string | null;
}
export interface Product {
  /** Section and slug, for example top-ups/pubg-mobile. */
  id: string;
  /** Section, the first part of the id. */
  kind: string;
  /** Second part of the id. */
  slug: string;
  /** Name of the game, card or service. */
  name: string;
  /** Region codes that have items. */
  regions: string[];
  /** Items in the product. */
  items_count: number;
  /** Lowest price of an item in stock, your price. */
  min_price_usd: string | null;
  /** Highest price of an item in stock, your price. */
  max_price_usd: string | null;
  /** At least one item can be ordered now. */
  in_stock: boolean;
  /** Half of the orders of the last 14 days were completed within this time. null while there are fewer than 20 of them. */
  usual_delivery_seconds: number | null;
  /** How the customer activates a code. null for top-ups and where we do not know the steps. */
  redeem: Redeem | null;
  /** Picture address, WebP. */
  image: string | null;
  /** Page of the product on our site. */
  url: string;
  /** When the price range, stock or regions last changed. */
  updated_at: string;
}
export interface ProductWithItems extends Product {
  /** Every item of the product. */
  items: Item[];
}
export interface Redeem {
  /** Page where the code is entered. */
  url: string;
  /** Steps in English. */
  en: string;
  /** Steps in Russian. */
  ru: string;
}
export interface Item {
  /** Send it as item_id in an order. It never changes: if a supplier renames the item, the old id still works. */
  id: string;
  /** Product the item belongs to. */
  product_id: string;
  /** Name of the product. */
  product_name: string;
  /** Name of the item, for example 60 UC. */
  name: string;
  /** GLOBAL, a country code (US, TR) or a group of countries (EU, SEA, MENA). */
  region: string;
  /** Region in words. */
  region_name: string;
  /** Group inside the product: another server, currency or passes. */
  section: string | null;
  /** Your price for one piece. */
  price_usd: string;
  /** Can be ordered now. */
  in_stock: boolean;
  /** direct: to the player's account by ID. code: a code or a PIN. link: a link the customer opens. manual: a person does it, it can take hours. steam_trade: a trade offer in Steam. */
  delivery_type: "direct" | "code" | "link" | "manual" | "steam_trade" | (string & {});
  /** The least one order can take. */
  min_quantity: number;
  /** The most one order can take. */
  max_quantity: number;
  /** What to ask the customer. Empty for most codes. */
  fields: Field[];
  /** Condition to show before the sale, for example a closed region. */
  note: string | null;
  /** Amount on a gift card, null for other items. */
  face: Face | null;
}
export interface Skin extends Item {
  /** The same for one skin in every wear. */
  group: string;
  /** Exterior. null for items without one. */
  wear: "FN" | "MW" | "FT" | "WW" | "BS" | null;
  /** null for a regular item. */
  quality: "StatTrak" | "Souvenir" | (string & {}) | null;
}
export interface Field {
  /** Name of the value in fields of an order. */
  key: string;
  /** What to write next to the input. */
  label: string;
  /** select takes a value from the list. password: the supplier signs in to the player's account. */
  type: "text" | "select" | "password" | (string & {});
  /** Values of a select. */
  options?: Option[];
  /** A long list is kept here instead of options. No key is needed. */
  options_url?: string;
  /** How many values the long list has. */
  options_count?: number;
}
export interface Option {
  /** Send this one. */
  value: string;
  /** Show this one. */
  label: string;
}
export interface Face {
  /** Amount on the card. */
  amount: string;
  /** Its currency, for example TRY. */
  currency: string;
}
export interface Moved {
  /** The id you have saved. */
  from: string;
  /** The id that has its price and stock now. */
  to: string;
}
export interface Order {
  /** Our id of the order. */
  id: string;
  /** Short number, name it to support. Methods take it in place of the id. */
  number: number;
  /** processing, then completed or refunded. A completed order can still become refunded. */
  status: "processing" | "completed" | "refunded";
  /** The supplier gave no clear answer and a person is checking the order. */
  needs_review: boolean;
  /** trade_sent: the trade offer is waiting for the customer in Steam. */
  stage: "trade_sent" | (string & {}) | null;
  /** The order takes longer than usual. */
  delayed: boolean;
  /** Placed with a test key. */
  test: boolean;
  /** Your own order id. */
  reference: string | null;
  /** Customer link the order came from, see POST /links. */
  link_id: string | null;
  /** Item that was ordered. null if the item has been deleted from our database. */
  item_id: string | null;
  /** Section of the product. */
  kind: string;
  /** Product at the time of the order. */
  product_id: string;
  /** Its name at the time of the order. */
  product_name: string;
  /** Name of the item at the time of the order. */
  item_name: string;
  /** Region of the item. */
  region: string;
  /** How many were ordered. */
  quantity: number;
  /** Price of one piece. */
  unit_price_usd: string;
  /** Taken from the balance. */
  total_usd: string;
  /** Whom we deliver to: ID, server. null for codes. */
  target: string | null;
  /** How this order is delivered, the values are the same as in Item. */
  delivery_type: "direct" | "code" | "link" | "manual" | "steam_trade" | (string & {});
  /** Codes, links or account details of a completed order. null for top-ups, in lists and with a read-only key. */
  delivery: Code[] | null;
  /** How many were delivered and not paid back. */
  delivered_quantity: number;
  /** Ready message for the customer. null in the same places as delivery, for accounts and trades. */
  customer_text: CustomerText | null;
  /** How much of the total came back to the balance. */
  refunded_usd: string;
  /** Why the order was refunded. */
  error: string | null;
  /** The last claim on this order. */
  claim: Claim | null;
  /** Whether you can cancel. null when the order is closed or the trade is with the customer. */
  cancel: Cancel | null;
  /** When we took the order. */
  created_at: string;
  /** When it was delivered. */
  completed_at: string | null;
  /** When the whole amount came back. */
  refunded_at: string | null;
  /** A public page that confirms the order: the product, the quantity, the time and the first and last characters of the recipient, without the price and without your account. Give it to a marketplace that asks for proof of purchase. null until the order is completed, for a test order and after a full refund. */
  receipt_url: string | null;
}
/** One link is one order of one customer. */
export interface Link {
  /** Id of the link. */
  id: string;
  /** Id of the batch it was made in. */
  batch_id: string;
  /** The address to give to the customer. null with a read-only key, in webhooks and for an order from your shop on Digiseller or GGSel: its customer already has the page. */
  url: string | null;
  /** free: nobody has used it. waiting: the customer entered the details, but the order cannot go out yet, the reason is in waiting_for. used: the order is placed. cancelled: you switched it off. */
  status: "free" | "waiting" | "used" | "cancelled";
  /** Code of the error that stops the order, for example insufficient_funds or price_above_max. shop_down and shop_key: the marketplace does not confirm the payment. */
  waiting_for: string | null;
  /** How many pieces the customer gets. More than one only for an order from your shop on Digiseller or GGSel. */
  quantity: number;
  /** Item the link gives. null if the item has been deleted from our database. */
  item_id: string | null;
  /** Name of the product when the link was made. */
  product_name: string;
  /** Name of the item when the link was made. */
  item_name: string;
  /** Region of the item. */
  region: string;
  /** Price cap: a dearer order does not go out. */
  max_unit_price_usd: string;
  /** Your note, the customer does not see it. */
  note: string | null;
  /** Your own id of the batch. */
  reference: string | null;
  /** ID and server the customer entered. */
  target: string | null;
  /** Order placed by the link. If the order was refunded and the customer entered the details again, it is the new one. */
  order_id: string | null;
  /** Its number. */
  order_number: number | null;
  /** Its status. */
  order_status: "processing" | "completed" | "refunded" | null;
  /** When the link was made. */
  created_at: string;
  /** When the customer entered the details. */
  entered_at: string | null;
}
export interface LinkBatch {
  /** Id of the batch. */
  id: string;
  /** Number of the batch in the account. */
  number: number;
  /** Your own id of the batch. */
  reference: string | null;
  /** Made with a test key. */
  test: boolean;
  /** Links, as many as you asked for. */
  links: Link[];
}
/** One piece of what was ordered. */
export interface Code {
  /** The code. For delivery_type link it is the address, for an account its sign-in details in several lines. */
  value: string;
  /** PIN, if the card has it apart from the code. */
  pin: string | null;
  /** Serial number of the card. */
  serial: string | null;
  /** Expiry date as the supplier writes it. */
  expires: string | null;
}
export interface CustomerText {
  /** In English. */
  en: string;
  /** In Russian. */
  ru: string;
}
export interface Cancel {
  /** available: you can cancel now. later: wait until available_from. requested: we are finding out. declined: the supplier did not stop the order. */
  state: "available" | "later" | "requested" | "declined" | (string & {});
  /** From this time you can ask, or ask again. */
  available_from: string | null;
  /** When you asked. */
  requested_at: string | null;
  /** What the supplier said. */
  answer: string | null;
}
export interface Claim {
  /** Id of the claim. */
  id: string;
  /** open until support decides. */
  status: "open" | "replaced" | "refunded" | "declined";
  /** What you named in the request. */
  reason: "used" | "invalid" | "inactive" | "region" | "other" | "missing" | "partial" | "login" | (string & {});
  /** Codes the claim is about. null with a read-only key. */
  codes: Code[] | null;
  /** Codes given instead of them. */
  new_codes: Code[] | null;
  /** How much was paid back. */
  refunded_usd: string;
  /** Answer of support. */
  answer: string | null;
  /** Number of the support request, you can write there. */
  support_request: number | null;
  /** When the claim was opened. */
  created_at: string;
  /** When it was decided. */
  decided_at: string | null;
  /** How many pictures we could not read. Only in the answer to a new claim. */
  screenshots_rejected?: number;
}
export interface Transaction {
  /** Id of the entry. */
  id: string;
  /** deposit, order, refund, adjustment (made by support), withdrawal, plan (the monthly plan fee) or fee (withheld from a top-up). */
  type: "deposit" | "order" | "refund" | "adjustment" | "withdrawal" | "plan" | "fee" | (string & {});
  /** With a minus when money left the balance. */
  amount_usd: string;
  /** Balance after the entry. */
  balance_usd: string;
  /** Order it belongs to. */
  order_id: string | null;
  /** Number of that order. */
  order_number: number | null;
  /** Your own id of that order. */
  reference: string | null;
  /** Network of the top-up. */
  network: string | null;
  /** Transaction of the top-up. */
  tx_hash: string | null;
  /** When it happened. */
  created_at: string;
}
export interface Network {
  /** Send it as network in a new invoice. */
  id: string;
  /** Name of the network. */
  name: string;
  /** Token standard, for example TRC20. */
  standard: string;
  /** Always USDT. */
  token: string;
  /** Contract of the token we accept. */
  contract: string;
  /** How many confirmations we wait for. */
  confirmations: number;
  /** The least amount in this network. */
  min_amount_usd: string;
}
export interface Deposit {
  /** Id of the invoice. */
  id: string;
  /** Network to send in. */
  network: string;
  /** Always USDT. */
  token: string;
  /** Your permanent address in this network. */
  address: string;
  /** Amount you named. Another amount is credited too. null for an invoice from the site without one. */
  amount_usd: string | null;
  /** Your own id. */
  reference: string | null;
  /** open, then paid or expired. canceled: the address is no longer in use. */
  status: "open" | "paid" | "expired" | "canceled";
  /** When the invoice closes. The address stays yours. */
  expires_at: string;
  /** When it was created. */
  created_at: string;
  /** Transfers that came to the address. */
  transfers: Transfer[];
}
export interface Transfer {
  /** Network it came in. */
  network: string;
  /** Transaction hash. */
  tx_hash: string;
  /** Amount in USDT. */
  amount_usd: string;
  /** below_minimum waits for the next transfer to make up the minimum. in_review is checked by a person. */
  status: "confirming" | "credited" | "below_minimum" | "in_review" | (string & {});
  /** Confirmations so far. */
  confirmations: number;
  /** How many are needed. */
  confirmations_required: number;
}
export interface TransferSearch {
  /** pending: the network has not taken the transaction into a block yet. not_credited: we have looked at the transfer and did not credit it, write to support. */
  status: "pending" | "confirming" | "credited" | "below_minimum" | "in_review" | "not_credited" | (string & {});
  /** Hash from the request. */
  tx_hash: string;
  /** null while pending. */
  network: string | null;
  /** null while pending. */
  amount_usd: string | null;
  /** null while pending. */
  confirmations: number | null;
  /** null while pending. */
  confirmations_required: number | null;
}
export interface PlayerCheck {
  /** wrong_region: the player exists, but the item is for another region. unsupported: this game cannot be checked. unavailable: no answer right now. */
  status: "found" | "not_found" | "wrong_region" | "unsupported" | "unavailable" | (string & {});
  /** Player's name. */
  name: string | null;
  /** Player's region, if the game tells it. */
  region: string | null;
}
export interface StatusPart {
  /** site, orders, webhooks, prices or network:<id>. */
  id: string;
  /** Name in English. */
  name: string;
  /** The same values as the overall status. */
  status: "ok" | "slow" | "down" | "off" | (string & {});
  /** Short code of the reason. */
  note: string | null;
  /** Since when it is so. */
  since: string;
  /** When a network was last read or prices were last updated. */
  last_read_at: string | null;
  /** Share of time without failures over 30 days, in percent. */
  uptime_30d: number | null;
}
export interface Status {
  /** The worst state among the parts. unknown: there have been no checks for five minutes. */
  status: "ok" | "slow" | "down" | "off" | "unknown" | (string & {});
  /** When the parts were last checked. */
  checked_at: string | null;
  /** Site, orders, webhooks, prices and every network. */
  parts: StatusPart[];
}
export interface Rates {
  /** Always USD. */
  base: string;
  /** Day of the rates. null if we have none. */
  date: string | null;
  /** Currency code and how much of it one dollar costs. */
  rates: Record<string, string>;
}
export interface ProductList {
  /** How many there are in all. */
  total: number;
  /** This page, from 1. */
  page: number;
  /** How many fit on a page. */
  limit: number;
  /** Products, the most ordered first. */
  products: Product[];
}
export interface SkinList {
  /** How many there are in all. */
  total: number;
  /** This page, from 1. */
  page: number;
  /** How many fit on a page. */
  limit: number;
  /** Items in stock. */
  items: Skin[];
}
export interface OrderList {
  /** How many there are in all. */
  total: number;
  /** This page, from 1. */
  page: number;
  /** How many fit on a page. */
  limit: number;
  /** Orders, newest first. */
  orders: Order[];
}
export interface LinkList {
  /** How many there are in all. */
  total: number;
  /** This page, from 1. */
  page: number;
  /** How many fit on a page. */
  limit: number;
  /** Links, newest first. */
  links: Link[];
}
export interface TransactionList {
  /** How many there are in all. */
  total: number;
  /** This page, from 1. */
  page: number;
  /** How many fit on a page. */
  limit: number;
  /** Entries, newest first. */
  transactions: Transaction[];
}
export interface NetworkList {
  /** The usual minimum. Some networks have their own. */
  min_amount_usd: string;
  /** Networks, the cheapest first. */
  networks: Network[];
}
export interface Pricelist {
  /** Always USD. */
  currency: string;
  /** When any price or stock last changed. */
  updated_at: string | null;
  /** Send it as since next time. */
  next_since: string;
  /** How many items are in this answer. */
  count: number;
  /** All items, or only the changed ones when since was sent. */
  items: Item[];
  /** Ids of items to take off sale. */
  removed: string[];
  /** Items that now have another id. Both ids work in orders, but prices come under the new one. */
  moved: Moved[];
}
/** Some codes add their own values, the list of codes says which. */
export interface ErrorBody {
  /** Decide by this one. */
  code: string;
  /** Explanation for a person, the wording can change. */
  message: string;
  /** The same value is in the x-request-id header. Name it to support. */
  request_id: string;
  /** bad_fields: the key of each field and what is wrong with it. required: empty. too_long: more than 120 characters. not_in_list: not one of the options. bad_trade_link: not a Steam trade link. bad_steam_login: not a Steam login, for example an email or a profile link. */
  fields?: Record<string, string>;
  /** unknown_parameter: the name the method does not know. */
  parameter?: string;
  /** rate_limited: wait this many seconds. */
  retry_after?: number;
  /** price_above_max: the price now. */
  unit_price_usd?: string;
  /** reference_used: the order that has this reference. */
  order_number?: number;
  /** reference_used: the invoice that has this reference. */
  deposit_id?: string;
  /** insufficient_funds: money on the balance. */
  balance_usd?: string;
  /** insufficient_funds and key_limit: total of the order. */
  total_usd?: string;
  /** key_limit: limit of the key. */
  day_limit_usd?: string;
  /** key_limit: spent in the last 24 hours. */
  spent_usd?: string;
  /** below_min: the least amount. */
  min_amount_usd?: string;
  /** cancel_too_early and cancel_not_possible: when you can ask. */
  available_from?: string;
  /** bad_webhook_url: what is wrong with the address. bad_url: not an address. https_only: not https on port 443 or has a login. private_host: the name leads to a private network. no_dns: the domain was not found. */
  reason?: string;
  /** webhook_exists: the endpoint that already has this address. */
  webhook_id?: string;
}
export interface WebhookEndpoint {
  /** Id of the address. */
  id: string;
  /** Where we send the events. */
  url: string;
  /** Events this address takes. An empty list means every event, including the ones added later. */
  events: string[];
  /** false: the address is paused, nothing is sent to it. */
  active: boolean;
  /** Order events carry delivery and customer_text. false for an address a teammate added, until the account owner turns the codes on. */
  with_codes: boolean;
  /** When it was added. */
  created_at: string;
  /** When it was last changed. */
  updated_at: string;
}
export interface WebhookEndpointSecret extends WebhookEndpoint {
  /** Signing secret. It is shown only in this answer. */
  secret: string;
}
export interface WebhookEndpointList {
  /** Every address of the account, newest first. */
  webhooks: WebhookEndpoint[];
}
export interface WebhookDelivery {
  /** Id of the delivery, the same as id in the body and in the X-TWS-Delivery header. */
  id: string;
  /** The address it goes to. */
  webhook_id: string;
  /** What happened. */
  event: "order.completed" | "order.refunded" | "order.review" | "order.delayed" | "order.cancel_declined" | "order.trade_sent" | "order.claim_decided" | "link.waiting" | "deposit.credited" | "deposit.address_changed" | "balance.low" | "ping" | (string & {});
  /** pending: in the queue or between attempts. delivered: your server answered 2xx. failed: 10 attempts did not help or the address was paused. */
  status: "pending" | "delivered" | "failed";
  /** How many times we tried. */
  attempts: number;
  /** HTTP code of the last answer of your server. */
  response_code: number | null;
  /** Why the last attempt failed: HTTP 500, timeout (no answer in 10 seconds), connection failed, private_host, no_dns, https_only or webhook is off. */
  error: string | null;
  /** When the event got into the queue. */
  created_at: string;
  /** When your server accepted it. */
  delivered_at: string | null;
  /** When we try again. Only while the status is pending. */
  next_attempt_at: string | null;
  /** The body we send, without the codes of the order. */
  payload: WebhookEvent;
}
export interface WebhookDeliveryList {
  /** How many there are in all. */
  total: number;
  /** This page, from 1. */
  page: number;
  /** How many fit on a page. */
  limit: number;
  /** Deliveries, newest first. */
  deliveries: WebhookDelivery[];
}
export interface Deleted {
  /** Id of what was deleted. */
  id: string;
  /** Always true. */
  deleted: boolean;
}
export interface DepositCredited {
  /** Network of the transfer. */
  network: string;
  /** Transaction hash. */
  tx_hash: string;
  /** Credited amount. */
  amount_usd: string;
  /** Withheld from it: the origin check and the top-up fee. 0.000 when nothing is withheld. */
  fee_usd: string;
  /** Balance after it. */
  balance_usd: string;
  /** Invoice the transfer paid. null if you sent money without a new invoice. */
  deposit_id: string | null;
}
export interface AddressChanged {
  /** Networks where the address has changed. */
  networks: string[];
  /** Do not send money to it any more. */
  old_address: string;
}
export interface Ping {
  /** Text of the test. */
  message: string;
}
export interface BalanceLow {
  /** Balance now. */
  balance_usd: string;
  /** The amount you set in Settings. */
  threshold_usd: string;
}
/** Id of the delivery, the time, and data that depends on the event. A repeat has the same id. New events may appear: answer 2xx to them. */
export type WebhookEvent = { id: string; created_at: string; test: boolean } & (
  | { event: "order.completed"; data: Order }
  | { event: "order.refunded"; data: Order }
  | { event: "order.review"; data: Order }
  | { event: "order.delayed"; data: Order }
  | { event: "order.cancel_declined"; data: Order }
  | { event: "order.trade_sent"; data: Order }
  | { event: "order.claim_decided"; data: Order }
  | { event: "link.waiting"; data: Link }
  | { event: "deposit.credited"; data: DepositCredited }
  | { event: "deposit.address_changed"; data: AddressChanged }
  | { event: "balance.low"; data: BalanceLow }
  | { event: "ping"; data: Ping }
);
export class TopupWholesaleError extends Error {
  /** out_of_stock, price_above_max and so on, "connection" without an answer, "bad_signature" from verifyWebhook. */
  code: string;
  /** HTTP status, 0 when there was no answer. */
  status: number;
  /** Name it to support. */
  requestId: string | null;
  details: Partial<ErrorBody>;
}
export class TopupWholesale {
  constructor(options: Options);
  /** The money available for orders right now. */
  balance(call?: Call): Promise<Balance>;
  /** All items in one response, several megabytes. Load it once, then ask every few minutes only for what has changed: send next_since from the last response as since. The answer then holds the new and changed items, removed holds the ids to take off sale, and moved holds the pairs of ids for items that a supplier has moved to another record. Both ids work in orders. The same item may come twice in a row, just write it over. If your discount has changed since that mark, every price is different, so all items come back in items. */
  pricelist(params?: {
    /** Section, the first part of a product id: top-ups, gift-cards, subscriptions, game-keys or steam-gifts. */
    kind?: "top-ups" | "gift-cards" | "subscriptions" | "game-keys" | "steam-gifts" | "accounts";
    /** next_since from the previous response. Without it the whole list comes. */
    since?: string | Date;
    /** Language of regions, field labels and notes: en or ru. en by default. */
    lang?: "en" | "ru";
  }, call?: Call): Promise<Pricelist>;
  /** How much of each currency one US dollar costs at central bank rates, renewed four times a day. With them you get the price of a card against its face value: price_usd × rate ÷ face.amount. A currency without a fresh rate is left out. Order prices do not depend on these rates. */
  rates(call?: Call): Promise<Rates>;
  /** No key is needed. What works right now: the site, orders, webhooks, prices and every USDT network. Status ok, slow (works with a delay), down or off (paused by us); the overall status takes the worst of them and becomes unknown when there have been no checks for five minutes. note explains the reason: part or all of the suppliers do not answer, job (a failure on our side), off (new orders are closed), test. last_read_at is when a network or the prices were last read, uptime_30d is the share of time without failures. Renewed once a minute. */
  status(call?: Call): Promise<Status>;
  /** Networks that accept USDT now, cheapest first, and the minimum amount in each. */
  networks(call?: Call): Promise<NetworkList>;
  readonly products: {
    /** Games, cards and services without their items. Use it to build your catalog tree. */
    list(params?: {
      /** Section, the first part of a product id: top-ups, gift-cards, subscriptions, game-keys or steam-gifts. */
      kind?: "top-ups" | "gift-cards" | "subscriptions" | "game-keys" | "steam-gifts" | "accounts";
      /** Search by name. */
      q?: string;
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 200. 100 by default. */
      limit?: number;
    }, call?: Call): Promise<ProductList>;
    /** The same list row by row: the next pages are asked for as you go. */
    all(params?: {
      /** Section, the first part of a product id: top-ups, gift-cards, subscriptions, game-keys or steam-gifts. */
      kind?: "top-ups" | "gift-cards" | "subscriptions" | "game-keys" | "steam-gifts" | "accounts";
      /** Search by name. */
      q?: string;
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 200. 100 by default. */
      limit?: number;
    }, call?: Call): AsyncGenerator<Product, void, undefined>;
    /** One product and every item in it: id, price, stock and the fields to send with an order. A field of type select takes a value from options, a long list opens by options_url. A field of type password means the supplier signs in to the player account. */
    get(kind: string, slug: string, params?: {
      /** Only items of this region: US, TR, EU, GLOBAL. */
      region?: string;
      /** Language of regions, field labels and notes: en or ru. en by default. */
      lang?: "en" | "ru";
    }, call?: Call): Promise<ProductWithItems>;
  };
  readonly items: {
    /** Current price and stock of a single item. An old id works too: the answer then has the id that replaced it. */
    get(id: string, params?: {
      /** Language of regions, field labels and notes: en or ru. en by default. */
      lang?: "en" | "ru";
    }, call?: Call): Promise<Item>;
  };
  readonly skins: {
    /** Weapon skins, knives, stickers and other CS2 items. There are more than 36,000 of them, so they are not in /pricelist. Order one with POST /orders: item_id and the field trade_link, the customer's Steam trade link. While the customer has not accepted the trade, the order has stage trade_sent. */
    list(params?: {
      /** Words from the item name, for example ak47 redline. */
      q?: string;
      /** rifles, snipers, knives, gloves, pistols, smgs, shotguns, machineguns, agents, stickers, slabs, charms, cases or other. */
      type?: "rifles" | "snipers" | "knives" | "gloves" | "pistols" | "smgs" | "shotguns" | "machineguns" | "agents" | "stickers" | "slabs" | "charms" | "cases" | "other";
      /** FN, MW, FT, WW or BS. */
      wear?: "FN" | "MW" | "FT" | "WW" | "BS";
      /** StatTrak or Souvenir. */
      quality?: "StatTrak" | "Souvenir";
      /** price for the cheapest first. name by default. */
      sort?: "name" | "price";
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 1000. 200 by default. */
      limit?: number;
      /** Language of regions, field labels and notes: en or ru. en by default. */
      lang?: "en" | "ru";
    }, call?: Call): Promise<SkinList>;
    /** The same list row by row: the next pages are asked for as you go. */
    all(params?: {
      /** Words from the item name, for example ak47 redline. */
      q?: string;
      /** rifles, snipers, knives, gloves, pistols, smgs, shotguns, machineguns, agents, stickers, slabs, charms, cases or other. */
      type?: "rifles" | "snipers" | "knives" | "gloves" | "pistols" | "smgs" | "shotguns" | "machineguns" | "agents" | "stickers" | "slabs" | "charms" | "cases" | "other";
      /** FN, MW, FT, WW or BS. */
      wear?: "FN" | "MW" | "FT" | "WW" | "BS";
      /** StatTrak or Souvenir. */
      quality?: "StatTrak" | "Souvenir";
      /** price for the cheapest first. name by default. */
      sort?: "name" | "price";
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 1000. 200 by default. */
      limit?: number;
      /** Language of regions, field labels and notes: en or ru. en by default. */
      lang?: "en" | "ru";
    }, call?: Call): AsyncGenerator<Skin, void, undefined>;
  };
  readonly players: {
    /** Returns the player's name by ID and server, so the customer can confirm the account before paying: a top-up sent to a wrong but existing ID cannot be taken back. Status found, not_found, wrong_region, unsupported (the game cannot be checked) or unavailable (no answer right now). Up to 40 checks a minute. With a test key an ID that starts with 0000 answers not_found and one that starts with 9999 answers unavailable, and the supplier is not asked. */
    check(params: {
      /** Item id from the catalog. */
      item_id: string;
      /** The same values as in the order. */
      fields: Record<string, string>;
    }, call?: Call): Promise<PlayerCheck>;
  };
  readonly orders: {
    /** Takes the total from the balance and sends the order to a supplier. The answer comes at once with the status processing. The result arrives by webhook or through GET /orders/{id}. A second request with the same reference returns the first order and charges nothing. The same reference with another item, quantity or player is refused with reference_used. */
    create(params: {
      /** Item id from the catalog. */
      item_id: string;
      /** Your own order id, 1 to 64 characters: letters, digits and . _ : -. It is unique in your account: if you have several stores, add a mark of the store to the number, for example eu-58213 */
      reference: string;
      /** Values for the item fields, by key. Codes and keys usually need none. */
      fields?: Record<string, string>;
      /** From min_quantity to max_quantity. 1 by default. */
      quantity?: number;
      /** Price cap per item, a string or a number. If the price is higher, the order is not created. */
      max_unit_price_usd?: string | number;
    }, call?: Call): Promise<Order>;
    /** By our id, by number or by your own reference. The last one helps when the connection broke before you got our answer: not_found means the order was not created and you can send it again. For codes and links, delivery holds the list once the status is completed: the code itself is in value, a PIN and a serial number are apart from it. customer_text is a ready message for your customer in English and Russian: the item, the code and the steps to activate it. It does not name us or your price. Codes that were paid back are no longer in delivery, a replaced code is already the new one. */
    get(id: string | number, call?: Call): Promise<Order>;
    /** Asks for the order every everyMs (3 seconds) until it is completed or refunded. After timeoutMs (3 minutes) returns it as it is, still processing: do not refund your customer yet. */
    wait(id: string | number, options?: { timeoutMs?: number; everyMs?: number; signal?: AbortSignal }): Promise<Order>;
    /** Newest first. The list never includes codes: they are in GET /orders/{id}. */
    list(params?: {
      /** Orders created at this moment or later: 2026-12-01 or 2026-12-01T00:00:00Z. */
      created_from?: string | Date;
      /** Orders created before this moment. */
      created_to?: string | Date;
      /** Orders that have changed at this moment or later. Use it to catch up after your server was down. An order in progress may come although you see nothing new in it. */
      updated_from?: string | Date;
      /** Only the order with this id of yours. */
      reference?: string;
      /** processing, completed or refunded. */
      status?: "processing" | "completed" | "refunded";
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 100. 50 by default. */
      limit?: number;
    }, call?: Call): Promise<OrderList>;
    /** The same list row by row: the next pages are asked for as you go. */
    all(params?: {
      /** Orders created at this moment or later: 2026-12-01 or 2026-12-01T00:00:00Z. */
      created_from?: string | Date;
      /** Orders created before this moment. */
      created_to?: string | Date;
      /** Orders that have changed at this moment or later. Use it to catch up after your server was down. An order in progress may come although you see nothing new in it. */
      updated_from?: string | Date;
      /** Only the order with this id of yours. */
      reference?: string;
      /** processing, completed or refunded. */
      status?: "processing" | "completed" | "refunded";
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 100. 50 by default. */
      limit?: number;
    }, call?: Call): AsyncGenerator<Order, void, undefined>;
    /** Works while the order is not completed. If no supplier has started it, the money returns at once. If a supplier is working on it, you can cancel from the time in cancel.available_from: half an hour after the order, or later for items that usually take longer. Then we find out if the supplier can stop the order: cancel.state becomes requested, and the item may still arrive, so do not return the money to your customer yet. The end is order.refunded, order.completed or order.cancel_declined, the last one has the reason in cancel.answer. When the customer already has the trade offer, cancel is null and the order cannot be cancelled. A repeated request changes nothing. */
    cancel(id: string | number, call?: Call): Promise<Order>;
    /** For a completed order when a code or a link does not work, a top-up did not arrive or an account does not open. We accept it for 7 days after delivery, for accounts 24 hours. Support checks it with the supplier and replaces the item, returns the money or declines. The answer comes with the order.claim_decided webhook and in the claim object of GET /orders/{id}. A repeated request returns the open claim. Support may decide on some of the codes first: the rest stay open as a claim with a new id in the same support request. A test key gets the decision at once: used, inactive, partial and login are replaced, invalid and missing are refunded, the rest are declined. */
    claim(id: string | number, params: {
      /** Codes: used, invalid, inactive, region, other. Links: invalid, used, region, other. Top-ups: missing, partial, other. Accounts: login, other. */
      reason: string;
      /** The codes that do not work: value of each one from delivery. Not needed when the order has one code. */
      codes?: string[];
      /** When the customer tried the code, ISO 8601. */
      tried_at?: string | Date;
      /** Anything else the supplier should know, up to 2,000 characters. */
      message?: string;
      /** Up to 3 pictures of the error in base64: JPG, PNG or WebP, 9 MB for the whole request. Suppliers usually ask for one. */
      screenshots?: string[];
    }, call?: Call): Promise<Claim>;
  };
  readonly links: {
    /** A link for a customer who enters the player ID on our page or takes a code there. Give it out through the automatic delivery of a marketplace: you do not have to ask for the ID in chat. The page does not name us or your price and has no other links. The money leaves the balance only when the customer has confirmed the details, and not above max_unit_price_usd. If the balance is short, the price is above the cap or the item is out of stock at that moment, the customer sees that the order is waiting, you get the link.waiting webhook, and we try again for 24 hours. The result comes with the usual order webhooks, the order has link_id. Quantity is always one piece per link. A second request with the same reference returns the same links. */
    create(params: {
      /** Item id from the catalog. */
      item_id: string;
      /** How many links, from 1 to 500. 1 by default. */
      count?: number;
      /** Price cap for one piece, a string or a number. The link may be used in a month, when the price is different. */
      max_unit_price_usd: string | number;
      /** Your own id of the batch, 1 to 64 characters: letters, digits and . _ : - */
      reference: string;
      /** Your note, up to 200 characters. It goes to the orders too, the customer does not see it. */
      note?: string;
    }, call?: Call): Promise<LinkBatch>;
    /** Newest first. Ask for status free with your reference to see how many links of a batch are left. Orders from your shops on Digiseller and GGSel are not listed here: every one of their links already belongs to a customer who has paid. */
    list(params?: {
      /** free, waiting, used or cancelled. */
      status?: "free" | "waiting" | "used" | "cancelled";
      /** Only the batch with this id of yours. */
      reference?: string;
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 500. 100 by default. */
      limit?: number;
    }, call?: Call): Promise<LinkList>;
    /** The same list row by row: the next pages are asked for as you go. */
    all(params?: {
      /** free, waiting, used or cancelled. */
      status?: "free" | "waiting" | "used" | "cancelled";
      /** Only the batch with this id of yours. */
      reference?: string;
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 500. 100 by default. */
      limit?: number;
    }, call?: Call): AsyncGenerator<Link, void, undefined>;
    /** The order of a used link is in order_id: its codes are in GET /orders/{id}. */
    get(id: string, call?: Call): Promise<Link>;
    /** Do it before you return the money to the customer. An unused link and a waiting one can be cancelled. A used one only if its order was refunded: until then the customer may enter the details again, up to 3 times within 24 hours. A repeated request changes nothing. */
    cancel(id: string, call?: Call): Promise<Link>;
  };
  readonly webhooks: {
    /** The addresses we send events to. The signing secret is not here: it is shown once, when the address is added or the secret is replaced. */
    list(call?: Call): Promise<WebhookEndpointList>;
    /** Up to 5 addresses on an account. The answer has the signing secret, keep it: we do not show it again. A new address added with a live key is reported to the account owner by email and in Telegram. Addresses, their secrets and switches take up to 60 changes an hour. */
    create(params: {
      /** Public https address, port 443, without a login and password. */
      url: string;
      /** Events to send. Without it, or with an empty list, every event comes, including the ones we add later. */
      events?: string[];
      /** false: order.completed and order.claim_decided arrive without delivery and customer_text, the codes are then read with GET /orders/{id}. true by default. */
      with_codes?: boolean;
    }, call?: Call): Promise<WebhookEndpointSecret>;
    /** One address with its events and switches. */
    get(id: string, call?: Call): Promise<WebhookEndpoint>;
    /** Send only what changes. With active false we stop sending: events are not kept for a paused address, read what you missed with GET /orders?updated_from. */
    update(id: string, params?: {
      /** New address. The secret stays the same. */
      url?: string;
      /** New list of events instead of the old one. An empty list means every event. */
      events?: string[];
      /** false pauses the address, true turns it on again. */
      active?: boolean;
      /** Whether order events carry the codes. */
      with_codes?: boolean;
    }, call?: Call): Promise<WebhookEndpoint>;
    /** The address and its delivery log are removed, what was in the queue for it is not sent. */
    delete(id: string, call?: Call): Promise<Deleted>;
    /** The old secret stops working at once. Each attempt is signed when it is sent, so the events that fail the check on your side in the meantime come again with the new secret: we retry for about a day. */
    replaceSecret(id: string, call?: Call): Promise<WebhookEndpointSecret>;
    /** Puts the event ping in the queue of this address, signed like any other. See how it went in GET /webhooks/deliveries. Up to 10 tests an hour. */
    test(id: string, call?: Call): Promise<WebhookDelivery>;
    /** Every event we sent or are sending, newest first, with the number of attempts and the answer of your server. payload is the body without the codes: they are added when the event is sent. We keep the log for 30 days. */
    deliveries(params?: {
      /** Only this address. */
      webhook_id?: string;
      /** pending, delivered or failed. */
      status?: "pending" | "delivered" | "failed";
      /** Only this event, for example order.completed. */
      event?: string;
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 100. 50 by default. */
      limit?: number;
    }, call?: Call): Promise<WebhookDeliveryList>;
    /** The same list row by row: the next pages are asked for as you go. */
    allDeliveries(params?: {
      /** Only this address. */
      webhook_id?: string;
      /** pending, delivered or failed. */
      status?: "pending" | "delivered" | "failed";
      /** Only this event, for example order.completed. */
      event?: string;
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 100. 50 by default. */
      limit?: number;
    }, call?: Call): AsyncGenerator<WebhookDelivery, void, undefined>;
    /** For a delivered or failed event: a new delivery with the same data and its own id goes to the same address, the old entry stays as it was. Up to 60 repeats an hour. */
    retry(id: string, call?: Call): Promise<WebhookDelivery>;
  };
  readonly deposits: {
    /** Returns the address to send USDT to. The address is permanent: later transfers to it are credited without a new invoice. If we ever have to change it, the deposit.address_changed webhook tells you. */
    create(params: {
      /** Network id from GET /networks. */
      network: string;
      /** Amount in USDT, a string or a number. */
      amount_usd: string | number;
      /** Your own id, up to 64 characters. A repeat with it returns the same invoice. */
      reference?: string;
    }, call?: Call): Promise<Deposit>;
    /** Status open, paid, expired or canceled, and every transfer we have seen with its confirmations. An expired invoice does no harm: the address is still yours. Canceled means the address is no longer in use, do not send money to it and create a new invoice with a new reference. A transfer is confirming, credited, in_review or below_minimum: the last one waits until later transfers to the same address bring the total to the minimum. */
    get(id: string, call?: Call): Promise<Deposit>;
    /** For a transfer that was sent but is not in the balance yet. We look for it in every network we accept; if it went to your address, it is credited in the usual way. Up to 10 searches in 10 minutes. */
    claim(params: {
      /** Transaction hash from the wallet or an explorer. */
      tx_hash: string;
    }, call?: Call): Promise<TransferSearch>;
  };
  readonly transactions: {
    /** Every change of the balance, newest first: top-ups, orders, refunds. Each entry has the balance after it, so the sums can be checked against your books. */
    list(params?: {
      /** deposit, order, refund, adjustment, withdrawal, plan or fee. */
      type?: "deposit" | "order" | "refund" | "adjustment" | "withdrawal" | "plan" | "fee";
      /** Entries from this moment: 2026-12-01 or 2026-12-01T00:00:00Z. */
      created_from?: string | Date;
      /** Entries before this moment. */
      created_to?: string | Date;
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 200. 100 by default. */
      limit?: number;
    }, call?: Call): Promise<TransactionList>;
    /** The same list row by row: the next pages are asked for as you go. */
    all(params?: {
      /** deposit, order, refund, adjustment, withdrawal, plan or fee. */
      type?: "deposit" | "order" | "refund" | "adjustment" | "withdrawal" | "plan" | "fee";
      /** Entries from this moment: 2026-12-01 or 2026-12-01T00:00:00Z. */
      created_from?: string | Date;
      /** Entries before this moment. */
      created_to?: string | Date;
      /** Page number, from 1. */
      page?: number;
      /** Per page, up to 200. 100 by default. */
      limit?: number;
    }, call?: Call): AsyncGenerator<Transaction, void, undefined>;
  };
}
/** Checks the signature of a webhook and returns the event. body is the raw request body, before JSON.parse. */
export function verifyWebhook(input: { body: string | Uint8Array; headers: Headers | Record<string, string | string[] | undefined>; secret: string; toleranceSec?: number }): Promise<WebhookEvent>;
export const VERSION: string;
