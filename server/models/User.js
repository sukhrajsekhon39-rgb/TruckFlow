const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name:     { type: String, required: true, trim: true, maxlength: 100 },
  email:    { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  company:  { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
  role:     { type: String, enum: ['owner', 'member'], default: 'owner' },

  // Bumped on password change / "sign out everywhere"; old sessions stop working.
  tokenVersion: { type: Number, default: 0 },

  // When the first-run tour was finished or skipped (empty = show it)
  tourCompletedAt: { type: Date },

  // Brute-force protection
  failedLogins: { type: Number, default: 0, select: false },
  lockUntil:    { type: Date, select: false },

  // Password reset (only a SHA-256 hash of the emailed token is stored)
  resetTokenHash:    { type: String, select: false },
  resetTokenExpires: { type: Date, select: false },

  // Email verification (accounts made before this existed have no value and count as verified)
  emailVerified:      { type: Boolean },
  verifyTokenHash:    { type: String, select: false },
  verifyTokenExpires: { type: Date, select: false },

  lastLoginAt: Date,
}, { timestamps: true });

userSchema.methods.toSafeJSON = function () {
  return {
    id: this._id, name: this.name, email: this.email, role: this.role, createdAt: this.createdAt,
    tourDone: !!this.tourCompletedAt, emailVerified: this.emailVerified !== false,
  };
};

module.exports = mongoose.model('User', userSchema);
