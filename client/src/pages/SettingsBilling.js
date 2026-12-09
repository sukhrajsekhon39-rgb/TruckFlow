import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { Receipt, Landmark, UsersRound, Save, Send, X, Trash2, Clock, Check, Eye } from 'lucide-react';
import { authApi, invoicesApi, apiError } from '../utils/api';
import PdfViewerModal from '../components/PdfViewerModal';
import { useAuth } from '../auth/AuthContext';
import { rules } from '../utils/validate';

// Settings sections for getting paid (invoices, factoring) and for the team.
// Section and Field match the look of the rest of Settings.

export function Section({ icon: Icon, title, sub, children }) {
  return (
    <section className="card settings-card">
      <div className="settings-head">
        <span className="settings-icon"><Icon size={17} strokeWidth={1.8} /></span>
        <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
      </div>
      {children}
    </section>
  );
}

function Field({ id, label, error, hint, children }) {
  return (
    <div className={`form-group${error ? ' has-error' : ''}`} data-field={id}>
      <label className="form-label" htmlFor={id}>{label}</label>
      {children}
      {error ? <div className="field-error" role="alert">{error}</div> : hint ? <div className="settings-hint">{hint}</div> : null}
    </div>
  );
}

// ── Invoice style ──
// Same content in every style; the PDFs are drawn by server/utils/invoicePdf.js (TEMPLATES).
// Each card is a small sketch of the page in that style's colours.
const STYLES = [
  { id: 'obsidian', name: 'Obsidian', blurb: 'Black bands, champagne gold, serif type',
    v: { page: '#FFFFFF', band: '#0A0A0B', edge: '#C9A86C', head: '#FFFFFF', accent: '#C9A86C', ink: '#111113', total: '#0A0A0B', serif: true } },
  { id: 'classic', name: 'Classic', blurb: 'Navy on white, a framed page, traditional serif',
    v: { page: '#FFFFFF', band: 'transparent', edge: '#1F2A44', head: '#1F2A44', accent: '#9C2F2F', ink: '#1F2A44', total: 'outline', frame: '#1F2A44', serif: true } },
  { id: 'minimal', name: 'Minimal', blurb: 'Black and white, clean sans-serif, no boxes',
    v: { page: '#FFFFFF', band: 'transparent', edge: '#111111', head: '#111111', accent: '#8A8A8A', ink: '#111111', total: 'rule' } },
  { id: 'highway', name: 'Highway', blurb: 'Deep blue and amber, diagonal stripes',
    v: { page: '#FFFFFF', band: '#123A5C', edge: '#F2A900', head: '#FFFFFF', accent: '#F2A900', ink: '#123A5C', total: '#F2A900', pattern: 'stripes' } },
  { id: 'ledger', name: 'Ledger', blurb: 'Cream paper, forest green, dotted grid',
    v: { page: '#F8F4EA', band: 'transparent', edge: '#1F3A2C', head: '#1F3A2C', accent: '#B08A3E', ink: '#1F3A2C', total: '#1F3A2C', pattern: 'dots', serif: true } },
  { id: 'terrain', name: 'Terrain', blurb: 'Slate and copper, topographic lines',
    v: { page: '#FFFFFF', band: '#2B3138', edge: '#C46A35', head: '#FFFFFF', accent: '#E09163', ink: '#2B3138', total: '#2B3138', pattern: 'contours', serif: true } },
];

function StyleSketch({ v }) {
  const style = {
    '--pg': v.page, '--band': v.band, '--edge': v.edge, '--head': v.head, '--acc': v.accent, '--ink': v.ink,
    '--tot': v.total === 'outline' || v.total === 'rule' ? 'transparent' : v.total, '--frame': v.frame || 'transparent',
  };
  return (
    <span className={`inv-sketch${v.pattern ? ` has-${v.pattern}` : ''}${v.serif ? ' is-serif' : ''} total-${v.total === 'outline' || v.total === 'rule' ? v.total : 'fill'}`} style={style} aria-hidden="true">
      <span className="inv-sk-head"><b>Aa</b><i /></span>
      <span className="inv-sk-cols"><i /><i /></span>
      <span className="inv-sk-lines"><i /><i /><i /></span>
      <span className="inv-sk-total" />
      <span className="inv-sk-foot" />
    </span>
  );
}

