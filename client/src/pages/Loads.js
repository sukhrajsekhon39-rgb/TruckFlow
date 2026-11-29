import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { loadsApi, driversApi, trucksApi, trailersApi, brokersApi, milesApi } from '../utils/api';
import { Plus, Search, Filter, Trash2, Eye, MapPin, Navigation, Package, ChevronUp, ChevronDown, ChevronsUpDown, Pencil, Users, Truck, Container, Building2, Check, ArrowRight } from 'lucide-react';
import { format } from 'date-fns';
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

function StatusBadge({ status }) {
  const map = { 'Pending': 'badge-pending', 'In Transit': 'badge-transit', 'Delivered': 'badge-delivered', 'Invoiced': 'badge-invoiced', 'Paid': 'badge-paid' };
  return <span className={`badge ${map[status] || ''}`}>{status}</span>;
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
function SetupChecklist({ lists }) {
  const navigate = useNavigate();
  const missing = SETUP.filter(x => !lists[x.list].length);
  if (!missing.length) return null;
  const done = SETUP.length - missing.length;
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
  return x;
}

function LoadModal({ load, onClose, onSaved, drivers, trucks, trailers, brokers }) {
  const isEdit = !!load?._id;
  const isMobile = useIsMobile();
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
        pickup: { address: form['pickup.address'], city: form['pickup.city'].trim(), state: form['pickup.state'].trim().toUpperCase(), zip: form['pickup.zip'].trim().toUpperCase(), scheduledTime: form['pickup.scheduledTime'] ? new Date(form['pickup.scheduledTime']).toISOString() : undefined },
        delivery: { address: form['delivery.address'], city: form['delivery.city'].trim(), state: form['delivery.state'].trim().toUpperCase(), zip: form['delivery.zip'].trim().toUpperCase(), scheduledTime: form['delivery.scheduledTime'] ? new Date(form['delivery.scheduledTime']).toISOString() : undefined },
      };
      if (isEdit) { await loadsApi.update(load._id, payload); toast.success('Load updated!'); }
      else { await loadsApi.create(payload); toast.success('Load created!'); }
      window.dispatchEvent(new Event(LOADS_CHANGED)); // reminders re-check the new times and status
      onSaved(); onClose();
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
          <h2 style={{ fontSize: isMobile ? 16 : 18 }}>{isEdit ? `Edit ${load.loadNumber}` : 'Add New Load'}</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose}>✕</button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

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

          {/* Row 3: Broker / Commodity / Weight */}
          <G cols="1fr 1fr 1fr" isMobile={isMobile}>
            <F label="Broker">
              {!brokers.length ? <EmptyPick label="broker" onAdd={() => goAdd('/brokers')} /> :
              <Select value={form.broker} onChange={v => set('broker', v)}>
                <option value="">Select broker</option>
                {brokers.map(b => <option key={b._id} value={b._id}>{b.name}</option>)}
              </Select>}
            </F>
            <F label="Commodity">
              <input className="form-control" maxLength={100} value={form.commodity} onChange={e => set('commodity', e.target.value)} placeholder="e.g. Auto Parts" />
            </F>
            <F label="Weight (lbs)" name="weight" error={errors.weight}>
              <input inputMode="numeric" className="form-control" value={form.weight} onChange={e => set('weight', e.target.value)} placeholder="0" />
            </F>
          </G>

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

