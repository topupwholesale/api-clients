# Keep the prices of your shop in step with ours: the whole list on the first run, then only what changed.
# Python 3.9 or newer, standard library only. Run it every few minutes.
#   TWS_KEY=twk_... python3 pricelist.py [markup_percent] [kind]
#   TWS_KEY=twk_... python3 pricelist.py 12 top-ups
import csv
import json
import os
import sys
import urllib.parse
import urllib.request

API = os.environ.get("TWS_API", "https://topupwholesale.com/api/v1")
KEY = os.environ["TWS_KEY"]
MARKUP = int(sys.argv[1]) if len(sys.argv) > 1 else 10
KIND = sys.argv[2] if len(sys.argv) > 2 else ""  # one section, for example top-ups or gift-cards. Empty: the whole catalog
STORE = "prices.json"  # your database stands here: items by id and the mark of the last answer


def your_price(cost: str) -> str:
    """Our price is a string like "0.936". Count in thousandths of a dollar, round your price up to a cent."""
    cents = -(-round(float(cost) * 1000) * (100 + MARKUP) // 1000)
    return f"{cents / 100:.2f}"


def main():
    store = {"since": "", "items": {}}
    if os.path.exists(STORE):
        with open(STORE, encoding="utf-8") as saved:
            store = json.load(saved)

    query = {}
    if KIND:
        query["kind"] = KIND
    if store["since"]:
        query["since"] = store["since"]  # only what changed after the last run
    req = urllib.request.Request(f"{API}/pricelist?{urllib.parse.urlencode(query)}", headers={"Authorization": f"Bearer {KEY}"})
    with urllib.request.urlopen(req, timeout=60) as res:
        price_list = json.load(res)

    items = store["items"]
    for item in price_list["items"]:
        items[item["id"]] = {
            "product": item["product_name"],
            "name": item["name"],
            "region": item["region"],
            "cost_usd": item["price_usd"],
            "price_usd": your_price(item["price_usd"]),
            "in_stock": item["in_stock"],  # False: hide the item, an order for it is refused
        }
    # Gone from our catalog: take them off sale.
    for item_id in price_list["removed"]:
        items.pop(item_id, None)
    # The item has another id now. The old one still works in orders, but prices come under the new one.
    for move in price_list["moved"]:
        old = items.pop(move["from"], None)
        if old and move["to"] not in items:
            items[move["to"]] = old
    store["since"] = price_list["next_since"]
    with open(STORE, "w", encoding="utf-8") as saved:
        json.dump(store, saved)

    with open("prices.csv", "w", newline="", encoding="utf-8") as out:
        table = csv.writer(out, lineterminator="\n")
        table.writerow(["id", "product", "item", "region", "cost_usd", "price_usd", "in_stock"])
        for item_id, item in items.items():
            table.writerow([item_id, item["product"], item["name"], item["region"], item["cost_usd"], item["price_usd"], "yes" if item["in_stock"] else "no"])

    print(f"changed {len(price_list['items'])}, removed {len(price_list['removed'])}, moved {len(price_list['moved'])}, in the shop {len(items)}")


if __name__ == "__main__":
    main()
