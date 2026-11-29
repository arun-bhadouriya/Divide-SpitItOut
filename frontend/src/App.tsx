import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BellRing,
  FolderTree,
  LogOut,
  Menu,
  MessageSquarePlus,
  Pencil,
  Plus,
  Receipt,
  Scale,
  Search,
  SlidersHorizontal,
  Split,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api, getStoredToken, getTransactionApiBase, setStoredToken } from './api/client';
import { AuthPage } from './components/AuthPage';
import { AddExpenseModal, SettleUpModal } from './components/ExpenseModals';
import {
  AddMemberModal,
  CreateGroupModal,
  CreateSubgroupModal,
  EditGroupModal,
} from './components/GroupModals';
import { InstallPwaBanner } from './components/InstallPwaBanner';
import { PendingTransactionsModal } from './components/PendingTransactionsModal';
import { ProfileModal } from './components/ProfileModal';
import { SmsImportModal } from './components/SmsImportModal';
import { syncNativeTransactionListener } from './native/transactionListener';
import type {
  ActivityLog,
  DetectedTransaction,
  Expense,
  Group,
  GroupBalanceReport,
  GroupMember,
  InvitePreview,
  Settlement,
  SimplifiedDebt,
  User,
} from './types';

type Tab = 'expenses' | 'balances' | 'members' | 'subgroups' | 'activity';

const EXPENSE_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'general', label: 'General' },
  { id: 'food', label: 'Food' },
  { id: 'travel', label: 'Travel' },
  { id: 'utilities', label: 'Utilities' },
  { id: 'entertainment', label: 'Entertainment' },
] as const;

function getRecentMonths(count = 6): Array<{ value: string; label: string }> {
  const result: Array<{ value: string; label: string }> = [];
  const now = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
    result.push({ value, label });
  }
  return result;
}

const PENDING_SMS_KEY = 'divide_pending_shared_sms';

function extractSharedSmsFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const parts = [params.get('title'), params.get('text'), params.get('url')]
    .filter((v): v is string => Boolean(v && v.trim()));
  if (parts.length === 0) return null;
  return parts.join(' ').trim();
}
function extractInviteTokenFromPath(): string | null {
  const match = window.location.pathname.match(/^\/invite\/([^/]+)$/);
  return match ? match[1] : null;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [inviteToken, setInviteToken] = useState<string | null>(extractInviteTokenFromPath);
  const [invitePreview, setInvitePreview] = useState<InvitePreview | null>(null);
  const [sharedSmsText, setSharedSmsText] = useState<string>(() => {
    const fromUrl = extractSharedSmsFromUrl();
    if (fromUrl) {
      sessionStorage.setItem(PENDING_SMS_KEY, fromUrl);
      window.history.replaceState({}, '', window.location.pathname);
      return fromUrl;
    }
    return sessionStorage.getItem(PENDING_SMS_KEY) ?? '';
  });
  const [showSmsModal, setShowSmsModal] = useState(false);
  const [pendingTransactions, setPendingTransactions] = useState<DetectedTransaction[]>([]);
  const [showPendingModal, setShowPendingModal] = useState(false);
  const [activePendingTx, setActivePendingTx] = useState<DetectedTransaction | null>(null);

  const [groups, setGroups] = useState<Group[]>([]);
  const [groupQuery, setGroupQuery] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [activeGroup, setActiveGroup] = useState<Group | null>(null);
  const [subgroups, setSubgroups] = useState<Group[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [balanceReport, setBalanceReport] = useState<GroupBalanceReport | null>(null);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);

  const [includeSubgroups, setIncludeSubgroups] = useState(false);
  const recentMonths = useMemo(() => getRecentMonths(6), []);
  const [selectedMonths, setSelectedMonths] = useState<string[]>(() => [getRecentMonths(1)[0].value]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [totalSpend, setTotalSpend] = useState<number>(0);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
  const [activeTab, setActiveTab] = useState<Tab>('expenses');

  // Modals
  const [showProfile, setShowProfile] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showEditGroup, setShowEditGroup] = useState(false);
  const [showCreateSubgroup, setShowCreateSubgroup] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [settlePreset, setSettlePreset] = useState<SimplifiedDebt | null>(null);
  const [showSettleUp, setShowSettleUp] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBootstrapping(false);
      return;
    }
    api
      .me()
      .then((res) => {
        setUser(res.user);
        syncNativeTransactionListener(getTransactionApiBase(), token);
      })
      .catch(() => setStoredToken(null))
      .finally(() => setBootstrapping(false));
  }, []);

  useEffect(() => {
    if (!inviteToken) return;
    api
      .getInvitePreview(inviteToken)
      .then(setInvitePreview)
      .catch(() => setInvitePreview(null));
  }, [inviteToken]);

  const loadGroups = useCallback(async () => {
    if (!user) return;
    const res = await api.searchGroups({
      userId: user.id,
      q: groupQuery,
      includeSubgroups: true,
    });
    setGroups(res.groups);
    if (!selectedGroupId && res.groups.length > 0) {
      setSelectedGroupId(res.groups[0].id);
    }
  }, [user, groupQuery, selectedGroupId]);

  useEffect(() => {
    if (!user || !inviteToken) return;
    api
      .acceptInvite(inviteToken)
      .then((res) => {
        setSelectedGroupId(res.groupId);
        setInviteToken(null);
        setInvitePreview(null);
        window.history.replaceState({}, '', '/');
        loadGroups();
      })
      .catch(() => {
        setInviteToken(null);
        window.history.replaceState({}, '', '/');
      });
  }, [user, inviteToken, loadGroups]);

  const loadPendingTransactions = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.getPendingTransactions();
      setPendingTransactions(res.transactions);
    } catch {
      // ignore transient fetch errors
    }
  }, [user]);

  useEffect(() => {
    loadGroups();
    loadPendingTransactions();
  }, [loadGroups, loadPendingTransactions]);

  // Open SMS Expense prompt automatically if an SMS was shared into the PWA
  useEffect(() => {
    if (user && sharedSmsText && groups.length > 0) {
      setShowSmsModal(true);
    }
  }, [user, sharedSmsText, groups.length]);

  const loadGroupDetails = useCallback(async () => {
    if (!selectedGroupId || !user) return;
    const [groupRes, membersRes, expensesRes, balancesRes, settlementsRes, activityRes] =
      await Promise.all([
        api.getGroup(selectedGroupId),
        api.getMembers(selectedGroupId),
        api.getExpenses(selectedGroupId, {
          includeSubgroups,
          category: selectedCategory,
          months: selectedMonths,
        }),
        api.getBalances(selectedGroupId, includeSubgroups),
        api.getSettlements(selectedGroupId),
        api.getActivity(selectedGroupId),
      ]);

    setActiveGroup(groupRes.group);
    setSubgroups(groupRes.subgroups);
    setMembers(membersRes.members);
    setExpenses(expensesRes.expenses);
    setTotalSpend(expensesRes.totalSpend ?? 0);
    setBalanceReport(balancesRes);
    setSettlements(settlementsRes.settlements);
    setActivities(activityRes.activities);
  }, [selectedGroupId, user, includeSubgroups, selectedCategory, selectedMonths]);

  useEffect(() => {
    loadGroupDetails();
  }, [loadGroupDetails]);

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.userId, m.user?.name ?? m.userId);
    }
    return map;
  }, [members]);

  const myBalance = useMemo(() => {
    if (!balanceReport || !user) return null;
    return balanceReport.balances.find((b) => b.userId === user.id) ?? null;
  }, [balanceReport, user]);

  // Build hierarchical tree so subgroups always appear strictly under their parent group
  const groupTree = useMemo(() => {
    const byId = new Map(groups.map((g) => [g.id, g]));
    const childrenByParent = new Map<string, Group[]>();
    const roots: Group[] = [];

    for (const g of groups) {
      if (g.parentGroupId && byId.has(g.parentGroupId)) {
        const list = childrenByParent.get(g.parentGroupId) ?? [];
        list.push(g);
        childrenByParent.set(g.parentGroupId, list);
      } else {
        roots.push(g);
      }
    }

    return { roots, childrenByParent };
  }, [groups]);

  function handleLogout() {
    setStoredToken(null);
    syncNativeTransactionListener('', '');
    setUser(null);
    setGroups([]);
    setSelectedGroupId(null);
    setActiveGroup(null);
    setDrawerOpen(false);
  }

  async function handleDeleteExpense(expenseId: string) {
    if (!activeGroup) return;
    await api.deleteExpense(activeGroup.id, expenseId);
    await loadGroupDetails();
  }

  if (bootstrapping) {
    return (
      <div className="auth-shell">
        <p className="muted">Loading Divide...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div>
        <InstallPwaBanner />
        {invitePreview && (
          <div
            style={{
              background: '#ecfdf5',
              borderBottom: '1px solid #a7f3d0',
              padding: '0.75rem 1rem',
              textAlign: 'center',
              fontSize: '0.9rem',
            }}
          >
            <strong>{invitePreview.inviterName}</strong> invited you to join{' '}
            <strong>{invitePreview.groupName}</strong>. Sign in or create an account below to
            join automatically!
          </div>
        )}
        <AuthPage
          onAuthenticated={(u) => {
            setUser(u);
            const tok = getStoredToken();
            if (tok) {
              syncNativeTransactionListener(getTransactionApiBase(), tok);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <InstallPwaBanner />

      <div className="mobile-topbar">
        <button
          type="button"
          className="btn btn-secondary"
          style={{ padding: '0.4rem 0.65rem', minHeight: 36 }}
          onClick={() => setDrawerOpen(true)}
          aria-label="Open groups menu"
        >
          <Menu size={18} />
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <div className="brand-badge" style={{ width: 28, height: 28, borderRadius: 8 }}>
            <Split size={15} />
          </div>
          <strong>{activeGroup ? activeGroup.name : 'Divide'}</strong>
        </div>
        {activeGroup ? (
          <button
            type="button"
            className="btn btn-primary"
            style={{ padding: '0.4rem 0.7rem', minHeight: 36 }}
            onClick={() => setShowAddExpense(true)}
            aria-label="Add expense"
          >
            <Plus size={16} />
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            style={{ padding: '0.4rem 0.7rem', minHeight: 36 }}
            onClick={() => setShowCreateGroup(true)}
            aria-label="New group"
          >
            <Plus size={16} />
          </button>
        )}
      </div>

      <div
        className={`drawer-backdrop ${drawerOpen ? 'open' : ''}`}
        onClick={() => setDrawerOpen(false)}
      />

      <div className="app-layout">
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
                  setDrawerOpen(false);
                  setShowCreateGroup(true);
                }}
              >
                <Plus size={16} /> New
              </button>
              {drawerOpen && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '0.4rem', minHeight: 36 }}
                  onClick={() => setDrawerOpen(false)}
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
              onClick={() => setShowProfile(true)}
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
                  src={user.avatarUrl}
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
              onClick={handleLogout}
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
              onChange={(e) => setGroupQuery(e.target.value)}
            />
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            style={{
              justifyContent: 'space-between',
              background: pendingTransactions.length > 0 ? '#fef3c7' : undefined,
              borderColor: pendingTransactions.length > 0 ? '#fcd34d' : undefined,
              color: pendingTransactions.length > 0 ? '#92400e' : undefined,
            }}
            onClick={() => {
              setDrawerOpen(false);
              setShowPendingModal(true);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <BellRing size={15} /> Detected Debits
            </span>
            <span className="badge">{pendingTransactions.length}</span>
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
                        setSelectedGroupId(parent.id);
                        setDrawerOpen(false);
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600 }}>
                        {parent.imageUrl ? (
                          <img
                            src={parent.imageUrl}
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
                              setSelectedGroupId(sg.id);
                              setDrawerOpen(false);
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

        <main className="main-content">
          {!activeGroup ? (
            <div className="card empty-state">
              <h2>Welcome to Divide</h2>
              <p className="muted">
                Create a group to split bills with friends, roommates, or travel buddies.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowCreateGroup(true)}
              >
                <Plus size={16} /> Create Your First Group
              </button>
            </div>
          ) : (
            <>
              <section className="hero-card">
                <div className="row-between" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                      {activeGroup.imageUrl ? (
                        <img
                          src={activeGroup.imageUrl}
                          alt={activeGroup.name}
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: 10,
                            objectFit: 'cover',
                            border: '2px solid rgba(255,255,255,0.4)',
                          }}
                        />
                      ) : activeGroup.icon ? (
                        <span style={{ fontSize: '1.6rem', lineHeight: 1 }}>{activeGroup.icon}</span>
                      ) : null}
                      <h2 className="hero-title">{activeGroup.name}</h2>
                      <span
                        className="badge"
                        style={{
                          background: 'rgba(255,255,255,0.18)',
                          borderColor: 'rgba(255,255,255,0.28)',
                          color: '#fff',
                        }}
                      >
                        {activeGroup.category}
                      </span>
                      <button
                        type="button"
                        className="btn hero-btn"
                        style={{ minHeight: 28, padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                        onClick={() => setShowEditGroup(true)}
                        aria-label="Edit group"
                      >
                        <Pencil size={13} /> Edit
                      </button>
                    </div>
                    {activeGroup.description && (
                      <p style={{ margin: '0.25rem 0 0', opacity: 0.88, fontSize: '0.88rem' }}>
                        {activeGroup.description}
                      </p>
                    )}
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '0.78rem', opacity: 0.85 }}>Your net balance</div>
                    <div className="hero-balance">
                      {myBalance
                        ? `${myBalance.netCents > 0 ? '+' : ''}${myBalance.netAmount} ${activeGroup.currency}`
                        : `0 ${activeGroup.currency}`}
                    </div>
                  </div>
                </div>

                <div className="hero-actions">
                  <button
                    type="button"
                    className="btn hero-btn-solid"
                    onClick={() => setShowAddExpense(true)}
                  >
                    <Plus size={15} /> Add Expense
                  </button>
                  <button
                    type="button"
                    className="btn hero-btn"
                    onClick={() => {
                      setSharedSmsText('');
                      setShowSmsModal(true);
                    }}
                  >
                    <MessageSquarePlus size={15} /> From SMS
                  </button>
                  <button
                    type="button"
                    className="btn hero-btn"
                    onClick={() => {
                      setSettlePreset(null);
                      setShowSettleUp(true);
                    }}
                  >
                    <Scale size={15} /> Settle Up
                  </button>
                  <button
                    type="button"
                    className="btn hero-btn"
                    onClick={() => setShowAddMember(true)}
                  >
                    <UserPlus size={15} /> Invite / Add
                  </button>
                  <button
                    type="button"
                    className="btn hero-btn"
                    onClick={() => setShowCreateSubgroup(true)}
                  >
                    <FolderTree size={15} /> Subgroup
                  </button>
                </div>
              </section>

              <div className="tabs-bar">
                <div className="tabs desktop-tabs" role="tablist">
                  {(
                    [
                      ['expenses', `Expenses (${expenses.length})`],
                      ['balances', 'Balances'],
                      ['members', `Members (${members.length})`],
                      ['subgroups', `Subgroups (${subgroups.length})`],
                      ['activity', 'Activity'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === key}
                      className={`tab-btn ${activeTab === key ? 'active' : ''}`}
                      onClick={() => setActiveTab(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {(activeTab === 'expenses' || activeTab === 'balances') &&
                  subgroups.length > 0 && (
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        fontSize: '0.85rem',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={includeSubgroups}
                        onChange={(e) => setIncludeSubgroups(e.target.checked)}
                      />
                      Include subgroups
                    </label>
                  )}
              </div>

              {activeTab === 'expenses' && (
                <div className="stack">
                  <div className="card" style={{ padding: '0.95rem 1.15rem' }}>
                    <div className="row-between" style={{ flexWrap: 'wrap', marginBottom: '0.65rem' }}>
                      <div>
                        <div className="muted" style={{ fontSize: '0.78rem' }}>
                          {selectedMonths.length === 0
                            ? 'All-Time Group Spend'
                            : `Spend (${selectedMonths.length} ${selectedMonths.length === 1 ? 'month' : 'months'})`}
                        </div>
                        <strong style={{ fontSize: '1.2rem' }}>
                          {totalSpend} {activeGroup.currency}
                        </strong>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        {editingBudget ? (
                          <form
                            style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const val = Number(budgetInput);
                              if (Number.isFinite(val) && val >= 0) {
                                const res = await api.updateProfile({ monthlyBudget: val });
                                setUser(res.user);
                              }
                              setEditingBudget(false);
                            }}
                          >
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={budgetInput}
                              onChange={(e) => setBudgetInput(e.target.value)}
                              style={{ width: 110, padding: '0.35rem 0.5rem' }}
                              placeholder="Budget"
                            />
                            <button type="submit" className="btn btn-primary" style={{ minHeight: 32, padding: '0.25rem 0.6rem' }}>
                              Save
                            </button>
                          </form>
                        ) : (
                          <div>
                            <div className="muted" style={{ fontSize: '0.78rem' }}>
                              Monthly Budget:{' '}
                              <strong>
                                {user.monthlyBudgetCents
                                  ? `${user.monthlyBudgetCents / 100} ${user.defaultCurrency}`
                                  : 'Not set'}
                              </strong>
                            </div>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ minHeight: 28, padding: '0.2rem 0.55rem', fontSize: '0.75rem', marginTop: '0.2rem' }}
                              onClick={() => {
                                setBudgetInput(
                                  user.monthlyBudgetCents ? String(user.monthlyBudgetCents / 100) : ''
                                );
                                setEditingBudget(true);
                              }}
                            >
                              Update Monthly Spend
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {user.monthlyBudgetCents && user.monthlyBudgetCents > 0 ? (
                      <div
                        style={{
                          height: 7,
                          borderRadius: 999,
                          background: 'var(--surface-muted)',
                          overflow: 'hidden',
                          marginBottom: '0.75rem',
                        }}
                      >
                        <div
                          style={{
                            height: '100%',
                            width: `${Math.min(100, (totalSpend / (user.monthlyBudgetCents / 100)) * 100)}%`,
                            background:
                              totalSpend > user.monthlyBudgetCents / 100
                                ? 'var(--danger)'
                                : 'var(--primary)',
                          }}
                        />
                      </div>
                    ) : null}

                    <div className="row-between" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div className="muted" style={{ fontSize: '0.8rem' }}>
                        Showing:{' '}
                        <strong>
                          {selectedMonths.length === 0
                            ? 'All Time'
                            : selectedMonths
                                .map((m) => recentMonths.find((r) => r.value === m)?.label ?? m)
                                .join(', ')}
                        </strong>{' '}
                        ·{' '}
                        <strong>
                          {EXPENSE_CATEGORIES.find((c) => c.id === selectedCategory)?.label ?? 'All'}
                        </strong>
                      </div>
                      <button
                        type="button"
                        className={`btn ${filtersOpen ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ minHeight: 32, padding: '0.25rem 0.65rem', fontSize: '0.78rem' }}
                        onClick={() => setFiltersOpen((prev) => !prev)}
                      >
                        <SlidersHorizontal size={13} /> {filtersOpen ? 'Hide Filters' : 'Filters'}
                      </button>
                    </div>

                    {filtersOpen && (
                      <div
                        style={{
                          marginTop: '0.75rem',
                          paddingTop: '0.75rem',
                          borderTop: '1px solid var(--border)',
                        }}
                      >
                        <div className="muted" style={{ fontSize: '0.74rem', marginBottom: '0.35rem' }}>
                          Months (select one or multiple)
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.65rem' }}>
                          <button
                            type="button"
                            className={`tab-btn ${selectedMonths.length === 0 ? 'active' : ''}`}
                            style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
                            onClick={() => setSelectedMonths([])}
                          >
                            All Time
                          </button>
                          {recentMonths.map((m) => {
                            const active = selectedMonths.includes(m.value);
                            return (
                              <button
                                key={m.value}
                                type="button"
                                className={`tab-btn ${active ? 'active' : ''}`}
                                style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem' }}
                                onClick={() =>
                                  setSelectedMonths((prev) =>
                                    prev.includes(m.value)
                                      ? prev.filter((x) => x !== m.value)
                                      : [...prev, m.value]
                                  )
                                }
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="muted" style={{ fontSize: '0.74rem', marginBottom: '0.35rem' }}>
                          Category
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                          {EXPENSE_CATEGORIES.map((cat) => (
                            <button
                              key={cat.id}
                              type="button"
                              className={`tab-btn ${selectedCategory === cat.id ? 'active' : ''}`}
                              style={{ padding: '0.28rem 0.6rem', fontSize: '0.75rem' }}
                              onClick={() => setSelectedCategory(cat.id)}
                            >
                              {cat.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {expenses.length === 0 ? (
                    <div className="card empty-state">
                      <Receipt size={32} style={{ marginBottom: '0.5rem' }} />
                      <p>No expenses yet in this group.</p>
                    </div>
                  ) : (
                    expenses.map((exp) => (
                      <div key={exp.id} className="card row-between">
                        <div>
                          <div style={{ fontWeight: 600 }}>{exp.description}</div>
                          <div className="muted">
                            Paid by{' '}
                            {exp.paidBy
                              .map(
                                (p) =>
                                  `${memberNameMap.get(p.userId) ?? p.userId} (${p.amount} ${exp.currency})`
                              )
                              .join(', ')}{' '}
                            · {exp.splitType} · {exp.category}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                          <strong>
                            {exp.amount} {exp.currency}
                          </strong>
                          <button
                            type="button"
                            className="btn btn-danger-ghost"
                            onClick={() => handleDeleteExpense(exp.id)}
                            aria-label={`Delete ${exp.description}`}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'balances' && balanceReport && (
                <div className="grid-2">
                  <div className="card">
                    <h3 style={{ marginTop: 0 }}>Net Member Balances</h3>
                    <div className="stack">
                      {balanceReport.balances.map((b) => (
                        <div key={b.userId} className="row-between">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                            <div className="avatar-circle" style={{ width: 28, height: 28, fontSize: '0.72rem' }}>
                              {initials(memberNameMap.get(b.userId) ?? b.userId)}
                            </div>
                            <span>{memberNameMap.get(b.userId) ?? b.userId}</span>
                          </div>
                          <span
                            className={
                              b.netCents > 0
                                ? 'amount-pos'
                                : b.netCents < 0
                                  ? 'amount-neg'
                                  : 'muted'
                            }
                          >
                            {b.netCents > 0 ? '+' : ''}
                            {b.netAmount} {balanceReport.currency}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="card">
                    <h3 style={{ marginTop: 0 }}>Suggested Settlements</h3>
                    {balanceReport.simplifiedDebts.length === 0 ? (
                      <p className="muted">Everyone is settled up!</p>
                    ) : (
                      <div className="stack">
                        {balanceReport.simplifiedDebts.map((debt, idx) => (
                          <div key={idx} className="row-between">
                            <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                              <strong>{memberNameMap.get(debt.fromUserId) ?? debt.fromUserId}</strong>
                              <ArrowRight size={14} />
                              <strong>{memberNameMap.get(debt.toUserId) ?? debt.toUserId}</strong>
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                              <span>
                                {debt.amount} {balanceReport.currency}
                              </span>
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ padding: '0.3rem 0.65rem', minHeight: 32 }}
                                onClick={() => {
                                  setSettlePreset(debt);
                                  setShowSettleUp(true);
                                }}
                              >
                                Settle
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {settlements.length > 0 && (
                      <>
                        <h4 style={{ marginBottom: '0.5rem' }}>Recent Settlements</h4>
                        <div className="stack">
                          {settlements.map((s) => (
                            <div key={s.id} className="muted row-between">
                              <span>
                                {memberNameMap.get(s.fromUserId) ?? s.fromUserId} paid{' '}
                                {memberNameMap.get(s.toUserId) ?? s.toUserId}
                              </span>
                              <span>
                                {s.amount} {s.currency}
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'members' && (
                <div className="card stack">
                  {members.map((m) => (
                    <div key={m.userId} className="row-between">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                        <div className="avatar-circle">
                          {initials(m.user?.name ?? m.userId)}
                        </div>
                        <div>
                          <div style={{ fontWeight: 600 }}>{m.user?.name ?? m.userId}</div>
                          <div className="muted">{m.user?.email}</div>
                        </div>
                      </div>
                      <span className="badge">{m.role}</span>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'subgroups' && (
                <div className="stack">
                  {subgroups.length === 0 ? (
                    <div className="card empty-state">
                      <FolderTree size={30} style={{ marginBottom: '0.5rem' }} />
                      <p>No subgroups yet.</p>
                    </div>
                  ) : (
                    subgroups.map((sg) => (
                      <div key={sg.id} className="card row-between">
                        <div>
                          <strong>{sg.name}</strong>
                          {sg.description && <div className="muted">{sg.description}</div>}
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => setSelectedGroupId(sg.id)}
                        >
                          Open
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'activity' && (
                <div className="card stack">
                  {activities.length === 0 ? (
                    <p className="muted">No activity recorded yet.</p>
                  ) : (
                    activities.map((act) => (
                      <div key={act.id} className="row-between">
                        <span>{act.summary}</span>
                        <span className="muted">
                          {new Date(act.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {activeGroup && (
        <nav className="bottom-nav" aria-label="Group sections">
          <button
            type="button"
            className={`bottom-nav-btn ${activeTab === 'expenses' ? 'active' : ''}`}
            onClick={() => setActiveTab('expenses')}
          >
            <Receipt size={18} />
            Expenses
          </button>
          <button
            type="button"
            className={`bottom-nav-btn ${activeTab === 'balances' ? 'active' : ''}`}
            onClick={() => setActiveTab('balances')}
          >
            <Scale size={18} />
            Balances
          </button>
          <button
            type="button"
            className={`bottom-nav-btn ${activeTab === 'members' ? 'active' : ''}`}
            onClick={() => setActiveTab('members')}
          >
            <Users size={18} />
            Members
          </button>
          <button
            type="button"
            className={`bottom-nav-btn ${activeTab === 'subgroups' ? 'active' : ''}`}
            onClick={() => setActiveTab('subgroups')}
          >
            <FolderTree size={18} />
            Subgroups
          </button>
          <button
            type="button"
            className={`bottom-nav-btn ${activeTab === 'activity' ? 'active' : ''}`}
            onClick={() => setActiveTab('activity')}
          >
            <Activity size={18} />
            Activity
          </button>
        </nav>
      )}

      <ProfileModal
        open={showProfile}
        user={user}
        onClose={() => setShowProfile(false)}
        onUpdated={(updatedUser) => setUser(updatedUser)}
      />

      <CreateGroupModal
        open={showCreateGroup}
        onClose={() => setShowCreateGroup(false)}
        onCreated={(g) => {
          loadGroups();
          setSelectedGroupId(g.id);
        }}
      />

      {activeGroup && (
        <>
          <EditGroupModal
            open={showEditGroup}
            group={activeGroup}
            onClose={() => setShowEditGroup(false)}
            onUpdated={() => {
              loadGroups();
              loadGroupDetails();
            }}
          />
          <CreateSubgroupModal
            open={showCreateSubgroup}
            parentGroup={activeGroup}
            onClose={() => setShowCreateSubgroup(false)}
            onCreated={() => {
              loadGroups();
              loadGroupDetails();
            }}
          />
          <AddMemberModal
            open={showAddMember}
            groupId={activeGroup.id}
            groupName={activeGroup.name}
            onClose={() => setShowAddMember(false)}
            onAdded={loadGroupDetails}
          />
          <AddExpenseModal
            open={showAddExpense}
            groupId={activeGroup.id}
            currency={activeGroup.currency}
            members={members}
            currentUserId={user.id}
            onClose={() => setShowAddExpense(false)}
            onCreated={loadGroupDetails}
          />
          <SettleUpModal
            open={showSettleUp}
            groupId={activeGroup.id}
            currency={activeGroup.currency}
            members={members}
            preset={settlePreset}
            onClose={() => setShowSettleUp(false)}
            onSettled={loadGroupDetails}
          />
        </>
      )}

      {groups.length > 0 && (
        <SmsImportModal
          open={showSmsModal}
          initialSmsText={sharedSmsText}
          groups={groups}
          defaultGroupId={selectedGroupId}
          currentUserId={user.id}
          onClose={() => {
            setShowSmsModal(false);
            setSharedSmsText('');
            setActivePendingTx(null);
            sessionStorage.removeItem(PENDING_SMS_KEY);
          }}
          onCreated={async (gid) => {
            if (activePendingTx) {
              await api.markTransactionAdded(activePendingTx.id, gid);
              setActivePendingTx(null);
              loadPendingTransactions();
            }
            sessionStorage.removeItem(PENDING_SMS_KEY);
            setSharedSmsText('');
            setSelectedGroupId(gid);
            loadGroupDetails();
          }}
        />
      )}

      <PendingTransactionsModal
        open={showPendingModal}
        transactions={pendingTransactions}
        onClose={() => setShowPendingModal(false)}
        onRefresh={loadPendingTransactions}
        onAddToGroup={(tx) => {
          setShowPendingModal(false);
          setActivePendingTx(tx);
          setSharedSmsText(tx.rawText);
          setShowSmsModal(true);
        }}
      />
    </div>
  );
}

export default App;
