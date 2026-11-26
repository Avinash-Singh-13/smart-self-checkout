// End-to-end API tests. Run with:  npm test
// Uses a SEPARATE test database, which is deleted at the end, so your real data is never touched.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret_for_automated_tests_only';
process.env.MONGODB_URI = (process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/smart_self_checkout_test');
process.env.RATE_LIMIT_PER_MIN = '100000';
process.env.RAZORPAY_KEY_ID = '';
process.env.RAZORPAY_KEY_SECRET = '';

const mongoose = require('mongoose');
const app = require('../backend/app');
const { seed, products: SEED_PRODUCTS, pastOrders: SEED_ORDERS, demoAccounts } = require('../backend/seed');
const Transaction = require('../backend/models/Transaction');
const { expireStaleOrders } = require('../backend/services/orders');
const { verifyRazorpaySignature, luhnValid } = require('../backend/services/payment');

// ---------- fixtures (derived from the seed data, so tests don't depend on specific products) ----------
const EXISTING = SEED_PRODUCTS[0]; // any seeded product
const BOUGHT_TOGETHER = SEED_PRODUCTS.find((p) => p.name === SEED_ORDERS[0][0][0]); // appears in past orders
const OUT_OF_STOCK = SEED_PRODUCTS.find((p) => p.stock === 0);
const IN_STOCK = SEED_PRODUCTS.find((p) => p.stock > 1);
const TEST_PRODUCT = { name: 'Test Item', barcode: 'TEST-0001', price: 100, stock: 2, taxRate: 18, category: 'Test' };
const NEW_PRICE = 200;
const PASSWORD = 'secret123';
const UNKNOWN_BARCODE = '0000000000';

// Valid test-gateway payment details (see backend/services/payment.js)
const nextYear = String((new Date().getFullYear() + 1) % 100).padStart(2, '0');
const GOOD_CARD = { number: '4111 1111 1111 1111', expiry: '12/' + nextYear, cvv: '123', name: 'Test User' };
const DECLINED_CARD = '4000 0000 0000 0002';
const GOOD_UPI = 'test.user@okbank';

const email = (label) => `${label}@example.com`;
const money = (n) => Math.round(n * 100) / 100;

let server, base, S, V, S2;

async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}
const login = async (address, password = demoAccounts.password) =>
  (await call('/api/auth/login', { method: 'POST', body: { email: address, password } })).data.token;
const register = (label, extra = {}) =>
  call('/api/auth/register', { method: 'POST', body: { name: 'Test ' + label, email: email(label), password: PASSWORD, ...extra } });
const add = (token, barcode, quantity = 1) => call('/api/cart/scan', { method: 'POST', token, body: { barcode, quantity, source: 'manual' } });
const product = async (barcode) => (await call('/api/products/barcode/' + barcode, { token: V })).data.product;

describe('Smart Self-Checkout API', () => {
before(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  await seed();
  server = app.listen(0);
  base = 'http://127.0.0.1:' + server.address().port;
  S = await login(demoAccounts.shopper.email);
  V = await login(demoAccounts.vendor.email);
});

after(async () => {
  server.close();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

// ---------------- Auth & security ----------------
test('register creates a SHOPPER even if role=vendor is sent', async () => {
  const r = await register('shopper2', { role: 'vendor' });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.role, 'shopper');
  S2 = r.data.token;
});

test('register validation: weak password, bad email, duplicate email', async () => {
  assert.equal((await call('/api/auth/register', { method: 'POST', body: { name: 'Test User', email: email('weak'), password: 'short' } })).status, 400);
  assert.equal((await call('/api/auth/register', { method: 'POST', body: { name: 'Test User', email: 'not-an-email', password: PASSWORD } })).status, 400);
  assert.equal((await call('/api/auth/register', { method: 'POST', body: { name: 'Test User', email: email('shopper2'), password: PASSWORD } })).status, 409);
});

test('login: wrong password 401, then locked out after 5 tries (429)', async () => {
  await register('lockout');
  for (let i = 0; i < 5; i++) {
    assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: email('lockout'), password: 'wrong-password' } })).status, 401);
  }
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: email('lockout'), password: PASSWORD } })).status, 429);
});

