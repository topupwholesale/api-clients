package topupwholesale

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"
)

const testKey = "twk_test_abcdefgh12345678"

func fake(t *testing.T, handler http.HandlerFunc) *Client {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	c, err := New(testKey, WithBaseURL(server.URL+"/api/v1"))
	if err != nil {
		t.Fatal(err)
	}
	c.Retries, c.MaxWait = 2, 2*time.Second
	return c
}

func TestKeyAndAddress(t *testing.T) {
	for _, key := range []string{"", "sk_live_123456789", testKey + "\n"} {
		if _, err := New(key); err == nil {
			t.Errorf("key %q was accepted", key)
		}
	}
	if _, err := New(testKey, WithBaseURL("http://example.com/api/v1")); err == nil {
		t.Error("http was accepted")
	}
	c, _ := New(testKey)
	if text := fmt.Sprintf("%v %+v %#v", c, c, c); strings.Contains(text, "abcdefgh") {
		t.Error("the key is visible in a log")
	}
}

func TestOrderIsRepeatedAfterLostConnection(t *testing.T) {
	calls := 0
	c := fake(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		body, _ := io.ReadAll(r.Body)
		if got := string(body); got != `{"item_id":"i1","reference":"r1","fields":{"userid":"5123"},"max_unit_price_usd":"1.20"}` {
			t.Errorf("body %s", got)
		}
		if r.URL.Path != "/api/v1/orders" || r.Header.Get("Authorization") != "Bearer "+testKey {
			t.Errorf("%s %s", r.URL.Path, r.Header.Get("Authorization"))
		}
		if calls == 1 {
			conn, _, _ := w.(http.Hijacker).Hijack()
			conn.Close()
			return
		}
		io.WriteString(w, `{"id":"o1","number":7,"status":"processing","delivery":null}`)
	})
	order, err := c.CreateOrder(context.Background(), NewOrder{ItemID: "i1", Reference: "r1", Fields: map[string]string{"userid": "5123"}, MaxUnitPriceUSD: "1.20"})
	if err != nil || order.ID != "o1" || order.Number != 7 || calls != 2 {
		t.Fatalf("%+v %v, calls %d", order, err, calls)
	}
}

func TestUnsafeMethodIsNotRepeated(t *testing.T) {
	calls := 0
	c := fake(t, func(w http.ResponseWriter, r *http.Request) { calls++; w.WriteHeader(502) })
	_, err := c.CancelOrder(context.Background(), "o1")
	if ErrorCode(err) != "http_502" || calls != 1 {
		t.Fatalf("%v, calls %d", err, calls)
	}
}

func TestErrorAndRetryAfter(t *testing.T) {
	calls := 0
	c := fake(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		if calls == 1 {
			w.WriteHeader(429)
			io.WriteString(w, `{"error":{"code":"rate_limited","message":"Slow down","request_id":"q0","retry_after":1}}`)
			return
		}
		w.WriteHeader(409)
		io.WriteString(w, `{"error":{"code":"price_above_max","message":"m","request_id":"q1","unit_price_usd":"1.30"}}`)
	})
	_, err := c.ClaimOrder(context.Background(), "o 1/2", NewClaim{Reason: "used"})
	e, ok := err.(*Error)
	if !ok || e.Code != "price_above_max" || e.Status != 409 || e.RequestID != "q1" || e.Details["unit_price_usd"] != "1.30" || calls != 2 {
		t.Fatalf("%+v, calls %d", err, calls)
	}
}

func TestRedirectDoesNotCarryTheKey(t *testing.T) {
	c := fake(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/balance" {
			t.Error("the redirect was followed")
		}
		http.Redirect(w, r, "/elsewhere", http.StatusFound)
	})
	if _, err := c.Balance(context.Background()); ErrorCode(err) != "http_302" {
		t.Fatal(err)
	}
}

func TestQueries(t *testing.T) {
	var got string
	c := fake(t, func(w http.ResponseWriter, r *http.Request) { got = r.URL.RequestURI(); io.WriteString(w, `{}`) })
	ctx, day := context.Background(), time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	for want, run := range map[string]func(){
		"/products?kind=top-ups&limit=5&page=2&q=pubg":                  func() { c.Products(ctx, ProductQuery{Page: Page{2, 5}, Kind: "top-ups", Search: "pubg"}) },
		"/products/top-ups/pubg-mobile?region=GLOBAL":                   func() { c.Product(ctx, "top-ups/pubg-mobile", "GLOBAL") },
		"/products/top-ups/pubg-mobile":                                 func() { c.Product(ctx, "top-ups/pubg-mobile", "") },
		"/orders/a%2Fb%20c":                                             func() { c.Order(ctx, "a/b c") },
		"/orders?status=refunded&updated_from=2026-12-01T00%3A00%3A00Z": func() { c.Orders(ctx, OrderQuery{UpdatedFrom: day, Status: "refunded"}) },
		"/pricelist": func() { c.Pricelist(ctx, "", "") },
	} {
		if run(); got != "/api/v1"+want {
			t.Errorf("got %s, want %s", got, want)
		}
	}
}

