import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { format, isSameDay } from 'date-fns';
import {
  ArrowLeft, FileText, Upload, Trash2, Download, Receipt, Eye, Pencil, MoreHorizontal, Copy, AlertTriangle,
  Check, Clock, MapPin, Flag, Truck, Undo2, Mail, Send, Files, CircleDollarSign, Timer, ChevronRight,
} from 'lucide-react';
import api, { loadsApi, invoicesApi, apiError, loadsChanged, driversApi, trucksApi, trailersApi, brokersApi } from '../utils/api';
import { useAuth } from '../auth/AuthContext';
import PdfViewerModal from '../components/PdfViewerModal';
import { LOADS_CHANGED } from '../components/Reminders';
import Select, { STATUS_DOTS } from '../components/Select';
import DateTimePicker from '../components/DateTimePicker';
import useDocumentTitle from '../utils/useDocumentTitle';
import { LoadModal } from './Loads';
import { useDismiss } from '../components/popover';
import {
  STAGES, STAGE_INFO, stageOf, nextStage, stepTime, timing, dwell, detentionFor, fmtDur, totalOf, money,
} from '../utils/loadMeta';
import './load-detail.css';

const STATUSES = ['Pending', 'In Transit', 'Delivered', 'Invoiced', 'Paid'];
const BADGE = { 'Pending': 'badge-pending', 'In Transit': 'badge-transit', 'Delivered': 'badge-delivered', 'Invoiced': 'badge-invoiced', 'Paid': 'badge-paid' };
const DOC_TYPES = ['BOL', 'Ratecon', 'Lumper Receipt', 'Detention', 'Other'];
const DOC_LABEL = { 'BOL': 'BOL / POD', 'Ratecon': 'Rate confirmation', 'Lumper Receipt': 'Lumper receipt', 'Detention': 'Detention proof', 'Other': 'Other' };
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const DAY = 864e5;

// Fetch a protected file (PDF/image). The session cookie is sent automatically.
async function fetchBlob(url, method = 'GET', body = null) {
  try {
    const res = await api.request({ url: url.replace(/^\/api/, ''), method, data: body || undefined, responseType: 'blob' });
    return { blob: res.data, headers: res.headers };
  } catch (err) {
    let msg = err.response ? `Request failed (${err.response.status})` : 'Can’t reach TruckFlow. Check your connection.';
    try { msg = JSON.parse(await err.response.data.text()).error || msg; } catch {}
    throw new Error(msg);
  }
}
async function blobDownload(url, filename, method = 'GET', body = null) {
  const { blob, headers } = await fetchBlob(url, method, body);
  const a = document.createElement('a');
  a.href = window.URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => window.URL.revokeObjectURL(a.href), 1000);
  return headers;
}

// Guess what a file is from its name, so uploading usually needs one click
function guessType(name = '') {
  const n = name.toLowerCase();
  if (/\b(bol|pod|bill.?of.?lading|proof.?of.?delivery|signed)\b/.test(n)) return 'BOL';
  if (/(rate.?con|ratecon|rate.?confirm|confirmation|\brc\b)/.test(n)) return 'Ratecon';
  if (/lumper/.test(n)) return 'Lumper Receipt';
  if (/detention|layover/.test(n)) return 'Detention';
  return 'BOL';
}

const fmtWhen = (d, ref) => (d ? format(new Date(d), isSameDay(new Date(d), ref ? new Date(ref) : new Date()) ? 'h:mm a' : 'EEE, MMM d · h:mm a') : '');

// ── Small pieces ──

function MoreMenu({ onDuplicate, onDelete }) {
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
          <button type="button" role="menuitem" onClick={() => { close(); onDuplicate(); }}>
            <Copy size={15} /><span><strong>Duplicate load</strong><small>Same route, people and rate. New dates.</small></span>
          </button>
          <div className="ld-menu-sep" />
          <button type="button" role="menuitem" className="is-danger" onClick={() => { close(); onDelete(); }}>
            <Trash2 size={15} /><span><strong>Delete load</strong><small>Removes it and its documents</small></span>
          </button>
        </div>
      )}
    </div>
  );
}

function Confirm({ title, body, action, danger, busy, onCancel, onConfirm }) {
  useEffect(() => {
    const key = e => { if (e.key === 'Escape' && !busy) onCancel(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onCancel, busy]);
  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && !busy && onCancel()}>
      <div className="modal ld-confirm" role="alertdialog" aria-modal="true" aria-labelledby="ld-c-title">
        <div className="modal-body" style={{ display: 'flex', gap: 14 }}>
          <span className="ld-confirm-icon"><AlertTriangle size={18} /></span>
          <div>
            <h2 id="ld-c-title" style={{ fontSize: 18, margin: '2px 0 6px' }}>{title}</h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 14, lineHeight: 1.55 }}>{body}</p>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy} autoFocus>Cancel</button>
          <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>
            {busy ? <div className="spinner" /> : danger ? <Trash2 size={15} /> : null} {action}
          </button>
        </div>
      </div>
    </div>
  );
}

