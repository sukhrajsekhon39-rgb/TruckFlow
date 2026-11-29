import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { format, formatDistanceToNowStrict, isSameDay } from 'date-fns';
import { MapPin, Flag, X, Check, ArrowRight, Undo2, ChevronUp, ChevronDown, Clock } from 'lucide-react';
import { loadsApi, apiError } from '../utils/api';
import { useAuth } from '../auth/AuthContext';
import './reminders.css';

// Status reminders.
// When a pickup time has passed and the load is still Pending, ask whether it's on the road;
// when a delivery time has passed and it isn't Delivered yet, ask whether it arrived.
// Each reminder waits a little after the scheduled time (30–65 minutes, different per load),
// so it feels like a nudge, not an alarm. One click changes the status, with Undo.

const REFRESH_MS = 3 * 60 * 1000;   // fetch open loads this often (and when the tab regains focus)
const TICK_MS = 30 * 1000;          // re-check the clock this often
const RECENT_DAYS = 3;              // older than this: grouped into one "catch up" card
const SNOOZE_MS = 60 * 60 * 1000;   // "Not yet" asks again in an hour
const FOREVER = 8.64e15;

export const LOADS_CHANGED = 'tf:loads-changed';
export const REMINDERS_TOGGLED = 'tf:reminders-toggled';
export const remindersOffKey = userId => `tf_reminders_off_${userId}`;

