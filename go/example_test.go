package topupwholesale_test

import (
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"time"

	topupwholesale "github.com/topupwholesale/api-clients/go"
)

func Example() {
	client, err := topupwholesale.New(os.Getenv("TWS_KEY"))
	if err != nil {
		log.Fatal(err)
	}
	ctx := context.Background()
	order, err := client.CreateOrder(ctx, topupwholesale.NewOrder{
		ItemID:          "ITEM_ID",
		Reference:       "your-order-1", // the same reference again returns the first order
		Fields:          map[string]string{"userid": "PLAYER_ID"},
		MaxUnitPriceUSD: "1.20", // if the price is higher now, nothing is charged
	})
	switch topupwholesale.ErrorCode(err) {
	case "price_above_max", "out_of_stock", "insufficient_funds":
		log.Fatal("nothing was charged: ", err)
	}
	if err != nil {
		log.Fatal(err)
	}
	done, err := client.WaitOrder(ctx, order.ID, 3*time.Minute)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(done.Status)
}

func ExampleVerifyWebhook() {
	http.HandleFunc("/webhooks/topup-wholesale", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
		if err != nil {
			http.Error(w, "too large", http.StatusBadRequest)
			return
		}
		event, err := topupwholesale.VerifyWebhook(body, r.Header, os.Getenv("TWS_WEBHOOK_SECRET"))
		if err != nil {
			http.Error(w, "bad signature", http.StatusBadRequest)
			return
		}
		if event.Event == "order.completed" {
			order, err := event.Order()
			if err != nil {
				http.Error(w, "bad order", http.StatusBadRequest)
				return
			}
			fmt.Println(order.ID, "is completed")
		}
		w.WriteHeader(http.StatusOK)
	})
}
