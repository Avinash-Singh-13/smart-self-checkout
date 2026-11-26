// /api/auth  -> register, login, profile, password, staff accounts
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { protect, allow } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../middleware/error');
const { isEmail, check } = require('../middleware/validate');
const rateLimit = require('../middleware/rateLimit');

const router = express.Router();

// Max 5 wrong logins per email+IP in 15 minutes (stops password guessing)
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyFn: (req) => `${req.ip}:${String(req.body.email || '').toLowerCase()}`,
  message: 'Too many login attempts. Try again in 15 minutes.'
});

function createToken(user) {
  return jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '1d'
  });
}

const validPassword = (p) => typeof p === 'string' && p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);
const PASSWORD_RULE = 'Password must be at least 8 characters with a letter and a number.';

// POST /api/auth/register  -> public sign-up is ALWAYS a shopper account
router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const { name, email, password } = req.body;
    check([
      [typeof name === 'string' && name.trim().length >= 2, 'Name must be at least 2 characters.'],
      [isEmail(email), 'Please enter a valid email.'],
      [validPassword(password), PASSWORD_RULE]
    ]);

    if (await User.findOne({ email: email.toLowerCase() })) {
      throw new ApiError(409, 'An account with this email already exists.');
    }

    const user = await User.create({ name, email, password: await bcrypt.hash(password, 10), role: 'shopper' });
    res.status(201).json({ success: true, token: createToken(user), user: user.toSafeJSON() });
  })
);

// POST /api/auth/login
router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    check([
      [isEmail(email), 'Please enter a valid email.'],
      [typeof password === 'string' && password.length > 0, 'Password is required.']
    ]);

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new ApiError(401, 'Wrong email or password.');
    }

    loginLimiter.reset(`${req.ip}:${email.toLowerCase()}`); // successful login clears the counter
    res.json({ success: true, token: createToken(user), user: user.toSafeJSON() });
  })
);

// GET /api/auth/me
router.get('/me', protect, (req, res) => {
  res.json({ success: true, user: req.user.toSafeJSON() });
});

// PATCH /api/auth/me  { name }  -> update profile
router.patch(
  '/me',
  protect,
  asyncHandler(async (req, res) => {
    const { name } = req.body;
    check([[typeof name === 'string' && name.trim().length >= 2, 'Name must be at least 2 characters.']]);
    req.user.name = name.trim();
    await req.user.save();
    res.json({ success: true, user: req.user.toSafeJSON() });
  })
);

// POST /api/auth/change-password  { currentPassword, newPassword }
router.post(
  '/change-password',
  protect,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    check([[validPassword(newPassword), PASSWORD_RULE]]);
    if (!(await bcrypt.compare(String(currentPassword || ''), req.user.password))) {
      throw new ApiError(400, 'Current password is wrong.');
    }
    req.user.password = await bcrypt.hash(newPassword, 10);
    req.user.passwordChangedAt = new Date(); // old tokens stop working
    await req.user.save();
    // Return a fresh token so THIS device stays logged in
    res.json({ success: true, message: 'Password changed.', token: createToken(req.user), user: req.user.toSafeJSON() });
  })
);

// GET /api/auth/staff  -> list vendor accounts (vendor only)
router.get(
  '/staff',
  protect,
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const staff = await User.find({ role: 'vendor' }).sort({ createdAt: 1 });
    res.json({ success: true, staff: staff.map((u) => u.toSafeJSON()) });
  })
);

// POST /api/auth/staff  -> a vendor creates another vendor account.
// (Public sign-up cannot create vendors, otherwise anyone could edit the store.)
router.post(
  '/staff',
  protect,
  allow('vendor'),
  asyncHandler(async (req, res) => {
    const { name, email, password } = req.body;
    check([
      [typeof name === 'string' && name.trim().length >= 2, 'Name must be at least 2 characters.'],
      [isEmail(email), 'Please enter a valid email.'],
      [validPassword(password), PASSWORD_RULE]
    ]);
    if (await User.findOne({ email: email.toLowerCase() })) {
      throw new ApiError(409, 'An account with this email already exists.');
    }
    const user = await User.create({
      name, email, password: await bcrypt.hash(password, 10), role: 'vendor', createdBy: req.user._id
    });
    res.status(201).json({ success: true, user: user.toSafeJSON() });
  })
);

module.exports = router;
