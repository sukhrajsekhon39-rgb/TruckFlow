import React from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { Users, Truck, Container, Building2 } from 'lucide-react';
import { driversApi, trucksApi, trailersApi, brokersApi } from '../../utils/api';
import { money, routeOf, ExpiryChip, StatusPill, expiryState } from './fleetData';

// Everything that differs between the Drivers, Trucks, Trailers and Brokers pages.

const fmtDate = d => (d ? format(new Date(d), 'MMM d, yyyy') : null);

// "On TF-00012 · Dallas → Denver" / "Next: Mon 8 AM" / "Available"
function Now({ stats }) {
  const l = stats.current;
  if (!l) return <span className="fl-avail">Available</span>;
  const moving = l.status === 'In Transit';
  return (
    <Link to={`/loads/${l._id}`} className="fl-now" onClick={e => e.stopPropagation()}>
      <span className={`fl-now-dot${moving ? ' is-moving' : ''}`} />
      <span>
        <strong>{moving ? 'On ' : 'Next: '}<span className="mono">{l.loadNumber}</span></strong>
        <small>{moving ? routeOf(l) : `${format(new Date(l.pickup.scheduledTime), 'EEE h:mm a')} · ${routeOf(l)}`}</small>
      </span>
    </Link>
  );
}

// Insurance and registration in one column: what needs attention, else when the next one is due
function Renewals({ item }) {
  const list = [['insuranceExpiry', 'Insurance'], ['registrationExpiry', 'Registration']]
    .map(([k, label]) => ({ k, label, st: expiryState(item[k]) })).filter(x => x.st);
  if (!list.length) return <span className="fl-muted">Not set</span>;
  const due = list.filter(x => x.st.level !== 'ok');
  if (due.length) {
    return <span className="fl-renew">{due.map(x => <span key={x.k}><small>{x.label}</small><ExpiryChip date={item[x.k]} label={x.label} short /></span>)}</span>;
  }
  const next = list.sort((a, b) => a.st.days - b.st.days)[0];
  return <span className="fl-muted">{next.label} {format(new Date(item[next.k]), 'MMM yyyy')}</span>;
}
const renewSort = t => {
  const days = ['insuranceExpiry', 'registrationExpiry'].map(k => expiryState(t[k])?.days).filter(d => d != null);
  return days.length ? Math.min(...days) : null;
};

const EQUIP_STATUS = ['Active', 'In Shop', 'Out of Service'];
const EQUIP_COLORS = { 'Active': 'var(--green)', 'In Shop': 'var(--yellow)', 'Out of Service': 'var(--red)' };

export const DRIVERS = {
  key: 'drivers', path: '/drivers', title: 'Drivers', singular: 'Driver', api: driversApi, loadKey: 'driver', Icon: Users,
  nameOf: d => d.name,
  statusField: 'status', statuses: ['Active', 'On Load', 'Inactive'],
  statusColors: { 'Active': 'var(--green)', 'On Load': 'var(--blue)', 'Inactive': 'var(--text-muted)' },
  expiries: [{ key: 'licenseExpiry', label: 'CDL' }],
  searchText: d => [d.name, d.phone, d.email, d.licenseNumber, d.homeBase].join(' '),
  emptyHint: 'Add the people who drive your loads. Their CDL expiry is tracked for you.',
  fields: [
    { key: 'name', label: 'Full Name', placeholder: 'John Smith', required: true, maxLength: 100 },
    { key: 'phone', label: 'Phone', type: 'tel', placeholder: '555-000-0000', checks: ['phone'] },
    { key: 'email', label: 'Email', type: 'email', placeholder: 'driver@email.com', checks: ['email'] },
    { key: 'licenseNumber', label: 'CDL Number', placeholder: 'CDL12345', upper: true, maxLength: 30 },
    { key: 'licenseExpiry', label: 'CDL Expiry', type: 'date' },
    { key: 'status', label: 'Status', type: 'select', options: ['Active', 'Inactive', 'On Load'] },
    { key: 'homeBase', label: 'Home Base', placeholder: 'Chicago, IL' },
    { key: 'notes', label: 'Notes', type: 'textarea', fullWidth: true },
  ],
  columns: [
    { key: 'name', label: 'Driver', sort: d => d.name?.toLowerCase(), render: d => <><div className="fl-name">{d.name}</div>{d.phone && <div className="fl-sub">{d.phone}</div>}</> },
    { key: 'status', label: 'Status', sort: d => d.status, render: (d, s, c) => <StatusPill status={d.status} colors={c.statusColors} /> },
    { key: 'now', label: 'Now', render: (d, s) => <Now stats={s} /> },
    { key: 'count30', label: 'Loads · 30d', align: 'right', sort: (d, s) => s.count30, render: (d, s) => s.count30 || '—' },
    { key: 'revenue30', label: 'Revenue · 30d', align: 'right', sort: (d, s) => s.revenue30, render: (d, s) => (s.revenue30 ? <span className="fl-money">{money(s.revenue30)}</span> : '—') },
    { key: 'licenseExpiry', label: 'CDL expiry', sort: d => (d.licenseExpiry ? +new Date(d.licenseExpiry) : null), render: d => <ExpiryChip date={d.licenseExpiry} label="CDL" short /> },
  ],
  cardLine: (d, s) => [d.phone, s.count30 ? `${s.count30} loads in 30 days` : null].filter(Boolean).join(' · '),
  details: d => [
    ['Phone', d.phone && <a href={`tel:${d.phone}`}>{d.phone}</a>],
    ['Email', d.email && <a href={`mailto:${d.email}`}>{d.email}</a>],
    ['CDL number', d.licenseNumber],
    ['Home base', d.homeBase],
    ['Added', fmtDate(d.createdAt)],
  ],
  loadsLink: d => `/loads?driver=${d._id}`,
};

