import { useState } from 'react';
import { Copy, UserMinus, XCircle } from 'lucide-react';
import { resolveMediaUrl } from '../api/client';
import type { GroupInvite, GroupMember } from '../types';
import { initials } from './Sidebar';

interface MembersTabProps {
  members: GroupMember[];
  invites: GroupInvite[];
  currentUserId: string;
  isAdmin: boolean;
  onRemoveMember: (userId: string) => void;
  onRevokeInvite: (inviteId: string) => void;
}

export function MembersTab({
  members,
  invites,
  currentUserId,
  isAdmin,
  onRemoveMember,
  onRevokeInvite,
}: MembersTabProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function copyInviteLink(inv: GroupInvite) {
    const url = `${window.location.origin}/invite/${inv.token}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(inv.id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="stack">
      <div className="card stack">
        {members.map((m) => {
          const canRemove = isAdmin || m.userId === currentUserId;
          return (
            <div key={m.userId} className="row-between">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                {m.user?.avatarUrl ? (
                  <img
                    src={resolveMediaUrl(m.user.avatarUrl)}
                    alt={m.user.name}
                    style={{ width: 34, height: 34, borderRadius: '999px', objectFit: 'cover' }}
                  />
                ) : (
                  <div className="avatar-circle">{initials(m.user?.name ?? m.userId)}</div>
                )}
                <div>
                  <div style={{ fontWeight: 600 }}>{m.user?.name ?? m.userId}</div>
                  <div className="muted">{m.user?.email}</div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <span className="badge">{m.role}</span>
                {canRemove && (
                  <button
                    type="button"
                    className="btn btn-danger-ghost"
                    style={{ minHeight: 32, padding: '0.2rem 0.45rem', fontSize: '0.78rem' }}
                    onClick={() => onRemoveMember(m.userId)}
                    title={m.userId === currentUserId ? 'Leave group' : 'Remove member'}
                  >
                    <UserMinus size={14} />
                    {m.userId === currentUserId ? 'Leave' : 'Remove'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {invites.length > 0 && (
        <div className="card stack">
          <h3 style={{ margin: 0, fontSize: '1rem' }}>Pending Invites ({invites.length})</h3>
          {invites.map((inv) => (
            <div key={inv.id} className="row-between">
              <div>
                <div style={{ fontWeight: 600 }}>
                  {inv.email ? inv.email : 'Shareable invite link'}
                </div>
                <div className="muted" style={{ fontSize: '0.78rem' }}>
                  Expires {new Date(inv.expiresAt).toLocaleDateString()}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 32, padding: '0.25rem 0.55rem', fontSize: '0.76rem' }}
                  onClick={() => copyInviteLink(inv)}
                >
                  <Copy size={13} /> {copiedId === inv.id ? 'Copied!' : 'Copy'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  style={{ minHeight: 32, padding: '0.25rem 0.5rem', fontSize: '0.76rem' }}
                  onClick={() => onRevokeInvite(inv.id)}
                >
                  <XCircle size={13} /> Revoke
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
