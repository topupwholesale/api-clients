# Automatic delivery on FunPay: a plugin for the FunPay Cardinal bot. One file, Python standard library only.
# The bot and your golden_key stay on your machine. The plugin tells the bot what to buy from us and what to write in the order chat.
#   1. Copy this file into the plugins folder of FunPay Cardinal and restart the bot.
#   2. The first start writes storage/plugins/topup_wholesale.json. Put your API key and your lots into it:
#        {"api_key": "twk_live_...", "live": false, "lang": "ru",
#         "lots": [{"lot": "60 UC", "item_id": "cmxywpn8r02pirx9eoght53f2", "max_usd": "0.95"}]}
#      lot is the name of your FunPay offer, item_id is the first column of our price list, max_usd is your price cap for one piece.
#      The item id here is an example. An order for several pieces is left to you unless the lot has "max_quantity".
#   3. With "live": false nothing is bought and the buyer gets no message: for each new order of a listed lot the bot's
#      Telegram tells you what the plugin would buy. Set "live": true when every lot is matched to the right item.
# The file is read again when it changes, a restart is not needed. With a test key the plugin only watches, whatever "live" says.
import html
import json
import logging
import os
import re
import threading
import time
import urllib.error
import urllib.request
from decimal import Decimal, InvalidOperation

NAME = "Topup Wholesale"
VERSION = "1.0.0"
DESCRIPTION = "Автовыдача через topupwholesale.com: код в чат заказа, пополнение по ID после проверки игрока."
CREDITS = "topupwholesale.com"
UUID = "f2a0f14b-c72f-41da-b112-32c24b92d6d7"
SETTINGS_PAGE = False

CONFIG = os.path.join("storage", "plugins", "topup_wholesale.json")
STATE = os.path.join("storage", "plugins", "topup_wholesale_state.json")
EVERY = 5  # seconds between two looks at the open orders
ASK_HOURS = 24  # how long the plugin waits for the buyer's answer
MAX_REPLIES = 8  # questions to one buyer in one order, then the order is left to you
KEEP_DAYS = 7  # finished orders stay in the state file this long, so a repeated event buys nothing
YES = {"+", "++", "да", "верно", "yes", "ok", "ок"}
# These refusals pass by themselves: the balance is topped up, the key's daily limit starts again. Any other refusal is final.
LATER = {"insufficient_funds": "на балансе не хватает денег, после пополнения заказ уйдёт сам", "key_limit": "ключ API исчерпал лимит трат, заказ уйдёт сам, когда лимит обновится"}

log = logging.getLogger("FPC.topup_wholesale")
lock = threading.RLock()
wake = threading.Event()
box = {"bot": None, "worker": None, "api": None, "config": None, "stamp": None, "orders": None, "warned": set(), "notes": []}

