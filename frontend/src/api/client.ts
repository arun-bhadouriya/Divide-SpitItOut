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
const PWA_INGEST_QUEUE_KEY = 'divide_pwa_ingest_queue';
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
const TRANSACTION_API_BASE = (
  import.meta.env.VITE_TRANSACTION_API_URL || API_BASE
).replace(/\/+$/, '');

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export interface QueuedPwaIngest {
  rawText: string;
  source: string;
  queuedAt: string;
}

export function getPwaIngestQueue(): QueuedPwaIngest[] {
  try {
    const raw = localStorage.getItem(PWA_INGEST_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueuePwaIngest(rawText: string, source = 'SMS'): void {
  try {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    const current = getPwaIngestQueue();
    if (current.some((item) => item.rawText === trimmed)) return;
    const next = [...current.slice(-24), { rawText: trimmed, source, queuedAt: new Date().toISOString() }];
    localStorage.setItem(PWA_INGEST_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
}

export function clearPwaIngestQueue(): void {
  try {
    localStorage.removeItem(PWA_INGEST_QUEUE_KEY);
  } catch {
    // ignore
  }
}

export function getCoreApiBase(): string {
  return API_BASE || window.location.origin;
}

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
    if (res.status === 401 && token && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register')) {
      setStoredToken(null);
      unauthorizedHandler?.();
    }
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

  forgotPassword(email: string) {
    return request<{ message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  resetPassword(payload: {
    email?: string;
    token?: string;
    code?: string;
    newPassword: string;
  }) {
    return request<{ message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  changePassword(payload: { currentPassword: string; newPassword: string }) {
    return request<{ user: User; token: string; message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  me() {
    return request<{
      user: User;
      hasIngestKey?: boolean;
      emailAlias?: string;
      ingestEmailAddress?: string;
      ingestEmailDomain?: string;
    }>('/api/auth/me');
  },

  generateIngestKey() {
    return request<{ ingestKey: string }>('/api/auth/ingest-key', { method: 'POST' });
  },

  revokeIngestKey() {
    return request<{ revoked: boolean }>('/api/auth/ingest-key', { method: 'DELETE' });
  },

  generateEmailAlias() {
    return request<{ emailAlias: string; ingestEmailAddress: string; ingestEmailDomain: string }>(
      '/api/auth/email-alias',
      { method: 'POST' }
    );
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
  async ingestSmsTransaction(rawText: string, source = 'SMS') {
    try {
      return await request<{ ignored: boolean; reason?: string; transaction?: DetectedTransaction }>(
        '/api/transactions/ingest',
        {
          method: 'POST',
          body: JSON.stringify({ rawText, source }),
        },
        TRANSACTION_API_BASE
      );
    } catch (err) {
      if (!(err instanceof ApiError) || err.status === 401 || err.status >= 500) {
        enqueuePwaIngest(rawText, source);
      }
      throw err;
    }
  },

  async flushPwaIngestQueue(): Promise<number> {
    const queue = getPwaIngestQueue();
    if (queue.length === 0) return 0;

    const remaining: QueuedPwaIngest[] = [];
    let delivered = 0;

    for (const item of queue) {
      try {
        await request<{ ignored: boolean; transaction?: DetectedTransaction }>(
          '/api/transactions/ingest',
          {
            method: 'POST',
            body: JSON.stringify({ rawText: item.rawText, source: item.source }),
          },
          TRANSACTION_API_BASE
        );
        delivered += 1;
      } catch {
        remaining.push(item);
      }
    }

    try {
      if (remaining.length === 0) {
        localStorage.removeItem(PWA_INGEST_QUEUE_KEY);
      } else {
        localStorage.setItem(PWA_INGEST_QUEUE_KEY, JSON.stringify(remaining));
      }
    } catch {
      // ignore storage failures
    }
    return delivered;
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
