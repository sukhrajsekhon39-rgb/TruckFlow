const express = require('express');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const Company = require('../models/Company');
const Invite = require('../models/Invite');
const requireAuth = require('../middleware/auth');
const { requireOwner } = require('../middleware/auth');
const {
  issueSession, clearSession, passwordProblem, hashPassword, checkPassword, DUMMY_HASH,
  cleanEmail, validEmail, newResetToken, sha256, serverError,
} = require('../utils/security');
const { sendMail, appUrl } = require('../utils/mailer');
const { TEMPLATES, DEFAULT_TEMPLATE } = require('../utils/invoicePdf');

const router = express.Router();

const MAX_FAILED = 8;              // failed sign-ins before the account pauses
const LOCK_MINUTES = 15;
const RESET_MINUTES = 30;

const limiter = (windowMin, max, keyFn) => rateLimit({
  windowMs: windowMin * 60 * 1000,
  limit: max,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: keyFn || (req => req.ip),
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});
const loginLimiter  = limiter(15, 20, req => `${req.ip}|${cleanEmail(req.body?.email)}`);
const signupLimiter = limiter(60, 10);
const resetLimiter  = limiter(60, 8);

const companyJSON = c => c && ({
  id: c._id, name: c.name, phone: c.phone || '', email: c.email || '', website: c.website || '',
  address: c.address || '', mc: c.mc || '', dot: c.dot || '',
  invoice: {
    terms: c.invoice?.terms ?? 30, remitTo: c.invoice?.remitTo || '', note: c.invoice?.note || '',
    detentionRate: c.invoice?.detentionRate ?? 0, freeTimeHours: c.invoice?.freeTimeHours ?? 2,
    template: TEMPLATES[c.invoice?.template] ? c.invoice.template : DEFAULT_TEMPLATE,
  },
  factoring: {
    enabled: !!c.factoring?.enabled, name: c.factoring?.name || '', email: c.factoring?.email || '',
    phone: c.factoring?.phone || '', address: c.factoring?.address || '',
    feePct: c.factoring?.feePct ?? null, noa: c.factoring?.noa || '',
  },
});
const VERIFY_HOURS = 48;
const INVITE_DAYS = 7;

// Email a fresh verification link (only a hash of the token is kept)
async function sendVerification(user) {
  const { token, hash } = newResetToken();
  await User.updateOne({ _id: user._id }, { verifyTokenHash: hash, verifyTokenExpires: new Date(Date.now() + VERIFY_HOURS * 3600e3) });
  const link = `${appUrl()}/verify-email?token=${token}`;
  await sendMail({
    to: user.email,
    subject: 'Confirm your email for TruckFlow',
    text: `Hi ${user.name},\n\nConfirm this is your email so you can always reset your password and receive invoices and invites:\n\n${link}\n\nThe link works for ${VERIFY_HOURS} hours.`,
    html: `<p>Hi ${escapeHtml(user.name)},</p><p>Confirm this is your email so you can always reset your password and receive invoices and invites.</p><p><a href="${link}">Confirm my email</a></p><p>The link works for ${VERIFY_HOURS} hours.</p>`,
  });
}
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// POST /api/auth/signup — create a company and its owner account
router.post('/signup', signupLimiter, async (req, res) => {
  const name = str(req.body?.name, 100);
  const companyName = str(req.body?.companyName, 120);
  const email = cleanEmail(req.body?.email);
  const password = req.body?.password;

  if (!name) return res.status(400).json({ error: 'Enter your name.', field: 'name' });
  if (!companyName) return res.status(400).json({ error: 'Enter your company name.', field: 'companyName' });
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.', field: 'email' });
  const pwErr = passwordProblem(password);
  if (pwErr) return res.status(400).json({ error: pwErr, field: 'password' });

  let company;
  try {
    if (await User.exists({ email })) {
      return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.', field: 'email' });
    }
    company = await Company.create({ name: companyName, email });
    const user = await User.create({
      name, email, company: company._id, role: 'owner',
      passwordHash: await hashPassword(password),
      lastLoginAt: new Date(),
      emailVerified: false,
    });
    sendVerification(user).catch(e => console.error('Verification email failed:', e.message));
    issueSession(res, user);
    res.status(201).json({ user: user.toSafeJSON(), company: companyJSON(company) });
  } catch (err) {
    if (company) await Company.deleteOne({ _id: company._id }).catch(() => {});
    if (err?.code === 11000) return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.', field: 'email' });
    serverError(res, err);
  }
});