test('no token / bad token -> 401; wrong role -> 403', async () => {
  assert.equal((await call('/api/cart')).status, 401);
  assert.equal((await call('/api/cart', { token: 'garbage' })).status, 401);
  assert.equal((await call('/api/products', { method: 'POST', token: S, body: { name: 'Not Allowed', barcode: 'NOT-ALLOWED', price: 1, stock: 1 } })).status, 403);
  assert.equal((await call('/api/transactions', { token: S })).status, 403);
  assert.equal((await call('/api/cart', { token: V })).status, 403);
  assert.equal((await call('/api/auth/staff', { method: 'POST', token: S, body: {} })).status, 403);
});

test('vendor can create staff (vendor) accounts', async () => {
  const r = await call('/api/auth/staff', { method: 'POST', token: V, body: { name: 'Test Staff', email: email('staff'), password: PASSWORD } });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.role, 'vendor');
  const list = await call('/api/auth/staff', { token: V });
  assert.ok(list.data.staff.some((u) => u.email === email('staff')));
});

test('change password logs out old tokens', async () => {
  await register('password-change');
  const oldToken = await login(email('password-change'), PASSWORD);
  await new Promise((r) => setTimeout(r, 1100)); // tokens have 1-second precision
  assert.equal((await call('/api/auth/change-password', { method: 'POST', token: oldToken, body: { currentPassword: 'wrong-password', newPassword: 'newpass123' } })).status, 400);
  const r = await call('/api/auth/change-password', { method: 'POST', token: oldToken, body: { currentPassword: PASSWORD, newPassword: 'newpass123' } });
  assert.equal(r.status, 200);
  assert.equal((await call('/api/auth/me', { token: oldToken })).status, 401);
  assert.equal((await call('/api/auth/me', { token: r.data.token })).status, 200);
});

// ---------------- Products ----------------
let testId;
test('product CRUD with validation and unique barcode', async () => {
  assert.equal((await call('/api/products', { method: 'POST', token: V, body: { name: 'Duplicate', barcode: EXISTING.barcode, price: 1, stock: 1 } })).status, 409);
  assert.equal((await call('/api/products', { method: 'POST', token: V, body: { name: 'Bad Price', barcode: 'BAD-0001', price: -5, stock: 1 } })).status, 400);
  assert.equal((await call('/api/products', { method: 'POST', token: V, body: { name: 'Bad GST', barcode: 'BAD-0002', price: 5, stock: 1, taxRate: 7 } })).status, 400);

  const r = await call('/api/products', { method: 'POST', token: V, body: TEST_PRODUCT });
  assert.equal(r.status, 201);
  testId = r.data.product._id;

  const u = await call('/api/products/' + testId, { method: 'PUT', token: V, body: { price: NEW_PRICE } });
  assert.equal(u.data.product.price, NEW_PRICE);
  assert.equal((await call('/api/products/' + testId, { method: 'PUT', token: V, body: { barcode: EXISTING.barcode } })).status, 409);
  assert.equal((await call('/api/products/barcode/NOPE-0000', { token: S })).status, 404);
  assert.equal((await call('/api/products?search=' + encodeURIComponent(EXISTING.name), { token: S })).data.products.length, 1);
});

test('restock is logged in inventory history', async () => {
  const r = await call(`/api/products/${testId}/restock`, { method: 'POST', token: V, body: { quantity: 3 } });
  assert.equal(r.data.product.stock, TEST_PRODUCT.stock + 3);
  const logs = (await call('/api/products/logs?product=' + testId, { token: V })).data.logs;
  assert.deepEqual(logs.map((l) => l.reason), ['restock', 'created']);
  await call('/api/products/' + testId, { method: 'PUT', token: V, body: { stock: TEST_PRODUCT.stock } });
});

test('product photo upload: type + size checks', async () => {
  const png1x1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const r = await call(`/api/products/${testId}/image`, { method: 'POST', token: V, body: { image: png1x1 } });
  assert.equal(r.status, 200);
  assert.match(r.data.product.image, /^\/uploads\/.+\.png$/);
  const img = await fetch(base + r.data.product.image);
  assert.equal(img.status, 200);
  assert.equal((await call(`/api/products/${testId}/image`, { method: 'POST', token: V, body: { image: 'data:text/html;base64,PGgxPg==' } })).status, 400);
  assert.equal((await call(`/api/products/${testId}/image`, { method: 'DELETE', token: V })).data.product.image, '');
});

