import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { useApp } from '../state';
import { GnaniLogo } from '../components/Logo';

/**
 * Sample sign-in for the prototype. Nothing is sent anywhere and the password is never stored —
 * any well-formed email and non-empty password signs in. Replace with the real IdP / SSO flow.
 */
export function Login() {
  const { signIn } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<'pw' | 'sso' | null>(null);
  const [error, setError] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Enter a valid work email.');
    if (!password) return setError('Enter your password.');
    setError('');
    setBusy('pw');
    setTimeout(() => signIn(email.trim().toLowerCase()), 700);
  };
  const sso = () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Enter your work email to continue with SSO.');
    setError('');
    setBusy('sso');
    setTimeout(() => signIn(email.trim().toLowerCase()), 900);
  };

  return (
    <div className="login">
      <div className="login-card">
        <div className="login-brand"><GnaniLogo height={28} /><span className="brand-sub">Observe</span></div>
        <h1>Sign in</h1>
        <p className="muted">Monitor the Inya voice platform.</p>

        <form onSubmit={submit} noValidate>
          <label className="field">
            <span>Work email</span>
            <input type="email" autoComplete="username" autoFocus value={email} placeholder="name@company.com"
              onChange={(e) => setEmail(e.target.value)} aria-invalid={!!error && !email} />
          </label>
          <label className="field">
            <span className="field-row">Password<button type="button" className="link muted-link" onClick={() => setError('Password reset is not available in the sample.')}>Forgot?</button></span>
            <span className="input-wrap">
              <input type={show ? 'text' : 'password'} autoComplete="current-password" value={password}
                onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error && !password} />
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
              </button>
            </span>
          </label>

          {error && <p className="field-error" role="alert">{error}</p>}

          <button type="submit" className="btn btn-primary btn-lg" disabled={!!busy}>
            {busy === 'pw' ? <><Loader2 className="spin" aria-hidden />Signing in…</> : 'Sign in'}
          </button>
          <div className="or"><span>or</span></div>
          <button type="button" className="btn btn-lg" onClick={sso} disabled={!!busy}>
            {busy === 'sso' ? <><Loader2 className="spin" aria-hidden />Redirecting…</> : <><KeyRound aria-hidden />Continue with SSO</>}
          </button>
        </form>
      </div>
    </div>
  );
}