// The same load always gets the same delay, so reminders don't jump around between checks
function graceMinutes(id, kind) {
  let h = 0;
  for (const ch of `${id}${kind}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (kind === 'pickup' ? 30 : 40) + (h % 26);
}

function findDue(loads, now, muted) {
  const items = [];
  let older = 0;
  for (const l of loads) {
    const pu = l.pickup?.scheduledTime ? new Date(l.pickup.scheduledTime) : null;
    const de = l.delivery?.scheduledTime ? new Date(l.delivery.scheduledTime) : null;
    let r = null;
    // Delivery first: if the delivery time has passed too, "picked up?" is old news
    if (de && ['Pending', 'In Transit'].includes(l.status) && now - de > graceMinutes(l._id, 'delivery') * 60000) {
      r = { kind: 'delivery', at: de, next: 'Delivered' };
    } else if (pu && l.status === 'Pending' && now - pu > graceMinutes(l._id, 'pickup') * 60000) {
      r = { kind: 'pickup', at: pu, next: 'In Transit' };
    }
    if (!r) continue;
    const key = `${l._id}:${r.kind}:${+r.at}`; // a new time on the load means a new reminder
    if ((muted[key] || 0) > now) continue;
    if (now - r.at > RECENT_DAYS * 864e5) { older++; continue; }
    items.push({ ...r, key, load: l });
  }
  items.sort((a, b) => a.at - b.at);
  return { items, older };
}

const place = p => [p?.city, p?.state].filter(Boolean).join(', ');
const when = (d, now) => (isSameDay(d, now) ? format(d, 'h:mm a') : format(d, 'EEE h:mm a'));

function ReminderCard({ item, now, state, onMark, onUndo, onSnooze, onDismiss, compact, onOpen }) {
  const { load: l, kind, at, next } = item;
  const pickup = kind === 'pickup';
  const Icon = pickup ? MapPin : Flag;
  const ago = formatDistanceToNowStrict(at, { addSuffix: true });
  const where = place(pickup ? l.pickup : l.delivery);

  if (state?.phase === 'done') {
    return (
      <div className="rem-card is-done" role="status">
        <div className="rem-done">
          <span className="rem-done-icon"><Check size={15} strokeWidth={2.4} /></span>
          <div className="rem-done-text">
            <strong><span className="mono">{l.loadNumber}</span> marked {next}</strong>
            {next === 'Delivered' && <Link to={`/loads/${l._id}`} className="rem-link">Ready to invoice <ArrowRight size={13} /></Link>}
          </div>
          <button type="button" className="rem-undo" onClick={() => onUndo(item)}><Undo2 size={13} /> Undo</button>
        </div>
      </div>
    );
  }

  // Collapsed: one line, still with its one-click button; click the text to open it
  if (compact) {
    return (
      <div className={`rem-card is-${kind} is-compact`}>
        <button type="button" className="rem-row" onClick={onOpen} aria-expanded="false">
          <span className="rem-icon is-sm"><Icon size={13} strokeWidth={2} /></span>
          <span className="rem-row-text">
            <span className="rem-row-title">{pickup ? 'Is ' : 'Has '}<span className="mono">{l.loadNumber}</span>{pickup ? ' on the road?' : ' been delivered?'}</span>
            <span className="rem-row-sub">{pickup ? 'Pickup' : 'Delivery'} {ago} · {place(l.pickup) || '—'} → {place(l.delivery) || '—'}</span>
          </span>
        </button>
        <button type="button" className="rem-quick" onClick={() => onMark(item)} disabled={state?.phase === 'saving'} aria-label={`Mark ${l.loadNumber} ${next}`} title={`Mark ${next}`}>
          {state?.phase === 'saving' ? <div className="spinner" /> : <Check size={14} strokeWidth={2.4} />}
        </button>
      </div>
    );
  }

  return (
    <div className={`rem-card is-${kind}`} role="group" aria-labelledby={`rem-${item.key}`}>
      <div className="rem-head">
        <span className="rem-icon"><Icon size={16} strokeWidth={2} /></span>
        <div className="rem-head-text">
          <div className="rem-eyebrow">{pickup ? 'Pickup' : 'Delivery'} was {ago}</div>
          <div className="rem-title" id={`rem-${item.key}`}>
            {pickup ? 'Is ' : 'Has '}<span className="mono">{l.loadNumber}</span>{pickup ? ' on the road?' : ' been delivered?'}
          </div>
        </div>
        <button type="button" className="rem-x" onClick={() => onDismiss(item)} aria-label={`Dismiss reminder for ${l.loadNumber}`} title="Dismiss"><X size={15} /></button>
      </div>

      <div className="rem-route">
        <span className={pickup ? 'is-here' : ''}>{place(l.pickup) || 'Pickup'}</span>
        <ArrowRight size={13} aria-hidden="true" />
        <span className={pickup ? '' : 'is-here'}>{place(l.delivery) || 'Delivery'}</span>
      </div>
      <div className="rem-meta">
        <span><Clock size={12} /> {pickup ? 'Pickup' : 'Delivery'} {when(at, now)}{where ? ` · ${where}` : ''}</span>
        {(l.driver?.name || l.truck?.unitNumber) && <span>{[l.driver?.name, l.truck?.unitNumber && `Truck ${l.truck.unitNumber}`].filter(Boolean).join(' · ')}</span>}
        <span>Still marked <strong>{l.status}</strong></span>
      </div>

      <div className="rem-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onMark(item)} disabled={state?.phase === 'saving'}>
          {state?.phase === 'saving' ? <div className="spinner" /> : <Check size={14} />} Mark {next}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSnooze(item)} title="Ask again in an hour">Not yet</button>
        <Link to={`/loads/${l._id}`} className="rem-link">View load <ArrowRight size={13} /></Link>
      </div>
    </div>
  );
}

export default function Reminders() {
  const { user } = useAuth();
  const userId = user?.id;
  const mutedKey = `tf_reminders_muted_${userId}`;
  const [loads, setLoads] = useState([]);
  const [now, setNow] = useState(() => new Date());
  const [states, setStates] = useState({});       // key -> { phase: 'saving' | 'done', prev }
  const [active, setActive] = useState(null);      // the reminder shown in full
  const [minimized, setMinimized] = useState(() => sessionStorage.getItem('tf_reminders_min') === '1');
  const [off, setOff] = useState(() => localStorage.getItem(remindersOffKey(userId)) === '1');
  const [muted, setMuted] = useState(() => {
    try {
      const m = JSON.parse(localStorage.getItem(mutedKey) || '{}');
      const cut = Date.now() - 14 * 864e5; // forget dismissals for loads long gone
      return Object.fromEntries(Object.entries(m).filter(([k, v]) => v > cut));
    } catch { return {}; }
  });
  const doneTimers = useRef({});

  const fetchOpen = useCallback(async () => {
    try {
      const all = await loadsApi.list();
      setLoads(all.filter(l => l.status === 'Pending' || l.status === 'In Transit'));
    } catch { /* quiet: reminders are a nice-to-have */ }
  }, []);

  useEffect(() => {
    if (!userId || off) return;
    fetchOpen();
    const refresh = setInterval(fetchOpen, REFRESH_MS);
    const tick = setInterval(() => setNow(new Date()), TICK_MS);
    const onFocus = () => { setNow(new Date()); fetchOpen(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener(LOADS_CHANGED, fetchOpen);
    return () => { clearInterval(refresh); clearInterval(tick); window.removeEventListener('focus', onFocus); window.removeEventListener(LOADS_CHANGED, fetchOpen); };
  }, [userId, off, fetchOpen]);

  // Settings can switch reminders off and on
  useEffect(() => {
    const sync = () => setOff(localStorage.getItem(remindersOffKey(userId)) === '1');
    window.addEventListener(REMINDERS_TOGGLED, sync);
    return () => window.removeEventListener(REMINDERS_TOGGLED, sync);
  }, [userId]);

  useEffect(() => { try { localStorage.setItem(mutedKey, JSON.stringify(muted)); } catch {} }, [muted, mutedKey]);
  useEffect(() => { try { sessionStorage.setItem('tf_reminders_min', minimized ? '1' : '0'); } catch {} }, [minimized]);
  useEffect(() => () => Object.values(doneTimers.current).forEach(clearTimeout), []);

  const { items, older } = useMemo(() => findDue(loads, now, muted), [loads, now, muted]);

  // Cards that were just marked stay on screen (with Undo) until their timer ends
  const shown = useMemo(() => {
    const doneKeys = Object.keys(states).filter(k => states[k].item && !items.some(i => i.key === k));
    return [...items, ...doneKeys.map(k => states[k].item)].sort((a, b) => a.at - b.at);
  }, [items, states]);

  const mute = (key, until) => setMuted(m => ({ ...m, [key]: until }));

  const onMark = async item => {
    const prev = item.load.status;
    setStates(s => ({ ...s, [item.key]: { phase: 'saving', prev, item } }));
    try {
      await loadsApi.update(item.load._id, { status: item.next });
      setStates(s => ({ ...s, [item.key]: { phase: 'done', prev, item } }));
      setLoads(ls => ls.map(l => (l._id === item.load._id ? { ...l, status: item.next } : l)));
      window.dispatchEvent(new Event(LOADS_CHANGED));
      doneTimers.current[item.key] = setTimeout(() => {
        setStates(s => { const n = { ...s }; delete n[item.key]; return n; });
      }, 8000);
    } catch (err) {
      setStates(s => { const n = { ...s }; delete n[item.key]; return n; });
      toast.error(apiError(err, 'Couldn’t update the load. Try again.'));
    }
  };

  const onUndo = async item => {
    const prev = states[item.key]?.prev;
    clearTimeout(doneTimers.current[item.key]);
    try {
      await loadsApi.update(item.load._id, { status: prev });
      setStates(s => { const n = { ...s }; delete n[item.key]; return n; });
      setLoads(ls => ls.map(l => (l._id === item.load._id ? { ...l, status: prev } : l)));
      mute(item.key, Date.now() + SNOOZE_MS); // don't ask again straight away
      window.dispatchEvent(new Event(LOADS_CHANGED));
      toast.success(`${item.load.loadNumber} is back to ${prev}`);
    } catch (err) { toast.error(apiError(err)); }
  };

  const onSnooze = item => {
    mute(item.key, Date.now() + SNOOZE_MS);
    toast(`We’ll check on ${item.load.loadNumber} again in an hour.`);
  };
  const onDismiss = item => mute(item.key, FOREVER);

  if (!userId || off) return null;
  const olderMuted = (muted.older || 0) > now;
  if (!shown.length && (!older || olderMuted)) return null;

  const openKey = shown.some(i => i.key === active) ? active : shown[0]?.key;
  const count = shown.filter(i => states[i.key]?.phase !== 'done').length + (older > 0 && !olderMuted ? 1 : 0);

  if (minimized) {
    return (
      <aside className="rem-stack is-min" aria-label="Status reminders">
        <button type="button" className="rem-pill" onClick={() => setMinimized(false)} aria-expanded="false">
          <span className="rem-pill-dot" aria-hidden="true" />
          {count} status check{count === 1 ? '' : 's'}
          <ChevronUp size={14} />
        </button>
      </aside>
    );
  }

  return (
    <aside className="rem-stack" aria-label="Status reminders" aria-live="polite">
      <div className="rem-bar">
        <span>Status check{count > 1 ? <> · <strong>{count}</strong></> : null}</span>
        <button type="button" className="rem-x" onClick={() => setMinimized(true)} aria-label="Minimize reminders" title="Minimize"><ChevronDown size={16} /></button>
      </div>

      {shown.map(item => (
        <ReminderCard key={item.key} item={item} now={now} state={states[item.key]}
          compact={item.key !== openKey && states[item.key]?.phase !== 'done'} onOpen={() => setActive(item.key)}
          onMark={onMark} onUndo={onUndo} onSnooze={onSnooze} onDismiss={onDismiss} />
      ))}

      {older > 0 && !olderMuted && (
        <div className="rem-card is-digest is-compact">
          <Link to="/loads?status=Pending" className="rem-row" onClick={() => mute('older', Date.now() + 864e5)}>
            <span className="rem-icon is-sm"><Clock size={13} /></span>
            <span className="rem-row-text">
              <span className="rem-row-title">{older} older load{older === 1 ? '' : 's'} to catch up on</span>
              <span className="rem-row-sub">Scheduled over {RECENT_DAYS} days ago · Review</span>
            </span>
          </Link>
          <button type="button" className="rem-x" onClick={() => mute('older', Date.now() + 864e5)} aria-label="Hide until tomorrow" title="Hide until tomorrow"><X size={14} /></button>
        </div>
      )}
    </aside>
  );
}