// ---------------- Cart ----------------
test('cart: invalid barcode, out of stock, duplicate scan, stock limits, GST totals', async () => {
  assert.equal((await call('/api/cart/scan', { method: 'POST', token: S2, body: { barcode: UNKNOWN_BARCODE } })).status, 404);
  assert.equal((await call('/api/cart/scan', { method: 'POST', token: S2, body: { barcode: OUT_OF_STOCK.barcode } })).status, 409); // out of stock

  assert.equal((await call('/api/cart/scan', { method: 'POST', token: S2, body: { barcode: TEST_PRODUCT.barcode } })).status, 200);
  assert.equal((await call('/api/cart/scan', { method: 'POST', token: S2, body: { barcode: TEST_PRODUCT.barcode } })).status, 429); // camera double-read

  let r = await add(S2, TEST_PRODUCT.barcode);
  assert.equal(r.data.cart.items.length, 1); // no duplicate row
  assert.equal(r.data.cart.count, 2);
  assert.equal((await add(S2, TEST_PRODUCT.barcode)).status, 409); // only 2 in stock
  assert.equal((await call('/api/cart/' + testId, { method: 'PATCH', token: S2, body: { quantity: 9 } })).status, 409);

  // subtotal + GST = total
  const subtotal = money(2 * NEW_PRICE);
  const tax = money(subtotal * TEST_PRODUCT.taxRate / 100);
  assert.equal(r.data.cart.subtotal, subtotal);
  assert.equal(r.data.cart.tax, tax);
  assert.equal(r.data.cart.total, money(subtotal + tax));
});

test('recommendations use "frequently bought together"', async () => {
  await call('/api/cart', { method: 'DELETE', token: S });
  await add(S, BOUGHT_TOGETHER.barcode);
  const r = await call('/api/cart/recommendations', { token: S });
  assert.ok(r.data.recommendations.length > 0);
  assert.equal(r.data.recommendations[0].reason, 'Frequently bought together');
  await call('/api/cart', { method: 'DELETE', token: S });
});

// ---------------- Checkout ----------------
test('empty cart checkout -> 400', async () => {
  const t = (await register('empty-cart')).data.token;
  assert.equal((await call('/api/checkout/create', { method: 'POST', token: t, body: {} })).status, 400);
});

test('creating an order RESERVES stock; a failed payment RELEASES it and keeps the cart', async () => {
  const c = await call('/api/checkout/create', { method: 'POST', token: S2, body: { paymentMethod: 'card' } });
  assert.equal(c.status, 201);
  assert.equal(c.data.order.status, 'pending');
  assert.equal((await product(TEST_PRODUCT.barcode)).stock, 0); // held for this shopper

  assert.equal((await call(`/api/checkout/${c.data.order._id}/pay`, { method: 'POST', token: S2, body: { method: 'card', card: { ...GOOD_CARD, number: '4111111111111112' } } })).status, 400); // fails Luhn
  assert.equal((await call(`/api/checkout/${c.data.order._id}/pay`, { method: 'POST', token: S2, body: { method: 'card', card: { ...GOOD_CARD, expiry: '01/20' } } })).status, 400); // expired

  const declined = await call(`/api/checkout/${c.data.order._id}/pay`, { method: 'POST', token: S2, body: { method: 'card', card: { ...GOOD_CARD, number: DECLINED_CARD } } });
  assert.equal(declined.status, 402);
  assert.equal(declined.data.order.status, 'failed');
  assert.equal((await product(TEST_PRODUCT.barcode)).stock, TEST_PRODUCT.stock); // released
  assert.equal((await call('/api/cart', { token: S2 })).data.cart.count, 2); // cart kept

  // can't pay a failed order
  assert.equal((await call(`/api/checkout/${c.data.order._id}/pay`, { method: 'POST', token: S2, body: { method: 'card', card: GOOD_CARD } })).status, 409);
});

