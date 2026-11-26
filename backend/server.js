// Entry point: load settings, connect MongoDB, start the web server and background jobs.
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const { seedIfEmpty } = require('./seed');
const { expireStaleOrders } = require('./services/orders');

const PORT = process.env.PORT || 5000;

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  console.error('JWT_SECRET is missing or too short. Copy .env.example to .env and set it.');
  process.exit(1);
}

const app = require('./app');

async function start() {
  await connectDB();
  await seedIfEmpty();

  // Background job: every minute, release stock held by unpaid orders whose time ran out
  await expireStaleOrders();
  const job = setInterval(() => expireStaleOrders().catch((e) => console.error('Expiry job:', e.message)), 60 * 1000);

  const server = app.listen(PORT, () => {
    console.log(`\n  Smart Self-Checkout running at  http://localhost:${PORT}`);
    console.log(`  Payment gateway: ${process.env.RAZORPAY_KEY_ID ? 'Razorpay' : 'Demo (add Razorpay keys in .env for real payments)'}\n`);
  });

  // Graceful shutdown: finish requests, then close the DB connection
  const shutdown = () => {
    console.log('\nShutting down...');
    clearInterval(job);
    server.close(() => mongoose.disconnect().then(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('\nCould not start:', err.message);
  console.error('Make sure MongoDB is running and MONGODB_URI in .env is correct.\n');
  process.exit(1);
});
