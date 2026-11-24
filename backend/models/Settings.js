const mongoose = require('mongoose');

const settingsSchema = new mongoose.Schema(
  {
    _id: { type: String, default: 'default' },
    cafeName: { type: String, default: 'Sonu Cyber Cafe' },
    upiId: { type: String, trim: true, default: '' },
    rateBwSingle: { type: Number, default: 2 },
    rateBwDouble: { type: Number, default: 3 },
    rateColorSingle: { type: Number, default: 10 },
    rateColorDouble: { type: Number, default: 18 },
    minOrderAmount: { type: Number, default: 5 },
    updatedBy: { type: String, default: 'Admin' },
  },
  { timestamps: true },
);

const pricingSchema = new mongoose.Schema({
  _id: { type: String, default: 'default' },
  bw: Number,
  color: Number,
  minimum: Number,
});

const Settings = mongoose.models.Settings || mongoose.model('Settings', settingsSchema);
const Pricing = mongoose.models.Pricing || mongoose.model('Pricing', pricingSchema);

module.exports = { Settings, Pricing };
