const mongoose = require('mongoose');

// An invitation for someone to join a company's TruckFlow account.
// Only a SHA-256 hash of the emailed token is stored.
const inviteSchema = new mongoose.Schema({
  company:   { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  email:     { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  role:      { type: String, enum: ['member'], default: 'member' },
  tokenHash: { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true },
  invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

inviteSchema.index({ company: 1, email: 1 }, { unique: true });

module.exports = mongoose.model('Invite', inviteSchema);