export const TRUCKS = {
  key: 'trucks', path: '/trucks', title: 'Trucks', singular: 'Truck', api: trucksApi, loadKey: 'truck', Icon: Truck,
  nameOf: t => `Truck ${t.unitNumber}`,
  statusField: 'status', statuses: EQUIP_STATUS, statusColors: EQUIP_COLORS,
  expiries: [{ key: 'insuranceExpiry', label: 'Insurance' }, { key: 'registrationExpiry', label: 'Registration' }],
  searchText: t => [t.unitNumber, t.make, t.model, t.year, t.vin, t.licensePlate, t.state].join(' '),
  emptyHint: 'Add your power units. Insurance and registration dates are tracked for you.',
  fields: [
    { key: 'unitNumber', label: 'Unit #', placeholder: '101', required: true, maxLength: 30 },
    { key: 'year', label: 'Year', type: 'number', placeholder: '2022', checks: ['year'] },
    { key: 'make', label: 'Make', placeholder: 'Peterbilt' },
    { key: 'model', label: 'Model', placeholder: '389' },
    { key: 'vin', label: 'VIN', placeholder: '1XKWP9EX...', checks: ['vin'], upper: true, maxLength: 17 },
    { key: 'licensePlate', label: 'License Plate', upper: true, maxLength: 12 },
    { key: 'state', label: 'State', placeholder: 'IL', checks: ['state'], upper: true, maxLength: 2 },
    { key: 'mileage', label: 'Current Mileage', type: 'number', checks: ['wholeNumber'] },
    { key: 'nextServiceMiles', label: 'Next Service (miles)', type: 'number', checks: ['wholeNumber'] },
    { key: 'status', label: 'Status', type: 'select', options: EQUIP_STATUS },
    { key: 'insuranceExpiry', label: 'Insurance Expiry', type: 'date' },
    { key: 'registrationExpiry', label: 'Registration Expiry', type: 'date' },
    { key: 'notes', label: 'Notes', type: 'textarea', fullWidth: true },
  ],
  columns: [
    { key: 'unitNumber', label: 'Unit', sort: t => t.unitNumber, render: t => <><div className="fl-name mono">{t.unitNumber}</div><div className="fl-sub">{[t.year, t.make, t.model].filter(Boolean).join(' ') || '—'}</div></> },
    { key: 'status', label: 'Status', sort: t => t.status, render: (t, s, c) => <StatusPill status={t.status} colors={c.statusColors} /> },
    { key: 'now', label: 'Now', render: (t, s) => <Now stats={s} /> },
    { key: 'miles30', label: 'Miles · 30d', align: 'right', sort: (t, s) => s.miles30, render: (t, s) => (s.miles30 ? s.miles30.toLocaleString() : '—') },
    { key: 'service', label: 'Service', render: t => (t.nextServiceMiles && t.mileage ? <ServiceDue truck={t} /> : <span className="fl-muted">—</span>) },
    { key: 'renewals', label: 'Renewals', sort: renewSort, render: t => <Renewals item={t} /> },
  ],
  cardLine: t => [[t.year, t.make, t.model].filter(Boolean).join(' '), t.licensePlate].filter(Boolean).join(' · '),
  details: t => [
    ['Year / make / model', [t.year, t.make, t.model].filter(Boolean).join(' ')],
    ['VIN', t.vin && <span className="mono">{t.vin}</span>],
    ['Plate', [t.licensePlate, t.state].filter(Boolean).join(' · ')],
    ['Odometer', t.mileage ? `${Number(t.mileage).toLocaleString()} mi` : null],
    ['Next service', t.nextServiceMiles ? `${Number(t.nextServiceMiles).toLocaleString()} mi` : null],
    ['Added', fmtDate(t.createdAt)],
  ],
  loadsLink: t => `/loads?truck=${t._id}`,
};