TEXT = {
    "ru": {
        "ask": "Напишите {label} одним сообщением.",
        "pick": "Выберите {label} и пришлите одним сообщением: {options}.",
        "found": "{values}. Игрок: {name}. Если всё верно, отправьте +. Если нет, пришлите {label} заново.",
        "sure": "{values}. Если всё верно, отправьте +. Если нет, пришлите {label} заново.",
        "no_player": "Игрок с такими данными не найден. Проверьте и пришлите {label} ещё раз.",
        "region": "Этот аккаунт из другого региона, товар для него не подходит. Пришлите {label} заново или напишите продавцу.",
        "bad": "Значение не подошло. Пришлите {label} ещё раз.",
        "taken": "Принято, выполняю заказ.",
        "slow": "Заказ ещё выполняется. Напишу сюда, когда он закончится.",
        "done": "Заказ выполнен.",
        "failed": "Автоматически выполнить заказ не получилось. Продавец ответит вам в этом чате.",
    },
    "en": {
        "ask": "Send {label} in one message.",
        "pick": "Choose {label} and send it in one message: {options}.",
        "found": "{values}. Player: {name}. If this is right, send +. If not, send {label} again.",
        "sure": "{values}. If this is right, send +. If not, send {label} again.",
        "no_player": "No player was found with these details. Check them and send {label} again.",
        "region": "This account is from another region and the item does not fit it. Send {label} again or write to the seller.",
        "bad": "The value did not fit. Send {label} again.",
        "taken": "Got it, the order is on its way.",
        "slow": "The order is still in progress. I will write here when it ends.",
        "done": "The order is completed.",
        "failed": "The order could not be fulfilled automatically. The seller will answer you in this chat.",
    },
}
# What the seller reads in the bot's Telegram when an order is left to them.
WHY = {
    "out_of_stock": "позиции сейчас нет в наличии",
    "not_found": "позиции с таким item_id нет в каталоге",
    "item_not_found": "позиции с таким item_id нет в каталоге",
    "sku_not_found": "позиции с таким item_id нет в каталоге",
    "price_above_max": "наша цена {detail} $ выше вашего потолка {cap} $",
    "bad_quantity": "такое количество позиция не принимает",
    "plan_required": "на аккаунте Topup Wholesale нет тарифа",
    "account_blocked": "аккаунт Topup Wholesale заблокирован",
    "unauthorized": "ключ API не принят",
    "forbidden": "ключу API это запрещено (проверьте список IP ключа)",
    "refunded": "заказ не выполнен, деньги вернулись на баланс: {detail}",
    "password": "позиция просит пароль аккаунта игрока, такие заказы плагин не берёт",
    "quantity": "в заказе {detail} шт., а у лота в настройках потолок {cap}",
    "dialog": "покупатель не прислал подходящий ответ за {detail} сообщений",
    "expired": "покупатель не ответил за {detail} ч",
    "unsent": "заказ выполнен, но сообщение в чат не ушло. Результат в кабинете Topup Wholesale, заказ {detail}",
    "lost": "заказ {detail} у нас создан, но его состояние плагину не отдают. Посмотрите его в кабинете Topup Wholesale",
    "stuck": "запрос к Topup Wholesale не прошёл за {detail} ч. Посмотрите в кабинете заказ с вашим номером funpay-{order}",
}


def template():
    return {"api_key": "", "live": False, "lang": "ru", "lots": [{"lot": "название вашего лота", "item_id": "id позиции из прайса", "max_usd": "0.00"}]}