export function InvoiceStyleSection() {
  const { company, user, setCompany } = useAuth();
  const isOwner = user?.role === 'owner';
  const current = company?.invoice?.template || 'obsidian';
  const [saving, setSaving] = useState('');
  const [previewing, setPreviewing] = useState('');
  const [viewer, setViewer] = useState(null);

  const choose = async id => {
    if (!isOwner || id === current || saving) return;
    setSaving(id);
    try {
      const { data } = await authApi.updateCompany({ invoice: { template: id } });
      setCompany(data.company);
      toast.success(`Invoices will use the ${STYLES.find(s => s.id === id)?.name} style`);
    } catch (err) { toast.error(apiError(err)); } finally { setSaving(''); }
  };
  const preview = async id => {
    setPreviewing(id);
    try {
      const { data } = await invoicesApi.preview(id);
      setViewer({ url: URL.createObjectURL(data), filename: `Invoice style - ${STYLES.find(s => s.id === id)?.name}.pdf` });
    } catch (err) { toast.error(apiError(err, 'Couldn’t make the preview. Try again.')); } finally { setPreviewing(''); }
  };
  const closeViewer = () => { if (viewer?.url) URL.revokeObjectURL(viewer.url); setViewer(null); };
  const downloadViewer = () => { const a = document.createElement('a'); a.href = viewer.url; a.download = viewer.filename; a.click(); };

  return (
    <Section icon={Receipt} title="Invoice style" sub="How your invoice PDFs look. Every style has the same details; only the design changes.">
      <div className="inv-styles" role="radiogroup" aria-label="Invoice style">
        {STYLES.map(s => {
          const on = s.id === current;
          return (
            <div key={s.id} className={`inv-style${on ? ' is-on' : ''}`}>
              <button type="button" role="radio" aria-checked={on} className="inv-style-pick" onClick={() => choose(s.id)} disabled={!isOwner || !!saving}>
                <StyleSketch v={s.v} />
                <span className="inv-style-text">
                  <strong>{s.name}{on && <span className="inv-style-check"><Check size={12} strokeWidth={2.6} /></span>}</strong>
                  <small>{s.blurb}</small>
                </span>
                {saving === s.id && <span className="inv-style-saving"><span className="spinner" /></span>}
              </button>
              <button type="button" className="inv-style-preview" onClick={() => preview(s.id)} disabled={!!previewing}>
                {previewing === s.id ? <span className="spinner" /> : <Eye size={13} />} Preview
              </button>
            </div>
          );
        })}
      </div>
      {!isOwner && <div className="settings-hint">Only the account owner can change the invoice style.</div>}
      {viewer && <PdfViewerModal url={viewer.url} filename={viewer.filename} onClose={closeViewer} onDownload={downloadViewer} />}
    </Section>
  );
}

// ── Invoices & payment ──
export function InvoicingSection() {
  const { company, user, setCompany } = useAuth();
  const isOwner = user?.role === 'owner';
  const [f, setF] = useState(() => ({ ...company?.invoice }));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { setF({ ...company?.invoice }); }, [company?.invoice]);
  const set = k => e => { setF(v => ({ ...v, [k]: e.target.value })); setErrors(x => ({ ...x, [k]: undefined })); };

  const save = async e => {
    e.preventDefault();
    const x = {};
    const n = (k, min, max, label) => {
      const v = String(f[k] ?? '').trim();
      if (v === '') return;
      const num = Number(v);
      if (!Number.isFinite(num) || num < min || num > max) x[k] = `${label} must be between ${min} and ${max}.`;
    };
    n('terms', 0, 180, 'Payment terms'); n('detentionRate', 0, 1000, 'Detention rate'); n('freeTimeHours', 0, 12, 'Free time');
    setErrors(x);
    if (Object.keys(x).length) return;
    setSaving(true);
    try {
      const { data } = await authApi.updateCompany({ invoice: f });
      setCompany(data.company);
      toast.success('Invoice settings saved');
    } catch (err) {
      const field = err.response?.data?.field;
      if (field) setErrors({ [field]: apiError(err) }); else toast.error(apiError(err));
    } finally { setSaving(false); }
  };

  return (
    <Section icon={Receipt} title="Invoices & payment" sub="What your invoices say, and how detention is charged.">
      <form onSubmit={save} className="settings-form">
        <fieldset disabled={!isOwner} className="settings-fieldset">
          <div className="grid-3">
            <Field id="terms" label="Payment terms (days)" error={errors.terms} hint="Used when a broker has none set">
              <input id="terms" className="form-control" inputMode="numeric" value={f.terms ?? ''} onChange={set('terms')} placeholder="30" />
            </Field>
            <Field id="detentionRate" label="Detention ($ / hour)" error={errors.detentionRate} hint="After the free time">
              <input id="detentionRate" className="form-control" inputMode="decimal" value={f.detentionRate || ''} onChange={set('detentionRate')} placeholder="50" />
            </Field>
            <Field id="freeTimeHours" label="Free time (hours)" error={errors.freeTimeHours} hint="Industry standard is 2">
              <input id="freeTimeHours" className="form-control" inputMode="decimal" value={f.freeTimeHours ?? ''} onChange={set('freeTimeHours')} placeholder="2" />
            </Field>
          </div>
          <Field id="remitTo" label="Payment instructions" hint="Printed under “Remit payment to” when you’re paid directly (not factored). Bank details, a mailing address, or both.">
            <textarea id="remitTo" className="form-control" rows={3} maxLength={600} value={f.remitTo || ''} onChange={set('remitTo')} placeholder={'Smith Trucking LLC\nBank: First National · Routing 000000000 · Account 0000000\nor mail checks to 123 Main St, Chicago, IL 60601'} />
          </Field>
          <Field id="note" label="Note at the bottom of invoices" hint="Optional. For example: “Questions? Call Jordan at 555-123-4567.”">
            <input id="note" className="form-control" maxLength={500} value={f.note || ''} onChange={set('note')} />
          </Field>
        </fieldset>
        {isOwner
          ? <div><button className="btn btn-primary" disabled={saving}>{saving ? <div className="spinner" /> : <Save size={15} />} Save invoice settings</button></div>
          : <div className="settings-hint">Only the account owner can change invoice settings.</div>}
      </form>
    </Section>
  );
}