// POST /api/auth/login
router.post('/login', loginLimiter, async (req, res) => {
  const email = cleanEmail(req.body?.email);
  const password = req.body?.password;
  const wrong = () => res.status(401).json({ error: 'That email and password don’t match an account.' });
  if (!email || typeof password !== 'string' || !password) return res.status(400).json({ error: 'Enter your email and password.' });

  try {
    const user = await User.findOne({ email }).select('+passwordHash +failedLogins +lockUntil');
    if (!user) { await checkPassword(password, DUMMY_HASH); return wrong(); }

    if (user.lockUntil && user.lockUntil > new Date()) {
      const mins = Math.ceil((user.lockUntil - Date.now()) / 60000);
      return res.status(429).json({ error: `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}, or reset your password.` });
    }

    if (!(await checkPassword(password, user.passwordHash))) {
      user.failedLogins = (user.failedLogins || 0) + 1;
      if (user.failedLogins >= MAX_FAILED) {
        user.failedLogins = 0;
        user.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60000);
      }
      await user.save();
      return wrong();
    }

    user.failedLogins = 0;
    user.lockUntil = undefined;
    user.lastLoginAt = new Date();
    await user.save();
    const company = await Company.findById(user.company).lean();
    issueSession(res, user);
    res.json({ user: user.toSafeJSON(), company: companyJSON(company) });
  } catch (err) { serverError(res, err); }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

// POST /api/auth/forgot — always answers the same way, so it can't be used to find accounts
router.post('/forgot', resetLimiter, async (req, res) => {
  const email = cleanEmail(req.body?.email);
  const done = () => res.json({ ok: true, message: 'If an account exists for that email, a reset link is on its way.' });
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  try {
    const user = await User.findOne({ email });
    if (!user) return done();
    const { token, hash } = newResetToken();
    user.resetTokenHash = hash;
    user.resetTokenExpires = new Date(Date.now() + RESET_MINUTES * 60000);
    await user.save();
    const link = `${appUrl()}/reset-password?token=${token}`;
    await sendMail({
      to: user.email,
      subject: 'Reset your TruckFlow password',
      text: `Hi ${user.name},\n\nUse this link to choose a new TruckFlow password. It works once and expires in ${RESET_MINUTES} minutes.\n\n${link}\n\nIf you didn't ask for this, you can ignore this email; your password stays the same.`,
      html: `<p>Hi ${escapeHtml(user.name)},</p><p>Use this link to choose a new TruckFlow password. It works once and expires in ${RESET_MINUTES} minutes.</p><p><a href="${link}">Reset my password</a></p><p>If you didn't ask for this, you can ignore this email; your password stays the same.</p>`,
    });
    done();
  } catch (err) { serverError(res, err); }
});

// POST /api/auth/reset — set a new password with an emailed token
router.post('/reset', resetLimiter, async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const password = req.body?.password;
  if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({ error: 'This reset link is invalid. Request a new one.' });
  const pwErr = passwordProblem(password);
  if (pwErr) return res.status(400).json({ error: pwErr, field: 'password' });
  try {
    const user = await User.findOne({ resetTokenHash: sha256(token), resetTokenExpires: { $gt: new Date() } });
    if (!user) return res.status(400).json({ error: 'This reset link has expired or was already used. Request a new one.' });
    user.passwordHash = await hashPassword(password);
    user.resetTokenHash = undefined;
    user.resetTokenExpires = undefined;
    user.failedLogins = 0;
    user.lockUntil = undefined;
    user.tokenVersion = (user.tokenVersion || 0) + 1; // sign out every other session
    user.lastLoginAt = new Date();
    await user.save();
    const company = await Company.findById(user.company).lean();
    issueSession(res, user);
    res.json({ user: user.toSafeJSON(), company: companyJSON(company) });
  } catch (err) { serverError(res, err); }
});

// ── Signed-in account actions ──

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res) => {
  try {
    // The sign-in check already loaded the user; only the company is left to read
    const company = await Company.findById(req.companyId).lean();
    res.json({ user: User.hydrate(req.user).toSafeJSON(), company: companyJSON(company) });
  } catch (err) { serverError(res, err); }
});

