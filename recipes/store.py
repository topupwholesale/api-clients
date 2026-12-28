# A small store of top-ups and codes in one file: a catalog, an order, a payment, delivery on the order page.
# Python 3.9 or newer and our library: python3 -m pip install https://topupwholesale.com/sdk/topup_wholesale-1.0.0-py3-none-any.whl
#   TWS_KEY=twk_test_... TWS_WEBHOOK_SECRET=whsec_... STORE_ITEMS=<item_id>,<item_id> PAY_URL=https://... PAY_SECRET=... python3 store.py
import hashlib
import hmac
import html
import json
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
from contextlib import closing
from decimal import ROUND_CEILING, Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode

from topup_wholesale import TopupWholesale, TopupWholesaleError, verify_webhook

env = os.environ
WEBHOOK_SECRET, PAY_URL, PAY_SECRET = (env.get(name, "") for name in ("TWS_WEBHOOK_SECRET", "PAY_URL", "PAY_SECRET"))
ITEMS = [part.strip() for part in env.get("STORE_ITEMS", "").split(",") if part.strip()]
MARKUP = Decimal(env.get("STORE_MARKUP", "12"))  # percent on top of our price
FILE = env.get("STORE_DB", "store.db")
EVERY = float(env.get("STORE_EVERY", "5"))  # seconds between two looks at the open orders
if not (env.get("TWS_KEY") and WEBHOOK_SECRET and PAY_URL and PAY_SECRET and ITEMS):
    raise SystemExit("Set TWS_KEY, TWS_WEBHOOK_SECRET, STORE_ITEMS, PAY_URL and PAY_SECRET. The third line of this file shows how.")
tws = TopupWholesale(env["TWS_KEY"], base_url=env.get("TWS_API", "https://topupwholesale.com/api/v1"))

# With these answers nothing was bought and a repeat will not help: the customer gets the money back.
# Any other failure (no connection, an empty balance, a pause) leaves the order in the queue.
FINAL = {"out_of_stock", "price_above_max", "bad_fields", "item_not_found", "bad_quantity", "bad_request"}
STATES = {
    "new": "Waiting for the payment.",
    "paid": "Paid. We are placing the order.",
    "sent": "In progress. This page shows the result.",
    "done": "Done.",
    "refund": "We could not fulfil the order. Your money will be returned.",
    "refunded": "Your money has been returned.",
}
goods = {}  # what is on sale now, refreshed by watch()
wake = threading.Event()


def rows(sql, *values):
    with closing(sqlite3.connect(FILE, timeout=10)) as db:
        db.row_factory = sqlite3.Row
        return db.execute(sql, values).fetchall()


def change(sql, *values):
    """One statement, one transaction. SQLite lets one writer in at a time, the others wait up to 10 seconds."""
    with closing(sqlite3.connect(FILE, timeout=10)) as db, db:
        return db.execute(sql, values).rowcount


change("""CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, item TEXT NOT NULL, title TEXT NOT NULL, fields TEXT NOT NULL,
          price TEXT NOT NULL, state TEXT NOT NULL, tws_order TEXT, message TEXT, made INTEGER NOT NULL)""")


def move(order_id, old, new, **more):
    """Moves an order only from the states in old, so a repeat of the same news changes nothing."""
    sets = "".join(f", {name} = ?" for name in more)
    return change(f"UPDATE orders SET state = ?{sets} WHERE id = ? AND state IN ({', '.join('?' * len(old))})", new, *more.values(), order_id, *old) == 1


def shop_price(cost):
    return (Decimal(cost) * (100 + MARKUP) / 100).quantize(Decimal("0.01"), ROUND_CEILING)


