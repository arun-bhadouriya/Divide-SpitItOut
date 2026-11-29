import { FolderTree, MessageSquarePlus, Pencil, Plus, Scale, UserPlus } from 'lucide-react';
import { resolveMediaUrl } from '../api/client';
import type { Group, MemberBalance } from '../types';

interface GroupHeroProps {
  group: Group;
  isAdmin: boolean;
  myBalance: MemberBalance | null;
  onEditGroup: () => void;
  onAddExpense: () => void;
  onOpenSms: () => void;
  onSettleUp: () => void;
  onInviteMember: () => void;
  onCreateSubgroup: () => void;
}

export function GroupHero({
  group,
  isAdmin,
  myBalance,
  onEditGroup,
  onAddExpense,
  onOpenSms,
  onSettleUp,
  onInviteMember,
  onCreateSubgroup,
}: GroupHeroProps) {
  return (
    <section className="hero-card">
      <div className="row-between" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            {group.imageUrl ? (
              <img
                src={resolveMediaUrl(group.imageUrl)}
                alt={group.name}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  objectFit: 'cover',
                  border: '2px solid rgba(255,255,255,0.4)',
                }}
              />
            ) : group.icon ? (
              <span style={{ fontSize: '1.6rem', lineHeight: 1 }}>{group.icon}</span>
            ) : null}
            <h2 className="hero-title">{group.name}</h2>
            <span
              className="badge"
              style={{
                background: 'rgba(255,255,255,0.18)',
                borderColor: 'rgba(255,255,255,0.28)',
                color: '#fff',
              }}
            >
              {group.category}
            </span>
            {isAdmin && (
              <button
                type="button"
                className="btn hero-btn"
                style={{ minHeight: 28, padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                onClick={onEditGroup}
                aria-label="Edit group"
              >
                <Pencil size={13} /> Edit
              </button>
            )}
          </div>
          {group.description && (
            <p style={{ margin: '0.25rem 0 0', opacity: 0.88, fontSize: '0.88rem' }}>
              {group.description}
            </p>
          )}
        </div>

        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '0.78rem', opacity: 0.85 }}>Your net balance</div>
          <div className="hero-balance">
            {myBalance
              ? `${myBalance.netCents > 0 ? '+' : ''}${myBalance.netAmount} ${group.currency}`
              : `0 ${group.currency}`}
          </div>
        </div>
      </div>

      <div className="hero-actions">
        <button type="button" className="btn hero-btn-solid" onClick={onAddExpense}>
          <Plus size={15} /> Add Expense
        </button>
        <button type="button" className="btn hero-btn" onClick={onOpenSms}>
          <MessageSquarePlus size={15} /> From SMS
        </button>
        <button type="button" className="btn hero-btn" onClick={onSettleUp}>
          <Scale size={15} /> Settle Up
        </button>
        <button type="button" className="btn hero-btn" onClick={onInviteMember}>
          <UserPlus size={15} /> Invite / Add
        </button>
        <button type="button" className="btn hero-btn" onClick={onCreateSubgroup}>
          <FolderTree size={15} /> Subgroup
        </button>
      </div>
    </section>
  );
}
