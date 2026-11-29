import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { addDays, format, isSameDay } from 'date-fns';
import { AlertTriangle, Plus, Sparkles } from 'lucide-react';
import './timeline.css';
import { totalOf } from '../utils/loadMeta';

// Timeline: one row per driver (or truck) across the week, each trip a bar from pickup to delivery.
// Shows idle gaps, double-bookings, how much of the week each was on the road, and who's free next.

const HOUR = 3600e3;
const ONE_TIME_MS = HOUR;     // a load with only one time is drawn an hour long
const IDLE_MIN_MS = 6 * HOUR; // label gaps at least this long
const LANE_H = 34;            // px per stacked lane in a row

const place = p => [p?.city, p?.state].filter(Boolean).join(', ');
const cityOnly = p => p?.city || place(p) || '—';
const money = n => `$${Math.round(n || 0).toLocaleString('en-US')}`;
const initials = s => String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const sCls = s => `cal-s-${String(s || 'pending').toLowerCase().replace(/\s+/g, '')}`;

function gapLabel(ms) {
  const h = Math.round(ms / HOUR);
  if (h < 24) return { text: `${h}h idle`, free: false };
  const d = Math.floor(h / 24), r = h % 24;
  return { text: `${d}d${r ? ` ${r}h` : ''} free`, free: true };
}

function whenFree(d, now) {
  if (d <= now) return 'now';
  if (isSameDay(d, now)) return `at ${format(d, 'h:mm a')} today`;
  if (isSameDay(d, addDays(now, 1))) return `tomorrow at ${format(d, 'h:mm a')}`;
  return format(d, "EEE 'at' h:mm a");
}

