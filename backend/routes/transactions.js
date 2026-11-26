// /api/transactions  -> orders & receipts, vendor sales history, stats, refunds, exit check
const express = require('express');
const Transaction = require('../models/Transaction');
const Product = require('../models/Product');
const User = require('../models/User');
const { protect, allow } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../middleware/error');
const { round2 } = require('../services/pricing');
const orders = require('../services/orders');

const router = express.Router();
router.use(protect);

const STATUSES = ['pending', 'paid', 'failed', 'expired', 'refunded'];

// Build a MongoDB filter from the vendor's query string
async function buildFilter(q) {
  const filter = {};
  if (STATUSES.includes(q.status)) filter.status = q.status;
  // dates come as YYYY-MM-DD from the date picker
  const from = q.from ? new Date(q.from + 'T00:00:00') : null;
  const to = q.to ? new Date(q.to + 'T23:59:59.999') : null;
  if (from && isNaN(from)) throw new ApiError(400, 'Invalid from date.');
  if (to && isNaN(to)) throw new ApiError(400, 'Invalid to date.');
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from;
    if (to) filter.createdAt.$lte = to;
  }
  if (q.search) {
    const s = String(q.search).trim().slice(0, 50);
    const safe = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const users = await User.find({ $or: [{ name: new RegExp(safe, 'i') }, { email: new RegExp(safe, 'i') }] }).select('_id');
    filter.$or = [{ invoiceNo: new RegExp(safe, 'i') }, { paymentId: s }, { user: { $in: users.map((u) => u._id) } }];
  }
  return filter;
}

// GET /api/transactions/my  -> the logged-in shopper's orders
router.get(
  '/my',
  asyncHandler(async (req, res) => {
    const transactions = await Transaction.find({ user: req.user._id, status: { $ne: 'pending' } }).sort({ createdAt: -1 }).limit(50);
    res.json({ success: true, transactions });
  })
);

// GET /api/transactions?status=&from=&to=&search=&page=&limit=  -> sales history (vendor), paginated
router.get(
  '/',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const filter = await buildFilter(req.query);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const [transactions, total] = await Promise.all([
      Transaction.find(filter).populate('user', 'name email').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
      Transaction.countDocuments(filter)
    ]);
    res.json({ success: true, transactions, total, page, pages: Math.max(Math.ceil(total / limit), 1) });
  })
);

// GET /api/transactions/export  -> same filters, downloaded as a CSV file (opens in Excel)
router.get(
  '/export',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const filter = await buildFilter(req.query);
    const rows = await Transaction.find(filter).populate('user', 'name email').sort({ createdAt: -1 }).limit(10000);
    const cell = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@]/.test(s)) s = "'" + s; // stop Excel formula injection
      return `"${s.replace(/"/g, '""')}"`;
    };
    const header = ['Date', 'Invoice', 'Status', 'Customer', 'Email', 'Items', 'Subtotal', 'GST', 'Total', 'Method', 'Payment ID', 'Exit verified'];
    const lines = rows.map((t) => [
      t.createdAt.toISOString(), t.invoiceNo, t.status, t.user?.name, t.user?.email,
      t.items.map((i) => `${i.name} x${i.quantity}`).join('; '),
      t.subtotal, t.tax, t.total, t.paymentMethod, t.paymentId, t.exitVerifiedAt ? t.exitVerifiedAt.toISOString() : ''
    ].map(cell).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="sales-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('﻿' + [header.map(cell).join(','), ...lines].join('\r\n'));
  })
);