function ServiceDue({ truck }) {
  const left = Number(truck.nextServiceMiles) - Number(truck.mileage);
  const level = left <= 0 ? 'expired' : left <= 2000 ? 'soon' : 'ok';
  return <span className={`fl-exp is-${level}`}>{left <= 0 ? `${Math.abs(left).toLocaleString()} mi overdue` : `in ${left.toLocaleString()} mi`}</span>;
}

export const TRAILERS = {
  key: 'trailers', path: '/trailers', title: 'Trailers', singular: 'Trailer', api: trailersApi, loadKey: 'trailer', Icon: Container,
  nameOf: t => `Trailer ${t.unitNumber}`,
  statusField: 'status', statuses: EQUIP_STATUS, statusColors: EQUIP_COLORS,
  expiries: [{ key: 'insuranceExpiry', label: 'Insurance' }, { key: 'registrationExpiry', label: 'Registration' }],
  searchText: t => [t.unitNumber, t.type, t.make, t.year, t.vin, t.licensePlate, t.state].join(' '),
  emptyHint: 'Add your trailers. Insurance and registration dates are tracked for you.',
  fields: [
    { key: 'unitNumber', label: 'Unit #', placeholder: 'T-201', required: true, maxLength: 30 },
    { key: 'type', label: 'Type', type: 'select', options: ['Dry Van', 'Reefer', 'Flatbed', 'Step Deck', 'Lowboy', 'Other'] },
    { key: 'length', label: 'Length (ft)', type: 'number', placeholder: '53', checks: ['positive', v => (!v || Number(v) <= 65 ? '' : 'Trailers are 65 ft or shorter.')] },
    { key: 'year', label: 'Year', type: 'number', checks: ['year'] },
    { key: 'make', label: 'Make', placeholder: 'Wabash' },
    { key: 'vin', label: 'VIN', checks: ['vin'], upper: true, maxLength: 17 },
    { key: 'licensePlate', label: 'License Plate', upper: true, maxLength: 12 },
    { key: 'state', label: 'State', placeholder: 'IL', checks: ['state'], upper: true, maxLength: 2 },
    { key: 'status', label: 'Status', type: 'select', options: EQUIP_STATUS },
    { key: 'insuranceExpiry', label: 'Insurance Expiry', type: 'date' },
    { key: 'registrationExpiry', label: 'Registration Expiry', type: 'date' },
    { key: 'notes', label: 'Notes', type: 'textarea', fullWidth: true },
  ],
  columns: [
    { key: 'unitNumber', label: 'Unit', sort: t => t.unitNumber, render: t => <><div className="fl-name mono">{t.unitNumber}</div><div className="fl-sub">{[t.type, t.length && `${t.length} ft`].filter(Boolean).join(' · ') || '—'}</div></> },
    { key: 'status', label: 'Status', sort: t => t.status, render: (t, s, c) => <StatusPill status={t.status} colors={c.statusColors} /> },
    { key: 'now', label: 'Now', render: (t, s) => <Now stats={s} /> },
    { key: 'count30', label: 'Loads · 30d', align: 'right', sort: (t, s) => s.count30, render: (t, s) => s.count30 || '—' },
    { key: 'renewals', label: 'Renewals', sort: renewSort, render: t => <Renewals item={t} /> },
  ],
  cardLine: t => [t.type, t.length && `${t.length} ft`, t.licensePlate].filter(Boolean).join(' · '),
  details: t => [
    ['Type', [t.type, t.length && `${t.length} ft`].filter(Boolean).join(' · ')],
    ['Year / make', [t.year, t.make].filter(Boolean).join(' ')],
    ['VIN', t.vin && <span className="mono">{t.vin}</span>],
    ['Plate', [t.licensePlate, t.state].filter(Boolean).join(' · ')],
    ['Added', fmtDate(t.createdAt)],
  ],
  loadsLink: t => `/loads?trailer=${t._id}`,
};

