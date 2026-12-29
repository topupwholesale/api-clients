// Package topupwholesale is a client for the Topup Wholesale API: game top-ups
// by player ID, gift cards, subscriptions, game keys and Steam gifts at
// wholesale prices.
//
// Prices are strings in US dollars, for example "4.25", so no cent is lost in a
// float. A test key (twk_test_...) has its own money and the same catalog.
//
// The API reference is at https://topupwholesale.com/api-docs.
package topupwholesale

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Version of this client.
const Version = "1.0.0"

// DefaultBaseURL is the address of the API.
const DefaultBaseURL = "https://topupwholesale.com/api/v1"

// Error is an answer with an error code, or no answer at all (code
// "connection"). Decide by Code: the wording of Message can change.
type Error struct {
	Code    string
	Message string
	// Status is the HTTP status, 0 when there was no answer.
	Status int
	// RequestID is what support asks for.
	RequestID string
	// Details has everything the API put into "error": unit_price_usd, fields,
	// balance_usd and so on.
	Details map[string]any

	cause error
}

func (e *Error) Error() string { return "topupwholesale: " + e.Code + ": " + e.Message }

// Unwrap returns the network error behind the code "connection".
func (e *Error) Unwrap() error { return e.cause }

// ErrorCode returns the code of an API error, or "" for any other error.
func ErrorCode(err error) string {
	var e *Error
	if errors.As(err, &e) {
		return e.Code
	}
	return ""
}

// Client sends requests to the API. It is safe for concurrent use. The fields
// may be changed before the first request.
type Client struct {
	// Retries is how many times a request is repeated. A repeat is sent only when
	// it cannot place a second order.
	Retries int
	// MaxWait is the longest pause the client accepts when the API asks to wait.
	MaxWait time.Duration

	key  string
	base string
	http *http.Client
}

// ClientOption changes a new client.
type ClientOption func(*Client)

// WithBaseURL sends requests to another address. It has to be https, except for localhost.
func WithBaseURL(address string) ClientOption {
	return func(c *Client) { c.base = strings.TrimRight(address, "/") }
}

// WithHTTPClient uses your timeout and transport. Redirects are never followed:
// they would carry the key to another address.
func WithHTTPClient(h *http.Client) ClientOption {
	return func(c *Client) {
		own := *h
		c.http = &own
	}
}

var keyShape = regexp.MustCompile(`^twk_[A-Za-z0-9_-]{8,}$`)

// New returns a client for an API key from the dashboard.
func New(apiKey string, options ...ClientOption) (*Client, error) {
	if !keyShape.MatchString(apiKey) {
		return nil, errors.New("topupwholesale: the API key is missing or has the wrong form, it starts with twk_ or twk_test_")
	}
	c := &Client{Retries: 4, MaxWait: time.Minute, key: apiKey, base: DefaultBaseURL, http: &http.Client{Timeout: 30 * time.Second}}
	for _, option := range options {
		option(c)
	}
	u, err := url.Parse(c.base)
	if err != nil || u.Host == "" {
		return nil, errors.New("topupwholesale: the base URL is not a URL")
	}
	if host := u.Hostname(); u.Scheme != "https" && host != "localhost" && host != "127.0.0.1" && host != "::1" {
		return nil, errors.New("topupwholesale: the base URL must be https, the key would travel in clear text")
	}
	c.http.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return c, nil
}

// String never shows the key, so a client can be logged.
func (c *Client) String() string { return "topupwholesale.Client(" + c.base + ")" }

// GoString never shows the key.
func (c *Client) GoString() string { return c.String() }

// call sends one request. safe means that a repeat cannot do the thing twice, so
// a lost connection is repeated too.
func (c *Client) call(ctx context.Context, method, path string, query url.Values, body, out any, safe bool) error {
	address := c.base + path
	if len(query) > 0 {
		address += "?" + query.Encode()
	}
	var payload []byte
	if body != nil {
		var err error
		if payload, err = json.Marshal(body); err != nil {
			return fmt.Errorf("topupwholesale: %w", err)
		}
	}
	for attempt := 0; ; attempt++ {
		status, header, text, lost := c.once(ctx, method, address, payload)
		if lost == nil && status >= 200 && status < 300 {
			if err := json.Unmarshal(text, out); err != nil {
				return &Error{Code: "bad_answer", Message: "The answer is not the expected JSON.", Status: status, cause: err}
			}
			return nil
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		var details map[string]any
		var again bool
		var asked time.Duration
		if lost != nil {
			again = safe
		} else {
			var answer struct {
				Error map[string]any `json:"error"`
			}
			// A page of a proxy is not our JSON: the details stay empty then.
			_ = json.Unmarshal(text, &answer)
			details = answer.Error
			if n, ok := details["retry_after"].(float64); ok {
				asked = time.Duration(n * float64(time.Second))
			} else if n, err := strconv.Atoi(header.Get("Retry-After")); err == nil {
				asked = time.Duration(n) * time.Second
			}
			// 429 means the request was not taken, so any method may repeat it.
			// After 5xx and a lost connection only the safe ones may.
			again = status == http.StatusTooManyRequests || (status >= 500 && safe && details["code"] != "orders_off")
		}
		if !again || attempt >= c.Retries || asked > c.MaxWait {
			if lost != nil {
				return &Error{Code: "connection", Message: "no answer: " + lost.Error(), cause: lost}
			}
			e := &Error{Code: "http_" + strconv.Itoa(status), Message: "HTTP " + strconv.Itoa(status), Status: status, Details: details}
			if v, ok := details["code"].(string); ok {
				e.Code = v
			}
			if v, ok := details["message"].(string); ok {
				e.Message = v
			}
			if v, ok := details["request_id"].(string); ok {
				e.RequestID = v
			}
			return e
		}
		pause := asked
		if pause <= 0 {
			pause = min(500*time.Millisecond<<min(attempt, 4), 8*time.Second)
		}
		if err := sleep(ctx, pause+time.Duration(rand.Int63n(int64(300*time.Millisecond)))); err != nil {
			return err
		}
	}
}

func (c *Client) once(ctx context.Context, method, address string, payload []byte) (int, http.Header, []byte, error) {
	var reader io.Reader
	if payload != nil {
		reader = bytes.NewReader(payload)
	}
	req, err := http.NewRequestWithContext(ctx, method, address, reader)
	if err != nil {
		return 0, nil, nil, err
	}
	req.Header.Set("Authorization", "Bearer "+c.key)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "topup-wholesale-go/"+Version)
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := c.http.Do(req)
	if err != nil {
		return 0, nil, nil, err
	}
	defer res.Body.Close()
	text, err := io.ReadAll(res.Body)
	return res.StatusCode, res.Header, text, err
}

func sleep(ctx context.Context, d time.Duration) error {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func get[T any](ctx context.Context, c *Client, path string, query url.Values) (*T, error) {
	return send[T](ctx, c, http.MethodGet, path, query, nil, true)
}

func post[T any](ctx context.Context, c *Client, path string, body any, safe bool) (*T, error) {
	if body == nil {
		body = struct{}{}
	}
	return send[T](ctx, c, http.MethodPost, path, nil, body, safe)
}

func send[T any](ctx context.Context, c *Client, method, path string, query url.Values, body any, safe bool) (*T, error) {
	out := new(T)
	if err := c.call(ctx, method, path, query, body, out, safe); err != nil {
		return nil, err
	}
	return out, nil
}