// GET /api/transactions/stats  -> numbers for the vendor dashboard
router.get(
  '/stats',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const weekAgo = new Date(startOfToday);
    weekAgo.setDate(weekAgo.getDate() - 6);

    const paid = await Transaction.find({ status: 'paid' }).select('total tax items createdAt');
    const [failedCount, refundedCount] = await Promise.all([
      Transaction.countDocuments({ status: { $in: ['failed', 'expired'] } }),
      Transaction.countDocuments({ status: 'refunded' })
    ]);

    const sum = (list, key = 'total') => round2(list.reduce((s, t) => s + t[key], 0));
    const today = paid.filter((t) => t.createdAt >= startOfToday);

    // Sales for each of the last 7 days (for the chart)
    const daily = [];
    for (let d = 0; d < 7; d++) {
      const day = new Date(weekAgo);
      day.setDate(weekAgo.getDate() + d);
      const next = new Date(day);
      next.setDate(day.getDate() + 1);
      const list = paid.filter((t) => t.createdAt >= day && t.createdAt < next);
      daily.push({ date: day.toISOString().slice(0, 10), total: sum(list), orders: list.length });
    }

    // Best-selling products by quantity
    const sold = {};
    for (const t of paid) {
      for (const i of t.items) {
        sold[i.name] = sold[i.name] || { name: i.name, quantity: 0, revenue: 0 };
        sold[i.name].quantity += i.quantity;
        sold[i.name].revenue = round2(sold[i.name].revenue + i.lineTotal + i.tax);
      }
    }
    const topProducts = Object.values(sold).sort((a, b) => b.quantity - a.quantity).slice(0, 5);

    const [productCount, lowStock, stockValue] = await Promise.all([
      Product.countDocuments(),
      Product.find({ stock: { $lte: 5 } }).sort({ stock: 1 }).select('name stock emoji image barcode'),
      Product.aggregate([{ $group: { _id: null, value: { $sum: { $multiply: ['$price', '$stock'] } } } }])
    ]);

    res.json({
      success: true,
      stats: {
        revenue: sum(paid),
        taxCollected: sum(paid, 'tax'),
        todayRevenue: sum(today),
        todayOrders: today.length,
        orders: paid.length,
        averageOrder: paid.length ? round2(sum(paid) / paid.length) : 0,
        failedPayments: failedCount,
        refunds: refundedCount,
        productCount,
        stockValue: round2(stockValue[0]?.value || 0),
        lowStock,
        daily,
        topProducts
      }
    });
  })
);

// POST /api/transactions/exit-check  { code }  -> vendor scans the receipt QR at the store exit.
// Each paid receipt can be used ONCE (atomic update), so a receipt can't be reused.
router.post(
  '/exit-check',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const id = orders.parseReceiptCode(req.body.code);
    if (!id) throw new ApiError(400, 'Not a valid receipt QR code.');

    const order = await Transaction.findOneAndUpdate(
      { _id: id, status: 'paid', exitVerifiedAt: null },
      { $set: { exitVerifiedAt: new Date(), exitVerifiedBy: req.user._id } },
      { new: true }
    ).populate('user', 'name email');

    if (order) return res.json({ success: true, result: 'verified', message: 'Receipt verified. Customer may exit.', order });

    // Explain WHY it failed
    const existing = await Transaction.findById(id).populate('user', 'name email');
    if (!existing) throw new ApiError(404, 'Order not found.');
    if (existing.status !== 'paid') {
      return res.status(409).json({ success: false, result: 'not_paid', message: `This order is ${existing.status}, not paid.`, order: existing });
    }
    return res.status(409).json({ success: false, result: 'already_used', message: 'This receipt was already used at the exit.', order: existing });
  })
);

// GET /api/transactions/:id  -> one order / receipt (its owner or a vendor)
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const order = await Transaction.findById(req.params.id).populate('user', 'name email');
    if (!order) throw new ApiError(404, 'Order not found.');
    const isOwner = order.user && order.user._id.equals(req.user._id);
    if (!isOwner && req.user.role !== 'vendor') throw new ApiError(403, 'You are not allowed to see this order.');
    res.json({
      success: true,
      order,
      receiptCode: order.status === 'paid' ? orders.receiptCode(order) : null,
      store: {
        name: process.env.STORE_NAME || 'Smart Store',
        address: process.env.STORE_ADDRESS || '',
        gstin: process.env.STORE_GSTIN || ''
      }
    });
  })
);

// POST /api/transactions/:id/refund  { reason }  -> vendor refunds a paid order, stock goes back
router.post(
  '/:id/refund',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const reason = String(req.body.reason || '').trim().slice(0, 200);
    if (reason.length < 3) throw new ApiError(400, 'Please give a reason for the refund.');
    const order = await orders.refundOrder(req.params.id, req.user, reason);
    res.json({ success: true, message: `Order ${order.invoiceNo} refunded. Items returned to stock.`, order });
  })
);

module.exports = router;
