# The hand-written part of the Python library. The rest is generated from the API description (scripts/sdk-build.ts).
from __future__ import annotations

import hashlib
import hmac
import http.client
import json
import random
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Iterator, Mapping, Optional, Union

BASE = "https://topupwholesale.com/api/v1"


class TopupWholesaleError(Exception):
    """An answer with an error code, or no answer at all (code "connection"). Decide by ``code``."""

    def __init__(self, code: str, message: str, status: int = 0, details: Optional[Dict[str, Any]] = None) -> None:
        super().__init__(message)
        self.code = code
        #: HTTP status, 0 when there was no answer.
        self.status = status
        #: Everything the API put into ``error``: unit_price_usd, fields, balance_usd and so on.
        self.details = details or {}
        #: Name it to support.
        self.request_id: Optional[str] = self.details.get("request_id")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    # A redirect must not carry the key to another address.
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


def _seconds(value: Any) -> float:
    try:
        return float(value or 0)
    except ValueError:
        return 0.0


def _error_of(raw: bytes) -> Dict[str, Any]:
    try:
        error = json.loads(raw)["error"]
        return error if isinstance(error, dict) else {}
    except (ValueError, KeyError, TypeError):
        return {}  # a page of a proxy, not our JSON


class _Http:
    def __init__(self, api_key: str, base_url: str = BASE, timeout: float = 30, retries: int = 4, max_wait: float = 60) -> None:
        if not isinstance(api_key, str) or not re.fullmatch(r"twk_[A-Za-z0-9_-]{8,}", api_key):
            raise ValueError("api_key is missing or is not a Topup Wholesale key: it starts with twk_ or twk_test_.")
        url = urllib.parse.urlsplit(base_url)
        if url.scheme != "https" and url.hostname not in ("localhost", "127.0.0.1", "::1"):
            raise ValueError("base_url must be https: the key would travel in clear text.")
        self._key, self._base, self._host = api_key, base_url.rstrip("/"), url.netloc
        self._timeout, self._retries, self._max_wait = timeout, retries, max_wait
        self._opener = urllib.request.build_opener(_NoRedirect)

    def __repr__(self) -> str:  # the key never gets into a log this way
        return f"<TopupWholesale {self._host}>"

    def call(self, method: str, path: str, query: Optional[Mapping[str, Any]] = None, body: Optional[Mapping[str, Any]] = None, safe: bool = False) -> Any:
        """safe: a repeat cannot do the thing twice, so a lost connection is repeated too."""
        given = {name: value.isoformat() if hasattr(value, "isoformat") else value for name, value in (query or {}).items() if value is not None}
        url = self._base + path + (f"?{urllib.parse.urlencode(given)}" if given else "")
        headers = {"Authorization": f"Bearer {self._key}", "Accept": "application/json", "User-Agent": "topup-wholesale-python"}
        data = None
        if body is not None:
            data = json.dumps({name: value for name, value in body.items() if value is not None}).encode()
            headers["Content-Type"] = "application/json"
        attempt = 0
        while True:
            details: Dict[str, Any] = {}
            lost: Optional[BaseException] = None
            status, asked = 0, 0.0
            try:
                with self._opener.open(urllib.request.Request(url, data=data, headers=headers, method=method), timeout=self._timeout) as answer:
                    raw = answer.read()
                try:
                    return json.loads(raw)
                except ValueError:
                    raise TopupWholesaleError("bad_answer", "The answer is not JSON.", answer.status) from None
            except urllib.error.HTTPError as error:
                status, asked = error.code, _seconds(error.headers.get("Retry-After"))
                try:
                    details = _error_of(error.read())
                except (OSError, http.client.HTTPException):
                    pass
                asked = _seconds(details.get("retry_after")) or asked
            except (OSError, http.client.HTTPException) as error:  # URLError and timeouts are OSError
                lost = error
            # 429 means the request was not taken: any method may repeat it. After 5xx and a lost connection only the safe ones may.
            again = safe if lost else status == 429 or (status >= 500 and safe and details.get("code") != "orders_off")
            if not again or attempt >= self._retries or asked > self._max_wait:
                if lost:
                    raise TopupWholesaleError("connection", f"No answer from {self._host}: {lost}") from lost
                raise TopupWholesaleError(details.get("code", f"http_{status}"), details.get("message", f"HTTP {status}"), status, details)
            time.sleep((asked or min(0.5 * 2**attempt, 8)) + random.random() * 0.3)
            attempt += 1

    def pages(self, path: str, key: str, most: int, params: Dict[str, Any]) -> Iterator[Any]:
        """Walks through all pages. New rows push the old ones to the next page, so a row seen before is skipped."""
        seen, page, limit = set(), params.get("page") or 1, params.get("limit") or most
        while True:
            answer = self.call("GET", path, query={**params, "page": page, "limit": limit}, safe=True)
            for row in answer[key]:
                if row.get("id") is not None and row["id"] in seen:
                    continue
                seen.add(row.get("id"))
                yield row
            if not answer[key] or page * answer["limit"] >= answer["total"]:
                return
            page += 1

    def wait(self, order_id: Union[str, int], timeout: float, every: float) -> Any:
        end = time.monotonic() + timeout
        while True:
            order = self.call("GET", f"/orders/{_part(order_id)}", safe=True)
            if order["status"] != "processing" or time.monotonic() + every > end:
                return order
            time.sleep(every)


def _part(value: Any) -> str:
    return urllib.parse.quote(str(value), safe="")


def verify_webhook(body: Union[bytes, str], headers: Mapping[str, str], secret: str, tolerance: int = 300) -> Any:
    """Checks the signature of a webhook and returns the event. body is the raw request body, before json.loads.

    Raises TopupWholesaleError with the code bad_signature.
    """
    if not secret:
        raise ValueError("secret is empty: anyone could sign an event.")
    if not isinstance(body, (bytes, str)):
        raise TypeError("body must be the raw request body. A parsed object does not fit: the signature covers the bytes.")
    raw = body.encode() if isinstance(body, str) else body
    low = {str(name).lower(): value for name, value in headers.items()}
    stamp, signature = str(low.get("x-tws-timestamp", "")), str(low.get("x-tws-signature", ""))
    if not re.fullmatch(r"[0-9]{1,12}", stamp) or abs(time.time() - int(stamp)) > tolerance:
        raise TopupWholesaleError("bad_signature", "The timestamp is missing or too old.")
    want = "sha256=" + hmac.new(secret.encode(), stamp.encode() + b"." + raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(want.encode(), signature.encode()):
        raise TopupWholesaleError("bad_signature", "The signature does not match.")
    return json.loads(raw)
