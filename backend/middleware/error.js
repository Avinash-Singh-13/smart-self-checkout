// Central error handling: every error ends up here and is returned as
// { success: false, message: "..." } with a proper HTTP status code.

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Wraps async route handlers so thrown errors reach the error handler
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function notFound(req, res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Something went wrong.';

  if (err.code === 11000) {
    status = 409; // MongoDB duplicate key (e.g. same barcode or email)
    const field = Object.keys(err.keyValue || {})[0] || 'value';
    message = `This ${field} already exists.`;
  } else if (err.name === 'ValidationError') {
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join(' ');
  } else if (err.name === 'CastError') {
    status = 400;
    message = 'Invalid id.';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Invalid JSON body.';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'Request is too large.';
  }

  if (status >= 500) {
    console.error(err);
    if (process.env.NODE_ENV === 'production') message = 'Internal server error.'; // don't leak details
  }
  res.status(status).json({ success: false, message });
}

module.exports = { ApiError, asyncHandler, notFound, errorHandler };
