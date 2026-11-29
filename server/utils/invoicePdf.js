// Renders a load invoice into a PDFKit document, and builds invoice PDFs as buffers.
// The invoice is the carrier's own document: it carries the carrier's name and initials,
// never TruckFlow's logo. Styled like the app: obsidian bands, champagne gold, serif display type.

const PDFDocument = require('pdfkit');

const C = {
  obsidian: '#0A0A0B',
  ink:      '#111113',
  body:     '#3A3936',
  muted:    '#6B6A66',
  faint:    '#A9A69F',
  hairline: '#E6E2DA',
  paper:    '#FAF8F4',
  gold:     '#C9A86C',
  goldDeep: '#8A6A32',
  white:    '#FFFFFF',
};

const PAGE_W = 612;
const PAGE_H = 792;
const M = 50;                 // side margin
const W = PAGE_W - M * 2;     // content width
const FOOTER_H = 56;
const DAY = 24 * 3600 * 1000;

const money = n => `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// Times are stored in UTC. They're shown in the time zone of the person making the invoice
// (sent by their browser); otherwise the server's zone (UTC on Render) would shift them by hours.
const fmtDate = (d, timeZone) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone });
const fmtDateTime = (d, timeZone) => new Date(d).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone });

// Only a real IANA zone name (e.g. "America/Vancouver") is accepted
function validTimeZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return undefined;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { return undefined; }
}

// Small caps-style label: tiny, bold, letter-spaced
function label(doc, text, x, y, opts = {}) {
  doc.font('Helvetica-Bold').fontSize(7).fillColor(opts.color || C.goldDeep)
    .text(text.toUpperCase(), x, y, { characterSpacing: 1.6, lineBreak: false, ...opts });
}

function rule(doc, x1, y, x2, color = C.hairline, width = 0.75) {
  doc.save().moveTo(x1, y).lineTo(x2, y).lineWidth(width).strokeColor(color).stroke().restore();
}

// The carrier's monogram: their initials on a gold tile
function monogram(doc, name, x, y, size = 36) {
  const initials = String(name || '').replace(/\b(llc|inc|ltd|corp|co)\b\.?/gi, '').trim()
    .split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '·';
  doc.save();
  doc.roundedRect(x, y, size, size, size * 0.26).fill(C.gold);
  doc.font('Times-Bold').fontSize(size * 0.46).fillColor(C.obsidian)
    .text(initials, x, y + size * 0.27, { width: size, align: 'center', lineBreak: false });
  doc.restore();
}

// Everything an invoice needs to know about payment, in one place
function invoiceTerms(load, company = {}) {
  const issued = load.invoiceDate ? new Date(load.invoiceDate) : new Date();
  const terms = Number.isFinite(load.broker?.paymentTerms) ? load.broker.paymentTerms : (company.invoice?.terms ?? 30);
  const factoring = company.factoring || {};
  const factored = (load.factored ?? factoring.enabled) && !!factoring.name;
  return { issued, terms, due: new Date(issued.getTime() + terms * DAY), factored, factoring };
}

const extrasOf = load => (load.extras || []).filter(x => x && x.amount > 0);
const totalOf = load => (load.rate || 0) + extrasOf(load).reduce((s, x) => s + x.amount, 0);

function renderInvoice(doc, load, company = {}, timeZone) {
  const { issued, terms, due, factored, factoring } = invoiceTerms(load, company);
  const ratePerMile = load.ratePerMile || (load.rate > 0 && load.miles > 0 ? load.rate / load.miles : 0);
  const total = totalOf(load);

  // ── HEADER BAND ─────────────────────────────────────────
  const HEADER_H = 132;
  doc.rect(0, 0, PAGE_W, HEADER_H).fill(C.obsidian);
  doc.rect(0, HEADER_H, PAGE_W, 1.5).fill(C.gold);

  monogram(doc, company.name, M, 34);
  doc.font('Times-Roman').fontSize(24).fillColor(C.white)
    .text(company.name || 'Your Company Name', M + 50, 36, { width: 290, lineBreak: false, ellipsis: true });
  const contact = [
    company.address,
    [company.phone, company.email].filter(Boolean).join('   ·   '),
    [company.mc && `MC# ${String(company.mc).replace(/^MC[-#\s]*/i, '')}`, company.dot && `DOT# ${String(company.dot).replace(/^(US)?DOT[-#\s]*/i, '')}`].filter(Boolean).join('   ·   '),
  ].filter(Boolean);
  doc.font('Helvetica').fontSize(8.5).fillColor(C.faint);
  contact.forEach((line, i) => doc.text(line, M + 50, 66 + i * 13, { width: 290, lineBreak: false, ellipsis: true }));

  // Right side: INVOICE / number / dates
  const RX = 352, RW = PAGE_W - M - RX;
  label(doc, 'Invoice', RX, 34, { width: RW, align: 'right', color: C.gold });
  doc.font('Times-Roman').fontSize(26).fillColor(C.white)
    .text(load.loadNumber || '', RX, 47, { width: RW, align: 'right', lineBreak: false });
  doc.font('Helvetica').fontSize(8.5).fillColor(C.faint)
    .text(`Issued ${fmtDate(issued, timeZone)}`, RX, 84, { width: RW, align: 'right', lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(8.5).fillColor(C.gold)
    .text(terms === 0 ? 'Due on receipt' : `Due ${fmtDate(due, timeZone)}  ·  Net ${terms}`, RX, 98, { width: RW, align: 'right', lineBreak: false });

  // ── BILL TO / LOAD DETAILS ──────────────────────────────
  let y = HEADER_H + 30;
  const COL_W = (W - 32) / 2;
  const RCOL = M + COL_W + 32;

  label(doc, 'Bill to', M, y);
  label(doc, 'Load details', RCOL, y);
  rule(doc, M, y + 13, M + COL_W);
  rule(doc, RCOL, y + 13, PAGE_W - M);

  doc.font('Times-Roman').fontSize(16).fillColor(C.ink)
    .text(load.broker?.name || 'Broker', M, y + 24, { width: COL_W });
  let by = doc.y + 4;
  doc.font('Helvetica').fontSize(9).fillColor(C.body);
  [load.broker?.address, load.broker?.email, load.broker?.phone, load.broker?.mcNumber && `MC# ${String(load.broker.mcNumber).replace(/^MC-?/i, '')}`]
    .filter(Boolean).forEach(line => { doc.text(line, M, by, { width: COL_W }); by = doc.y + 2; });

  const details = [
    ['Load #', load.loadNumber],
    ['Your ref #', load.brokerRef],
    ['Driver', load.driver?.name],
    ['Truck / trailer', [load.truck?.unitNumber, load.trailer?.unitNumber].filter(Boolean).join(' / ')],
    ['Terms', terms === 0 ? 'Due on receipt' : `Net ${terms}`],
  ].filter(([k, v]) => v || k === 'Load #');
  let dy = y + 26;
  details.forEach(([k, v]) => {
    doc.font('Helvetica').fontSize(9).fillColor(C.muted).text(k, RCOL, dy, { width: 90, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(9).fillColor(C.ink)
      .text(v || '—', RCOL + 90, dy, { width: COL_W - 90, align: 'right', lineBreak: false, ellipsis: true });
    dy += 16;
  });
  y = Math.max(by, dy) + 22;

  // ── ROUTE ───────────────────────────────────────────────
  label(doc, 'Route', M, y);
  rule(doc, M, y + 13, PAGE_W - M);
  y += 28;
  const STOP_X = M + 22, STOP_W = W - 22;
  const stop = (kind, s, dotColor, isLast, doneLabel, doneAt) => {
    const addr = [s?.address, s?.city, s?.state, s?.zip].filter(Boolean).join(', ') || '—';
    const top = y;
    doc.circle(M + 5, top + 5, 3.5).fill(dotColor);
    label(doc, kind, STOP_X, top, { color: C.muted });
    doc.font('Helvetica').fontSize(10).fillColor(C.ink).text(addr, STOP_X, top + 12, { width: STOP_W });
    let bottom = doc.y;
    const lines = [
      s?.scheduledTime && `Appointment ${fmtDateTime(s.scheduledTime, timeZone)}`,
      doneAt && `${doneLabel} ${fmtDateTime(doneAt, timeZone)}`,
    ].filter(Boolean);
    if (lines.length) {
      doc.font('Helvetica').fontSize(8.5).fillColor(C.muted).text(lines.join('     ·     '), STOP_X, bottom + 2, { width: STOP_W });
      bottom = doc.y;
    }
    y = bottom + 13;
    if (!isLast) doc.save().moveTo(M + 5, top + 12).lineTo(M + 5, y + 1).lineWidth(0.75).dash(1.5, { space: 2.5 }).strokeColor(C.faint).stroke().undash().restore();
  };
  stop('Pickup', load.pickup, C.ink, false, 'Loaded', load.pickup?.departedAt);
  stop('Delivery', load.delivery, C.gold, true, 'Delivered', load.delivery?.departedAt);
  y += 6;

  // ── LINE ITEMS ──────────────────────────────────────────
  const cols = [
    { key: 'desc',   title: 'Description', x: M,       w: 250, align: 'left'  },
    { key: 'miles',  title: 'Miles',       x: M + 262, w: 70,  align: 'right' },
    { key: 'rpm',    title: 'Rate / mi',   x: M + 340, w: 70,  align: 'right' },
    { key: 'amount', title: 'Amount',      x: M + 418, w: W - 418, align: 'right' },
  ];
  rule(doc, M, y, PAGE_W - M, C.ink, 1);
  cols.forEach(c => label(doc, c.title, c.x, y + 9, { width: c.w, align: c.align, color: C.muted }));
  rule(doc, M, y + 24, PAGE_W - M);
  let rowY = y + 34;
  const rows = [
    { desc: `Linehaul${load.commodity ? ` — ${load.commodity}` : ''}`, miles: load.miles ? Number(load.miles).toLocaleString('en-US') : '', rpm: ratePerMile ? money(ratePerMile) : '', amount: money(load.rate) },
    ...extrasOf(load).map(x => ({ desc: `${x.type}${x.note ? ` — ${x.note}` : ''}`, miles: '', rpm: '', amount: money(x.amount) })),
  ];
  rows.forEach((row, i) => {
    cols.forEach(c => {
      doc.font(c.key === 'amount' ? 'Helvetica-Bold' : 'Helvetica').fontSize(10)
        .fillColor(c.key === 'desc' || c.key === 'amount' ? C.ink : C.body)
        .text(row[c.key], c.x, rowY, { width: c.w, align: c.align, lineBreak: c.key === 'desc', height: 26, ellipsis: true });
    });
    rowY = Math.max(doc.y, rowY + 13) + 9;
    if (i < rows.length - 1) rule(doc, M, rowY - 5, PAGE_W - M, C.hairline, 0.5);
  });
  y = rowY + 2;
  rule(doc, M, y, PAGE_W - M);

  // ── REMIT TO + TOTAL ────────────────────────────────────
  y += 18;
  const TW = 210, TX = PAGE_W - M - TW, TH = 74;
  doc.roundedRect(TX, y, TW, TH, 10).fill(C.obsidian);
  label(doc, 'Total due', TX + 20, y + 16, { color: C.gold });
  doc.font('Times-Roman').fontSize(28).fillColor(C.white).text(money(total), TX + 20, y + 30, { width: TW - 40, align: 'left', lineBreak: false });

  const LW = TX - M - 24;
  label(doc, factored ? 'Remit payment to (assigned)' : 'Remit payment to', M, y + 2);
  let ry = y + 16;
  const remitLines = factored
    ? [factoring.name, factoring.address, [factoring.phone, factoring.email].filter(Boolean).join('  ·  ')]
    : [company.invoice?.remitTo || [company.name, company.address].filter(Boolean).join('\n')];
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(C.ink);
  remitLines.filter(Boolean).forEach((line, i) => {
    doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(i === 0 ? C.ink : C.body).text(line, M, ry, { width: LW });
    ry = doc.y + 1;
  });
  if (factored) {
    const noa = factoring.noa || `This invoice has been assigned to ${factoring.name}. Payment must be made only to ${factoring.name}; payment to any other party will not release your obligation.`;
    doc.font('Helvetica-Oblique').fontSize(7.5).fillColor(C.muted).text(noa, M, ry + 4, { width: LW });
    ry = doc.y;
  }
  doc.font('Helvetica').fontSize(8.5).fillColor(C.muted)
    .text(`Please reference ${[load.loadNumber, load.brokerRef].filter(Boolean).join(' / ')} with your payment.`, M, ry + 8, { width: LW });

  // ── FOOTER BAND (pinned to the bottom of page 1) ────────
  doc.page.margins.bottom = 0;
  const FY = PAGE_H - FOOTER_H;
  doc.rect(0, FY - 1.5, PAGE_W, 1.5).fill(C.gold);
  doc.rect(0, FY, PAGE_W, FOOTER_H).fill(C.obsidian);
  doc.font('Times-Italic').fontSize(14).fillColor(C.white)
    .text('Thank you for your business.', M, FY + 12, { width: W, align: 'center', lineBreak: false });
  doc.font('Helvetica').fontSize(8).fillColor(C.faint)
    .text(company.invoice?.note || 'Questions? Contact us using the details above.', M, FY + 32, { width: W, align: 'center', lineBreak: false, ellipsis: true });
}

// The invoice as a PDF buffer (for emailing and for the invoice packet)
function invoiceBuffer(load, company, timeZone) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 50, autoFirstPage: false, info: { Title: `Invoice ${load.loadNumber}`, Author: company?.name || '' } });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.addPage({ size: 'LETTER', margin: 50 });
    renderInvoice(doc, load, company, timeZone);
    doc.end();
  });
}

module.exports = { renderInvoice, invoiceBuffer, invoiceTerms, totalOf, validTimeZone };
