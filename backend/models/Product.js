const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // unique: true creates a unique INDEX -> fast barcode lookup + no duplicates
    barcode: { type: String, required: true, unique: true, trim: true },
    price: { type: Number, required: true, min: 0 }, // price before tax
    taxRate: { type: Number, enum: [0, 5, 12, 18, 28], default: 5 }, // GST %
    stock: { type: Number, required: true, min: 0 },
    category: { type: String, default: 'General', trim: true, maxlength: 40 },
    emoji: { type: String, default: '📦' }, // shown when there is no photo
    image: { type: String, default: '' } // e.g. /uploads/abc.jpg
  },
  { timestamps: true }
);

productSchema.index({ category: 1 }); // used by recommendations

module.exports = mongoose.model('Product', productSchema);
