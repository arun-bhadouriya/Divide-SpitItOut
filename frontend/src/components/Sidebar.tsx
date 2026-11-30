import { BellRing, Download, LogOut, Plus, Search, Split, X } from 'lucide-react';
import { resolveMediaUrl } from '../api/client';
import { getDevicePlatform } from '../utils/androidCompanion';
import type { Group, User } from '../types';
import { PlatformOsIcon } from './PlatformIcons';

interface SidebarProps {
  user: User;
  drawerOpen: boolean;
  groupQuery: string;
  pendingCount: number;
  groupTree: {
    roots: Group[];
    childrenByParent: Map<string, Group[]>;
  };
  selectedGroupId: string | null;
  onCloseDrawer: () => void;
  onOpenCreateGroup: () => void;
  onOpenProfile: () => void;
  onLogout: () => void;
  onGroupQueryChange: (q: string) => void;
  onOpenPending: () => void;
  onOpenMobileApp: () => void;
  onSelectGroup: (groupId: string) => void;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export function Sidebar({
  user,
  drawerOpen,
  groupQuery,
  pendingCount,
  groupTree,
  selectedGroupId,
  onCloseDrawer,
  onOpenCreateGroup,
  onOpenProfile,
  onLogout,
  onGroupQueryChange,
  onOpenPending,
  onOpenMobileApp,
  onSelectGroup,
}: SidebarProps) {
  const platform = getDevicePlatform();
  const appLabel =
    platform === 'android'
      ? 'Get Android App (.apk)'
      : platform === 'ios'
        ? 'Get iPhone App & Shortcuts'
        : 'Get Mobile App (iOS / Android)';
  return (
    <aside className={`sidebar ${drawerOpen ? 'open' : ''}`}>
      <div className="sidebar-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <div className="brand-badge" style={{ width: 34, height: 34 }}>
            <Split size={18} />
          </div>
          <strong style={{ fontSize: '1.15rem' }}>Divide</strong>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem' }}>
          <button
            type="button"
            className="btn btn-primary"
            style={{ padding: '0.4rem 0.75rem', minHeight: 36 }}
            onClick={() => {
              onCloseDrawer();
              onOpenCreateGroup();
            }}
          >
            <Plus size={16} /> New
          </button>
          {drawerOpen && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '0.4rem', minHeight: 36 }}
              onClick={onCloseDrawer}
              aria-label="Close groups menu"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="user-pill">
        <button
          type="button"
          onClick={onOpenProfile}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.6rem',
            minWidth: 0,
            flex: 1,
            background: 'transparent',
            border: 'none',
            padding: 0,
            textAlign: 'left',
            cursor: 'pointer',
            color: 'inherit',
          }}
          title="Edit profile & currency"
        >
          {user.avatarUrl ? (
            <img
              src={resolveMediaUrl(user.avatarUrl)}
              alt={user.name}
              style={{
                width: 34,
                height: 34,
                borderRadius: '999px',
                objectFit: 'cover',
                flexShrink: 0,
              }}
            />
          ) : (
            <div className="avatar-circle">{initials(user.name)}</div>
          )}
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontWeight: 600,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {user.name}
            </div>
            <div
              className="muted"
              style={{
                fontSize: '0.75rem',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {user.defaultCurrency} · Edit profile
            </div>
          </div>
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ padding: '0.35rem 0.5rem', minHeight: 34 }}
          onClick={onLogout}
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOut size={15} />
        </button>
      </div>

      <div className="search-box">
        <Search size={15} />
        <input
          type="search"
          aria-label="Search groups"
          placeholder="Search your groups..."
          value={groupQuery}
          onChange={(e) => onGroupQueryChange(e.target.value)}
        />
      </div>

      <button
        type="button"
        className="btn btn-secondary"
        style={{
          justifyContent: 'space-between',
          background: pendingCount > 0 ? '#fef3c7' : undefined,
          borderColor: pendingCount > 0 ? '#fcd34d' : undefined,
          color: pendingCount > 0 ? '#92400e' : undefined,
        }}
        onClick={() => {
          onCloseDrawer();
          onOpenPending();
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <BellRing size={15} /> Detected Debits
        </span>
        <span className="badge">{pendingCount}</span>
      </button>

      <button
        type="button"
        className="btn btn-secondary"
        style={{ justifyContent: 'space-between' }}
        onClick={() => {
          onCloseDrawer();
          onOpenMobileApp();
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <PlatformOsIcon platform={platform} size={15} /> {appLabel}
        </span>
        <Download size={14} />
      </button>

      <div className="group-list">
        {groupTree.roots.length === 0 ? (
          <p className="muted" style={{ padding: '0.5rem' }}>
            No groups found. Create one to get started.
          </p>
        ) : (
          groupTree.roots.map((parent) => {
            const childSubgroups = groupTree.childrenByParent.get(parent.id) ?? [];
            return (
              <div key={parent.id}>
                <button
                  type="button"
                  className={`group-item ${parent.id === selectedGroupId ? 'active' : ''}`}
                  onClick={() => {
                    onSelectGroup(parent.id);
                    onCloseDrawer();
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600 }}>
                    {parent.imageUrl ? (
                      <img
                        src={resolveMediaUrl(parent.imageUrl)}
                        alt=""
                        style={{ width: 22, height: 22, borderRadius: 6, objectFit: 'cover' }}
                      />
                    ) : parent.icon ? (
                      <span>{parent.icon}</span>
                    ) : null}
                    {parent.name}
                  </span>
                  <span className="badge">{parent.currency}</span>
                </button>

                {childSubgroups.length > 0 && (
                  <div
                    style={{
                      marginLeft: '0.9rem',
                      paddingLeft: '0.5rem',
                      borderLeft: '2px solid var(--border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.2rem',
                      marginTop: '0.2rem',
                      marginBottom: '0.35rem',
                    }}
                  >
                    {childSubgroups.map((sg) => (
                      <button
                        key={sg.id}
                        type="button"
                        className={`group-item subgroup ${sg.id === selectedGroupId ? 'active' : ''}`}
                        style={{ paddingLeft: '0.65rem' }}
                        onClick={() => {
                          onSelectGroup(sg.id);
                          onCloseDrawer();
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 500 }}>
                          {sg.icon && <span>{sg.icon}</span>}
                          {sg.name}
                        </span>
                        <span className="badge">{sg.currency}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
