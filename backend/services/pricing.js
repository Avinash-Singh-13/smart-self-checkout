// Money maths in one place: line totals, GST, order totals.
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// lines = [{ product, quantity }]  ->  priced items + totals
function priceLines(lines) {
  const items = lines.map(({ product, quantity }) => {
    const lineTotal = round2(product.price * quantity);
    const tax = round2((lineTotal * (product.taxRate || 0)) / 100);
    return { product, quantity, lineTotal, tax, total: round2(lineTotal + tax) };
  });
  const subtotal = round2(items.reduce((s, i) => s + i.lineTotal, 0));
  const tax = round2(items.reduce((s, i) => s + i.tax, 0));
  return { items, subtotal, tax, total: round2(subtotal + tax) };
}

module.exports = { round2, priceLines };
