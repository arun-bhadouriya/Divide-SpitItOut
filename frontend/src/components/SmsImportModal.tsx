import { FormEvent, useEffect, useState } from 'react';
import { MessageSquareText, Sparkles } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { Group, GroupMember, SplitType } from '../types';
import { parseSmsExpense } from '../utils/smsParser';
import { Modal } from './Modal';

interface SmsImportModalProps {
  open: boolean;
  initialSmsText: string;
  groups: Group[];
  defaultGroupId: string | null;
  currentUserId: string;
  onClose: () => void;
  onCreated: (groupId: string) => void;
}

export function SmsImportModal({
  open,
  initialSmsText,
  groups,
  defaultGroupId,
  currentUserId,
  onClose,
  onCreated,
}: SmsImportModalProps) {
  const [smsText, setSmsText] = useState(initialSmsText);
  const [targetGroupId, setTargetGroupId] = useState(defaultGroupId ?? groups[0]?.id ?? '');
  const [members, setMembers] = useState<GroupMember[]>([]);

  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('general');
  const [paidByUserId, setPaidByUserId] = useState(currentUserId);
  const [splitType, setSplitType] = useState<SplitType>('EQUAL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyParsedSms = (text: string) => {
    if (!text.trim()) return;
    const parsed = parseSmsExpense(text);
    setDescription(parsed.description);
    setAmount(parsed.amount !== null ? String(parsed.amount) : '');
    setCategory(parsed.category);
  };

  useEffect(() => {
    if (open) {
      setSmsText(initialSmsText);
      const gid = defaultGroupId ?? groups[0]?.id ?? '';
      setTargetGroupId(gid);
      setPaidByUserId(currentUserId);
      setSplitType('EQUAL');
      setError(null);
      if (initialSmsText.trim()) {
        applyParsedSms(initialSmsText);
      } else {
        setDescription('');
        setAmount('');
        setCategory('general');
      }
    }
  }, [open, initialSmsText, defaultGroupId, groups, currentUserId]);

  useEffect(() => {
    if (!open || !targetGroupId) return;
    api
      .getMembers(targetGroupId)
      .then((res) => {
        setMembers(res.members);
        setSelectedIds(res.members.map((m) => m.userId));
        const init: Record<string, string> = {};
        res.members.forEach((m) => {
          init[m.userId] = splitType === 'SHARES' ? '1' : '';
        });
        setValues(init);
      })
      .catch(() => setMembers([]));
  }, [open, targetGroupId, splitType]);

  const targetGroup = groups.find((g) => g.id === targetGroupId);
  const currency = targetGroup?.currency ?? 'USD';

  function toggleParticipant(uid: string) {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const numAmount = Number(amount);
    if (!targetGroupId) {
      setError('Please select a group');
      return;
    }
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

      await api.addExpense(targetGroupId, {
        description,
        category,
        amount: numAmount,
        paidByUserId,
        splitType,
        participantIds: splitType === 'EQUAL' ? selectedIds : undefined,
        splits,
        notes: smsText.trim() ? `Imported from SMS: ${smsText.trim()}` : undefined,
      });

      onCreated(targetGroupId);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save SMS expense');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} title="Add Expense from SMS" onClose={onClose}>
      {error && <div className="alert-error">{error}</div>}

      <div className="field">
        <label htmlFor="sms-raw" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <MessageSquareText size={15} /> Bank / Payment SMS Text
        </label>
        <span className="field-hint">
          Share an SMS directly from your phone or paste it below to auto-fill details.
        </span>
        <textarea
          id="sms-raw"
          rows={3}
          value={smsText}
          onChange={(e) => {
            setSmsText(e.target.value);
            applyParsedSms(e.target.value);
          }}
          placeholder="e.g., Rs. 680.00 debited from A/c **1234 at Zomato via UPI"
        />
      </div>

      {smsText.trim() && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            fontSize: '0.8rem',
            color: 'var(--primary-dark)',
            background: 'var(--primary-soft)',
            padding: '0.45rem 0.7rem',
            borderRadius: 8,
            marginBottom: '0.9rem',
          }}
        >
          <Sparkles size={14} />
          Parsed SMS details below — review or edit anything before saving.
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="sms-group">Group</label>
          <select
            id="sms-group"
            value={targetGroupId}
            onChange={(e) => setTargetGroupId(e.target.value)}
            required
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.currency})
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="sms-desc">Description / Merchant</label>
          <input
            id="sms-desc"
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g., Swiggy, Uber, Coffee"
          />
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="sms-amount">Amount ({currency})</label>
            <input
              id="sms-amount"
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
            <label htmlFor="sms-cat">Category</label>
            <select
              id="sms-cat"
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
            <label htmlFor="sms-payer">Paid By</label>
            <select
              id="sms-payer"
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
            <label htmlFor="sms-split">Split Method</label>
            <select
              id="sms-split"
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

        {members.length > 0 && (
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
                          splitType === 'PERCENTAGE'
                            ? '%'
                            : splitType === 'SHARES'
                              ? 'shares'
                              : currency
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
        )}

        <div className="row-between" style={{ marginTop: '0.75rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? 'Saving...' : 'Add Expense'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
