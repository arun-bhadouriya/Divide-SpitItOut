import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { api, ApiError, getStoredIngestKey, resolveMediaUrl, setStoredToken } from '../api/client';
import { isAndroidNativeApp } from '../native/transactionListener';
import type { User } from '../types';
import { getAndroidCompanionPref } from '../utils/androidCompanion';
import { uploadCompressedImage } from '../utils/imageUpload';
import { Modal } from './Modal';

interface ProfileModalProps {
  open: boolean;
  user: User;
  onClose: () => void;
  onUpdated: (user: User) => void;
  onOpenAndroidSetup?: () => void;
}

const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'];

export function ProfileModal({
  open,
  user,
  onClose,
  onUpdated,
  onOpenAndroidSetup,
}: ProfileModalProps) {
  const [name, setName] = useState(user.name);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl ?? '');
  const [currency, setCurrency] = useState(user.defaultCurrency || 'USD');
  const [monthlyBudget, setMonthlyBudget] = useState(
    user.monthlyBudgetCents ? String(user.monthlyBudgetCents / 100) : ''
  );
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showChangePw, setShowChangePw] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwStatus, setPwStatus] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(user.name);
      setAvatarUrl(user.avatarUrl ?? '');
      setCurrency(user.defaultCurrency || 'USD');
      setMonthlyBudget(user.monthlyBudgetCents ? String(user.monthlyBudgetCents / 100) : '');
      setError(null);
    }
  }, [open, user]);

  async function handleChangePassword() {
    setError(null);
    setPwStatus(null);
    if (!currentPassword || newPassword.length < 6) {
      setError('Enter your current password and a new password of at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New passwords do not match.');
      return;
    }
    setPwSaving(true);
    try {
      const res = await api.changePassword({ currentPassword, newPassword });
      setStoredToken(res.token);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwStatus(res.message);
      setShowChangePw(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to change password');
    } finally {
      setPwSaving(false);
    }
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const uploadedUrl = await uploadCompressedImage(file, 320);
      setAvatarUrl(uploadedUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to upload image');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedAvatar = avatarUrl.trim();
    if (
      trimmedAvatar &&
      !trimmedAvatar.startsWith('/api/media/') &&
      !trimmedAvatar.startsWith('data:') &&
      !/^https?:\/\/.+/i.test(trimmedAvatar)
    ) {
      setError('Avatar URL must start with https:// or http:// (or upload a photo).');
      return;
    }

    setLoading(true);
    try {
      const res = await api.updateProfile({
        name,
        avatarUrl:
          trimmedAvatar.startsWith('data:') && trimmedAvatar === (user.avatarUrl ?? '')
            ? undefined
            : trimmedAvatar,
        defaultCurrency: currency,
        monthlyBudget: monthlyBudget ? Number(monthlyBudget) : undefined,
      });
      onUpdated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update profile');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} title="Your Profile & Preferences" onClose={onClose}>
      {error && <div className="alert-error">{error}</div>}
      <form onSubmit={handleSubmit}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1rem' }}>
          {avatarUrl ? (
            <img
              src={resolveMediaUrl(avatarUrl)}
              alt={name}
              style={{
                width: 56,
                height: 56,
                borderRadius: '999px',
                objectFit: 'cover',
                border: '2px solid var(--primary)',
              }}
            />
          ) : (
            <div className="avatar-circle" style={{ width: 56, height: 56, fontSize: '1.1rem' }}>
              {name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div style={{ flex: 1 }}>
            <label
              htmlFor="profile-upload"
              className="btn btn-secondary"
              style={{ fontSize: '0.8rem', minHeight: 34 }}
            >
              {uploading ? 'Uploading...' : 'Upload Photo'}
            </label>
            <input
              id="profile-upload"
              type="file"
              accept="image/*"
              className="visually-hidden"
              onChange={handleFileUpload}
            />
            {avatarUrl && (
              <button
                type="button"
                className="btn btn-danger-ghost"
                style={{ marginLeft: '0.4rem', fontSize: '0.78rem' }}
                onClick={() => setAvatarUrl('')}
              >
                Remove
              </button>
            )}
          </div>
        </div>

        <div className="field">
          <label htmlFor="profile-name">Full Name</label>
          <input
            id="profile-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="profile-avatar-url">Or Avatar Image URL</label>
          <input
            id="profile-avatar-url"
            type="text"
            inputMode="url"
            value={
              avatarUrl.startsWith('data:') || avatarUrl.startsWith('/api/media/')
                ? ''
                : avatarUrl
            }
            onChange={(e) => setAvatarUrl(e.target.value)}
            placeholder="https://example.com/avatar.jpg"
          />
          {avatarUrl.startsWith('/api/media/') && (
            <span className="field-hint">Uploaded photo is ready to save.</span>
          )}
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="profile-currency">Default Currency</label>
            <select
              id="profile-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="profile-budget">Monthly Spend Budget</label>
            <input
              id="profile-budget"
              type="number"
              min="0"
              step="0.01"
              value={monthlyBudget}
              onChange={(e) => setMonthlyBudget(e.target.value)}
              placeholder="e.g., 15000"
            />
          </div>
        </div>

        {!isAndroidNativeApp() && onOpenAndroidSetup && (
          <div
            className="card"
            style={{
              marginBottom: '1rem',
              padding: '0.75rem 0.9rem',
              background: 'var(--surface-muted)',
            }}
          >
            <div className="row-between" style={{ gap: '0.6rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Smartphone size={16} />
                <div>
                  <strong style={{ fontSize: '0.84rem' }}>Android Transaction Microservice</strong>
                  <div className="muted" style={{ fontSize: '0.75rem' }}>
                    {getAndroidCompanionPref() === 'enabled' && getStoredIngestKey()
                      ? 'Paired & enabled for background debit detection'
                      : getAndroidCompanionPref() === 'later'
                        ? 'Deferred — enable anytime to auto-detect debits'
                        : 'Not enabled yet'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 32, padding: '0.25rem 0.65rem', fontSize: '0.76rem' }}
                onClick={() => {
                  onClose();
                  onOpenAndroidSetup();
                }}
              >
                {getAndroidCompanionPref() === 'enabled' && getStoredIngestKey()
                  ? 'Manage'
                  : 'Enable'}
              </button>
            </div>
          </div>
        )}

        <div className="card" style={{ marginBottom: '1rem', padding: '0.75rem 0.9rem', background: 'var(--surface-muted)' }}>
          <div className="row-between">
            <strong style={{ fontSize: '0.84rem' }}>Account Password</strong>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: 30, padding: '0.2rem 0.6rem', fontSize: '0.75rem' }}
              onClick={() => {
                setShowChangePw((v) => !v);
                setPwStatus(null);
              }}
            >
              {showChangePw ? 'Cancel' : 'Change Password'}
            </button>
          </div>
          {pwStatus && (
            <p style={{ margin: '0.45rem 0 0', fontSize: '0.78rem', color: 'var(--primary-dark)' }}>
              {pwStatus}
            </p>
          )}
          {showChangePw && (
            <div className="stack" style={{ marginTop: '0.65rem' }}>
              <input
                type="password"
                placeholder="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <input
                type="password"
                placeholder="New password (min 6 chars)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <input
                type="password"
                placeholder="Confirm new password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={pwSaving}
                onClick={handleChangePassword}
              >
                {pwSaving ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          )}
        </div>

        <div className="row-between">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading || uploading}>
            {loading ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
