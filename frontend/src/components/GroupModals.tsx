import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { api, ApiError, resolveMediaUrl } from '../api/client';
import type { Group, GroupCategory, User } from '../types';
import { uploadCompressedImage } from '../utils/imageUpload';
import { Modal } from './Modal';

const GROUP_ICONS = ['✈️', '🏠', '🍕', '🎉', '🚗', '🏖️', '❤️', '💼', '🛒'];
const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'];

interface CreateGroupModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (group: Group) => void;
}

export function CreateGroupModal({ open, onClose, onCreated }: CreateGroupModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<GroupCategory>('TRIP');
  const [currency, setCurrency] = useState('USD');
  const [simplifyDebts, setSimplifyDebts] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.createGroup({
        name,
        description: description || undefined,
        category,
        currency,
        simplifyDebts,
      });
      setName('');
      setDescription('');
      setSimplifyDebts(true);
      onCreated(res.group);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create group');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} title="Create New Group" onClose={onClose}>
      {error && <div className="alert-error">{error}</div>}
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="group-name">Group Name</label>
          <input
            id="group-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Goa Trip 2026"
          />
        </div>
        <div className="field">
          <label htmlFor="group-desc">Description</label>
          <input
            id="group-desc"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description"
          />
        </div>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="group-cat">Category</label>
            <select
              id="group-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as GroupCategory)}
            >
              <option value="TRIP">Trip</option>
              <option value="HOME">Home</option>
              <option value="COUPLE">Couple</option>
              <option value="FRIENDS">Friends</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="group-curr">Currency</label>
            <select
              id="group-curr"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              <option value="USD">USD</option>
              <option value="INR">INR</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
            </select>
          </div>
        </div>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            fontSize: '0.85rem',
            marginBottom: '0.85rem',
          }}
        >
          <input
            type="checkbox"
            checked={simplifyDebts}
            onChange={(e) => setSimplifyDebts(e.target.checked)}
            style={{ width: 'auto' }}
          />
          Simplify group debts automatically
        </label>
        <div className="row-between" style={{ marginTop: '0.5rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? 'Creating...' : 'Create Group'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface EditGroupModalProps {
  open: boolean;
  group: Group;
  isAdmin: boolean;
  onClose: () => void;
  onUpdated: (group: Group) => void;
  onArchived: (groupId: string) => void;
}

export function EditGroupModal({
  open,
  group,
  isAdmin,
  onClose,
  onUpdated,
  onArchived,
}: EditGroupModalProps) {
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [category, setCategory] = useState<GroupCategory>(group.category);
  const [currency, setCurrency] = useState(group.currency);
  const [icon, setIcon] = useState(group.icon ?? '');
  const [imageUrl, setImageUrl] = useState(group.imageUrl ?? '');
  const [simplifyDebts, setSimplifyDebts] = useState(group.simplifyDebts);
  const [uploading, setUploading] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(group.name);
      setDescription(group.description ?? '');
      setCategory(group.category);
      setCurrency(group.currency);
      setIcon(group.icon ?? '');
      setImageUrl(group.imageUrl ?? '');
      setSimplifyDebts(group.simplifyDebts);
      setConfirmArchive(false);
      setError(null);
    }
  }, [open, group]);

  async function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const uploadedUrl = await uploadCompressedImage(file, 384);
      setImageUrl(uploadedUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to upload image');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedImage = imageUrl.trim();
    if (
      trimmedImage &&
      !trimmedImage.startsWith('/api/media/') &&
      !trimmedImage.startsWith('data:') &&
      !/^https?:\/\/.+/i.test(trimmedImage)
    ) {
      setError('Group image URL must start with https:// or http:// (or upload an image).');
      return;
    }

    setLoading(true);
    try {
      const res = await api.updateGroup(group.id, {
        name,
        description,
        category,
        currency,
        icon,
        imageUrl:
          trimmedImage.startsWith('data:') && trimmedImage === (group.imageUrl ?? '')
            ? undefined
            : trimmedImage,
        simplifyDebts,
      });
      onUpdated(res.group);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update group');
    } finally {
      setLoading(false);
    }
  }

  async function handleArchive() {
    setError(null);
    setLoading(true);
    try {
      await api.archiveGroup(group.id);
      onArchived(group.id);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to archive group');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} title={`Edit "${group.name}"`} onClose={onClose}>
      {error && <div className="alert-error">{error}</div>}
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="edit-group-name">Group Name</label>
          <input
            id="edit-group-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="edit-group-desc">Description</label>
          <input
            id="edit-group-desc"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description"
          />
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="edit-group-cat">Category</label>
            <select
              id="edit-group-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as GroupCategory)}
            >
              <option value="TRIP">Trip</option>
              <option value="HOME">Home</option>
              <option value="COUPLE">Couple</option>
              <option value="FRIENDS">Friends</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="edit-group-curr">Currency</label>
            <select
              id="edit-group-curr"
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
        </div>

        <div className="field">
          <label>Group Icon</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {GROUP_ICONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className={`btn ${icon === emoji ? 'btn-primary' : 'btn-secondary'}`}
                style={{ minHeight: 36, padding: '0.25rem 0.55rem', fontSize: '1.05rem' }}
                onClick={() => setIcon(icon === emoji ? '' : emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label htmlFor="edit-group-img">Group Image (Upload or URL)</label>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.4rem' }}>
            {imageUrl && (
              <img
                src={resolveMediaUrl(imageUrl)}
                alt={name}
                style={{ width: 38, height: 38, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border)' }}
              />
            )}
            <label
              htmlFor="edit-group-upload"
              className="btn btn-secondary"
              style={{ fontSize: '0.8rem', minHeight: 34 }}
            >
              {uploading ? 'Uploading...' : 'Upload Image'}
            </label>
            <input
              id="edit-group-upload"
              type="file"
              accept="image/*"
              className="visually-hidden"
              onChange={handleImageUpload}
            />
            {imageUrl && (
              <button
                type="button"
                className="btn btn-danger-ghost"
                style={{ fontSize: '0.78rem' }}
                onClick={() => setImageUrl('')}
              >
                Remove Image
              </button>
            )}
          </div>
          <input
            id="edit-group-img"
            type="text"
            inputMode="url"
            value={imageUrl.startsWith('data:') || imageUrl.startsWith('/api/media/') ? '' : imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://example.com/group-cover.jpg"
          />
          {imageUrl.startsWith('/api/media/') && (
            <span className="field-hint">Uploaded group image is ready to save.</span>
          )}
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            fontSize: '0.85rem',
            marginBottom: '0.85rem',
          }}
        >
          <input
            type="checkbox"
            checked={simplifyDebts}
            onChange={(e) => setSimplifyDebts(e.target.checked)}
            style={{ width: 'auto' }}
          />
          Simplify group debts automatically
        </label>

        <div className="row-between" style={{ marginTop: '0.5rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading || uploading}>
            {loading ? 'Saving...' : 'Save Changes'}
          </button>
        </div>

        {isAdmin && (
          <div
            style={{
              marginTop: '1rem',
              paddingTop: '0.85rem',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
            }}
          >
            <span className="muted" style={{ fontSize: '0.78rem' }}>
              Archive hides this group once all balances are settled.
            </span>
            {confirmArchive ? (
              <button
                type="button"
                className="btn btn-danger-ghost"
                disabled={loading}
                onClick={handleArchive}
              >
                Confirm Archive
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-danger-ghost"
                disabled={loading}
                onClick={() => setConfirmArchive(true)}
              >
                Archive Group
              </button>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}

interface CreateSubgroupModalProps {
  open: boolean;
  parentGroup: Group;
  onClose: () => void;
  onCreated: (subgroup: Group) => void;
}

export function CreateSubgroupModal({
  open,
  parentGroup,
  onClose,
  onCreated,
}: CreateSubgroupModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.createSubgroup(parentGroup.id, {
        name,
        description: description || undefined,
      });
      setName('');
      setDescription('');
      onCreated(res.subgroup);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create subgroup');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} title={`Add Subgroup to ${parentGroup.name}`} onClose={onClose}>
      {error && <div className="alert-error">{error}</div>}
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="subgroup-name">Subgroup Name</label>
          <input
            id="subgroup-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Day 1 - Scuba Diving"
          />
        </div>
        <div className="field">
          <label htmlFor="subgroup-desc">Description</label>
          <input
            id="subgroup-desc"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description"
          />
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          Inherits currency ({parentGroup.currency}) and current members from {parentGroup.name}.
        </p>
        <div className="row-between">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? 'Creating...' : 'Create Subgroup'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface AddMemberModalProps {
  open: boolean;
  groupId: string;
  groupName: string;
  onClose: () => void;
  onAdded: () => void;
}

export function AddMemberModal({
  open,
  groupId,
  groupName,
  onClose,
  onAdded,
}: AddMemberModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<User[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteResult, setInviteResult] = useState<{
    inviteUrl: string;
    emailSent: boolean;
    wasEmail: boolean;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSearch(q: string) {
    setQuery(q);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    try {
      const res = await api.searchUsers(q.trim());
      setResults(res.users);
    } catch {
      // ignore transient search errors
    }
  }

  async function addById(userId: string) {
    setError(null);
    setLoading(true);
    try {
      await api.addMember(groupId, { userId });
      setQuery('');
      setResults([]);
      onAdded();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add member');
    } finally {
      setLoading(false);
    }
  }

  async function handleSendEmailInvite(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInviteResult(null);
    setCopied(false);
    setLoading(true);
    try {
      const res = await api.sendInvite(groupId, inviteEmail);
      setInviteEmail('');
      setInviteResult({
        inviteUrl: res.inviteUrl,
        emailSent: res.emailSent,
        wasEmail: true,
      });
      onAdded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to send invite');
    } finally {
      setLoading(false);
    }
  }

  async function handleGenerateLink() {
    setError(null);
    setInviteResult(null);
    setCopied(false);
    setLoading(true);
    try {
      const res = await api.sendInvite(groupId);
      setInviteResult({
        inviteUrl: res.inviteUrl,
        emailSent: false,
        wasEmail: false,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to generate invite link');
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyLink(url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleNativeShare(url: string) {
    if (navigator.share) {
      await navigator.share({
        title: `Join "${groupName}" on Divide`,
        text: `Join "${groupName}" on Divide to split expenses together:`,
        url,
      });
    }
  }

  const shareText = inviteResult
    ? `Join "${groupName}" on Divide to split expenses together: ${inviteResult.inviteUrl}`
    : '';
  const mailtoHref = inviteResult
    ? `mailto:?subject=${encodeURIComponent(`Join "${groupName}" on Divide`)}&body=${encodeURIComponent(shareText)}`
    : '#';
  const smsHref = inviteResult ? `sms:?body=${encodeURIComponent(shareText)}` : '#';
  const whatsappHref = inviteResult
    ? `https://wa.me/?text=${encodeURIComponent(shareText)}`
    : '#';

  return (
    <Modal open={open} title="Add or Invite Member" onClose={onClose}>
      {error && <div className="alert-error">{error}</div>}
      <div className="field">
        <label htmlFor="member-search">Add Registered User</label>
        <input
          id="member-search"
          type="text"
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          placeholder="Search by name or email..."
        />
      </div>

      {results.length > 0 && (
        <div className="stack" style={{ marginBottom: '1rem' }}>
          {results.map((u) => (
            <div key={u.id} className="row-between card" style={{ padding: '0.6rem 0.85rem' }}>
              <div>
                <div style={{ fontWeight: 600 }}>{u.name}</div>
                <div className="muted">{u.email}</div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={loading}
                onClick={() => addById(u.id)}
              >
                Add
              </button>
            </div>
          ))}
        </div>
      )}

      <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '1rem 0' }} />

      <form onSubmit={handleSendEmailInvite}>
        <div className="field">
          <label htmlFor="member-email">Send Automated Email Invite</label>
          <span className="field-hint">
            Works even if your friend does not have a Divide account yet.
          </span>
          <input
            id="member-email"
            type="email"
            required
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="friend@example.com"
          />
        </div>
        {inviteResult && (
          <div
            className="card"
            style={{
              background: 'var(--primary-soft)',
              borderColor: '#a7f3d0',
              marginBottom: '0.75rem',
              fontSize: '0.85rem',
            }}
          >
            <div>
              <strong>
                {!inviteResult.wasEmail
                  ? 'Shareable invite link ready:'
                  : inviteResult.emailSent
                    ? 'Invite email sent!'
                    : 'Invite created (SMTP not configured — dev preview):'}
              </strong>
            </div>
            <div style={{ wordBreak: 'break-all', marginTop: '0.25rem', marginBottom: '0.6rem' }}>
              {inviteResult.inviteUrl}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.35rem 0.6rem', fontSize: '0.78rem' }}
                onClick={() => handleCopyLink(inviteResult.inviteUrl)}
              >
                {copied ? 'Copied!' : 'Copy Link'}
              </button>
              <a
                href={whatsappHref}
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary"
                style={{ padding: '0.35rem 0.6rem', fontSize: '0.78rem', textDecoration: 'none' }}
              >
                WhatsApp
              </a>
              <a
                href={smsHref}
                className="btn btn-secondary"
                style={{ padding: '0.35rem 0.6rem', fontSize: '0.78rem', textDecoration: 'none' }}
              >
                Text / SMS
              </a>
              <a
                href={mailtoHref}
                className="btn btn-secondary"
                style={{ padding: '0.35rem 0.6rem', fontSize: '0.78rem', textDecoration: 'none' }}
              >
                Email App
              </a>
              {typeof navigator !== 'undefined' && 'share' in navigator && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.35rem 0.6rem', fontSize: '0.78rem' }}
                  onClick={() => handleNativeShare(inviteResult.inviteUrl)}
                >
                  Share…
                </button>
              )}
            </div>
          </div>
        )}
        <div className="row-between" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={loading}
              onClick={handleGenerateLink}
            >
              Get Share Link
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Sending...' : 'Send Email Invite'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