function DocTypeModal({ file, onConfirm, onCancel }) {
  const [docType, setDocType] = useState(() => guessType(file?.name));
  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onCancel()}>
      <div className="modal" style={{ maxWidth: 420 }}>
        <div className="modal-header">
          <h2 style={{ fontSize: 16 }}>What is this document?</h2>
          <button className="btn btn-ghost btn-icon" onClick={onCancel} aria-label="Close">✕</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p className="ld-muted" style={{ margin: '0 0 6px' }}><FileText size={13} style={{ verticalAlign: '-2px' }} /> {file?.name}</p>
          {DOC_TYPES.map(type => (
            <button key={type} type="button" className={`ld-type${docType === type ? ' is-on' : ''}`} onClick={() => setDocType(type)} aria-pressed={docType === type}>
              {DOC_LABEL[type]}{docType === type && <Check size={15} />}
            </button>
          ))}
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button className="btn btn-primary" onClick={() => onConfirm(docType)}><Upload size={15} /> Upload as {DOC_LABEL[docType]}</button>
        </div>
      </div>
    </div>
  );
}

// ── Trip progress: Booked → At shipper → Loaded → At receiver → Delivered ──
function TripProgress({ load, onStep, onEditTime, onUndo, busy, company }) {
  const current = stageOf(load);
  const next = nextStage(load);
  const ci = STAGES.indexOf(current);
  const [earlier, setEarlier] = useState(false);
  const [when, setWhen] = useState('');
  const [editing, setEditing] = useState(null);   // stage whose time is being edited
  const [editVal, setEditVal] = useState('');
  useEffect(() => { setEarlier(false); setEditing(null); }, [current]);

  const stopFor = st => (st === 'At pickup' || st === 'En route' ? load.pickup : load.delivery);
  const appointmentFor = st => (st === 'At pickup' ? load.pickup?.scheduledTime : st === 'At delivery' ? load.delivery?.scheduledTime : null);
  const done = st => STAGES.indexOf(st) <= ci;
  const finished = ['Delivered', 'Invoiced', 'Paid'].includes(load.status) && current === 'Delivered';

  return (
    <section className="card ld-card">
      <div className="ld-card-head">
        <h2>Trip</h2>
        {ci > 0 && !['Invoiced', 'Paid'].includes(load.status) && (
          <button type="button" className="ld-link" onClick={onUndo} disabled={busy}><Undo2 size={13} /> Undo last step</button>
        )}
      </div>
      <ol className="ld-steps">
        {STAGES.map((st, i) => {
          const t = stepTime(load, st);
          const isDone = done(st);
          const isNext = st === next;
          const appt = appointmentFor(st);
          const on = appt && t ? timing(appt, t) : null;
          // Time spent at the stop, shown on the "left" step
          const leftStop = st === 'En route' ? load.pickup : st === 'Delivered' ? load.delivery : null;
          const minutes = leftStop ? dwell(leftStop) : null;
          const free = (company?.invoice?.freeTimeHours ?? 2) * 60;
          return (
            <li key={st} className={`ld-step${isDone ? ' is-done' : ''}${isNext ? ' is-next' : ''}${st === current ? ' is-current' : ''}`}>
              <span className="ld-step-dot">{isDone && i > 0 ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
              <div className="ld-step-body">
                <div className="ld-step-title">{i === 0 ? 'Booked' : STAGE_INFO[st].done}</div>
                {i > 0 && t && (
                  editing === st ? (
                    <div className="ld-step-edit">
                      <DateTimePicker value={editVal} onChange={setEditVal} clearable={false} compact />
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => { onEditTime(st, editVal); setEditing(null); }}>Save</button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                    </div>
                  ) : (
                    <button type="button" className="ld-step-time" onClick={() => { setEditing(st); setEditVal(format(t, "yyyy-MM-dd'T'HH:mm")); }} title="Change this time">
                      {format(t, 'EEE, MMM d · h:mm a')} <Pencil size={11} />
                    </button>
                  )
                )}
                {on && <span className={`ld-chip ${on.onTime ? 'is-ok' : 'is-late'}`}>{on.onTime ? <Check size={11} /> : <AlertTriangle size={11} />}{on.label}</span>}
                {minutes != null && minutes > 0 && (
                  <span className={`ld-chip ${minutes > free ? 'is-warn' : ''}`}><Timer size={11} />{fmtDur(minutes)} at {st === 'En route' ? 'shipper' : 'receiver'}{minutes > free ? ` · ${fmtDur(minutes - free)} past free time` : ''}</span>
                )}
                {i === 0 && <span className="ld-step-sub">{load.pickup?.scheduledTime ? `Pickup appointment ${fmtWhen(load.pickup.scheduledTime)}` : 'No pickup appointment set'}</span>}
                {isNext && !busy && (
                  <div className="ld-step-act">
                    {!earlier ? (
                      <>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => onStep(next)}>
                          <Check size={14} /> {STAGE_INFO[next].action} now
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEarlier(true); setWhen(format(new Date(), "yyyy-MM-dd'T'HH:mm")); }}>Earlier…</button>
                      </>
                    ) : (
                      <>
                        <DateTimePicker value={when} onChange={setWhen} clearable={false} compact />
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => onStep(next, when)}>Save</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEarlier(false)}>Cancel</button>
                      </>
                    )}
                    {appointmentFor(next) && <span className="ld-step-sub">Appointment {fmtWhen(appointmentFor(next))} · on time until {format(new Date(+new Date(appointmentFor(next)) + 2 * 3600e3), 'h:mm a')}</span>}
                  </div>
                )}
                {isNext && busy && <div className="spinner" style={{ marginTop: 8 }} />}
                {!isDone && !isNext && <span className="ld-step-sub">{appointmentFor(st) ? `Appointment ${fmtWhen(appointmentFor(st))}` : ''}</span>}
              </div>
            </li>
          );
        })}
      </ol>
      {finished && <p className="ld-note"><Check size={13} /> Trip complete.</p>}
    </section>
  );
}

