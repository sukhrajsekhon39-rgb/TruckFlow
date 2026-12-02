import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Search, X, AlertTriangle, ChevronUp, ChevronDown, ChevronsUpDown, Wallet } from 'lucide-react';
import { loadsApi } from '../utils/api';
import useDocumentTitle from '../utils/useDocumentTitle';
import EntityForm from './fleet/EntityForm';
import { statsFor, needsRenewal } from './fleet/fleetData';
import { LOADS_CHANGED } from './Reminders';
import './fleet/fleet.css';

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  useEffect(() => {
    const h = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, []);
  return isMobile;
}

// List page for drivers, trucks, trailers or brokers. Click a row for its page; edit and delete live there.
export default function EntityPage({ config }) {
  const { title, singular, api, path, Icon, columns, statusField, statuses, statusColors, expiries } = config;
  useDocumentTitle(title);
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState(null);
  const [loads, setLoads] = useState([]);
  const [adding, setAdding] = useState(false);
  const [returnTo, setReturnTo] = useState(null);
  const [search, setSearch] = useState('');

  const status = params.get('status') || '';
  const flag = params.get('flag') || '';          // 'renew' (expiring) or 'owed' (brokers)
  const sort = { key: params.get('sort') || columns[0].key, dir: params.get('dir') || 'asc' };
  const setParam = (k, v) => { const n = new URLSearchParams(params); v ? n.set(k, v) : n.delete(k); setParams(n, { replace: true }); };

  const fetchItems = useCallback(() => api.getAll().then(r => setItems(r.data)).catch(() => setItems(x => x || [])), [api]);
  useEffect(() => {
    fetchItems();
    const getLoads = () => loadsApi.list().then(setLoads).catch(() => {});
    getLoads();
    window.addEventListener(LOADS_CHANGED, getLoads);
    return () => window.removeEventListener(LOADS_CHANGED, getLoads);
  }, [fetchItems]);

  // The phone's + menu and the load form's "add these first" prompt link here with ?new=1
  useEffect(() => {
    if (params.get('new') !== '1') return;
    setAdding(true);
    const back = params.get('returnTo');
    setReturnTo(back && back.startsWith('/') && !back.startsWith('//') ? back : null);
    const n = new URLSearchParams(params); n.delete('new'); n.delete('returnTo');
    setParams(n, { replace: true });
  }, [params]); // eslint-disable-line

  const stats = useMemo(() => {
    const m = {};
    (items || []).forEach(it => { m[it._id] = statsFor(loads, config.loadKey, it._id); });
    return m;
  }, [items, loads, config.loadKey]);

  const q = search.trim().toLowerCase();
  const base = (items || []).filter(it => !q || config.searchText(it).toLowerCase().includes(q));
  const counts = { '': base.length };
  (statuses || []).forEach(s => { counts[s] = base.filter(it => it[statusField] === s).length; });
  const renewCount = expiries.length ? base.filter(it => needsRenewal(it, expiries)).length : 0;
  const owedCount = config.key === 'brokers' ? base.filter(it => stats[it._id]?.unpaid > 0).length : 0;

  const col = columns.find(c => c.key === sort.key) || columns[0];
  const shown = base
    .filter(it => !status || it[statusField] === status)
    .filter(it => flag !== 'renew' || needsRenewal(it, expiries))
    .filter(it => flag !== 'owed' || stats[it._id]?.unpaid > 0)
    .sort((a, b) => {
      if (!col.sort) return 0;
      const av = col.sort(a, stats[a._id] || {}), bv = col.sort(b, stats[b._id] || {});
      if (av === bv) return 0;
      if (av == null || av === '') return 1;
      if (bv == null || bv === '') return -1;
      return (av < bv ? -1 : 1) * (sort.dir === 'asc' ? 1 : -1);
    });

  const onSort = key => {
    const n = new URLSearchParams(params);
    n.set('sort', key);
    n.set('dir', sort.key === key && sort.dir === 'desc' ? 'asc' : sort.key === key ? 'desc' : (columns.find(c => c.key === key)?.align === 'right' ? 'desc' : 'asc'));
    setParams(n, { replace: true });
  };
  const open = it => navigate(`${path}/${it._id}`, { state: { from: location.search } });
  const anyFilter = !!(status || flag || q);
  const clearAll = () => { setSearch(''); setParams(new URLSearchParams(), { replace: true }); };

  if (!items) return <div className="page-loader"><div className="spinner" /></div>;

  return (
    <div className="page-enter">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h1 className="section-title"><span className="accent">{title}</span></h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginTop: 4 }}>{items.length} {items.length === 1 ? singular.toLowerCase() : title.toLowerCase()}</p>
        </div>
        <button className="btn btn-primary" style={isMobile ? { width: '100%', justifyContent: 'center' } : {}} onClick={() => setAdding(true)}>
          <Plus size={16} /> Add {singular}
        </button>
      </div>

      {items.length > 0 && (
        <>
          {/* Quick filters */}
          <div className="lf-tabs" role="tablist" aria-label="Filter">
            <button type="button" role="tab" aria-selected={!status && !flag} className={`lf-tab${!status && !flag ? ' is-on' : ''}`} onClick={() => { const n = new URLSearchParams(params); n.delete('status'); n.delete('flag'); setParams(n, { replace: true }); }}>
              All<span className="lf-count">{counts['']}</span>
            </button>
            {(statuses || []).map(s => (
              <button key={s} type="button" role="tab" aria-selected={status === s} className={`lf-tab has-st${status === s ? ' is-on' : ''}`} style={{ '--c': statusColors[s] }}
                onClick={() => { const n = new URLSearchParams(params); n.set('status', s); n.delete('flag'); setParams(n, { replace: true }); }}>
                <i />{s}<span className="lf-count">{counts[s]}</span>
              </button>
            ))}
            {renewCount > 0 && (
              <button type="button" role="tab" aria-selected={flag === 'renew'} className={`lf-tab is-alert${flag === 'renew' ? ' is-on' : ''}`}
                onClick={() => { const n = new URLSearchParams(params); flag === 'renew' ? n.delete('flag') : n.set('flag', 'renew'); n.delete('status'); setParams(n, { replace: true }); }}
                title={`${expiries.map(e => e.label).join(' or ')} expired or expiring within 30 days`}>
                <AlertTriangle size={13} /> Needs renewal<span className="lf-count">{renewCount}</span>
              </button>
            )}
            {owedCount > 0 && (
              <button type="button" role="tab" aria-selected={flag === 'owed'} className={`lf-tab${flag === 'owed' ? ' is-on' : ''}`}
                onClick={() => { const n = new URLSearchParams(params); flag === 'owed' ? n.delete('flag') : n.set('flag', 'owed'); setParams(n, { replace: true }); }}>
                <Wallet size={13} /> Owes you money<span className="lf-count">{owedCount}</span>
              </button>
            )}
          </div>

          <div className="lf-bar">
            <div className="search-bar lf-search">
              <Search size={15} />
              <input className="form-control" placeholder={`Search ${title.toLowerCase()}…`} value={search} onChange={e => setSearch(e.target.value)} aria-label={`Search ${title.toLowerCase()}`} />
              {search && <button type="button" className="lf-clear-x" onClick={() => setSearch('')} aria-label="Clear search"><X size={14} /></button>}
            </div>
            {anyFilter && <button type="button" className="lf-reset" onClick={clearAll}><X size={13} /> Clear filters</button>}
          </div>
        </>
      )}

      {shown.length === 0 ? (
        <div className="card empty-state" style={{ padding: 40 }}>
          <Icon size={30} />
          {items.length === 0 ? (
            <><h3>No {title.toLowerCase()} yet</h3><p>{config.emptyHint}</p>
              <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 12 }} onClick={() => setAdding(true)}><Plus size={14} /> Add {singular}</button></>
          ) : (
            <><h3>No {title.toLowerCase()} match</h3><p>Try a different search or filter.</p>
              <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }} onClick={clearAll}>Clear filters</button></>
          )}
        </div>
      ) : isMobile ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {shown.map(it => {
            const s = stats[it._id] || {};
            return (
              <Link key={it._id} to={`${path}/${it._id}`} state={{ from: location.search }} className="card lf-card">
                <div className="lf-card-top">
                  <span className="fl-card-name">{config.nameOf(it)}</span>
                  {needsRenewal(it, expiries) && <span className="lf-late" title="Needs renewal"><AlertTriangle size={12} /></span>}
                  {statusField && columns.find(c => c.key === 'status')?.render(it, s, config)}
                </div>
                {config.cardLine(it, s) && <div className="lf-card-meta"><span>{config.cardLine(it, s)}</span></div>}
                {columns.find(c => c.key === 'now') && <div style={{ marginTop: 8 }}>{columns.find(c => c.key === 'now').render(it, s, config)}</div>}
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          <div className="table-container">
            <table className="lf-table">
              <thead>
                <tr>
                  {columns.map(c => {
                    const on = sort.key === c.key;
                    const SortIcon = !on ? ChevronsUpDown : sort.dir === 'asc' ? ChevronUp : ChevronDown;
                    return (
                      <th key={c.key} style={c.align ? { textAlign: c.align } : undefined} aria-sort={c.sort ? (on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}>
                        {c.sort
                          ? <button type="button" className={`th-sort${on ? ' is-on' : ''}`} onClick={() => onSort(c.key)}>{c.label}<SortIcon size={12} /></button>
                          : c.label}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {shown.map(it => (
                  <tr key={it._id} className="lf-row" onClick={e => { if (!e.target.closest('a')) open(it); }}>
                    {columns.map((c, i) => (
                      <td key={c.key} style={c.align ? { textAlign: c.align } : undefined}>
                        {i === 0
                          ? <Link to={`${path}/${it._id}`} state={{ from: location.search }} className="fl-row-link">{c.render(it, stats[it._id] || {}, config)}</Link>
                          : c.render(it, stats[it._id] || {}, config)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {adding && (
        <EntityForm config={config} onClose={() => { setAdding(false); setReturnTo(null); }}
          onSaved={saved => {
            setAdding(false);
            if (returnTo) { navigate(returnTo, { replace: true }); return; }
            fetchItems();
            if (saved?._id) navigate(`${path}/${saved._id}`, { state: { from: location.search } });
          }} />
      )}
    </div>
  );
}