def write(path, value):
    """The whole file in one move and only for its owner: the config holds the API key."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    spare = path + ".tmp"
    with open(os.open(spare, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as out:
        json.dump(value, out, ensure_ascii=False, indent=1)
    os.replace(spare, path)


def money(value):
    try:
        number = Decimal(str(value))
    except InvalidOperation:
        return None
    return number if number.is_finite() and number > 0 else None


def settings():
    """The config file, read again when it changes. A file that does not parse leaves the plugin idle."""
    with lock:
        return read_settings()


def read_settings():
    try:
        stamp = os.stat(CONFIG).st_mtime_ns
    except OSError:
        write(CONFIG, template())
        log.warning("Написал %s: впишите ключ API и лоты.", CONFIG)
        return None
    if stamp == box["stamp"]:
        return box["config"]
    box["stamp"], box["config"] = stamp, None
    try:
        with open(CONFIG, encoding="utf-8") as file:
            raw = json.load(file)
        key, lots = str(raw.get("api_key") or ""), []
        for row in raw.get("lots") or []:
            name, cap = str(row.get("lot") or "").strip(), money(row.get("max_usd"))
            if name and row.get("item_id") and cap:
                lots.append({"lot": name, "item_id": str(row["item_id"]), "cap": str(cap), "many": max(1, int(row.get("max_quantity") or 1))})
            else:
                log.warning("Лот %r пропущен: нужны lot, item_id и max_usd больше нуля.", name)
        if not key.startswith("twk_"):
            log.warning("В %s нет ключа API.", CONFIG)
            return None
        box["config"] = {
            "key": key,
            "api": str(raw.get("api") or "https://topupwholesale.com/api/v1").rstrip("/"),
            # A test key gives test codes. A real buyer must never get one, so such a key only watches.
            "live": raw.get("live") is True and not key.startswith("twk_test_"),
            "lang": "en" if raw.get("lang") == "en" else "ru",
            "lots": lots,
        }
        log.info("Настройки прочитаны: лотов %d, режим %s.", len(lots), "боевой" if box["config"]["live"] else "наблюдение")
    except (OSError, ValueError, TypeError, AttributeError) as error:
        log.error("Не читается %s: %s", CONFIG, error)
    return box["config"]


def lot_for(description, lots):
    """The lot of the config that this order is for. Returns (lot, unclear).

    The name must stand in the order as whole words: «60 UC» is not found in «660 UC». Of several names the longest wins.
    Two names of the same length that point at different items are unclear, and then nothing is bought.
    """
    text, hits = description.casefold(), []
    for lot in lots:
        if re.search(r"(?<!\w)" + re.escape(lot["lot"].casefold()) + r"(?!\w)", text):
            hits.append(lot)
    if not hits:
        return None, False
    longest = max(len(hit["lot"]) for hit in hits)
    best = [hit for hit in hits if len(hit["lot"]) == longest]
    return (best[0], False) if len({hit["item_id"] for hit in best}) == 1 else (None, True)


def call(method, path, body=None):
    """One call to our API: (status, json, seconds to wait). Status 0 means no answer came."""
    config = box["api"]  # the settings this pass of the worker began with
    request = urllib.request.Request(
        config["api"] + path,
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {config['key']}", "Content-Type": "application/json", "User-Agent": f"topup-wholesale-funpay/{VERSION}"},
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as answer:
            return answer.status, json.load(answer), 0
    except urllib.error.HTTPError as refusal:
        pause = refusal.headers.get("Retry-After") or ""
        try:
            return refusal.code, json.load(refusal), int(pause) if pause.isdigit() else 0
        except ValueError:
            return refusal.code, {}, 0
    except (OSError, ValueError):
        return 0, {}, 0


def orders():
    if box["orders"] is None:
        try:
            with open(STATE, encoding="utf-8") as file:
                box["orders"] = json.load(file)
        except (OSError, ValueError):
            box["orders"] = {}
    return box["orders"]


def save():
    with lock:
        write(STATE, orders())


def tell_seller(text):
    """A line for the seller in the bot's Telegram. Without Telegram it stays in the bot's log."""
    log.warning(text)
    bot = box["bot"]
    try:
        if bot is not None and getattr(bot, "telegram", None):
            bot.telegram.send_notification("Topup Wholesale. " + html.escape(text))
    except Exception:  # the notification must not stop the delivery
        log.exception("Сообщение в Telegram не ушло.")


def say(entry, key, **values):
    """A message to the buyer in the order chat. True when FunPay took it."""
    text = values.pop("text", None) or TEXT[entry["lang"]][key].format(**values)
    try:
        return bool(box["bot"].send_message(entry["chat"], text, entry["buyer"]))
    except Exception:
        log.exception("Сообщение в чат заказа %s не ушло.", entry["order"])
        return False


def move(entry, state, **more):
    """Under the lock: the bot's thread may have cancelled the order in the meantime."""
    with lock:
        if entry["state"] == "cancelled":
            return False
        entry.update(more, state=state)
        save()
        return True


def leave(entry, why, detail="", cap=""):
    """The order is left to the seller: nothing more is bought for it. The buyer is told once, in live mode only."""
    if not move(entry, "failed", why=why):
        return
    reason = WHY.get(why, "отказ " + str(why)).format(detail=detail, cap=cap or entry["cap"], order=entry["order"])
    # After «expired» the buyer is silent, after «unsent» the order is fulfilled, after «stuck» and «lost» its end is not known:
    # «could not fulfil» would be wrong for each of them.
    told = entry["live"] and why not in ("expired", "unsent", "stuck", "lost") and say(entry, "failed")
    after = "Покупателю написано, что вы ответите в чате." if told else "Покупателю плагин ничего не писал." if not entry["live"] else "Покупателю об этом не написано."
    tell_seller(f"Заказ #{entry['order']} ({entry['buyer']}, «{entry['lot']}») оставлен вам: {reason}. {after}")


def label_of(field):
    return field["label"] or field["key"]


