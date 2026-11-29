const pdfParse = require('pdf-parse');

// ── Helpers ────────────────────────────────────────────────────────────

function clean(str) {
  return (str || '').replace(/\s+/g, ' ').trim();
}

function findMoney(text, ...keywords) {
  const num = s => parseFloat(s.replace(/,/g, ''));
  // 1. A keyword followed by a dollar amount on the same line ("Total Rate: $2,850.00")
  for (const kw of keywords) {
    const m = text.match(new RegExp(kw + '[^\\n$]{0,40}\\$\\s*([\\d,]+(?:\\.\\d{1,2})?)', 'i'));
    if (m) return num(m[1]);
  }
  // 2. A keyword followed by a plain number that isn't miles or weight ("Rate 2850")
  for (const kw of keywords) {
    const m = text.match(new RegExp(kw + '[^\\n\\d]{0,30}([\\d,]+(?:\\.\\d{1,2})?)(?!\\s*(?:mi|miles|lbs?|pounds|kg))', 'i'));
    if (m && !/miles?|weight|lbs/i.test(m[0])) return num(m[1]);
  }
  // Fallback: find largest dollar amount in text (likely the rate)
  const all = [...text.matchAll(/\$\s*([\d,]+(?:\.\d{1,2})?)/g)];
  if (all.length) {
    const amounts = all.map(m => parseFloat(m[1].replace(/,/g, ''))).filter(n => n > 100);
    if (amounts.length) return Math.max(...amounts);
  }
  return null;
}

function findMiles(text) {
  const patterns = [
    /total\s+miles?[:\s]+([0-9,]+)/i,
    /([0-9,]+)\s*miles?/i,
    /miles?[:\s]+([0-9,]+)/i,
    /distance[:\s]+([0-9,]+)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const val = parseInt(m[1].replace(/,/g, ''));
      if (val > 10 && val < 10000) return val;
    }
  }
  return null;
}

function findWeight(text) {
  const m = text.match(/([0-9,]+)\s*(?:lbs?|pounds?|cwt)/i);
  if (m) return parseInt(m[1].replace(/,/g, ''));
  return null;
}

function findCommodity(text) {
  const patterns = [
    /commodity[:\s]+([^\n]+)/i,
    /product[:\s]+([^\n]+)/i,
    /description[:\s]+([^\n]+)/i,
    /freight[:\s]+([^\n]+)/i,
    /cargo[:\s]+([^\n]+)/i,
    /load\s+(?:type|description)[:\s]+([^\n]+)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const val = clean(m[1]).replace(/[^\w\s\-\/]/g, '').trim();
      if (val.length > 1 && val.length < 80) return val;
    }
  }
  return null;
}

