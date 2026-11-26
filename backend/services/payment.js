// Payment gateways.
// 1) Razorpay (real): used automatically when RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET are set in .env
// 2) Demo gateway: built-in test gateway that behaves like a real one (validates the card / UPI ID,
//    has test cards that get declined), so the project runs without any account.
const crypto = require('crypto');
const { ApiError } = require('../middleware/error');

const razorpayEnabled = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);

// ---------- Razorpay ----------
// Create an order on Razorpay's server (amount is in paise: ₹1 = 100 paise)
async function createRazorpayOrder(amountRupees, receipt) {
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: Math.round(amountRupees * 100), currency: 'INR', receipt: String(receipt) })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(502, 'Payment gateway error: ' + (data.error?.description || res.status));
  return data; // { id: 'order_xxx', amount, ... }
}

// Razorpay success callback check: signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret)
// If it matches, the payment really came from Razorpay and was not faked by the browser.
function verifyRazorpaySignature(orderId, paymentId, signature, secret = process.env.RAZORPAY_KEY_SECRET) {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- Demo gateway ----------
// Luhn checksum: the standard check every real card number passes
function luhnValid(number) {
  let sum = 0;
  let double = false;
  for (let i = number.length - 1; i >= 0; i--) {
    let d = Number(number[i]);
    if (double) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

// Test values (like Stripe/Razorpay test mode)
const DECLINED_CARDS = {
  '4000000000000002': 'Card declined by bank.',
  '4000000000009995': 'Insufficient funds.',
  '4000000000000069': 'Card expired.'
};

function demoCharge({ method, card = {}, upiId }) {
  const paymentId = () => 'pay_demo_' + crypto.randomBytes(7).toString('hex');

  if (method === 'card') {
    const number = String(card.number || '').replace(/\s+/g, '');
    const [mm, yy] = String(card.expiry || '').split('/').map((s) => Number(s));
    if (!/^\d{13,19}$/.test(number) || !luhnValid(number)) throw new ApiError(400, 'Invalid card number.');
    if (!mm || mm < 1 || mm > 12 || yy === undefined || isNaN(yy)) throw new ApiError(400, 'Expiry must be MM/YY.');
    const endOfMonth = new Date(2000 + yy, mm, 1); // first day of the NEXT month
    if (endOfMonth <= new Date()) throw new ApiError(400, 'This card has expired.');
    if (!/^\d{3,4}$/.test(String(card.cvv || ''))) throw new ApiError(400, 'CVV must be 3 or 4 digits.');
    if (!card.name || String(card.name).trim().length < 2) throw new ApiError(400, 'Enter the name on the card.');

    if (DECLINED_CARDS[number]) return { ok: false, reason: DECLINED_CARDS[number] };
    return { ok: true, paymentId: paymentId(), last4: number.slice(-4) };
  }

  if (method === 'upi') {
    const id = String(upiId || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,}@[a-z]{2,}$/.test(id)) throw new ApiError(400, 'Invalid UPI ID (example: name@okbank).');
    if (id === 'failure@upi') return { ok: false, reason: 'UPI payment was declined.' };
    return { ok: true, paymentId: paymentId() };
  }

  throw new ApiError(400, 'Unsupported payment method.');
}

module.exports = { razorpayEnabled, createRazorpayOrder, verifyRazorpaySignature, demoCharge, luhnValid };
