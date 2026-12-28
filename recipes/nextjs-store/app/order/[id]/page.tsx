import { notFound } from "next/navigation";
import { order, type State } from "../../../lib/store";

export const dynamic = "force-dynamic";
// The address opens the code: search engines must not keep it and other sites must not see it.
export const metadata = { title: "Your order", robots: "noindex", referrer: "no-referrer" };

const STATES: Record<State, string> = {
  new: "Waiting for the payment.",
  paid: "Paid. We are placing the order.",
  sent: "In progress. This page shows the result.",
  done: "Done.",
  refund: "We could not fulfil the order. Your money will be returned.",
  refunded: "Your money has been returned.",
};

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const row = order((await params).id);
  if (!row) notFound();
  return (
    <>
      {["new", "paid", "sent"].includes(row.state) && <meta httpEquiv="refresh" content="5" />}
      <h1>{row.title}</h1>
      <p>{STATES[row.state]}</p>
      {row.state === "done" && <pre>{row.message}</pre>}
    </>
  );
}
