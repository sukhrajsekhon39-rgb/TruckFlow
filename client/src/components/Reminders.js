import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { addDays, format, formatDistanceToNowStrict, isSameDay, startOfDay } from 'date-fns';
import { MapPin, Flag, X, Check, ArrowRight, Undo2, ChevronUp, ChevronDown, Clock, Truck, Timer, PackageCheck, UserX } from 'lucide-react';
import { loadsApi, apiError } from '../utils/api';
import { useAuth } from '../auth/AuthContext';
import DateTimePicker from './DateTimePicker';
import { STAGES, stageOf, nextStage, stepTime, dwell, STAGE_INFO, GRACE_MIN, detentionFor, fmtDur, money } from '../utils/loadMeta';
import './reminders.css';

// Trip reminders and active loads, in one stack in the corner.
//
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
export const RECENT_DAYS = 3;
const SNOOZE_MS = 60 * 60 * 1000;
const FOREVER = 8.64e15;
const MIN = 60000;
const DONE_MS = 9000;   // how long a finished step keeps its Undo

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
export function dueFor(l, now, invoiceSettings) {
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
// ── Active loads: the loads that matter today, listed under the reminders ──
//
// A load is active when
//   • its trip has started (at the shipper, loaded, at the receiver), or
//   • it's booked and its pickup day has come. That's from midnight on the pickup day, or LEAD_HOURS
//     before pickup if that's earlier (a 12:30 AM pickup shows up at 6:30 PM the evening before).
//     A booked load with no pickup time uses its delivery time instead; with neither, it never shows.
// It stops being active once it's delivered. A load whose next step is more than RECENT_DAYS late
// was probably just never updated: it's counted as "behind" instead, the same rule the reminders use.

const LEAD_HOURS = 6;


// When a booked load comes onto the board
function opensAt(l) {
  const anchor = t(l.pickup?.scheduledTime) || t(l.delivery?.scheduledTime);
  if (!anchor) return null;
  return new Date(Math.min(+startOfDay(anchor), +anchor - LEAD_HOURS * 60 * MIN));
}

// 'active' | 'behind' | null
function activeState(l, now, settings) {
  if (!['Pending', 'In Transit'].includes(l.status)) return null;
  const started = l.status === 'In Transit' || stageOf(l) !== 'Booked';
  if (!started) {
    const open = opensAt(l);
    if (!open || now < open) return null;
  }
  const due = dueFor(l, now, settings);
  if (due && due.kind !== 'detention' && now - due.at > RECENT_DAYS * 864e5) return 'behind';
  return 'active';
}

// "45m", "3h 20m", "2d 4h"
function span(minutes) {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 48) return r ? `${h}h ${r}m` : `${h}h`;
  const d = Math.floor(h / 24), rh = h % 24;
  return rh ? `${d}d ${rh}h` : `${d}d`;
}

function dayTime(d, now) {
  const time = format(d, 'h:mm a');
  if (isSameDay(d, now)) return `today ${time}`;
  if (isSameDay(d, addDays(now, 1))) return `tomorrow ${time}`;
  if (isSameDay(d, addDays(now, -1))) return `yesterday ${time}`;
  return format(d, 'EEE MMM d, h:mm a');
}

