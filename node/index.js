// The hand-written part of the Node library. The methods below it are generated from the API description (scripts/sdk-build.ts).
const BASE = "https://topupwholesale.com/api/v1";
const sleep = (ms, signal) => new Promise((done, fail) => {
  if (signal?.aborted) return fail(signal.reason);
  const stop = () => { clearTimeout(timer); fail(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); done(); }, ms);
  signal?.addEventListener("abort", stop, { once: true });
});

/** An answer with an error code, or no answer at all (code "connection"). Decide by `code`. */
export class TopupWholesaleError extends Error {
  constructor(code, message, status = 0, details = {}) {
    super(message);
    this.name = "TopupWholesaleError";
    this.code = code;
    /** HTTP status, 0 when there was no answer. */
    this.status = status;
    /** Name it to support. */
    this.requestId = details.request_id ?? null;
    /** Everything the API put into `error`: unit_price_usd, fields, balance_usd and so on. */
    this.details = details;
  }
}

class Http {
  #key; #base; #timeout; #retries; #maxWait; #fetch;
  constructor({ apiKey, baseUrl = BASE, timeoutMs = 30_000, retries = 4, maxWaitMs = 60_000, fetch: own } = {}) {
    // The key spends money. In a page or in an app anyone can read it.
    if (typeof document !== "undefined" || globalThis.navigator?.product === "ReactNative") throw new Error("topup-wholesale works on a server only: in a browser or an app everyone can take your API key.");
    if (typeof apiKey !== "string" || !/^twk_[A-Za-z0-9_-]{8,}$/.test(apiKey)) throw new Error("apiKey is missing or is not a Topup Wholesale key: it starts with twk_ or twk_test_.");
    const url = new URL(baseUrl);
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("baseUrl must be https: the key would travel in clear text.");
    this.#key = apiKey; this.#base = baseUrl.replace(/\/+$/, ""); this.#timeout = timeoutMs; this.#retries = retries; this.#maxWait = maxWaitMs;
    this.#fetch = own ?? globalThis.fetch;
  }
  /** safe: a repeat cannot do the thing twice, so a lost connection is repeated too. */
  async call(method, path, { query, body, safe, signal } = {}) {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(query ?? {})) if (value !== undefined && value !== null) search.set(name, value instanceof Date ? value.toISOString() : String(value));
    const url = `${this.#base}${path}${search.size ? `?${search}` : ""}`;
    for (let attempt = 0; ; attempt++) {
      let res, text, lost;
      const limit = AbortSignal.timeout(this.#timeout);
      try {
        res = await this.#fetch(url, {
          method, redirect: "manual", // a redirect must not carry the key to another address
          headers: { Authorization: `Bearer ${this.#key}`, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: signal ? AbortSignal.any([signal, limit]) : limit,
        });
        text = await res.text();
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        lost = error;
      }
      if (!lost && res.ok) {
        try { return JSON.parse(text); } catch { throw new TopupWholesaleError("bad_answer", "The answer is not JSON.", res.status); }
      }
      let details = {};
      if (!lost) try { details = JSON.parse(text).error ?? {}; } catch { /* a page of a proxy, not our JSON */ }
      // 429 means the request was not taken: any method may repeat it. After 5xx and a lost connection only the safe ones may.
      const again = lost ? safe : res.status === 429 || (res.status >= 500 && safe && details.code !== "orders_off");
      const asked = (Number(details.retry_after) || Number(res?.headers.get("retry-after")) || 0) * 1000;
      if (!again || attempt >= this.#retries || asked > this.#maxWait) {
        if (lost) throw Object.assign(new TopupWholesaleError("connection", `No answer from ${new URL(this.#base).host}: ${lost.name === "TimeoutError" ? `${this.#timeout} ms passed` : lost.message}`), { cause: lost });
        throw new TopupWholesaleError(details.code ?? `http_${res.status}`, details.message ?? `HTTP ${res.status}`, res.status, details);
      }
      await sleep((asked || Math.min(500 * 2 ** attempt, 8000)) + Math.random() * 300, signal);
    }
  }
  /** Walks through all pages. New rows push the old ones to the next page, so a row seen before is skipped. */
  async *pages(path, key, max, params = {}, signal) {
    const seen = new Set(), limit = params.limit ?? max;
    for (let page = params.page ?? 1; ; page++) {
      const answer = await this.call("GET", path, { query: { ...params, page, limit }, safe: true, signal });
      for (const row of answer[key]) { if (row.id !== undefined && seen.has(row.id)) continue; seen.add(row.id); yield row; }
      if (!answer[key].length || page * answer.limit >= answer.total) return;
    }
  }
  /** Asks for the order until it is closed or the time is over. */
  async wait(id, { timeoutMs = 180_000, everyMs = 3000, signal } = {}) {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const order = await this.call("GET", `/orders/${encodeURIComponent(id)}`, { safe: true, signal });
      if (order.status !== "processing" || Date.now() + everyMs > end) return order;
      await sleep(everyMs, signal);
    }
  }
}

/**
 * Checks the signature of a webhook and returns the event. body is the raw request body, before JSON.parse.
 * Works in Node, Deno, Bun and edge runtimes. Throws TopupWholesaleError with the code bad_signature.
 */
export async function verifyWebhook({ body, headers, secret, toleranceSec = 300 }) {
  const refuse = (why) => { throw new TopupWholesaleError("bad_signature", why); };
  if (!secret) throw new Error("secret is empty: anyone could sign an event.");
  if (typeof body !== "string" && !(body instanceof Uint8Array)) throw new Error("body must be the raw request body, a string or bytes. A parsed object does not fit: the signature covers the bytes.");
  const header = (name) => String((typeof headers.get === "function" ? headers.get(name) : headers[name] ?? Object.entries(headers).find(([k]) => k.toLowerCase() === name)?.[1]) ?? "");
  const time = header("x-tws-timestamp"), signature = header("x-tws-signature");
  if (!/^\d+$/.test(time) || Math.abs(Date.now() / 1000 - Number(time)) > toleranceSec) refuse("The timestamp is missing or too old.");
  const hex = /^sha256=([0-9a-f]{64})$/.exec(signature)?.[1];
  if (!hex) refuse("The signature is missing.");
  const utf8 = new TextEncoder(), raw = typeof body === "string" ? utf8.encode(body) : body, head = utf8.encode(`${time}.`);
  const data = new Uint8Array(head.length + raw.length); data.set(head); data.set(raw, head.length);
  const key = await crypto.subtle.importKey("raw", utf8.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16));
  if (!(await crypto.subtle.verify("HMAC", key, bytes, data))) refuse("The signature does not match.");
  return JSON.parse(new TextDecoder().decode(raw));
}

