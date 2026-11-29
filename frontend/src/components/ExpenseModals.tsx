import { FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api/client';
import type { GroupMember, SimplifiedDebt, SplitType } from '../types';
import { Modal } from './Modal';

interface AddExpenseModalProps {
  open: boolean;
  groupId: string;
  currency: string;
  members: GroupMember[];
  currentUserId: string;
  onClose: () => void;
  onCreated: () => void;
}

export function AddExpenseModal({
  open,
  groupId,
  currency,
  members,
  currentUserId,
  onClose,
  onCreated,
}: AddExpenseModalProps) {
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('general');
  const [paidByUserId, setPaidByUserId] = useState(currentUserId);
  const [splitType, setSplitType] = useState<SplitType>('EQUAL');
  const [values, setValues] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPaidByUserId(currentUserId);
      setSelectedIds(members.map((m) => m.userId));
      const initial: Record<string, string> = {};
      members.forEach((m) => {
        initial[m.userId] = splitType === 'SHARES' ? '1' : '';
      });
      setValues(initial);
      setError(null);
    }
  }, [open, members, currentUserId, splitType]);

  function toggleParticipant(uid: string) {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setError('Enter a valid positive amount');
      return;
    }

    setLoading(true);
    try {
      let splits:
        | Array<{ userId: string; amount?: number; percentage?: number; shares?: number }>
        | undefined;

      if (splitType === 'EXACT') {
        splits = members.map((m) => ({
          userId: m.userId,
          amount: Number(values[m.userId] || 0),
        }));
      } else if (splitType === 'PERCENTAGE') {
        splits = members.map((m) => ({
          userId: m.userId,
          percentage: Number(values[m.userId] || 0),
        }));
      } else if (splitType === 'SHARES') {
        splits = members.map((m) => ({
          userId: m.userId,
          shares: Number(values[m.userId] || 1),
        }));
      }

      await api.addExpense(groupId, {
        description,
        category,
        amount: numAmount,
        paidByUserId,
        splitType,
        participantIds: splitType === 'EQUAL' ? selectedIds : undefined,
        splits,
      });

      setDescription('');
      setAmount('');
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add expense');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} title={`Add Expense (${currency})`} onClose={onClose}>
      {error && <div className="alert-error">{error}</div>}
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="exp-desc">Description</label>
          <input
            id="exp-desc"
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g., Dinner at Beach Shack"
          />
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="exp-amount">Amount ({currency})</label>
            <input
              id="exp-amount"
              type="number"
              step="0.01"
              min="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
            />
          </div>
          <div className="field">
            <label htmlFor="exp-cat">Category</label>
            <select
              id="exp-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="general">General</option>
              <option value="food">Food & Dining</option>
              <option value="travel">Travel</option>
              <option value="utilities">Utilities</option>
              <option value="entertainment">Entertainment</option>
            </select>
          </div>
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="exp-payer">Paid By</label>
            <select
              id="exp-payer"
              value={paidByUserId}
              onChange={(e) => setPaidByUserId(e.target.value)}
            >
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.user?.name ?? m.userId}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="exp-split">Split Method</label>
            <select
              id="exp-split"
              value={splitType}
              onChange={(e) => setSplitType(e.target.value as SplitType)}
            >
              <option value="EQUAL">Equally</option>
              <option value="EXACT">Exact Amounts</option>
              <option value="PERCENTAGE">Percentages (%)</option>
              <option value="SHARES">Shares</option>
            </select>
          </div>
        </div>

        <div className="field">
          <label>Participants</label>
          <div className="stack">
            {members.map((m) => (
              <div key={m.userId} className="row-between">
                {splitType === 'EQUAL' ? (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
                    <input
                      type="checkbox"
                      style={{ width: 'auto' }}
                      checked={selectedIds.includes(m.userId)}
                      onChange={() => toggleParticipant(m.userId)}
                    />
                    {m.user?.name ?? m.userId}
                  </label>
                ) : (
                  <>
                    <span>{m.user?.name ?? m.userId}</span>
                    <input
                      type="number"
                      step={splitType === 'SHARES' ? '1' : '0.01'}
                      min="0"
                      style={{ width: '120px' }}
                      placeholder={
                        splitType === 'PERCENTAGE' ? '%' : splitType === 'SHARES' ? 'shares' : currency
                      }
                      value={values[m.userId] ?? ''}
                      onChange={(e) =>
                        setValues((prev) => ({ ...prev, [m.userId]: e.target.value }))
                      }
                    />
                  </>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="row-between" style={{ marginTop: '0.75rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? 'Saving...' : 'Save Expense'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface SettleUpModalProps {
  open: boolean;
  groupId: string;
  currency: string;
  members: GroupMember[];
  preset?: SimplifiedDebt | null;
  onClose: () => void;
  onSettled: () => void;
}

export function SettleUpModal({
  open,
  groupId,
  currency,
  members,
  preset,
  onClose,
  onSettled,
}: SettleUpModalProps) {
  const [fromUserId, setFromUserId] = useState('');
  const [toUserId, setToUserId] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFromUserId(preset?.fromUserId ?? members[0]?.userId ?? '');
      setToUserId(preset?.toUserId ?? members[1]?.userId ?? members[0]?.userId ?? '');
      setAmount(preset ? String(preset.amount) : '');
      setNote('');
      setError(null);
    }
  }, [open, preset, members]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api.recordSettlement(groupId, {
        fromUserId,
        toUserId,
        amount: Number(amount),
        note: note || undefined,
      });
      onSettled();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to record settlement');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} title={`Settle Up (${currency})`} onClose={onClose}>
      {error && <div className="alert-error">{error}</div>}
      <form onSubmit={handleSubmit}>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="settle-from">Paid By</label>
            <select
              id="settle-from"
              value={fromUserId}
              onChange={(e) => setFromUserId(e.target.value)}
            >
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.user?.name ?? m.userId}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="settle-to">Paid To</label>
            <select
              id="settle-to"
              value={toUserId}
              onChange={(e) => setToUserId(e.target.value)}
            >
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.user?.name ?? m.userId}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <label htmlFor="settle-amount">Amount ({currency})</label>
          <input
            id="settle-amount"
            type="number"
            step="0.01"
            min="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="settle-note">Note (Optional)</label>
          <input
            id="settle-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g., Paid via UPI / Venmo"
          />
        </div>

        <div className="row-between">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? 'Recording...' : 'Record Settlement'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
