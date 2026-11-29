import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { format, formatDistanceToNowStrict, isSameDay } from 'date-fns';
import { MapPin, Flag, X, Check, ArrowRight, Undo2, ChevronUp, ChevronDown, Clock, Truck, Timer, PackageCheck } from 'lucide-react';
import { loadsApi, apiError } from '../utils/api';
import { useAuth } from '../auth/AuthContext';
import DateTimePicker from './DateTimePicker';
import { stageOf, STAGE_INFO, GRACE_MIN, detentionFor, fmtDur, money } from '../utils/loadMeta';
import './reminders.css';

// Trip reminders: a gentle, one-click nudge to keep each load's progress up to date.
//   pickup appointment passed  → "At the shipper?"
//   at the shipper a while     → "Loaded and rolling?"
//   delivery appointment passed → "At the receiver?"
//   at the receiver a while    → "Unloaded and empty?"
//   waited past free time      → "Add detention?"
// Each waits a little after the time it's about (different per load), so it feels like a nudge,
// not an alarm. Every change has Undo, and the real time can be entered if it happened earlier.

const REFRESH_MS = 3 * 60 * 1000;
const TICK_MS = 30 * 1000;
const RECENT_DAYS = 3;
const SNOOZE_MS = 60 * 60 * 1000;
const FOREVER = 8.64e15;
const MIN = 60000;

export const LOADS_CHANGED = 'tf:loads-changed';
export const REMINDERS_TOGGLED = 'tf:reminders-toggled';
export const remindersOffKey = userId => `tf_reminders_off_${userId}`;