def ask(entry):
    field = entry["need"][len(entry["fields"])]
    entry["replies"] += 1
    if entry["replies"] > MAX_REPLIES:
        return leave(entry, "dialog", MAX_REPLIES)
    if field.get("options"):
        return say(entry, "pick", label=label_of(field), options=", ".join(option["label"] for option in field["options"]))
    return say(entry, "ask", label=label_of(field))


def again(entry, key):
    """The buyer starts over from the first field."""
    entry["fields"] = {}
    entry["replies"] += 1
    if entry["replies"] > MAX_REPLIES:
        return leave(entry, "dialog", MAX_REPLIES)
    if not move(entry, "ask"):
        return
    say(entry, key, label=label_of(entry["need"][0]))
    if len(entry["need"]) > 1 or entry["need"][0].get("options"):
        ask(entry)


def typed(entry):
    """What the buyer has entered, for the question before the purchase."""
    names = {option["value"]: option["label"] for field in entry["need"] for option in field.get("options") or []}
    return ", ".join(f"{label_of(field)}: {names.get(entry['fields'][field['key']], entry['fields'][field['key']])}" for field in entry["need"])


def first_look(entry):
    """A new order: is the item on sale under the cap, and what does it ask from the buyer."""
    if entry["qty"] > entry["many"]:
        return leave(entry, "quantity", entry["qty"], entry["many"])
    status, item, pause = call("GET", f"/items/{entry['item']}?lang={entry['lang']}")
    if status in (0, 429) or status >= 500:
        entry["after"] = time.time() + max(pause, EVERY)
        return
    if status != 200:
        return leave(entry, (item.get("error") or {}).get("code") or f"HTTP {status}")
    if not item["in_stock"]:
        return leave(entry, "out_of_stock")
    if Decimal(item["price_usd"]) > Decimal(entry["cap"]):
        return leave(entry, "price_above_max", item["price_usd"])
    if any(field["type"] == "password" for field in item["fields"]):
        return leave(entry, "password")
    name = f"{item['product_name']}, {item['name']}"
    if not entry["live"]:
        asks = ", ".join(label_of(field) for field in item["fields"]) or "ничего, выдал бы сразу"
        if move(entry, "watched"):
            tell_seller(f"Заказ #{entry['order']} ({entry['buyer']}, «{entry['lot']}»): купил бы «{name}», {entry['qty']} шт. по {item['price_usd']} $ "
                        f"при потолке {entry['cap']} $. У покупателя спросил бы: {asks}. Режим наблюдения: ничего не куплено, покупателю ничего не отправлено.")
        return
    # A long list (thousands of game servers) is not printed into the chat: the buyer types the value and we check it.
    entry["need"] = [{"key": field["key"], "label": field["label"], "options": field.get("options") if len(field.get("options") or []) <= 12 else None} for field in item["fields"]]
    if not entry["need"]:
        return move(entry, "buy") and buy(entry)
    if move(entry, "ask"):
        ask(entry)


def hear(entry):
    """The buyer's messages, one by one, while the plugin waits for an answer."""
    while entry["state"] in ("ask", "confirm"):
        with lock:
            if not entry["said"]:
                return
            text = entry["said"].pop(0).strip()
            save()
        if entry["state"] == "confirm":
            if text.casefold() in YES:
                if move(entry, "buy"):
                    say(entry, "taken")
                    buy(entry)
                return
            entry["fields"] = {}  # anything else is a new value for the first field
            move(entry, "ask")
        field = entry["need"][len(entry["fields"])]
        if field.get("options"):
            match = [option["value"] for option in field["options"] if text.casefold() in (str(option["value"]).casefold(), str(option["label"]).casefold())]
            if not match:
                ask(entry)
                continue
            text = match[0]
        entry["fields"][field["key"]] = text[:120]
        if len(entry["fields"]) < len(entry["need"]):
            move(entry, "ask")
            ask(entry)
        elif move(entry, "check"):
            check(entry)


