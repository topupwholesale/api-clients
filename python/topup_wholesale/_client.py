# Generated from the description of the API. Version 1.0.0.
# mypy: disable-error-code="no-any-return"
from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any, AsyncIterator, Dict, Iterator, List, Literal, Optional, Union

from ._core import BASE, _Http, _part
from .types import *  # noqa: F401,F403


class Products:
    def __init__(self, http: _Http) -> None:
        self._http = http

    def list(self, *, kind: Optional[Literal["top-ups", "gift-cards", "subscriptions", "game-keys", "steam-gifts", "accounts"]] = None, q: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> ProductList:
        """Games, cards and services without their items. Use it to build your catalog tree."""
        return self._http.call("GET", "/products", query={"kind": kind, "q": q, "page": page, "limit": limit}, safe=True)

    def all(self, *, kind: Optional[Literal["top-ups", "gift-cards", "subscriptions", "game-keys", "steam-gifts", "accounts"]] = None, q: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> Iterator[Product]:
        """The same list row by row: the next pages are asked for as you go."""
        return self._http.pages("/products", "products", 200, {"kind": kind, "q": q, "page": page, "limit": limit})

    def get(self, kind: str, slug: str, *, region: Optional[str] = None, lang: Optional[Literal["en", "ru"]] = None) -> ProductWithItems:
        """One product and every item in it: id, price, stock and the fields to send with an order. A field of type select takes a value from options, a long list opens by options_url. A field of type password means the supplier signs in to the player account."""
        return self._http.call("GET", f"/products/{_part(kind)}/{_part(slug)}", query={"region": region, "lang": lang}, safe=True)


class Items:
    def __init__(self, http: _Http) -> None:
        self._http = http

    def get(self, id: str, *, lang: Optional[Literal["en", "ru"]] = None) -> Item:
        """Current price and stock of a single item. An old id works too: the answer then has the id that replaced it."""
        return self._http.call("GET", f"/items/{_part(id)}", query={"lang": lang}, safe=True)


class Skins:
    def __init__(self, http: _Http) -> None:
        self._http = http

    def list(self, *, q: Optional[str] = None, type: Optional[Literal["rifles", "snipers", "knives", "gloves", "pistols", "smgs", "shotguns", "machineguns", "agents", "stickers", "slabs", "charms", "cases", "other"]] = None, wear: Optional[Literal["FN", "MW", "FT", "WW", "BS"]] = None, quality: Optional[Literal["StatTrak", "Souvenir"]] = None, sort: Optional[Literal["name", "price"]] = None, page: Optional[int] = None, limit: Optional[int] = None, lang: Optional[Literal["en", "ru"]] = None) -> SkinList:
        """Weapon skins, knives, stickers and other CS2 items. There are more than 36,000 of them, so they are not in /pricelist. Order one with POST /orders: item_id and the field trade_link, the customer's Steam trade link. While the customer has not accepted the trade, the order has stage trade_sent."""
        return self._http.call("GET", "/skins", query={"q": q, "type": type, "wear": wear, "quality": quality, "sort": sort, "page": page, "limit": limit, "lang": lang}, safe=True)

    def all(self, *, q: Optional[str] = None, type: Optional[Literal["rifles", "snipers", "knives", "gloves", "pistols", "smgs", "shotguns", "machineguns", "agents", "stickers", "slabs", "charms", "cases", "other"]] = None, wear: Optional[Literal["FN", "MW", "FT", "WW", "BS"]] = None, quality: Optional[Literal["StatTrak", "Souvenir"]] = None, sort: Optional[Literal["name", "price"]] = None, page: Optional[int] = None, limit: Optional[int] = None, lang: Optional[Literal["en", "ru"]] = None) -> Iterator[Skin]:
        """The same list row by row: the next pages are asked for as you go."""
        return self._http.pages("/skins", "items", 1000, {"q": q, "type": type, "wear": wear, "quality": quality, "sort": sort, "page": page, "limit": limit, "lang": lang})


class Players:
    def __init__(self, http: _Http) -> None:
        self._http = http

    def check(self, *, item_id: str, fields: Dict[str, Any]) -> PlayerCheck:
        """Returns the player's name by ID and server, so the customer can confirm the account before paying: a top-up sent to a wrong but existing ID cannot be taken back. Status found, not_found, wrong_region, unsupported (the game cannot be checked) or unavailable (no answer right now). Up to 40 checks a minute. With a test key an ID that starts with 0000 answers not_found and one that starts with 9999 answers unavailable, and the supplier is not asked."""
        return self._http.call("POST", "/players/check", body={"item_id": item_id, "fields": fields}, safe=True)


class Orders:
    def __init__(self, http: _Http) -> None:
        self._http = http

    def create(self, *, item_id: str, reference: str, fields: Optional[Dict[str, Any]] = None, quantity: Optional[int] = None, max_unit_price_usd: Optional[Union[str, int, float]] = None) -> Order:
        """Takes the total from the balance and sends the order to a supplier. The answer comes at once with the status processing. The result arrives by webhook or through GET /orders/{id}. A second request with the same reference returns the first order and charges nothing. The same reference with another item, quantity or player is refused with reference_used."""
        return self._http.call("POST", "/orders", body={"item_id": item_id, "reference": reference, "fields": fields, "quantity": quantity, "max_unit_price_usd": max_unit_price_usd}, safe=True)

    def get(self, id: Union[str, int]) -> Order:
        """By our id, by number or by your own reference. The last one helps when the connection broke before you got our answer: not_found means the order was not created and you can send it again. For codes and links, delivery holds the list once the status is completed: the code itself is in value, a PIN and a serial number are apart from it. customer_text is a ready message for your customer in English and Russian: the item, the code and the steps to activate it. It does not name us or your price. Codes that were paid back are no longer in delivery, a replaced code is already the new one."""
        return self._http.call("GET", f"/orders/{_part(id)}", safe=True)

    def wait(self, id: Union[str, int], timeout: float = 180, every: float = 3) -> Order:
        """Asks for the order until it is completed or refunded. After timeout seconds returns it as it is, still processing: do not refund your customer yet."""
        return self._http.wait(id, timeout, every)

    def list(self, *, created_from: Optional[Union[str, datetime]] = None, created_to: Optional[Union[str, datetime]] = None, updated_from: Optional[Union[str, datetime]] = None, reference: Optional[str] = None, status: Optional[Literal["processing", "completed", "refunded"]] = None, page: Optional[int] = None, limit: Optional[int] = None) -> OrderList:
        """Newest first. The list never includes codes: they are in GET /orders/{id}."""
        return self._http.call("GET", "/orders", query={"created_from": created_from, "created_to": created_to, "updated_from": updated_from, "reference": reference, "status": status, "page": page, "limit": limit}, safe=True)

    def all(self, *, created_from: Optional[Union[str, datetime]] = None, created_to: Optional[Union[str, datetime]] = None, updated_from: Optional[Union[str, datetime]] = None, reference: Optional[str] = None, status: Optional[Literal["processing", "completed", "refunded"]] = None, page: Optional[int] = None, limit: Optional[int] = None) -> Iterator[Order]:
        """The same list row by row: the next pages are asked for as you go."""
        return self._http.pages("/orders", "orders", 100, {"created_from": created_from, "created_to": created_to, "updated_from": updated_from, "reference": reference, "status": status, "page": page, "limit": limit})

    def cancel(self, id: Union[str, int]) -> Order:
        """Works while the order is not completed. If no supplier has started it, the money returns at once. If a supplier is working on it, you can cancel from the time in cancel.available_from: half an hour after the order, or later for items that usually take longer. Then we find out if the supplier can stop the order: cancel.state becomes requested, and the item may still arrive, so do not return the money to your customer yet. The end is order.refunded, order.completed or order.cancel_declined, the last one has the reason in cancel.answer. When the customer already has the trade offer, cancel is null and the order cannot be cancelled. A repeated request changes nothing."""
        return self._http.call("POST", f"/orders/{_part(id)}/cancel", body={})

    def claim(self, id: Union[str, int], *, reason: str, codes: Optional[List[str]] = None, tried_at: Optional[Union[str, datetime]] = None, message: Optional[str] = None, screenshots: Optional[List[str]] = None) -> Claim:
        """For a completed order when a code or a link does not work, a top-up did not arrive or an account does not open. We accept it for 7 days after delivery, for accounts 24 hours. Support checks it with the supplier and replaces the item, returns the money or declines. The answer comes with the order.claim_decided webhook and in the claim object of GET /orders/{id}. A repeated request returns the open claim. Support may decide on some of the codes first: the rest stay open as a claim with a new id in the same support request. A test key gets the decision at once: used, inactive, partial and login are replaced, invalid and missing are refunded, the rest are declined."""
        return self._http.call("POST", f"/orders/{_part(id)}/claim", body={"reason": reason, "codes": codes, "tried_at": tried_at, "message": message, "screenshots": screenshots})


class Links:
    def __init__(self, http: _Http) -> None:
        self._http = http

    def create(self, *, item_id: str, max_unit_price_usd: Union[str, int, float], reference: str, count: Optional[int] = None, note: Optional[str] = None) -> LinkBatch:
        """A link for a customer who enters the player ID on our page or takes a code there. Give it out through the automatic delivery of a marketplace: you do not have to ask for the ID in chat. The page does not name us or your price and has no other links. The money leaves the balance only when the customer has confirmed the details, and not above max_unit_price_usd. If the balance is short, the price is above the cap or the item is out of stock at that moment, the customer sees that the order is waiting, you get the link.waiting webhook, and we try again for 24 hours. The result comes with the usual order webhooks, the order has link_id. Quantity is always one piece per link. A second request with the same reference returns the same links."""
        return self._http.call("POST", "/links", body={"item_id": item_id, "count": count, "max_unit_price_usd": max_unit_price_usd, "reference": reference, "note": note}, safe=True)

    def list(self, *, status: Optional[Literal["free", "waiting", "used", "cancelled"]] = None, reference: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> LinkList:
        """Newest first. Ask for status free with your reference to see how many links of a batch are left. Orders from your shops on Digiseller and GGSel are not listed here: every one of their links already belongs to a customer who has paid."""
        return self._http.call("GET", "/links", query={"status": status, "reference": reference, "page": page, "limit": limit}, safe=True)

    def all(self, *, status: Optional[Literal["free", "waiting", "used", "cancelled"]] = None, reference: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> Iterator[Link]:
        """The same list row by row: the next pages are asked for as you go."""
        return self._http.pages("/links", "links", 500, {"status": status, "reference": reference, "page": page, "limit": limit})

    def get(self, id: str) -> Link:
        """The order of a used link is in order_id: its codes are in GET /orders/{id}."""
        return self._http.call("GET", f"/links/{_part(id)}", safe=True)

    def cancel(self, id: str) -> Link:
        """Do it before you return the money to the customer. An unused link and a waiting one can be cancelled. A used one only if its order was refunded: until then the customer may enter the details again, up to 3 times within 24 hours. A repeated request changes nothing."""
        return self._http.call("POST", f"/links/{_part(id)}/cancel", body={})


class Webhooks:
    def __init__(self, http: _Http) -> None:
        self._http = http

    def list(self) -> WebhookEndpointList:
        """The addresses we send events to. The signing secret is not here: it is shown once, when the address is added or the secret is replaced."""
        return self._http.call("GET", "/webhooks", safe=True)

    def create(self, *, url: str, events: Optional[List[str]] = None, with_codes: Optional[bool] = None) -> WebhookEndpointSecret:
        """Up to 5 addresses on an account. The answer has the signing secret, keep it: we do not show it again. A new address added with a live key is reported to the account owner by email and in Telegram. Addresses, their secrets and switches take up to 60 changes an hour."""
        return self._http.call("POST", "/webhooks", body={"url": url, "events": events, "with_codes": with_codes})

    def get(self, id: str) -> WebhookEndpoint:
        """One address with its events and switches."""
        return self._http.call("GET", f"/webhooks/{_part(id)}", safe=True)

    def update(self, id: str, *, url: Optional[str] = None, events: Optional[List[str]] = None, active: Optional[bool] = None, with_codes: Optional[bool] = None) -> WebhookEndpoint:
        """Send only what changes. With active false we stop sending: events are not kept for a paused address, read what you missed with GET /orders?updated_from."""
        return self._http.call("POST", f"/webhooks/{_part(id)}", body={"url": url, "events": events, "active": active, "with_codes": with_codes})

    def delete(self, id: str) -> Deleted:
        """The address and its delivery log are removed, what was in the queue for it is not sent."""
        return self._http.call("POST", f"/webhooks/{_part(id)}/delete", body={})

    def replace_secret(self, id: str) -> WebhookEndpointSecret:
        """The old secret stops working at once. Each attempt is signed when it is sent, so the events that fail the check on your side in the meantime come again with the new secret: we retry for about a day."""
        return self._http.call("POST", f"/webhooks/{_part(id)}/secret", body={})

    def test(self, id: str) -> WebhookDelivery:
        """Puts the event ping in the queue of this address, signed like any other. See how it went in GET /webhooks/deliveries. Up to 10 tests an hour."""
        return self._http.call("POST", f"/webhooks/{_part(id)}/test", body={})

    def deliveries(self, *, webhook_id: Optional[str] = None, status: Optional[Literal["pending", "delivered", "failed"]] = None, event: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> WebhookDeliveryList:
        """Every event we sent or are sending, newest first, with the number of attempts and the answer of your server. payload is the body without the codes: they are added when the event is sent. We keep the log for 30 days."""
        return self._http.call("GET", "/webhooks/deliveries", query={"webhook_id": webhook_id, "status": status, "event": event, "page": page, "limit": limit}, safe=True)

    def all_deliveries(self, *, webhook_id: Optional[str] = None, status: Optional[Literal["pending", "delivered", "failed"]] = None, event: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> Iterator[WebhookDelivery]:
        """The same list row by row: the next pages are asked for as you go."""
        return self._http.pages("/webhooks/deliveries", "deliveries", 100, {"webhook_id": webhook_id, "status": status, "event": event, "page": page, "limit": limit})

    def retry(self, id: str) -> WebhookDelivery:
        """For a delivered or failed event: a new delivery with the same data and its own id goes to the same address, the old entry stays as it was. Up to 60 repeats an hour."""
        return self._http.call("POST", f"/webhooks/deliveries/{_part(id)}/retry", body={})


class Deposits:
    def __init__(self, http: _Http) -> None:
        self._http = http

    def create(self, *, network: str, amount_usd: Union[str, int, float], reference: Optional[str] = None) -> Deposit:
        """Returns the address to send USDT to. The address is permanent: later transfers to it are credited without a new invoice. If we ever have to change it, the deposit.address_changed webhook tells you."""
        return self._http.call("POST", "/deposits", body={"network": network, "amount_usd": amount_usd, "reference": reference}, safe=reference is not None)

    def get(self, id: str) -> Deposit:
        """Status open, paid, expired or canceled, and every transfer we have seen with its confirmations. An expired invoice does no harm: the address is still yours. Canceled means the address is no longer in use, do not send money to it and create a new invoice with a new reference. A transfer is confirming, credited, in_review or below_minimum: the last one waits until later transfers to the same address bring the total to the minimum."""
        return self._http.call("GET", f"/deposits/{_part(id)}", safe=True)

    def claim(self, *, tx_hash: str) -> TransferSearch:
        """For a transfer that was sent but is not in the balance yet. We look for it in every network we accept; if it went to your address, it is credited in the usual way. Up to 10 searches in 10 minutes."""
        return self._http.call("POST", "/deposits/claim", body={"tx_hash": tx_hash})


class Transactions:
    def __init__(self, http: _Http) -> None:
        self._http = http

    def list(self, *, type: Optional[Literal["deposit", "order", "refund", "adjustment", "withdrawal", "plan", "fee"]] = None, created_from: Optional[Union[str, datetime]] = None, created_to: Optional[Union[str, datetime]] = None, page: Optional[int] = None, limit: Optional[int] = None) -> TransactionList:
        """Every change of the balance, newest first: top-ups, orders, refunds. Each entry has the balance after it, so the sums can be checked against your books."""
        return self._http.call("GET", "/transactions", query={"type": type, "created_from": created_from, "created_to": created_to, "page": page, "limit": limit}, safe=True)

    def all(self, *, type: Optional[Literal["deposit", "order", "refund", "adjustment", "withdrawal", "plan", "fee"]] = None, created_from: Optional[Union[str, datetime]] = None, created_to: Optional[Union[str, datetime]] = None, page: Optional[int] = None, limit: Optional[int] = None) -> Iterator[Transaction]:
        """The same list row by row: the next pages are asked for as you go."""
        return self._http.pages("/transactions", "transactions", 200, {"type": type, "created_from": created_from, "created_to": created_to, "page": page, "limit": limit})


class TopupWholesale:
    """The client. api_key is in your account, section API keys: twk_... or twk_test_..."""

    def __init__(self, api_key: str, *, base_url: str = BASE, timeout: float = 30, retries: int = 4, max_wait: float = 60) -> None:
        self._http = _Http(api_key, base_url, timeout, retries, max_wait)
        self.products = Products(self._http)
        self.items = Items(self._http)
        self.skins = Skins(self._http)
        self.players = Players(self._http)
        self.orders = Orders(self._http)
        self.links = Links(self._http)
        self.webhooks = Webhooks(self._http)
        self.deposits = Deposits(self._http)
        self.transactions = Transactions(self._http)

    def __repr__(self) -> str:
        return repr(self._http)

    def balance(self) -> Balance:
        """The money available for orders right now."""
        return self._http.call("GET", "/balance", safe=True)

    def pricelist(self, *, kind: Optional[Literal["top-ups", "gift-cards", "subscriptions", "game-keys", "steam-gifts", "accounts"]] = None, since: Optional[Union[str, datetime]] = None, lang: Optional[Literal["en", "ru"]] = None) -> Pricelist:
        """All items in one response, several megabytes. Load it once, then ask every few minutes only for what has changed: send next_since from the last response as since. The answer then holds the new and changed items, removed holds the ids to take off sale, and moved holds the pairs of ids for items that a supplier has moved to another record. Both ids work in orders. The same item may come twice in a row, just write it over. If your discount has changed since that mark, every price is different, so all items come back in items."""
        return self._http.call("GET", "/pricelist", query={"kind": kind, "since": since, "lang": lang}, safe=True)

    def rates(self) -> Rates:
        """How much of each currency one US dollar costs at central bank rates, renewed four times a day. With them you get the price of a card against its face value: price_usd × rate ÷ face.amount. A currency without a fresh rate is left out. Order prices do not depend on these rates."""
        return self._http.call("GET", "/rates", safe=True)

    def status(self) -> Status:
        """No key is needed. What works right now: the site, orders, webhooks, prices and every USDT network. Status ok, slow (works with a delay), down or off (paused by us); the overall status takes the worst of them and becomes unknown when there have been no checks for five minutes. note explains the reason: part or all of the suppliers do not answer, job (a failure on our side), off (new orders are closed), test. last_read_at is when a network or the prices were last read, uptime_30d is the share of time without failures. Renewed once a minute."""
        return self._http.call("GET", "/status", safe=True)

    def networks(self) -> NetworkList:
        """Networks that accept USDT now, cheapest first, and the minimum amount in each."""
        return self._http.call("GET", "/networks", safe=True)


class AsyncProducts:
    def __init__(self, sync: Products) -> None:
        self._sync = sync

    async def list(self, *, kind: Optional[Literal["top-ups", "gift-cards", "subscriptions", "game-keys", "steam-gifts", "accounts"]] = None, q: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> ProductList:
        """Games, cards and services without their items. Use it to build your catalog tree."""
        return await asyncio.to_thread(self._sync.list, kind=kind, q=q, page=page, limit=limit)

    async def all(self, *, kind: Optional[Literal["top-ups", "gift-cards", "subscriptions", "game-keys", "steam-gifts", "accounts"]] = None, q: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> AsyncIterator[Product]:
        """The same list row by row: the next pages are asked for as you go."""
        rows, end = self._sync.all(kind=kind, q=q, page=page, limit=limit), object()
        while True:
            row = await asyncio.to_thread(next, rows, end)
            if row is end:
                return
            yield row  # type: ignore[misc]

    async def get(self, kind: str, slug: str, *, region: Optional[str] = None, lang: Optional[Literal["en", "ru"]] = None) -> ProductWithItems:
        """One product and every item in it: id, price, stock and the fields to send with an order. A field of type select takes a value from options, a long list opens by options_url. A field of type password means the supplier signs in to the player account."""
        return await asyncio.to_thread(self._sync.get, kind, slug, region=region, lang=lang)


class AsyncItems:
    def __init__(self, sync: Items) -> None:
        self._sync = sync

    async def get(self, id: str, *, lang: Optional[Literal["en", "ru"]] = None) -> Item:
        """Current price and stock of a single item. An old id works too: the answer then has the id that replaced it."""
        return await asyncio.to_thread(self._sync.get, id, lang=lang)


class AsyncSkins:
    def __init__(self, sync: Skins) -> None:
        self._sync = sync

    async def list(self, *, q: Optional[str] = None, type: Optional[Literal["rifles", "snipers", "knives", "gloves", "pistols", "smgs", "shotguns", "machineguns", "agents", "stickers", "slabs", "charms", "cases", "other"]] = None, wear: Optional[Literal["FN", "MW", "FT", "WW", "BS"]] = None, quality: Optional[Literal["StatTrak", "Souvenir"]] = None, sort: Optional[Literal["name", "price"]] = None, page: Optional[int] = None, limit: Optional[int] = None, lang: Optional[Literal["en", "ru"]] = None) -> SkinList:
        """Weapon skins, knives, stickers and other CS2 items. There are more than 36,000 of them, so they are not in /pricelist. Order one with POST /orders: item_id and the field trade_link, the customer's Steam trade link. While the customer has not accepted the trade, the order has stage trade_sent."""
        return await asyncio.to_thread(self._sync.list, q=q, type=type, wear=wear, quality=quality, sort=sort, page=page, limit=limit, lang=lang)

    async def all(self, *, q: Optional[str] = None, type: Optional[Literal["rifles", "snipers", "knives", "gloves", "pistols", "smgs", "shotguns", "machineguns", "agents", "stickers", "slabs", "charms", "cases", "other"]] = None, wear: Optional[Literal["FN", "MW", "FT", "WW", "BS"]] = None, quality: Optional[Literal["StatTrak", "Souvenir"]] = None, sort: Optional[Literal["name", "price"]] = None, page: Optional[int] = None, limit: Optional[int] = None, lang: Optional[Literal["en", "ru"]] = None) -> AsyncIterator[Skin]:
        """The same list row by row: the next pages are asked for as you go."""
        rows, end = self._sync.all(q=q, type=type, wear=wear, quality=quality, sort=sort, page=page, limit=limit, lang=lang), object()
        while True:
            row = await asyncio.to_thread(next, rows, end)
            if row is end:
                return
            yield row  # type: ignore[misc]


class AsyncPlayers:
    def __init__(self, sync: Players) -> None:
        self._sync = sync

    async def check(self, *, item_id: str, fields: Dict[str, Any]) -> PlayerCheck:
        """Returns the player's name by ID and server, so the customer can confirm the account before paying: a top-up sent to a wrong but existing ID cannot be taken back. Status found, not_found, wrong_region, unsupported (the game cannot be checked) or unavailable (no answer right now). Up to 40 checks a minute. With a test key an ID that starts with 0000 answers not_found and one that starts with 9999 answers unavailable, and the supplier is not asked."""
        return await asyncio.to_thread(self._sync.check, item_id=item_id, fields=fields)


class AsyncOrders:
    def __init__(self, sync: Orders) -> None:
        self._sync = sync

    async def create(self, *, item_id: str, reference: str, fields: Optional[Dict[str, Any]] = None, quantity: Optional[int] = None, max_unit_price_usd: Optional[Union[str, int, float]] = None) -> Order:
        """Takes the total from the balance and sends the order to a supplier. The answer comes at once with the status processing. The result arrives by webhook or through GET /orders/{id}. A second request with the same reference returns the first order and charges nothing. The same reference with another item, quantity or player is refused with reference_used."""
        return await asyncio.to_thread(self._sync.create, item_id=item_id, reference=reference, fields=fields, quantity=quantity, max_unit_price_usd=max_unit_price_usd)

    async def get(self, id: Union[str, int]) -> Order:
        """By our id, by number or by your own reference. The last one helps when the connection broke before you got our answer: not_found means the order was not created and you can send it again. For codes and links, delivery holds the list once the status is completed: the code itself is in value, a PIN and a serial number are apart from it. customer_text is a ready message for your customer in English and Russian: the item, the code and the steps to activate it. It does not name us or your price. Codes that were paid back are no longer in delivery, a replaced code is already the new one."""
        return await asyncio.to_thread(self._sync.get, id)

    async def wait(self, id: Union[str, int], timeout: float = 180, every: float = 3) -> Order:
        """Asks for the order until it is completed or refunded. After timeout seconds returns it as it is, still processing: do not refund your customer yet."""
        return await asyncio.to_thread(self._sync.wait, id, timeout, every)

    async def list(self, *, created_from: Optional[Union[str, datetime]] = None, created_to: Optional[Union[str, datetime]] = None, updated_from: Optional[Union[str, datetime]] = None, reference: Optional[str] = None, status: Optional[Literal["processing", "completed", "refunded"]] = None, page: Optional[int] = None, limit: Optional[int] = None) -> OrderList:
        """Newest first. The list never includes codes: they are in GET /orders/{id}."""
        return await asyncio.to_thread(self._sync.list, created_from=created_from, created_to=created_to, updated_from=updated_from, reference=reference, status=status, page=page, limit=limit)

    async def all(self, *, created_from: Optional[Union[str, datetime]] = None, created_to: Optional[Union[str, datetime]] = None, updated_from: Optional[Union[str, datetime]] = None, reference: Optional[str] = None, status: Optional[Literal["processing", "completed", "refunded"]] = None, page: Optional[int] = None, limit: Optional[int] = None) -> AsyncIterator[Order]:
        """The same list row by row: the next pages are asked for as you go."""
        rows, end = self._sync.all(created_from=created_from, created_to=created_to, updated_from=updated_from, reference=reference, status=status, page=page, limit=limit), object()
        while True:
            row = await asyncio.to_thread(next, rows, end)
            if row is end:
                return
            yield row  # type: ignore[misc]

    async def cancel(self, id: Union[str, int]) -> Order:
        """Works while the order is not completed. If no supplier has started it, the money returns at once. If a supplier is working on it, you can cancel from the time in cancel.available_from: half an hour after the order, or later for items that usually take longer. Then we find out if the supplier can stop the order: cancel.state becomes requested, and the item may still arrive, so do not return the money to your customer yet. The end is order.refunded, order.completed or order.cancel_declined, the last one has the reason in cancel.answer. When the customer already has the trade offer, cancel is null and the order cannot be cancelled. A repeated request changes nothing."""
        return await asyncio.to_thread(self._sync.cancel, id)

    async def claim(self, id: Union[str, int], *, reason: str, codes: Optional[List[str]] = None, tried_at: Optional[Union[str, datetime]] = None, message: Optional[str] = None, screenshots: Optional[List[str]] = None) -> Claim:
        """For a completed order when a code or a link does not work, a top-up did not arrive or an account does not open. We accept it for 7 days after delivery, for accounts 24 hours. Support checks it with the supplier and replaces the item, returns the money or declines. The answer comes with the order.claim_decided webhook and in the claim object of GET /orders/{id}. A repeated request returns the open claim. Support may decide on some of the codes first: the rest stay open as a claim with a new id in the same support request. A test key gets the decision at once: used, inactive, partial and login are replaced, invalid and missing are refunded, the rest are declined."""
        return await asyncio.to_thread(self._sync.claim, id, reason=reason, codes=codes, tried_at=tried_at, message=message, screenshots=screenshots)


class AsyncLinks:
    def __init__(self, sync: Links) -> None:
        self._sync = sync

    async def create(self, *, item_id: str, max_unit_price_usd: Union[str, int, float], reference: str, count: Optional[int] = None, note: Optional[str] = None) -> LinkBatch:
        """A link for a customer who enters the player ID on our page or takes a code there. Give it out through the automatic delivery of a marketplace: you do not have to ask for the ID in chat. The page does not name us or your price and has no other links. The money leaves the balance only when the customer has confirmed the details, and not above max_unit_price_usd. If the balance is short, the price is above the cap or the item is out of stock at that moment, the customer sees that the order is waiting, you get the link.waiting webhook, and we try again for 24 hours. The result comes with the usual order webhooks, the order has link_id. Quantity is always one piece per link. A second request with the same reference returns the same links."""
        return await asyncio.to_thread(self._sync.create, item_id=item_id, count=count, max_unit_price_usd=max_unit_price_usd, reference=reference, note=note)

    async def list(self, *, status: Optional[Literal["free", "waiting", "used", "cancelled"]] = None, reference: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> LinkList:
        """Newest first. Ask for status free with your reference to see how many links of a batch are left. Orders from your shops on Digiseller and GGSel are not listed here: every one of their links already belongs to a customer who has paid."""
        return await asyncio.to_thread(self._sync.list, status=status, reference=reference, page=page, limit=limit)

    async def all(self, *, status: Optional[Literal["free", "waiting", "used", "cancelled"]] = None, reference: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> AsyncIterator[Link]:
        """The same list row by row: the next pages are asked for as you go."""
        rows, end = self._sync.all(status=status, reference=reference, page=page, limit=limit), object()
        while True:
            row = await asyncio.to_thread(next, rows, end)
            if row is end:
                return
            yield row  # type: ignore[misc]

    async def get(self, id: str) -> Link:
        """The order of a used link is in order_id: its codes are in GET /orders/{id}."""
        return await asyncio.to_thread(self._sync.get, id)

    async def cancel(self, id: str) -> Link:
        """Do it before you return the money to the customer. An unused link and a waiting one can be cancelled. A used one only if its order was refunded: until then the customer may enter the details again, up to 3 times within 24 hours. A repeated request changes nothing."""
        return await asyncio.to_thread(self._sync.cancel, id)


class AsyncWebhooks:
    def __init__(self, sync: Webhooks) -> None:
        self._sync = sync

    async def list(self) -> WebhookEndpointList:
        """The addresses we send events to. The signing secret is not here: it is shown once, when the address is added or the secret is replaced."""
        return await asyncio.to_thread(self._sync.list)

    async def create(self, *, url: str, events: Optional[List[str]] = None, with_codes: Optional[bool] = None) -> WebhookEndpointSecret:
        """Up to 5 addresses on an account. The answer has the signing secret, keep it: we do not show it again. A new address added with a live key is reported to the account owner by email and in Telegram. Addresses, their secrets and switches take up to 60 changes an hour."""
        return await asyncio.to_thread(self._sync.create, url=url, events=events, with_codes=with_codes)

    async def get(self, id: str) -> WebhookEndpoint:
        """One address with its events and switches."""
        return await asyncio.to_thread(self._sync.get, id)

    async def update(self, id: str, *, url: Optional[str] = None, events: Optional[List[str]] = None, active: Optional[bool] = None, with_codes: Optional[bool] = None) -> WebhookEndpoint:
        """Send only what changes. With active false we stop sending: events are not kept for a paused address, read what you missed with GET /orders?updated_from."""
        return await asyncio.to_thread(self._sync.update, id, url=url, events=events, active=active, with_codes=with_codes)

    async def delete(self, id: str) -> Deleted:
        """The address and its delivery log are removed, what was in the queue for it is not sent."""
        return await asyncio.to_thread(self._sync.delete, id)

    async def replace_secret(self, id: str) -> WebhookEndpointSecret:
        """The old secret stops working at once. Each attempt is signed when it is sent, so the events that fail the check on your side in the meantime come again with the new secret: we retry for about a day."""
        return await asyncio.to_thread(self._sync.replace_secret, id)

    async def test(self, id: str) -> WebhookDelivery:
        """Puts the event ping in the queue of this address, signed like any other. See how it went in GET /webhooks/deliveries. Up to 10 tests an hour."""
        return await asyncio.to_thread(self._sync.test, id)

    async def deliveries(self, *, webhook_id: Optional[str] = None, status: Optional[Literal["pending", "delivered", "failed"]] = None, event: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> WebhookDeliveryList:
        """Every event we sent or are sending, newest first, with the number of attempts and the answer of your server. payload is the body without the codes: they are added when the event is sent. We keep the log for 30 days."""
        return await asyncio.to_thread(self._sync.deliveries, webhook_id=webhook_id, status=status, event=event, page=page, limit=limit)

    async def all_deliveries(self, *, webhook_id: Optional[str] = None, status: Optional[Literal["pending", "delivered", "failed"]] = None, event: Optional[str] = None, page: Optional[int] = None, limit: Optional[int] = None) -> AsyncIterator[WebhookDelivery]:
        """The same list row by row: the next pages are asked for as you go."""
        rows, end = self._sync.all_deliveries(webhook_id=webhook_id, status=status, event=event, page=page, limit=limit), object()
        while True:
            row = await asyncio.to_thread(next, rows, end)
            if row is end:
                return
            yield row  # type: ignore[misc]

    async def retry(self, id: str) -> WebhookDelivery:
        """For a delivered or failed event: a new delivery with the same data and its own id goes to the same address, the old entry stays as it was. Up to 60 repeats an hour."""
        return await asyncio.to_thread(self._sync.retry, id)


class AsyncDeposits:
    def __init__(self, sync: Deposits) -> None:
        self._sync = sync

    async def create(self, *, network: str, amount_usd: Union[str, int, float], reference: Optional[str] = None) -> Deposit:
        """Returns the address to send USDT to. The address is permanent: later transfers to it are credited without a new invoice. If we ever have to change it, the deposit.address_changed webhook tells you."""
        return await asyncio.to_thread(self._sync.create, network=network, amount_usd=amount_usd, reference=reference)

    async def get(self, id: str) -> Deposit:
        """Status open, paid, expired or canceled, and every transfer we have seen with its confirmations. An expired invoice does no harm: the address is still yours. Canceled means the address is no longer in use, do not send money to it and create a new invoice with a new reference. A transfer is confirming, credited, in_review or below_minimum: the last one waits until later transfers to the same address bring the total to the minimum."""
        return await asyncio.to_thread(self._sync.get, id)

    async def claim(self, *, tx_hash: str) -> TransferSearch:
        """For a transfer that was sent but is not in the balance yet. We look for it in every network we accept; if it went to your address, it is credited in the usual way. Up to 10 searches in 10 minutes."""
        return await asyncio.to_thread(self._sync.claim, tx_hash=tx_hash)


class AsyncTransactions:
    def __init__(self, sync: Transactions) -> None:
        self._sync = sync

    async def list(self, *, type: Optional[Literal["deposit", "order", "refund", "adjustment", "withdrawal", "plan", "fee"]] = None, created_from: Optional[Union[str, datetime]] = None, created_to: Optional[Union[str, datetime]] = None, page: Optional[int] = None, limit: Optional[int] = None) -> TransactionList:
        """Every change of the balance, newest first: top-ups, orders, refunds. Each entry has the balance after it, so the sums can be checked against your books."""
        return await asyncio.to_thread(self._sync.list, type=type, created_from=created_from, created_to=created_to, page=page, limit=limit)

    async def all(self, *, type: Optional[Literal["deposit", "order", "refund", "adjustment", "withdrawal", "plan", "fee"]] = None, created_from: Optional[Union[str, datetime]] = None, created_to: Optional[Union[str, datetime]] = None, page: Optional[int] = None, limit: Optional[int] = None) -> AsyncIterator[Transaction]:
        """The same list row by row: the next pages are asked for as you go."""
        rows, end = self._sync.all(type=type, created_from=created_from, created_to=created_to, page=page, limit=limit), object()
        while True:
            row = await asyncio.to_thread(next, rows, end)
            if row is end:
                return
            yield row  # type: ignore[misc]


class AsyncTopupWholesale:
    """The same client for asyncio. Every call runs in a thread, so the event loop is never blocked."""

    def __init__(self, api_key: str, *, base_url: str = BASE, timeout: float = 30, retries: int = 4, max_wait: float = 60) -> None:
        self._sync = TopupWholesale(api_key, base_url=base_url, timeout=timeout, retries=retries, max_wait=max_wait)
        self.products = AsyncProducts(self._sync.products)
        self.items = AsyncItems(self._sync.items)
        self.skins = AsyncSkins(self._sync.skins)
        self.players = AsyncPlayers(self._sync.players)
        self.orders = AsyncOrders(self._sync.orders)
        self.links = AsyncLinks(self._sync.links)
        self.webhooks = AsyncWebhooks(self._sync.webhooks)
        self.deposits = AsyncDeposits(self._sync.deposits)
        self.transactions = AsyncTransactions(self._sync.transactions)

    def __repr__(self) -> str:
        return repr(self._sync)

    async def balance(self) -> Balance:
        """The money available for orders right now."""
        return await asyncio.to_thread(self._sync.balance)

    async def pricelist(self, *, kind: Optional[Literal["top-ups", "gift-cards", "subscriptions", "game-keys", "steam-gifts", "accounts"]] = None, since: Optional[Union[str, datetime]] = None, lang: Optional[Literal["en", "ru"]] = None) -> Pricelist:
        """All items in one response, several megabytes. Load it once, then ask every few minutes only for what has changed: send next_since from the last response as since. The answer then holds the new and changed items, removed holds the ids to take off sale, and moved holds the pairs of ids for items that a supplier has moved to another record. Both ids work in orders. The same item may come twice in a row, just write it over. If your discount has changed since that mark, every price is different, so all items come back in items."""
        return await asyncio.to_thread(self._sync.pricelist, kind=kind, since=since, lang=lang)

    async def rates(self) -> Rates:
        """How much of each currency one US dollar costs at central bank rates, renewed four times a day. With them you get the price of a card against its face value: price_usd × rate ÷ face.amount. A currency without a fresh rate is left out. Order prices do not depend on these rates."""
        return await asyncio.to_thread(self._sync.rates)

    async def status(self) -> Status:
        """No key is needed. What works right now: the site, orders, webhooks, prices and every USDT network. Status ok, slow (works with a delay), down or off (paused by us); the overall status takes the worst of them and becomes unknown when there have been no checks for five minutes. note explains the reason: part or all of the suppliers do not answer, job (a failure on our side), off (new orders are closed), test. last_read_at is when a network or the prices were last read, uptime_30d is the share of time without failures. Renewed once a minute."""
        return await asyncio.to_thread(self._sync.status)

    async def networks(self) -> NetworkList:
        """Networks that accept USDT now, cheapest first, and the minimum amount in each."""
        return await asyncio.to_thread(self._sync.networks)