test('stock gone between cart and checkout -> 409', async () => {
  await call('/api/products/' + testId, { method: 'PUT', token: V, body: { stock: 1 } });
  assert.equal((await call('/api/checkout/create', { method: 'POST', token: S2, body: {} })).status, 409);
  await call('/api/products/' + testId, { method: 'PUT', token: V, body: { stock: TEST_PRODUCT.stock } });
});

let paidOrder, receiptCode;
test('successful payment: invoice number, cart cleared, receipt available', async () => {
  const c = await call('/api/checkout/create', { method: 'POST', token: S2, body: { paymentMethod: 'upi' } });
  assert.equal((await call(`/api/checkout/${c.data.order._id}/pay`, { method: 'POST', token: S2, body: { method: 'upi', upiId: 'not-a-upi' } })).status, 400);
  const r = await call(`/api/checkout/${c.data.order._id}/pay`, { method: 'POST', token: S2, body: { method: 'upi', upiId: GOOD_UPI } });
  assert.equal(r.status, 200);
  assert.equal(r.data.order.status, 'paid');
  assert.match(r.data.order.invoiceNo, /^INV-\d{6}$/);
  assert.equal(r.data.order.total, money(2 * NEW_PRICE * (1 + TEST_PRODUCT.taxRate / 100)));
  paidOrder = r.data.order;
  receiptCode = r.data.receiptCode;

  assert.equal((await call('/api/cart', { token: S2 })).data.cart.count, 0);
  assert.equal((await product(TEST_PRODUCT.barcode)).stock, 0);

  // receipt: owner and vendor can see it, other shoppers cannot
  assert.equal((await call('/api/transactions/' + paidOrder._id, { token: S2 })).status, 200);
  assert.equal((await call('/api/transactions/' + paidOrder._id, { token: V })).status, 200);
  assert.equal((await call('/api/transactions/' + paidOrder._id, { token: S })).status, 403);
  // can't pay twice
  assert.equal((await call(`/api/checkout/${paidOrder._id}/pay`, { method: 'POST', token: S2, body: { method: 'upi', upiId: GOOD_UPI } })).status, 409);
});