func TestWaitOrder(t *testing.T) {
	calls := 0
	c := fake(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		status := "processing"
		if calls == 3 {
			status = "completed"
		}
		fmt.Fprintf(w, `{"id":"o1","status":%q,"delivery":[{"value":"CODE","pin":null}]}`, status)
	})
	order, err := c.waitOrder(context.Background(), "o1", time.Second, 10*time.Millisecond)
	if err != nil || order.Status != "completed" || order.Delivery[0].Value != "CODE" || order.Delivery[0].Pin != nil {
		t.Fatalf("%+v %v", order, err)
	}
	calls = 10
	if order, err = c.waitOrder(context.Background(), "o1", 20*time.Millisecond, 10*time.Millisecond); err != nil || order.Status != "processing" {
		t.Fatalf("%+v %v", order, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err = c.Order(ctx, "o1"); err != context.Canceled {
		t.Fatal(err)
	}
}

func signed(secret, body string, at time.Time) http.Header {
	stamp := strconv.FormatInt(at.Unix(), 10)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(stamp + "." + body))
	h := http.Header{}
	h.Set("x-tws-timestamp", stamp)
	h.Set("x-tws-signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
	return h
}

func TestVerifyWebhook(t *testing.T) {
	body := `{"id":"d1","event":"order.completed","created_at":"2026-12-29T00:00:00Z","test":true,"data":{"id":"o1","status":"completed"}}`
	event, err := VerifyWebhook([]byte(body), signed("s", body, time.Now()), "s")
	if err != nil || event.Event != "order.completed" {
		t.Fatal(event, err)
	}
	if order, err := event.Order(); err != nil || order.ID != "o1" {
		t.Fatal(order, err)
	}
	for name, h := range map[string]http.Header{
		"old": signed("s", body, time.Now().Add(-10*time.Minute)), "future": signed("s", body, time.Now().Add(10*time.Minute)),
		"other secret": signed("x", body, time.Now()), "other body": signed("s", body+" ", time.Now()), "empty": {},
	} {
		if _, err := VerifyWebhook([]byte(body), h, "s"); ErrorCode(err) != "bad_signature" {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := VerifyWebhook([]byte(body), signed("", body, time.Now()), ""); err == nil {
		t.Error("an empty secret was accepted")
	}
}

// TestLive runs only with a test key: TWS_KEY=twk_test_... go test -run Live
func TestLive(t *testing.T) {
	key := os.Getenv("TWS_KEY")
	if !strings.HasPrefix(key, "twk_test_") {
		t.Skip("no test key in TWS_KEY")
	}
	var options []ClientOption
	if base := os.Getenv("TWS_BASE_URL"); base != "" {
		options = append(options, WithBaseURL(base))
	}
	c, err := New(key, options...)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	balance, err := c.Balance(ctx)
	if err != nil || !balance.Test {
		t.Fatalf("%+v %v", balance, err)
	}
	list, err := c.Pricelist(ctx, "top-ups", "")
	if err != nil {
		t.Fatal(err)
	}
	var item *Item
	for i, x := range list.Items {
		if x.InStock && x.MinQuantity == 1 && len(x.Fields) == 1 && x.Fields[0].Key == "userid" && x.Fields[0].Type == "text" {
			item = &list.Items[i]
			break
		}
	}
	if item == nil {
		t.Fatal("no item with one player ID")
	}
	reference := "go-" + strconv.FormatInt(time.Now().UnixNano(), 36)
	order := NewOrder{ItemID: item.ID, Reference: reference, Fields: map[string]string{"userid": "5123456789"}, MaxUnitPriceUSD: item.PriceUSD}
	first, err := c.CreateOrder(ctx, order)
	if err != nil {
		t.Fatal(err)
	}
	if again, err := c.CreateOrder(ctx, order); err != nil || again.ID != first.ID {
		t.Fatalf("a repeat made another order: %+v %v", again, err)
	}
	if done, err := c.WaitOrder(ctx, first.ID, time.Minute); err != nil || done.Status != "completed" {
		t.Fatalf("%+v %v", done, err)
	}
	_, err = c.CreateOrder(ctx, NewOrder{ItemID: item.ID, Reference: reference + "-cap", Fields: order.Fields, MaxUnitPriceUSD: "0.0001"})
	if ErrorCode(err) != "price_above_max" {
		t.Fatal(err)
	}
	for name, run := range map[string]func() (any, error){
		"networks": func() (any, error) { return c.Networks(ctx) }, "rates": func() (any, error) { return c.Rates(ctx) },
		"status": func() (any, error) { return c.Status(ctx) }, "products": func() (any, error) { return c.Products(ctx, ProductQuery{}) },
		"product": func() (any, error) { return c.Product(ctx, item.ProductID, "") }, "item": func() (any, error) { return c.Item(ctx, item.ID) },
		"skins": func() (any, error) { return c.Skins(ctx, SkinQuery{Page: Page{Limit: 5}}) }, "orders": func() (any, error) { return c.Orders(ctx, OrderQuery{Reference: reference}) },
		"links": func() (any, error) { return c.Links(ctx, LinkQuery{}) }, "transactions": func() (any, error) { return c.Transactions(ctx, TransactionQuery{Type: "order"}) },
		"webhooks": func() (any, error) { return c.Webhooks(ctx) }, "deliveries": func() (any, error) { return c.WebhookDeliveries(ctx, DeliveryQuery{}) },
		"player": func() (any, error) { return c.CheckPlayer(ctx, item.ID, order.Fields) },
	} {
		if answer, err := run(); err != nil {
			t.Errorf("%s: %v", name, err)
		} else if text, _ := json.Marshal(answer); len(text) < 10 {
			t.Errorf("%s: %s", name, text)
		}
	}
}
