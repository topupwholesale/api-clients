# Topup Wholesale for Python

Client for the Topup Wholesale API: game top-ups, gift cards and keys at wholesale prices. Python 3.9 or newer, no dependencies, types inside, a client for asyncio: AsyncTopupWholesale.

    pip install topup-wholesale

```python
import os

from topup_wholesale import TopupWholesale, TopupWholesaleError

tws = TopupWholesale(os.environ["TWS_KEY"])


# item: which pack to buy, order_id: the order of your store, player: what the customer typed.
def buy(item, order_id, player):
    try:
        order = tws.orders.create(
            item_id=item["id"],
            reference=order_id,  # the same id again returns the first order, nothing is bought twice
            max_unit_price_usd=item["price_usd"],  # if our price is higher now, nothing is charged
            fields={"userid": player},
        )
        done = tws.orders.wait(order["id"])
        return done["status"]  # completed, refunded, or processing after three minutes
    except TopupWholesaleError as error:
        return error.code  # out_of_stock, insufficient_funds, bad_fields
```

A test key (twk_test_...) has its own money and the same catalog. Every method, webhooks and errors: https://topupwholesale.com/api-docs/sdk
