import { FormEvent, useState } from 'react';
import { Split } from 'lucide-react';
import { api, ApiError, setStoredToken } from '../api/client';
import type { User } from '../types';

interface AuthPageProps {
  onAuthenticated: (user: User) => void;
}

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ email, password });
        setStoredToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await api.register({
          name,
          email,
          password,
          defaultCurrency: currency,
        });
        setStoredToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to authenticate');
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

        {error && (
          <div className="alert-error" role="alert">
            {error}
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
              <div id="auth-name-error" className="error-msg">
                <span role="img" aria-label="Error">
                  ❌
                </span>{' '}
                Please enter your name.
              </div>
            </div>
          )}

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
            <div id="auth-email-error" className="error-msg">
              <span role="img" aria-label="Error">
                ❌
              </span>{' '}
              Enter an email address in the format you@example.com.
            </div>
          </div>

          <div className="field">
            <label htmlFor="auth-password">Password</label>
            {mode === 'register' && (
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
                minLength={mode === 'register' ? 6 : 1}
                required
                aria-describedby={mode === 'register' ? 'auth-password-hint' : undefined}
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
            <div id="auth-password-error" className="error-msg">
              <span role="img" aria-label="Error">
                ❌
              </span>{' '}
              {mode === 'register'
                ? 'Password must be at least 6 characters.'
                : 'Please enter your password.'}
            </div>
          </div>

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
                : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