def check(entry):
    """Looks the player up before the purchase: a top-up sent to a wrong but existing ID cannot be taken back."""
    status, found, pause = call("POST", "/players/check", {"item_id": entry["item"], "fields": entry["fields"]})
    if status in (0, 429) or status >= 500:
        entry["after"] = time.time() + max(pause, EVERY)
        return
    code = found.get("status") if status == 200 else (found.get("error") or {}).get("code")
    if code == "not_found":
        return again(entry, "no_player")
    if code == "wrong_region":
        return again(entry, "region")
    if code == "bad_fields":
        return again(entry, "bad")
    if status != 200:
        return leave(entry, code or f"HTTP {status}")
    entry["replies"] += 1
    if entry["replies"] > MAX_REPLIES:
        return leave(entry, "dialog", MAX_REPLIES)
    if move(entry, "confirm"):
        # unsupported and unavailable: the game gives no name, so the buyer reads their own input once more.
        say(entry, "found" if found.get("name") else "sure", values=typed(entry), name=found.get("name"), label=label_of(entry["need"][0]))


def buy(entry):
    """Places the order. The reference is the FunPay order number, so a repeat after a lost answer returns the first order."""
    with lock:
        if entry["state"] != "buy":
            return
    body = {"item_id": entry["item"], "reference": f"funpay-{entry['order']}", "max_unit_price_usd": entry["cap"], "fields": entry["fields"]}
    if entry["qty"] > 1:
        body["quantity"] = entry["qty"]
    status, made, pause = call("POST", "/orders", body)
    if status in (200, 201):
        if move(entry, "wait", tws=made["id"], number=made["number"], bought=time.time()):
            result(entry, made)
        else:  # the FunPay order was refunded or closed in the very second of the purchase
            tell_seller(f"Заказ #{entry['order']} ({entry['buyer']}) на FunPay отменён или закрыт, а покупка у нас уже сделана: заказ {made['number']}. Покупателю плагин результат не отправил.")
        return
    error = made.get("error") or {}
    code = error.get("code") or ("unauthorized" if status == 401 else "forbidden" if status == 403 else f"HTTP {status}")
    if code == "bad_fields" and entry["need"]:
        return again(entry, "bad")
    if not (status in (0, 429) or status >= 500 or code in LATER):
        return leave(entry, code, error.get("unit_price_usd") or "")
    # No answer, a pause on our side, an empty balance or a spent key limit: the same request goes again later.
    if time.time() - entry["at"] > ASK_HOURS * 3600:
        return leave(entry, "stuck", ASK_HOURS)
    entry["after"] = time.time() + max(pause, 60 if code in LATER else 15)
    if code in LATER and code not in entry["told"]:
        entry["told"].append(code)
        save()
        tell_seller(f"Заказ #{entry['order']} ({entry['buyer']}) ждёт: {LATER[code]}.")


def result(entry, order=None):
    """Our order to its end: the code or «credited» goes into the chat, a refund is left to the seller."""
    if order is None:
        status, order, pause = call("GET", f"/orders/{entry['tws']}")
        if status in (401, 403, 404):
            return leave(entry, "lost", f"{entry['number']} (HTTP {status})")
        if status != 200:
            entry["after"] = time.time() + max(pause, EVERY)
            return
    if order["status"] == "refunded":
        return leave(entry, "refunded", order.get("error") or "")
    if order["status"] != "completed":
        if time.time() - entry["bought"] > 180 and not entry["slow"]:
            entry["slow"] = True
            save()
            say(entry, "slow")
        return
    # Our ready text for the buyer: what was bought, the code and how to redeem it. It names neither us nor our price.
    text = (order.get("customer_text") or {}).get(entry["lang"]) or "\n".join(code["value"] for code in order.get("delivery") or []) or TEXT[entry["lang"]]["done"]
    if say(entry, "done", text=text):
        move(entry, "done")
        return
    entry["tries"] += 1
    entry["after"] = time.time() + 30
    save()
    if entry["tries"] >= 5:
        leave(entry, "unsent", order["number"])


STEPS = {"new": first_look, "check": check, "buy": buy, "wait": result}


