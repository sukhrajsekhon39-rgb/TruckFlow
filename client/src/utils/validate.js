// Small, shared form checks. Each rule takes the trimmed text and returns an error message or ''.
// Empty values pass every rule except `required`, so optional fields can be left blank.

const s = v => (v === undefined || v === null ? '' : String(v)).trim();
const THIS_YEAR = new Date().getFullYear();

export const rules = {
  required: (v, label = 'This field') => (s(v) ? '' : `${label} is required.`),
  email: v => (!s(v) || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s(v)) ? '' : 'Enter a valid email, like name@company.com.'),
  phone: v => {
    if (!s(v)) return '';
    const digits = s(v).replace(/\D/g, '');
    if (!/^[\d\s()+.\-x]+$/i.test(s(v))) return 'Use digits, spaces, dashes or brackets only.';
    return digits.length >= 10 && digits.length <= 15 ? '' : 'Enter a full phone number, like 555-123-4567.';
  },
  state: v => (!s(v) || /^[A-Za-z]{2}$/.test(s(v)) ? '' : 'Use the 2-letter code, like TX or BC.'),
  zip: v => (!s(v) || /^(\d{5}(-\d{4})?|[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d)$/.test(s(v)) ? '' : 'Enter a 5-digit ZIP or a postal code like V3S 1A1.'),
  vin: v => (!s(v) || /^[A-HJ-NPR-Z0-9]{17}$/i.test(s(v)) ? '' : 'A VIN is 17 letters and numbers (no I, O or Q).'),
  year: v => {
    if (!s(v)) return '';
    const n = Number(s(v));
    return Number.isInteger(n) && n >= 1950 && n <= THIS_YEAR + 2 ? '' : `Enter a year between 1950 and ${THIS_YEAR + 2}.`;
  },
  number: v => (!s(v) || (Number.isFinite(Number(s(v))) && Number(s(v)) >= 0) ? '' : 'Enter a number of 0 or more.'),
  positive: v => (!s(v) || (Number.isFinite(Number(s(v))) && Number(s(v)) > 0) ? '' : 'Enter an amount greater than 0.'),
  wholeNumber: v => (!s(v) || /^\d+$/.test(s(v)) ? '' : 'Enter a whole number.'),
  mc: v => (!s(v) || /^(MC[-\s#]?)?\d{4,8}$/i.test(s(v)) ? '' : 'Enter an MC number, like MC-123456.'),
  dot: v => (!s(v) || /^(US\s?DOT[-\s#]?)?\d{4,8}$/i.test(s(v)) ? '' : 'Enter a DOT number, like 1234567.'),
  url: v => (!s(v) || /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(s(v)) ? '' : 'Enter a web address, like yourcompany.com.'),
  maxLength: n => v => (s(v).length <= n ? '' : `Keep this under ${n} characters.`),
};

// Run a list of checks for one value. `checks` items are rule names, functions, or ['required'].
export function check(value, checks = [], label) {
  for (const c of checks) {
    const fn = typeof c === 'function' ? c : rules[c];
    const msg = c === 'required' ? rules.required(value, label) : fn ? fn(value) : '';
    if (msg) return msg;
  }
  return '';
}

// Validate a whole form: schema is { key: { label, checks: [...] } }. Returns { key: message }.
export function validateForm(form, schema) {
  const errors = {};
  for (const [key, { label, checks }] of Object.entries(schema)) {
    const msg = check(form[key], checks, label);
    if (msg) errors[key] = msg;
  }
  return errors;
}

// Move focus to the first field with an error (fields carry data-field="key")
export function focusFirstError(errors, root = document) {
  const first = Object.keys(errors)[0];
  if (!first) return;
  requestAnimationFrame(() => {
    const el = root.querySelector(`[data-field="${CSS.escape(first)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const input = el.querySelector('input, textarea, button');
    input?.focus({ preventScroll: true });
  });
}
