import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { authApi, apiError } from '../utils/api';
import { useAuth } from '../auth/AuthContext';
import AuthShell, { AuthTitle, AuthField, PasswordRules, passwordOk, SubmitButton } from '../auth/AuthShell';
import useDocumentTitle from '../utils/useDocumentTitle';

// Accept a team invite: choose a name and password, then straight into the company's workspace
export default function Join() {
  useDocumentTitle('Join your team');
  const navigate = useNavigate();
  const { signedIn } = useAuth();
  const [params] = useSearchParams();
  const [token] = useState(() => params.get('token') || '');
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  // Keep the token out of the address bar and history
  useEffect(() => { if (params.get('token')) window.history.replaceState(null, '', '/join'); }, [params]);
  useEffect(() => {
    if (!/^[a-f0-9]{64}$/.test(token)) { setError('This invite link is incomplete. Open the newest invite email again.'); return; }
    authApi.inviteInfo(token).then(r => setInfo(r.data)).catch(err => setError(apiError(err)));
  }, [token]);

  const submit = async e => {
    e.preventDefault();
    const x = {};
    if (!name.trim()) x.name = 'Enter your name.';
    if (!passwordOk(password)) x.password = 'Your password needs all three items below.';
    setErrors(x);
    if (Object.keys(x).length) return;
    setLoading(true);
    try {
      const { data } = await authApi.join({ token, name: name.trim(), password });
      signedIn(data);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      const field = err.response?.data?.field;
      if (field) setErrors({ [field]: apiError(err) }); else setError(apiError(err));
    } finally { setLoading(false); }
  };

  return (
    <AuthShell headline={['Welcome', 'aboard.']} lede={info ? `${info.inviterName || 'Your team'} invited you to ${info.companyName} on TruckFlow.` : 'Join your company on TruckFlow.'}>
      {error && !info ? (
        <div className="auth-form">
          <AuthTitle eyebrow="Team invite" title="Invite not valid" />
          <div className="auth-alert error" role="alert">{error}</div>
          <Link className="auth-link" to="/login">Go to sign in</Link>
        </div>
      ) : !info ? (
        <div className="auth-form"><div className="spinner" /></div>
      ) : (
        <form className="auth-form" onSubmit={submit} noValidate>
          <AuthTitle eyebrow={`Join ${info.companyName}`} title="Create your login" />
          {error && <div className="auth-alert error" role="alert">{error}</div>}
          <AuthField id="j-email" label="Email" value={info.email} readOnly disabled />
          <AuthField id="j-name" label="Your name" value={name} onChange={e => { setName(e.target.value); setErrors(x => ({ ...x, name: undefined })); }} autoComplete="name" error={errors.name} autoFocus />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <AuthField id="j-password" label="Password" type="password" value={password} onChange={e => { setPassword(e.target.value); setErrors(x => ({ ...x, password: undefined })); }} autoComplete="new-password" error={errors.password} />
            <PasswordRules value={password} />
          </div>
          <SubmitButton loading={loading} loadingText="Joining…">Join {info.companyName}<ArrowRight size={15} strokeWidth={1.7} /></SubmitButton>
          <p className="auth-hint" style={{ margin: 0 }}>By joining you agree to the <Link className="auth-link" to="/terms">Terms</Link> and <Link className="auth-link" to="/privacy">Privacy Policy</Link>.</p>
        </form>
      )}
    </AuthShell>
  );
}