// ── Invoice: download the invoice, the packet, or email the packet ──
function InvoiceModal({ load, company, onClose, onDone }) {
  const factored = (load.factored ?? company?.factoring?.enabled) && !!company?.factoring?.name;
  const defaultTo = factored ? company.factoring.email : load.broker?.email;
  const [to, setTo] = useState(defaultTo || '');
  const [cc, setCc] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [emailOk, setEmailOk] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { invoicesApi.emailStatus().then(r => setEmailOk(r.data.configured)).catch(() => setEmailOk(false)); }, []);
  useEffect(() => {
    const key = e => { if (e.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose, busy]);

  const docs = load.documents || [];
  const has = t => docs.some(d => d.type === t);
  const missing = [!has('BOL') && 'BOL / POD', !has('Ratecon') && 'rate confirmation'].filter(Boolean);
  const noCompany = !company?.address && !company?.mc;

  const download = async kind => {
    setBusy(kind); setError('');
    try {
      const url = kind === 'packet' ? `/api/invoices/packet/${load._id}` : `/api/invoices/generate/${load._id}`;
      const headers = await blobDownload(url, `${kind === 'packet' ? 'invoice-packet' : 'invoice'}-${load.loadNumber}.pdf`, 'POST', { timeZone: tz() });
      const skipped = headers?.['x-skipped-documents'];
      toast.success(kind === 'packet' ? 'Invoice packet downloaded' : 'Invoice downloaded');
      if (skipped) toast(`Not included (not a PDF or JPG/PNG): ${decodeURIComponent(skipped)}`);
      loadsChanged(); // the server marked it Invoiced: every page asks again
      onDone();
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const send = async e => {
    e.preventDefault();
    setBusy('send'); setError('');
    try {
      const { data } = await invoicesApi.send(load._id, { to, cc, message });
      toast.success(`Invoice sent to ${data.sentTo.join(', ')}`);
      window.dispatchEvent(new Event(LOADS_CHANGED));
      onDone();
    } catch (err) { setError(apiError(err)); } finally { setBusy(''); }
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal ld-inv" role="dialog" aria-modal="true" aria-labelledby="ld-inv-title">
        <div className="modal-header">
          <h2 id="ld-inv-title" style={{ fontSize: 18 }}>Invoice {load.loadNumber}</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close" disabled={!!busy}>✕</button>
        </div>
        <div className="modal-body">
          <div className="ld-inv-sum">
            <div><span>Total</span><strong>{money(totalOf(load))}</strong></div>
            <div><span>Bill to</span><strong>{load.broker?.name || 'No broker'}</strong></div>
            <div><span>Payment</span><strong>{factored ? `Factored · ${company.factoring.name}` : 'Paid to you directly'}</strong></div>
          </div>
          {(missing.length > 0 || noCompany || !load.broker) && (
            <div className="ld-warn">
              <AlertTriangle size={15} />
              <span>
                {!load.broker && <>No broker is set on this load. <br /></>}
                {missing.length > 0 && <>Missing {missing.join(' and ')}: most brokers and factors won’t pay without {missing.length > 1 ? 'them' : 'it'}. <br /></>}
                {noCompany && <>Your invoice will only show your company name. <Link to="/settings">Add your address and MC number</Link>.</>}
              </span>
            </div>
          )}

          <div className="ld-inv-opts">
            <button type="button" className="ld-inv-opt" onClick={() => download('packet')} disabled={!!busy}>
              <span className="ld-inv-ic"><Files size={17} /></span>
              <span><strong>Download invoice packet</strong><small>Invoice, rate confirmation, BOL and receipts in one PDF</small></span>
              {busy === 'packet' ? <div className="spinner" /> : <Download size={15} />}
            </button>
            <button type="button" className="ld-inv-opt" onClick={() => download('invoice')} disabled={!!busy}>
              <span className="ld-inv-ic"><Receipt size={17} /></span>
              <span><strong>Download invoice only</strong><small>Just the invoice PDF</small></span>
              {busy === 'invoice' ? <div className="spinner" /> : <Download size={15} />}
            </button>
          </div>

          <form className="ld-inv-mail" onSubmit={send}>
            <div className="ld-inv-mail-head"><Mail size={15} /> <strong>Email the packet</strong>{factored && <small>to {company.factoring.name}</small>}</div>
            {emailOk === false ? (
              <p className="ld-muted" style={{ margin: 0 }}>Email isn’t set up on the server yet, so TruckFlow can’t send it for you. Download the packet and attach it to your own email for now.</p>
            ) : (
              <>
                <label className="form-group"><span className="form-label">To</span>
                  <input className="form-control" value={to} onChange={e => setTo(e.target.value)} placeholder={factored ? 'factoring@company.com' : 'billing@broker.com'} required />
                </label>
                <label className="form-group"><span className="form-label">Cc (optional)</span>
                  <input className="form-control" value={cc} onChange={e => setCc(e.target.value)} placeholder="you@company.com" />
                </label>
                <label className="form-group"><span className="form-label">Message (optional)</span>
                  <textarea className="form-control" rows={2} maxLength={2000} value={message} onChange={e => setMessage(e.target.value)} placeholder="Hi, please find the invoice and paperwork attached." />
                </label>
                <button type="submit" className="btn btn-primary" disabled={!!busy || !to.trim()}>
                  {busy === 'send' ? <div className="spinner" /> : <Send size={15} />} Send invoice
                </button>
                {load.invoiceSentAt && <small className="ld-muted">Last sent {format(new Date(load.invoiceSentAt), 'MMM d, h:mm a')} to {load.invoiceSentTo}</small>}
              </>
            )}
          </form>
          {error && <div className="field-error" role="alert" style={{ marginTop: 10 }}>{error}</div>}
        </div>
      </div>
    </div>
  );
}

export default function LoadDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { company } = useAuth();
  const [load, setLoad] = useState(null);
  const [loading, setLoading] = useState(true);
  const route = [load?.pickup?.city, load?.delivery?.city].filter(Boolean).join(' → ');
  useDocumentTitle(load ? [load.loadNumber, route].filter(Boolean).join(' · ') : 'Load');
  const [uploading, setUploading] = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [viewerDoc, setViewerDoc] = useState(null);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [editor, setEditor] = useState(null);
  const [lists, setLists] = useState(null);
  const [confirm, setConfirm] = useState(null);       // 'delete' | { doc }
  const [busy, setBusy] = useState(false);
  const backTo = `/loads${location.state?.from || ''}`;

  const fetchLoad = useCallback(async () => { const res = await loadsApi.getById(id); setLoad(res.data); }, [id]);
  useEffect(() => { fetchLoad().catch(() => setLoad(null)).finally(() => setLoading(false)); }, [fetchLoad]);
  useEffect(() => {
    const refresh = () => { loadsApi.getById(id).then(r => setLoad(r.data)).catch(() => {}); };
    window.addEventListener(LOADS_CHANGED, refresh);
    return () => window.removeEventListener(LOADS_CHANGED, refresh);
  }, [id]);

  const openEditor = async mode => {
    if (!lists) {
      try {
        const [d, t, tr, b] = await Promise.all([driversApi.getAll(), trucksApi.getAll(), trailersApi.getAll(), brokersApi.getAll()]);
        setLists({ drivers: d.data, trucks: t.data, trailers: tr.data, brokers: b.data });
      } catch { toast.error('Couldn’t open the form. Try again.'); return; }
    }
    setEditor({ mode });
  };
  const duplicateOf = l => ({
    ...l, _id: undefined, loadNumber: '', brokerRef: '', status: 'Pending', stage: 'Booked', documents: [], invoiceGenerated: false, invoiceDate: undefined,
    invoiceSentAt: undefined, paidAt: undefined,
    pickup: { ...l.pickup, scheduledTime: null, actualTime: null, departedAt: null },
    delivery: { ...l.delivery, scheduledTime: null, actualTime: null, departedAt: null },
    extras: (l.extras || []).filter(x => !['Detention', 'Lumper', 'Layover'].includes(x.type)),
  });

  // ── Trip actions ──
  const progress = async (data, okMsg) => {
    setBusy(true);
    try {
      const { data: saved } = await loadsApi.progress(id, data);
      setLoad(saved);
      window.dispatchEvent(new Event(LOADS_CHANGED));
      if (okMsg) toast.success(okMsg);
    } catch (err) { toast.error(apiError(err)); } finally { setBusy(false); }
  };
  const onStep = (stage, at) => progress({ stage, at: at ? new Date(at).toISOString() : undefined }, STAGE_INFO[stage].done);
  const FIELD = { 'At pickup': 'pickupArrived', 'En route': 'pickupDeparted', 'At delivery': 'deliveryArrived', 'Delivered': 'deliveryDeparted' };
  const onEditTime = (stage, val) => progress({ times: { [FIELD[stage]]: new Date(val).toISOString() } }, 'Time updated');
  const onUndo = () => {
    const cur = stageOf(load);
    const i = STAGES.indexOf(cur);
    if (i <= 0) return;
    const prev = STAGES[i - 1];
    progress({
      times: { [FIELD[cur]]: null }, stage: prev,
      status: prev === 'Booked' ? 'Pending' : (['Delivered'].includes(load.status) ? 'In Transit' : load.status),
    }, `Back to “${prev === 'Booked' ? 'Booked' : STAGE_INFO[prev].done}”`);
  };

  const setStatus = async status => {
    try {
      const { data } = await loadsApi.update(id, { status });
      setLoad(data);
      toast.success(status === 'Paid' ? 'Marked paid' : `Status: ${status}`);
      window.dispatchEvent(new Event(LOADS_CHANGED));
    } catch (err) { toast.error(apiError(err)); }
  };

  // Detention waiting to be billed (a stop over free time, with no detention charge yet)
  const hasDetention = (load?.extras || []).some(x => x.type === 'Detention');
  const det = load && !hasDetention ? [['shipper', detentionFor(load.pickup, company?.invoice)], ['receiver', detentionFor(load.delivery, company?.invoice)]].filter(([, d]) => d) : [];
  const addDetention = async () => {
    const extras = [...(load.extras || []), ...det.map(([where, d]) => ({ type: 'Detention', amount: d.amount, note: `${fmtDur(d.billable)} past free time at ${where} (${fmtDur(d.minutes)} total)` }))];
    try {
      const { data } = await loadsApi.update(id, { extras: extras.map(({ type, amount, note }) => ({ type, amount, note })) });
      setLoad(data);
      toast.success('Detention added to the invoice');
      window.dispatchEvent(new Event(LOADS_CHANGED));
    } catch (err) { toast.error(apiError(err)); }
  };

  // ── Documents ──
  const pickFile = file => { if (file) setPendingFile(file); };
  const upload = async docType => {
    const file = pendingFile;
    setPendingFile(null);
    setUploading(true);
    const fd = new FormData();
    fd.append('document', file);
    fd.append('type', docType);
    try {
      await loadsApi.uploadDoc(id, fd);
      toast.success(`${DOC_LABEL[docType]} uploaded`);
      fetchLoad();
    } catch (err) { toast.error(apiError(err, 'Upload failed')); } finally { setUploading(false); }
  };
  const download = async doc => {
    try { await blobDownload(`/api/loads/${id}/documents/${doc._id}/download`, doc.name); }
    catch (e) { toast.error(e.message || 'Couldn’t download the document'); }
  };
  const preview = async doc => {
    try {
      const { blob } = await fetchBlob(`/api/loads/${id}/documents/${doc._id}/preview`);
      setViewerDoc({ url: URL.createObjectURL(blob), filename: doc.name, docId: doc._id });
    } catch (e) { toast.error(e.message || 'Couldn’t open the document'); }
  };
  const closePreview = () => { if (viewerDoc?.url?.startsWith('blob:')) URL.revokeObjectURL(viewerDoc.url); setViewerDoc(null); };
  const deleteDoc = async doc => {
    setBusy(true);
    try { await loadsApi.deleteDoc(id, doc._id); toast.success('Document deleted'); setConfirm(null); fetchLoad(); }
    catch (err) { toast.error(apiError(err)); } finally { setBusy(false); }
  };
  const deleteLoad = async () => {
    setBusy(true);
    try {
      await loadsApi.delete(id);
      window.dispatchEvent(new Event(LOADS_CHANGED));
      toast.success(`Load ${load.loadNumber} deleted`);
      navigate(backTo, { replace: true });
    } catch (err) { toast.error(apiError(err, 'Couldn’t delete the load')); setBusy(false); }
  };

  if (loading) return <div className="page-loader"><div className="spinner" /></div>;
  if (!load) {
    return (
      <div className="card empty-state" style={{ padding: 40 }}>
        <h3>Load not found</h3><p>It may have been deleted.</p>
        <Link to="/loads" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }}>Back to loads</Link>
      </div>
    );
  }

  const stage = stageOf(load);
  const docs = load.documents || [];
  const has = t => docs.some(d => d.type === t);
  const total = totalOf(load);
  const extras = (load.extras || []).filter(x => x.amount > 0);
  const factored = (load.factored ?? company?.factoring?.enabled) && !!company?.factoring?.name;
  const fee = factored && company.factoring.feePct ? total * (company.factoring.feePct / 100) : null;
  const terms = load.broker?.paymentTerms ?? company?.invoice?.terms ?? 30;
  const due = load.invoiceDate ? new Date(+new Date(load.invoiceDate) + terms * DAY) : null;
  const overdue = due && load.status === 'Invoiced' && Date.now() > +due;
  const stopLine = s => [s?.address, s?.city, s?.state, s?.zip].filter(Boolean).join(', ');

  return (
    <div
      className="page-enter ld"
      onDragOver={e => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={e => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files?.[0]); }}
    >
      {/* Header */}
      <div className="ld-head">
        <Link className="btn btn-ghost btn-icon" to={backTo} aria-label="Back to loads" title="Back to loads"><ArrowLeft size={18} /></Link>
        <div className="ld-head-main">
          <div className="ld-head-row">
            <h1 className="serif ld-title">Load <span>{load.loadNumber}</span></h1>
            <span className={`badge ${BADGE[load.status] || ''}`}>{load.status}{load.status === 'In Transit' ? ` · ${STAGE_INFO[stage].short}` : ''}</span>
            {overdue && <span className="ld-chip is-late"><AlertTriangle size={11} /> Payment overdue</span>}
          </div>
          <p className="ld-sub">
            {[load.brokerRef && <span key="r">Broker ref <span className="mono">{load.brokerRef}</span></span>, route && <span key="rt">{route}</span>, <span key="c">Added {format(new Date(load.createdAt), 'MMM d, yyyy')}</span>]
              .filter(Boolean).reduce((a, el, i) => (i ? [...a, <span key={`s${i}`} className="ld-dot">·</span>, el] : [el]), [])}
          </p>
        </div>
        <div className="ld-actions">
          <Select compact value={load.status} onChange={setStatus} dots={STATUS_DOTS} aria-label="Status" style={{ minWidth: 150 }}>
            {STATUSES.map(s => <option key={s}>{s}</option>)}
          </Select>
          <button type="button" className="btn btn-primary" onClick={() => setInvoiceOpen(true)}><Receipt size={15} /> Invoice</button>
          <button type="button" className="btn btn-secondary" onClick={() => openEditor('edit')}><Pencil size={15} /> Edit</button>
          <MoreMenu onDuplicate={() => openEditor('duplicate')} onDelete={() => setConfirm('delete')} />
        </div>
      </div>

      {/* Detention waiting to be billed */}
      {det.length > 0 && (
        <div className="ld-banner">
          <Timer size={18} />
          <span>
            <strong>Detention: {det.map(([where, d]) => `${fmtDur(d.billable)} past free time at the ${where}`).join(' and ')}.</strong>
            <small>{company?.invoice?.detentionRate ? `At ${money(company.invoice.detentionRate)}/hour after ${company.invoice.freeTimeHours ?? 2} hours free, that’s ${money(det.reduce((s, [, d]) => s + d.amount, 0))}.` : <>Set your detention rate in <Link to="/settings">Settings</Link> to price it automatically.</>}</small>
          </span>
          {company?.invoice?.detentionRate ? <button type="button" className="btn btn-primary btn-sm" onClick={addDetention}><CircleDollarSign size={14} /> Add to invoice</button>
            : <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditor('edit')}>Add by hand</button>}
        </div>
      )}

      <div className="ld-grid">
        <div className="ld-col">
          <TripProgress load={load} company={company} onStep={onStep} onEditTime={onEditTime} onUndo={onUndo} busy={busy} />

          {/* Route */}
          <section className="card ld-card">
            <div className="ld-card-head"><h2>Route</h2>{load.miles ? <span className="ld-muted">{Number(load.miles).toLocaleString()} mi</span> : null}</div>
            <ol className="ld-route">
              {[['Pickup', load.pickup, MapPin, load.pickup?.actualTime], ['Delivery', load.delivery, Flag, load.delivery?.actualTime]].map(([kind, s, Icon, arrived]) => {
                const on = timing(s?.scheduledTime, arrived);
                return (
                  <li key={kind}>
                    <span className="ld-route-ic"><Icon size={14} /></span>
                    <div>
                      <span className="ld-label">{kind}</span>
                      <strong>{stopLine(s) || '—'}</strong>
                      <small>{s?.scheduledTime ? `Appointment ${format(new Date(s.scheduledTime), 'EEE, MMM d · h:mm a')}` : 'No appointment set'}</small>
                      {arrived && <small>Arrived {fmtWhen(arrived, s?.scheduledTime)}{on ? ` · ${on.onTime ? 'on time' : on.label.toLowerCase()}` : ''}</small>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>

          {/* Details */}
          <section className="card ld-card">
            <div className="ld-card-head"><h2>Details</h2></div>
            <dl className="ld-dl">
              {[
                ['Driver', load.driver ? <Link to={`/drivers/${load.driver._id}`}>{load.driver.name}</Link> : null],
                ['Truck', load.truck ? <Link to={`/trucks/${load.truck._id}`}>{[load.truck.unitNumber, load.truck.make, load.truck.model].filter(Boolean).join(' ')}</Link> : null],
                ['Trailer', load.trailer ? <Link to={`/trailers/${load.trailer._id}`}>{[load.trailer.unitNumber, load.trailer.type].filter(Boolean).join(' · ')}</Link> : null],
                ['Broker', load.broker ? <Link to={`/brokers/${load.broker._id}`}>{load.broker.name}</Link> : null],
                ['Broker’s load #', load.brokerRef ? <span className="mono">{load.brokerRef}</span> : null],
                ['Commodity', load.commodity],
                ['Weight', load.weight ? `${Number(load.weight).toLocaleString()} lbs` : null],
              ].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
            {(!load.driver || !load.truck || !load.broker) && (
              <p className="ld-muted" style={{ margin: '10px 0 0' }}>
                Missing {[!load.driver && 'a driver', !load.truck && 'a truck', !load.broker && 'a broker'].filter(Boolean).join(', ')}. <button type="button" className="ld-link" onClick={() => openEditor('edit')}>Add with Edit</button>
              </p>
            )}
            {load.notes && <><h3 className="ld-label" style={{ marginTop: 14 }}>Notes</h3><p className="ld-notes">{load.notes}</p></>}
          </section>
        </div>

        <div className="ld-col">
          {/* Money */}
          <section className="card ld-card">
            <div className="ld-card-head"><h2>Money</h2>{factored && <span className="ld-chip"><CircleDollarSign size={11} /> Factored · {company.factoring.name}</span>}</div>
            <div className="ld-money">
              <div className="ld-money-row"><span>Linehaul{load.miles && load.rate ? <small> · ${(load.rate / load.miles).toFixed(2)}/mi</small> : null}</span><strong>{money(load.rate)}</strong></div>
              {extras.map((x, i) => (
                <div key={i} className="ld-money-row is-extra"><span>{x.type}{x.note ? <small> · {x.note}</small> : null}</span><strong>{money(x.amount)}</strong></div>
              ))}
              <div className="ld-money-total"><span>Total</span><strong>{money(total)}</strong></div>
              {fee != null && <div className="ld-money-row is-fee"><span>Factoring fee ({company.factoring.feePct}%)</span><strong>−{money(fee)}</strong></div>}
              {fee != null && <div className="ld-money-row"><span>You receive</span><strong>{money(total - fee)}</strong></div>}
            </div>
            <ul className="ld-inv-steps">
              <li className={load.invoiceDate ? 'is-done' : ''}><Receipt size={13} /> {load.invoiceDate ? `Invoiced ${format(new Date(load.invoiceDate), 'MMM d')}` : 'Not invoiced yet'}{load.invoiceSentAt ? ` · emailed to ${load.invoiceSentTo}` : ''}</li>
              {due && <li className={overdue ? 'is-late' : ''}><Clock size={13} /> {load.status === 'Paid' ? `Was due ${format(due, 'MMM d')}` : `Due ${format(due, 'MMM d, yyyy')} · Net ${terms}${overdue ? ' · overdue' : ''}`}</li>}
              <li className={load.paidAt ? 'is-done' : ''}><CircleDollarSign size={13} /> {load.paidAt ? `Paid ${format(new Date(load.paidAt), 'MMM d, yyyy')}${load.invoiceDate ? ` · ${Math.max(0, Math.round((new Date(load.paidAt) - new Date(load.invoiceDate)) / DAY))} days after invoicing` : ''}` : 'Not paid yet'}</li>
            </ul>
            <div className="ld-money-act">
              {load.status !== 'Paid' && ['Delivered', 'Invoiced'].includes(load.status) && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setInvoiceOpen(true)}><Send size={14} /> {load.invoiceDate ? 'Send again' : 'Send invoice'}</button>
              )}
              {load.status === 'Invoiced' && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStatus('Paid')}><Check size={14} /> {factored ? 'Mark funded / paid' : 'Mark paid'}</button>}
            </div>
          </section>

          {/* Documents */}
          <section className={`card ld-card ld-docs${dragging ? ' is-drag' : ''}`}>
            <div className="ld-card-head">
              <h2>Documents</h2>
              <label className="btn btn-secondary btn-sm" style={{ cursor: uploading ? 'wait' : 'pointer' }}>
                {uploading ? <div className="spinner" /> : <Upload size={14} />} {uploading ? 'Uploading…' : 'Upload'}
                <input type="file" hidden onChange={e => { pickFile(e.target.files?.[0]); e.target.value = ''; }} accept=".pdf,.png,.jpg,.jpeg,.webp,.heic" disabled={uploading} />
              </label>
            </div>
            <div className="ld-checklist">
              {[['Ratecon', true], ['BOL', true], ['Lumper Receipt', extras.some(x => x.type === 'Lumper')], ['Detention', extras.some(x => x.type === 'Detention')]]
                .filter(([, needed]) => needed).map(([t]) => (
                  <span key={t} className={`ld-chip ${has(t) ? 'is-ok' : 'is-missing'}`}>{has(t) ? <Check size={11} /> : <AlertTriangle size={11} />}{DOC_LABEL[t]}</span>
                ))}
            </div>
            {docs.length === 0 ? (
              <div className="ld-drop">
                <Upload size={20} />
                <span>Drop the rate confirmation, BOL or receipts here</span>
              </div>
            ) : (
              <ul className="ld-doclist">
                {docs.map(doc => (
                  <li key={doc._id}>
                    <button type="button" className="ld-doc-open" onClick={() => preview(doc)} title="Preview">
                      <FileText size={16} />
                      <span><strong>{doc.name}</strong><small>{DOC_LABEL[doc.type] || doc.type} · {format(new Date(doc.uploadedAt), 'MMM d, yyyy')}</small></span>
                    </button>
                    <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => preview(doc)} aria-label={`Preview ${doc.name}`}><Eye size={14} /></button>
                    <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => download(doc)} aria-label={`Download ${doc.name}`}><Download size={14} /></button>
                    <button type="button" className="btn btn-ghost btn-icon btn-sm ld-danger" onClick={() => setConfirm({ doc })} aria-label={`Delete ${doc.name}`}><Trash2 size={14} /></button>
                  </li>
                ))}
              </ul>
            )}
            {dragging && <div className="ld-drag-over"><Upload size={22} /> Drop to upload</div>}
          </section>

          {load.status === 'Pending' && !load.driver && (
            <Link to="/calendar" className="card ld-card ld-hint"><Truck size={16} /> <span>Need a driver for this load? See who’s free on the calendar timeline.</span><ChevronRight size={15} /></Link>
          )}
        </div>
      </div>

      {editor && lists && (
        <LoadModal
          load={editor.mode === 'edit' ? load : duplicateOf(load)}
          title={editor.mode === 'duplicate' ? `Duplicate ${load.loadNumber}` : undefined}
          {...lists}
          onClose={() => setEditor(null)}
          onSaved={saved => {
            if (editor.mode === 'duplicate' && saved?._id) navigate(`/loads/${saved._id}`, { state: location.state });
            else fetchLoad();
          }}
        />
      )}
      {invoiceOpen && <InvoiceModal load={load} company={company} onClose={() => setInvoiceOpen(false)} onDone={() => { setInvoiceOpen(false); fetchLoad(); }} />}
      {confirm === 'delete' && (
        <Confirm title={`Delete load ${load.loadNumber}?`} danger busy={busy} action="Delete load" onCancel={() => setConfirm(null)} onConfirm={deleteLoad}
          body={`This permanently removes the load${docs.length ? ` and its ${docs.length} document${docs.length === 1 ? '' : 's'}` : ''}. It can’t be undone.`} />
      )}
      {confirm?.doc && (
        <Confirm title="Delete this document?" danger busy={busy} action="Delete document" onCancel={() => setConfirm(null)} onConfirm={() => deleteDoc(confirm.doc)}
          body={`${confirm.doc.name} will be removed from this load.`} />
      )}
      {viewerDoc && <PdfViewerModal url={viewerDoc.url} filename={viewerDoc.filename} onClose={closePreview} onDownload={() => download({ _id: viewerDoc.docId, name: viewerDoc.filename })} />}
      {pendingFile && <DocTypeModal file={pendingFile} onConfirm={upload} onCancel={() => setPendingFile(null)} />}
    </div>
  );
}