// PATCH /api/auth/me — name, and email (email needs the current password)
// First-run tour: { done: true } when it's finished or skipped, { done: false } to show it again
router.post('/me/tour', requireAuth, async (req, res) => {
  try {
    const done = req.body?.done !== false;
    await User.updateOne({ _id: req.user._id }, done ? { $set: { tourCompletedAt: new Date() } } : { $unset: { tourCompletedAt: 1 } });
    res.json({ tourDone: done });
  } catch (err) { serverError(res, err); }
});

router.patch('/me', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('+passwordHash');
    if (req.body?.name !== undefined) {
      const name = str(req.body.name, 100);
      if (!name) return res.status(400).json({ error: 'Enter your name.', field: 'name' });
      user.name = name;
    }
    if (req.body?.email !== undefined) {
      const email = cleanEmail(req.body.email);
      if (email !== user.email) {
        if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.', field: 'email' });
        if (!(await checkPassword(req.body.currentPassword, user.passwordHash))) {
          return res.status(400).json({ error: 'Your current password is incorrect.', field: 'currentPassword' });
        }
        if (await User.exists({ email, _id: { $ne: user._id } })) {
          return res.status(409).json({ error: 'Another account already uses this email.', field: 'email' });
        }
        user.email = email;
      }
    }
    await user.save();
    res.json({ user: user.toSafeJSON() });
  } catch (err) { serverError(res, err); }
});

// POST /api/auth/password — change password; other sessions are signed out
router.post('/password', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!(await checkPassword(req.body?.currentPassword, user.passwordHash))) {
      return res.status(400).json({ error: 'Your current password is incorrect.', field: 'currentPassword' });
    }
    const pwErr = passwordProblem(req.body?.newPassword);
    if (pwErr) return res.status(400).json({ error: pwErr, field: 'newPassword' });
    user.passwordHash = await hashPassword(req.body.newPassword);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    issueSession(res, user); // keep this device signed in
    res.json({ ok: true });
  } catch (err) { serverError(res, err); }
});

// POST /api/auth/logout-all — end every session, including this one
router.post('/logout-all', requireAuth, async (req, res) => {
  try {
    await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
    clearSession(res);
    res.json({ ok: true });
  } catch (err) { serverError(res, err); }
});

// GET/PUT /api/auth/company — company profile (used on invoices)
router.get('/company', requireAuth, async (req, res) => {
  try { res.json({ company: companyJSON(await Company.findById(req.companyId).lean()) }); }
  catch (err) { serverError(res, err); }
});

router.put('/company', requireAuth, requireOwner, async (req, res) => {
  try {
    const update = {};
    for (const k of Company.EDITABLE) if (req.body?.[k] !== undefined) update[k] = str(req.body[k], 300);
    if (update.name === '') return res.status(400).json({ error: 'Company name can’t be empty.', field: 'name' });
    const num = (v, min, max, field, label) => {
      if (v === '' || v === null || v === undefined) return undefined;
      const n = Number(v);
      if (!Number.isFinite(n) || n < min || n > max) { const e = new Error(`${label} must be between ${min} and ${max}.`); e.field = field; throw e; }
      return n;
    };
    try {
      const inv = req.body?.invoice;
      if (inv && typeof inv === 'object') {
        if ('terms' in inv) update['invoice.terms'] = num(inv.terms, 0, 180, 'terms', 'Payment terms') ?? 30;
        if ('remitTo' in inv) update['invoice.remitTo'] = str(inv.remitTo, 600);
        if ('note' in inv) update['invoice.note'] = str(inv.note, 500);
        if ('detentionRate' in inv) update['invoice.detentionRate'] = num(inv.detentionRate, 0, 1000, 'detentionRate', 'Detention rate') ?? 0;
        if ('freeTimeHours' in inv) update['invoice.freeTimeHours'] = num(inv.freeTimeHours, 0, 12, 'freeTimeHours', 'Free time') ?? 2;
        if ('template' in inv) {
          if (!TEMPLATES[inv.template]) return res.status(400).json({ error: 'Pick one of the invoice styles.', field: 'template' });
          update['invoice.template'] = inv.template;
        }
      }
      const f = req.body?.factoring;
      if (f && typeof f === 'object') {
        if ('enabled' in f) update['factoring.enabled'] = !!f.enabled;
        for (const [k, max] of [['name', 120], ['phone', 40], ['address', 300], ['noa', 800]]) if (k in f) update[`factoring.${k}`] = str(f[k], max);
        if ('email' in f) {
          const e = cleanEmail(f.email);
          if (e && !validEmail(e)) return res.status(400).json({ error: 'Enter a valid email for the factoring company.', field: 'factoringEmail' });
          update['factoring.email'] = e;
        }
        if ('feePct' in f) update['factoring.feePct'] = num(f.feePct, 0, 20, 'feePct', 'Factoring fee') ?? null;
        if (f.enabled && !(str(f.name, 120))) return res.status(400).json({ error: 'Enter the factoring company’s name.', field: 'factoringName' });
      }
    } catch (e) { return res.status(400).json({ error: e.message, field: e.field }); }
    const company = await Company.findByIdAndUpdate(req.companyId, update, { new: true, runValidators: true }).lean();
    res.json({ company: companyJSON(company) });
  } catch (err) { serverError(res, err); }
});

