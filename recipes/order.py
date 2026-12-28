# Sell one item: place the order, repeat safely after a failure, wait for the result.
# Python 3.9 or newer, standard library only.
#   TWS_KEY=twk_test_... python3 order.py <item_id> <your_order_id> <max_price_usd> [field=value ...]
#   TWS_KEY=twk_test_... python3 order.py cmxywpn8r02pirx9eoght53f2 shop-58213 0.95 userid=5123456789
# The item id here is an example. Yours are the first column of prices.csv, which pricelist.py writes.
import json
import os
import sys
import time
import urllib.error
import urllib.request

API = os.environ.get("TWS_API", "https://topupwholesale.com/api/v1")
KEY = os.environ["TWS_KEY"]


def call(method, path, body=None):
    """One call to the API. A lost connection, a 5xx and a 429 are repeated.

    Repeating POST /orders is safe: the same reference returns the first order, a second one is never made.
    """
    attempt = 0
    while True:
        attempt += 1
        req = urllib.request.Request(
            API + path,
            method=method,
            data=None if body is None else json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                return res.status, json.load(res)
        except urllib.error.HTTPError as refusal:
            if refusal.code == 429 or (refusal.code >= 500 and attempt < 5):
                time.sleep(int(refusal.headers.get("Retry-After") or attempt * 2))
                continue
            try:
                return refusal.code, json.load(refusal)
            except ValueError:
                return refusal.code, {}
        except OSError:
            if attempt >= 5:
                raise
            time.sleep(attempt * 2)


class NotCreated(Exception):
    def __init__(self, error, status):
        super().__init__(error.get("message") or f"HTTP {status}")
        self.code = error.get("code")
        self.details = error


def buy(item_id, reference, max_price, fields):
    """Returns the order: completed, refunded, or still processing after three minutes."""
    status, made = call("POST", "/orders", {
        "item_id": item_id,
        "reference": reference,  # your own order id, it is what makes a repeat safe
        "max_unit_price_usd": max_price,  # if our price is higher now, nothing is bought
        "fields": fields,  # what the item asks for, see fields of the item. Codes and keys need none
    })
    if status not in (200, 201):
        # Decide by error.code. price_above_max: error.unit_price_usd is the price now.
        # insufficient_funds: top up the balance. out_of_stock: take the item off sale.
        # bad_fields: error.fields names what the customer typed wrong.
        raise NotCreated(made.get("error") or {}, status)
    order, deadline = made, time.time() + 180
    while order["status"] == "processing" and time.time() < deadline:
        time.sleep(5)
        status, fresh = call("GET", f"/orders/{order['id']}")
        if status == 200:
            order = fresh
    return order


def main():
    if len(sys.argv) < 4:
        print("Pass <item_id> <your_order_id> <max_price_usd>. The third line of this file shows how.", file=sys.stderr)
        return 1
    item_id, reference, max_price, *pairs = sys.argv[1:]
    fields = dict(pair.split("=", 1) for pair in pairs)
    try:
        order = buy(item_id, reference, max_price, fields)
    except NotCreated as failure:
        print(f"not created: {failure.code or failure}")
        return 1
    if order["status"] == "completed":
        print(f"completed {order['number']}")
        # A card or a key: the codes are in delivery. A top-up has none, the game account is already credited.
        for code in order["delivery"] or []:
            print(code["value"])
        # A ready message for your customer, in English and in Russian.
        if order["customer_text"]:
            print(order["customer_text"]["en"])
    elif order["status"] == "refunded":
        # Not fulfilled. The whole amount is back on your balance, so refund your customer.
        print(f"refunded {order['number']}: {order['error']}")
    else:
        # Still processing. Do not send it again and do not refund your customer yet:
        # the order.completed or order.refunded webhook tells how it ended.
        print(f"processing {order['number']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