test('race: two shoppers buying the last unit -> exactly one gets it', async () => {
  await call(`/api/products/${testId}/restock`, { method: 'POST', token: V, body: { quantity: 1 } });
  await add(S, TEST_PRODUCT.barcode);
  await add(S2, TEST_PRODUCT.barcode);
  const [a, b] = await Promise.all([
    call('/api/checkout/create', { method: 'POST', token: S, body: {} }),
    call('/api/checkout/create', { method: 'POST', token: S2, body: {} })
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  assert.equal((await product(TEST_PRODUCT.barcode)).stock, 0); // never negative
  const winner = a.status === 201 ? a : b;
  const winnerToken = a.status === 201 ? S : S2;
  await call(`/api/checkout/${winner.data.order._id}/cancel`, { method: 'POST', token: winnerToken, body: { reason: 'test' } });
  assert.equal((await product(TEST_PRODUCT.barcode)).stock, 1);
  await call('/api/cart', { method: 'DELETE', token: S });
  await call('/api/cart', { method: 'DELETE', token: S2 });
});

test('unpaid orders expire and release stock', async () => {
  const start = (await product(IN_STOCK.barcode)).stock;
  await add(S, IN_STOCK.barcode);
  const c = await call('/api/checkout/create', { method: 'POST', token: S, body: {} });
  assert.equal((await product(IN_STOCK.barcode)).stock, start - 1);
  await Transaction.updateOne({ _id: c.data.order._id }, { expiresAt: new Date(Date.now() - 1000) });
  await expireStaleOrders();
  assert.equal((await product(IN_STOCK.barcode)).stock, start);
  assert.equal((await call('/api/transactions/' + c.data.order._id, { token: S })).data.order.status, 'expired');
  assert.equal((await call(`/api/checkout/${c.data.order._id}/pay`, { method: 'POST', token: S, body: { method: 'card', card: GOOD_CARD } })).status, 409);
  await call('/api/cart', { method: 'DELETE', token: S });
});

test('payment helpers: Razorpay HMAC signature check + Luhn card check', () => {
  const secret = 'rzp_test_secret';
  const sig = crypto.createHmac('sha256', secret).update('order_1|pay_1').digest('hex');
  assert.equal(verifyRazorpaySignature('order_1', 'pay_1', sig, secret), true);
  assert.equal(verifyRazorpaySignature('order_1', 'pay_2', sig, secret), false);
  assert.equal(luhnValid('4111111111111111'), true);
  assert.equal(luhnValid('4111111111111112'), false);
});

// ---------------- Exit check & refunds ----------------
test('exit check: receipt QR works once; forged codes rejected', async () => {
  const ok = await call('/api/transactions/exit-check', { method: 'POST', token: V, body: { code: receiptCode } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.result, 'verified');
  const again = await call('/api/transactions/exit-check', { method: 'POST', token: V, body: { code: receiptCode } });
  assert.equal(again.status, 409);
  assert.equal(again.data.result, 'already_used');
  const forged = receiptCode.slice(0, -1) + (receiptCode.endsWith('a') ? 'b' : 'a');
  assert.equal((await call('/api/transactions/exit-check', { method: 'POST', token: V, body: { code: forged } })).status, 400);
  assert.equal((await call('/api/transactions/exit-check', { method: 'POST', token: S, body: { code: receiptCode } })).status, 403);
});

test('refund returns stock and cannot happen twice', async () => {
  const before = (await product(TEST_PRODUCT.barcode)).stock;
  assert.equal((await call(`/api/transactions/${paidOrder._id}/refund`, { method: 'POST', token: V, body: {} })).status, 400); // reason required
  const r = await call(`/api/transactions/${paidOrder._id}/refund`, { method: 'POST', token: V, body: { reason: 'Damaged item' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.order.status, 'refunded');
  assert.equal((await product(TEST_PRODUCT.barcode)).stock, before + paidOrder.items[0].quantity);
  assert.equal((await call(`/api/transactions/${paidOrder._id}/refund`, { method: 'POST', token: V, body: { reason: 'again' } })).status, 409);
});

// ---------------- Vendor reports ----------------
test('sales history: filters + pagination + CSV export', async () => {
  const all = await call('/api/transactions?limit=5', { token: V });
  assert.equal(all.data.transactions.length, 5);
  assert.ok(all.data.pages >= 2);
  const failed = await call('/api/transactions?status=failed', { token: V });
  assert.ok(failed.data.transactions.every((t) => t.status === 'failed'));
  const search = await call('/api/transactions?search=' + paidOrder.invoiceNo, { token: V });
  assert.equal(search.data.total, 1);
  assert.equal((await call('/api/transactions?from=not-a-date', { token: V })).status, 400);

  const csv = await call('/api/transactions/export?status=refunded', { token: V });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.data, /Damaged|INV-/);
});

test('stats for the dashboard', async () => {
  const { stats } = (await call('/api/transactions/stats', { token: V })).data;
  assert.equal(stats.daily.length, 7);
  assert.ok(stats.orders >= SEED_ORDERS.length);
  assert.ok(stats.refunds >= 1);
  assert.ok(stats.failedPayments >= 2);
  assert.ok(stats.taxCollected > 0);
});

test('my orders hides pending orders', async () => {
  const r = await call('/api/transactions/my', { token: S2 });
  assert.ok(r.data.transactions.every((t) => t.status !== 'pending'));
});

// ---------------- Misc ----------------
test('delete product removes it from carts; bad ids and unknown routes handled', async () => {
  await add(S, TEST_PRODUCT.barcode);
  assert.equal((await call('/api/products/' + testId, { method: 'DELETE', token: V })).status, 200);
  assert.equal((await call('/api/cart', { token: S })).data.cart.count, 0);
  assert.equal((await call('/api/products/' + testId, { method: 'DELETE', token: V })).status, 404);
  assert.equal((await call('/api/products/not-an-id', { method: 'DELETE', token: V })).status, 400);
  const r = await call('/api/nope', { token: V });
  assert.equal(r.status, 404);
  assert.equal(r.data.success, false);
});

test('frontend pages are served', async () => {
  for (const p of ['/', '/shopper.html', '/vendor.html', '/receipt.html', '/barcodes.html', '/css/style.css', '/js/api.js', '/js/shopper.js', '/js/vendor.js', '/sw.js', '/manifest.json']) {
    assert.equal((await fetch(base + p)).status, 200, p);
  }
});
});
