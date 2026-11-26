// /api/products  -> product lookup (everyone logged in) + inventory management (vendor only)
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Product = require('../models/Product');
const Cart = require('../models/Cart');
const InventoryLog = require('../models/InventoryLog');
const { protect, allow } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../middleware/error');
const { isBarcode, isNonNegativeInt, isPositiveInt, isPrice, check } = require('../middleware/validate');
const { changeStock, log } = require('../services/inventory');

const router = express.Router();
const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads');
const TAX_RATES = [0, 5, 12, 18, 28];

router.use(protect); // every product route needs login

// GET /api/products?search=milk&category=Dairy  -> list products
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.search) {
      const safe = String(req.query.search).slice(0, 50).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // escape regex
      filter.$or = [{ name: new RegExp(safe, 'i') }, { barcode: new RegExp(safe, 'i') }];
    }
    if (req.query.category) filter.category = String(req.query.category);
    const products = await Product.find(filter).sort({ name: 1 });
    res.json({ success: true, products });
  })
);

// GET /api/products/categories
router.get(
  '/categories',
  asyncHandler(async (req, res) => {
    res.json({ success: true, categories: (await Product.distinct('category')).sort() });
  })
);

// GET /api/products/barcode/:barcode  -> product details after a scan (uses the barcode index)
router.get(
  '/barcode/:barcode',
  asyncHandler(async (req, res) => {
    const product = await Product.findOne({ barcode: req.params.barcode.trim() });
    if (!product) throw new ApiError(404, 'Invalid barcode. Product not found.');
    res.json({ success: true, product });
  })
);

// GET /api/products/logs?product=<id>  -> stock history (vendor)
router.get(
  '/logs',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const filter = req.query.product ? { product: req.query.product } : {};
    const logs = await InventoryLog.find(filter).populate('user', 'name').sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, logs });
  })
);

// ---------- validation ----------
function validateProduct(body, partial = false) {
  const has = (k) => body[k] !== undefined;
  const rules = [];
  if (!partial || has('name')) rules.push([typeof body.name === 'string' && body.name.trim().length >= 2 && body.name.length <= 120, 'Name must be 2-120 characters.']);
  if (!partial || has('barcode')) rules.push([isBarcode(body.barcode), 'Barcode must be 4-32 letters/digits.']);
  if (!partial || has('price')) rules.push([isPrice(body.price) && Number(body.price) <= 1000000, 'Price must be a number between 0 and 10,00,000.']);
  if (!partial || has('stock')) rules.push([isNonNegativeInt(body.stock) && Number(body.stock) <= 100000, 'Stock must be a whole number between 0 and 1,00,000.']);
  if (has('taxRate')) rules.push([TAX_RATES.includes(Number(body.taxRate)), 'GST must be 0, 5, 12, 18 or 28%.']);
  if (has('category')) rules.push([typeof body.category === 'string' && body.category.length <= 40, 'Category is too long.']);
  check(rules);
}

function pickFields(body) {
  const data = {};
  for (const k of ['name', 'barcode', 'price', 'stock', 'category', 'emoji', 'taxRate']) {
    if (body[k] !== undefined) data[k] = typeof body[k] === 'string' ? body[k].trim() : body[k];
  }
  if (data.price !== undefined) data.price = Math.round(Number(data.price) * 100) / 100;
  if (data.stock !== undefined) data.stock = Number(data.stock);
  if (data.taxRate !== undefined) data.taxRate = Number(data.taxRate);
  if (data.category === '') data.category = 'General';
  if (data.emoji !== undefined) data.emoji = String(data.emoji).slice(0, 4) || '📦';
  return data;
}

// POST /api/products  (vendor)
router.post(
  '/',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    validateProduct(req.body);
    const data = pickFields(req.body);
    if (await Product.exists({ barcode: data.barcode })) {
      throw new ApiError(409, 'A product with this barcode already exists.');
    }
    const product = await Product.create(data);
    await log({ product: product._id, productName: product.name, change: product.stock, stockAfter: product.stock, reason: 'created', user: req.user._id });
    res.status(201).json({ success: true, product });
  })
);

// PUT /api/products/:id  (vendor) -> edit details. Stock set here is logged as an "adjust".
router.put(
  '/:id',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    validateProduct(req.body, true);
    const data = pickFields(req.body);
    if (data.barcode && (await Product.exists({ barcode: data.barcode, _id: { $ne: req.params.id } }))) {
      throw new ApiError(409, 'Another product already uses this barcode.');
    }
    const before = await Product.findById(req.params.id);
    if (!before) throw new ApiError(404, 'Product not found.');

    const product = await Product.findByIdAndUpdate(req.params.id, data, { new: true, runValidators: true });
    if (data.stock !== undefined && data.stock !== before.stock) {
      await log({ product: product._id, productName: product.name, change: data.stock - before.stock, stockAfter: product.stock, reason: 'adjust', user: req.user._id, note: 'Edited by vendor' });
    }
    res.json({ success: true, product });
  })
);

// POST /api/products/:id/restock  { quantity }  -> atomic +quantity (safe even while shoppers are buying)
router.post(
  '/:id/restock',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const quantity = Number(req.body.quantity);
    check([[isPositiveInt(quantity) && quantity <= 10000, 'Quantity must be a whole number from 1 to 10,000.']]);
    const product = await changeStock(req.params.id, quantity, { reason: 'restock', user: req.user._id });
    if (!product) throw new ApiError(404, 'Product not found.');
    res.json({ success: true, product, message: `${product.name} restocked (+${quantity}).` });
  })
);

// POST /api/products/:id/image  { image: "data:image/jpeg;base64,..." }  -> product photo
// The browser resizes the photo first, so it is small. We check the type and size, then save it to /uploads.
router.post(
  '/:id/image',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.image || ''));
    if (!match) throw new ApiError(400, 'Image must be a PNG, JPEG or WEBP file.');
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 1024 * 1024) throw new ApiError(413, 'Image must be smaller than 1 MB.');

    const product = await Product.findById(req.params.id);
    if (!product) throw new ApiError(404, 'Product not found.');

    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const fileName = `${product._id}-${crypto.randomBytes(4).toString('hex')}.${ext}`; // random name, never user input
    fs.writeFileSync(path.join(UPLOAD_DIR, fileName), buffer);

    removeImageFile(product.image);
    product.image = '/uploads/' + fileName;
    await product.save();
    res.json({ success: true, product });
  })
);

// DELETE /api/products/:id/image
router.delete(
  '/:id/image',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const product = await Product.findById(req.params.id);
    if (!product) throw new ApiError(404, 'Product not found.');
    removeImageFile(product.image);
    product.image = '';
    await product.save();
    res.json({ success: true, product });
  })
);

function removeImageFile(imagePath) {
  if (!imagePath || !imagePath.startsWith('/uploads/')) return;
  fs.unlink(path.join(UPLOAD_DIR, path.basename(imagePath)), () => {});
}

// DELETE /api/products/:id  (vendor) -> also removes it from every cart. Old receipts keep their copy.
router.delete(
  '/:id',
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) throw new ApiError(404, 'Product not found.');
    await Cart.updateMany({}, { $pull: { items: { product: product._id } } });
    await log({ product: product._id, productName: product.name, change: -product.stock, stockAfter: 0, reason: 'deleted', user: req.user._id });
    removeImageFile(product.image);
    res.json({ success: true, message: `${product.name} deleted.` });
  })
);

module.exports = router;
