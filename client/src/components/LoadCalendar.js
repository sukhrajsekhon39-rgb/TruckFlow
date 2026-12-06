import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import {
  format, startOfDay, startOfWeek, startOfMonth, endOfMonth, addDays, addWeeks, addMonths,
  isSameDay, isSameMonth, differenceInCalendarDays,
} from 'date-fns';
import { ChevronLeft, ChevronRight, MapPin, Flag, X, ArrowRight, ArrowDown, User, Truck, Building2 } from 'lucide-react';
import { loadsApi, driversApi, trucksApi } from '../utils/api';
import TimelineView from './TimelineView';
import Select from './Select';
import { LOADS_CHANGED } from './Reminders';
import { totalOf } from '../utils/loadMeta';
import './calendar.css';

// Loads on a calendar, in the spirit of Teams/Outlook:
//  • Day and Week: each load is a block from its pickup time to its delivery time,
//    carried across day columns when the trip runs past midnight.
//  • Month: trip bars across the weeks.
// Click anything for the load's details. Times are shown in the viewer's own time zone.

const WEEK = { weekStartsOn: 1 }; // Monday, same as the dashboard summary
const HOUR = 48;                  // px per hour in the time grid
const APPT_MIN = 60;              // a load with only one time is drawn an hour long
const MONTH_ROWS = 3;             // trip rows per week in month view before "+N more"
const STATUSES = ['Pending', 'In Transit', 'Delivered', 'Invoiced', 'Paid'];
const VIEWS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['timeline', 'Timeline']];
const GROUP_KEY = 'tf_cal_group';
const VIEW_KEY = 'tf_cal_view';

