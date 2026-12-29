# Topup Wholesale for Go

Client for the [Topup Wholesale](https://topupwholesale.com) API: game top-ups by player ID, gift cards, subscriptions, game keys and Steam gifts at wholesale prices. Go 1.21 or newer, standard library only.

    go get github.com/topupwholesale/api-clients/go

```go
package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"time"

	topupwholesale "github.com/topupwholesale/api-clients/go"
)

func main() {
	client, err := topupwholesale.New(os.Getenv("TWS_KEY"))
	if err != nil {
		log.Fatal(err)
	}
	ctx := context.Background()
	order, err := client.CreateOrder(ctx, topupwholesale.NewOrder{
		ItemID:          "ITEM_ID",
		Reference:       "your-order-1", // the same reference again returns the first order, nothing is bought twice
		Fields:          map[string]string{"userid": "PLAYER_ID"},
		MaxUnitPriceUSD: "1.20", // if the price is higher now, nothing is charged
	})
	if err != nil {
		log.Fatal(topupwholesale.ErrorCode(err), err) // out_of_stock, insufficient_funds, price_above_max
	}
	done, err := client.WaitOrder(ctx, order.ID, 3*time.Minute)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(done.Status) // completed, refunded, or processing after three minutes
}
```

- Prices are strings in US dollars, so no cent is lost in a float.
- A lost connection is repeated only where a repeat cannot place a second order.
- `VerifyWebhook` checks the signature of an event and returns it.
- The client can be used from several goroutines.

A test key (`twk_test_...`) has its own money and the same catalog. Every request and error code: https://topupwholesale.com/api-docs

    go test ./...                                    # without the network
    TWS_KEY=twk_test_... go test -run Live ./...     # one test order through the API
