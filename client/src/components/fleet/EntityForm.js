import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { check, focusFirstError } from '../../utils/validate';
import DateTimePicker from '../DateTimePicker';
import Select from '../Select';

// Add / edit form for a driver, truck, trailer or broker
export default function EntityForm({ config, item, onClose, onSaved }) {
  const { fields, api, singular } = config;
  const editing = !!item?._id;
  const [form, setForm] = useState(() => (item ? { ...item } : {}));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  useEffect(() => {
    const h = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, []);

  const setField = (key, val) => {
    setForm(v => ({ ...v, [key]: val }));
    setErrors(x => (x[key] ? { ...x, [key]: undefined } : x));
  };

  const save = async e => {
    e?.preventDefault();
    const x = {};
    for (const f of fields) {
      const msg = check(form[f.key], [...(f.required ? ['required'] : []), ...(f.checks || [])], f.label);
      if (msg) x[f.key] = msg;
    }
    setErrors(x);
    if (Object.keys(x).length) { focusFirstError(x); return; }
    setSaving(true);
    try {
      // Trim text and write codes the way they're usually written
      const clean = {};
      for (const f of fields) {
        let v = form[f.key];
        if (typeof v === 'string') v = v.trim();
        if (f.upper && v) v = String(v).toUpperCase();
        clean[f.key] = v === '' ? null : v;
      }
      const res = editing ? await api.update(item._id, clean) : await api.create(clean);
      toast.success(`${singular} ${editing ? 'updated' : 'added'}`);
      onSaved(res.data);
    } catch (err) {
      const field = err.response?.data?.field;
      const msg = err.response?.data?.error || 'Couldn’t save. Try again.';
      if (field && fields.some(f => f.key === field)) { setErrors({ [field]: msg }); focusFirstError({ [field]: msg }); }
      else toast.error(msg);
    } finally { setSaving(false); }
  };

  const renderField = f => (
    <div key={f.key} data-field={f.key} className={`form-group${errors[f.key] ? ' has-error' : ''}`} style={!isMobile && f.fullWidth ? { gridColumn: '1/-1' } : undefined}>
      <label className="form-label" htmlFor={`ef-${f.key}`}>{f.label}{f.required && <span className="req" aria-hidden="true"> *</span>}</label>
      {f.type === 'select' ? (
        <Select value={form[f.key] || ''} onChange={val => setField(f.key, val)} aria-label={f.label}>
          <option value="">Select...</option>
          {f.options.map(o => <option key={o}>{o}</option>)}
        </Select>
      ) : f.type === 'textarea' ? (
        <textarea id={`ef-${f.key}`} className="form-control" rows={3} value={form[f.key] || ''} onChange={e => setField(f.key, e.target.value)} placeholder={f.placeholder} maxLength={2000} />
      ) : f.type === 'date' ? (
        <DateTimePicker mode="date" value={form[f.key] || ''} onChange={val => setField(f.key, val)} />
      ) : (
        <input id={`ef-${f.key}`} className="form-control" type={f.type === 'number' ? 'text' : (f.type || 'text')}
          inputMode={f.type === 'number' ? 'decimal' : f.inputMode} value={form[f.key] ?? ''} placeholder={f.placeholder}
          maxLength={f.maxLength || 200} aria-invalid={!!errors[f.key]} aria-describedby={errors[f.key] ? `ef-${f.key}-err` : undefined}
          onChange={e => setField(f.key, e.target.value)} />
      )}
      {errors[f.key] && <div className="field-error" id={`ef-${f.key}-err`} role="alert">{errors[f.key]}</div>}
    </div>
  );

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-header">
          <h2 style={{ fontSize: isMobile ? 16 : 18 }}>{editing ? `Edit ${config.nameOf(item)}` : `Add ${singular}`}</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <form id="entity-form" className="modal-body" onSubmit={save} noValidate>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 12 }}>
            {fields.map(renderField)}
          </div>
        </form>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" form="entity-form" className="btn btn-primary" disabled={saving}>
            {saving ? <div className="spinner" /> : null}
            {editing ? 'Save' : `Add ${singular}`}
          </button>
        </div>
      </div>
    </div>
  );
}
