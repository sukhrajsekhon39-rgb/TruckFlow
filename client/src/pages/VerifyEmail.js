import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { authApi, apiError } from '../utils/api';
import { useAuth } from '../auth/AuthContext';
import AuthShell, { AuthTitle } from '../auth/AuthShell';
import useDocumentTitle from '../utils/useDocumentTitle';

// Opened from the confirmation email
export default function VerifyEmail() {
  useDocumentTitle('Confirm your email');
  const [params] = useSearchParams();
  const { status, setUser } = useAuth();
  const [state, setState] = useState({ phase: 'working' });
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const token = params.get('token') || '';
    window.history.replaceState(null, '', '/verify-email');
    authApi.verifyEmail(token)
      .then(({ data }) => { setState({ phase: 'done', email: data.email }); setUser({ emailVerified: true }); })
      .catch(err => setState({ phase: 'error', error: apiError(err) }));
  }, [params, setUser]);

  return (
    <AuthShell headline={['Almost', 'there.']} lede="Confirming your email keeps password resets, invoices and invites reaching you.">
      <div className="auth-form">
        {state.phase === 'working' && <><AuthTitle eyebrow="Email" title="Confirming…" /><div className="spinner" /></>}
        {state.phase === 'done' && (
          <>
            <AuthTitle eyebrow="Email" title="Email confirmed" />
            <div className="auth-alert success" role="status"><CheckCircle2 size={15} style={{ verticalAlign: '-3px' }} /> {state.email} is confirmed. Thank you.</div>
            <Link className="auth-submit" to={status === 'in' ? '/dashboard' : '/login'} style={{ textDecoration: 'none' }}>{status === 'in' ? 'Go to your dashboard' : 'Sign in'}<ArrowRight size={15} strokeWidth={1.7} /></Link>
          </>
        )}
        {state.phase === 'error' && (
          <>
            <AuthTitle eyebrow="Email" title="Link not valid" />
            <div className="auth-alert error" role="alert">{state.error}</div>
            <Link className="auth-submit" to={status === 'in' ? '/dashboard' : '/login'} style={{ textDecoration: 'none' }}>{status === 'in' ? 'Back to TruckFlow' : 'Sign in'}<ArrowRight size={15} strokeWidth={1.7} /></Link>
          </>
        )}
      </div>
    </AuthShell>
  );
}
