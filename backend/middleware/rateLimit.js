// Simple in-memory rate limiter (no extra library).
// Counts requests per key in a time window; too many -> 429.
const { ApiError } = require('./error');

function rateLimit({ windowMs, max, keyFn = (req) => req.ip, message = 'Too many requests. Please slow down.' }) {
  const hits = new Map(); // key -> { count, resetAt }

  // clean old entries every minute so memory stays small
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt < now) hits.delete(k);
  }, 60 * 1000).unref();

  const middleware = (req, res, next) => {
    const key = keyFn(req);
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt < now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    if (entry.count > max) {
      res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
      return next(new ApiError(429, message));
    }
    next();
  };
  middleware.reset = (key) => hits.delete(key); // e.g. after a successful login
  return middleware;
}

module.exports = rateLimit;
