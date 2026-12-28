# Receive our webhooks: check the signature, answer at once, handle each event one time.
# Python 3.9 or newer, standard library only.
#   TWS_WEBHOOK_SECRET=whsec_... PORT=8080 python3 webhook.py
import hashlib
import hmac
import json
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SECRET = os.environ.get("TWS_WEBHOOK_SECRET", "")
# With an empty secret anyone could sign an event, so the server does not start without one.
if not SECRET:
    raise SystemExit("Set TWS_WEBHOOK_SECRET: the signing secret of your webhook address.")
# Ids of the events already handled. Here they live in memory: keep them in your database.
handled = set()


def number(text: str) -> int:
    """A header that must be a plain number. -1 for anything else."""
    return int(text) if text.isascii() and text.isdigit() and len(text) <= 12 else -1


def is_ours(raw: bytes, headers) -> bool:
    """raw is the body exactly as it arrived, before json.loads."""
    timestamp = headers.get("x-tws-timestamp", "")
    if number(timestamp) < 0 or abs(time.time() - number(timestamp)) > 300:  # older than five minutes
        return False
    want = "sha256=" + hmac.new(SECRET.encode(), timestamp.encode() + b"." + raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want.encode(), headers.get("x-tws-signature", "").encode())


def handle(event: dict) -> None:
    name, data = event["event"], event["data"]
    if name == "order.completed":
        # Deliver to your customer. data is the order: codes are in delivery, a ready message in customer_text.
        print(f"completed {data['reference']}{' (test)' if event['test'] else ''}", flush=True)
    elif name == "order.refunded":
        # Not fulfilled, the money is back on your balance: refund your customer.
        print(f"refunded {data['reference']}: {data['error']}", flush=True)
    elif name == "balance.low":
        print(f"balance is low: {data['balance_usd']}", flush=True)
    else:
        # New events may appear. Answer 2xx to the ones you do not know.
        print(f"skipped {name}", flush=True)


class Hook(BaseHTTPRequestHandler):
    def do_POST(self):
        length = number(self.headers.get("content-length", ""))
        raw = self.rfile.read(length) if 0 <= length <= 1_000_000 else b""
        if not is_ours(raw, self.headers):
            self.send_response(401)
            self.end_headers()
            return
        # Answer first: we wait 10 seconds, then send the event again. Do the slow work after.
        self.send_response(200)
        self.end_headers()
        self.wfile.flush()
        event = json.loads(raw)
        if event["id"] in handled:  # a repeat carries the same id
            return
        handled.add(event["id"])
        handle(event)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    server = ThreadingHTTPServer(("", int(os.environ.get("PORT", "8080"))), Hook)
    print("listening", flush=True)
    server.serve_forever()
