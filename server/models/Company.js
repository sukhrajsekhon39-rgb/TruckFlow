const mongoose = require('mongoose');

// A trucking company (tenant). Every driver, truck, trailer, broker and load belongs to exactly one.
const companySchema = new mongoose.Schema({
  name:    { type: String, required: true, trim: true, maxlength: 120 },
  phone:   { type: String, trim: true, maxlength: 40 },
  email:   { type: String, trim: true, lowercase: true, maxlength: 254 },
  website: { type: String, trim: true, maxlength: 200 },
  address: { type: String, trim: true, maxlength: 300 },
  mc:      { type: String, trim: true, maxlength: 30 },
  dot:     { type: String, trim: true, maxlength: 30 },
  loadSeq: { type: Number, default: 0 }, // last auto load number used (TF-00001, ...)

  // How invoices read and how the company gets paid
  invoice: {
    terms:         { type: Number, min: 0, max: 180, default: 30 },  // days, when a broker has none
    remitTo:       { type: String, trim: true, maxlength: 600 },     // payment instructions when paid directly
    note:          { type: String, trim: true, maxlength: 500 },     // printed at the foot of every invoice
    detentionRate: { type: Number, min: 0, max: 1000, default: 0 },  // $ per hour after free time
    freeTimeHours: { type: Number, min: 0, max: 12, default: 2 },    // industry standard: 2 hours
    template:      { type: String, trim: true, maxlength: 20 },      // invoice style (utils/invoicePdf TEMPLATES)
  },
  // Factoring: invoices are assigned to and paid to the factoring company
  factoring: {
    enabled: { type: Boolean, default: false },
    name:    { type: String, trim: true, maxlength: 120 },
    email:   { type: String, trim: true, lowercase: true, maxlength: 254 },
    phone:   { type: String, trim: true, maxlength: 40 },
    address: { type: String, trim: true, maxlength: 300 },
    feePct:  { type: Number, min: 0, max: 20 },
    noa:     { type: String, trim: true, maxlength: 800 },  // notice of assignment wording
  },
}, { timestamps: true });

// Fields an owner may edit from Settings
companySchema.statics.EDITABLE = ['name', 'phone', 'email', 'website', 'address', 'mc', 'dot'];

module.exports = mongoose.model('Company', companySchema);
