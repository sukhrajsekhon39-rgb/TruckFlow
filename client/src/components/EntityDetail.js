import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { ArrowLeft, Pencil, MoreHorizontal, Trash2, AlertTriangle, ArrowRight, Phone, Mail } from 'lucide-react';
import { loadsApi } from '../utils/api';
import { totalOf } from '../utils/loadMeta';
import useDocumentTitle from '../utils/useDocumentTitle';
import EntityForm from './fleet/EntityForm';
import { statsFor, money, routeOf, ExpiryChip, StatusPill } from './fleet/fleetData';
import { useDismiss } from './popover';
import { LOADS_CHANGED } from './Reminders';
import './fleet/fleet.css';

const BADGE = { 'Pending': 'badge-pending', 'In Transit': 'badge-transit', 'Delivered': 'badge-delivered', 'Invoiced': 'badge-invoiced', 'Paid': 'badge-paid' };

function MoreMenu({ label, onDelete }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef(null);
  const menuRef = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, btnRef, menuRef, close);
  return (
    <div className="ld-more">
      <button ref={btnRef} type="button" className="btn btn-secondary btn-icon" aria-label="More actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <MoreHorizontal size={17} />
      </button>
      {open && (
        <div ref={menuRef} className="ld-menu" role="menu">
          <button type="button" role="menuitem" className="is-danger" onClick={() => { close(); onDelete(); }}>
            <Trash2 size={15} /><span><strong>Delete {label}</strong><small>Their past loads stay, without this name</small></span>
          </button>
        </div>
      )}
    </div>
  );
}

