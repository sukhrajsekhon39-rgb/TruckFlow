import React from 'react';
import { addDays, differenceInCalendarDays, format, startOfDay } from 'date-fns';
import { AlertTriangle } from 'lucide-react';
import { totalOf } from '../../utils/loadMeta';

// Numbers for a driver, truck, trailer or broker, worked out from the company's loads.

export const money = n => `$${Math.round(n || 0).toLocaleString('en-US')}`;
export const cityOf = p => [p?.city, p?.state].filter(Boolean).join(', ');
export const routeOf = l => `${cityOf(l.pickup) || '—'} → ${cityOf(l.delivery) || '—'}`;
const whenOf = l => (l.pickup?.scheduledTime || l.delivery?.scheduledTime || l.createdAt);

export function statsFor(loads, loadKey, id, now = new Date()) {
  const mine = loads.filter(l => l[loadKey]?._id === id);
  const since30 = addDays(now, -30);
  const recent = mine.filter(l => new Date(whenOf(l)) >= since30);
  const sum = (xs, f) => xs.reduce((s, l) => s + (f(l) || 0), 0);
  const miles = sum(mine, l => l.miles);
  const milesRevenue = sum(mine.filter(l => l.miles > 0), l => l.rate);

  // What they're doing now: on the road, else the next pickup
  const current = mine.find(l => l.status === 'In Transit')
    || mine.filter(l => l.status === 'Pending' && l.pickup?.scheduledTime && new Date(l.pickup.scheduledTime) >= startOfDay(now))
      .sort((a, b) => new Date(a.pickup.scheduledTime) - new Date(b.pickup.scheduledTime))[0]
    || null;

  // Money owed (for brokers): invoiced and not paid, and how much of it is past terms
  const unpaid = mine.filter(l => l.status === 'Invoiced');
  const overdue = unpaid.filter(l => {
    const sent = new Date(l.invoiceDate || l.delivery?.actualTime || l.delivery?.scheduledTime || l.updatedAt || l.createdAt);
    return differenceInCalendarDays(now, addDays(sent, l.broker?.paymentTerms || 30)) > 0;
  });

  const sorted = [...mine].sort((a, b) => new Date(whenOf(b)) - new Date(whenOf(a)));
  return {
    loads: sorted,
    count: mine.length,
    count30: recent.length,
    revenue: sum(mine, l => totalOf(l)),
    revenue30: sum(recent, l => totalOf(l)),
    miles,
    miles30: sum(recent, l => l.miles),
    rpm: miles ? milesRevenue / miles : null,
    last: sorted[0] ? new Date(whenOf(sorted[0])) : null,
    current,
    unpaid: sum(unpaid, l => totalOf(l)),
    unpaidCount: unpaid.length,
    overdue: sum(overdue, l => totalOf(l)),
    daysToPay: (() => {
      const paid = mine.filter(l => l.paidAt && l.invoiceDate);
      return paid.length ? Math.round(paid.reduce((s2, l) => s2 + (new Date(l.paidAt) - new Date(l.invoiceDate)) / 864e5, 0) / paid.length) : null;
    })(),
    paidCount: mine.filter(l => l.paidAt && l.invoiceDate).length,
    overdueCount: overdue.length,
  };
}

// ── Expiry dates (CDL, insurance, registration) ──
export const EXPIRY_SOON_DAYS = 30;
export function expiryState(date, now = new Date()) {
  if (!date) return null;
  const days = differenceInCalendarDays(new Date(date), startOfDay(now));
  return { days, level: days < 0 ? 'expired' : days <= EXPIRY_SOON_DAYS ? 'soon' : 'ok' };
}

export function ExpiryChip({ date, label, short }) {
  const st = expiryState(date);
  if (!st) return <span className="fl-muted">{short ? '—' : 'Not set'}</span>;
  const text = st.days < 0 ? `Expired ${format(new Date(date), 'MMM d')}`
    : st.days === 0 ? 'Expires today'
    : st.level === 'soon' ? `${st.days} day${st.days === 1 ? '' : 's'} left`
    : format(new Date(date), short ? 'MMM yyyy' : 'MMM d, yyyy');
  return (
    <span className={`fl-exp is-${st.level}`} title={label ? `${label}: ${format(new Date(date), 'MMM d, yyyy')}` : undefined}>
      {st.level !== 'ok' && <AlertTriangle size={12} />}{text}
    </span>
  );
}

// Does this item have anything expired or expiring soon?
export const needsRenewal = (item, expiries) => expiries.some(e => {
  const st = expiryState(item[e.key]);
  return st && st.level !== 'ok';
});

export function StatusPill({ status, colors }) {
  if (!status) return <span className="fl-muted">—</span>;
  return <span className="fl-status" style={{ '--c': colors?.[status] || 'var(--text-muted)' }}><i />{status}</span>;
}