def result(order):
    """order is our order from the API or from a webhook. reference is the order id of this store."""
    if order["status"] == "completed":
        text = (order.get("customer_text") or {}).get("en") or "Done."
        move(order["reference"], ("paid", "sent"), "done", tws_order=order["id"], message=text)
    elif order["status"] == "refunded" and move(order["reference"], ("paid", "sent", "done"), "refund", tws_order=order["id"]):
        print(f"refund {order['reference']}: {order.get('error')}", flush=True)
    else:
        move(order["reference"], ("paid",), "sent", tws_order=order["id"])


def carry(row):
    try:
        if row["state"] == "paid":
            # A repeat with the same reference returns the first order: a lost answer never buys twice.
            # The cap is what the customer has paid, so the store does not sell below cost.
            result(tws.orders.create(item_id=row["item"], reference=row["id"], max_unit_price_usd=row["price"], fields=json.loads(row["fields"])))
        else:
            result(tws.orders.get(row["tws_order"]))
    except TopupWholesaleError as error:
        print(f"{row['id']}: {error.code}", flush=True)
        if row["state"] == "paid" and error.code in FINAL and move(row["id"], ("paid",), "refund"):
            print(f"refund {row['id']}: {error.code}", flush=True)


def watch():
    """Prices once in five minutes, open orders every few seconds and right after a payment."""
    fresh = 0
    while True:
        try:
            if time.time() - fresh > 300:
                for item_id in ITEMS:
                    try:
                        goods[item_id] = tws.items.get(item_id)
                    except TopupWholesaleError as error:
                        print(f"item {item_id}: {error.code}", flush=True)
                        if error.code == "not_found":
                            goods.pop(item_id, None)
                fresh = time.time()
            for row in rows("SELECT * FROM orders WHERE state IN ('paid', 'sent') ORDER BY made"):
                carry(row)
        except Exception as error:  # the watcher must outlive any surprise
            print(f"watch: {error!r}", flush=True)
        wake.wait(EVERY)
        wake.clear()


def field(spec):
    name, label = html.escape(spec["key"]), html.escape(spec["label"])
    if spec.get("options"):
        options = "".join(f'<option value="{html.escape(o["value"])}">{html.escape(o["label"])}</option>' for o in spec["options"])
        return f'<label>{label} <select name="{name}">{options}</select></label>'
    return f'<label>{label} <input name="{name}" maxlength="120" required></label>'


def catalog():
    cards = []
    for item in list(goods.values()):
        # Passwords and long lists of servers need a page of their own, this store leaves such items out.
        if not item["in_stock"] or any(f["type"] == "password" or f.get("options_url") for f in item["fields"]):
            continue
        title = html.escape(f"{item['product_name']}, {item['name']}")
        cards.append(f'<form method="post" action="/buy"><h2>{title}</h2><input type="hidden" name="item" value="{html.escape(item["id"])}">'
                     f'{"".join(map(field, item["fields"]))}<button>Buy for {shop_price(item["price_usd"])} USD</button></form>')
    return "".join(cards) or "<p>Nothing is on sale right now.</p>"


