import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays, addHours, differenceInCalendarDays, format, isSameDay, startOfDay } from 'date-fns';
import { MapPin, Flag, ArrowRight, FileText, Hourglass, AlertTriangle, Contact, ShieldCheck, ClipboardCheck } from 'lucide-react';
import { loadsApi, driversApi, trucksApi, trailersApi, takeBootFleet } from '../utils/api';
import { LOADS_CHANGED } from './Reminders';
import { totalOf } from '../utils/loadMeta';
import './dashboard-snapshot.css';

// The bottom of the dashboard: what's coming up, what money is waiting, and what's about to expire.

const money = n => `$${Math.round(n || 0).toLocaleString('en-US')}`;
const place = p => [p?.city, p?.state].filter(Boolean).join(', ');
const UPCOMING_HOURS = 48;
const EXPIRY_DAYS = 30;

// ── Up next: pickups and deliveries in the next two days ──
function UpNext({ loads, now }) {
  const until = addHours(now, UPCOMING_HOURS);
  const events = [];
  for (const l of loads) {
    if (['Invoiced', 'Paid'].includes(l.status)) continue;
    const pu = l.pickup?.scheduledTime && new Date(l.pickup.scheduledTime);
    const de = l.delivery?.scheduledTime && new Date(l.delivery.scheduledTime);
    if (pu && l.status === 'Pending' && pu >= now && pu <= until) events.push({ l, kind: 'pickup', at: pu });
    if (de && l.status !== 'Delivered' && de >= now && de <= until) events.push({ l, kind: 'delivery', at: de });
  }
  events.sort((a, b) => a.at - b.at);
  const shown = events.slice(0, 6);
  const dayLabel = d => (isSameDay(d, now) ? 'Today' : isSameDay(d, addDays(now, 1)) ? 'Tomorrow' : format(d, 'EEEE'));
  let lastDay = null;

  return (
    <section className="card snap-card" aria-labelledby="snap-next">
      <div className="snap-head">
        <h2 id="snap-next">Up next</h2>
        <Link to="/calendar" className="snap-link">Calendar <ArrowRight size={13} /></Link>
      </div>
      {!shown.length ? (
        <div className="snap-empty">
          Nothing scheduled in the next two days.
          <Link to="/loads?new=1" className="snap-link">Add a load <ArrowRight size={13} /></Link>
        </div>
      ) : (
        <ol className="snap-agenda">
          {shown.map(({ l, kind, at }) => {
            const day = dayLabel(at);
            const header = day !== lastDay ? day : null;
            lastDay = day;
            const Icon = kind === 'pickup' ? MapPin : Flag;
            return (
              <React.Fragment key={`${l._id}-${kind}`}>
                {header && <li className="snap-day" aria-hidden="true">{header}</li>}
                <li>
                  <Link to={`/loads/${l._id}`} className={`snap-event is-${kind}`}>
                    <span className="snap-time">{format(at, 'h:mm')}<small>{format(at, 'a')}</small></span>
                    <span className="snap-kind"><Icon size={13} strokeWidth={2.2} /></span>
                    <span className="snap-event-text">
                      <strong>{kind === 'pickup' ? 'Pickup' : 'Delivery'} · {place(kind === 'pickup' ? l.pickup : l.delivery) || '—'}</strong>
                      <small><span className="mono">{l.loadNumber}</span>{l.driver?.name ? ` · ${l.driver.name}` : ' · No driver yet'}</small>
                    </span>
                    <span className="sr-only">{day}</span>
                  </Link>
                </li>
              </React.Fragment>
            );
          })}
        </ol>
      )}
      {events.length > shown.length && (
        <div className="snap-foot">+{events.length - shown.length} more in the next two days</div>
      )}
    </section>
  );
}