const sCls = s => `cal-s-${String(s || 'pending').toLowerCase().replace(/\s+/g, '')}`;
const place = p => [p?.city, p?.state].filter(Boolean).join(', ');
const route = l => `${place(l.pickup) || '—'} → ${place(l.delivery) || '—'}`;
const time = d => format(d, d.getMinutes() ? 'h:mm a' : 'h a');
const money = n => `$${(Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

// A load's place on the calendar: from its pickup to its delivery (either one is enough)
function toTrip(l) {
  const pu = l.pickup?.scheduledTime ? new Date(l.pickup.scheduledTime) : null;
  const de = l.delivery?.scheduledTime ? new Date(l.delivery.scheduledTime) : null;
  if (!pu && !de) return null;
  const start = pu || de;
  const end = de && de > start ? de : start;
  return { load: l, pu, de, start, end };
}

// Lay trip bars into rows across n days starting at d0, so bars never overlap
function packBars(trips, d0, n) {
  const bars = [];
  for (const t of trips) {
    const s = differenceInCalendarDays(t.start, d0), e = differenceInCalendarDays(t.end, d0);
    if (e < 0 || s > n - 1) continue;
    bars.push({ t, from: Math.max(0, s), to: Math.min(n - 1, e), cutL: s < 0, cutR: e > n - 1 });
  }
  bars.sort((a, b) => a.from - b.from || (b.to - b.from) - (a.to - a.from) || a.t.start - b.t.start);
  const rows = [];
  for (const b of bars) {
    let r = rows.findIndex(row => row.every(x => x.to < b.from || x.from > b.to));
    if (r < 0) { rows.push([]); r = rows.length - 1; }
    rows[r].push(b);
    b.row = r;
  }
  return { bars, rows: rows.length };
}

// Side-by-side columns for appointments that overlap in time (like Outlook)
function layoutDay(events) {
  const sorted = [...events].sort((a, b) => a.s - b.s || b.e - a.e);
  let cluster = [], ends = [], clusterEnd = -1;
  const flush = () => {
    const n = ends.length;
    for (const ev of cluster) {
      ev.cols = n;
      // Widen into columns to the right that nothing overlapping is using (like Google Calendar)
      let span = 1;
      for (let c = ev.col + 1; c < n; c++) {
        if (cluster.some(o => o !== ev && o.col === c && o.s < ev.e && o.e > ev.s)) break;
        span++;
      }
      ev.span = span;
    }
    cluster = []; ends = [];
  };
  for (const ev of sorted) {
    if (cluster.length && ev.s >= clusterEnd) { flush(); clusterEnd = -1; }
    let c = ends.findIndex(end => end <= ev.s);
    if (c < 0) { ends.push(ev.e); c = ends.length - 1; } else ends[c] = ev.e;
    ev.col = c;
    cluster.push(ev);
    clusterEnd = Math.max(clusterEnd, ev.e);
  }
  if (cluster.length) flush();
  return sorted;
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60 * 1000); return () => clearInterval(t); }, []);
  return now;
}

// ── Details card, opened from any block or bar ──
function LoadCard({ open, onClose }) {
  const ref = useRef(null);
  const navigate = useNavigate();
  const [pos, setPos] = useState(null);
  const { t, rect } = open;
  const l = t.load;

  useLayoutEffect(() => {
    const card = ref.current;
    if (!card) return;
    const vw = window.innerWidth, vh = window.innerHeight, w = card.offsetWidth, h = card.offsetHeight;
    if (vw <= 640) { setPos({ sheet: true }); return; }
    let left = rect.right + 10;
    if (left + w > vw - 12) left = rect.left - w - 10;
    if (left < 12) left = Math.min(Math.max(12, rect.left), vw - w - 12);
    const top = Math.min(Math.max(12, rect.top), vh - h - 12);
    setPos({ left, top });
  }, [rect]);

  useEffect(() => {
    const down = e => { if (!ref.current?.contains(e.target)) onClose(); };
    const key = e => { if (e.key === 'Escape') onClose(); };
    const t1 = setTimeout(() => document.addEventListener('mousedown', down), 0);
    document.addEventListener('keydown', key);
    ref.current?.focus({ preventScroll: true });
    return () => { clearTimeout(t1); document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [onClose]);

  const rpm = l.miles ? (l.rate || 0) / l.miles : null;
  return createPortal(
    <>
      {pos?.sheet && <div className="cal-sheet-dim" />}
      <div
        ref={ref} tabIndex={-1} role="dialog" aria-label={`Load ${l.loadNumber}`}
        className={`cal-card ${sCls(l.status)}${pos?.sheet ? ' is-sheet' : ''}`}
        style={pos && !pos.sheet ? { left: pos.left, top: pos.top } : pos ? undefined : { visibility: 'hidden' }}
      >
        <div className="cal-card-head">
          <div>
            <div className="cal-card-num mono">{l.loadNumber}</div>
            <span className="cal-chip"><i />{l.status}</span>
          </div>
          <button type="button" className="cal-icon-btn" onClick={onClose} aria-label="Close"><X size={15} /></button>
        </div>

        <ol className="cal-card-route">
          <li>
            <span className="cal-dot is-pu" />
            <div>
              <strong>{place(l.pickup) || 'Pickup'}</strong>
              <small>{t.pu ? format(t.pu, 'EEE, MMM d · h:mm a') : 'No pickup time'}</small>
            </div>
          </li>
          <li>
            <span className="cal-dot is-de" />
            <div>
              <strong>{place(l.delivery) || 'Delivery'}</strong>
              <small>{t.de ? format(t.de, 'EEE, MMM d · h:mm a') : 'No delivery time'}</small>
            </div>
          </li>
        </ol>

        <dl className="cal-card-meta">
          <div><dt><User size={13} />Driver</dt><dd>{l.driver?.name || '—'}</dd></div>
          <div><dt><Truck size={13} />Truck</dt><dd>{l.truck?.unitNumber || '—'}{l.trailer?.unitNumber ? ` · ${l.trailer.unitNumber}` : ''}</dd></div>
          <div><dt><Building2 size={13} />Broker</dt><dd>{l.broker?.name || '—'}</dd></div>
        </dl>

        <div className="cal-card-money">
          <div><span>Total</span><strong>{money(totalOf(l))}</strong></div>
          <div><span>Miles</span><strong>{l.miles ? l.miles.toLocaleString() : '—'}</strong></div>
          <div><span>Per mile</span><strong>{rpm ? `$${rpm.toFixed(2)}` : '—'}</strong></div>
        </div>

        <button type="button" className="btn btn-primary btn-sm cal-card-open" onClick={() => navigate(`/loads/${l._id}`)}>
          Open load <ArrowRight size={14} />
        </button>
      </div>
    </>,
    document.body
  );
}

// ── Trip bar (month view) ──
function TripBar({ bar, onOpen, style }) {
  const l = bar.t.load;
  return (
    <button
      type="button"
      className={`cal-bar ${sCls(l.status)}${bar.cutL ? ' cut-l' : ''}${bar.cutR ? ' cut-r' : ''}`}
      style={style}
      onClick={e => onOpen(bar.t, e.currentTarget.getBoundingClientRect())}
      aria-label={`${l.loadNumber}, ${l.status}, ${route(l)}`}
      title={`${l.loadNumber} · ${route(l)}`}
    >
      {!bar.cutL && bar.t.pu && <span className="cal-bar-time">{time(bar.t.pu)}</span>}
      <span className="cal-bar-num mono">{l.loadNumber}</span>
      <span className="cal-bar-route">{route(l)}</span>
      {l.driver?.name && <span className="cal-bar-driver">{l.driver.name}</span>}
    </button>
  );
}

// ── Day and week: each load is one block from pickup to delivery ──
// A trip that runs past midnight carries on in the next day's column (flat edges where it continues).
function TimeGrid({ days, trips, now, onOpen, onPickDay, wide }) {
  const scrollRef = useRef(null);
  const n = days.length;

  // This day's piece of every trip, laid out side by side where they overlap
  const columns = useMemo(() => days.map(day => {
    const dayStart = day, dayEnd = addDays(day, 1);
    const segs = [];
    for (const t of trips) {
      // Only one time known: draw it an hour long
      const start = t.start;
      const end = t.pu && t.de && t.de > t.pu ? t.de : new Date(+start + APPT_MIN * 60000);
      if (end <= dayStart || start >= dayEnd) continue;
      const from = start > dayStart ? start : dayStart;
      const to = end < dayEnd ? end : dayEnd;
      const s = (from - dayStart) / 60000;
      const e = Math.max((to - dayStart) / 60000, s + 30); // at least half an hour tall
      segs.push({ t, s, e, startsHere: start >= dayStart, endsHere: end <= dayEnd, end });
    }
    return layoutDay(segs);
  }), [days, trips]);

  // Open at the first pickup in view (or the first block, or 7 AM)
  const firstKey = days[0].getTime();
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const all = columns.flat();
    const starts = all.filter(x => x.startsHere).map(x => x.s);
    const earliest = Math.min(...(starts.length ? starts : all.map(x => x.s)), Infinity);
    const mins = Number.isFinite(earliest) ? earliest - 30 : 7 * 60;
    el.scrollTop = Math.max(0, (mins / 60) * HOUR);
  }, [firstKey]);

  const cols = `repeat(${n}, minmax(0, 1fr))`;

  return (
    <div className={`cal-tg${wide ? ' is-day' : ''}`} style={{ '--n': n }}>
      {/* Day headers */}
      <div className="cal-head">
        <div className="cal-gutter" />
        <div className="cal-head-days" style={{ gridTemplateColumns: cols }}>
          {days.map(d => {
            const today = isSameDay(d, now);
            return (
              <button type="button" key={d.getTime()} className={`cal-head-day${today ? ' is-today' : ''}`} onClick={() => onPickDay(d)} disabled={wide}>
                <span className="cal-head-wd">{format(d, wide ? 'EEEE' : 'EEE')}</span>
                <span className="cal-head-num">{format(d, 'd')}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Time grid */}
      <div className="cal-scroll" ref={scrollRef}>
        <div className="cal-grid" style={{ height: 24 * HOUR }}>
          <div className="cal-gutter cal-hours">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} style={{ top: h * HOUR }}>{h === 0 ? '' : format(new Date(2000, 0, 1, h), 'h a')}</span>
            ))}
          </div>
          <div className="cal-days" style={{ gridTemplateColumns: cols }}>
            {days.map((d, i) => {
              const today = isSameDay(d, now);
              return (
                <div key={d.getTime()} className={`cal-day${today ? ' is-today' : ''}`}>
                  {columns[i].map(seg => {
                    const { t } = seg;
                    const l = t.load;
                    const top = (seg.s / 60) * HOUR;
                    const height = Math.max(((seg.e - seg.s) / 60) * HOUR - (seg.endsHere ? 3 : 0), 24);
                    const unit = 100 / seg.cols;
                    const tall = height >= 64;
                    // First line: when it starts here, or that it carries on from an earlier day
                    const head = seg.startsHere
                      ? <><MapPin size={11} strokeWidth={2.2} /><span className="cal-appt-time">{t.pu ? time(t.pu) : time(t.start)}</span><span className="cal-appt-kind">{t.pu ? 'Pickup' : 'Delivery'}</span></>
                      : <><ArrowDown size={11} strokeWidth={2.2} /><span className="cal-appt-kind">{wide ? 'Continued from earlier' : 'Cont.'}</span></>;
                    return (
                      <button
                        type="button"
                        key={l._id}
                        className={`cal-appt ${sCls(l.status)}${seg.startsHere ? '' : ' cont-top'}${seg.endsHere ? '' : ' cont-bottom'}`}
                        style={{ top, height, left: `calc(${seg.col * unit}% + 2px)`, width: `calc(${unit * seg.span}% - 4px)`, zIndex: 1 + seg.col }}
                        onClick={e => onOpen(t, e.currentTarget.getBoundingClientRect())}
                        aria-label={`${l.loadNumber}, ${l.status}, ${route(l)}${t.pu ? `, pickup ${format(t.pu, 'EEE h:mm a')}` : ''}${t.de ? `, delivery ${format(t.de, 'EEE h:mm a')}` : ''}`}
                        title={`${l.loadNumber} · ${route(l)}`}
                      >
                        <span className="cal-appt-body">
                        <span className="cal-appt-stick">
                        <span className="cal-appt-top">{head}</span>
                        <span className="cal-appt-title">
                          <span className="mono">{l.loadNumber}</span>
                          <span className="cal-appt-sub"> · {wide || tall ? route(l) : place(seg.startsHere ? l.pickup : l.delivery)}</span>
                          {wide && l.driver?.name && <span className="cal-appt-sub"> · {l.driver.name}</span>}
                          {wide && totalOf(l) ? <span className="cal-appt-sub"> · {money(totalOf(l))}</span> : null}
                        </span>
                        {!wide && tall && l.driver?.name && <span className="cal-appt-meta">{l.driver.name}</span>}
                        </span>
                        </span>
                        {/* Last line: delivery, at the bottom of the block */}
                        {seg.endsHere && t.de && t.pu && height >= 48 && (
                          <span className="cal-appt-end"><Flag size={11} strokeWidth={2.2} />{time(t.de)} Delivery{tall ? ` · ${place(l.delivery)}` : ''}</span>
                        )}
                        {!seg.endsHere && height >= 48 && (
                          <span className="cal-appt-end is-cont">Until {format(seg.end, 'EEE h:mm a')} ↓</span>
                        )}
                      </button>
                    );
                  })}
                  {today && <div className="cal-now" style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR }}><i /></div>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Month: trip bars across each week ──
function MonthGrid({ anchor, trips, now, onOpen, onPickDay }) {
  const gridStart = startOfWeek(startOfMonth(anchor), WEEK);
  const weeks = Math.ceil((differenceInCalendarDays(endOfMonth(anchor), gridStart) + 1) / 7);
  return (
    <div className="cal-month">
      <div className="cal-month-wd">
        {Array.from({ length: 7 }, (_, i) => <span key={i}>{format(addDays(gridStart, i), 'EEE')}</span>)}
      </div>
      {Array.from({ length: weeks }, (_, w) => {
        const d0 = addDays(gridStart, w * 7);
        const days = Array.from({ length: 7 }, (_, i) => addDays(d0, i));
        const { bars } = packBars(trips, d0, 7);
        const hidden = days.map((_, i) => bars.filter(b => b.row >= MONTH_ROWS && b.from <= i && b.to >= i).length);
        return (
          <div className="cal-week" key={w}>
            <div className="cal-week-cells">
              {days.map(d => (
                <button type="button" key={d.getTime()} onClick={() => onPickDay(d)}
                  className={`cal-cell${isSameMonth(d, anchor) ? '' : ' is-out'}${isSameDay(d, now) ? ' is-today' : ''}`}
                  aria-label={`Open ${format(d, 'EEEE, MMMM d')}`}>
                  <span className="cal-cell-num">{format(d, 'd')}</span>
                </button>
              ))}
            </div>
            <div className="cal-week-bars">
              {bars.filter(b => b.row < MONTH_ROWS).map(b => (
                <TripBar key={b.t.load._id} bar={b} onOpen={onOpen} style={{ gridColumn: `${b.from + 1} / ${b.to + 2}`, gridRow: b.row + 1 }} />
              ))}
              {hidden.map((count, i) => count > 0 && (
                <button type="button" key={`m${i}`} className="cal-month-more" style={{ gridColumn: i + 1, gridRow: MONTH_ROWS + 1 }} onClick={() => onPickDay(days[i])}>
                  +{count} more
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function LoadCalendar() {
  const now = useNow();
  const phone = window.matchMedia('(max-width: 768px)').matches;
  const [view, setView] = useState(() => {
    const saved = localStorage.getItem(VIEW_KEY);
    return VIEWS.some(([v]) => v === saved) ? saved : phone ? 'day' : 'week';
  });
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [loads, setLoads] = useState(() => loadsApi.peek());
  const [error, setError] = useState(false);
  const [driver, setDriver] = useState('');
  const [hidden, setHidden] = useState(() => new Set());
  const [open, setOpen] = useState(null);
  // Timeline: rows by driver or by truck, and the full lists (so free drivers and trucks show too)
  const [groupBy, setGroupBy] = useState(() => (localStorage.getItem(GROUP_KEY) === 'truck' ? 'truck' : 'driver'));
  const [people, setPeople] = useState({ driver: null, truck: null });
  useEffect(() => { try { localStorage.setItem(GROUP_KEY, groupBy); } catch {} }, [groupBy]);
  useEffect(() => {
    if (view !== 'timeline' || people[groupBy]) return;
    (groupBy === 'truck' ? trucksApi : driversApi).getAll()
      .then(r => setPeople(p => ({ ...p, [groupBy]: r.data })))
      .catch(() => setPeople(p => ({ ...p, [groupBy]: [] })));
  }, [view, groupBy, people]);

  useEffect(() => {
    const fetchAll = () => loadsApi.list().then(setLoads).catch(() => setError(true));
    fetchAll();
    window.addEventListener(LOADS_CHANGED, fetchAll); // a reminder changed a status
    return () => window.removeEventListener(LOADS_CHANGED, fetchAll);
  }, []);
  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch {} }, [view]);

  const drivers = useMemo(() => {
    const m = new Map();
    (loads || []).forEach(l => l.driver?._id && m.set(l.driver._id, l.driver.name));
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [loads]);

  const allTrips = useMemo(() => (loads || []).map(toTrip).filter(Boolean), [loads]);
  const trips = useMemo(() => allTrips.filter(t =>
    !hidden.has(t.load.status) && (!driver || t.load.driver?._id === driver)
  ), [allTrips, hidden, driver]);
  const unscheduled = (loads || []).length - allTrips.length;

  // Visible days for the view
  const days = useMemo(() => {
    if (view === 'day') return [startOfDay(anchor)];
    const s = startOfWeek(anchor, WEEK);
    return Array.from({ length: 7 }, (_, i) => addDays(s, i));
  }, [view, anchor]);

  // Loads that touch the visible period (for the count). Month view shows whole weeks, so it counts
  // the days from the neighbouring months on screen too (same grid as MonthGrid draws).
  const monthGridStart = startOfWeek(startOfMonth(anchor), WEEK);
  const monthWeeks = Math.ceil((differenceInCalendarDays(endOfMonth(anchor), monthGridStart) + 1) / 7);
  const rangeStart = view === 'month' ? monthGridStart : days[0];
  const rangeEnd = view === 'month' ? addDays(monthGridStart, monthWeeks * 7) : addDays(days[days.length - 1], 1);
  const inRange = trips.filter(t => t.start < rangeEnd && t.end >= rangeStart);
  // Revenue of what's on screen (follows the view, the driver filter and the status chips)
  const viewRevenue = inRange.reduce((sum, t) => sum + totalOf(t.load), 0);

  const weekish = view === 'week' || view === 'timeline';
  const title = view === 'day'
    ? format(anchor, 'EEEE, MMMM d, yyyy')
    : weekish
      ? (isSameMonth(days[0], days[6])
        ? `${format(days[0], 'MMMM d')} – ${format(days[6], 'd, yyyy')}`
        : `${format(days[0], 'MMM d')} – ${format(days[6], 'MMM d, yyyy')}`)
      : format(anchor, 'MMMM yyyy');

  const step = dir => setAnchor(a => view === 'day' ? addDays(a, dir) : weekish ? addWeeks(a, dir) : addMonths(a, dir));
  const isToday = view === 'day' ? isSameDay(anchor, now)
    : weekish ? isSameDay(startOfWeek(anchor, WEEK), startOfWeek(now, WEEK)) : isSameMonth(anchor, now);
  const pickDay = d => { setAnchor(startOfDay(d)); setView('day'); };
  const onOpen = useCallback((t, rect) => setOpen({ t, rect }), []);
  const close = useCallback(() => setOpen(null), []);
  const toggle = s => setHidden(h => { const n = new Set(h); n.has(s) ? n.delete(s) : n.add(s); return n; });

  // Keyboard: ← → to move, T for today, D / W / M / L (timeline) to switch view (when not typing)
  useEffect(() => {
    const onKey = e => {
      if (e.target.closest('input, textarea, [contenteditable], .sel-pop, .cal-card') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 't') setAnchor(startOfDay(new Date()));
      else if (e.key === 'd') setView('day');
      else if (e.key === 'w') setView('week');
      else if (e.key === 'm') setView('month');
      else if (e.key === 'l') setView('timeline');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <section className="cal card" aria-label="Load calendar">
      {/* Toolbar */}
      <div className="cal-bar-top">
        <div className="cal-nav">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAnchor(startOfDay(new Date()))} disabled={isToday}>Today</button>
          <div className="cal-arrows">
            <button type="button" className="cal-icon-btn" onClick={() => step(-1)} aria-label={`Previous ${view}`}><ChevronLeft size={17} /></button>
            <button type="button" className="cal-icon-btn" onClick={() => step(1)} aria-label={`Next ${view}`}><ChevronRight size={17} /></button>
          </div>
          <h2 className="cal-title" aria-live="polite">{title}</h2>
        </div>
        <div className="cal-tools">
          {drivers.length > 0 && (
            <Select compact value={driver} onChange={setDriver} aria-label="Filter by driver" style={{ minWidth: 150 }}>
              <option value="">All drivers</option>
              {drivers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </Select>
          )}
          <div className="cal-seg" role="tablist" aria-label="Calendar view">
            {VIEWS.map(([v, label]) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'is-on' : ''} onClick={() => setView(v)}>{label}</button>
            ))}
          </div>
        </div>
      </div>

      {/* Legend: click a status to hide or show it */}
      <div className="cal-legend">
        {STATUSES.map(s => (
          <button key={s} type="button" className={`cal-chip ${sCls(s)}${hidden.has(s) ? ' is-off' : ''}`} onClick={() => toggle(s)} aria-pressed={!hidden.has(s)}>
            <i />{s}
          </button>
        ))}
        <span className="cal-legend-note">
          {loads ? <>{inRange.length} load{inRange.length === 1 ? '' : 's'} in view<span className="cal-rev"> · <strong>{money(viewRevenue)}</strong> revenue</span></> : null}
          {unscheduled > 0 && <> · <Link to="/loads">{unscheduled} without dates</Link></>}
        </span>
      </div>

      {error ? (
        <div className="cal-state">Couldn’t load your calendar. Refresh to try again.</div>
      ) : !loads ? (
        <div className="cal-state"><div className="spinner" /></div>
      ) : view === 'timeline' ? (
        people[groupBy]
          ? <TimelineView days={days} trips={trips} now={now} onOpen={onOpen} groupBy={groupBy} onGroupBy={setGroupBy} people={people[groupBy]} />
          : <div className="cal-state"><div className="spinner" /></div>
      ) : view === 'month' ? (
        <MonthGrid anchor={anchor} trips={trips} now={now} onOpen={onOpen} onPickDay={pickDay} />
      ) : (
        <TimeGrid key={view} days={days} trips={trips} now={now} onOpen={onOpen} onPickDay={pickDay} wide={view === 'day'} />
      )}

      {loads && !loads.length && (
        <div className="cal-empty-note">Loads appear here once they have pickup or delivery times. <Link to="/loads?new=1">Add a load →</Link></div>
      )}

      {open && <LoadCard open={open} onClose={close} />}
    </section>
  );
}