class Products {
  #http;
  constructor(http) { this.#http = http; }
  list(params = {}, { signal } = {}) { return this.#http.call("GET", `/products`, { query: params, safe: true, signal }); }
  all(params = {}, { signal } = {}) { return this.#http.pages("/products", "products", 200, params, signal); }
  get(kind, slug, params = {}, { signal } = {}) { return this.#http.call("GET", `/products/${encodeURIComponent(kind)}/${encodeURIComponent(slug)}`, { query: params, safe: true, signal }); }
}
class Items {
  #http;
  constructor(http) { this.#http = http; }
  get(id, params = {}, { signal } = {}) { return this.#http.call("GET", `/items/${encodeURIComponent(id)}`, { query: params, safe: true, signal }); }
}
class Skins {
  #http;
  constructor(http) { this.#http = http; }
  list(params = {}, { signal } = {}) { return this.#http.call("GET", `/skins`, { query: params, safe: true, signal }); }
  all(params = {}, { signal } = {}) { return this.#http.pages("/skins", "items", 1000, params, signal); }
}
class Players {
  #http;
  constructor(http) { this.#http = http; }
  check(params, { signal } = {}) { return this.#http.call("POST", `/players/check`, { body: params, safe: true, signal }); }
}
class Orders {
  #http;
  constructor(http) { this.#http = http; }
  create(params, { signal } = {}) { return this.#http.call("POST", `/orders`, { body: params, safe: true, signal }); }
  get(id, { signal } = {}) { return this.#http.call("GET", `/orders/${encodeURIComponent(id)}`, { safe: true, signal }); }
  wait(id, options = {}) { return this.#http.wait(id, options); }
  list(params = {}, { signal } = {}) { return this.#http.call("GET", `/orders`, { query: params, safe: true, signal }); }
  all(params = {}, { signal } = {}) { return this.#http.pages("/orders", "orders", 100, params, signal); }
  cancel(id, { signal } = {}) { return this.#http.call("POST", `/orders/${encodeURIComponent(id)}/cancel`, { body: {}, signal }); }
  claim(id, params, { signal } = {}) { return this.#http.call("POST", `/orders/${encodeURIComponent(id)}/claim`, { body: params, signal }); }
}
class Links {
  #http;
  constructor(http) { this.#http = http; }
  create(params, { signal } = {}) { return this.#http.call("POST", `/links`, { body: params, safe: true, signal }); }
  list(params = {}, { signal } = {}) { return this.#http.call("GET", `/links`, { query: params, safe: true, signal }); }
  all(params = {}, { signal } = {}) { return this.#http.pages("/links", "links", 500, params, signal); }
  get(id, { signal } = {}) { return this.#http.call("GET", `/links/${encodeURIComponent(id)}`, { safe: true, signal }); }
  cancel(id, { signal } = {}) { return this.#http.call("POST", `/links/${encodeURIComponent(id)}/cancel`, { body: {}, signal }); }
}
class Webhooks {
  #http;
  constructor(http) { this.#http = http; }
  list({ signal } = {}) { return this.#http.call("GET", `/webhooks`, { safe: true, signal }); }
  create(params, { signal } = {}) { return this.#http.call("POST", `/webhooks`, { body: params, signal }); }
  get(id, { signal } = {}) { return this.#http.call("GET", `/webhooks/${encodeURIComponent(id)}`, { safe: true, signal }); }
  update(id, params = {}, { signal } = {}) { return this.#http.call("POST", `/webhooks/${encodeURIComponent(id)}`, { body: params, signal }); }
  delete(id, { signal } = {}) { return this.#http.call("POST", `/webhooks/${encodeURIComponent(id)}/delete`, { body: {}, signal }); }
  replaceSecret(id, { signal } = {}) { return this.#http.call("POST", `/webhooks/${encodeURIComponent(id)}/secret`, { body: {}, signal }); }
  test(id, { signal } = {}) { return this.#http.call("POST", `/webhooks/${encodeURIComponent(id)}/test`, { body: {}, signal }); }
  deliveries(params = {}, { signal } = {}) { return this.#http.call("GET", `/webhooks/deliveries`, { query: params, safe: true, signal }); }
  allDeliveries(params = {}, { signal } = {}) { return this.#http.pages("/webhooks/deliveries", "deliveries", 100, params, signal); }
  retry(id, { signal } = {}) { return this.#http.call("POST", `/webhooks/deliveries/${encodeURIComponent(id)}/retry`, { body: {}, signal }); }
}
class Deposits {
  #http;
  constructor(http) { this.#http = http; }
  create(params, { signal } = {}) { return this.#http.call("POST", `/deposits`, { body: params, safe: params.reference != null, signal }); }
  get(id, { signal } = {}) { return this.#http.call("GET", `/deposits/${encodeURIComponent(id)}`, { safe: true, signal }); }
  claim(params, { signal } = {}) { return this.#http.call("POST", `/deposits/claim`, { body: params, signal }); }
}
class Transactions {
  #http;
  constructor(http) { this.#http = http; }
  list(params = {}, { signal } = {}) { return this.#http.call("GET", `/transactions`, { query: params, safe: true, signal }); }
  all(params = {}, { signal } = {}) { return this.#http.pages("/transactions", "transactions", 200, params, signal); }
}

export class TopupWholesale {
  #http;
  constructor(options) {
    this.#http = new Http(options);
    this.products = new Products(this.#http);
    this.items = new Items(this.#http);
    this.skins = new Skins(this.#http);
    this.players = new Players(this.#http);
    this.orders = new Orders(this.#http);
    this.links = new Links(this.#http);
    this.webhooks = new Webhooks(this.#http);
    this.deposits = new Deposits(this.#http);
    this.transactions = new Transactions(this.#http);
  }
  balance({ signal } = {}) { return this.#http.call("GET", `/balance`, { safe: true, signal }); }
  pricelist(params = {}, { signal } = {}) { return this.#http.call("GET", `/pricelist`, { query: params, safe: true, signal }); }
  rates({ signal } = {}) { return this.#http.call("GET", `/rates`, { safe: true, signal }); }
  status({ signal } = {}) { return this.#http.call("GET", `/status`, { safe: true, signal }); }
  networks({ signal } = {}) { return this.#http.call("GET", `/networks`, { safe: true, signal }); }
}
export const VERSION = "1.0.0";
