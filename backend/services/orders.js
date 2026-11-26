// Order life cycle: create (reserve stock) -> paid / failed / expired -> refunded
const crypto = require('crypto');
const Transaction = require('../models/Transaction');
const Cart = require('../models/Cart');
const Counter = require('../models/Counter');
const { reserveItems, releaseItems } = require('./inventory');
const { ApiError } = require('../middleware/error');

const HOLD_MINUTES = 10; // how long stock is held while the shopper pays

// Create a pending order from priced cart lines and reserve the stock
async function createOrder(user, priced, { paymentMethod, gateway }) {
  const order = new Transaction({
    user: user._id,
    items: priced.items.map((i) => ({
      product: i.product._id,
      name: i.product.name,
      barcode: i.product.barcode,
      price: i.product.price,
      quantity: i.quantity,
      taxRate: i.product.taxRate,
      lineTotal: i.lineTotal,
      tax: i.tax
    })),
    subtotal: priced.subtotal,
    tax: priced.tax,
    total: priced.total,
    status: 'pending',
    paymentMethod,
    gateway,
    expiresAt: new Date(Date.now() + HOLD_MINUTES * 60 * 1000)
  });
  await reserveItems(order.items, { user: user._id, order: order._id }); // throws 409 if out of stock
  await order.save();
  return order;
}

// SUCCESS callback. Only a "pending" order can become "paid", and this is
// one atomic update, so paying twice cannot happen.
async function markPaid(orderId, { paymentId, paymentMethod }) {
  const set = { status: 'paid', paymentId, paidAt: new Date() };
  if (paymentMethod) set.paymentMethod = paymentMethod;

  const order = await Transaction.findOneAndUpdate({ _id: orderId, status: 'pending' }, { $set: set }, { new: true });
  if (!order) throw new ApiError(409, 'This order is no longer waiting for payment (it may have expired).');

  // Invoice number is given only to paid orders, so there are no gaps in the sequence
  order.invoiceNo = 'INV-' + String(await Counter.next('invoice')).padStart(6, '0');
  await order.save();
  await Cart.updateOne({ user: order.user }, { $set: { items: [] } }); // clear cart after checkout
  return order;
}

// FAILURE callback (also used for cancel / expiry): give the stock back, keep the cart
async function markFailed(orderId, reason, status = 'failed') {
  const order = await Transaction.findOneAndUpdate(
    { _id: orderId, status: 'pending' },
    { $set: { status, failureReason: reason } },
    { new: true }
  );
  if (!order) return null; // already paid/failed, so there is nothing to do
  await releaseItems(order.items, { reason: 'release', user: order.user, order: order._id, note: `Payment ${status}` });
  return order;
}

// Background job: release stock held by orders that were never paid
async function expireStaleOrders() {
  const stale = await Transaction.find({ status: 'pending', expiresAt: { $lt: new Date() } }).select('_id');
  for (const o of stale) await markFailed(o._id, 'Payment time limit exceeded.', 'expired');
  return stale.length;
}

// Vendor refund: stock goes back on the shelf
async function refundOrder(orderId, vendor, reason) {
  const order = await Transaction.findOneAndUpdate(
    { _id: orderId, status: 'paid' },
    { $set: { status: 'refunded', refundedAt: new Date(), refundedBy: vendor._id, refundReason: reason || 'Refund' } },
    { new: true }
  );
  if (!order) throw new ApiError(409, 'Only paid orders can be refunded.');
  await releaseItems(order.items, { reason: 'refund', user: vendor._id, order: order._id, note: reason });
  return order;
}

// ---------- Receipt QR code ----------
// The QR contains the order id + an HMAC signature made with our secret.
// Anyone can read the QR, but nobody can CREATE a valid one without the secret.
function sign(id) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET).update('receipt:' + id).digest('hex').slice(0, 20);
}
function receiptCode(order) {
  return `SSC1.${order._id}.${sign(String(order._id))}`;
}
function parseReceiptCode(code) {
  const [prefix, id, sig] = String(code || '').trim().split('.');
  if (prefix !== 'SSC1' || !/^[a-f0-9]{24}$/.test(id || '') || !sig) return null;
  const expected = sign(id);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return id;
}

module.exports = { HOLD_MINUTES, createOrder, markPaid, markFailed, expireStaleOrders, refundOrder, receiptCode, parseReceiptCode };
