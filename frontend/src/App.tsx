import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  FolderTree,
  Menu,
  Plus,
  Receipt,
  Scale,
  Split,
  Users,
  X,
} from 'lucide-react';
import {
  api,
  ApiError,
  getCoreApiBase,
  getStoredIngestKey,
  getStoredToken,
  getTransactionApiBase,
  setStoredIngestKey,
  setStoredToken,
  setUnauthorizedHandler,
} from './api/client';
import { AuthPage } from './components/AuthPage';
import { BalancesTab } from './components/BalancesTab';
import { AddExpenseModal, SettleUpModal } from './components/ExpenseModals';
import { ExpensesTab } from './components/ExpensesTab';
import { GroupHero } from './components/GroupHero';
import {
  AddMemberModal,
  CreateGroupModal,
  CreateSubgroupModal,
  EditGroupModal,
} from './components/GroupModals';
import { InstallPwaBanner } from './components/InstallPwaBanner';
import { AndroidAutoDetectBanner } from './components/AndroidAutoDetectBanner';
import { AndroidMicroserviceModal } from './components/AndroidMicroserviceModal';
import { MobileAppModal } from './components/MobileAppModal';
import { PlatformOsIcon } from './components/PlatformIcons';
import { MembersTab } from './components/MembersTab';
import { PendingTransactionsModal } from './components/PendingTransactionsModal';
import { ProfileModal } from './components/ProfileModal';
import { Sidebar } from './components/Sidebar';
import { SmsImportModal } from './components/SmsImportModal';
import { isAndroidNativeApp, syncNativeTransactionListener } from './native/transactionListener';
import {
  buildAndroidPairingUrl,
  getAndroidCompanionPref,
  getDevicePlatform,
  isAndroidWebBrowser,
  setAndroidCompanionPref,
  type AndroidCompanionPref,
} from './utils/androidCompanion';
import type {
  ActivityLog,
  DetectedTransaction,
  Expense,
  Group,
  GroupBalanceReport,
  GroupInvite,
  GroupMember,
  InvitePreview,
  Settlement,
  SimplifiedDebt,
  User,
} from './types';

type Tab = 'expenses' | 'balances' | 'members' | 'subgroups' | 'activity';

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

