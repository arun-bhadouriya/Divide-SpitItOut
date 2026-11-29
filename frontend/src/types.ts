export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  defaultCurrency: string;
  monthlyBudgetCents?: number;
  createdAt?: string;
}

export type GroupCategory = 'TRIP' | 'HOME' | 'COUPLE' | 'FRIENDS' | 'OTHER';
export type GroupRole = 'ADMIN' | 'MEMBER';
export type SplitType = 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES';

export interface GroupMember {
  userId: string;
  role: GroupRole;
  joinedAt: string;
  user?: User;
}

export interface Group {
  id: string;
  name: string;
  description?: string;
  category: GroupCategory;
  currency: string;
  icon?: string;
  imageUrl?: string;
  createdBy: string;
  parentGroupId?: string | null;
  members: GroupMember[];
  simplifyDebts: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExpensePayer {
  userId: string;
  amountCents: number;
  amount: number;
}

export interface ExpenseSplit {
  userId: string;
  amountCents: number;
  amount: number;
  percentage?: number;
  shares?: number;
}

export interface Expense {
  id: string;
  groupId: string;
  description: string;
  category: string;
  amountCents: number;
  amount: number;
  currency: string;
  paidBy: ExpensePayer[];
  splitType: SplitType;
  splits: ExpenseSplit[];
  date: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
}

export interface MemberBalance {
  userId: string;
  netCents: number;
  netAmount: number;
}

export interface SimplifiedDebt {
  fromUserId: string;
  toUserId: string;
  amountCents: number;
  amount: number;
}

export interface CurrencyBalance {
  currency: string;
  balances: MemberBalance[];
  simplifiedDebts: SimplifiedDebt[];
}

export interface GroupBalanceReport {
  groupId: string;
  currency: string;
  simplifyDebts: boolean;
  balances: MemberBalance[];
  simplifiedDebts: SimplifiedDebt[];
  currencyBalances?: CurrencyBalance[];
}

export interface Settlement {
  id: string;
  groupId: string;
  fromUserId: string;
  toUserId: string;
  amountCents: number;
  amount: number;
  currency: string;
  note?: string;
  settledAt: string;
}

export interface ActivityLog {
  id: string;
  groupId: string;
  actorId: string;
  action: string;
  targetType: string;
  summary: string;
  createdAt: string;
}

export interface GroupInvite {
  id: string;
  groupId: string;
  email: string;
  token: string;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED';
  expiresAt: string;
  createdAt: string;
}

export interface InvitePreview {
  token: string;
  email: string;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED';
  expiresAt: string;
  groupId: string;
  groupName: string;
  inviterName: string;
}

export interface DetectedTransaction {
  id: string;
  rawText: string;
  amountCents: number;
  amount: number;
  currency: string;
  merchant: string;
  category: string;
  source: string;
  status: 'PENDING' | 'ADDED' | 'DISMISSED';
  addedGroupId?: string;
  createdAt: string;
}