// What the load is waiting on right now, in words. tone: 'ok' | 'soon' | 'late' | 'muted'
function milestone(l, now, settings) {
  const stage = stageOf(l);
  const free = (settings?.freeTimeHours ?? 2) * 60;

  const appointment = (stop, noun) => {
    const at = t(stop?.scheduledTime);
    if (!at) return { label: `No ${noun} time set`, detail: 'Add it on the load to track on-time', tone: 'muted' };
    const mins = (at - now) / MIN;
    if (mins > 0) return { label: `${noun[0].toUpperCase() + noun.slice(1)} ${dayTime(at, now)}`, detail: `in ${span(mins)}`, tone: mins <= 120 ? 'soon' : 'ok' };
    const late = -mins;
    if (late <= GRACE_MIN) return { label: `${noun[0].toUpperCase() + noun.slice(1)} was ${dayTime(at, now)}`, detail: `On time until ${format(new Date(+at + GRACE_MIN * MIN), 'h:mm a')}`, tone: 'soon' };
    return { label: `${noun[0].toUpperCase() + noun.slice(1)} was ${dayTime(at, now)}`, detail: `No arrival recorded · ${span(late)} ago`, tone: 'late' };
  };

  const atStop = (stop, who) => {
    const since = t(stop?.actualTime);
    if (!since) return { label: `At the ${who}`, detail: '', tone: 'ok' };
    const appt = t(stop?.scheduledTime);
    const sinceLabel = `At the ${who} since ${format(since, isSameDay(since, now) ? 'h:mm a' : 'EEE h:mm a')}`;
    // Early for the appointment: waiting time isn't counted until the appointment
    if (appt && now < appt) return { label: sinceLabel, detail: `Early · appointment ${format(appt, 'h:mm a')}`, tone: 'ok' };
    const on = dwell({ ...stop, departedAt: now.toISOString() }) ?? 0;
    const over = on - free;
    return {
      label: sinceLabel,
      detail: over > 0 ? `${span(on)} on site · ${span(over)} into detention`
        : -over < 1 ? `${span(on)} on site · free time ends now` : `${span(on)} on site · free time ends in ${span(-over)}`,
      tone: over > 0 ? 'late' : 'ok',
    };
  };

  switch (stage) {
    case 'Booked': return l.pickup?.scheduledTime || !l.delivery?.scheduledTime ? appointment(l.pickup, 'pickup') : appointment(l.delivery, 'delivery');
    case 'At pickup': return atStop(l.pickup, 'shipper');
    case 'En route': return appointment(l.delivery, 'delivery');
    case 'At delivery': return atStop(l.delivery, 'receiver');
    default: return { label: 'Delivered', detail: '', tone: 'ok' };
  }
}

// The time a card sorts by: whatever it's waiting on next
function sortKey(l) {
  const stage = stageOf(l);
  const pick = stage === 'Booked' ? (l.pickup?.scheduledTime || l.delivery?.scheduledTime)
    : stage === 'At pickup' ? l.pickup?.actualTime
      : stage === 'En route' ? l.delivery?.scheduledTime
        : l.delivery?.actualTime;
  return pick ? +new Date(pick) : Infinity;
}

function Track({ load }) {
  const ci = STAGES.indexOf(stageOf(load));
  return (
    <ol className="al-track" aria-label={`Trip: ${STAGE_INFO[stageOf(load)].label}`}>
      {STAGES.map((st, i) => (
        <li key={st} className={i < ci ? 'is-done' : i === ci ? 'is-current' : ''}>
          <span className="al-track-dot" />
          <span className="al-track-label">{STAGE_INFO[st].short}</span>
        </li>
      ))}
    </ol>
  );
}