export const BROKERS = {
  key: 'brokers', path: '/brokers', title: 'Brokers', singular: 'Broker', api: brokersApi, loadKey: 'broker', Icon: Building2,
  nameOf: b => b.name,
  statusField: null,
  expiries: [],
  searchText: b => [b.name, b.contact, b.phone, b.email, b.mcNumber, b.address].join(' '),
  emptyHint: 'Add the brokers you haul for. Their payment terms decide when an invoice is overdue.',
  fields: [
    { key: 'name', label: 'Company Name', placeholder: 'Echo Global Logistics', required: true, maxLength: 120 },
    { key: 'contact', label: 'Contact Person', placeholder: 'Jane Doe' },
    { key: 'phone', label: 'Phone', type: 'tel', placeholder: '555-000-0000', checks: ['phone'] },
    { key: 'email', label: 'Email', type: 'email', placeholder: 'billing@broker.com', checks: ['email'] },
    { key: 'mcNumber', label: 'MC Number', placeholder: 'MC-123456', checks: ['mc'], upper: true, maxLength: 20 },
    { key: 'paymentTerms', label: 'Payment Terms (days)', type: 'number', placeholder: '30', checks: ['wholeNumber', v => (!v || Number(v) <= 180 ? '' : 'Use 180 days or fewer.')] },
    { key: 'address', label: 'Address', fullWidth: true },
    { key: 'notes', label: 'Notes', type: 'textarea', fullWidth: true },
  ],
  columns: [
    { key: 'name', label: 'Broker', sort: b => b.name?.toLowerCase(), render: b => <><div className="fl-name">{b.name}</div><div className="fl-sub">{[b.contact, b.mcNumber].filter(Boolean).join(' · ') || '—'}</div></> },
    { key: 'count', label: 'Loads', align: 'right', sort: (b, s) => s.count, render: (b, s) => s.count || '—' },
    { key: 'revenue', label: 'Revenue', align: 'right', sort: (b, s) => s.revenue, render: (b, s) => (s.revenue ? <span className="fl-money">{money(s.revenue)}</span> : '—') },
    { key: 'rpm', label: 'Avg $/mi', align: 'right', sort: (b, s) => s.rpm, render: (b, s) => (s.rpm ? `$${s.rpm.toFixed(2)}` : '—') },
    { key: 'unpaid', label: 'Owed to you', align: 'right', sort: (b, s) => s.unpaid, render: (b, s) => (s.unpaid ? <span>{money(s.unpaid)}{s.overdueCount > 0 && <span className="fl-exp is-expired" style={{ marginLeft: 8 }}>{s.overdueCount} late</span>}</span> : <span className="fl-muted">—</span>) },
    { key: 'paymentTerms', label: 'Pays in', sort: (b, s) => s.daysToPay ?? (b.paymentTerms || 30) + 1000, render: (b, s) => (
      <><div className={s.daysToPay != null && s.daysToPay > (b.paymentTerms || 30) ? 'fl-late' : ''}>{s.daysToPay != null ? `${s.daysToPay} days avg` : '—'}</div><div className="fl-sub">Net {b.paymentTerms || 30} terms</div></>
    ) },
    { key: 'last', label: 'Latest load', sort: (b, s) => (s.last ? +s.last : null), render: (b, s) => (s.last ? format(s.last, 'MMM d, yyyy') : <span className="fl-muted">None yet</span>) },
  ],
  cardLine: (b, s) => [b.contact, s.unpaid ? `${money(s.unpaid)} owed` : null].filter(Boolean).join(' · '),
  details: b => [
    ['Contact', b.contact],
    ['Phone', b.phone && <a href={`tel:${b.phone}`}>{b.phone}</a>],
    ['Email', b.email && <a href={`mailto:${b.email}`}>{b.email}</a>],
    ['MC number', b.mcNumber],
    ['Payment terms', `Net ${b.paymentTerms || 30} days`],
    ['Address', b.address],
    ['Added', fmtDate(b.createdAt)],
  ],
  loadsLink: b => `/loads?broker=${b._id}`,
};
