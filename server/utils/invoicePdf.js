// Renders a load invoice into a PDFKit document, and builds invoice PDFs as buffers.
// The invoice is the carrier's own document: it carries the carrier's name, never TruckFlow's logo.
// It comes in a few styles (TEMPLATES below). Every style prints the same content in the same places;
// only colours, type, the header and footer, the total box and a background pattern change.

const PDFDocument = require('pdfkit');

const PAGE_W = 612;
const PAGE_H = 792;
const M = 50;                 // side margin
const W = PAGE_W - M * 2;     // content width
const FOOTER_H = 56;
const DAY = 24 * 3600 * 1000;

const money = n => `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// Times are stored in UTC. They're shown in the time zone of the person making the invoice
// (sent by their browser); otherwise the server's zone (UTC on Render) would shift them by hours.
const fmtDateTime = (d, timeZone) => new Date(d).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone });
const fmtDate = (d, timeZone) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone });

// Only a real IANA zone name (e.g. "America/Vancouver") is accepted
function validTimeZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return undefined;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { return undefined; }
}

// Small caps-style label: tiny, bold, letter-spaced
function label(doc, text, x, y, opts = {}) {
  const { color, ...rest } = opts;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(color)
    .text(text.toUpperCase(), x, y, { characterSpacing: 1.6, lineBreak: false, ...rest });
}

function rule(doc, x1, y, x2, color, width = 0.75) {
  doc.save().moveTo(x1, y).lineTo(x2, y).lineWidth(width).strokeColor(color).stroke().restore();
}

// ── Background patterns, clipped to a box ──
function stripes(doc, x, y, w, h, color, opacity, gap = 11) {
  doc.save();
  doc.rect(x, y, w, h).clip();
  doc.lineWidth(1).strokeColor(color).strokeOpacity(opacity);
  for (let i = -h; i < w; i += gap) doc.moveTo(x + i, y + h).lineTo(x + i + h, y).stroke();
  doc.restore();
}
function dotGrid(doc, x, y, w, h, color, opacity, gap = 12) {
  doc.save();
  doc.rect(x, y, w, h).clip();
  doc.fillColor(color).fillOpacity(opacity);
  for (let yy = y + gap / 2; yy < y + h; yy += gap) for (let xx = x + gap / 2; xx < x + w; xx += gap) doc.circle(xx, yy, 0.9).fill();
  doc.restore();
}
// Soft concentric contour lines, like a topographic map, rising from one corner
function contours(doc, x, y, w, h, color, opacity) {
  doc.save();
  doc.rect(x, y, w, h).clip();
  doc.lineWidth(0.8).strokeColor(color).strokeOpacity(opacity);
  const cx = x + w * 0.82, cy = y + h * 0.35;
  for (let r = 14; r < w * 0.7; r += 13) {
    doc.moveTo(cx - r * 1.6, cy)
      .bezierCurveTo(cx - r * 1.6, cy - r * 0.9, cx - r * 0.3, cy - r * 1.05, cx + r * 0.4, cy - r * 0.8)
      .bezierCurveTo(cx + r * 1.2, cy - r * 0.5, cx + r * 1.5, cy + r * 0.3, cx + r * 0.9, cy + r * 0.75)
      .bezierCurveTo(cx + r * 0.2, cy + r * 1.2, cx - r * 1.6, cy + r * 0.9, cx - r * 1.6, cy)
      .stroke();
  }
  doc.restore();
}
const PATTERNS = { stripes, dots: dotGrid, contours };

// ── Invoice styles ──
// header.band / footer.band: a solid colour band (null = the page shows through, with a rule instead)
// total.style: 'fill' (solid box), 'outline' (bordered box) or 'rule' (no box, a heavy rule above)
const TEMPLATES = {
  obsidian: {
    name: 'Obsidian', blurb: 'Black bands, champagne gold, serif type',
    page: null, frame: null,
    ink: '#111113', body: '#3A3936', muted: '#56554F', hairline: '#E6E2DA', strong: '#111113', label: '#8A6A32',
    display: 'Times-Roman', displaySize: 16, connector: '#C4C0B8', dots: ['#111113', '#C9A86C'],
    header: { band: '#0A0A0B', edge: '#C9A86C', pattern: null, name: '#FFFFFF', nameFont: 'Times-Roman', nameSize: 24, contact: '#C4C0B8', tag: '#C9A86C', number: '#FFFFFF', numberFont: 'Times-Roman', numberSize: 26 },
    total: { style: 'fill', bg: '#0A0A0B', label: '#C9A86C', amount: '#FFFFFF', font: 'Times-Roman', size: 28 },
    footer: { band: '#0A0A0B', edge: '#C9A86C', pattern: null, title: '#FFFFFF', titleFont: 'Times-Italic', note: '#C4C0B8' },
  },
  classic: {
    name: 'Classic', blurb: 'Navy on white, a framed page, traditional serif',
    page: null, frame: '#1F2A44',
    ink: '#141A2A', body: '#363C4A', muted: '#5A606C', hairline: '#E1E3E8', strong: '#1F2A44', label: '#1F2A44',
    display: 'Times-Bold', displaySize: 16, connector: '#B8BDC8', dots: ['#1F2A44', '#9C2F2F'],
    header: { band: null, rule: '#1F2A44', double: true, pattern: null, name: '#1F2A44', nameFont: 'Times-Bold', nameSize: 25, contact: '#5A606C', tag: '#9C2F2F', number: '#1F2A44', numberFont: 'Times-Roman', numberSize: 26 },
    total: { style: 'outline', border: '#1F2A44', label: '#9C2F2F', amount: '#1F2A44', font: 'Times-Bold', size: 27 },
    footer: { band: null, rule: '#1F2A44', pattern: null, title: '#1F2A44', titleFont: 'Times-Italic', note: '#5A606C' },
  },
  minimal: {
    name: 'Minimal', blurb: 'Black and white, clean sans-serif, no boxes',
    page: null, frame: null,
    ink: '#111111', body: '#333333', muted: '#6E6E6E', hairline: '#E8E8E8', strong: '#111111', label: '#6E6E6E',
    display: 'Helvetica-Bold', displaySize: 14.5, connector: '#C8C8C8', dots: ['#111111', '#9A9A9A'],
    header: { band: null, rule: '#111111', ruleWidth: 2, pattern: null, name: '#111111', nameFont: 'Helvetica-Bold', nameSize: 22, contact: '#6E6E6E', tag: '#6E6E6E', number: '#111111', numberFont: 'Helvetica-Bold', numberSize: 24 },
    total: { style: 'rule', rule: '#111111', label: '#6E6E6E', amount: '#111111', font: 'Helvetica-Bold', size: 26 },
    footer: { band: null, rule: '#E8E8E8', pattern: null, title: '#111111', titleFont: 'Helvetica-Bold', titleSize: 12, note: '#6E6E6E' },
  },
  highway: {
    name: 'Highway', blurb: 'Deep blue and amber, diagonal stripes',
    page: null, frame: null,
    ink: '#0E1E2E', body: '#34404D', muted: '#55626F', hairline: '#E1E6EC', strong: '#123A5C', label: '#123A5C',
    display: 'Helvetica-Bold', displaySize: 14.5, connector: '#B5C2CF', dots: ['#123A5C', '#E09A00'],
    header: { band: '#123A5C', edge: '#F2A900', pattern: ['stripes', '#FFFFFF', 0.07], name: '#FFFFFF', nameFont: 'Helvetica-Bold', nameSize: 22, contact: '#C3D0DC', tag: '#F2A900', number: '#FFFFFF', numberFont: 'Helvetica-Bold', numberSize: 24 },
    total: { style: 'fill', bg: '#F2A900', label: '#123A5C', amount: '#0E1E2E', font: 'Helvetica-Bold', size: 26 },
    footer: { band: '#123A5C', edge: '#F2A900', pattern: ['stripes', '#FFFFFF', 0.07], title: '#FFFFFF', titleFont: 'Helvetica-Bold', titleSize: 12.5, note: '#C3D0DC' },
  },
  ledger: {
    name: 'Ledger', blurb: 'Cream paper, forest green, dotted grid',
    page: '#F8F4EA', frame: null,
    ink: '#1D2A22', body: '#3A443D', muted: '#5D6660', hairline: '#E2DAC6', strong: '#1F3A2C', label: '#2F5A43',
    display: 'Times-Bold', displaySize: 16, connector: '#C9BFA6', dots: ['#1F3A2C', '#B08A3E'],
    header: { band: null, rule: '#1F3A2C', ruleWidth: 1.5, pattern: ['dots', '#1F3A2C', 0.13], name: '#1F3A2C', nameFont: 'Times-Bold', nameSize: 25, contact: '#5D6660', tag: '#B08A3E', number: '#1F3A2C', numberFont: 'Courier-Bold', numberSize: 23 },
    total: { style: 'fill', bg: '#1F3A2C', label: '#E3D3A8', amount: '#F8F4EA', font: 'Courier-Bold', size: 24 },
    footer: { band: null, rule: '#1F3A2C', pattern: null, title: '#1F3A2C', titleFont: 'Times-Italic', note: '#5D6660' },
  },
  terrain: {
    name: 'Terrain', blurb: 'Slate and copper, topographic lines',
    page: null, frame: null,
    ink: '#1B1F24', body: '#3B4148', muted: '#5C636B', hairline: '#E4E6E9', strong: '#2B3138', label: '#A4562B',
    display: 'Times-Roman', displaySize: 16.5, connector: '#BFC4CA', dots: ['#2B3138', '#C46A35'],
    header: { band: '#2B3138', edge: '#C46A35', pattern: ['contours', '#FFFFFF', 0.12], name: '#FFFFFF', nameFont: 'Times-Roman', nameSize: 24, contact: '#C9CED4', tag: '#E09163', number: '#FFFFFF', numberFont: 'Times-Roman', numberSize: 26 },
    total: { style: 'fill', bg: '#2B3138', label: '#E09163', amount: '#FFFFFF', font: 'Times-Roman', size: 28 },
    footer: { band: '#2B3138', edge: '#C46A35', pattern: ['contours', '#FFFFFF', 0.08], title: '#FFFFFF', titleFont: 'Times-Italic', note: '#C9CED4' },
  },
};
const DEFAULT_TEMPLATE = 'obsidian';
const templateOf = id => TEMPLATES[id] || TEMPLATES[DEFAULT_TEMPLATE];
const TEMPLATE_LIST = Object.entries(TEMPLATES).map(([id, t]) => ({ id, name: t.name, blurb: t.blurb }));
const paint = (doc, p, x, y, w, h) => { if (p) PATTERNS[p[0]](doc, x, y, w, h, p[1], p[2]); };

// Everything an invoice needs to know about payment, in one place
function invoiceTerms(load, company = {}) {
  const issued = load.invoiceDate ? new Date(load.invoiceDate) : new Date();
  const terms = Number.isFinite(load.broker?.paymentTerms) ? load.broker.paymentTerms : (company.invoice?.terms ?? 30);
  const factoring = company.factoring || {};
  const factored = (load.factored ?? factoring.enabled) && !!factoring.name;
  return { issued, terms, due: new Date(issued.getTime() + terms * DAY), factored, factoring };
}

// Addresses on two lines, the US mailing way: street, then "City, ST ZIP"
const cityLine = (city, state, zip) => [city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const stopLines = s => [s?.address, cityLine(s?.city, s?.state, s?.zip)].filter(Boolean);
// A typed-in address ("123 Main St, Chicago, IL 60601"): break after the street when there's a city after it
function addressLines(text) {
  const t = String(text || '').trim();
  if (!t) return [];
  if (t.includes('\n')) return t.split('\n').map(x => x.trim()).filter(Boolean);
  const parts = t.split(',');
  return parts.length >= 3 ? [parts[0].trim(), parts.slice(1).join(',').trim()] : [t];
}

const extrasOf = load => (load.extras || []).filter(x => x && x.amount > 0);
const totalOf = load => (load.rate || 0) + extrasOf(load).reduce((s, x) => s + x.amount, 0);

function renderInvoice(doc, load, company = {}, timeZone, templateId) {
  const T = templateOf(templateId || company.invoice?.template);
  const H = T.header, F = T.footer;
  const issued = new Date(); // the day the invoice is made
  const total = totalOf(load);

  // ── PAGE ────────────────────────────────────────────────
  if (T.page) doc.rect(0, 0, PAGE_W, PAGE_H).fill(T.page);
  if (T.frame) {
    doc.save().rect(16, 16, PAGE_W - 32, PAGE_H - 32).lineWidth(1.2).strokeColor(T.frame).stroke().restore();
    doc.save().rect(20, 20, PAGE_W - 40, PAGE_H - 40).lineWidth(0.4).strokeColor(T.frame).stroke().restore();
  }

  // ── HEADER ──────────────────────────────────────────────
  const HEADER_H = 132;
  if (H.band) {
    doc.rect(0, 0, PAGE_W, HEADER_H).fill(H.band);
    paint(doc, H.pattern, 0, 0, PAGE_W, HEADER_H);
    doc.rect(0, HEADER_H, PAGE_W, 1.5).fill(H.edge);
  } else {
    const inset = T.frame ? 21 : 0;
    paint(doc, H.pattern, inset, inset, PAGE_W - inset * 2, HEADER_H - inset);
    rule(doc, M, HEADER_H - 6, PAGE_W - M, H.rule, H.ruleWidth || 1);
    if (H.double) rule(doc, M, HEADER_H - 2.5, PAGE_W - M, H.rule, 0.5);
  }

  doc.font(H.nameFont).fontSize(H.nameSize).fillColor(H.name)
    .text(company.name || 'Your Company Name', M, 36, { width: 290, lineBreak: false, ellipsis: true });
  // Address is printed once, under "Remit payment to"
  const contact = [
    [company.phone, company.email].filter(Boolean).join('   ·   '),
    [company.mc && `MC# ${String(company.mc).replace(/^MC[-#\s]*/i, '')}`, company.dot && `DOT# ${String(company.dot).replace(/^(US)?DOT[-#\s]*/i, '')}`].filter(Boolean).join('   ·   '),
  ].filter(Boolean);
  doc.font('Helvetica').fontSize(10.5).fillColor(H.contact);
  contact.forEach((line, i) => doc.text(line, M, 66 + i * 15, { width: 290, lineBreak: false, ellipsis: true }));

  // Right side: INVOICE / number / date
  const RX = 352, RW = PAGE_W - M - RX;
  label(doc, 'Invoice', RX, 34, { width: RW, align: 'right', color: H.tag });
  doc.font(H.numberFont).fontSize(H.numberSize).fillColor(H.number)
    .text(load.loadNumber || '', RX, 47, { width: RW, align: 'right', lineBreak: false });
  doc.font('Helvetica').fontSize(10.5).fillColor(H.contact)
    .text(`Issued ${fmtDate(issued, timeZone)}`, RX, 84, { width: RW, align: 'right', lineBreak: false });

  // ── BILL TO / LOAD DETAILS ──────────────────────────────
  let y = HEADER_H + 30;
  const COL_W = (W - 32) / 2;
  const RCOL = M + COL_W + 32;

  label(doc, 'Bill to', M, y, { color: T.label });
  label(doc, 'Load details', RCOL, y, { color: T.label });
  rule(doc, M, y + 14, M + COL_W, T.hairline);
  rule(doc, RCOL, y + 14, PAGE_W - M, T.hairline);

  doc.font(T.display).fontSize(T.displaySize).fillColor(T.ink)
    .text(load.broker?.name || 'Broker', M, y + 24, { width: COL_W });
  let by = doc.y + 4;
  doc.font('Helvetica').fontSize(11).fillColor(T.body);
  [...addressLines(load.broker?.address), load.broker?.email, load.broker?.phone, load.broker?.mcNumber && `MC# ${String(load.broker.mcNumber).replace(/^MC-?/i, '')}`]
    .filter(Boolean).forEach(line => { doc.text(line, M, by, { width: COL_W }); by = doc.y + 2; });

  const details = [
    ['Load #', load.loadNumber],
    ['Your ref #', load.brokerRef],
    ['Driver', load.driver?.name],
    ['Truck / trailer', [load.truck?.unitNumber, load.trailer?.unitNumber].filter(Boolean).join(' / ')],
  ].filter(([k, v]) => v || k === 'Load #');
  let dy = y + 26;
  details.forEach(([k, v]) => {
    doc.font('Helvetica').fontSize(11).fillColor(T.muted).text(k, RCOL, dy, { width: 110, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(11).fillColor(T.ink)
      .text(v || '—', RCOL + 110, dy, { width: COL_W - 110, align: 'right', lineBreak: false, ellipsis: true });
    dy += 20;
  });
  y = Math.max(by, dy) + 22;

  // ── ROUTE ───────────────────────────────────────────────
  label(doc, 'Route', M, y, { color: T.label });
  rule(doc, M, y + 14, PAGE_W - M, T.hairline);
  y += 28;
  const STOP_X = M + 22, STOP_W = W - 22;
  // Where, and the appointment (not the actual arrival or departure times)
  const stop = (kind, s, dotColor, isLast) => {
    const addr = stopLines(s).join(', ') || '—'; // route stops stay on one line
    const top = y;
    doc.circle(M + 5, top + 5, 3.5).fill(dotColor);
    label(doc, kind, STOP_X, top, { color: T.muted });
    doc.font('Helvetica').fontSize(12).fillColor(T.ink).text(addr, STOP_X, top + 14, { width: STOP_W });
    if (s?.scheduledTime) {
      doc.font('Helvetica').fontSize(10.5).fillColor(T.muted).text(`Appointment ${fmtDateTime(s.scheduledTime, timeZone)}`, STOP_X, doc.y + 2, { width: STOP_W });
    }
    y = doc.y + 13;
    if (!isLast) doc.save().moveTo(M + 5, top + 12).lineTo(M + 5, y + 1).lineWidth(0.75).dash(1.5, { space: 2.5 }).strokeColor(T.connector).stroke().undash().restore();
  };
  stop('Pickup', load.pickup, T.dots[0], false);
  stop('Delivery', load.delivery, T.dots[1], true);
  y += 6;

  // ── LINE ITEMS ──────────────────────────────────────────
  const cols = [
    { key: 'desc',   title: 'Description', x: M,       w: 400, align: 'left'  },
    { key: 'amount', title: 'Amount',      x: M + 418, w: W - 418, align: 'right' },
  ];
  rule(doc, M, y, PAGE_W - M, T.strong, 1);
  cols.forEach(c => label(doc, c.title, c.x, y + 9, { width: c.w, align: c.align, color: T.muted }));
  rule(doc, M, y + 24, PAGE_W - M, T.hairline);
  let rowY = y + 34;
  const rows = [
    { desc: `Linehaul${load.commodity ? ` — ${load.commodity}` : ''}`, amount: money(load.rate) },
    ...extrasOf(load).map(x => ({ desc: `${x.type}${x.note ? ` — ${x.note}` : ''}`, amount: money(x.amount) })),
  ];
  rows.forEach((row, i) => {
    cols.forEach(c => {
      doc.font(c.key === 'amount' ? 'Helvetica-Bold' : 'Helvetica').fontSize(11.5)
        .fillColor(T.ink)
        .text(row[c.key], c.x, rowY, { width: c.w, align: c.align, lineBreak: c.key === 'desc', height: 26, ellipsis: true });
    });
    rowY = Math.max(doc.y, rowY + 13) + 9;
    if (i < rows.length - 1) rule(doc, M, rowY - 5, PAGE_W - M, T.hairline, 0.5);
  });
  y = rowY + 2;
  rule(doc, M, y, PAGE_W - M, T.hairline);

  // ── REMIT TO + TOTAL ────────────────────────────────────
  y += 18;
  const TW = 210, TX = PAGE_W - M - TW, TH = 74;
  const B = T.total;
  if (B.style === 'fill') doc.roundedRect(TX, y, TW, TH, 10).fill(B.bg);
  else if (B.style === 'outline') doc.save().roundedRect(TX, y, TW, TH, 4).lineWidth(1.2).strokeColor(B.border).stroke().restore();
  else rule(doc, TX, y, TX + TW, B.rule, 2.5);
  const pad = B.style === 'rule' ? 0 : 20;
  label(doc, 'Total due', TX + pad, y + 16, { color: B.label });
  doc.font(B.font).fontSize(B.size).fillColor(B.amount)
    .text(money(total), TX + pad, y + 30, { width: TW - pad * 2, align: B.style === 'rule' ? 'right' : 'left', lineBreak: false });

  const LW = TX - M - 24;
  // Always the carrier's own name and address, then any payment instructions from Settings
  // (without a first line that just repeats the company name)
  label(doc, 'Remit payment to', M, y + 2, { color: T.label });
  let ry = y + 16;
  const remitLines = [company.name, ...addressLines(company.address), ...(company.invoice?.remitTo || '').split('\n').map(x => x.trim())
    .filter((x, i) => !(i === 0 && x.toLowerCase() === String(company.name || '').trim().toLowerCase()))];
  remitLines.filter(Boolean).forEach((line, i) => {
    doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(11).fillColor(i === 0 ? T.ink : T.body).text(line, M, ry, { width: LW });
    ry = doc.y + 1;
  });
  doc.font('Helvetica').fontSize(10.5).fillColor(T.muted)
    .text(`Please reference ${[load.loadNumber, load.brokerRef].filter(Boolean).join(' / ')} with your payment.`, M, ry + 8, { width: LW });

  // ── FOOTER (pinned to the bottom of page 1) ─────────────
  doc.page.margins.bottom = 0;
  const note = company.invoice?.note || 'Questions? Contact us using the details above.';
  if (F.band) {
    const FY = PAGE_H - FOOTER_H;
    doc.rect(0, FY - 1.5, PAGE_W, 1.5).fill(F.edge);
    doc.rect(0, FY, PAGE_W, FOOTER_H).fill(F.band);
    paint(doc, F.pattern, 0, FY, PAGE_W, FOOTER_H);
    doc.font(F.titleFont).fontSize(F.titleSize || 14).fillColor(F.title)
      .text('Thank you for your business.', M, FY + 12, { width: W, align: 'center', lineBreak: false });
    doc.font('Helvetica').fontSize(10).fillColor(F.note)
      .text(note, M, FY + 32, { width: W, align: 'center', lineBreak: false, ellipsis: true });
  } else {
    const FY = PAGE_H - FOOTER_H - (T.frame ? 16 : 6);
    rule(doc, M, FY, PAGE_W - M, F.rule, 0.75);
    doc.font(F.titleFont).fontSize(F.titleSize || 14).fillColor(F.title)
      .text('Thank you for your business.', M, FY + 12, { width: W, align: 'center', lineBreak: false });
    doc.font('Helvetica').fontSize(10).fillColor(F.note)
      .text(note, M, FY + 32, { width: W, align: 'center', lineBreak: false, ellipsis: true });
  }
}

// A made-up load, for previewing a style with the company's own details
function sampleLoad() {
  const at = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d; };
  return {
    loadNumber: 'TF-00042', brokerRef: 'BR-58213', rate: 2850, commodity: 'Refrigerated produce',
    broker: { name: 'Sample Logistics Inc.', address: '400 Commerce St, Dallas, TX 75201', email: 'ap@samplelogistics.com', mcNumber: '123456' },
    driver: { name: 'Alex Rivera' }, truck: { unitNumber: '104' }, trailer: { unitNumber: 'R-22' },
    pickup: { address: '1200 Produce Row', city: 'McAllen', state: 'TX', zip: '78501', scheduledTime: at(-3, 8) },
    delivery: { address: '77 Market Blvd', city: 'Chicago', state: 'IL', zip: '60608', scheduledTime: at(-1, 14) },
    extras: [{ type: 'Detention', amount: 150, note: '3h at receiver' }, { type: 'Lumper', amount: 85 }],
  };
}

// The invoice as a PDF buffer (for emailing and for the invoice packet)
function invoiceBuffer(load, company, timeZone, templateId) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 50, autoFirstPage: false, info: { Title: `Invoice ${load.loadNumber}`, Author: company?.name || '' } });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.addPage({ size: 'LETTER', margin: 50 });
    renderInvoice(doc, load, company, timeZone, templateId);
    doc.end();
  });
}

module.exports = { renderInvoice, invoiceBuffer, invoiceTerms, totalOf, validTimeZone, sampleLoad, TEMPLATES, TEMPLATE_LIST, DEFAULT_TEMPLATE };
