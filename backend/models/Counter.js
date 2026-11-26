const mongoose = require('mongoose');

// Gives sequential numbers (INV-000001, INV-000002 ...).
// $inc is atomic, so two orders paid at the same moment never get the same number.
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } });
const Counter = mongoose.model('Counter', counterSchema);

Counter.next = async function (name) {
  const doc = await Counter.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return doc.seq;
};

module.exports = Counter;
