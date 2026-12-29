package topupwholesale

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"
)

// WebhookEvent is what the API sends to your address.
type WebhookEvent struct {
	// ID of the delivery. A retry has the same one, so skip an id you have seen.
	ID string `json:"id"`
	// Event says what happened: order.completed, order.refunded and so on.
	Event     string `json:"event"`
	CreatedAt string `json:"created_at"`
	// Test is true for a test order.
	Test bool `json:"test"`
	// Data is an Order for order events. Other events have their own object.
	Data json.RawMessage `json:"data"`
}

// Order reads Data of an order event.
func (e *WebhookEvent) Order() (*Order, error) {
	order := new(Order)
	return order, json.Unmarshal(e.Data, order)
}

// WebhookTolerance is how old a signature may be.
const WebhookTolerance = 5 * time.Minute

// VerifyWebhook checks the signature of a webhook and returns the event. body is
// the raw request body, before any parsing. A wrong signature gives an *Error
// with the code bad_signature.
func VerifyWebhook(body []byte, header http.Header, secret string) (*WebhookEvent, error) {
	if secret == "" {
		return nil, errors.New("topupwholesale: the secret is empty, anyone could sign an event")
	}
	stamp := header.Get("X-TWS-Timestamp")
	at, err := strconv.ParseInt(stamp, 10, 64)
	if age := time.Since(time.Unix(at, 0)); err != nil || age > WebhookTolerance || age < -WebhookTolerance {
		return nil, &Error{Code: "bad_signature", Message: "The timestamp is missing or too old."}
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(stamp + "."))
	mac.Write(body)
	want := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(want), []byte(header.Get("X-TWS-Signature"))) {
		return nil, &Error{Code: "bad_signature", Message: "The signature does not match."}
	}
	event := new(WebhookEvent)
	if err := json.Unmarshal(body, event); err != nil {
		return nil, err
	}
	return event, nil
}