// Page for one driver, truck, trailer or broker: what they're doing, their numbers, details and loads
export default function EntityDetail({ config }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { api, path, title, singular, nameOf, loadKey, statusField, statusColors, expiries } = config;
  const [item, setItem] = useState(undefined);
  const [loads, setLoads] = useState(null);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const backTo = `${path}${location.state?.from || ''}`;
  useDocumentTitle(item ? nameOf(item) : singular);

  const fetchItem = useCallback(() => api.getById(id).then(r => setItem(r.data)).catch(() => setItem(null)), [api, id]);
  useEffect(() => {
    fetchItem();
    const getLoads = () => loadsApi.list().then(setLoads).catch(() => setLoads([]));
    getLoads();
    window.addEventListener(LOADS_CHANGED, getLoads);
    return () => window.removeEventListener(LOADS_CHANGED, getLoads);
  }, [fetchItem]);

  useEffect(() => {
    if (!confirm) return;
    const key = e => { if (e.key === 'Escape' && !deleting) setConfirm(false); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [confirm, deleting]);

  if (item === undefined || !loads) return <div className="page-loader"><div className="spinner" /></div>;
  if (!item) {
    return (
      <div className="card empty-state" style={{ padding: 40 }}>
        <h3>{singular} not found</h3><p>It may have been deleted.</p>
        <Link to={path} className="btn btn-secondary btn-sm" style={{ marginTop: 12 }}>Back to {title.toLowerCase()}</Link>
      </div>
    );
  }

  const s = statsFor(loads, loadKey, item._id);
  const isBroker = config.key === 'brokers';
  const details = config.details(item).filter(([, v]) => v);
  const remove = async () => {
    setDeleting(true);
    try {
      await api.delete(item._id);
      window.dispatchEvent(new Event(LOADS_CHANGED));
      toast.success(`${nameOf(item)} deleted`);
      navigate(backTo, { replace: true });
    } catch (err) {
      toast.error(err.response?.data?.error || 'Couldn’t delete. Try again.');
      setDeleting(false);
    }
  };

  const tiles = isBroker
    ? [['Revenue', s.revenue ? money(s.revenue) : '—', s.count ? `${s.count} load${s.count === 1 ? '' : 's'}` : null], ['Avg $/mi', s.rpm ? `$${s.rpm.toFixed(2)}` : '—'],
       ['Pays in', s.daysToPay != null ? `${s.daysToPay} days` : '—', s.daysToPay != null ? `average of ${s.paidCount} · terms Net ${item.paymentTerms || 30}` : `Terms Net ${item.paymentTerms || 30}`],
       ['Owed to you', s.unpaid ? money(s.unpaid) : '—', s.overdueCount ? `${s.overdueCount} past terms` : null]]
    : [['Loads · 30 days', s.count30 || '—', s.count ? `${s.count} all time` : null], ['Revenue · 30 days', s.revenue30 ? money(s.revenue30) : '—', s.revenue ? `${money(s.revenue)} all time` : null],
       ['Miles · 30 days', s.miles30 ? s.miles30.toLocaleString() : '—'], ['Avg $/mi', s.rpm ? `$${s.rpm.toFixed(2)}` : '—']];

  return (
    <div className="page-enter">
      {/* Header */}
      <div className="fl-head">
        <Link className="btn btn-ghost btn-icon" to={backTo} aria-label={`Back to ${title.toLowerCase()}`} title={`Back to ${title.toLowerCase()}`}><ArrowLeft size={18} /></Link>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="serif fl-title">{nameOf(item)}</h1>
            {statusField && <StatusPill status={item[statusField]} colors={statusColors} />}
          </div>
          <p className="fl-head-sub">{config.cardLine(item, s) || singular}{s.last ? ` · Last load ${format(s.last, 'MMM d')}` : ''}</p>
        </div>
        <div className="fl-actions">
          {item.phone && <a className="btn btn-secondary" href={`tel:${item.phone}`}><Phone size={15} /> Call</a>}
          {item.email && <a className="btn btn-secondary" href={`mailto:${item.email}`}><Mail size={15} /> Email</a>}
          <button type="button" className="btn btn-primary" onClick={() => setEditing(true)}><Pencil size={15} /> Edit</button>
          <MoreMenu label={singular.toLowerCase()} onDelete={() => setConfirm(true)} />
        </div>
      </div>

      {/* Numbers */}
      <div className="fl-tiles">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="stat-card fl-tile">
            <div className="stat-label">{label}</div>
            <div className="fl-tile-value">{value}</div>
            {sub && <div className="fl-tile-sub">{sub}</div>}
          </div>
        ))}
      </div>

      <div className="fl-grid">
        <div className="fl-col">
          {/* Right now (people and equipment) */}
          {!isBroker && (
            <section className="card">
              <h2 className="fl-card-title">Right now</h2>
              {s.current ? (
                <Link to={`/loads/${s.current._id}`} className="fl-current">
                  <span className={`badge ${BADGE[s.current.status]}`}>{s.current.status === 'In Transit' ? 'On the road' : 'Next up'}</span>
                  <strong><span className="mono">{s.current.loadNumber}</span> · {routeOf(s.current)}</strong>
                  <small>
                    {s.current.status === 'In Transit'
                      ? (s.current.delivery?.scheduledTime ? `Delivering ${format(new Date(s.current.delivery.scheduledTime), 'EEE, MMM d · h:mm a')}` : 'Delivery time not set')
                      : `Pickup ${format(new Date(s.current.pickup.scheduledTime), 'EEE, MMM d · h:mm a')}`}
                  </small>
                  <ArrowRight size={15} className="fl-current-go" />
                </Link>
              ) : (
                <p className="fl-empty">Available. No load in transit or coming up.</p>
              )}
            </section>
          )}

          {/* Money waiting (brokers) */}
          {isBroker && (
            <section className="card">
              <h2 className="fl-card-title">Waiting on payment</h2>
              {s.unpaidCount ? (
                <ul className="fl-loads">
                  {s.loads.filter(l => l.status === 'Invoiced').map(l => (
                    <li key={l._id}><Link to={`/loads/${l._id}`}>
                      <span className="mono">{l.loadNumber}</span><span className="fl-loads-route">{routeOf(l)}</span>
                      <span className="fl-loads-when">{l.invoiceDate ? `Invoiced ${format(new Date(l.invoiceDate), 'MMM d')}` : ''}</span>
                      <strong>{money(totalOf(l))}</strong>
                    </Link></li>
                  ))}
                </ul>
              ) : <p className="fl-empty">Nothing owed right now.</p>}
              <p className="fl-note">Invoices are due {item.paymentTerms || 30} days after they’re sent.</p>
            </section>
          )}

          {/* Recent loads */}
          <section className="card">
            <div className="fl-card-head">
              <h2 className="fl-card-title">Loads</h2>
              {s.count > 0 && <Link to={config.loadsLink(item)} className="snap-link">See all {s.count} in Loads <ArrowRight size={13} /></Link>}
            </div>
            {s.count === 0 ? (
              <p className="fl-empty">No loads yet. Pick this {singular.toLowerCase()} on a load and it shows up here.</p>
            ) : (
              <ul className="fl-loads">
                {s.loads.slice(0, 8).map(l => (
                  <li key={l._id}><Link to={`/loads/${l._id}`}>
                    <span className="mono">{l.loadNumber}</span>
                    <span className="fl-loads-route">{routeOf(l)}</span>
                    <span className="fl-loads-when">{l.pickup?.scheduledTime ? format(new Date(l.pickup.scheduledTime), 'MMM d') : ''}</span>
                    <span className={`badge ${BADGE[l.status]}`}>{l.status}</span>
                    <strong>{totalOf(l) ? money(totalOf(l)) : '—'}</strong>
                  </Link></li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="fl-col">
          {/* Renewals */}
          {expiries.length > 0 && (
            <section className="card">
              <h2 className="fl-card-title">Renewals</h2>
              <dl className="fl-dl">
                {expiries.map(e => (
                  <div key={e.key}><dt>{e.label}</dt><dd><ExpiryChip date={item[e.key]} label={e.label} /></dd></div>
                ))}
              </dl>
              {expiries.some(e => !item[e.key]) && <p className="fl-note">Add the missing dates with Edit so you’re warned before they lapse.</p>}
            </section>
          )}

          {/* Details */}
          <section className="card">
            <h2 className="fl-card-title">Details</h2>
            {details.length ? (
              <dl className="fl-dl">
                {details.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
            ) : <p className="fl-empty">No details yet.</p>}
            {item.notes && <><h3 className="fl-sub-title">Notes</h3><p className="fl-notes">{item.notes}</p></>}
          </section>
        </div>
      </div>

      {editing && (
        <EntityForm config={config} item={item} onClose={() => setEditing(false)}
          onSaved={saved => { setEditing(false); setItem(saved); window.dispatchEvent(new Event(LOADS_CHANGED)); }} />
      )}

      {confirm && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && !deleting && setConfirm(false)}>
          <div className="modal ld-confirm" role="alertdialog" aria-modal="true" aria-labelledby="fl-del-title">
            <div className="modal-body" style={{ display: 'flex', gap: 14 }}>
              <span className="ld-confirm-icon"><AlertTriangle size={18} /></span>
              <div>
                <h2 id="fl-del-title" style={{ fontSize: 18, margin: '2px 0 6px' }}>Delete {nameOf(item)}?</h2>
                <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.55 }}>
                  {s.count
                    ? `${s.count} load${s.count === 1 ? '' : 's'} use${s.count === 1 ? 's' : ''} this ${singular.toLowerCase()}. They’ll stay, but will no longer show who it was.`
                    : `This can’t be undone.`}
                  {s.current?.status === 'In Transit' && ` ${s.current.loadNumber} is on the road right now.`}
                </p>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setConfirm(false)} disabled={deleting} autoFocus>Cancel</button>
              <button type="button" className="btn btn-danger" onClick={remove} disabled={deleting}>
                {deleting ? <div className="spinner" /> : <Trash2 size={15} />} Delete {singular.toLowerCase()}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
