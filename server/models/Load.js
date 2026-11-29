const mongoose = require('mongoose');

const STAGES = ['Booked', 'At pickup', 'En route', 'At delivery', 'Delivered'];
const EXTRA_TYPES = ['Detention', 'Lumper', 'Layover', 'TONU', 'Fuel surcharge', 'Other'];

const loadSchema = new mongoose.Schema({
  company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  loadNumber: { type: String, required: true, trim: true },
  status: { type: String, enum: ['Pending', 'In Transit', 'Delivered', 'Invoiced', 'Paid'], default: 'Pending' },
  // Where the trip is right now (finer than status while the truck is on the load)
  stage: { type: String, enum: STAGES, default: 'Booked' },
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver' },
  truck: { type: mongoose.Schema.Types.ObjectId, ref: 'Truck' },
  trailer: { type: mongoose.Schema.Types.ObjectId, ref: 'Trailer' },
  broker: { type: mongoose.Schema.Types.ObjectId, ref: 'Broker' },
  // actualTime = when the truck arrived; departedAt = when it left (loaded / empty)
  pickup: {
    address: String, city: String, state: String, zip: String,
    scheduledTime: Date, actualTime: Date, departedAt: Date,
  },
  delivery: {
    address: String, city: String, state: String, zip: String,
    scheduledTime: Date, actualTime: Date, departedAt: Date,
  },
  rate: { type: Number, default: 0, min: 0 },               // linehaul
  // Extra charges billed on top of the linehaul
  extras: [{
    type: { type: String, enum: EXTRA_TYPES, required: true },
    amount: { type: Number, required: true, min: 0, max: 1000000 },
    note: { type: String, trim: true, maxlength: 200 },
  }],
  total: { type: Number, default: 0 },                       // rate + extras (kept in step on save)
  brokerRef: { type: String, trim: true, maxlength: 60 },    // the broker's load / order number
  miles: { type: Number, default: 0 },
  ratePerMile: { type: Number, default: 0 },
  commodity: String,
  weight: Number,
  documents: [{
    name: String,
    type: { type: String, enum: ['BOL', 'Ratecon', 'Lumper Receipt', 'Detention', 'Other'] },
    filePath: String,
    mimetype: String,
    uploadedAt: { type: Date, default: Date.now }
  }],
  notes: String,
  invoiceGenerated: { type: Boolean, default: false },
  invoiceDate: Date,
  invoiceSentAt: Date,
  invoiceSentTo: { type: String, maxlength: 300 },
  factored: Boolean,   // empty = follow the company's factoring setting
  paidAt: Date,
}, { timestamps: true });

loadSchema.pre('save', function(next) {
  this.total = (this.rate || 0) + (this.extras || []).reduce((sum, x) => sum + (x.amount || 0), 0);
  this.ratePerMile = this.rate > 0 && this.miles > 0
    ? parseFloat((this.rate / this.miles).toFixed(2))
    : 0;
  next();
});

// Numbers only need to be unique within a company
loadSchema.index({ company: 1, loadNumber: 1 }, { unique: true });
loadSchema.index({ company: 1, createdAt: -1 }); // the loads list, newest first

module.exports = mongoose.model('Load', loadSchema);
module.exports.STAGES = STAGES;
module.exports.EXTRA_TYPES = EXTRA_TYPES;
