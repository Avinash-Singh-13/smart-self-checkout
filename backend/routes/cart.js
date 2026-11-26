// /api/cart  -> the shopper's cart (one cart per user, stored in MongoDB)
const express = require('express');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const Transaction = require('../models/Transaction');
const { protect, allow } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../middleware/error');
const { isBarcode, isPositiveInt, check } = require('../middleware/validate');
const { priceLines } = require('../services/pricing');

const router = express.Router();
router.use(protect, allow('shopper'));

const MAX_LINES = 50; // a cart can hold at most 50 different products

// ---------- helpers ----------

// Load (or create) the user's cart with full product details
async function loadCart(userId) {
  let cart = await Cart.findOne({ user: userId }).populate('items.product');
  if (!cart) cart = await Cart.create({ user: userId, items: [] });

  // Drop items whose product was deleted by a vendor
  const before = cart.items.length;
  cart.items = cart.items.filter((i) => i.product);
  if (cart.items.length !== before) await cart.save();
  return cart;
}

// Convert the cart into the JSON the frontend shows (with GST)
function cartJSON(cart) {
  const priced = priceLines(cart.items.map((i) => ({ product: i.product, quantity: i.quantity })));
  const items = priced.items.map((i) => ({
    product: i.product,
    quantity: i.quantity,
    subtotal: i.lineTotal,
    tax: i.tax,
    inStock: i.product.stock >= i.quantity
  }));
  return {
    items,
    count: items.reduce((s, i) => s + i.quantity, 0),
    subtotal: priced.subtotal,
    tax: priced.tax,
    total: priced.total
  };
}

// Duplicate-scan guard: same user + same barcode within 2 seconds is ignored.
// (The frontend also debounces; this protects the API itself.)
const lastScans = new Map();
const SCAN_WINDOW_MS = 2000;
function isDuplicateScan(userId, barcode) {
  const key = `${userId}:${barcode}`;
  const now = Date.now();
  const last = lastScans.get(key);
  lastScans.set(key, now);
  if (lastScans.size > 5000) lastScans.clear(); // keep memory small
  return last && now - last < SCAN_WINDOW_MS;
}

// ---------- routes ----------

// GET /api/cart
router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ success: true, cart: cartJSON(await loadCart(req.user._id)) });
  })
);

// POST /api/cart/scan  { barcode, quantity?, source? }  -> add a product by barcode
router.post(
  '/scan',
  asyncHandler(async (req, res) => {
    const barcode = String(req.body.barcode || '').trim();
    const quantity = Number(req.body.quantity || 1);
    const manual = req.body.source === 'manual'; // tapping "add" by hand is not a duplicate scan
    check([
      [isBarcode(barcode), 'Invalid barcode format.'],
      [isPositiveInt(quantity) && quantity <= 99, 'Quantity must be between 1 and 99.']
    ]);

    if (!manual && isDuplicateScan(req.user._id, barcode)) {
      throw new ApiError(429, 'Duplicate scan ignored. Wait a moment before scanning again.');
    }

    const product = await Product.findOne({ barcode }); // indexed lookup
    if (!product) throw new ApiError(404, 'Invalid barcode. Product not found.');
    if (product.stock < 1) throw new ApiError(409, `${product.name} is out of stock.`);

    const cart = await loadCart(req.user._id);
    const existing = cart.items.find((i) => i.product._id.equals(product._id));
    const newQty = (existing ? existing.quantity : 0) + quantity;

    if (newQty > product.stock) throw new ApiError(409, `Only ${product.stock} ${product.name} left in stock.`);
    if (!existing && cart.items.length >= MAX_LINES) throw new ApiError(400, `A cart can hold at most ${MAX_LINES} different products.`);

    // No duplicate rows: if already in cart, just increase quantity
    if (existing) existing.quantity = newQty;
    else cart.items.push({ product: product._id, quantity });
    await cart.save();

    const fresh = await loadCart(req.user._id);
    res.json({ success: true, message: `${product.name} added to cart.`, product, cart: cartJSON(fresh) });
  })
);

// GET /api/cart/recommendations  -> simple "AI" suggestions
// 1) "Frequently bought together": products that appeared in past paid orders
//    together with items in this cart (counted and ranked).
// 2) Fill the rest with in-stock products from the same categories.
router.get(
  '/recommendations',
  asyncHandler(async (req, res) => {
    const cart = await loadCart(req.user._id);
    const inCart = cart.items.map((i) => String(i.product._id));
    const categories = [...new Set(cart.items.map((i) => i.product.category))];
    const scores = {};

    if (inCart.length) {
      const orders = await Transaction.find({ status: 'paid', 'items.product': { $in: inCart } })
        .sort({ createdAt: -1 })
        .limit(200)
        .select('items.product');
      for (const order of orders) {
        for (const item of order.items) {
          const id = String(item.product);
          if (!inCart.includes(id)) scores[id] = (scores[id] || 0) + 1;
        }
      }
    }

    const topIds = Object.entries(scores).sort((a, b) => b[1] - a[1]).map(([id]) => id);
    let picks = await Product.find({ _id: { $in: topIds }, stock: { $gt: 0 } });
    picks.sort((a, b) => topIds.indexOf(String(a._id)) - topIds.indexOf(String(b._id)));
    picks = picks.slice(0, 4).map((p) => ({ product: p, reason: 'Frequently bought together' }));

    if (picks.length < 4) {
      const exclude = [...inCart, ...picks.map((p) => p.product._id)];
      const filter = { _id: { $nin: exclude }, stock: { $gt: 0 } };
      if (categories.length) filter.category = { $in: categories };
      const more = await Product.find(filter).limit(4 - picks.length);
      picks.push(...more.map((p) => ({ product: p, reason: categories.length ? `More in ${p.category}` : 'Popular pick' })));
    }

    res.json({ success: true, recommendations: picks });
  })
);

// PATCH /api/cart/:productId  { quantity }  -> change quantity
router.patch(
  '/:productId',
  asyncHandler(async (req, res) => {
    const quantity = Number(req.body.quantity);
    check([[isPositiveInt(quantity) && quantity <= 99, 'Quantity must be between 1 and 99.']]);

    const cart = await loadCart(req.user._id);
    const item = cart.items.find((i) => i.product._id.equals(req.params.productId));
    if (!item) throw new ApiError(404, 'Item is not in your cart.');
    if (quantity > item.product.stock) {
      throw new ApiError(409, `Only ${item.product.stock} ${item.product.name} left in stock.`);
    }

    item.quantity = quantity;
    await cart.save();
    res.json({ success: true, cart: cartJSON(await loadCart(req.user._id)) });
  })
);

// DELETE /api/cart/:productId  -> remove one item
router.delete(
  '/:productId',
  asyncHandler(async (req, res) => {
    const cart = await loadCart(req.user._id);
    const before = cart.items.length;
    cart.items = cart.items.filter((i) => !i.product._id.equals(req.params.productId));
    if (cart.items.length === before) throw new ApiError(404, 'Item is not in your cart.');
    await cart.save();
    res.json({ success: true, cart: cartJSON(await loadCart(req.user._id)) });
  })
);

// DELETE /api/cart  -> empty the cart
router.delete(
  '/',
  asyncHandler(async (req, res) => {
    await Cart.updateOne({ user: req.user._id }, { $set: { items: [] } });
    res.json({ success: true, cart: { items: [], count: 0, subtotal: 0, tax: 0, total: 0 } });
  })
);

module.exports = { router, loadCart, cartJSON };