// ── Getting paid: ready to invoice, waiting on payment, past due ──
function GettingPaid({ loads, now }) {
  const ready = loads.filter(l => l.status === 'Delivered');
  const invoiced = loads.filter(l => l.status === 'Invoiced').map(l => {
    const sent = new Date(l.invoiceDate || l.delivery?.actualTime || l.delivery?.scheduledTime || l.updatedAt || l.createdAt);
    const terms = l.broker?.paymentTerms || 30;
    const due = addDays(sent, terms);
    return { l, due, late: differenceInCalendarDays(now, due) };
  });
  const overdue = invoiced.filter(x => x.late > 0).sort((a, b) => b.late - a.late);
  const waiting = invoiced.filter(x => x.late <= 0);
  const sum = xs => xs.reduce((s, x) => s + totalOf(x.l || x), 0);
  const total = sum(ready) + sum(invoiced);
  const nextDue = waiting.sort((a, b) => a.due - b.due)[0];

  const rows = [
    { key: 'ready', label: 'Ready to invoice', sub: `${ready.length} delivered load${ready.length === 1 ? '' : 's'}`, amount: sum(ready), Icon: FileText, to: '/loads?status=Delivered', tone: 'green' },
    { key: 'wait', label: 'Waiting on payment', sub: nextDue ? `Next due ${format(nextDue.due, 'MMM d')}` : `${waiting.length} invoice${waiting.length === 1 ? '' : 's'}`, amount: sum(waiting), Icon: Hourglass, to: '/loads?status=Invoiced', tone: 'gold' },
    { key: 'late', label: 'Past due', sub: overdue.length ? `${overdue.length} invoice${overdue.length === 1 ? '' : 's'} past terms` : 'Nothing overdue', amount: sum(overdue), Icon: AlertTriangle, to: '/loads?status=Invoiced', tone: overdue.length ? 'red' : 'muted' },
  ];

  return (
    <section className="card snap-card" aria-labelledby="snap-paid">
      <div className="snap-head">
        <h2 id="snap-paid">Getting paid</h2>
        <span className="snap-total"><small>Outstanding</small>{money(total)}</span>
      </div>
      <div className="snap-money">
        {rows.map(({ key, label, sub, amount, Icon, to, tone }) => (
          <Link key={key} to={to} className={`snap-money-row tone-${tone}`}>
            <span className="snap-money-icon"><Icon size={15} /></span>
            <span className="snap-money-text"><strong>{label}</strong><small>{sub}</small></span>
            <span className="snap-money-amt">{money(amount)}</span>
          </Link>
        ))}
      </div>
      {overdue.length > 0 && (
        <ul className="snap-overdue" aria-label="Past-due invoices">
          {overdue.slice(0, 3).map(({ l, late }) => (
            <li key={l._id}>
              <Link to={`/loads/${l._id}`}>
                <span className="mono">{l.loadNumber}</span>
                <span className="snap-overdue-who">{l.broker?.name || 'No broker'}</span>
                <span className="snap-overdue-late">{late}d late</span>
                <strong>{money(totalOf(l))}</strong>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Expiring soon: CDLs, insurance and registration in the next 30 days (or already expired) ──
function ExpiringSoon({ drivers, trucks, trailers, now }) {
  const today = startOfDay(now);
  const items = [];
  const add = (date, what, who, to, Icon) => {
    if (!date) return;
    const d = new Date(date);
    const days = differenceInCalendarDays(d, today);
    if (days <= EXPIRY_DAYS) items.push({ days, what, who, to, Icon, key: `${to}-${what}-${who}` });
  };
  drivers.forEach(d => add(d.licenseExpiry, 'CDL', d.name, '/drivers', Contact));
  trucks.forEach(t => {
    add(t.insuranceExpiry, 'Insurance', `Truck ${t.unitNumber}`, '/trucks', ShieldCheck);
    add(t.registrationExpiry, 'Registration', `Truck ${t.unitNumber}`, '/trucks', ClipboardCheck);
  });
  trailers.forEach(t => {
    add(t.insuranceExpiry, 'Insurance', `Trailer ${t.unitNumber}`, '/trailers', ShieldCheck);
    add(t.registrationExpiry, 'Registration', `Trailer ${t.unitNumber}`, '/trailers', ClipboardCheck);
  });
  if (!items.length) return null;
  items.sort((a, b) => a.days - b.days);
  const label = d => (d < 0 ? `Expired ${-d}d ago` : d === 0 ? 'Expires today' : `${d} day${d === 1 ? '' : 's'} left`);

  return (
    <section className="card snap-expiry" aria-labelledby="snap-exp">
      <h2 id="snap-exp">Expiring soon</h2>
      <ul>
        {items.slice(0, 6).map(({ key, days, what, who, to, Icon }) => (
          <li key={key}>
            <Link to={to} className={days < 0 ? 'is-expired' : days <= 7 ? 'is-close' : ''}>
              <Icon size={14} />
              <span><strong>{who}</strong> {what}</span>
              <em>{label(days)}</em>
            </Link>
          </li>
        ))}
      </ul>
      {items.length > 6 && <span className="snap-foot">+{items.length - 6} more</span>}
    </section>
  );
}

export default function DashboardSnapshot({ isMobile }) {
  const [data, setData] = useState(null);
  const now = new Date();

  useEffect(() => {
    const load = () => Promise.all([
      loadsApi.list(), takeBootFleet() || Promise.all([driversApi.getAll(), trucksApi.getAll(), trailersApi.getAll()]),
    ]).then(([l, [d, t, tr]]) => setData({ loads: l, drivers: d.data, trucks: t.data, trailers: tr.data }))
      .catch(() => setData({ loads: [], drivers: [], trucks: [], trailers: [] }));
    load();
    window.addEventListener(LOADS_CHANGED, load);
    return () => window.removeEventListener(LOADS_CHANGED, load);
  }, []);

  if (!data) return <div className="card" style={{ display: 'flex', justifyContent: 'center', padding: 30 }}><div className="spinner" /></div>;

  return (
    <>
      <ExpiringSoon drivers={data.drivers} trucks={data.trucks} trailers={data.trailers} now={now} />
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 14 }}>
        <UpNext loads={data.loads} now={now} />
        <GettingPaid loads={data.loads} now={now} />
      </div>
    </>
  );
}
