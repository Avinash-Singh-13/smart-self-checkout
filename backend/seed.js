// Demo data. Runs automatically on first start (empty database).
// Run "npm run seed" to RESET the database back to this demo data.
const bcrypt = require('bcryptjs');
const User = require('./models/User');
const Product = require('./models/Product');
const Cart = require('./models/Cart');
const Transaction = require('./models/Transaction');
const InventoryLog = require('./models/InventoryLog');
const Counter = require('./models/Counter');
const { priceLines } = require('./services/pricing');

const products = [
  { name: 'Fresh Milk 1L', barcode: '8901234567890', price: 62, taxRate: 0, stock: 40, category: 'Dairy', emoji: '🥛' },
  { name: 'Brown Bread', barcode: '8901234567891', price: 45, taxRate: 0, stock: 25, category: 'Bakery', emoji: '🍞' },
  { name: 'Farm Eggs (12)', barcode: '8901234567892', price: 84, taxRate: 0, stock: 30, category: 'Dairy', emoji: '🥚' },
  { name: 'Butter 100g', barcode: '8901234567893', price: 58, taxRate: 12, stock: 20, category: 'Dairy', emoji: '🧈' },
  { name: 'Bananas (6)', barcode: '8901234567894', price: 48, taxRate: 0, stock: 35, category: 'Fruits', emoji: '🍌' },
  { name: 'Red Apples 1kg', barcode: '8901234567895', price: 180, taxRate: 0, stock: 18, category: 'Fruits', emoji: '🍎' },
  { name: 'Ground Coffee', barcode: '8901234567896', price: 320, taxRate: 5, stock: 12, category: 'Beverages', emoji: '☕' },
  { name: 'Green Tea (25)', barcode: '8901234567897', price: 150, taxRate: 5, stock: 4, category: 'Beverages', emoji: '🍵' },
  { name: 'Orange Juice 1L', barcode: '8901234567898', price: 120, taxRate: 12, stock: 15, category: 'Beverages', emoji: '🧃' },
  { name: 'Basmati Rice 1kg', barcode: '8901234567899', price: 140, taxRate: 5, stock: 22, category: 'Grocery', emoji: '🍚' },
  { name: 'Pasta 500g', barcode: '8901234567900', price: 95, taxRate: 12, stock: 3, category: 'Grocery', emoji: '🍝' },
  { name: 'Dark Chocolate', barcode: '8901234567901', price: 110, taxRate: 18, stock: 26, category: 'Snacks', emoji: '🍫' },
  { name: 'Potato Chips', barcode: '8901234567902', price: 30, taxRate: 12, stock: 50, category: 'Snacks', emoji: '🥔' },
  { name: 'Cookies Pack', barcode: '8901234567903', price: 40, taxRate: 18, stock: 0, category: 'Snacks', emoji: '🍪' }
];

// A few past paid orders so the dashboard + recommendations have data
const pastOrders = [
  [['Fresh Milk 1L', 2], ['Brown Bread', 1], ['Butter 100g', 1]],
  [['Fresh Milk 1L', 1], ['Farm Eggs (12)', 1], ['Brown Bread', 1]],
  [['Ground Coffee', 1], ['Dark Chocolate', 2]],
  [['Bananas (6)', 1], ['Red Apples 1kg', 1], ['Orange Juice 1L', 1]],
  [['Potato Chips', 3], ['Orange Juice 1L', 1]],
  [['Pasta 500g', 2], ['Basmati Rice 1kg', 1]]
];

// Demo logins (shown on the login page and in the README)
const demoAccounts = {
  password: 'password123',
  vendor: { name: 'Store Manager', email: 'vendor@demo.com' },
  shopper: { name: 'Demo Shopper', email: 'shopper@demo.com' }
};

async function seed() {
  await Promise.all([User, Product, Cart, Transaction, InventoryLog, Counter].map((M) => M.deleteMany({})));

  const password = await bcrypt.hash(demoAccounts.password, 10);
  const [vendor, shopper] = await User.create([
    { ...demoAccounts.vendor, password, role: 'vendor' },
    { ...demoAccounts.shopper, password, role: 'shopper' }
  ]);
  const created = await Product.insertMany(products);
  await InventoryLog.insertMany(created.map((p) => ({
    product: p._id, productName: p.name, change: p.stock, stockAfter: p.stock, reason: 'created', user: vendor._id
  })));

  const byName = Object.fromEntries(created.map((p) => [p.name, p]));
  for (let i = 0; i < pastOrders.length; i++) {
    const priced = priceLines(pastOrders[i].map(([name, quantity]) => ({ product: byName[name], quantity })));
    const day = new Date();
    day.setDate(day.getDate() - (pastOrders.length - 1 - i)); // spread over the last days
    await Transaction.create({
      user: shopper._id,
      items: priced.items.map((x) => ({
        product: x.product._id, name: x.product.name, barcode: x.product.barcode, price: x.product.price,
        quantity: x.quantity, taxRate: x.product.taxRate, lineTotal: x.lineTotal, tax: x.tax
      })),
      subtotal: priced.subtotal, tax: priced.tax, total: priced.total,
      status: 'paid', gateway: 'demo', paymentMethod: i % 2 ? 'upi' : 'card',
      paymentId: 'pay_demo_seed' + (i + 1),
      invoiceNo: 'INV-' + String(await Counter.next('invoice')).padStart(6, '0'),
      paidAt: day, createdAt: day, updatedAt: day
    });
  }

  console.log('Demo data loaded: 2 users, %d products, %d orders.', created.length, pastOrders.length);
}

async function seedIfEmpty() {
  if ((await User.countDocuments()) === 0) await seed();
}

// "npm run seed" -> run directly
if (require.main === module) {
  require('dotenv').config();
  const mongoose = require('mongoose');
  require('./config/db')()
    .then(seed)
    .then(() => mongoose.disconnect())
    .catch((err) => {
      console.error('Seed failed:', err.message);
      process.exit(1);
    });
}

module.exports = { seed, seedIfEmpty, products, pastOrders, demoAccounts };
