import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { loadsApi, driversApi, trucksApi, trailersApi, brokersApi, milesApi, apiError } from '../utils/api';
import { useAuth } from '../auth/AuthContext';
import { EXTRA_TYPES, totalOf, money as fmtMoney, stageOf, STAGE_INFO } from '../utils/loadMeta';
import { Plus, Search, MapPin, Navigation, Package, ChevronUp, ChevronDown, ChevronsUpDown, Users, Truck, Container, Building2, Check, ArrowRight, AlertTriangle, X, Download, FileUp, Sparkles, Trash2 } from 'lucide-react';
import { format, startOfDay, startOfWeek, startOfMonth, addDays, addMonths } from 'date-fns';
import AddressAutocomplete from '../components/AddressAutocomplete';
import DateTimePicker from '../components/DateTimePicker';
import Select, { STATUS_DOTS } from '../components/Select';
import { LOADS_CHANGED } from '../components/Reminders';
import useDocumentTitle from '../utils/useDocumentTitle';
import { rules, check, focusFirstError } from '../utils/validate';

const STATUS_OPTIONS = ['Pending', 'In Transit', 'Delivered', 'Invoiced', 'Paid'];

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  useEffect(() => {
    const h = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, []);
  return isMobile;
}

function StatusBadge({ status, load }) {
  const map = { 'Pending': 'badge-pending', 'In Transit': 'badge-transit', 'Delivered': 'badge-delivered', 'Invoiced': 'badge-invoiced', 'Paid': 'badge-paid' };
  const stage = load && status === 'In Transit' ? STAGE_INFO[stageOf(load)]?.short : null;
  return <span className={`badge ${map[status] || ''}`}>{status}{stage && stage !== 'Loaded' ? ` · ${stage}` : ''}</span>;
}

function G({ cols, children, gap = 12, isMobile }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : cols, gap }}>
      {children}
    </div>
  );
}

function F({ label, name, error, required, children }) {
  return (
    <div className={`form-group${error ? ' has-error' : ''}`} data-field={name}>
      <label className="form-label">{label}{required && <span className="req" aria-hidden="true"> *</span>}</label>
      {children}
      {error && <div className="field-error" role="alert">{error}</div>}
    </div>
  );
}

// The things a load links to. Each one is added on its own page; ?new=1 opens that page's Add form,
// and returnTo brings the user back to a fresh load form once it's saved.
const SETUP = [
  { key: 'driver',  list: 'drivers',  path: '/drivers',  label: 'driver',  Icon: Users,     why: 'Who’s driving the load' },
  { key: 'truck',   list: 'trucks',   path: '/trucks',   label: 'truck',   Icon: Truck,     why: 'The power unit on the load' },
  { key: 'trailer', list: 'trailers', path: '/trailers', label: 'trailer', Icon: Container, why: 'What the freight rides in' },
  { key: 'broker',  list: 'brokers',  path: '/brokers',  label: 'broker',  Icon: Building2, why: 'Who you bill on the invoice' },
];
const DRAFT_KEY = 'tf_load_draft';
const joinList = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const setupLink = path => `${path}?new=1&returnTo=${encodeURIComponent('/loads?new=1')}`;

// Shown on the Loads page until the company has at least one of each
function SetupChecklist({ lists, compact }) {
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('tf_setup_hint_hidden') === '1');
  const missing = SETUP.filter(x => !lists[x.list].length);
  if (!missing.length) return null;
  const done = SETUP.length - missing.length;

  // Once there are loads, a slim reminder is enough
  if (compact) {
    if (hidden) return null;
    return (
      <div className="setup-hint" role="note">
        <span className="setup-hint-text">Finish setting up: add {joinList(missing.map(m => `a ${m.label}`))} so loads and invoices are complete.</span>
        <span className="setup-hint-actions">
          {missing.map(({ key, path, label, Icon }) => (
            <button key={key} type="button" className="btn btn-secondary btn-sm" onClick={() => navigate(`${path}?new=1`)}><Icon size={14} /> Add {label}</button>
          ))}
          <button type="button" className="setup-hint-x" onClick={() => { setHidden(true); try { sessionStorage.setItem('tf_setup_hint_hidden', '1'); } catch {} }} aria-label="Hide for now" title="Hide for now"><X size={14} /></button>
        </span>
      </div>
    );
  }

  return (
    <section className="card setup-card" aria-labelledby="setup-title">
      <div className="setup-head">
        <div>
          <h2 id="setup-title" className="setup-title">Set up your fleet</h2>
          <p className="setup-sub">Add a driver, truck, trailer and broker first. Then you can pick them on each load and your invoices are complete.</p>
        </div>
        <span className="setup-count">{done} of {SETUP.length}</span>
      </div>
      <div className="setup-steps">
        {SETUP.map(({ key, list, path, label, Icon, why }) => {
          const ok = lists[list].length > 0;
          return ok ? (
            <div key={key} className="setup-step is-done">
              <span className="setup-icon"><Check size={15} /></span>
              <span><strong>{label[0].toUpperCase() + label.slice(1)}</strong><small>{lists[list].length} added</small></span>
            </div>
          ) : (
            <button key={key} type="button" className="setup-step" onClick={() => navigate(`${path}?new=1`)}>
              <span className="setup-icon"><Icon size={15} /></span>
              <span><strong>Add a {label}</strong><small>{why}</small></span>
              <ArrowRight size={14} className="setup-go" />
            </button>
          );
        })}
      </div>
    </section>
  );
}

// In the load form: stands in for a dropdown that has nothing to choose yet
function EmptyPick({ label, onAdd }) {
  return (
    <button type="button" className="form-control setup-slot" onClick={onAdd}>
      <Plus size={14} /> No {label}s yet. Add one
    </button>
  );
}

