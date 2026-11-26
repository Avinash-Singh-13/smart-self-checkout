// Small input-validation helpers (kept simple instead of using a library)
const { ApiError } = require('./error');

const isEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const isBarcode = (v) => typeof v === 'string' && /^[0-9A-Za-z-]{4,32}$/.test(v.trim());
const isPositiveInt = (v) => Number.isInteger(Number(v)) && Number(v) >= 1;
const isNonNegativeInt = (v) => Number.isInteger(Number(v)) && Number(v) >= 0;
const isPrice = (v) => v !== '' && v !== null && !isNaN(v) && Number(v) >= 0;

// Throws a 400 error with the first failing rule
function check(rules) {
  for (const [ok, message] of rules) {
    if (!ok) throw new ApiError(400, message);
  }
}

module.exports = { isEmail, isBarcode, isPositiveInt, isNonNegativeInt, isPrice, check };
