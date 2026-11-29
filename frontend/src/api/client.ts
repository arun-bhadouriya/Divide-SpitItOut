import type {
  ActivityLog,
  DetectedTransaction,
  Expense,
  Group,
  GroupBalanceReport,
  GroupCategory,
  GroupInvite,
  GroupMember,
  InvitePreview,
  Settlement,
  SplitType,
  User,
} from '../types';

const TOKEN_KEY = 'divide_jwt_token';
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = data?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'REQUEST_FAILED',
      err?.message ?? `Request failed (${res.status})`
    );
  }

  return data as T;
}

export const api = {
  // Auth
  register(payload: { name: string; email: string; password: string; defaultCurrency?: string }) {
    return request<{ user: User; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string }) {
    return request<{ user: User; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  me() {
    return request<{ user: User }>('/api/auth/me');
  },

  // Users
  updateProfile(payload: { name?: string; avatarUrl?: string; defaultCurrency?: string }) {
    return request<{ user: User }>('/api/users/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  searchUsers(q: string) {
    return request<{ users: User[] }>(`/api/users/search?q=${encodeURIComponent(q)}`);
  },

  // Groups & Subgroups
  searchGroups(params: { userId?: string; q?: string; includeSubgroups?: boolean } = {}) {
    const qs = new URLSearchParams();
    if (params.userId) qs.set('userId', params.userId);
    if (params.q) qs.set('q', params.q);
    if (params.includeSubgroups !== undefined) {
      qs.set('includeSubgroups', String(params.includeSubgroups));
    }
    return request<{ groups: Group[] }>(`/api/groups?${qs.toString()}`);
  },

  createGroup(payload: {
    name: string;
    description?: string;
    category?: GroupCategory;
    currency?: string;
    icon?: string;
    imageUrl?: string;
    memberIds?: string[];
  }) {
    return request<{ group: Group }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateGroup(
    groupId: string,
    payload: {
      name?: string;
      description?: string;
      category?: GroupCategory;
      currency?: string;
      icon?: string;
      imageUrl?: string;
    }
  ) {
    return request<{ group: Group }>(`/api/groups/${groupId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  getGroup(groupId: string) {
    return request<{ group: Group; subgroups: Group[] }>(`/api/groups/${groupId}`);
  },

  getMembers(groupId: string) {
    return request<{ members: GroupMember[] }>(`/api/groups/${groupId}/members`);
  },

  addMember(groupId: string, payload: { userId?: string; email?: string }) {
    return request<{ members: GroupMember[] }>(`/api/groups/${groupId}/members`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createSubgroup(
    groupId: string,
    payload: { name: string; description?: string; memberIds?: string[] }
  ) {
    return request<{ subgroup: Group }>(`/api/groups/${groupId}/subgroups`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getActivity(groupId: string) {
    return request<{ activities: ActivityLog[] }>(`/api/groups/${groupId}/activity`);
  },

  // Expenses
  getExpenses(groupId: string, includeSubgroups = false) {
    return request<{
      expenses: Expense[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/api/groups/${groupId}/expenses?includeSubgroups=${includeSubgroups}`);
  },

  addExpense(
    groupId: string,
    payload: {
      description: string;
      category?: string;
      amount: number;
      paidByUserId?: string;
      splitType: SplitType;
      splits?: Array<{ userId: string; amount?: number; percentage?: number; shares?: number }>;
      participantIds?: string[];
      notes?: string;
    }
  ) {
    return request<{ expense: Expense }>(`/api/groups/${groupId}/expenses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteExpense(groupId: string, expenseId: string) {
    return request<{ message: string }>(`/api/groups/${groupId}/expenses/${expenseId}`, {
      method: 'DELETE',
    });
  },

  // Balances & Settlements
  getBalances(groupId: string, includeSubgroups = false) {
    return request<GroupBalanceReport>(
      `/api/groups/${groupId}/balances?includeSubgroups=${includeSubgroups}`
    );
  },

  recordSettlement(
    groupId: string,
    payload: { fromUserId: string; toUserId: string; amount: number; note?: string }
  ) {
    return request<{ settlement: Settlement }>(`/api/groups/${groupId}/settlements`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getSettlements(groupId: string) {
    return request<{ settlements: Settlement[] }>(`/api/groups/${groupId}/settlements`);
  },

  // Email & Link Invites
  sendInvite(groupId: string, email?: string) {
    return request<{ invite: GroupInvite; inviteUrl: string; emailSent: boolean }>(
      `/api/groups/${groupId}/invites`,
      {
        method: 'POST',
        body: JSON.stringify(email ? { email } : {}),
      }
    );
  },

  getInvites(groupId: string) {
    return request<{ invites: GroupInvite[] }>(`/api/groups/${groupId}/invites`);
  },

  getInvitePreview(token: string) {
    return request<InvitePreview>(`/api/invites/${token}`);
  },

  acceptInvite(token: string) {
    return request<{ groupId: string; groupName: string; message: string }>(
      `/api/invites/${token}/accept`,
      { method: 'POST' }
    );
  },

  // Detected Debit Transactions Inbox
  ingestSmsTransaction(rawText: string, source = 'SMS') {
    return request<{ ignored: boolean; reason?: string; transaction?: DetectedTransaction }>(
      '/api/transactions/ingest',
      {
        method: 'POST',
        body: JSON.stringify({ rawText, source }),
      }
    );
  },

  getPendingTransactions() {
    return request<{ transactions: DetectedTransaction[] }>('/api/transactions/pending');
  },

  markTransactionAdded(transactionId: string, groupId: string) {
    return request<{ transaction: DetectedTransaction }>(
      `/api/transactions/${transactionId}/mark-added`,
      {
        method: 'POST',
        body: JSON.stringify({ groupId }),
      }
    );
  },

  dismissTransaction(transactionId: string) {
    return request<{ transaction: DetectedTransaction }>(
      `/api/transactions/${transactionId}/dismiss`,
      { method: 'POST' }
    );
  },
};
