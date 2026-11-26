// JWT authentication + role-based access control
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { ApiError } = require('./error');

// 1) protect: the request must carry a valid "Authorization: Bearer <token>" header
async function protect(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new ApiError(401, 'Please log in first.');

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(payload.id);
    if (!user) throw new ApiError(401, 'User no longer exists.');

    // Password changed after this token was issued -> old sessions stop working
    if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
      throw new ApiError(401, 'Password was changed. Please log in again.');
    }

    req.user = user;
    next();
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return next(new ApiError(401, 'Session expired. Please log in again.'));
    }
    next(err);
  }
}

// 2) allow: only the listed roles can use the route (e.g. allow('vendor'))
function allow(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, 'You are not allowed to do this.'));
    }
    next();
  };
}

module.exports = { protect, allow };