// ── Factoring ──
export function FactoringSection() {
  const { company, user, setCompany } = useAuth();
  const isOwner = user?.role === 'owner';
  const [f, setF] = useState(() => ({ ...company?.factoring }));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { setF({ ...company?.factoring }); }, [company?.factoring]);
  const set = k => e => { setF(v => ({ ...v, [k]: e.target.value })); setErrors(x => ({ ...x, [k]: undefined })); };

  const save = async (e, next = f) => {
    e?.preventDefault();
    const x = {};
    if (next.enabled && !String(next.name || '').trim()) x.factoringName = 'Enter the factoring company’s name.';
    const badEmail = rules.email(next.email);
    if (badEmail) x.factoringEmail = badEmail;
    if (String(next.feePct ?? '').trim() !== '' && !(Number(next.feePct) >= 0 && Number(next.feePct) <= 20)) x.feePct = 'Use a fee between 0 and 20%.';
    setErrors(x);
    if (Object.keys(x).length) return false;
    setSaving(true);
    try {
      const { data } = await authApi.updateCompany({ factoring: next });
      setCompany(data.company);
      toast.success(next.enabled ? 'Factoring saved' : 'Factoring turned off');
      return true;
    } catch (err) {
      const field = err.response?.data?.field;
      if (field) setErrors({ [field]: apiError(err) }); else toast.error(apiError(err));
      return false;
    } finally { setSaving(false); }
  };
  const toggle = async () => {
    const next = { ...f, enabled: !f.enabled };
    setF(next);
    if (!next.enabled || (next.name || '').trim()) await save(null, next);
  };

  return (
    <Section icon={Landmark} title="Factoring" sub="If you sell your invoices to a factoring company, they’re assigned to the factor, who is paid by the broker.">
      <label className="switch-row">
        <span>
          <strong>I use a factoring company</strong>
          <small>New loads are factored by default; you can switch it off on any load.</small>
        </span>
        <button type="button" role="switch" aria-checked={!!f.enabled} className={`switch${f.enabled ? ' is-on' : ''}`} onClick={toggle} disabled={!isOwner || saving}>
          <span className="sr-only">Use factoring</span><i />
        </button>
      </label>
      {f.enabled && (
        <form onSubmit={save} className="settings-form">
          <fieldset disabled={!isOwner} className="settings-fieldset">
            <div className="grid-2">
              <Field id="factoringName" label="Factoring company" error={errors.factoringName}>
                <input id="factoringName" className="form-control" maxLength={120} value={f.name || ''} onChange={set('name')} placeholder="RTS Financial" />
              </Field>
              <Field id="factoringEmail" label="Email for invoices" error={errors.factoringEmail} hint="Where “Email invoice” sends factored loads">
                <input id="factoringEmail" className="form-control" type="email" value={f.email || ''} onChange={set('email')} placeholder="invoices@factor.com" />
              </Field>
              <Field id="factoringPhone" label="Phone">
                <input id="factoringPhone" className="form-control" maxLength={40} value={f.phone || ''} onChange={set('phone')} />
              </Field>
              <Field id="feePct" label="Fee (%)" error={errors.feePct} hint="Shows what you receive on each load">
                <input id="feePct" className="form-control" inputMode="decimal" value={f.feePct ?? ''} onChange={set('feePct')} placeholder="3" />
              </Field>
            </div>
            <Field id="factoringAddress" label="Remit-to address" hint="Printed on invoices as where payment goes">
              <input id="factoringAddress" className="form-control" maxLength={300} value={f.address || ''} onChange={set('address')} placeholder="PO Box 0000, City, ST 00000" />
            </Field>
            <Field id="noa" label="Notice of assignment (optional)" hint="Printed on every factored invoice. Leave blank for standard wording.">
              <textarea id="noa" className="form-control" rows={2} maxLength={800} value={f.noa || ''} onChange={set('noa')} />
            </Field>
          </fieldset>
          {isOwner && <div><button className="btn btn-primary" disabled={saving}>{saving ? <div className="spinner" /> : <Save size={15} />} Save factoring</button></div>}
        </form>
      )}
    </Section>
  );
}