const LOAD_NUMBER_OK = v => (!v.trim() || /^[\w\-#/. ]{1,30}$/.test(v.trim()) ? '' : 'Letters, numbers, spaces and - # / . only.');
const req = (v, label) => rules.required(v, label);

function validateLoad(form) {
  const x = {};
  const put = (key, msg) => { if (msg && !x[key]) x[key] = msg; };
  put('loadNumber', LOAD_NUMBER_OK(form.loadNumber || ''));
  put('rate', req(form.rate, 'Rate') || rules.positive(form.rate));
  for (const side of ['pickup', 'delivery']) {
    const name = side === 'pickup' ? 'Pickup' : 'Delivery';
    put(`${side}.city`, req(form[`${side}.city`], `${name} city`));
    put(`${side}.state`, !String(form[`${side}.state`] || '').trim() ? 'Required.' : rules.state(form[`${side}.state`]) ? '2 letters.' : '');
    put(`${side}.zip`, rules.zip(form[`${side}.zip`]));
  }
  const pu = form['pickup.scheduledTime'], de = form['delivery.scheduledTime'];
  if (pu && de && new Date(de) < new Date(pu)) put('delivery.scheduledTime', 'Delivery can’t be before pickup.');
  put('miles', check(form.miles, ['number']));
  put('weight', check(form.weight, ['number', v => (!v || Number(v) <= 200000 ? '' : 'That’s heavier than any legal load. Check the weight.')]));
  put('notes', rules.maxLength(2000)(form.notes));
  put('brokerRef', rules.maxLength(60)(form.brokerRef));
  (form.extras || []).forEach((e, i) => {
    if (e.amount === '' && !e.note) return; // an empty row is ignored
    put(`extra.${i}`, rules.required(e.amount, 'Amount') || rules.positive(e.amount) || rules.maxLength(200)(e.note));
  });
  return x;
}

export function LoadModal({ load, onClose, onSaved, drivers, trucks, trailers, brokers: brokersIn, title, startImport }) {
  const isEdit = !!load?._id;
  const isMobile = useIsMobile();
  const { company } = useAuth();
  const factoringOn = !!company?.factoring?.enabled;
  const [addedBrokers, setAddedBrokers] = useState([]);
  const brokers = [...brokersIn, ...addedBrokers];
  const [form, setForm] = useState({
    status: 'Pending', loadNumber: '',
    driver: '', truck: '', trailer: '', broker: '',
    'pickup.address': '', 'pickup.city': '', 'pickup.state': '', 'pickup.zip': '', 'pickup.scheduledTime': '',
    'delivery.address': '', 'delivery.city': '', 'delivery.state': '', 'delivery.zip': '', 'delivery.scheduledTime': '',
    rate: '', miles: '', commodity: '', weight: '', notes: '',
    ...load,
    driver: load?.driver?._id || load?.driver || '',
    truck: load?.truck?._id || load?.truck || '',
    trailer: load?.trailer?._id || load?.trailer || '',
    broker: load?.broker?._id || load?.broker || '',
    'pickup.address': load?.pickup?.address || '',
    'pickup.city': load?.pickup?.city || '',
    'pickup.state': load?.pickup?.state || '',
    'pickup.zip': load?.pickup?.zip || '',
    'pickup.scheduledTime': load?.pickup?.scheduledTime ? format(new Date(load.pickup.scheduledTime), "yyyy-MM-dd'T'HH:mm") : '',
    'delivery.address': load?.delivery?.address || '',
    'delivery.city': load?.delivery?.city || '',
    'delivery.state': load?.delivery?.state || '',
    'delivery.zip': load?.delivery?.zip || '',
    'delivery.scheduledTime': load?.delivery?.scheduledTime ? format(new Date(load.delivery.scheduledTime), "yyyy-MM-dd'T'HH:mm") : '',
    brokerRef: load?.brokerRef || '',
    extras: (load?.extras || []).map(e => ({ type: e.type, amount: String(e.amount ?? ''), note: e.note || '' })),
    factored: load?.factored ?? true,
  });
  const [saving, setSaving] = useState(false);
  const [calcMiles, setCalcMiles] = useState(false);
  const [errors, setErrors] = useState({});
  const navigate = useNavigate();

  const set = (k, v) => {
    setForm(f => ({ ...f, [k]: v }));
    setErrors(x => (x[k] ? { ...x, [k]: undefined } : x));
  };

  // Bring back what was typed before the user left to add a driver, truck, trailer or broker
  useEffect(() => {
    if (isEdit) return;
    try {
      const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
      if (draft && typeof draft === 'object') setForm(f => ({ ...f, ...draft }));
    } catch {}
    sessionStorage.removeItem(DRAFT_KEY);
  }, [isEdit]);

  const lists = { drivers, trucks, trailers, brokers };
  const missing = SETUP.filter(x => !lists[x.list].length);
  const goAdd = path => {
    if (!isEdit) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(form));
    onClose();
    navigate(setupLink(path));
  };

  const [milesEdited, setMilesEdited] = useState(!!load?.miles);

  // ── Fill the form from a rate confirmation PDF (the PDF is attached to the load when it's saved) ──
  const fileRef = React.useRef(null);
  const [ratecon, setRatecon] = useState(null);        // the File, attached after saving
  const [reading, setReading] = useState(false);
  const [imported, setImported] = useState(null);      // { filled: [...], missing: [...], broker: {...} }
  useEffect(() => { if (startImport && !isEdit) setTimeout(() => fileRef.current?.click(), 150); }, [startImport, isEdit]);

  const toLocal = d => (d?.date ? `${d.date}T${d.time || '08:00'}` : '');
  const importRatecon = async file => {
    if (!file) return;
    setReading(true);
    try {
      const { data } = await loadsApi.readRatecon(file);
      const f = data.fields || {};
      const next = {};
      const filled = [], missing = [];
      const take = (key, value, label) => { if (value !== null && value !== undefined && value !== '') { next[key] = String(value); filled.push(label); } else missing.push(label); };
      take('rate', f.rate, 'rate');
      take('brokerRef', f.reference, 'broker’s load #');
      take('pickup.address', f.pickupAddress, 'pickup address');
      take('pickup.city', f.pickupCity, 'pickup city');
      take('pickup.state', f.pickupState, 'pickup state');
      if (f.pickupZip) next['pickup.zip'] = f.pickupZip;
      take('pickup.scheduledTime', toLocal(f.pickupDate), 'pickup date');
      take('delivery.address', f.deliveryAddress, 'delivery address');
      take('delivery.city', f.deliveryCity, 'delivery city');
      take('delivery.state', f.deliveryState, 'delivery state');
      if (f.deliveryZip) next['delivery.zip'] = f.deliveryZip;
      take('delivery.scheduledTime', toLocal(f.deliveryDate), 'delivery date');
      if (f.miles) { next.miles = String(f.miles); setMilesEdited(true); }
      if (f.commodity) next.commodity = f.commodity;
      if (f.weight) next.weight = String(f.weight);
      if (f.notes) next.notes = [form.notes, f.notes].filter(Boolean).join('\n');
      if (data.broker) { next.broker = data.broker._id; filled.push('broker'); }
      setForm(prev => ({ ...prev, ...next }));
      setErrors({});
      setRatecon(file);
      const noTime = [f.pickupDate, f.deliveryDate].some(d => d && !d.time);
      setImported({ filled, missing: missing.filter(m => !filled.includes(m)), broker: data.broker ? null : (f.brokerName ? { name: f.brokerName, phone: f.brokerPhone, email: f.brokerEmail, mc: f.brokerMC } : null), noTime, readable: data.readable });
      if (!data.readable) toast.error('That PDF has no readable text (probably a scan). Fill the load in by hand; it will still be attached.');
    } catch (err) {
      toast.error(apiError(err, 'We couldn’t read that rate confirmation.'));
    } finally { setReading(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  // Add the broker the rate confirmation named, then pick it
  const addImportedBroker = async () => {
    const b = imported?.broker;
    if (!b?.name) return;
    try {
      const { data } = await brokersApi.create({ name: b.name, phone: b.phone || undefined, email: b.email || undefined, mcNumber: b.mc ? `MC-${b.mc}` : undefined });
      setAddedBrokers(list => [...list, data]);
      setForm(f => ({ ...f, broker: data._id }));
      setImported(i => ({ ...i, broker: null, filled: [...i.filled, 'broker'] }));
      toast.success(`${data.name} added to your brokers`);
    } catch (err) { toast.error(apiError(err, 'Couldn’t add the broker.')); }
  };

  // ── Extra charges ──
  const setExtra = (i, k, v) => {
    setForm(f => ({ ...f, extras: f.extras.map((e, j) => (j === i ? { ...e, [k]: v } : e)) }));
    setErrors(x => (x[`extra.${i}`] ? { ...x, [`extra.${i}`]: undefined } : x));
  };
  const addExtra = (type = 'Detention') => setForm(f => ({ ...f, extras: [...f.extras, { type, amount: '', note: '' }] }));
  const removeExtra = i => setForm(f => ({ ...f, extras: f.extras.filter((_, j) => j !== i) }));
  const extrasClean = form.extras.filter(e => e.amount !== '' && Number(e.amount) > 0).map(e => ({ type: e.type, amount: Math.round(parseFloat(e.amount) * 100) / 100, note: e.note.trim() || undefined }));
  const formTotal = totalOf({ rate: parseFloat(form.rate) || 0, extras: extrasClean });

  const calculateMiles = async (silent = false) => {
    const pickup = { address: form['pickup.address'], city: form['pickup.city'], state: form['pickup.state'], zip: form['pickup.zip'] };
    const delivery = { address: form['delivery.address'], city: form['delivery.city'], state: form['delivery.state'], zip: form['delivery.zip'] };
    const ok = p => (p.city && p.state) || p.zip.length >= 5;
    if (!ok(pickup) || !ok(delivery)) {
      if (!silent) toast.error('Enter city & state (or ZIP) for pickup and delivery');
      return;
    }
    setCalcMiles(true);
    try {
      const res = await milesApi.calculate({ pickup, delivery });
      set('miles', res.data.miles);
      if (!silent) toast.success(`${res.data.miles} miles · ${res.data.hours}h drive${res.data.estimated ? ' (estimate)' : ''}`);
    } catch (err) {
      if (!silent) toast.error(err.response?.data?.error || 'Could not calculate miles');
    } finally { setCalcMiles(false); }
  };

  // Auto-calculate 1.5s after the location fields stop changing
  useEffect(() => {
    if (milesEdited) return;
    const t = setTimeout(() => calculateMiles(true), 1500);
    return () => clearTimeout(t);
  }, [form['pickup.city'], form['pickup.state'], form['pickup.zip'],
      form['delivery.city'], form['delivery.state'], form['delivery.zip']]);

  const handleSubmit = async () => {
    const x = validateLoad(form);
    setErrors(x);
    if (Object.keys(x).length) {
      focusFirstError(x);
      toast.error(Object.keys(x).length === 1 ? 'Check the highlighted field.' : `Check the ${Object.keys(x).length} highlighted fields.`);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        status: form.status, loadNumber: form.loadNumber.trim() || undefined,
        driver: form.driver || undefined, truck: form.truck || undefined,
        trailer: form.trailer || undefined, broker: form.broker || undefined,
        rate: parseFloat(form.rate) || 0, miles: parseFloat(form.miles) || 0,
        commodity: form.commodity?.trim(), weight: parseFloat(form.weight) || undefined, notes: form.notes,
        brokerRef: form.brokerRef.trim(),
        extras: extrasClean,
        ...(factoringOn ? { factored: !!form.factored } : {}),
        pickup: { address: form['pickup.address'], city: form['pickup.city'].trim(), state: form['pickup.state'].trim().toUpperCase(), zip: form['pickup.zip'].trim().toUpperCase(), scheduledTime: form['pickup.scheduledTime'] ? new Date(form['pickup.scheduledTime']).toISOString() : null },
        delivery: { address: form['delivery.address'], city: form['delivery.city'].trim(), state: form['delivery.state'].trim().toUpperCase(), zip: form['delivery.zip'].trim().toUpperCase(), scheduledTime: form['delivery.scheduledTime'] ? new Date(form['delivery.scheduledTime']).toISOString() : null },
      };
      const res = isEdit ? await loadsApi.update(load._id, payload) : await loadsApi.create(payload);
      // Attach the rate confirmation the form was filled from
      if (!isEdit && ratecon && res?.data?._id) {
        const fd = new FormData();
        fd.append('document', ratecon);
        fd.append('type', 'Ratecon');
        await loadsApi.uploadDoc(res.data._id, fd).catch(() => toast.error('The load was saved, but the rate confirmation couldn’t be attached. Upload it on the load page.'));
      }
      toast.success(isEdit ? 'Load updated' : 'Load created');
      window.dispatchEvent(new Event(LOADS_CHANGED)); // reminders, lists and the calendar refresh
      onSaved(res?.data); onClose();
    } catch (err) {
      const msg = err.response?.data?.error || 'Error saving load';
      if (/load number/i.test(msg)) { setErrors({ loadNumber: msg }); focusFirstError({ loadNumber: msg }); }
      else toast.error(msg);
    }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-lg">
        <div className="modal-header">
          <h2 style={{ fontSize: isMobile ? 16 : 18 }}>{title || (isEdit ? `Edit ${load.loadNumber}` : 'Add New Load')}</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose}>✕</button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

          {!isEdit && (
            <div className={`rc-import${imported ? ' is-done' : ''}`}>
              <input ref={fileRef} type="file" accept="application/pdf,.pdf" hidden onChange={e => importRatecon(e.target.files?.[0])} />
              {!imported ? (
                <>
                  <span className="rc-icon"><Sparkles size={16} /></span>
                  <span className="rc-text"><strong>Have the rate confirmation?</strong><small>We’ll read the PDF and fill in this form. You check it before saving, and the PDF is attached to the load.</small></span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()} disabled={reading}>
                    {reading ? <div className="spinner" /> : <FileUp size={14} />} {reading ? 'Reading…' : 'Fill from PDF'}
                  </button>
                </>
              ) : (
                <>
                  <span className="rc-icon"><Check size={16} /></span>
                  <span className="rc-text">
                    <strong>Filled {imported.filled.length} detail{imported.filled.length === 1 ? '' : 's'} from {ratecon?.name || 'the rate confirmation'}</strong>
                    <small>
                      {imported.missing.length ? `Not found: ${imported.missing.join(', ')}. ` : ''}
                      {imported.noTime ? 'No appointment time was found, so 8:00 AM was used. ' : ''}
                      Please check everything before saving.
                    </small>
                    {imported.broker && (
                      <span className="rc-broker">
                        Broker “{imported.broker.name}” isn’t in your list.
                        <button type="button" className="btn btn-secondary btn-sm" onClick={addImportedBroker}><Plus size={13} /> Add broker</button>
                      </span>
                    )}
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()} disabled={reading}>Use another PDF</button>
                </>
              )}
            </div>
          )}

          {missing.length > 0 && (
            <div className="setup-banner" role="note">
              <div>
                <strong>Add your {joinList(missing.map(m => m.label + 's'))} first</strong>
                <p>Loads are linked to them, and the broker is who the invoice is billed to. You can still save this load and fill them in later.{!isEdit && ' What you’ve typed here is kept.'}</p>
              </div>
              <div className="setup-banner-actions">
                {missing.map(m => (
                  <button key={m.key} type="button" className="btn btn-secondary btn-sm" onClick={() => goAdd(m.path)}>
                    <m.Icon size={14} /> Add {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Row 1: Status / Load# / Rate */}
          <G cols="1fr 1fr 1fr" isMobile={isMobile}>
            <F label="Status">
              <Select value={form.status} onChange={v => set('status', v)} dots={STATUS_DOTS}>
                {STATUS_OPTIONS.map(s => <option key={s}>{s}</option>)}
              </Select>
            </F>
            <F label="Load # (auto if blank)" name="loadNumber" error={errors.loadNumber}>
              <input className="form-control mono" value={form.loadNumber} onChange={e => set('loadNumber', e.target.value)} placeholder="TF-00001" maxLength={30} />
            </F>
            <F label="Rate ($)" name="rate" error={errors.rate} required>
              <input inputMode="decimal" className="form-control" value={form.rate} onChange={e => set('rate', e.target.value)} placeholder="0.00" />
            </F>
          </G>

          {/* Row 2: Driver / Truck / Trailer */}
          <G cols="1fr 1fr 1fr" isMobile={isMobile}>
            <F label="Driver">
              {!drivers.length ? <EmptyPick label="driver" onAdd={() => goAdd('/drivers')} /> :
              <Select value={form.driver} onChange={v => set('driver', v)}>
                <option value="">Select driver</option>
                {drivers.map(d => <option key={d._id} value={d._id}>{d.name}</option>)}
              </Select>}
            </F>
            <F label="Truck">
              {!trucks.length ? <EmptyPick label="truck" onAdd={() => goAdd('/trucks')} /> :
              <Select value={form.truck} onChange={v => set('truck', v)}>
                <option value="">Select truck</option>
                {trucks.map(t => <option key={t._id} value={t._id}>{t.unitNumber}{t.make ? ` – ${t.make}` : ''}</option>)}
              </Select>}
            </F>
            <F label="Trailer">
              {!trailers.length ? <EmptyPick label="trailer" onAdd={() => goAdd('/trailers')} /> :
              <Select value={form.trailer} onChange={v => set('trailer', v)}>
                <option value="">Select trailer</option>
                {trailers.map(t => <option key={t._id} value={t._id}>{t.unitNumber}{t.type ? ` – ${t.type}` : ''}</option>)}
              </Select>}
            </F>
          </G>

          {/* Row 3: Broker / Broker ref / Commodity / Weight */}
          <G cols="1.3fr 1fr 1fr 0.8fr" isMobile={isMobile}>
            <F label="Broker">
              {!brokers.length ? <EmptyPick label="broker" onAdd={() => goAdd('/brokers')} /> :
              <Select value={form.broker} onChange={v => set('broker', v)}>
                <option value="">Select broker</option>
                {brokers.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}
              </Select>}
            </F>
            <F label="Broker’s load #" name="brokerRef" error={errors.brokerRef}>
              <input className="form-control mono" maxLength={60} value={form.brokerRef} onChange={e => set('brokerRef', e.target.value)} placeholder="Their reference" />
            </F>
            <F label="Commodity">
              <input className="form-control" maxLength={100} value={form.commodity} onChange={e => set('commodity', e.target.value)} placeholder="e.g. Auto Parts" />
            </F>
            <F label="Weight (lbs)" name="weight" error={errors.weight}>
              <input inputMode="numeric" className="form-control" value={form.weight} onChange={e => set('weight', e.target.value)} placeholder="0" />
            </F>
          </G>

          {/* Extra charges on top of the linehaul */}
          <div className="xc">
            <div className="xc-head">
              <span className="form-label" style={{ margin: 0 }}>Extra charges</span>
              <span className="xc-total">Total <strong>{fmtMoney(formTotal)}</strong>{extrasClean.length ? <small> · linehaul {fmtMoney(parseFloat(form.rate) || 0)} + extras {fmtMoney(formTotal - (parseFloat(form.rate) || 0))}</small> : null}</span>
            </div>
            {form.extras.map((e, i) => (
              <div key={i} className={`xc-row${errors[`extra.${i}`] ? ' has-error' : ''}`} data-field={`extra.${i}`}>
                <Select compact value={e.type} onChange={v => setExtra(i, 'type', v)} aria-label="Charge type" style={{ minWidth: 150 }}>
                  {EXTRA_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </Select>
                <input className="form-control xc-amt" inputMode="decimal" placeholder="Amount" value={e.amount} onChange={ev => setExtra(i, 'amount', ev.target.value)} aria-label="Amount" />
                <input className="form-control" maxLength={200} placeholder={e.type === 'Detention' ? 'e.g. 3h 15m at receiver' : e.type === 'Lumper' ? 'Receipt #' : 'Note (optional)'} value={e.note} onChange={ev => setExtra(i, 'note', ev.target.value)} aria-label="Note" />
                <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => removeExtra(i)} aria-label="Remove charge"><Trash2 size={14} /></button>
                {errors[`extra.${i}`] && <div className="field-error" role="alert">{errors[`extra.${i}`]}</div>}
              </div>
            ))}
            <div className="xc-add">
              {['Detention', 'Lumper', 'Layover', 'TONU', 'Fuel surcharge', 'Other'].map(t => (
                <button key={t} type="button" className="lf-tab" onClick={() => addExtra(t)}><Plus size={12} /> {t}</button>
              ))}
            </div>
          </div>

          {factoringOn && (
            <label className="switch-row xc-factor">
              <span>
                <strong>Factor this load</strong>
                <small>The invoice is assigned to {company.factoring.name} and goes to them for payment.</small>
              </span>
              <button type="button" role="switch" aria-checked={!!form.factored} className={`switch${form.factored ? ' is-on' : ''}`} onClick={() => set('factored', !form.factored)}>
                <span className="sr-only">Factor this load</span><i />
              </button>
            </label>
          )}

          <hr className="divider" style={{ margin: '4px 0' }} />

          {/* Pickup */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <MapPin size={14} color="var(--green)" />
              <span style={{ fontWeight: 600, fontSize: 14 }}>Pickup</span>
            </div>
            <G cols="1fr 1fr" gap={10} isMobile={isMobile}>
              <F label="Address">
                <AddressAutocomplete
                  value={form['pickup.address']}
                  onChange={v => set('pickup.address', v)}
                  onPick={s => setForm(f => ({
                    ...f,
                    ...(s.address ? { 'pickup.address': s.address } : {}),
                    'pickup.city': s.city || f['pickup.city'],
                    'pickup.state': s.state || f['pickup.state'],
                    'pickup.zip': s.zip || f['pickup.zip'],
                  }))}
                />
              </F>
              <F label="Scheduled Time" name="pickup.scheduledTime" error={errors['pickup.scheduledTime']}>
                <DateTimePicker value={form['pickup.scheduledTime']} onChange={v => set('pickup.scheduledTime', v)} />
              </F>
            </G>
            <div style={{ marginTop: 10 }}>
              <G cols="1fr 72px 90px" gap={10} isMobile={isMobile}>
                <F label="City" name="pickup.city" error={errors['pickup.city']} required>
                  <input className="form-control" maxLength={80} value={form['pickup.city']} onChange={e => set('pickup.city', e.target.value)} />
                </F>
                <F label="State" name="pickup.state" error={errors['pickup.state']} required>
                  <input className="form-control" style={{ textTransform: 'uppercase' }} value={form['pickup.state']} onChange={e => set('pickup.state', e.target.value)} maxLength={2} />
                </F>
                <F label="ZIP" name="pickup.zip" error={errors['pickup.zip']}>
                  <input className="form-control" maxLength={10} value={form['pickup.zip']} onChange={e => set('pickup.zip', e.target.value)} />
                </F>
              </G>
            </div>
          </div>

          {/* Delivery */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <MapPin size={14} color="var(--accent)" />
              <span style={{ fontWeight: 600, fontSize: 14 }}>Delivery</span>
            </div>
            <G cols="1fr 1fr" gap={10} isMobile={isMobile}>
              <F label="Address">
                <AddressAutocomplete
                  value={form['delivery.address']}
                  onChange={v => set('delivery.address', v)}
                  onPick={s => setForm(f => ({
                    ...f,
                    ...(s.address ? { 'delivery.address': s.address } : {}),
                    'delivery.city': s.city || f['delivery.city'],
                    'delivery.state': s.state || f['delivery.state'],
                    'delivery.zip': s.zip || f['delivery.zip'],
                  }))}
                />
              </F>
              <F label="Scheduled Time" name="delivery.scheduledTime" error={errors['delivery.scheduledTime']}>
                <DateTimePicker value={form['delivery.scheduledTime']} onChange={v => set('delivery.scheduledTime', v)} />
              </F>
            </G>
            <div style={{ marginTop: 10 }}>
              <G cols="1fr 72px 90px" gap={10} isMobile={isMobile}>
                <F label="City" name="delivery.city" error={errors['delivery.city']} required>
                  <input className="form-control" maxLength={80} value={form['delivery.city']} onChange={e => set('delivery.city', e.target.value)} />
                </F>
                <F label="State" name="delivery.state" error={errors['delivery.state']} required>
                  <input className="form-control" style={{ textTransform: 'uppercase' }} value={form['delivery.state']} onChange={e => set('delivery.state', e.target.value)} maxLength={2} />
                </F>
                <F label="ZIP" name="delivery.zip" error={errors['delivery.zip']}>
                  <input className="form-control" maxLength={10} value={form['delivery.zip']} onChange={e => set('delivery.zip', e.target.value)} />
                </F>
              </G>
            </div>
          </div>

          {/* Miles */}
          <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: 10, alignItems: isMobile ? 'stretch' : 'flex-end' }}>
            <F label="Miles" name="miles" error={errors.miles}>
              <input inputMode="numeric" className="form-control" value={form.miles} onChange={e => { setMilesEdited(true); set('miles', e.target.value); }} placeholder="0" />
            </F>
            <button className="btn btn-secondary" onClick={() => { setMilesEdited(false); calculateMiles(false); }} disabled={calcMiles} style={{ flexShrink: 0, marginBottom: isMobile ? 0 : 2 }}>
              {calcMiles ? <div className="spinner" /> : <Navigation size={15} />}
              {calcMiles ? 'Calculating...' : 'Auto-calculate Miles'}
            </button>
          </div>

          <F label="Notes" name="notes" error={errors.notes}>
            <textarea className="form-control" rows={3} maxLength={2000} value={form.notes} onChange={e => set('notes', e.target.value)} />
          </F>
        </div>

        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={saving}>
            {saving ? <div className="spinner" /> : null}
            {isEdit ? 'Save Changes' : 'Create Load'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Filters ──
const DATE_RANGES = [
  ['', 'All dates'],
  ['upcoming', 'Upcoming'],
  ['week', 'This week'],
  ['month', 'This month'],
  ['lastmonth', 'Last month'],
  ['90d', 'Last 90 days'],
];
function dateWindow(key, now = new Date()) {
  const day = startOfDay(now);
  switch (key) {
    case 'upcoming': return [day, null];
    case 'week': { const s = startOfWeek(now, { weekStartsOn: 1 }); return [s, addDays(s, 7)]; }
    case 'month': return [startOfMonth(now), addMonths(startOfMonth(now), 1)];
    case 'lastmonth': return [addMonths(startOfMonth(now), -1), startOfMonth(now)];
    case '90d': return [addDays(day, -90), addDays(day, 1)];
    default: return null;
  }
}
// A load whose pickup or delivery time has passed but whose status hasn't caught up
const isOverdue = (l, now) => {
  const pu = l.pickup?.scheduledTime && new Date(l.pickup.scheduledTime);
  const de = l.delivery?.scheduledTime && new Date(l.delivery.scheduledTime);
  return (l.status === 'Pending' && pu && pu < now) || (['Pending', 'In Transit'].includes(l.status) && de && de < now);
};
const whenOf = l => l.pickup?.scheduledTime || l.delivery?.scheduledTime;
const cityOf = p => [p?.city, p?.state].filter(Boolean).join(', ');
const fmtWhen = d => format(new Date(d), 'MMM d · h:mm a');

function SortHeader({ field, label, sort, onSort, align }) {
  const on = sort.field === field;
  const Icon = !on ? ChevronsUpDown : sort.dir === 'asc' ? ChevronUp : ChevronDown;
  return (
    <th aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} style={align ? { textAlign: align } : undefined}>
      <button type="button" className={`th-sort${on ? ' is-on' : ''}`} onClick={() => onSort(field)}>
        {label}<Icon size={12} />
      </button>
    </th>
  );
}

function downloadCsv(rows, name) {
  const esc = v => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Load #', 'Broker ref', 'Status', 'Pickup', 'Pickup time', 'Delivery', 'Delivery time', 'Driver', 'Truck', 'Trailer', 'Broker', 'Commodity', 'Miles', 'Linehaul', 'Extras', 'Total', 'Rate per mile', 'Delivered at', 'Paid on'];
  const lines = rows.map(l => [
    l.loadNumber, l.brokerRef, l.status, cityOf(l.pickup), l.pickup?.scheduledTime ? format(new Date(l.pickup.scheduledTime), 'yyyy-MM-dd HH:mm') : '',
    cityOf(l.delivery), l.delivery?.scheduledTime ? format(new Date(l.delivery.scheduledTime), 'yyyy-MM-dd HH:mm') : '',
    l.driver?.name, l.truck?.unitNumber, l.trailer?.unitNumber, l.broker?.name, l.commodity, l.miles || '', l.rate || '',
    (totalOf(l) - (l.rate || 0)) || '', totalOf(l) || '', l.ratePerMile || '',
    l.delivery?.departedAt ? format(new Date(l.delivery.departedAt), 'yyyy-MM-dd HH:mm') : '', l.paidAt ? format(new Date(l.paidAt), 'yyyy-MM-dd') : '',
  ].map(esc).join(','));
  const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(a.href);
}

export default function Loads() {
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const [loads, setLoads] = useState(() => loadsApi.peek());
  const [drivers, setDrivers] = useState([]);
  const [trucks, setTrucks] = useState([]);
  const [trailers, setTrailers] = useState([]);
  const [brokers, setBrokers] = useState([]);
  // The setup reminder decides what's missing only once all four lists are in;
  // before that it would briefly think everything is missing and flash
  const [fleetReady, setFleetReady] = useState(false);
  const [showModal, setShowModal] = useState(false);

  // Filters live in the address, so Back and bookmarks keep them
  const status = params.get('status') || '';
  const driver = params.get('driver') || '';
  const broker = params.get('broker') || '';
  const truck = params.get('truck') || '';
  const trailer = params.get('trailer') || '';
  const range = params.get('range') || '';
  const attention = params.get('attention') === '1';
  const [search, setSearch] = useState(params.get('q') || '');
  const sort = { field: params.get('sort') || 'when', dir: params.get('dir') || 'desc' };
  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };
  useDocumentTitle(status ? `${status} loads` : 'Loads');

  // Search box → address, a moment after typing stops
  useEffect(() => {
    const t = setTimeout(() => { if ((params.get('q') || '') !== search.trim()) setParam('q', search.trim()); }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const fetchLoads = useCallback(() => loadsApi.list().then(setLoads).catch(() => setLoads(l => l || [])), []);

  useEffect(() => {
    fetchLoads();
    Promise.all([driversApi.getAll(), trucksApi.getAll(), trailersApi.getAll(), brokersApi.getAll()])
      .then(([d, t, tr, b]) => { setDrivers(d.data); setTrucks(t.data); setTrailers(tr.data); setBrokers(b.data); setFleetReady(true); })
      .catch(() => {});
    window.addEventListener(LOADS_CHANGED, fetchLoads);
    return () => window.removeEventListener(LOADS_CHANGED, fetchLoads);
  }, [fetchLoads]);

  // The phone's + menu (and the setup prompts) link here with ?new=1: open the Add Load form
  useEffect(() => {
    if (params.get('new') !== '1') return;
    setShowModal(true);
    setParam('new', '');
  }, [params]);

  const now = new Date();
  const q = (params.get('q') || '').toLowerCase();

  // Everything except the status, so the status tabs can show counts
  const base = useMemo(() => {
    if (!loads) return [];
    const win = dateWindow(range);
    return loads.filter(l => {
      if (driver && (driver === 'none' ? l.driver : l.driver?._id !== driver)) return false;
      if (broker && l.broker?._id !== broker) return false;
      if (truck && l.truck?._id !== truck) return false;
      if (trailer && l.trailer?._id !== trailer) return false;
      if (win) {
        const w = whenOf(l);
        if (!w) return false;
        const d = new Date(w);
        if (d < win[0] || (win[1] && d >= win[1])) return false;
      }
      if (q) {
        const hay = [l.loadNumber, l.status, l.driver?.name, l.truck?.unitNumber, l.trailer?.unitNumber, l.broker?.name, l.commodity, l.notes,
          l.pickup?.address, l.pickup?.city, l.pickup?.state, l.pickup?.zip, l.delivery?.address, l.delivery?.city, l.delivery?.state, l.delivery?.zip]
          .filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [loads, driver, broker, truck, trailer, range, q]);

  const counts = useMemo(() => {
    const c = { '': base.length };
    STATUS_OPTIONS.forEach(s => { c[s] = 0; });
    base.forEach(l => { c[l.status] = (c[l.status] || 0) + 1; });
    return c;
  }, [base]);
  const overdueCount = base.filter(l => isOverdue(l, now)).length;

  const shown = useMemo(() => {
    const list = base.filter(l => (!status || l.status === status) && (!attention || isOverdue(l, now)));
    const val = l => {
      switch (sort.field) {
        case 'when': return whenOf(l) ? +new Date(whenOf(l)) : null;
        case 'delivery': return l.delivery?.scheduledTime ? +new Date(l.delivery.scheduledTime) : null;
        case 'loadNumber': return l.loadNumber || '';
        case 'status': return STATUS_OPTIONS.indexOf(l.status);
        case 'driver': return l.driver?.name?.toLowerCase() || null;
        case 'broker': return l.broker?.name?.toLowerCase() || null;
        case 'miles': return l.miles || null;
        case 'rate': return totalOf(l) || null;
        case 'rpm': return l.ratePerMile || null;
        default: return null;
      }
    };
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const av = val(a), bv = val(b);
      if (av === bv) return 0;
      if (av == null) return 1;   // missing values always last
      if (bv == null) return -1;
      return av < bv ? -dir : dir;
    });
  }, [base, status, attention, sort.field, sort.dir]);

  const onSort = field => {
    const next = new URLSearchParams(params);
    const dir = sort.field === field ? (sort.dir === 'asc' ? 'desc' : 'asc') : (['loadNumber', 'driver', 'broker'].includes(field) ? 'asc' : 'desc');
    next.set('sort', field); next.set('dir', dir);
    setParams(next, { replace: true });
  };

  const totals = shown.reduce((t, l) => ({ rate: t.rate + totalOf(l), miles: t.miles + (l.miles || 0), milesRate: t.milesRate + (l.miles ? l.rate || 0 : 0) }), { rate: 0, miles: 0, milesRate: 0 });
  const anyFilter = !!(status || driver || broker || truck || trailer || range || q || attention);
  const equipChip = truck ? ['truck', `Truck ${trucks.find(t => t._id === truck)?.unitNumber || ''}`] : trailer ? ['trailer', `Trailer ${trailers.find(t => t._id === trailer)?.unitNumber || ''}`] : null;
  const clearAll = () => { setSearch(''); setParams(new URLSearchParams(), { replace: true }); };
  const open = l => navigate(`/loads/${l._id}`, { state: { from: location.search } });

  if (!loads) return <div className="page-loader"><div className="spinner" /></div>;

  return (
    <div className="page-enter">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h1 className="section-title"><span className="accent">Loads</span></h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginTop: 4 }}>{loads.length} load{loads.length === 1 ? '' : 's'} in total</p>
        </div>
        <div className="lf-add">
        <button className="btn btn-secondary" style={isMobile ? { flex: 1, justifyContent: 'center' } : {}} onClick={() => setShowModal('import')} title="Read a rate confirmation PDF and fill in the load">
          <FileUp size={16} /> From rate confirmation
        </button>
        <button className="btn btn-primary" style={isMobile ? { flex: 1, justifyContent: 'center' } : {}} onClick={() => setShowModal(true)}>
          <Plus size={16} /> Add Load
        </button>
        </div>
      </div>

      {fleetReady && <SetupChecklist lists={{ drivers, trucks, trailers, brokers }} compact={loads.length > 0} />}

      {/* Status tabs */}
      <div className="lf-tabs" role="tablist" aria-label="Status">
        {[['', 'All'], ...STATUS_OPTIONS.map(s => [s, s])].map(([value, label]) => (
          <button key={label} type="button" role="tab" aria-selected={status === value && !attention}
            className={`lf-tab${status === value && !attention ? ' is-on' : ''}`}
            onClick={() => { const n = new URLSearchParams(params); value ? n.set('status', value) : n.delete('status'); n.delete('attention'); setParams(n, { replace: true }); }}>
            {value && <i style={{ background: STATUS_DOTS[value] }} />}
            {label}<span className="lf-count">{counts[value] || 0}</span>
          </button>
        ))}
        {overdueCount > 0 && (
          <button type="button" role="tab" aria-selected={attention} className={`lf-tab is-alert${attention ? ' is-on' : ''}`}
            onClick={() => { const n = new URLSearchParams(params); attention ? n.delete('attention') : n.set('attention', '1'); n.delete('status'); setParams(n, { replace: true }); }}
            title="Pickup or delivery time has passed but the status hasn't been updated">
            <AlertTriangle size={13} /> Overdue updates<span className="lf-count">{overdueCount}</span>
          </button>
        )}
      </div>

      {/* Search and filters */}
      <div className="lf-bar">
        <div className="search-bar lf-search">
          <Search size={15} />
          <input className="form-control" placeholder="Search load #, city, driver, broker…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search loads" />
          {search && <button type="button" className="lf-clear-x" onClick={() => setSearch('')} aria-label="Clear search"><X size={14} /></button>}
        </div>
        <Select compact value={range} onChange={v => setParam('range', v)} aria-label="Pickup date" style={{ minWidth: 150 }}>
          {DATE_RANGES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </Select>
        <Select compact value={driver} onChange={v => setParam('driver', v)} aria-label="Driver" style={{ minWidth: 150 }}>
          <option value="">All drivers</option>
          <option value="none">No driver</option>
          {drivers.map(d => <option key={d._id} value={d._id}>{d.name}</option>)}
        </Select>
        <Select compact value={broker} onChange={v => setParam('broker', v)} aria-label="Broker" style={{ minWidth: 150 }}>
          <option value="">All brokers</option>
          {brokers.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}
        </Select>
        {equipChip && <button type="button" className="lf-chip" onClick={() => setParam(equipChip[0], '')} aria-label={`Remove filter ${equipChip[1]}`}>{equipChip[1]} <X size={13} /></button>}
        {anyFilter && <button type="button" className="lf-reset" onClick={clearAll}><X size={13} /> Clear filters</button>}
      </div>

      {/* What's shown */}
      <div className="lf-summary">
        <span><strong>{shown.length}</strong> load{shown.length === 1 ? '' : 's'}</span>
        <span><strong>${Math.round(totals.rate).toLocaleString()}</strong> revenue</span>
        <span><strong>{totals.miles.toLocaleString()}</strong> mi</span>
        {totals.miles > 0 && <span><strong>${(totals.milesRate / totals.miles).toFixed(2)}</strong> /mi avg</span>}
        <button type="button" className="lf-export" onClick={() => downloadCsv(shown, `loads-${format(now, 'yyyy-MM-dd')}.csv`)} disabled={!shown.length}>
          <Download size={14} /> Export CSV
        </button>
      </div>

      {shown.length === 0 ? (
        <div className="card empty-state" style={{ padding: 40 }}>
          <Package size={30} />
          {loads.length === 0 ? (
            <><h3>No loads yet</h3><p>Add your first load to start tracking it from pickup to paid.</p>
              <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 12 }} onClick={() => setShowModal(true)}><Plus size={14} /> Add Load</button></>
          ) : (
            <><h3>No loads match</h3><p>Try a different search or fewer filters.</p>
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }} onClick={clearAll}>Clear filters</button></>
          )}
        </div>
      ) : isMobile ? (
        /* Phone: each card opens its load */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {shown.map(load => (
            <Link key={load._id} to={`/loads/${load._id}`} state={{ from: location.search }} className="card lf-card">
              <div className="lf-card-top">
                <span className="mono">{load.loadNumber}</span>
                {isOverdue(load, now) && <span className="lf-late" title="Status needs an update"><AlertTriangle size={12} /></span>}
                <StatusBadge status={load.status} load={load} />
              </div>
              <div className="lf-card-route">{cityOf(load.pickup) || '—'} <span>→</span> {cityOf(load.delivery) || '—'}</div>
              <div className="lf-card-meta">
                <span>{whenOf(load) ? fmtWhen(whenOf(load)) : 'No date'} · {load.driver?.name || 'No driver'}</span>
                <strong>{totalOf(load) ? fmtMoney(totalOf(load)) : '—'}</strong>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        /* Desktop: click a row to open the load */
        <div className="card" style={{ padding: 0 }}>
          <div className="table-container">
            <table className="lf-table">
              <thead>
                <tr>
                  <SortHeader field="loadNumber" label="Load #" sort={sort} onSort={onSort} />
                  <SortHeader field="status" label="Status" sort={sort} onSort={onSort} />
                  <SortHeader field="when" label="Pickup" sort={sort} onSort={onSort} />
                  <SortHeader field="delivery" label="Delivery" sort={sort} onSort={onSort} />
                  <SortHeader field="driver" label="Driver" sort={sort} onSort={onSort} />
                  <SortHeader field="broker" label="Broker" sort={sort} onSort={onSort} />
                  <SortHeader field="miles" label="Miles" sort={sort} onSort={onSort} align="right" />
                  <SortHeader field="rate" label="Total" sort={sort} onSort={onSort} align="right" />
                  <SortHeader field="rpm" label="$/mi" sort={sort} onSort={onSort} align="right" />
                </tr>
              </thead>
              <tbody>
                {shown.map(load => (
                  <tr key={load._id} className="lf-row" onClick={e => { if (!e.target.closest('a')) open(load); }}>
                    <td>
                      <Link to={`/loads/${load._id}`} state={{ from: location.search }} className="mono lf-num">{load.loadNumber}</Link>
                      {load.commodity && <div className="lf-sub">{load.commodity}</div>}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <StatusBadge status={load.status} load={load} />
                        {isOverdue(load, now) && <span className="lf-late" title="Pickup or delivery time has passed: update the status"><AlertTriangle size={12} /></span>}
                      </div>
                    </td>
                    <td>
                      <div className="lf-city">{cityOf(load.pickup) || '—'}</div>
                      {load.pickup?.scheduledTime && <div className="lf-sub">{fmtWhen(load.pickup.scheduledTime)}</div>}
                    </td>
                    <td>
                      <div className="lf-city">{cityOf(load.delivery) || '—'}</div>
                      {load.delivery?.scheduledTime && <div className="lf-sub">{fmtWhen(load.delivery.scheduledTime)}</div>}
                    </td>
                    <td>
                      <div className={load.driver ? '' : 'lf-none'}>{load.driver?.name || 'Unassigned'}</div>
                      {(load.truck || load.trailer) && <div className="lf-sub">{[load.truck?.unitNumber && `Truck ${load.truck.unitNumber}`, load.trailer?.unitNumber && `Trailer ${load.trailer.unitNumber}`].filter(Boolean).join(' · ')}</div>}
                    </td>
                    <td className={load.broker ? '' : 'lf-none'}>{load.broker?.name || '—'}</td>
                    <td style={{ textAlign: 'right' }}>{load.miles ? load.miles.toLocaleString() : '—'}</td>
                    <td style={{ textAlign: 'right', color: 'var(--green)', fontWeight: 600 }} title={load.extras?.length ? `Linehaul ${fmtMoney(load.rate)} + extras ${fmtMoney(totalOf(load) - (load.rate || 0))}` : undefined}>
                      {totalOf(load) ? fmtMoney(totalOf(load)) : '—'}{load.extras?.length ? <span className="lf-extra">+</span> : null}
                    </td>
                    <td style={{ textAlign: 'right', color: 'var(--blue)' }}>{load.ratePerMile ? `$${Number(load.ratePerMile).toFixed(2)}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showModal && (
        <LoadModal load={null} startImport={showModal === 'import'} drivers={drivers} trucks={trucks} trailers={trailers} brokers={brokers}
          onClose={() => setShowModal(false)} onSaved={() => { fetchLoads(); brokersApi.getAll().then(r => setBrokers(r.data)).catch(() => {}); }} />
      )}
    </div>
  );
}