// The same load always gets the same delay, so reminders don't jump around between checks
function jitter(id, kind, base, spread = 26) {
  let h = 0;
  for (const ch of `${id}${kind}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (base + (h % spread)) * MIN;
}

const t = v => (v ? new Date(v) : null);

// At most one reminder per load: the step it's waiting on
function dueFor(l, now, invoiceSettings) {
  const stage = stageOf(l);
  const pu = t(l.pickup?.scheduledTime), de = t(l.delivery?.scheduledTime);
  const open = ['Pending', 'In Transit'].includes(l.status);
  if (open) {
    if (stage === 'Booked' && pu && now - pu > jitter(l._id, 'pu', 30)) return { kind: 'arrive-pickup', at: pu };
    if (stage === 'At pickup') {
      const a = t(l.pickup.actualTime);
      if (a && now - a > jitter(l._id, 'lp', 90, 31)) return { kind: 'leave-pickup', at: a };
    }
    if ((stage === 'En route' || (stage === 'Booked' && !pu)) && de && now - de > jitter(l._id, 'de', 35)) return { kind: 'arrive-delivery', at: de };
    if (stage === 'At delivery') {
      const a = t(l.delivery.actualTime);
      if (a && now - a > jitter(l._id, 'ld', 90, 31)) return { kind: 'leave-delivery', at: a };
    }
    return null;
  }
  // After delivery: detention the truck has earned but hasn't been billed
  const left = t(l.delivery?.departedAt);
  if (stage === 'Delivered' && left && now - left < RECENT_DAYS * 864e5 && !(l.extras || []).some(x => x.type === 'Detention')) {
    const d = [['receiver', detentionFor(l.delivery, invoiceSettings)], ['shipper', detentionFor(l.pickup, invoiceSettings)]].filter(([, x]) => x);
    if (d.length) return { kind: 'detention', at: left, detention: d };
  }
  return null;
}

function findDue(loads, now, muted, invoiceSettings) {
  const items = [];
  let older = 0;
  for (const l of loads) {
    const r = dueFor(l, now, invoiceSettings);
    if (!r) continue;
    const key = `${l._id}:${r.kind}:${+r.at}`;
    if ((muted[key] || 0) > now) continue;
    if (r.kind !== 'detention' && now - r.at > RECENT_DAYS * 864e5) { older++; continue; }
    items.push({ ...r, key, load: l });
  }
  items.sort((a, b) => a.at - b.at);
  return { items, older };
}

const place = p => [p?.city, p?.state].filter(Boolean).join(', ');
const when = (d, now) => (isSameDay(d, now) ? format(d, 'h:mm a') : format(d, 'EEE h:mm a'));
const snapshot = l => ({
  stage: stageOf(l), status: l.status,
  times: {
    pickupArrived: l.pickup?.actualTime || null, pickupDeparted: l.pickup?.departedAt || null,
    deliveryArrived: l.delivery?.actualTime || null, deliveryDeparted: l.delivery?.departedAt || null,
  },
  extras: (l.extras || []).map(({ type, amount, note }) => ({ type, amount, note })),
});

// What each reminder says and does
function describe(item, now, invoiceSettings) {
  const l = item.load;
  const ago = formatDistanceToNowStrict(item.at, { addSuffix: true });
  const graceEnd = new Date(+item.at + GRACE_MIN * MIN);
  const pastGrace = now > graceEnd;
  switch (item.kind) {
    case 'arrive-pickup': return {
      Icon: MapPin, tone: 'pickup', eyebrow: `Pickup appointment was ${ago}`,
      title: <>Is <span className="mono">{l.loadNumber}</span> at the shipper?</>,
      where: place(l.pickup), primary: { stage: 'At pickup', label: 'At shipper' }, alt: { stage: 'En route', label: 'Already loaded' },
      hint: pastGrace ? 'Past the 2-hour grace. If they got there on time, use “Earlier” to enter the real time.' : `On time until ${format(graceEnd, 'h:mm a')} (2-hour grace).`,
    };
    case 'leave-pickup': return {
      Icon: Truck, tone: 'pickup', eyebrow: `At the shipper since ${when(item.at, now)}`,
      title: <>Is <span className="mono">{l.loadNumber}</span> loaded and rolling?</>,
      where: place(l.pickup), primary: { stage: 'En route', label: 'Loaded' },
      hint: `Free time is ${invoiceSettings?.freeTimeHours ?? 2} hours; detention is tracked from the real times.`,
    };
    case 'arrive-delivery': return {
      Icon: Flag, tone: 'delivery', eyebrow: `Delivery appointment was ${ago}`,
      title: <>Is <span className="mono">{l.loadNumber}</span> at the receiver?</>,
      where: place(l.delivery), primary: { stage: 'At delivery', label: 'At receiver' }, alt: { stage: 'Delivered', label: 'Already delivered' },
      hint: pastGrace ? 'Past the 2-hour grace. If they got there on time, use “Earlier” to enter the real time.' : `On time until ${format(graceEnd, 'h:mm a')} (2-hour grace).`,
    };
    case 'leave-delivery': return {
      Icon: PackageCheck, tone: 'delivery', eyebrow: `At the receiver since ${when(item.at, now)}`,
      title: <>Is <span className="mono">{l.loadNumber}</span> unloaded and empty?</>,
      where: place(l.delivery), primary: { stage: 'Delivered', label: 'Delivered' },
      hint: 'Once delivered, the invoice is ready to send.',
    };
    case 'detention': {
      const total = item.detention.reduce((s, [, d]) => s + d.amount, 0);
      const [where, d] = item.detention[0];
      return {
        Icon: Timer, tone: 'gold', eyebrow: 'Detention',
        title: <><span className="mono">{l.loadNumber}</span> waited {fmtDur(d.minutes)} at the {where}</>,
        where: `${fmtDur(d.billable)} past ${invoiceSettings?.freeTimeHours ?? 2} hours free`,
        primary: total ? { detention: true, label: `Add ${money(total)} detention` } : null,
        hint: total ? `At ${money(invoiceSettings.detentionRate)}/hour, added to the invoice as its own line.` : 'Set your detention rate in Settings to price it automatically, or add it on the load.',
      };
    }
    default: return null;
  }
}

function ReminderCard({ item, now, state, settings, onStep, onDetention, onUndo, onSnooze, onDismiss, compact, onOpen }) {
  const l = item.load;
  const d = describe(item, now, settings);
  const [earlier, setEarlier] = useState(false);
  const [time, setTime] = useState('');
  if (!d) return null;
  const { Icon } = d;
  const run = (step, at) => (step.detention ? onDetention(item) : onStep(item, step.stage, at));

  if (state?.phase === 'done') {
    return (
      <div className="rem-card is-done" role="status">
        <div className="rem-done">
          <span className="rem-done-icon"><Check size={15} strokeWidth={2.4} /></span>
          <div className="rem-done-text">
            <strong><span className="mono">{l.loadNumber}</span> · {state.label}</strong>
            {state.stage === 'Delivered' && <Link to={`/loads/${l._id}`} className="rem-link">Ready to invoice <ArrowRight size={13} /></Link>}
          </div>
          <button type="button" className="rem-undo" onClick={() => onUndo(item)}><Undo2 size={13} /> Undo</button>
        </div>
      </div>
    );
  }

  if (compact) {
    return (
      <div className={`rem-card is-${d.tone} is-compact`}>
        <button type="button" className="rem-row" onClick={onOpen} aria-expanded="false">
          <span className="rem-icon is-sm"><Icon size={13} strokeWidth={2} /></span>
          <span className="rem-row-text">
            <span className="rem-row-title">{d.title}</span>
            <span className="rem-row-sub">{d.eyebrow}{d.where ? ` · ${d.where}` : ''}</span>
          </span>
        </button>
        {d.primary && (
          <button type="button" className="rem-quick" onClick={() => run(d.primary)} disabled={state?.phase === 'saving'} aria-label={`${l.loadNumber}: ${d.primary.label}`} title={d.primary.label}>
            {state?.phase === 'saving' ? <div className="spinner" /> : <Check size={14} strokeWidth={2.4} />}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={`rem-card is-${d.tone}`} role="group" aria-labelledby={`rem-${item.key}`}>
      <div className="rem-head">
        <span className="rem-icon"><Icon size={16} strokeWidth={2} /></span>
        <div className="rem-head-text">
          <div className="rem-eyebrow">{d.eyebrow}</div>
          <div className="rem-title" id={`rem-${item.key}`}>{d.title}</div>
        </div>
        <button type="button" className="rem-x" onClick={() => onDismiss(item)} aria-label={`Dismiss reminder for ${l.loadNumber}`} title="Dismiss"><X size={15} /></button>
      </div>

      <div className="rem-route">
        <span>{place(l.pickup) || 'Pickup'}</span>
        <ArrowRight size={13} aria-hidden="true" />
        <span>{place(l.delivery) || 'Delivery'}</span>
      </div>
      <div className="rem-meta">
        {(l.driver?.name || l.truck?.unitNumber) && <span>{[l.driver?.name, l.truck?.unitNumber && `Truck ${l.truck.unitNumber}`].filter(Boolean).join(' · ')}</span>}
        <span>Now: <strong>{l.status === 'In Transit' ? STAGE_INFO[stageOf(l)].label : l.status}</strong></span>
        {d.hint && <span className="rem-hint"><Clock size={12} /> {d.hint}</span>}
      </div>

      {!earlier ? (
        <div className="rem-actions">
          {d.primary ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => run(d.primary)} disabled={state?.phase === 'saving'}>
              {state?.phase === 'saving' ? <div className="spinner" /> : <Check size={14} />} {d.primary.label}
            </button>
          ) : (
            <Link to={`/loads/${l._id}`} className="btn btn-primary btn-sm">Open load</Link>
          )}
          {d.alt && <button type="button" className="btn btn-secondary btn-sm" onClick={() => run(d.alt)} disabled={state?.phase === 'saving'}>{d.alt.label}</button>}
          {d.primary?.stage && <button type="button" className="rem-text-btn" onClick={() => { setEarlier(true); setTime(format(new Date(), "yyyy-MM-dd'T'HH:mm")); }}>Earlier…</button>}
          <button type="button" className="rem-text-btn" onClick={() => onSnooze(item)} title="Ask again in an hour">Not yet</button>
          <Link to={`/loads/${l._id}`} className="rem-link">View load <ArrowRight size={13} /></Link>
        </div>
      ) : (
        <div className="rem-actions rem-earlier">
          <span className="rem-earlier-label">{d.primary.label} at</span>
          <DateTimePicker value={time} onChange={setTime} clearable={false} compact />
          <button type="button" className="btn btn-primary btn-sm" onClick={() => run(d.primary, time)}>Save</button>
          <button type="button" className="rem-text-btn" onClick={() => setEarlier(false)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

export default function Reminders() {
  const { user, company } = useAuth();
  const userId = user?.id;
  const settings = company?.invoice;
  const mutedKey = `tf_reminders_muted_${userId}`;
  const [loads, setLoads] = useState([]);
  const [now, setNow] = useState(() => new Date());
  const [states, setStates] = useState({});
  const [active, setActive] = useState(null);
  const [minimized, setMinimized] = useState(() => sessionStorage.getItem('tf_reminders_min') === '1');
  const [off, setOff] = useState(() => localStorage.getItem(remindersOffKey(userId)) === '1');
  const [muted, setMuted] = useState(() => {
    try {
      const m = JSON.parse(localStorage.getItem(mutedKey) || '{}');
      const cut = Date.now() - 14 * 864e5;
      return Object.fromEntries(Object.entries(m).filter(([, v]) => v > cut));
    } catch { return {}; }
  });
  const doneTimers = useRef({});

  const fetchOpen = useCallback(async () => {
    try {
      const all = await loadsApi.list();
      const recent = Date.now() - RECENT_DAYS * 864e5;
      setLoads(all.filter(l => ['Pending', 'In Transit'].includes(l.status)
        || (l.delivery?.departedAt && new Date(l.delivery.departedAt) > recent && ['Delivered', 'Invoiced'].includes(l.status))));
    } catch { /* quiet */ }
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

  useEffect(() => {
    const sync = () => setOff(localStorage.getItem(remindersOffKey(userId)) === '1');
    window.addEventListener(REMINDERS_TOGGLED, sync);
    return () => window.removeEventListener(REMINDERS_TOGGLED, sync);
  }, [userId]);
  useEffect(() => { try { localStorage.setItem(mutedKey, JSON.stringify(muted)); } catch {} }, [muted, mutedKey]);
  useEffect(() => { try { sessionStorage.setItem('tf_reminders_min', minimized ? '1' : '0'); } catch {} }, [minimized]);
  useEffect(() => () => Object.values(doneTimers.current).forEach(clearTimeout), []);

  const { items, older } = useMemo(() => findDue(loads, now, muted, settings), [loads, now, muted, settings]);
  const shown = useMemo(() => {
    const doneKeys = Object.keys(states).filter(k => states[k].item && !items.some(i => i.key === k));
    return [...items, ...doneKeys.map(k => states[k].item)].sort((a, b) => a.at - b.at);
  }, [items, states]);

  const mute = (key, until) => setMuted(m => ({ ...m, [key]: until }));
  const finish = (item, extra) => {
    setStates(s => ({ ...s, [item.key]: { ...s[item.key], phase: 'done', ...extra } }));
    window.dispatchEvent(new Event(LOADS_CHANGED));
    doneTimers.current[item.key] = setTimeout(() => setStates(s => { const n = { ...s }; delete n[item.key]; return n; }), 9000);
  };
  const fail = (item, err) => {
    setStates(s => { const n = { ...s }; delete n[item.key]; return n; });
    toast.error(apiError(err, 'Couldn’t update the load. Try again.'));
  };

  const onStep = async (item, stage, at) => {
    const before = snapshot(item.load);
    setStates(s => ({ ...s, [item.key]: { phase: 'saving', before, item } }));
    try {
      await loadsApi.progress(item.load._id, { stage, at: at ? new Date(at).toISOString() : undefined });
      finish(item, { stage, label: STAGE_INFO[stage].done });
    } catch (err) { fail(item, err); }
  };
  const onDetention = async item => {
    const before = snapshot(item.load);
    setStates(s => ({ ...s, [item.key]: { phase: 'saving', before, item } }));
    const extras = [...before.extras, ...item.detention.map(([where, d]) => ({ type: 'Detention', amount: d.amount, note: `${fmtDur(d.billable)} past free time at ${where} (${fmtDur(d.minutes)} total)` }))];
    try {
      await loadsApi.update(item.load._id, { extras });
      finish(item, { label: 'Detention added to the invoice', detention: true });
    } catch (err) { fail(item, err); }
  };
  const onUndo = async item => {
    const st = states[item.key];
    clearTimeout(doneTimers.current[item.key]);
    try {
      if (st?.detention) await loadsApi.update(item.load._id, { extras: st.before.extras });
      else await loadsApi.progress(item.load._id, { times: st.before.times, stage: st.before.stage, status: st.before.status });
      setStates(s => { const n = { ...s }; delete n[item.key]; return n; });
      mute(item.key, Date.now() + SNOOZE_MS);
      window.dispatchEvent(new Event(LOADS_CHANGED));
      toast.success(`${item.load.loadNumber} is back as it was`);
    } catch (err) { toast.error(apiError(err)); }
  };
  const onSnooze = item => { mute(item.key, Date.now() + SNOOZE_MS); toast(`We’ll check on ${item.load.loadNumber} again in an hour.`); };
  const onDismiss = item => mute(item.key, FOREVER);

  if (!userId || off) return null;
  const olderMuted = (muted.older || 0) > now;
  if (!shown.length && (!older || olderMuted)) return null;

  const openKey = shown.some(i => i.key === active) ? active : shown[0]?.key;
  const count = shown.filter(i => states[i.key]?.phase !== 'done').length + (older > 0 && !olderMuted ? 1 : 0);

  if (minimized) {
    return (
      <aside className="rem-stack is-min" aria-label="Trip reminders">
        <button type="button" className="rem-pill" onClick={() => setMinimized(false)} aria-expanded="false">
          <span className="rem-pill-dot" aria-hidden="true" />
          {count} trip update{count === 1 ? '' : 's'}
          <ChevronUp size={14} />
        </button>
      </aside>
    );
  }

  return (
    <aside className="rem-stack" aria-label="Trip reminders" aria-live="polite">
      <div className="rem-bar">
        <span>Trip updates{count > 1 ? <> · <strong>{count}</strong></> : null}</span>
        <button type="button" className="rem-x" onClick={() => setMinimized(true)} aria-label="Minimize reminders" title="Minimize"><ChevronDown size={16} /></button>
      </div>

      {shown.map(item => (
        <ReminderCard key={item.key} item={item} now={now} state={states[item.key]} settings={settings}
          compact={item.key !== openKey && states[item.key]?.phase !== 'done'} onOpen={() => setActive(item.key)}
          onStep={onStep} onDetention={onDetention} onUndo={onUndo} onSnooze={onSnooze} onDismiss={onDismiss} />
      ))}

      {older > 0 && !olderMuted && (
        <div className="rem-card is-gold is-compact">
          <Link to="/loads?attention=1" className="rem-row" onClick={() => mute('older', Date.now() + 864e5)}>
            <span className="rem-icon is-sm"><Clock size={13} /></span>
            <span className="rem-row-text">
              <span className="rem-row-title">{older} older load{older === 1 ? '' : 's'} to catch up on</span>
              <span className="rem-row-sub">More than {RECENT_DAYS} days behind · Review</span>
            </span>
          </Link>
          <button type="button" className="rem-x" onClick={() => mute('older', Date.now() + 864e5)} aria-label="Hide until tomorrow" title="Hide until tomorrow"><X size={14} /></button>
        </div>
      )}
    </aside>
  );
}