// ── Email verification ──

// POST /api/auth/verify — confirm an email with the emailed token (works signed in or out)
router.post('/verify', resetLimiter, async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({ error: 'This link is invalid. Send a new one from TruckFlow.' });
  try {
    const user = await User.findOne({ verifyTokenHash: sha256(token), verifyTokenExpires: { $gt: new Date() } });
    if (!user) return res.status(400).json({ error: 'This link has expired or was already used. Send a new one from TruckFlow.' });
    user.emailVerified = true;
    user.verifyTokenHash = undefined;
    user.verifyTokenExpires = undefined;
    await user.save();
    res.json({ ok: true, email: user.email });
  } catch (err) { serverError(res, err); }
});

// POST /api/auth/verify/resend — a new link for the signed-in user
router.post('/verify/resend', requireAuth, resetLimiter, async (req, res) => {
  try {
    if (req.user.emailVerified !== false) return res.json({ ok: true, already: true });
    await sendVerification(req.user);
    res.json({ ok: true });
  } catch (err) { serverError(res, err); }
});

// ── Team: invite people into the company ──

// GET /api/auth/team — everyone in the company, and (for the owner) open invites
router.get('/team', requireAuth, async (req, res) => {
  try {
    const members = await User.find({ company: req.companyId }, 'name email role lastLoginAt createdAt').sort({ createdAt: 1 }).lean();
    const invites = req.user.role === 'owner'
      ? await Invite.find({ company: req.companyId, expiresAt: { $gt: new Date() } }, 'email createdAt expiresAt').sort({ createdAt: -1 }).lean()
      : [];
    res.json({
      members: members.map(m => ({ id: m._id, name: m.name, email: m.email, role: m.role, lastLoginAt: m.lastLoginAt, you: String(m._id) === String(req.user._id) })),
      invites: invites.map(i => ({ id: i._id, email: i.email, createdAt: i.createdAt, expiresAt: i.expiresAt })),
    });
  } catch (err) { serverError(res, err); }
});

const inviteLimiter = limiter(60, 20, req => String(req.companyId || req.ip));