function extractResetTokenFromUrl(): string | null {
  if (!window.location.pathname.startsWith('/reset-password')) return null;
  const params = new URLSearchParams(window.location.search);
  const token = params.get('token')?.trim();
  return token || null;
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [reSyncPairingUrl, setReSyncPairingUrl] = useState<string | null>(null);

  const [inviteToken, setInviteToken] = useState<string | null>(extractInviteTokenFromPath);
  const [resetPasswordToken, setResetPasswordToken] = useState<string | null>(extractResetTokenFromUrl);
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
  const [showAndroidSetupModal, setShowAndroidSetupModal] = useState(false);
  const [showMobileAppModal, setShowMobileAppModal] = useState(false);
  const devicePlatform = useMemo(() => getDevicePlatform(), []);
  const [androidPref, setAndroidPref] = useState<AndroidCompanionPref>(() =>
    getAndroidCompanionPref()
  );
  const [activePendingTx, setActivePendingTx] = useState<DetectedTransaction | null>(null);

  const [groups, setGroups] = useState<Group[]>([]);
  const [groupQuery, setGroupQuery] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [activeGroup, setActiveGroup] = useState<Group | null>(null);
  const [subgroups, setSubgroups] = useState<Group[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [invites, setInvites] = useState<GroupInvite[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [balanceReport, setBalanceReport] = useState<GroupBalanceReport | null>(null);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);

  const [includeSubgroups, setIncludeSubgroups] = useState(false);
  const recentMonths = useMemo(() => getRecentMonths(6), []);
  const [selectedMonths, setSelectedMonths] = useState<string[]>(() => [getRecentMonths(1)[0].value]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalExpenses, setTotalExpenses] = useState(0);
  const [totalSpend, setTotalSpend] = useState<number>(0);
  const [totalSpendByCurrency, setTotalSpendByCurrency] = useState<Record<string, number>>({});
  const [activeTab, setActiveTab] = useState<Tab>('expenses');

  // Modals
  const [showProfile, setShowProfile] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showEditGroup, setShowEditGroup] = useState(false);
  const [showCreateSubgroup, setShowCreateSubgroup] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [settlePreset, setSettlePreset] = useState<SimplifiedDebt | null>(null);
  const [showSettleUp, setShowSettleUp] = useState(false);

  const reportError = useCallback((err: unknown, fallback: string) => {
    setErrorBanner(err instanceof ApiError ? err.message : fallback);
  }, []);

  const refreshPairingAndReingest = useCallback(
    async (
      authenticatedUser: User,
      options: { isFreshLogin?: boolean; hasIngestKeyOnServer?: boolean } = {}
    ) => {
      try {
        const flushed = await api.flushPwaIngestQueue();
        if (flushed > 0) {
          setInfoBanner(`Synced ${flushed} queued transaction(s) after sign-in.`);
          api
            .getPendingTransactions()
            .then((r) => setPendingTransactions(r.transactions))
            .catch(() => {});
        }
      } catch {
        // ignore transient queue errors
      }

      const companionEnabled =
        isAndroidNativeApp() ||
        (isAndroidWebBrowser() && getAndroidCompanionPref() === 'enabled');
      const existingKey = getStoredIngestKey();

      if (
        companionEnabled &&
        (options.isFreshLogin || !existingKey || options.hasIngestKeyOnServer === false)
      ) {
        try {
          const res = await api.generateIngestKey();
          setStoredIngestKey(res.ingestKey);
          await syncNativeTransactionListener(getTransactionApiBase(), res.ingestKey);

          if (isAndroidWebBrowser()) {
            const pairUrl = buildAndroidPairingUrl({
              apiUrl: getTransactionApiBase(),
              ingestKey: res.ingestKey,
              coreApiUrl: getCoreApiBase(),
              webUrl: window.location.origin,
              userName: authenticatedUser.name,
            });
            setReSyncPairingUrl(pairUrl);
            setInfoBanner(
              'Pairing key refreshed after sign-in. Tap "Re-sync Android App" to update your phone.'
            );
          }
          return;
        } catch {
          // fallback below
        }
      }

      const fallbackToken = getStoredIngestKey() || getStoredToken();
      if (fallbackToken) {
        await syncNativeTransactionListener(getTransactionApiBase(), fallbackToken);
      }
    },
    []
  );

  useEffect(() => {
    setUnauthorizedHandler(() => {
      syncNativeTransactionListener('', '');
      setUser(null);
      setGroups([]);
      setSelectedGroupId(null);
      setActiveGroup(null);
      setReSyncPairingUrl(null);
      setInfoBanner('Session expired or auth key changed. Please sign in to re-sync pairing.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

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
        refreshPairingAndReingest(res.user, {
          isFreshLogin: false,
          hasIngestKeyOnServer: res.hasIngestKey,
        });
      })
      .catch(() => setStoredToken(null))
      .finally(() => setBootstrapping(false));
  }, [refreshPairingAndReingest]);

  useEffect(() => {
    if (!inviteToken) return;
    api
      .getInvitePreview(inviteToken)
      .then(setInvitePreview)
      .catch(() => setInvitePreview(null));
  }, [inviteToken]);

  const loadGroups = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.searchGroups({
        userId: user.id,
        q: groupQuery,
        includeSubgroups: true,
      });
      setGroups(res.groups);
      setSelectedGroupId((prev) => {
        if (prev && res.groups.some((g) => g.id === prev)) return prev;
        return res.groups[0]?.id ?? null;
      });
    } catch (err) {
      reportError(err, 'Failed to load groups');
    }
  }, [user, groupQuery, reportError]);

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
      .catch((err) => {
        reportError(err, 'Unable to accept invite');
        setInviteToken(null);
        window.history.replaceState({}, '', '/');
      });
  }, [user, inviteToken, loadGroups, reportError]);

  const loadPendingTransactions = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.getPendingTransactions();
      setPendingTransactions(res.transactions);
    } catch {
      // transaction-service may be optional in some deployments
    }
  }, [user]);

  useEffect(() => {
    loadGroups();
    loadPendingTransactions();
  }, [loadGroups, loadPendingTransactions]);

  useEffect(() => {
    if (!user) return;
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') {
        loadPendingTransactions();
      }
    };
    const intervalId = window.setInterval(refreshIfVisible, 15_000);
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [user, loadPendingTransactions]);

  useEffect(() => {
    if (user && sharedSmsText && groups.length > 0) {
      setShowSmsModal(true);
    }
  }, [user, sharedSmsText, groups.length]);

  const loadGroupDetails = useCallback(async () => {
    if (!selectedGroupId || !user) return;
    try {
      const [
        groupRes,
        membersRes,
        invitesRes,
        expensesRes,
        balancesRes,
        settlementsRes,
        activityRes,
      ] = await Promise.all([
        api.getGroup(selectedGroupId),
        api.getMembers(selectedGroupId),
        api.getInvites(selectedGroupId),
        api.getExpenses(selectedGroupId, {
          includeSubgroups,
          category: selectedCategory,
          months: selectedMonths,
          page,
          limit: 25,
        }),
        api.getBalances(selectedGroupId, includeSubgroups),
        api.getSettlements(selectedGroupId),
        api.getActivity(selectedGroupId),
      ]);

      setActiveGroup(groupRes.group);
      setSubgroups(groupRes.subgroups);
      setMembers(membersRes.members);
      setInvites(invitesRes.invites);
      setExpenses(expensesRes.expenses);
      setTotalSpend(expensesRes.totalSpend ?? 0);
      setTotalSpendByCurrency(expensesRes.totalSpendByCurrency ?? {});
      setTotalExpenses(expensesRes.pagination.total);
      setTotalPages(Math.max(1, expensesRes.pagination.totalPages));
      setBalanceReport(balancesRes);
      setSettlements(settlementsRes.settlements);
      setActivities(activityRes.activities);
    } catch (err) {
      reportError(err, 'Failed to load group details');
    }
  }, [selectedGroupId, user, includeSubgroups, selectedCategory, selectedMonths, page, reportError]);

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

  const isCurrentUserAdmin = useMemo(() => {
    if (!user) return false;
    return members.some((m) => m.userId === user.id && m.role === 'ADMIN');
  }, [members, user]);

  const myBalance = useMemo(() => {
    if (!balanceReport || !user) return null;
    return balanceReport.balances.find((b) => b.userId === user.id) ?? null;
  }, [balanceReport, user]);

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

  function handleSelectGroup(gid: string) {
    setSelectedGroupId(gid);
    setPage(1);
    setErrorBanner(null);
  }

  function handleLogout() {
    setStoredToken(null);
    syncNativeTransactionListener('', '');
    setUser(null);
    setGroups([]);
    setSelectedGroupId(null);
    setActiveGroup(null);
    setDrawerOpen(false);
    setErrorBanner(null);
  }

  async function handleDeleteExpense(expenseId: string) {
    if (!activeGroup) return;
    try {
      await api.deleteExpense(activeGroup.id, expenseId);
      await loadGroupDetails();
    } catch (err) {
      reportError(err, 'Failed to delete expense');
    }
  }

  async function handleRemoveMember(userId: string) {
    if (!activeGroup) return;
    try {
      await api.removeMember(activeGroup.id, userId);
      if (user && userId === user.id) {
        setSelectedGroupId(null);
        setActiveGroup(null);
        await loadGroups();
      } else {
        await loadGroupDetails();
      }
    } catch (err) {
      reportError(err, 'Failed to remove member');
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    if (!activeGroup) return;
    try {
      await api.revokeInvite(activeGroup.id, inviteId);
      await loadGroupDetails();
    } catch (err) {
      reportError(err, 'Failed to revoke invite');
    }
  }

  async function handleUpdateBudget(monthlyBudget: number) {
    try {
      const res = await api.updateProfile({ monthlyBudget });
      setUser(res.user);
    } catch (err) {
      reportError(err, 'Failed to update monthly budget');
    }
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
        {infoBanner && (
          <div
            role="status"
            style={{
              background: '#fef3c7',
              borderBottom: '1px solid #fcd34d',
              padding: '0.65rem 1rem',
              textAlign: 'center',
              fontSize: '0.88rem',
            }}
          >
            {infoBanner}
          </div>
        )}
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
          initialResetToken={resetPasswordToken}
          onResetTokenConsumed={() => {
            setResetPasswordToken(null);
            if (window.location.pathname.startsWith('/reset-password')) {
              window.history.replaceState({}, '', '/');
            }
          }}
          onAuthenticated={(u) => {
            setUser(u);
            refreshPairingAndReingest(u, { isFreshLogin: true });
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0.4rem 0.55rem', minHeight: 36 }}
            onClick={() => setShowMobileAppModal(true)}
            aria-label={
              devicePlatform === 'android'
                ? 'Download Android app'
                : devicePlatform === 'ios'
                  ? 'iPhone app and shortcuts'
                  : 'Download mobile apps'
            }
            title={
              devicePlatform === 'android'
                ? 'Download Android App'
                : devicePlatform === 'ios'
                  ? 'iPhone App & Shortcuts'
                  : 'Mobile Apps'
            }
          >
            <PlatformOsIcon platform={devicePlatform} size={17} />
          </button>
          {activeGroup ? (
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: '0.4rem 0.7rem', minHeight: 36 }}
              onClick={() => {
                setEditingExpense(null);
                setShowAddExpense(true);
              }}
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
      </div>

      <div
        className={`drawer-backdrop ${drawerOpen ? 'open' : ''}`}
        onClick={() => setDrawerOpen(false)}
      />

      <div className="app-layout">
        <Sidebar
          user={user}
          drawerOpen={drawerOpen}
          groupQuery={groupQuery}
          pendingCount={pendingTransactions.length}
          groupTree={groupTree}
          selectedGroupId={selectedGroupId}
          onCloseDrawer={() => setDrawerOpen(false)}
          onOpenCreateGroup={() => setShowCreateGroup(true)}
          onOpenProfile={() => setShowProfile(true)}
          onLogout={handleLogout}
          onGroupQueryChange={setGroupQuery}
          onOpenPending={() => setShowPendingModal(true)}
          onOpenMobileApp={() => setShowMobileAppModal(true)}
          onSelectGroup={handleSelectGroup}
        />

        <main className="main-content">
          {isAndroidWebBrowser() && androidPref === null && !getStoredIngestKey() && (
            <AndroidAutoDetectBanner
              onEnableNow={() => setShowAndroidSetupModal(true)}
              onEnableLater={() => {
                setAndroidCompanionPref('later');
                setAndroidPref('later');
              }}
            />
          )}

          {infoBanner && (
            <div
              className="card row-between"
              role="status"
              style={{
                marginBottom: '0.85rem',
                background: 'var(--primary-soft)',
                borderColor: '#a7f3d0',
                padding: '0.7rem 0.9rem',
                gap: '0.6rem',
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontSize: '0.84rem', color: 'var(--primary-dark)' }}>
                {infoBanner}
              </span>
              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                {reSyncPairingUrl && (
                  <a
                    href={reSyncPairingUrl}
                    className="btn btn-primary"
                    style={{ minHeight: 30, padding: '0.25rem 0.65rem', fontSize: '0.76rem' }}
                    onClick={() => setReSyncPairingUrl(null)}
                  >
                    Re-sync Android App
                  </a>
                )}
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 28, padding: '0.15rem 0.45rem', fontSize: '0.75rem' }}
                  onClick={() => {
                    setInfoBanner(null);
                    setReSyncPairingUrl(null);
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {errorBanner && (
            <div className="alert-error row-between" role="alert">
              <span>{errorBanner}</span>
              <button
                type="button"
                className="btn btn-danger-ghost"
                style={{ minHeight: 28, padding: '0.15rem 0.4rem' }}
                onClick={() => setErrorBanner(null)}
                aria-label="Dismiss error"
              >
                <X size={14} />
              </button>
            </div>
          )}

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
              <GroupHero
                group={activeGroup}
                isAdmin={isCurrentUserAdmin}
                myBalance={myBalance}
                onEditGroup={() => setShowEditGroup(true)}
                onAddExpense={() => {
                  setEditingExpense(null);
                  setShowAddExpense(true);
                }}
                onOpenSms={() => {
                  setSharedSmsText('');
                  setShowSmsModal(true);
                }}
                onSettleUp={() => {
                  setSettlePreset(null);
                  setShowSettleUp(true);
                }}
                onInviteMember={() => setShowAddMember(true)}
                onCreateSubgroup={() => setShowCreateSubgroup(true)}
              />

              <div className="tabs-bar">
                <div className="tabs desktop-tabs" role="tablist">
                  {(
                    [
                      ['expenses', `Expenses (${totalExpenses})`],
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
                        onChange={(e) => {
                          setIncludeSubgroups(e.target.checked);
                          setPage(1);
                        }}
                      />
                      Include subgroups
                    </label>
                  )}
              </div>

              {activeTab === 'expenses' && (
                <ExpensesTab
                  group={activeGroup}
                  user={user}
                  expenses={expenses}
                  totalSpend={totalSpend}
                  totalSpendByCurrency={totalSpendByCurrency}
                  page={page}
                  totalPages={totalPages}
                  recentMonths={recentMonths}
                  selectedMonths={selectedMonths}
                  selectedCategory={selectedCategory}
                  memberNameMap={memberNameMap}
                  onMonthsChange={(months) => {
                    setSelectedMonths(months);
                    setPage(1);
                  }}
                  onCategoryChange={(cat) => {
                    setSelectedCategory(cat);
                    setPage(1);
                  }}
                  onPageChange={setPage}
                  onUpdateBudget={handleUpdateBudget}
                  onEditExpense={(exp) => {
                    setEditingExpense(exp);
                    setShowAddExpense(true);
                  }}
                  onDeleteExpense={handleDeleteExpense}
                />
              )}

              {activeTab === 'balances' && balanceReport && (
                <BalancesTab
                  balanceReport={balanceReport}
                  settlements={settlements}
                  memberNameMap={memberNameMap}
                  onSettleDebt={(debt) => {
                    setSettlePreset(debt);
                    setShowSettleUp(true);
                  }}
                />
              )}

              {activeTab === 'members' && (
                <MembersTab
                  members={members}
                  invites={invites}
                  currentUserId={user.id}
                  isAdmin={isCurrentUserAdmin}
                  onRemoveMember={handleRemoveMember}
                  onRevokeInvite={handleRevokeInvite}
                />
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
                          onClick={() => handleSelectGroup(sg.id)}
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
        onOpenAndroidSetup={() => setShowAndroidSetupModal(true)}
      />

      <CreateGroupModal
        open={showCreateGroup}
        onClose={() => setShowCreateGroup(false)}
        onCreated={(g) => {
          loadGroups();
          handleSelectGroup(g.id);
        }}
      />

      {activeGroup && (
        <>
          <EditGroupModal
            open={showEditGroup}
            group={activeGroup}
            isAdmin={isCurrentUserAdmin}
            onClose={() => setShowEditGroup(false)}
            onUpdated={() => {
              loadGroups();
              loadGroupDetails();
            }}
            onArchived={() => {
              setSelectedGroupId(null);
              setActiveGroup(null);
              loadGroups();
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
            initialExpense={editingExpense}
            onClose={() => {
              setShowAddExpense(false);
              setEditingExpense(null);
            }}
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
              try {
                await api.markTransactionAdded(activePendingTx.id, gid);
              } catch (err) {
                reportError(err, 'Failed to mark transaction as added');
              }
              setActivePendingTx(null);
              loadPendingTransactions();
            }
            sessionStorage.removeItem(PENDING_SMS_KEY);
            setSharedSmsText('');
            handleSelectGroup(gid);
            loadGroupDetails();
          }}
        />
      )}

      <PendingTransactionsModal
        open={showPendingModal}
        transactions={pendingTransactions}
        onClose={() => setShowPendingModal(false)}
        onRefresh={loadPendingTransactions}
        onOpenAndroidSetup={() => setShowAndroidSetupModal(true)}
        onAddToGroup={(tx) => {
          setShowPendingModal(false);
          setActivePendingTx(tx);
          setSharedSmsText(tx.rawText);
          setShowSmsModal(true);
        }}
      />

      <AndroidMicroserviceModal
        open={showAndroidSetupModal}
        userName={user.name}
        onClose={() => setShowAndroidSetupModal(false)}
        onEnabledChange={() => setAndroidPref(getAndroidCompanionPref())}
        onOpenDetectedDebits={() => setShowPendingModal(true)}
      />

      <MobileAppModal
        open={showMobileAppModal}
        userName={user.name}
        onClose={() => setShowMobileAppModal(false)}
        onOpenAndroidPairing={() => setShowAndroidSetupModal(true)}
      />
    </div>
  );
}

export default App;