// Parse address block into components
function parseAddress(block) {
  if (!block) return {};
  const lines = block.split(/\n|,/).map(s => s.trim()).filter(Boolean);

  // Try to find state + zip on last line
  let address = '', city = '', state = '', zip = '';

  // Look for "City, ST 12345" (or a Canadian "City, BC V3S 1A1"), all on one line
  const cityStateZip = block.match(/(?:^|\n)[ \t]*([A-Za-z][A-Za-z .'-]*?),?[ \t]+([A-Z]{2})[ \t]+(\d{5}(?:-\d{4})?|[A-Z]\d[A-Z][ \t]?\d[A-Z]\d)/);
  if (cityStateZip) {
    city = clean(cityStateZip[1]);
    state = cityStateZip[2];
    zip = cityStateZip[3];
    // Everything before city/state/zip is the street address
    const idx = block.indexOf(cityStateZip[0]);
    address = clean(block.substring(0, idx));
  } else {
    // Fallback: first line is address, try to parse rest
    address = lines[0] || '';
    const stateZip = block.match(/\b([A-Z]{2})\s+(\d{5})\b/);
    if (stateZip) { state = stateZip[1]; zip = stateZip[2]; }
    if (lines[1]) city = lines[1].replace(/,.*/, '').trim();
  }

  return { address: clean(address), city: clean(city), state: state.toUpperCase(), zip };
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = n => String(n).padStart(2, '0');

// A date as YYYY-MM-DD (no time zone: the browser places it in the user's own time zone)
function toYmd(raw) {
  let m = raw.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[1].toLowerCase()])}-${pad(m[2])}`;
  m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})$/); // US style: month/day/year
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2]) >= 1 && Number(m[2]) <= 31 && y >= 2020) return `${y}-${pad(m[1])}-${pad(m[2])}`;
  }
  return null;
}

// An appointment time right after the date ("08:00", "8:30 AM", "1400")
function timeAfter(text) {
  const m = text.match(/^[^\n]{0,40}?\b(\d{1,2}):(\d{2})\s*(am|pm)?/i) || text.match(/^[^\n]{0,40}?\b([01]\d|2[0-3])([0-5]\d)\s*(?:hrs|h)\b/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = (m[3] || '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return h <= 23 && min <= 59 ? `${pad(h)}:${pad(min)}` : null;
}

const DATE_RE = '((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?\\s+\\d{1,2},?\\s+\\d{4}|\\d{1,2}[\\/-]\\d{1,2}[\\/-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2})';

// { date: 'YYYY-MM-DD', time: 'HH:mm' | null } near one of the keywords
function findDate(text, ...keywords) {
  for (const kw of keywords) {
    const re = new RegExp(kw + '[^\\n]{0,30}?' + DATE_RE, 'i');
    const m = re.exec(text);
    if (m) {
      const date = toYmd(m[1]);
      if (date) return { date, time: timeAfter(text.slice(m.index + m[0].length, m.index + m[0].length + 60)) };
    }
  }
  for (const kw of keywords) {
    const kwIdx = text.toLowerCase().indexOf(kw.toLowerCase());
    if (kwIdx === -1) continue;
    const snippet = text.substring(kwIdx, kwIdx + 200);
    const m = new RegExp(DATE_RE, 'i').exec(snippet);
    if (m) {
      const date = toYmd(m[1]);
      if (date) return { date, time: timeAfter(snippet.slice(m.index + m[0].length, m.index + m[0].length + 60)) };
    }
  }
  return null;
}

// The broker's own load / order number
function findRef(text) {
  const m = text.match(/(?:load|order|pro|confirmation|reference|ref|shipment)\s*(?:#|no\.?|number|id)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-]{3,24})/i)
    || text.match(/(?:load|order)\s*[:\-]\s*([A-Z0-9][A-Z0-9\-]{3,24})/i);
  return m ? m[1] : null;
}

// Find address block near a keyword
function findAddressBlock(text, ...keywords) {
  for (const kw of keywords) {
    const re = new RegExp(kw + '[:\\s]*([\\s\\S]{10,200}?)(?=\\n\\n|pickup|delivery|origin|destination|shipper|consignee|load|rate|$)', 'i');
    const m = text.match(re);
    if (m) return m[1];
  }
  return null;
}

function findBroker(text) {
  // Look for MC#, authority, company name patterns
  const patterns = [
    /broker[:\s]+([^\n]+)/i,
    /arranged\s+by[:\s]+([^\n]+)/i,
    /carrier\s+contact[:\s]+([^\n]+)/i,
    /(?:from|bill\s+to)[:\s]+([^\n]+)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const val = clean(m[1]);
      if (val.length > 2 && val.length < 60) return val;
    }
  }
  // Otherwise the broker's name is usually one of the first lines, after the document's heading
  const heading = /(rate|load|carrier|freight)\s*(confirmation|agreement|tender|sheet)|^confirmation$|^page\s*\d|^date\b|^invoice\b|^bill of lading/i;
  const lines = text.split('\n').map(l => l.trim())
    .filter(l => l.length > 3 && l.length < 60 && !heading.test(l) && /[a-z]/i.test(l) && !/\d{3}.*\d{4}|@|^mc\b|^dot\b/i.test(l));
  return lines[0] || null;
}

function findMC(text) {
  const m = text.match(/MC\s*#?\s*(\d{5,7})/i);
  return m ? m[1] : null;
}

function findPhone(text, ...keywords) {
  for (const kw of keywords) {
    const re = new RegExp(kw + '[^\\n]{0,50}?(' +
      '\\(?\\d{3}\\)?[\\s.\\-]?\\d{3}[\\s.\\-]?\\d{4}' +
      ')', 'i');
    const m = text.match(re);
    if (m) return m[1].replace(/[^0-9]/g, '').replace(/^1/, '');
  }
  const m = text.match(/\(?(\d{3})\)?[\s.\-]?(\d{3})[\s.\-]?(\d{4})/);
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

function findEmail(text) {
  const m = text.match(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  return m ? m[0] : null;
}

// ── Main parser ────────────────────────────────────────────────────────

async function parseRatecon(buffer) {
  let text = '';

  try {
    text = (await pdfParse(buffer)).text;
  } catch (first) {
    // The bundled PDF reader is old and rejects some valid PDFs (e.g. "bad XRef entry").
    // Re-save the file with pdf-lib, which writes a clean, classic layout, and read that.
    try {
      const { PDFDocument } = require('pdf-lib');
      const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
      const clean = Buffer.from(await doc.save({ useObjectStreams: false }));
      text = (await pdfParse(clean)).text;
    } catch (e) {
      throw new Error('Could not read PDF: ' + first.message);
    }
  }

  // (No logging: a rate confirmation holds the customer's business details)

  // ── Extract fields ──
  const rate = findMoney(text, 'total', 'rate', 'amount', 'pay', 'linehaul', 'line haul', 'flat rate');
  const miles = findMiles(text);
  const weight = findWeight(text);
  const commodity = findCommodity(text);
  const brokerName = findBroker(text);
  const brokerMC = findMC(text);
  const brokerPhone = findPhone(text, 'contact', 'phone', 'call', 'broker', 'dispatch');
  const brokerEmail = findEmail(text);
  const reference = findRef(text);

  // Pickup
  const pickupBlock = findAddressBlock(text, 'pickup', 'origin', 'ship from', 'shipper', 'pu');
  const pickup = parseAddress(pickupBlock || '');
  const pickupDate = findDate(text, 'pickup', 'pu date', 'ship date', 'pickup date', 'origin date');

  // Delivery
  const deliveryBlock = findAddressBlock(text, 'delivery', 'destination', 'deliver to', 'consignee', 'del');
  const delivery = parseAddress(deliveryBlock || '');
  const deliveryDate = findDate(text, 'delivery', 'del date', 'deliver by', 'delivery date', 'destination date');

  // Notes: look for special instructions
  const notesMatch = text.match(/(?:special\s+instructions?|notes?|comments?|requirements?)[:\s]+([^\n]{5,200})/i);
  const notes = notesMatch ? clean(notesMatch[1]) : null;

  return {
    brokerName,
    brokerPhone,
    brokerEmail,
    brokerMC,
    reference,
    rate,
    miles,
    commodity,
    weight,
    pickupAddress: pickup.address || null,
    pickupCity: pickup.city || null,
    pickupState: pickup.state || null,
    pickupZip: pickup.zip || null,
    pickupDate,
    deliveryAddress: delivery.address || null,
    deliveryCity: delivery.city || null,
    deliveryState: delivery.state || null,
    deliveryZip: delivery.zip || null,
    deliveryDate,
    notes,
  };
}

module.exports = { parseRatecon };