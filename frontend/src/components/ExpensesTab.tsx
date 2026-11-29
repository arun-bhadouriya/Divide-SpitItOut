import { FormEvent, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, Receipt, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { Expense, Group, User } from '../types';

export const EXPENSE_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'general', label: 'General' },
  { id: 'food', label: 'Food' },
  { id: 'travel', label: 'Travel' },
  { id: 'utilities', label: 'Utilities' },
  { id: 'entertainment', label: 'Entertainment' },
] as const;

interface ExpensesTabProps {
  group: Group;
  user: User;
  expenses: Expense[];
  totalSpend: number;
  totalSpendByCurrency: Record<string, number>;
  page: number;
  totalPages: number;
  recentMonths: Array<{ value: string; label: string }>;
  selectedMonths: string[];
  selectedCategory: string;
  memberNameMap: Map<string, string>;
  onMonthsChange: (months: string[]) => void;
  onCategoryChange: (cat: string) => void;
  onPageChange: (page: number) => void;
  onUpdateBudget: (budget: number) => Promise<void>;
  onEditExpense: (expense: Expense) => void;
  onDeleteExpense: (expenseId: string) => void;
}

export function ExpensesTab({
  group,
  user,
  expenses,
  totalSpend,
  totalSpendByCurrency,
  page,
  totalPages,
  recentMonths,
  selectedMonths,
  selectedCategory,
  memberNameMap,
  onMonthsChange,
  onCategoryChange,
  onPageChange,
  onUpdateBudget,
  onEditExpense,
  onDeleteExpense,
}: ExpensesTabProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');

  const currencyEntries = Object.entries(totalSpendByCurrency);
  const currentMonthVal = recentMonths[0]?.value;
  const budgetComparable =
    Boolean(user.monthlyBudgetCents && user.monthlyBudgetCents > 0) &&
    group.currency === user.defaultCurrency &&
    selectedCategory === 'all' &&
    selectedMonths.length === 1 &&
    selectedMonths[0] === currentMonthVal;

  async function handleSaveBudget(e: FormEvent) {
    e.preventDefault();
    const val = Number(budgetInput);
    if (Number.isFinite(val) && val >= 0) {
      await onUpdateBudget(val);
    }
    setEditingBudget(false);
  }

  return (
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
              {currencyEntries.length > 1
                ? currencyEntries.map(([curr, amt]) => `${amt} ${curr}`).join(' · ')
                : `${totalSpend} ${group.currency}`}
            </strong>
          </div>

          <div style={{ textAlign: 'right' }}>
            {editingBudget ? (
              <form
                style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}
                onSubmit={handleSaveBudget}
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
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ minHeight: 32, padding: '0.25rem 0.6rem' }}
                >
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
                    setBudgetInput(user.monthlyBudgetCents ? String(user.monthlyBudgetCents / 100) : '');
                    setEditingBudget(true);
                  }}
                >
                  Update Monthly Budget
                </button>
              </div>
            )}
          </div>
        </div>

        {user.monthlyBudgetCents && user.monthlyBudgetCents > 0 ? (
          budgetComparable ? (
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
                    totalSpend > user.monthlyBudgetCents / 100 ? 'var(--danger)' : 'var(--primary)',
                }}
              />
            </div>
          ) : (
            <div className="muted" style={{ fontSize: '0.74rem', marginBottom: '0.6rem' }}>
              {group.currency !== user.defaultCurrency
                ? `Budget progress is shown when group currency matches your default (${user.defaultCurrency}).`
                : 'Select only the current month and "All" categories to compare against your monthly budget.'}
            </div>
          )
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
                onClick={() => onMonthsChange([])}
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
                      onMonthsChange(
                        selectedMonths.includes(m.value)
                          ? selectedMonths.filter((x) => x !== m.value)
                          : [...selectedMonths, m.value]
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
                  onClick={() => onCategoryChange(cat.id)}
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
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{exp.description}</div>
              <div className="muted">
                Paid by{' '}
                {exp.paidBy
                  .map(
                    (p) => `${memberNameMap.get(p.userId) ?? p.userId} (${p.amount} ${exp.currency})`
                  )
                  .join(', ')}{' '}
                · {exp.splitType} · {exp.category}
                {exp.date ? ` · ${new Date(exp.date).toLocaleDateString()}` : ''}
              </div>
              {exp.notes && (
                <div className="muted" style={{ fontSize: '0.78rem', marginTop: '0.15rem' }}>
                  {exp.notes}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
              <strong style={{ marginRight: '0.25rem' }}>
                {exp.amount} {exp.currency}
              </strong>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '0.3rem 0.5rem' }}
                onClick={() => onEditExpense(exp)}
                aria-label={`Edit ${exp.description}`}
              >
                <Pencil size={14} />
              </button>
              <button
                type="button"
                className="btn btn-danger-ghost"
                onClick={() => onDeleteExpense(exp.id)}
                aria-label={`Delete ${exp.description}`}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        ))
      )}

      {totalPages > 1 && (
        <div className="card row-between" style={{ padding: '0.65rem 1rem' }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 34, padding: '0.3rem 0.7rem' }}
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft size={15} /> Previous
          </button>
          <span className="muted">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 34, padding: '0.3rem 0.7rem' }}
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            Next <ChevronRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