export default function Loads() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const [loads, setLoads] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [trucks, setTrucks] = useState([]);
  const [trailers, setTrailers] = useState([]);
  const [brokers, setBrokers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editLoad, setEditLoad] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '');
  useDocumentTitle(statusFilter ? `${statusFilter} loads` : 'Loads');
  const [sortField, setSortField] = useState('delivery.scheduledTime');
  const [sortDir, setSortDir] = useState('desc');

  const fetchLoads = useCallback(async () => {
    const res = await loadsApi.getAll(statusFilter ? { status: statusFilter } : {});
    setLoads(res.data);
  }, [statusFilter]);

  useEffect(() => {
    Promise.all([
      fetchLoads(),
      driversApi.getAll().then(r => setDrivers(r.data)),
      trucksApi.getAll().then(r => setTrucks(r.data)),
      trailersApi.getAll().then(r => setTrailers(r.data)),
      brokersApi.getAll().then(r => setBrokers(r.data)),
    ]).finally(() => setLoading(false));
  }, [fetchLoads]);

  // A status changed from a reminder: refresh the list
  useEffect(() => {
    const refresh = () => { fetchLoads().catch(() => {}); };
    window.addEventListener(LOADS_CHANGED, refresh);
    return () => window.removeEventListener(LOADS_CHANGED, refresh);
  }, [fetchLoads]);

  // The phone's + menu links here with ?new=1: open the Add Load form, then tidy the URL
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    setEditLoad(null);
    setShowModal(true);
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [searchParams]);

  const handleDelete = async (id, e) => {
    e.stopPropagation();
    if (!window.confirm('Delete this load?')) return;
    await loadsApi.delete(id);
    toast.success('Load deleted');
    fetchLoads();
  };

  const handleSort = (field) => {
    if (sortField === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortField(field); setSortDir('asc'); }
  };

  // Full client-side search — matches anything
  const q = search.trim().toLowerCase();
  const filtered = loads.filter(l => {
    if (!q) return true;
    const fields = [
      l.loadNumber,
      l.status,
      l.driver?.name,
      l.truck?.unitNumber, l.truck?.make, l.truck?.model,
      l.trailer?.unitNumber, l.trailer?.type,
      l.broker?.name,
      l.commodity,
      l.pickup?.address, l.pickup?.city, l.pickup?.state, l.pickup?.zip,
      l.delivery?.address, l.delivery?.city, l.delivery?.state, l.delivery?.zip,
      l.notes,
      l.rate ? `$${l.rate}` : null,
      l.miles ? `${l.miles}` : null,
      l.ratePerMile ? `${l.ratePerMile}` : null,
      l.weight ? `${l.weight}` : null,
      l.pickup?.scheduledTime ? format(new Date(l.pickup.scheduledTime), 'MM/dd/yyyy') : null,
      l.delivery?.scheduledTime ? format(new Date(l.delivery.scheduledTime), 'MM/dd/yyyy') : null,
    ];
    return fields.some(f => f && f.toString().toLowerCase().includes(q));
  });

  // Sort
  const sorted = [...filtered].sort((a, b) => {
    let av, bv;
    if (sortField === 'delivery.scheduledTime') {
      av = a.delivery?.scheduledTime ? new Date(a.delivery.scheduledTime) : new Date(0);
      bv = b.delivery?.scheduledTime ? new Date(b.delivery.scheduledTime) : new Date(0);
    } else if (sortField === 'pickup.scheduledTime') {
      av = a.pickup?.scheduledTime ? new Date(a.pickup.scheduledTime) : new Date(0);
      bv = b.pickup?.scheduledTime ? new Date(b.pickup.scheduledTime) : new Date(0);
    } else if (sortField === 'rate') {
      av = a.rate || 0; bv = b.rate || 0;
    } else if (sortField === 'miles') {
      av = a.miles || 0; bv = b.miles || 0;
    } else if (sortField === 'ratePerMile') {
      av = a.ratePerMile || 0; bv = b.ratePerMile || 0;
    } else if (sortField === 'status') {
      const order = ['Pending','In Transit','Delivered','Invoiced','Paid'];
      av = order.indexOf(a.status); bv = order.indexOf(b.status);
    } else if (sortField === 'loadNumber') {
      av = a.loadNumber || ''; bv = b.loadNumber || '';
    } else if (sortField === 'broker') {
      av = a.broker?.name || ''; bv = b.broker?.name || '';
    } else if (sortField === 'driver') {
      av = a.driver?.name || ''; bv = b.driver?.name || '';
    } else {
      av = 0; bv = 0;
    }
    if (av < bv) return sortDir === 'asc' ? -1 : 1;
    if (av > bv) return sortDir === 'asc' ? 1 : -1;
    return 0;
  });

  // Sort icon helper
  const SortIcon = ({ field }) => {
    if (sortField !== field) return <ChevronsUpDown size={12} color="var(--text-muted)" style={{ marginLeft: 4, opacity: 0.5 }} />;
    return sortDir === 'asc'
      ? <ChevronUp size={12} color="var(--accent)" style={{ marginLeft: 4 }} />
      : <ChevronDown size={12} color="var(--accent)" style={{ marginLeft: 4 }} />;
  };

  const Th = ({ field, children, style }) => (
    <th style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap', ...style }}
      onClick={() => handleSort(field)}>
      <span style={{ display: 'inline-flex', alignItems: 'center' }}>
        {children}<SortIcon field={field} />
      </span>
    </th>
  );

  if (loading) return <div className="page-loader"><div className="spinner" /></div>;

  return (
    <div className="page-enter">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h1 className="section-title"><span className="accent">Loads</span></h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginTop: 4 }}>
            {sorted.length}{sorted.length !== loads.length ? ` of ${loads.length}` : ''} loads
          </p>
        </div>
        <button className="btn btn-primary" style={isMobile ? { width: '100%', justifyContent: 'center' } : {}} onClick={() => { setEditLoad(null); setShowModal(true); }}>
          <Plus size={16} /> Add Load
        </button>
      </div>

      <SetupChecklist lists={{ drivers, trucks, trailers, brokers }} />

      {/* Filters */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <div className="search-bar" style={{ flex: 1, minWidth: isMobile ? '100%' : 200 }}>
          <Search size={15} />
          <input className="form-control" placeholder="Search loads, drivers, cities…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Filter size={14} color="var(--text-muted)" />
          <Select style={{ minWidth: 170 }} value={statusFilter} onChange={setStatusFilter} dots={STATUS_DOTS} aria-label="Filter by status">
            <option value="">All Statuses</option>
            {STATUS_OPTIONS.map(s => <option key={s}>{s}</option>)}
          </Select>
        </div>
      </div>

      {/* Mobile: card list */}
      {isMobile ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {sorted.length === 0 ? (
            <div className="card empty-state"><Package size={28} /><h3>No loads found</h3><p>Tap Add Load to get started</p></div>
          ) : sorted.map(load => (
            <div key={load._id} className="card" style={{ padding: '14px 16px', cursor: 'pointer' }} onClick={() => navigate(`/loads/${load._id}`)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                <span className="mono" style={{ color: 'var(--accent)', fontWeight: 700, fontSize: 15 }}>{load.loadNumber}</span>
                <StatusBadge status={load.status} />
              </div>
              <div style={{ fontSize: 13, marginBottom: 4 }}>
                {load.pickup?.city || '—'}{load.pickup?.state ? `, ${load.pickup.state}` : ''}
                <span style={{ color: 'var(--text-muted)' }}> → </span>
                {load.delivery?.city || '—'}{load.delivery?.state ? `, ${load.delivery.state}` : ''}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  {load.driver?.name || 'No driver'} · {load.miles ? `${load.miles.toLocaleString()} mi` : '—'}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ color: 'var(--green)', fontWeight: 700 }}>{load.rate ? `$${load.rate.toLocaleString()}` : '—'}</span>
                  <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Edit ${load.loadNumber}`} onClick={e => { e.stopPropagation(); setEditLoad(load); setShowModal(true); }}>
                    <Pencil size={14} />
                  </button>
                  <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Delete ${load.loadNumber}`} style={{ color: 'var(--red)' }} onClick={e => handleDelete(load._id, e)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Desktop: table */
        <div className="card" style={{ padding: 0 }}>
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <Th field="loadNumber">Load #</Th>
                  <Th field="status">Status</Th>
                  <Th field="driver">Driver</Th>
                  <th>Truck / Trailer</th>
                  <Th field="pickup.scheduledTime">Pickup</Th>
                  <Th field="delivery.scheduledTime">Delivery</Th>
                  <Th field="miles">Miles</Th>
                  <Th field="rate">Rate</Th>
                  <Th field="ratePerMile">RPM</Th>
                  <Th field="broker">Broker</Th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {sorted.length === 0 ? (
                  <tr><td colSpan={11}>
                    <div className="empty-state"><Package size={32} /><h3>No loads found</h3><p>Add your first load to get started</p></div>
                  </td></tr>
                ) : sorted.map(load => (
                  <tr key={load._id} style={{ cursor: 'pointer' }}>
                    <td onClick={() => navigate(`/loads/${load._id}`)}><span className="mono" style={{ color: 'var(--accent)' }}>{load.loadNumber}</span></td>
                    <td onClick={() => navigate(`/loads/${load._id}`)}><StatusBadge status={load.status} /></td>
                    <td onClick={() => navigate(`/loads/${load._id}`)}>{load.driver?.name || '—'}</td>
                    <td onClick={() => navigate(`/loads/${load._id}`)}>
                      <div style={{ fontSize: 13 }}>{load.truck?.unitNumber || '—'}</div>
                      <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{load.trailer?.unitNumber || '—'}</div>
                    </td>
                    <td onClick={() => navigate(`/loads/${load._id}`)}>
                      <div style={{ fontSize: 13 }}>{load.pickup?.city || '—'}{load.pickup?.state ? `, ${load.pickup.state}` : ''}</div>
                      {load.pickup?.scheduledTime && <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{format(new Date(load.pickup.scheduledTime), 'MM/dd HH:mm')}</div>}
                    </td>
                    <td onClick={() => navigate(`/loads/${load._id}`)}>
                      <div style={{ fontSize: 13 }}>{load.delivery?.city || '—'}{load.delivery?.state ? `, ${load.delivery.state}` : ''}</div>
                      {load.delivery?.scheduledTime && <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{format(new Date(load.delivery.scheduledTime), 'MM/dd HH:mm')}</div>}
                    </td>
                    <td onClick={() => navigate(`/loads/${load._id}`)}>{load.miles ? load.miles.toLocaleString() : '—'}</td>
                    <td onClick={() => navigate(`/loads/${load._id}`)} style={{ color: 'var(--green)', fontWeight: 600 }}>{load.rate ? `$${load.rate.toLocaleString()}` : '—'}</td>
                    <td onClick={() => navigate(`/loads/${load._id}`)}>{load.ratePerMile ? <span style={{ color: 'var(--blue)' }}>${load.ratePerMile}/mi</span> : '—'}</td>
                    <td onClick={() => navigate(`/loads/${load._id}`)}>{load.broker?.name || '—'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button className="btn btn-ghost btn-icon btn-sm" onClick={() => navigate(`/loads/${load._id}`)}><Eye size={14} /></button>
                        <button className="btn btn-ghost btn-icon btn-sm" aria-label={`Edit ${load.loadNumber}`} onClick={e => { setEditLoad(load); setShowModal(true); e.stopPropagation(); }}><Pencil size={14} /></button>
                        <button className="btn btn-ghost btn-icon btn-sm" style={{ color: 'var(--red)' }} onClick={e => handleDelete(load._id, e)}><Trash2 size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showModal && (
        <LoadModal load={editLoad} drivers={drivers} trucks={trucks} trailers={trailers} brokers={brokers}
          onClose={() => setShowModal(false)} onSaved={fetchLoads} />
      )}
    </div>
  );
}
