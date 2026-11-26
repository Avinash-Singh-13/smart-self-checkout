// /api/checkout  -> real two-step payment flow
//   1) POST /create            validate cart + stock, RESERVE stock, create a "pending" order
//   2a) POST /:id/pay          demo gateway: card / UPI details are checked and charged
//   2b) POST /:id/razorpay-verify   Razorpay: check the payment signature (success callback)
//   3) POST /:id/cancel        failure callback (user closed the popup / payment failed)
// Paid  -> invoice number, cart cleared.   Failed/expired -> stock released, cart kept.
const express = require('express');
const Transaction = require('../models/Transaction');
const { protect, allow } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../middleware/error');
const { loadCart, cartJSON } = require('./cart');
const { priceLines } = require('../services/pricing');
const orders = require('../services/orders');
const payment = require('../services/payment');
const rateLimit = require('../middleware/rateLimit');

const router = express.Router();
router.use(protect, allow('shopper'));

// At most 10 payment attempts per user per 10 minutes (stops card-testing abuse)
const payLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyFn: (req) => String(req.user._id), message: 'Too many payment attempts. Please wait a few minutes.' });

// Load one of MY pending orders
async function myPendingOrder(req) {
  const order = await Transaction.findOne({ _id: req.params.id, user: req.user._id });
  if (!order) throw new ApiError(404, 'Order not found.');
  if (order.status !== 'pending') throw new ApiError(409, `This order is already ${order.status}.`);
  if (order.expiresAt < new Date()) {
    await orders.markFailed(order._id, 'Payment time limit exceeded.', 'expired');
    throw new ApiError(410, 'Payment time ran out. Your items are back on the shelf; please check out again.');
  }
  return order;
}

// POST /api/checkout/create  { paymentMethod: 'card' | 'upi' }
router.post(
  '/create',
  asyncHandler(async (req, res) => {
    // Cancel any older unpaid order of this user first (releases its stock)
    const old = await Transaction.find({ user: req.user._id, status: 'pending' }).select('_id');
    for (const o of old) await orders.markFailed(o._id, 'Replaced by a new checkout.', 'failed');

    const cart = await loadCart(req.user._id);
    if (cart.items.length === 0) throw new ApiError(400, 'Your cart is empty. Scan an item first.');

    // Validate stock before confirming the order
    const view = cartJSON(cart);
    const problems = view.items.filter((i) => !i.inStock).map((i) => `${i.product.name} (only ${i.product.stock} left)`);
    if (problems.length) throw new ApiError(409, `Not enough stock: ${problems.join(', ')}.`);

    const priced = priceLines(cart.items.map((i) => ({ product: i.product, quantity: i.quantity })));
    const useRazorpay = payment.razorpayEnabled();
    const paymentMethod = useRazorpay ? 'razorpay' : req.body.paymentMethod === 'upi' ? 'upi' : 'card';

    const order = await orders.createOrder(req.user, priced, { paymentMethod, gateway: useRazorpay ? 'razorpay' : 'demo' });

    const response = { success: true, order, gateway: order.gateway, holdMinutes: orders.HOLD_MINUTES };
    if (useRazorpay) {
      try {
        const rzp = await payment.createRazorpayOrder(order.total, order._id);
        order.gatewayOrderId = rzp.id;
        await order.save();
        Object.assign(response, { order, razorpay: { keyId: process.env.RAZORPAY_KEY_ID, orderId: rzp.id, amount: rzp.amount, currency: 'INR' } });
      } catch (err) {
        await orders.markFailed(order._id, 'Could not reach payment gateway.');
        throw err;
      }
    }
    res.status(201).json(response);
  })
);

// POST /api/checkout/:id/pay  { method, card: {number, expiry, cvv, name} | upiId }  (demo gateway)
router.post(
  '/:id/pay',
  payLimiter,
  asyncHandler(async (req, res) => {
    const order = await myPendingOrder(req);
    if (order.gateway !== 'demo') throw new ApiError(400, 'This order must be paid with Razorpay.');

    const method = req.body.method === 'upi' ? 'upi' : 'card';
    const result = payment.demoCharge({ method, card: req.body.card, upiId: req.body.upiId }); // throws 400 on bad input

    if (!result.ok) {
      const failed = await orders.markFailed(order._id, result.reason); // failure callback
      return res.status(402).json({ success: false, message: result.reason, order: failed });
    }
    const paid = await orders.markPaid(order._id, { paymentId: result.paymentId, paymentMethod: method }); // success callback
    res.json({ success: true, message: 'Payment successful!', order: paid, receiptCode: orders.receiptCode(paid) });
  })
);

// POST /api/checkout/:id/razorpay-verify  { razorpay_payment_id, razorpay_order_id, razorpay_signature }
router.post(
  '/:id/razorpay-verify',
  payLimiter,
  asyncHandler(async (req, res) => {
    const order = await myPendingOrder(req);
    const { razorpay_payment_id: paymentId, razorpay_order_id: rzpOrderId, razorpay_signature: signature } = req.body;

    if (rzpOrderId !== order.gatewayOrderId || !payment.verifyRazorpaySignature(rzpOrderId, paymentId, signature)) {
      const failed = await orders.markFailed(order._id, 'Payment signature check failed.');
      return res.status(402).json({ success: false, message: 'Payment could not be verified.', order: failed });
    }
    const paid = await orders.markPaid(order._id, { paymentId });
    res.json({ success: true, message: 'Payment successful!', order: paid, receiptCode: orders.receiptCode(paid) });
  })
);

// POST /api/checkout/:id/cancel  { reason }  -> failure callback / user cancelled
router.post(
  '/:id/cancel',
  asyncHandler(async (req, res) => {
    const order = await Transaction.findOne({ _id: req.params.id, user: req.user._id });
    if (!order) throw new ApiError(404, 'Order not found.');
    const reason = String(req.body.reason || 'Cancelled by shopper.').slice(0, 200);
    const failed = await orders.markFailed(order._id, reason);
    res.json({ success: true, order: failed || order });
  })
);

module.exports = router;
