import { FormEvent, useEffect, useState } from 'react';
import { Split } from 'lucide-react';
import { api, ApiError, setStoredToken } from '../api/client';
import type { User } from '../types';

interface AuthPageProps {
  onAuthenticated: (user: User) => void;
  initialResetToken?: string | null;
  onResetTokenConsumed?: () => void;
}

export function AuthPage({
  onAuthenticated,
  initialResetToken,
  onResetTokenConsumed,
}: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(() =>
    initialResetToken ? 'reset' : 'login'
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken ?? '');
  const [currency, setCurrency] = useState('USD');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
      setMode('reset');
      setError(null);
      setSuccessMsg(null);
    }
  }, [initialResetToken]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ email, password });
        setStoredToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'register') {
        const res = await api.register({
          name,
          email,
          password,
          defaultCurrency: currency,
        });
        setStoredToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'forgot') {
        const res = await api.forgotPassword(email);
        setSuccessMsg(res.message);
        setResetToken('');
        setMode('reset');
      } else if (mode === 'reset') {
        if (password !== confirmPassword) {
          setError('Passwords do not match.');
          setLoading(false);
          return;
        }
        const res = await api.resetPassword({
          email: resetToken ? undefined : email,
          token: resetToken || undefined,
          code: resetToken ? undefined : resetCode,
          newPassword: password,
        });
        setSuccessMsg(res.message);
        setPassword('');
        setConfirmPassword('');
        setResetCode('');
        setResetToken('');
        onResetTokenConsumed?.();
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to complete request');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="brand-row">
          <div className="brand-badge">
            <Split size={20} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.3rem' }}>Divide</h1>
            <p className="muted" style={{ margin: 0 }}>
              Split group expenses without the math
            </p>
          </div>
        </div>

        {(mode === 'login' || mode === 'register') && (
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => {
                setMode('register');
                setError(null);
              }}
            >
              Create Account
            </button>
          </div>
        )}

        {(mode === 'forgot' || mode === 'reset') && (
          <div style={{ marginBottom: '0.85rem' }}>
            <strong style={{ fontSize: '1rem' }}>
              {mode === 'forgot' ? 'Reset Your Password' : 'Enter Reset Code & New Password'}
            </strong>
            <p className="muted" style={{ margin: '0.25rem 0 0', fontSize: '0.82rem' }}>
              {mode === 'forgot'
                ? 'We will send a reset link and a 6-digit verification code to your email.'
                : resetToken
                  ? 'Choose a new password for your account.'
                  : 'Enter the 6-digit code from your email and choose a new password.'}
            </p>
          </div>
        )}

        {error && (
          <div className="alert-error" role="alert">
            {error}
          </div>
        )}

        {successMsg && (
          <div
            className="card"
            role="status"
            style={{
              marginBottom: '0.9rem',
              background: 'var(--primary-soft)',
              borderColor: '#a7f3d0',
              padding: '0.7rem 0.85rem',
              fontSize: '0.84rem',
              color: 'var(--primary-dark)',
            }}
          >
            {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {mode === 'register' && (
            <div className="field">
              <label htmlFor="auth-name">Full Name</label>
              <input
                id="auth-name"
                name="name"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alice Johnson"
              />
            </div>
          )}

          {!(mode === 'reset' && resetToken) && (
            <div className="field">
              <label htmlFor="auth-email">Email Address</label>
              <span id="auth-email-hint" className="field-hint">
                Format: you@example.com
              </span>
              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="username"
                spellCheck={false}
                required
                aria-describedby="auth-email-hint"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>
          )}

          {mode === 'reset' && !resetToken && (
            <div className="field">
              <label htmlFor="auth-reset-code">6-Digit Verification Code</label>
              <input
                id="auth-reset-code"
                name="code"
                type="text"
                inputMode="numeric"
                maxLength={12}
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="123456"
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <div className="field">
              <label htmlFor="auth-password">
                {mode === 'reset' ? 'New Password' : 'Password'}
              </label>
              {(mode === 'register' || mode === 'reset') && (
                <span id="auth-password-hint" className="field-hint">
                  At least 6 characters
                </span>
              )}
              <div className="input-wrap">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  minLength={mode === 'login' ? 1 : 6}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  className="pw-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>
          )}

          {mode === 'reset' && (
            <div className="field">
              <label htmlFor="auth-confirm-password">Confirm New Password</label>
              <input
                id="auth-confirm-password"
                name="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={6}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          )}

          {mode === 'register' && (
            <div className="field">
              <label htmlFor="auth-currency">Default Currency</label>
              <select
                id="auth-currency"
                name="defaultCurrency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="USD">USD ($)</option>
                <option value="INR">INR (₹)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
            {loading
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : mode === 'forgot'
                    ? 'Send Reset Code & Link'
                    : 'Update Password'}
          </button>

          {mode === 'login' && (
            <div style={{ marginTop: '0.75rem', textAlign: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '0.82rem', minHeight: 34 }}
                onClick={() => {
                  setMode('forgot');
                  setError(null);
                  setSuccessMsg(null);
                }}
              >
                Forgot password?
              </button>
            </div>
          )}

          {(mode === 'forgot' || mode === 'reset') && (
            <div style={{ marginTop: '0.75rem', display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '0.82rem', minHeight: 34 }}
                onClick={() => {
                  setMode('login');
                  setResetToken('');
                  onResetTokenConsumed?.();
                  setError(null);
                  setSuccessMsg(null);
                }}
              >
                Back to Sign In
              </button>
              {mode === 'forgot' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ fontSize: '0.82rem', minHeight: 34 }}
                  onClick={() => {
                    setMode('reset');
                    setError(null);
                  }}
                >
                  Have a code?
                </button>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