export default function TimelineView({ days, trips, now, onOpen, groupBy, people, onGroupBy }) {
  const rs = +days[0];
  const re = +addDays(days[days.length - 1], 1);
  const span = re - rs;
  const pct = ms => ((ms - rs) / span) * 100;

  const rows = useMemo(() => {
    const key = groupBy === 'truck' ? 'truck' : 'driver';
    const byId = new Map();
    // Everyone gets a row (so free drivers show up too); inactive ones only if they have a trip this week
    (people || []).forEach(p => byId.set(p._id, { id: p._id, person: p, items: [] }));
    const unassigned = { id: 'none', person: null, items: [] };

    for (const t of trips) {
      const start = +t.start;
      const end = t.pu && t.de && t.de > t.pu ? +t.de : start + ONE_TIME_MS;
      if (end <= rs || start >= re) continue;
      const ref = t.load[key];
      const row = ref?._id ? (byId.get(ref._id) || byId.set(ref._id, { id: ref._id, person: ref, items: [] }).get(ref._id)) : unassigned;
      row.items.push({ t, start, end });
    }

    const out = [];
    for (const row of [...byId.values(), unassigned]) {
      const isNone = row.id === 'none';
      const p = row.person || {};
      if (isNone && !row.items.length) continue;
      if (!isNone && !row.items.length && (p.status === 'Inactive' || p.status === 'Out of Service')) continue;
      const items = row.items.sort((a, b) => a.start - b.start);

      // Stack overlapping trips into lanes; overlaps on a person or truck are double-bookings
      const laneEnds = [];
      items.forEach(it => {
        let lane = laneEnds.findIndex(e => e <= it.start);
        if (lane < 0) { lane = laneEnds.length; laneEnds.push(it.end); } else laneEnds[lane] = it.end;
        it.lane = lane;
      });
      const clashes = [];
      if (!isNone) {
        items.forEach((a, i) => items.slice(i + 1).forEach(b => {
          if (b.start < a.end && a.start < b.end) {
            a.clash = b.clash = true;
            clashes.push([Math.max(a.start, b.start), Math.min(a.end, b.end)]);
          }
        }));
      }

      // Time on the road (overlaps counted once) and the gaps between trips
      const merged = [];
      items.forEach(it => {
        const s = Math.max(it.start, rs), e = Math.min(it.end, re);
        const last = merged[merged.length - 1];
        if (last && s <= last[1]) last[1] = Math.max(last[1], e); else merged.push([s, e]);
      });
      const busy = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
      const gaps = [];
      for (let i = 1; i < merged.length; i++) {
        const g = merged[i][0] - merged[i - 1][1];
        if (g >= IDLE_MIN_MS) gaps.push({ at: (merged[i - 1][1] + merged[i][0]) / 2, ...gapLabel(g), width: (g / span) * 100 });
      }

      // When they're free next (from now)
      const nowMs = +now;
      const current = items.find(it => it.start <= nowMs && it.end > nowMs);
      const loadsInWeek = items.filter(it => it.start >= rs);
      out.push({
        ...row, isNone, items, lanes: Math.max(1, laneEnds.length), clashes, gaps,
        util: busy / span, revenue: loadsInWeek.reduce((s, it) => s + totalOf(it.t.load), 0), count: items.length,
        freeAt: current ? new Date(current.end) : null,
        freeWhere: current ? cityOnly(current.t.load.delivery) : null,
        truckNote: groupBy === 'truck'
          ? [...items].reverse().find(it => it.t.load.driver?.name)?.t.load.driver?.name
          : [...items].reverse().find(it => it.t.load.truck?.unitNumber)?.t.load.truck?.unitNumber,
      });
    }
    const named = out.filter(r => !r.isNone).sort((a, b) => (b.count - a.count) || String(rowName(a, groupBy)).localeCompare(String(rowName(b, groupBy))));
    return [...named, ...out.filter(r => r.isNone)];
  }, [trips, people, groupBy, rs, re, span, now]);

  const nowPct = +now >= rs && +now < re ? pct(+now) : null;
  const busyRows = rows.filter(r => !r.isNone && r.freeAt).sort((a, b) => a.freeAt - b.freeAt);
  const freeNow = rows.filter(r => !r.isNone && !r.freeAt && r.person?.status !== 'Inactive');
  const noneRow = rows.find(r => r.isNone);
  const who = groupBy === 'truck' ? 'truck' : 'driver';

  if (!rows.length) {
    return (
      <div className="cal-state" style={{ flexDirection: 'column', gap: 10 }}>
        <span>No {who}s yet.</span>
        <Link to={groupBy === 'truck' ? '/trucks?new=1' : '/drivers?new=1'} className="snap-link"><Plus size={13} /> Add a {who}</Link>
      </div>
    );
  }

  return (
    <div className="tl">
      <div className="tl-scroll">
        <div className="tl-inner">
          {/* Day header */}
          <div className="tl-row tl-head">
            <div className="tl-who tl-who-head">
              <div className="cal-seg tl-group" role="group" aria-label="Rows">
                <button type="button" className={groupBy !== 'truck' ? 'is-on' : ''} aria-pressed={groupBy !== 'truck'} onClick={() => onGroupBy('driver')}>Drivers</button>
                <button type="button" className={groupBy === 'truck' ? 'is-on' : ''} aria-pressed={groupBy === 'truck'} onClick={() => onGroupBy('truck')}>Trucks</button>
              </div>
            </div>
            <div className="tl-days" style={{ '--n': days.length }}>
              {days.map(d => (
                <div key={+d} className={`tl-day${isSameDay(d, now) ? ' is-today' : ''}`}>
                  <span>{format(d, 'EEE')}</span><b>{format(d, 'd')}</b>
                </div>
              ))}
              {nowPct != null && <span className="tl-now-tag" style={{ left: `${nowPct}%` }}>{format(now, 'h:mm a')}</span>}
            </div>
          </div>

          {rows.map(r => (
            <div key={r.id} className={`tl-row${r.isNone ? ' is-none' : ''}`}>
              <div className="tl-who">
                {r.isNone ? (
                  <>
                    <span className="tl-avatar is-none"><Plus size={15} /></span>
                    <div className="tl-who-text">
                      <strong>Unassigned</strong>
                      <small>{r.count} load{r.count === 1 ? '' : 's'} need{r.count === 1 ? 's' : ''} a {who}</small>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="tl-avatar">{groupBy === 'truck' ? (r.person.unitNumber || '?').slice(0, 3) : initials(r.person.name)}</span>
                    <div className="tl-who-text">
                      <div className="tl-who-top">
                        <Link to={`/${groupBy === 'truck' ? 'trucks' : 'drivers'}/${r.id}`} className="tl-name">{rowName(r, groupBy)}</Link>
                        {r.revenue > 0 && <span className="tl-rev">{money(r.revenue)}</span>}
                      </div>
                      <div className="tl-util" role="img" aria-label={`On the road ${Math.round(r.util * 100)}% of the week`}><span style={{ width: `${Math.min(100, r.util * 100)}%` }} /></div>
                      <small>
                        {[r.truckNote && (groupBy === 'truck' ? r.truckNote : `Truck ${r.truckNote}`), `${Math.round(r.util * 100)}% on the road`, `${r.count} load${r.count === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
                      </small>
                      {r.clashes.length > 0 && (
                        <span className="tl-clash"><AlertTriangle size={12} /> Double-booked {format(new Date(r.clashes[0][0]), 'EEE h a')}–{format(new Date(r.clashes[0][1]), 'h a')}</span>
                      )}
                    </div>
                  </>
                )}
              </div>

              <div className="tl-track" style={{ '--n': days.length, minHeight: r.lanes * LANE_H + 16 }}>
                {r.clashes.map(([s, e], i) => (
                  <span key={i} className="tl-clash-zone" style={{ left: `${pct(Math.max(s, rs))}%`, width: `${Math.max(0.4, pct(Math.min(e, re)) - pct(Math.max(s, rs)))}%` }} aria-hidden="true" />
                ))}
                {r.gaps.filter(g => g.width > 5).map((g, i) => (
                  <span key={i} className={`tl-gap${g.free ? ' is-free' : ''}`} style={{ left: `${pct(g.at)}%`, top: 8 + ((r.lanes - 1) * LANE_H) / 2 }}>{g.text}</span>
                ))}
                {r.items.map(({ t, start, end, lane, clash }) => {
                  const l = t.load;
                  const left = pct(Math.max(start, rs));
                  const width = Math.max(1.1, pct(Math.min(end, re)) - left);
                  const cutL = start < rs, cutR = end > re;
                  return (
                    <button
                      key={l._id} type="button"
                      className={`tl-bar ${sCls(l.status)}${cutL ? ' cut-l' : ''}${cutR ? ' cut-r' : ''}${clash ? ' is-clash' : ''}${r.isNone ? ' is-none' : ''}`}
                      style={{ left: `${left}%`, width: `${width}%`, top: 8 + lane * LANE_H }}
                      onClick={e => onOpen(t, e.currentTarget.getBoundingClientRect())}
                      aria-label={`${l.loadNumber}, ${l.status}, ${place(l.pickup) || 'pickup'} to ${place(l.delivery) || 'delivery'}${t.pu ? `, pickup ${format(t.pu, 'EEE h:mm a')}` : ''}${t.de ? `, delivery ${format(t.de, 'EEE h:mm a')}` : ''}${clash ? ', double-booked' : ''}`}
                      title={`${l.loadNumber} · ${cityOnly(l.pickup)} → ${cityOnly(l.delivery)}`}
                    >
                      {!cutL && t.pu && <span className="tl-time">{format(t.pu, format(t.pu, 'm') === '0' ? 'h a' : 'h:mm a')}</span>}
                      <span className="tl-num mono">{l.loadNumber}</span>
                      <span className="tl-route">{cityOnly(l.pickup)} → {cityOnly(l.delivery)}</span>
                      {t.de && !cutR && <span className="tl-end">{format(t.de, isSameDay(t.de, t.pu || t.de) ? 'h a' : 'EEE h a')}</span>}
                    </button>
                  );
                })}
                {nowPct != null && <span className="tl-now" style={{ left: `${nowPct}%` }} aria-hidden="true" />}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Dispatch summary: who's free next */}
      {groupBy !== 'truck' && (busyRows.length > 0 || freeNow.length > 0 || noneRow) && (
        <div className="tl-foot">
          <Sparkles size={14} aria-hidden="true" />
          <span>
            {freeNow.length > 0 && <><strong>Free now:</strong> {freeNow.slice(0, 3).map(r => rowName(r, groupBy)).join(', ')}{freeNow.length > 3 ? ` +${freeNow.length - 3}` : ''}. </>}
            {busyRows.length > 0 && <><strong>Next free:</strong> {busyRows.slice(0, 2).map(r => `${rowName(r, groupBy)} ${whenFree(r.freeAt, now)}${r.freeWhere && r.freeWhere !== '—' ? ` in ${r.freeWhere}` : ''}`).join('; ')}.</>}
          </span>
          {noneRow && <Link to="/loads?driver=none" className="snap-link">{noneRow.count} unassigned →</Link>}
        </div>
      )}
    </div>
  );
}

function rowName(r, groupBy) {
  if (r.isNone) return 'Unassigned';
  return groupBy === 'truck' ? `Truck ${r.person.unitNumber}` : r.person.name;
}
