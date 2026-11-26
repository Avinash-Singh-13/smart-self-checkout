// Builds the Express app (routes + middleware). server.js starts it.
// Keeping them separate lets the automated tests start the app on their own.
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const rateLimit = require('./middleware/rateLimit');
const { notFound, errorHandler } = require('./middleware/error');
const { razorpayEnabled } = require('./services/payment');

const app = express();
app.set('trust proxy', 1); // correct client IP when running behind a proxy (Render, Nginx...)
app.disable('x-powered-by'); // don't advertise Express

// ---------- security headers ----------
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  next();
});

// ---------- body parsing ----------
// Product photos are sent as base64, so only that route gets a bigger limit
app.use('/api/products/:id/image', express.json({ limit: '2mb' }));
app.use(express.json({ limit: '100kb' }));

// ---------- logging + general rate limit ----------
if (process.env.NODE_ENV !== 'test') {
  app.use('/api', (req, res, next) => {
    const start = Date.now();
    res.on('finish', () => console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - start}ms)`));
    next();
  });
}
app.use('/api', rateLimit({ windowMs: 60 * 1000, max: Number(process.env.RATE_LIMIT_PER_MIN) || 300 }));

// ---------- API routes ----------
app.get('/api/health', (req, res) => {
  res.json({ success: true, status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' });
});

// Public settings the frontend needs
app.get('/api/config', (req, res) => {
  res.json({
    success: true,
    storeName: process.env.STORE_NAME || 'Smart Store',
    currency: 'INR',
    gateway: razorpayEnabled() ? 'razorpay' : 'demo'
  });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/products', require('./routes/products'));
app.use('/api/cart', require('./routes/cart').router);
app.use('/api/checkout', require('./routes/checkout'));
app.use('/api/transactions', require('./routes/transactions'));
app.use('/api', notFound); // unknown /api/* routes -> JSON 404

// ---------- frontend + uploaded photos ----------
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads'), { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, '..', 'frontend')));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
