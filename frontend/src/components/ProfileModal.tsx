import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { api, ApiError, resolveMediaUrl } from '../api/client';
import type { User } from '../types';
import { uploadCompressedImage } from '../utils/imageUpload';
import { Modal } from './Modal';

interface ProfileModalProps {
  open: boolean;
  user: User;
  onClose: () => void;
  onUpdated: (user: User) => void;
}

const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'];

export function ProfileModal({ open, user, onClose, onUpdated }: ProfileModalProps) {
  const [name, setName] = useState(user.name);
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl ?? '');
  const [currency, setCurrency] = useState(user.defaultCurrency || 'USD');
  const [monthlyBudget, setMonthlyBudget] = useState(
    user.monthlyBudgetCents ? String(user.monthlyBudgetCents / 100) : ''
  );
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(user.name);
      setAvatarUrl(user.avatarUrl ?? '');
      setCurrency(user.defaultCurrency || 'USD');
      setMonthlyBudget(user.monthlyBudgetCents ? String(user.monthlyBudgetCents / 100) : '');
      setError(null);
    }
  }, [open, user]);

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
