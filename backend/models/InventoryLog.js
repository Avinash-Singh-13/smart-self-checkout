const mongoose = require('mongoose');
const { Schema } = mongoose;

// Every stock change is recorded here, so the vendor can see WHY stock changed.
const inventoryLogSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product' },
    productName: String,
    change: { type: Number, required: true }, // +10 restock, -2 sale ...
    stockAfter: Number,
    reason: { type: String, enum: ['created', 'restock', 'adjust', 'sale', 'release', 'refund', 'deleted'], required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User' },
    order: { type: Schema.Types.ObjectId, ref: 'Transaction' },
    note: String
  },
  { timestamps: true }
);

inventoryLogSchema.index({ product: 1, createdAt: -1 });
inventoryLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('InventoryLog', inventoryLogSchema);
