const express = require('express');
const fs = require('fs');
const path = require('path');
const rateLimit = require('express-rate-limit');
const { PDFDocument: PdfLib } = require('pdf-lib');
const Load = require('../models/Load');
const Company = require('../models/Company');
const { isId, serverError, validEmail } = require('../utils/security');
const { invoiceBuffer, invoiceTerms, totalOf, validTimeZone, sampleLoad, TEMPLATES } = require('../utils/invoicePdf');
const { sendMail, mailConfigured } = require('../utils/mailer');

const router = express.Router();
const POPULATE = ['driver', 'truck', 'trailer', 'broker'];

// Documents that go behind the invoice in a packet, in the order brokers and factors expect
const PACKET_ORDER = ['Ratecon', 'BOL', 'Lumper Receipt', 'Detention'];

async function ownLoad(req, res) {
  if (!isId(req.params.loadId)) { res.status(404).json({ error: 'Load not found' }); return null; }
  const load = await Load.findOne({ _id: req.params.loadId, company: req.companyId }).populate(POPULATE);
  if (!load) res.status(404).json({ error: 'Load not found' });
  return load;
}

// Mark a load invoiced (keeps the first invoice date; moves Delivered on to Invoiced)
async function markInvoiced(load, extra = {}) {
  load.invoiceGenerated = true;
  if (!load.invoiceDate) load.invoiceDate = new Date();
  if (['Pending', 'In Transit', 'Delivered'].includes(load.status)) { load.status = 'Invoiced'; load.stage = 'Delivered'; }
  Object.assign(load, extra);
  await load.save();
}

// Invoice + rate confirmation + BOL + receipts as one PDF. Photos become pages; other files are listed as skipped.
async function buildPacket(load, company, timeZone) {
  const out = await PdfLib.create();
  const add = async bytes => {
    const src = await PdfLib.load(bytes, { ignoreEncryption: true });
    (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
  };
  await add(await invoiceBuffer(load, company, timeZone));
  const included = [], skipped = [];
  const docs = [...(load.documents || [])]
    .filter(d => PACKET_ORDER.includes(d.type))
    .sort((a, b) => PACKET_ORDER.indexOf(a.type) - PACKET_ORDER.indexOf(b.type));
  for (const d of docs) {
    try {
      const bytes = await fs.promises.readFile(d.filePath);
      const ext = path.extname(d.filePath).toLowerCase();
      if (d.mimetype === 'application/pdf' || ext === '.pdf') {
        await add(bytes);
      } else if (['image/jpeg', 'image/png'].includes(d.mimetype) || ['.jpg', '.jpeg', '.png'].includes(ext)) {
        const img = d.mimetype === 'image/png' || ext === '.png' ? await out.embedPng(bytes) : await out.embedJpg(bytes);
        const page = out.addPage([612, 792]);
        const scale = Math.min(572 / img.width, 752 / img.height, 1);
        const w = img.width * scale, h = img.height * scale;
        page.drawImage(img, { x: (612 - w) / 2, y: (792 - h) / 2, width: w, height: h });
      } else { skipped.push(d.name); continue; }
      included.push(d.type);
    } catch { skipped.push(d.name); }
  }
  out.setTitle(`Invoice ${load.loadNumber}`);
  return { bytes: Buffer.from(await out.save()), included, skipped };
}

const fileName = (load, kind) => `${kind}-${String(load.loadNumber).replace(/[^\w.-]+/g, '_')}.pdf`;

// POST /generate/:loadId — the invoice PDF (download)
router.post('/generate/:loadId', async (req, res) => {
  try {
    const load = await ownLoad(req, res);
    if (!load) return;
    const company = (await Company.findById(req.companyId).lean()) || {};
    if (!load.invoiceDate) load.invoiceDate = new Date(); // the issue date printed is the one kept
    const pdf = await invoiceBuffer(load, company, validTimeZone(req.body?.timeZone));
    await markInvoiced(load);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName(load, 'invoice')}"`);
    res.send(pdf);
  } catch (err) { if (!res.headersSent) serverError(res, err); }
});

// POST /packet/:loadId — invoice + paperwork as one PDF (download)
router.post('/packet/:loadId', async (req, res) => {
  try {
    const load = await ownLoad(req, res);
    if (!load) return;
    const company = (await Company.findById(req.companyId).lean()) || {};
    if (!load.invoiceDate) load.invoiceDate = new Date();
    const { bytes, skipped } = await buildPacket(load, company, validTimeZone(req.body?.timeZone));
    await markInvoiced(load);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName(load, 'invoice-packet')}"`);
    if (skipped.length) res.setHeader('X-Skipped-Documents', encodeURIComponent(skipped.join(', ')));
    res.send(bytes);
  } catch (err) { if (!res.headersSent) serverError(res, err); }
});