// POST /api/auth/team/invites — owner invites someone by email
router.post('/team/invites', requireAuth, requireOwner, inviteLimiter, async (req, res) => {
  const email = cleanEmail(req.body?.email);
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.', field: 'email' });
  try {
    const existing = await User.findOne({ email }, 'company').lean();
    if (existing) {
      return res.status(409).json({
        error: String(existing.company) === String(req.companyId) ? 'This person is already on your team.' : 'This email already has a TruckFlow account with another company.',
        field: 'email',
      });
    }
    const { token, hash } = newResetToken();
    const invite = await Invite.findOneAndUpdate(
      { company: req.companyId, email },
      { tokenHash: hash, expiresAt: new Date(Date.now() + INVITE_DAYS * 864e5), invitedBy: req.user._id, role: 'member' },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    const company = await Company.findById(req.companyId, 'name').lean();
    const link = `${appUrl()}/join?token=${token}`;
    await sendMail({
      to: email,
      subject: `${req.user.name} invited you to ${company?.name || 'their company'} on TruckFlow`,
      text: `${req.user.name} invited you to join ${company?.name || 'their company'} on TruckFlow, where they run their loads, drivers and invoices.\n\nAccept the invite and choose your password:\n${link}\n\nThe invite expires in ${INVITE_DAYS} days.`,
      html: `<p>${escapeHtml(req.user.name)} invited you to join <strong>${escapeHtml(company?.name || 'their company')}</strong> on TruckFlow, where they run their loads, drivers and invoices.</p><p><a href="${link}">Accept the invite</a></p><p>The invite expires in ${INVITE_DAYS} days.</p>`,
    });
    res.status(201).json({ invite: { id: invite._id, email: invite.email, createdAt: invite.createdAt, expiresAt: invite.expiresAt } });
  } catch (err) { serverError(res, err); }
});

// DELETE /api/auth/team/invites/:id — owner cancels an invite
router.delete('/team/invites/:id', requireAuth, requireOwner, async (req, res) => {
  try {
    await Invite.deleteOne({ _id: String(req.params.id), company: req.companyId });
    res.json({ ok: true });
  } catch (err) { res.status(404).json({ error: 'Invite not found' }); }
});

// DELETE /api/auth/team/members/:id — owner removes someone (their sessions end with the account)
router.delete('/team/members/:id', requireAuth, requireOwner, async (req, res) => {
  try {
    if (String(req.params.id) === String(req.user._id)) return res.status(400).json({ error: 'You can’t remove yourself. Delete the company instead.' });
    const out = await User.deleteOne({ _id: String(req.params.id), company: req.companyId, role: { $ne: 'owner' } });
    if (!out.deletedCount) return res.status(404).json({ error: 'Team member not found' });
    res.json({ ok: true });
  } catch (err) { res.status(404).json({ error: 'Team member not found' }); }
});

// GET /api/auth/invite?token= — what an invite is for (shown on the join page)
router.get('/invite', resetLimiter, async (req, res) => {
  const token = String(req.query.token || '');
  if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({ error: 'This invite link is invalid.' });
  try {
    const invite = await Invite.findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } }).lean();
    if (!invite) return res.status(404).json({ error: 'This invite has expired or was cancelled. Ask for a new one.' });
    const [company, inviter] = await Promise.all([Company.findById(invite.company, 'name').lean(), User.findById(invite.invitedBy, 'name').lean()]);
    res.json({ email: invite.email, companyName: company?.name || '', inviterName: inviter?.name || '' });
  } catch (err) { serverError(res, err); }
});

// POST /api/auth/join — accept an invite: create the login inside the company and sign in
router.post('/join', signupLimiter, async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const name = str(req.body?.name, 100);
  const password = req.body?.password;
  if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).json({ error: 'This invite link is invalid.' });
  if (!name) return res.status(400).json({ error: 'Enter your name.', field: 'name' });
  const pwErr = passwordProblem(password);
  if (pwErr) return res.status(400).json({ error: pwErr, field: 'password' });
  try {
    const invite = await Invite.findOne({ tokenHash: sha256(token), expiresAt: { $gt: new Date() } });
    if (!invite) return res.status(400).json({ error: 'This invite has expired or was cancelled. Ask for a new one.' });
    if (await User.exists({ email: invite.email })) return res.status(409).json({ error: 'This email already has a TruckFlow account. Sign in instead.' });
    const user = await User.create({
      name, email: invite.email, company: invite.company, role: 'member',
      passwordHash: await hashPassword(password), lastLoginAt: new Date(),
      emailVerified: true, // they opened the link we emailed
    });
    await Invite.deleteOne({ _id: invite._id });
    const company = await Company.findById(invite.company).lean();
    issueSession(res, user);
    res.status(201).json({ user: user.toSafeJSON(), company: companyJSON(company) });
  } catch (err) {
    if (err?.code === 11000) return res.status(409).json({ error: 'This email already has a TruckFlow account. Sign in instead.' });
    serverError(res, err);
  }
});

// DELETE /api/auth/account — owner deletes the company and all of its data
router.delete('/account', requireAuth, requireOwner, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!(await checkPassword(req.body?.password, user.passwordHash))) {
      return res.status(400).json({ error: 'Your password is incorrect.', field: 'password' });
    }
    const company = req.companyId;
    const models = ['Load', 'Driver', 'Truck', 'Trailer', 'Broker'].map(n => require(`../models/${n}`));
    const loads = await models[0].find({ company }, 'documents.filePath').lean();
    for (const l of loads) for (const d of l.documents || []) {
      if (d.filePath) fs.promises.unlink(d.filePath).catch(() => {});
    }
    await Promise.all(models.map(M => M.deleteMany({ company })));
    await User.deleteMany({ company });
    await Invite.deleteMany({ company });
    await Company.deleteOne({ _id: company });
    clearSession(res);
    res.json({ ok: true });
  } catch (err) { serverError(res, err); }
});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = router;