class Store(BaseHTTPRequestHandler):
    timeout = 20  # a silent connection does not hold a thread
    server_version, sys_version = "store", ""

    def send(self, status, body="", place=None):
        page = f'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Store</title><body>{body}</body></html>'.encode()
        self.send_response(status)
        if place:
            self.send_header("Location", place)
        for name, value in {"Content-Type": "text/html; charset=utf-8", "Content-Length": str(len(page)), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
                            "X-Robots-Tag": "noindex" if self.path != "/" else "all"}.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(page)

    def do_GET(self):
        if self.path == "/":
            return self.send(200, catalog())
        found = re.fullmatch(r"/order/([A-Za-z0-9_-]{22})", self.path)
        order = found and rows("SELECT * FROM orders WHERE id = ?", found[1])
        if not order:
            return self.send(404, "<p>No such page.</p>")
        row = order[0]
        again = '<meta http-equiv="refresh" content="5">' if row["state"] in ("new", "paid", "sent") else ""
        message = f"<pre>{html.escape(row['message'])}</pre>" if row["state"] == "done" else ""
        self.send(200, f"{again}<h1>{html.escape(row['title'])}</h1><p>{STATES[row['state']]}</p>{message}")

    def do_POST(self):
        length = self.headers.get("Content-Length", "")
        if not length.isdigit() or int(length) > 100_000:
            return self.send(413)
        raw = self.rfile.read(int(length))
        page = {"/buy": self.buy, "/paid": self.paid, "/webhook": self.webhook}.get(self.path)
        return page(raw) if page else self.send(404)

    def buy(self, raw):
        form = {name: values[0].strip() for name, values in parse_qs(raw.decode("utf-8", "replace")).items()}
        item = goods.get(form.get("item"))
        if not item or not item["in_stock"]:
            return self.send(409, "<p>This item is not on sale right now.</p>")
        fields = {spec["key"]: form.get(spec["key"], "")[:120] for spec in item["fields"]}
        if not all(fields.values()):
            return self.send(400, "<p>Fill in every field.</p>")
        if fields:
            # A wrong ID is cheaper to catch before the payment. unsupported and unavailable do not stop the sale.
            try:
                if tws.players.check(item_id=item["id"], fields=fields)["status"] in ("not_found", "wrong_region"):
                    return self.send(400, "<p>The game does not know this player ID. Check it and try again.</p>")
            except TopupWholesaleError as error:
                if error.code == "bad_fields":
                    return self.send(400, "<p>Check the player ID and try again.</p>")
        # The id opens the page with the code, so it is random and long.
        order_id, price = secrets.token_urlsafe(16), shop_price(item["price_usd"])
        change("INSERT INTO orders (id, item, title, fields, price, state, made) VALUES (?, ?, ?, ?, ?, 'new', ?)",
               order_id, item["id"], f"{item['product_name']}, {item['name']}", json.dumps(fields), str(price), int(time.time()))
        # Your payment provider: here it takes the order and the amount in the address. Most of them want an invoice made through their API.
        self.send(303, place=f"{PAY_URL}?{urlencode({'order': order_id, 'amount': price})}")

    def paid(self, raw):
        # The answer of the payment provider: {"order": "...", "amount": "1.12"} signed with HMAC-SHA256. Yours may sign it another way.
        want = hmac.new(PAY_SECRET.encode(), raw, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(want.encode(), self.headers.get("X-Pay-Signature", "").encode()):
            return self.send(401)
        news = json.loads(raw)
        order = rows("SELECT price FROM orders WHERE id = ?", str(news["order"]))
        if not order or Decimal(str(news["amount"])) != Decimal(order[0]["price"]):
            print(f"payment does not match: {news['order']}", flush=True)
            return self.send(409)
        if move(str(news["order"]), ("new",), "paid"):
            wake.set()
        self.send(200)

    def webhook(self, raw):
        try:
            event = verify_webhook(raw, self.headers, WEBHOOK_SECRET)
        except TopupWholesaleError:
            return self.send(401)
        if event["event"] in ("order.completed", "order.refunded"):
            result(event["data"])
        self.send(200)

    def log_message(self, *args):
        """The default log writes addresses, and the address of an order opens its code."""


if sys.argv[1:2] == ["refunds"]:  # python3 store.py refunds: who is waiting for the money
    for one in rows("SELECT id, price, title FROM orders WHERE state = 'refund' ORDER BY made"):
        print(one["id"], one["price"], one["title"])
    raise SystemExit
if sys.argv[1:2] == ["refunded"]:  # python3 store.py refunded <order>: after you have sent the money back
    raise SystemExit(0 if move(sys.argv[2], ("refund",), "refunded") else "no such refund")

threading.Thread(target=watch, daemon=True).start()
server = ThreadingHTTPServer(("", int(env.get("PORT", "8080"))), Store)
print(f"started on {server.server_port}", flush=True)
server.serve_forever()