const when = (d, now) => (isSameDay(d, now) ? format(d, 'h:mm a') : format(d, 'EEE h:mm a'));
export const snapshot = l => ({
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

// An active load: one line in the stack, or opened into a card
function ActiveCard({ load: l, now, settings, state, open, onOpen, onClose, onStep, onUndo }) {
  const [earlier, setEarlier] = useState(false);
  const [time, setTime] = useState('');
  const stage = stageOf(l);
  useEffect(() => { setEarlier(false); }, [stage]);
  const next = nextStage(l);
  const m = milestone(l, now, settings);
  const saving = state?.phase === 'saving';
  const tone = m.tone === 'late' ? 'late' : m.tone === 'soon' ? 'gold' : stage === 'Booked' ? 'pickup' : 'delivery';
  const Icon = stage === 'Booked' ? MapPin : stage === 'At delivery' ? Flag : Truck;
  const route = <>{place(l.pickup) || 'Pickup'} <ArrowRight size={11} aria-hidden="true" className="rem-arrow" /> {place(l.delivery) || 'Delivery'}</>;
  const eyebrow = stage === 'Booked'
    ? (t(l.pickup?.scheduledTime) && now < t(l.pickup.scheduledTime) ? 'Picking up soon' : 'Pickup due')
    : STAGE_INFO[stage].label;

  if (state?.phase === 'done') {
    return (
      <div className="rem-card is-done" role="status">
        <div className="rem-done">
          <span className="rem-done-icon"><Check size={15} strokeWidth={2.4} /></span>
          <div className="rem-done-text">
            <strong><span className="mono">{l.loadNumber}</span> · {state.label}</strong>
            {state.stage === 'Delivered' && <Link to={`/loads/${l._id}`} className="rem-link">Ready to invoice <ArrowRight size={13} /></Link>}
          </div>
          <button type="button" className="rem-undo" onClick={() => onUndo(l)}><Undo2 size={13} /> Undo</button>
        </div>
      </div>
    );
  }

  const saveEarlier = () => {
    const at = new Date(time);
    const prev = stepTime(l, stage);
    if (isNaN(at)) return toast.error('Pick a date and time.');
    if (at > new Date()) return toast.error('That time hasn’t happened yet.');
    if (prev && at < prev) return toast.error(`That’s before the last step (${format(prev, 'EEE h:mm a')}).`);
    onStep(l, next, at);
  };

  if (!open) {
    return (
      <div className={`rem-card is-${tone} is-compact`}>
        <button type="button" className="rem-row" onClick={onOpen} aria-expanded="false">
          <span className="rem-icon is-sm"><Icon size={13} strokeWidth={2} /></span>
          <span className="rem-row-text">
            <span className="rem-row-title"><span className="mono">{l.loadNumber}</span> · {route}</span>
            <span className={`rem-row-sub${m.tone === 'late' ? ' is-late' : ''}`}>{m.label}{m.detail ? ` · ${m.detail}` : ''}</span>
          </span>
        </button>
        {next && (
          <button type="button" className="rem-quick" onClick={() => onStep(l, next)} disabled={saving} aria-label={`${l.loadNumber}: ${STAGE_INFO[next].action}`} title={STAGE_INFO[next].action}>
            {saving ? <div className="spinner" /> : <Check size={14} strokeWidth={2.4} />}
          </button>
        )}
      </div>
    );
  }

  const who = [l.driver?.name, l.truck?.unitNumber && `Truck ${l.truck.unitNumber}`].filter(Boolean).join(' · ');
  return (
    <div className={`rem-card is-${tone}`} role="group" aria-labelledby={`act-${l._id}`}>
      <div className="rem-head">
        <span className="rem-icon"><Icon size={16} strokeWidth={2} /></span>
        <div className="rem-head-text">
          <div className="rem-eyebrow">{eyebrow}</div>
          <div className="rem-title" id={`act-${l._id}`}><span className="mono">{l.loadNumber}</span> · {route}</div>
        </div>
        <button type="button" className="rem-x" onClick={onClose} aria-label={`Collapse ${l.loadNumber}`} title="Collapse"><ChevronDown size={15} /></button>
      </div>

      <ol className="rem-track" aria-label={`Trip: ${STAGE_INFO[stage].label}`}>
        {STAGES.map((st, i) => {
          const ci = STAGES.indexOf(stage);
          return (
            <li key={st} className={i < ci ? 'is-done' : i === ci ? 'is-current' : ''}>
              <span className="rem-track-dot" />
              <span className="rem-track-label">{STAGE_INFO[st].short}</span>
            </li>
          );
        })}
      </ol>

      <div className="rem-meta">
        <span className="rem-next"><Clock size={12} /> <b>{m.label}</b>{m.detail && <em className={m.tone === 'late' ? 'is-late' : ''}>{m.detail}</em>}</span>
        {who ? <span>{who}</span> : <Link to={`/loads/${l._id}`} className="rem-warn"><UserX size={12} /> No driver assigned</Link>}
      </div>

      {!earlier ? (
        <div className="rem-actions">
          {next && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onStep(l, next)} disabled={saving}>
              {saving ? <div className="spinner" /> : <Check size={14} />} {STAGE_INFO[next].action}
            </button>
          )}
          {next && <button type="button" className="rem-text-btn" onClick={() => { setEarlier(true); setTime(format(new Date(), "yyyy-MM-dd'T'HH:mm")); }}>Earlier…</button>}
          <Link to={`/loads/${l._id}`} className="rem-link">View load <ArrowRight size={13} /></Link>
        </div>
      ) : (
        <div className="rem-actions rem-earlier">
          <span className="rem-earlier-label">{STAGE_INFO[next].action} at</span>
          <DateTimePicker value={time} onChange={setTime} clearable={false} compact />
          <button type="button" className="btn btn-primary btn-sm" onClick={saveEarlier} disabled={saving}>Save</button>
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
  const [active, setActive] = useState(null);       // the card the user opened
  // Minimized: '1' / '0' once the user chooses; until then it opens by itself only when a reminder needs them
  const [minChoice, setMinChoice] = useState(() => sessionStorage.getItem('tf_reminders_min'));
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

  // Active loads show even with reminders turned off, so this always runs
  useEffect(() => {
    if (!userId) return;
    fetchOpen();
    const refresh = setInterval(() => { loadsApi.list({ force: true }).then(() => fetchOpen()).catch(() => {}); }, REFRESH_MS);
    const tick = setInterval(() => setNow(new Date()), TICK_MS);
    const onFocus = () => { setNow(new Date()); fetchOpen(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener(LOADS_CHANGED, fetchOpen);
    return () => { clearInterval(refresh); clearInterval(tick); window.removeEventListener('focus', onFocus); window.removeEventListener(LOADS_CHANGED, fetchOpen); };
  }, [userId, fetchOpen]);

  useEffect(() => {
    const sync = () => setOff(localStorage.getItem(remindersOffKey(userId)) === '1');
    window.addEventListener(REMINDERS_TOGGLED, sync);
    return () => window.removeEventListener(REMINDERS_TOGGLED, sync);
  }, [userId]);
  useEffect(() => { try { localStorage.setItem(mutedKey, JSON.stringify(muted)); } catch {} }, [muted, mutedKey]);
  useEffect(() => () => Object.values(doneTimers.current).forEach(clearTimeout), []);
  const setMinimized = v => { const c = v ? '1' : '0'; setMinChoice(c); try { sessionStorage.setItem('tf_reminders_min', c); } catch {} };

  const { items, older } = useMemo(
    () => (off ? { items: [], older: 0 } : findDue(loads, now, muted, settings)),
    [off, loads, now, muted, settings]);
  const shown = useMemo(() => {
    const doneKeys = Object.keys(states).filter(k => !k.startsWith('act:') && states[k].item && !items.some(i => i.key === k));
    return [...items, ...doneKeys.map(k => states[k].item)].sort((a, b) => a.at - b.at);
  }, [items, states]);

  // Active loads not already shown as a reminder (a load just stepped here stays a moment for its Undo)
  const activeLoads = useMemo(() => {
    const withReminder = new Set(shown.map(i => i.load._id));
    const list = loads.filter(l => activeState(l, now, settings) === 'active');
    const byId = new Map(loads.map(l => [l._id, l]));
    for (const [k, st] of Object.entries(states)) {
      const id = k.slice(4);
      if (k.startsWith('act:') && st.phase === 'done' && !list.some(l => l._id === id)) list.push(byId.get(id) || st.item.load);
    }
    return list.filter(l => !withReminder.has(l._id)).sort((a, b) => sortKey(a) - sortKey(b));
  }, [loads, now, settings, shown, states]);
  const activeTotal = useMemo(() => loads.filter(l => activeState(l, now, settings) === 'active').length, [loads, now, settings]);

  const mute = (key, until) => setMuted(m => ({ ...m, [key]: until }));
  const finish = (item, extra) => {
    setStates(s => ({ ...s, [item.key]: { ...s[item.key], phase: 'done', ...extra } }));
    window.dispatchEvent(new Event(LOADS_CHANGED));
    doneTimers.current[item.key] = setTimeout(() => setStates(s => { const n = { ...s }; delete n[item.key]; return n; }), DONE_MS);
  };
  const fail = (item, err) => {
    setStates(s => { const n = { ...s }; delete n[item.key]; return n; });
    toast.error(apiError(err, 'Couldn’t update the load. Try again.'));
  };
  // Put the server's copy of a load straight into the list, so nothing flickers while the list reloads
  const patch = saved => { if (saved?._id) setLoads(ls => ls.map(x => (x._id === saved._id ? { ...x, ...saved } : x))); };

  const onStep = async (item, stage, at) => {
    const before = snapshot(item.load);
    setStates(s => ({ ...s, [item.key]: { phase: 'saving', before, item } }));
    try {
      const { data } = await loadsApi.progress(item.load._id, { stage, at: at ? new Date(at).toISOString() : undefined });
      patch(data);
      finish(item, { stage, label: STAGE_INFO[stage].done });
    } catch (err) { fail(item, err); }
  };
  const onDetention = async item => {
    const before = snapshot(item.load);
    setStates(s => ({ ...s, [item.key]: { phase: 'saving', before, item } }));
    const extras = [...before.extras, ...item.detention.map(([where, d]) => ({ type: 'Detention', amount: d.amount, note: `${fmtDur(d.billable)} past free time at ${where} (${fmtDur(d.minutes)} total)` }))];
    try {
      const { data } = await loadsApi.update(item.load._id, { extras });
      patch(data);
      finish(item, { label: 'Detention added to the invoice', detention: true });
    } catch (err) { fail(item, err); }
  };
  const onUndo = async item => {
    const st = states[item.key];
    if (!st?.before) return;
    clearTimeout(doneTimers.current[item.key]);
    try {
      const { data } = st.detention
        ? await loadsApi.update(item.load._id, { extras: st.before.extras })
        : await loadsApi.progress(item.load._id, { times: st.before.times, stage: st.before.stage, status: st.before.status });
      patch(data);
      setStates(s => { const n = { ...s }; delete n[item.key]; return n; });
      if (!item.key.startsWith('act:')) mute(item.key, Date.now() + SNOOZE_MS);
      window.dispatchEvent(new Event(LOADS_CHANGED));
      toast.success(`${item.load.loadNumber} is back as it was`);
    } catch (err) { toast.error(apiError(err)); }
  };
  const onSnooze = item => { mute(item.key, Date.now() + SNOOZE_MS); toast(`We’ll check on ${item.load.loadNumber} again in an hour.`); };
  const onDismiss = item => mute(item.key, FOREVER);

  // Active loads use the same step / undo, keyed "act:<id>"
  const actItem = l => ({ key: `act:${l._id}`, load: l });
  const onActStep = (l, stage, at) => { if (states[`act:${l._id}`]?.phase !== 'saving') onStep(actItem(l), stage, at); };
  const onActUndo = l => onUndo(actItem(l));

  if (!userId) return null;
  const olderMuted = (muted.older || 0) > now;
  const showOlder = older > 0 && !olderMuted;
  if (!shown.length && !activeLoads.length && !showOlder) return null;

  const updates = shown.filter(i => states[i.key]?.phase !== 'done').length + (showOlder ? 1 : 0);
  // Until the user chooses, it opens by itself only when a reminder needs them
  const minimized = minChoice === '1' || (minChoice == null && updates === 0);
  // One card open at a time: the one the user picked, else the first reminder (active loads start as one line each)
  const openKey = [...shown.map(i => i.key), ...activeLoads.map(l => `act:${l._id}`)].includes(active) ? active : shown[0]?.key;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const pillText = [activeTotal && plural(activeTotal, 'active load', 'active loads'), updates && plural(updates, 'update', 'updates')].filter(Boolean).join(' · ');

  if (minimized) {
    return (
      <aside className="rem-stack is-min" aria-label="Active loads and trip updates">
        <button type="button" className={`rem-pill${updates ? ' has-updates' : ''}`} onClick={() => setMinimized(false)} aria-expanded="false">
          <span className="rem-pill-dot" aria-hidden="true" />
          {pillText}
          <ChevronUp size={14} />
        </button>
      </aside>
    );
  }

  return (
    <aside className="rem-stack" aria-label="Active loads and trip updates" aria-live="polite">
      <div className="rem-bar">
        <span>{activeTotal ? <>Active loads · <strong>{activeTotal}</strong></> : 'Trip updates'}{activeTotal && updates ? <> · {plural(updates, 'update', 'updates')}</> : null}</span>
        <button type="button" className="rem-x" onClick={() => setMinimized(true)} aria-label="Minimize" title="Minimize"><ChevronDown size={16} /></button>
      </div>

      {shown.map(item => (
        <ReminderCard key={item.key} item={item} now={now} state={states[item.key]} settings={settings}
          compact={item.key !== openKey && states[item.key]?.phase !== 'done'} onOpen={() => setActive(item.key)}
          onStep={onStep} onDetention={onDetention} onUndo={onUndo} onSnooze={onSnooze} onDismiss={onDismiss} />
      ))}

      {showOlder && (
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

      {activeLoads.length > 0 && shown.length > 0 && <div className="rem-sep">Also on the board</div>}
      {activeLoads.map(l => {
        const key = `act:${l._id}`;
        const st = states[key];
        return (
          <ActiveCard key={key} load={l} now={now} settings={settings} state={st}
            open={openKey === key} onOpen={() => setActive(key)} onClose={() => setActive(null)}
            onStep={onActStep} onUndo={onActUndo} />
        );
      })}
    </aside>
  );
}
