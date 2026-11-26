// All stock changes go through here so every change is atomic AND logged.
const Product = require('../models/Product');
const InventoryLog = require('../models/InventoryLog');
const { ApiError } = require('../middleware/error');

function log(entry) {
  return InventoryLog.create(entry);
}

// Add (or remove) stock with $inc, which is atomic in MongoDB.
async function changeStock(productId, change, { reason, user, order, note } = {}) {
  const product = await Product.findByIdAndUpdate(productId, { $inc: { stock: change } }, { new: true });
  if (!product) return null; // product was deleted, so there is nothing to change
  await log({ product: product._id, productName: product.name, change, stockAfter: product.stock, reason, user, order, note });
  return product;
}

// Reserve stock for an order.
// The filter "stock >= qty" makes the check and the decrease ONE atomic step,
// so two shoppers can never both buy the last item.
async function reserveItems(items, { user, order }) {
  const done = [];
  for (const item of items) {
    const product = await Product.findOneAndUpdate(
      { _id: item.product, stock: { $gte: item.quantity } },
      { $inc: { stock: -item.quantity } },
      { new: true }
    );
    if (!product) {
      // undo what we already reserved, then stop
      for (const d of done) await changeStock(d.product, d.quantity, { reason: 'release', user, order, note: 'Reservation rolled back' });
      throw new ApiError(409, `${item.name} just went out of stock. Please update your cart.`);
    }
    done.push(item);
    await log({ product: product._id, productName: product.name, change: -item.quantity, stockAfter: product.stock, reason: 'sale', user, order });
  }
}

// Give reserved stock back (payment failed / expired / refund)
async function releaseItems(items, { reason, user, order, note }) {
  for (const item of items) {
    await changeStock(item.product, item.quantity, { reason, user, order, note });
  }
}

module.exports = { changeStock, reserveItems, releaseItems, log };