// ── Team ──
export function TeamSection() {
  const { user } = useAuth();
  const isOwner = user?.role === 'owner';
  const [team, setTeam] = useState(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => authApi.team().then(r => setTeam(r.data)).catch(() => setTeam({ members: [], invites: [] }));
  useEffect(() => { load(); }, []);

  const invite = async e => {
    e.preventDefault();
    const bad = rules.required(email, 'Email') || rules.email(email);
    if (bad) { setError(bad); return; }
    setBusy(true); setError('');
    try {
      await authApi.invite(email.trim());
      toast.success(`Invite sent to ${email.trim()}`);
      setEmail('');
      load();
    } catch (err) { setError(apiError(err)); } finally { setBusy(false); }
  };
  const cancel = async inv => {
    try { await authApi.cancelInvite(inv.id); toast.success('Invite cancelled'); load(); } catch (err) { toast.error(apiError(err)); }
  };
  const remove = async m => {
    if (!window.confirm(`Remove ${m.name} from your team? They’ll be signed out and lose access.`)) return;
    try { await authApi.removeMember(m.id); toast.success(`${m.name} removed`); load(); } catch (err) { toast.error(apiError(err)); }
  };

  return (
    <Section icon={UsersRound} title="Team" sub="Everyone here sees and works on the same loads, drivers and invoices. Only the owner can change company settings.">
      {!team ? <div className="spinner" /> : (
        <ul className="team-list">
          {team.members.map(m => (
            <li key={m.id}>
              <span className="team-avatar">{(m.name || '?').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()}</span>
              <span className="team-who"><strong>{m.name}{m.you ? ' (you)' : ''}</strong><small>{m.email}</small></span>
              <span className={`team-role${m.role === 'owner' ? ' is-owner' : ''}`}>{m.role === 'owner' ? 'Owner' : 'Member'}</span>
              {isOwner && !m.you && m.role !== 'owner' && <button type="button" className="btn btn-ghost btn-icon btn-sm" style={{ color: 'var(--red)' }} onClick={() => remove(m)} aria-label={`Remove ${m.name}`}><Trash2 size={14} /></button>}
            </li>
          ))}
          {team.invites.map(inv => (
            <li key={inv.id} className="is-invite">
              <span className="team-avatar is-invite"><Clock size={14} /></span>
              <span className="team-who"><strong>{inv.email}</strong><small>Invited {format(new Date(inv.createdAt), 'MMM d')} · expires {format(new Date(inv.expiresAt), 'MMM d')}</small></span>
              <span className="team-role">Pending</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => cancel(inv)} aria-label={`Cancel invite for ${inv.email}`}><X size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      {isOwner ? (
        <form onSubmit={invite} className="team-invite">
          <div className={`form-group${error ? ' has-error' : ''}`} style={{ flex: 1 }}>
            <label className="form-label" htmlFor="invite-email">Invite someone</label>
            <input id="invite-email" className="form-control" type="email" value={email} onChange={e => { setEmail(e.target.value); setError(''); }} placeholder="dispatcher@company.com" />
            {error && <div className="field-error" role="alert">{error}</div>}
          </div>
          <button className="btn btn-primary" disabled={busy}>{busy ? <div className="spinner" /> : <Send size={15} />} Send invite</button>
        </form>
      ) : <div className="settings-hint">Ask the account owner to invite more people.</div>}
    </Section>
  );
}
