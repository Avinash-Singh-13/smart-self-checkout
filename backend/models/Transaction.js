const mongoose = require('mongoose');
const { Schema } = mongoose;

// A transaction = one checkout attempt (an order + its payment).
// Life cycle:  pending ──► paid ──► refunded
//                 └──► failed / expired   (stock is released)
// Item name/price/tax are COPIED at purchase time so receipts never change later.
const transactionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    items: [
      {
        _id: false,
        product: { type: Schema.Types.ObjectId, ref: 'Product' },
        name: String,
        barcode: String,
        price: Number,
        quantity: Number,
        taxRate: Number,
        lineTotal: Number, // price × quantity
        tax: Number
      }
    ],
    subtotal: { type: Number, required: true },
    tax: { type: Number, required: true },
    total: { type: Number, required: true },

    status: { type: String, enum: ['pending', 'paid', 'failed', 'expired', 'refunded'], default: 'pending' },
    paymentMethod: { type: String, enum: ['card', 'upi', 'razorpay'], default: 'card' },
    gateway: { type: String, enum: ['demo', 'razorpay'], default: 'demo' },
    gatewayOrderId: String, // Razorpay order id
    paymentId: String,
    failureReason: String,
    invoiceNo: { type: String, unique: true, sparse: true }, // given only when paid

    expiresAt: Date, // pending orders hold stock until this time
    paidAt: Date,
    refundedAt: Date,
    refundedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    refundReason: String,
    exitVerifiedAt: Date, // receipt QR scanned at the store exit
    exitVerifiedBy: { type: Schema.Types.ObjectId, ref: 'User' }
  },
  { timestamps: true }
);

transactionSchema.index({ user: 1, createdAt: -1 });
transactionSchema.index({ status: 1, createdAt: -1 });
transactionSchema.index({ status: 1, expiresAt: 1 }); // find expired pending orders fast

module.exports = mongoose.model('Transaction', transactionSchema);