def tick():
    config = settings()
    if not config:
        return
    box["api"] = config
    with lock:
        notes, box["notes"] = box["notes"], []
        now = time.time()
        for number in [number for number, entry in orders().items() if entry["state"] in ("done", "failed", "watched", "cancelled") and now - entry["at"] > KEEP_DAYS * 86400]:
            del orders()[number]
        todo = sorted(orders().values(), key=lambda entry: entry["at"])
    for text in notes:
        tell_seller(text)
    for entry in todo:
        try:
            if entry["state"] in ("ask", "confirm"):
                if time.time() - entry["at"] > ASK_HOURS * 3600:
                    leave(entry, "expired", ASK_HOURS)
                else:
                    hear(entry)
            elif entry["state"] in STEPS and entry.get("after", 0) <= time.time():
                STEPS[entry["state"]](entry)
        except Exception:  # one order must not stop the others
            log.exception("Заказ %s: шаг не выполнен, повторю.", entry["order"])
            entry["after"] = time.time() + 30


def work():
    while True:
        wake.wait(EVERY)
        wake.clear()
        try:
            tick()
        except Exception:
            log.exception("Обход заказов не выполнен, повторю.")


def on_start(bot, *args):
    box["bot"] = bot
    with lock:
        if box["worker"] is None or not box["worker"].is_alive():
            box["worker"] = threading.Thread(target=work, name="topup-wholesale", daemon=True)
            box["worker"].start()


def status_of(order):
    return getattr(getattr(order, "status", None), "name", "PAID")


def number_of(order):
    """The FunPay order number in the characters our reference takes."""
    return re.sub(r"[^A-Za-z0-9._:-]", "", str(order.id))


def on_order(bot, event, *args):
    """A new paid order. The handler only writes it down: the bot's loop must not wait for our API or for Telegram."""
    on_start(bot)
    config, order = settings(), event.order
    if not config or status_of(order) in ("REFUNDED", "PARTIALLY_REFUNDED"):
        return
    lot, unclear = lot_for(str(order.description or ""), config["lots"])
    number = number_of(order)
    if unclear:
        with lock:
            if number not in box["warned"]:
                box["warned"].add(number)
                box["notes"].append(f"Заказ #{number} («{order.description}») подходит под два лота настроек с разными позициями. Ничего не куплено, уточните названия в lots.")
        wake.set()
        return
    if not lot:
        return
    with lock:
        if number in orders():
            return  # the bot told us about this order before
        quantity = int(getattr(order, "amount", None) or 1)
        entry = {
            "order": number, "chat": order.chat_id, "buyer": str(order.buyer_username or ""), "buyer_id": str(getattr(order, "buyer_id", "")),
            "lot": lot["lot"], "item": lot["item_id"], "cap": lot["cap"], "qty": quantity, "many": lot["many"], "live": config["live"], "lang": config["lang"],
            "state": "new", "at": time.time(), "need": [], "fields": {}, "said": [], "told": [], "replies": 0, "tries": 0, "slow": False,
        }
        orders()[number] = entry
        save()
    wake.set()


def on_message(bot, event, *args):
    """A message of a buyer whose order waits for an answer."""
    on_start(bot)
    message = event.message
    text = getattr(message, "text", None)
    if not text or getattr(message, "by_bot", False) or getattr(getattr(message, "type", None), "name", "NON_SYSTEM") != "NON_SYSTEM":
        return
    with lock:
        waiting = [entry for entry in orders().values() if entry["state"] in ("ask", "check", "confirm") and entry["buyer_id"] == str(message.author_id)]
        if not waiting:
            return
        min(waiting, key=lambda entry: entry["at"])["said"].append(text[:300])
        save()
    wake.set()


def on_status(bot, event, *args):
    """The FunPay order was refunded or closed before the purchase: nothing is bought for it any more."""
    if status_of(event.order) not in ("REFUNDED", "PARTIALLY_REFUNDED", "CLOSED"):
        return
    with lock:
        entry = orders().get(number_of(event.order))
        if entry and entry["state"] in ("new", "ask", "check", "confirm", "buy"):
            entry["state"] = "cancelled"
            save()


BIND_TO_PRE_INIT = [on_start]
BIND_TO_NEW_ORDER = [on_order]
BIND_TO_NEW_MESSAGE = [on_message]
BIND_TO_ORDER_STATUS_CHANGED = [on_status]
BIND_TO_DELETE = None
