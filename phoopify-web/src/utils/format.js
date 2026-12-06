// The store charges in Thai baht only (see checkoutController on the API),
// so every price is shown as THB. Amounts are stored in satang (1/100 baht).
const priceFormatter = new Intl.NumberFormat("th-TH", {
  style: "currency",
  currency: "THB",
});

export function formatPrice(satang) {
  return priceFormatter.format(satang / 100);
}

export function formatOrderWhen(iso, opts = {}) {
  const { dateStyle = "medium" } = opts;
  if (!iso) return "";

  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle,
    timeStyle: "short",
  }).format(date);
}