// POST /preview — a made-up load in one of the invoice styles, with the company's own details (not saved)
router.post('/preview', async (req, res) => {
  try {
    const template = String(req.body?.template || '');
    if (!TEMPLATES[template]) return res.status(400).json({ error: 'Pick one of the invoice styles.' });
    const company = (await Company.findById(req.companyId).lean()) || {};
    const pdf = await invoiceBuffer(sampleLoad(), company, validTimeZone(req.body?.timeZone), template);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="invoice-style-${template}.pdf"`);
    res.send(pdf);
  } catch (err) { if (!res.headersSent) serverError(res, err); }
});

// GET /email-status — can this server send email, and who should the invoice go to?
router.get('/email-status', async (req, res) => {
  res.json({ configured: mailConfigured() });
});

// POST /send/:loadId — email the invoice packet
const sendLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 40, keyGenerator: req => String(req.companyId), standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many invoices sent this hour. Try again later.' } });
router.post('/send/:loadId', sendLimiter, async (req, res) => {
  try {
    if (!mailConfigured()) return res.status(503).json({ error: 'Email isn’t set up on the server yet, so invoices can’t be sent from TruckFlow. Download the packet and email it yourself for now.' });
    const load = await ownLoad(req, res);
    if (!load) return;
    const list = v => String(v || '').split(/[,;\s]+/).map(x => x.trim().toLowerCase()).filter(Boolean);
    const to = list(req.body?.to), cc = list(req.body?.cc);
    if (!to.length) return res.status(400).json({ error: 'Add who the invoice goes to.', field: 'to' });
    if (to.length + cc.length > 6) return res.status(400).json({ error: 'Send to 6 addresses at most.', field: 'to' });
    const bad = [...to, ...cc].find(e => !validEmail(e));
    if (bad) return res.status(400).json({ error: `${bad} isn’t a valid email address.`, field: to.includes(bad) ? 'to' : 'cc' });

    const company = (await Company.findById(req.companyId).lean()) || {};
    if (!load.invoiceDate) load.invoiceDate = new Date();
    const tz = validTimeZone(req.body?.timeZone);
    const { bytes, included, skipped } = await buildPacket(load, company, tz);
    const { due, factored, factoring } = invoiceTerms(load, company);
    const money = n => `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const refs = [load.loadNumber, load.brokerRef && `ref ${load.brokerRef}`].filter(Boolean).join(', ');
    const route = [load.pickup?.city, load.delivery?.city].filter(Boolean).join(' → ');
    const note = String(req.body?.message || '').slice(0, 2000);
    const lines = [
      note,
      `Invoice ${load.loadNumber} for ${money(totalOf(load))}${route ? ` (${route})` : ''}, due ${due.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: tz })}.`,
      `Attached: the invoice${included.length ? `, ${[...new Set(included)].map(t => t === 'Ratecon' ? 'rate confirmation' : t).join(', ')}` : ''}.`,
      factored ? `This invoice has been assigned to ${factoring.name}; please remit payment to them.` : '',
      `Please reference ${refs} with your payment.`,
      '',
      company.name || '',
      [company.phone, company.email].filter(Boolean).join(' · '),
    ].filter(l => l !== undefined);
    const text = lines.join('\n');
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const html = lines.map(l => (l ? `<p style="margin:0 0 10px">${esc(l).replace(/\n/g, '<br>')}</p>` : '')).join('');

    await sendMail({
      to: to.join(', '), cc: cc.length ? cc.join(', ') : undefined,
      subject: `Invoice ${load.loadNumber}${load.brokerRef ? ` (ref ${load.brokerRef})` : ''} from ${company.name || 'your carrier'}`,
      text, html, replyTo: company.email || undefined, fromName: company.name,
      attachments: [{ filename: fileName(load, 'invoice-packet'), content: bytes, contentType: 'application/pdf' }],
    });
    await markInvoiced(load, { invoiceSentAt: new Date(), invoiceSentTo: to.join(', ').slice(0, 300) });
    res.json({ ok: true, sentTo: to, skipped, load: await load.populate(POPULATE) });
  } catch (err) {
    console.error('Invoice email failed:', err.message);
    if (!res.headersSent) res.status(502).json({ error: 'The email couldn’t be sent. Check the email settings on the server and try again.' });
  }
});

module.exports = router;
