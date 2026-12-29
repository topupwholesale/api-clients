import { cents, money, onSale, settings } from "../lib/store";

export const dynamic = "force-dynamic"; // prices come from the database on every request

export default function Catalog() {
  const items = onSale(), { markup } = settings();
  if (!items.length) return <p>Nothing is on sale right now.</p>;
  return items.map((item) => (
    <form key={item.id} method="post" action="/api/buy">
      <h2>{`${item.product_name}, ${item.name}`}</h2>
      <input type="hidden" name="item" value={item.id} />
      {item.fields.map((f) => (
        <label key={f.key}>
          {f.label}{" "}
          {f.options ? <select name={f.key}>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select> : <input name={f.key} maxLength={120} required />}
        </label>
      ))}
      <button>{`Buy for ${money(cents(item.price_usd, markup))} USD`}</button>
    </form>
  ));
}
