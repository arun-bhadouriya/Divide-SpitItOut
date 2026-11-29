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
const INGEST_KEY_STORAGE = 'divide_ingest_key';
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
const TRANSACTION_API_BASE = (
  import.meta.env.VITE_TRANSACTION_API_URL || API_BASE
).replace(/\/+$/, '');

export function getTransactionApiBase(): string {
  return TRANSACTION_API_BASE || window.location.origin;
}

export function resolveMediaUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('/') && API_BASE) {
    return `${API_BASE}${url}`;
  }
  return url;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(INGEST_KEY_STORAGE);
  }
}

export function getStoredIngestKey(): string | null {
  return localStorage.getItem(INGEST_KEY_STORAGE);
}

export function setStoredIngestKey(key: string | null): void {
  if (key) {
    localStorage.setItem(INGEST_KEY_STORAGE, key);
  } else {
    localStorage.removeItem(INGEST_KEY_STORAGE);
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

async function request<T>(
  path: string,
  options: RequestInit = {},
  baseOverride?: string
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const base = baseOverride ?? API_BASE;
  const url = path.startsWith('http') ? path : `${base}${path}`;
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
    return request<{ user: User; hasIngestKey?: boolean }>('/api/auth/me');
  },

  generateIngestKey() {
    return request<{ ingestKey: string }>('/api/auth/ingest-key', { method: 'POST' });
  },

  revokeIngestKey() {
    return request<{ revoked: boolean }>('/api/auth/ingest-key', { method: 'DELETE' });
  },

  uploadMedia(file: Blob, filename = 'upload.jpg') {
    const formData = new FormData();
    formData.append('file', file, filename);
    return request<{ id: string; url: string }>('/api/media/upload', {
      method: 'POST',
      body: formData,
    });
  },

  // Users
  updateProfile(payload: {
    name?: string;
    avatarUrl?: string;
    defaultCurrency?: string;
    monthlyBudget?: number;
  }) {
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
    simplifyDebts?: boolean;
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
      simplifyDebts?: boolean;
    }
  ) {
    return request<{ group: Group }>(`/api/groups/${groupId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  archiveGroup(groupId: string) {
    return request<{ message: string }>(`/api/groups/${groupId}`, {
      method: 'DELETE',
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

  removeMember(groupId: string, userId: string) {
    return request<{ message: string }>(`/api/groups/${groupId}/members/${userId}`, {
      method: 'DELETE',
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
  getExpenses(
    groupId: string,
    options: {
      includeSubgroups?: boolean;
      category?: string;
      months?: string[];
      page?: number;
      limit?: number;
    } = {}
  ) {
    const qs = new URLSearchParams();
    qs.set('includeSubgroups', String(options.includeSubgroups ?? false));
    qs.set('page', String(options.page ?? 1));
    qs.set('limit', String(options.limit ?? 50));
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) qs.set('tz', tz);
    } catch {
      // fallback to backend default UTC
    }
    if (options.category && options.category !== 'all') {
      qs.set('category', options.category);
    }
    if (options.months && options.months.length > 0) {
      qs.set('months', options.months.join(','));
    }
    return request<{
      expenses: Expense[];
      totalSpendCents: number;
      totalSpend: number;
      totalSpendByCurrency?: Record<string, number>;
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/api/groups/${groupId}/expenses?${qs.toString()}`);
  },

  addExpense(
    groupId: string,
    payload: {
      description: string;
      category?: string;
      amount: number;
      currency?: string;
      paidByUserId?: string;
      payers?: Array<{ userId: string; amount: number }>;
      splitType: SplitType;
      splits?: Array<{ userId: string; amount?: number; percentage?: number; shares?: number }>;
      participantIds?: string[];
      date?: string;
      notes?: string;
    }
  ) {
    return request<{ expense: Expense }>(`/api/groups/${groupId}/expenses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateExpense(
    groupId: string,
    expenseId: string,
    payload: {
      description?: string;
      category?: string;
      amount?: number;
      currency?: string;
      paidByUserId?: string;
      payers?: Array<{ userId: string; amount: number }>;
      splitType?: SplitType;
      splits?: Array<{ userId: string; amount?: number; percentage?: number; shares?: number }>;
      participantIds?: string[];
      date?: string;
      notes?: string;
    }
  ) {
    return request<{ expense: Expense }>(`/api/groups/${groupId}/expenses/${expenseId}`, {
      method: 'PATCH',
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

  revokeInvite(groupId: string, inviteId: string) {
    return request<{ message: string }>(`/api/groups/${groupId}/invites/${inviteId}`, {
      method: 'DELETE',
    });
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

  // Detected Debit Transactions Inbox (Transaction Microservice)
  ingestSmsTransaction(rawText: string, source = 'SMS') {
    return request<{ ignored: boolean; reason?: string; transaction?: DetectedTransaction }>(
      '/api/transactions/ingest',
      {
        method: 'POST',
        body: JSON.stringify({ rawText, source }),
      },
      TRANSACTION_API_BASE
    );
  },

  getPendingTransactions() {
    return request<{ transactions: DetectedTransaction[] }>(
      '/api/transactions/pending',
      {},
      TRANSACTION_API_BASE
    );
  },

  markTransactionAdded(transactionId: string, groupId: string) {
    return request<{ transaction: DetectedTransaction }>(
      `/api/transactions/${transactionId}/mark-added`,
      {
        method: 'POST',
        body: JSON.stringify({ groupId }),
      },
      TRANSACTION_API_BASE
    );
  },

  dismissTransaction(transactionId: string) {
    return request<{ transaction: DetectedTransaction }>(
      `/api/transactions/${transactionId}/dismiss`,
      { method: 'POST' },
      TRANSACTION_API_BASE
    );
  },

  // AI Natural-Language Expense Parsing
  parseExpensesWithAi(text: string) {
    return request<{
      usedAi: boolean;
      expenses: Array<{ description: string; amount: number | null; category: string }>;
    }>('/api/ai/parse-expenses', {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },
};
