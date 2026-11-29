import { FormEvent, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Plus, Sparkles, Trash2 } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { Expense, GroupMember, SimplifiedDebt, SplitType } from '../types';
import { parseSpokenExpenses } from '../utils/smsParser';
import { Modal } from './Modal';

const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'];

interface AddExpenseModalProps {
  open: boolean;
  groupId: string;
  currency: string;
  members: GroupMember[];
  currentUserId: string;
  initialExpense?: Expense | null;
  onClose: () => void;
  onCreated: () => void;
}

function toDateInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function AddExpenseModal({
  open,
  groupId,
  currency,
  members,
  currentUserId,
  initialExpense,
  onClose,
  onCreated,
}: AddExpenseModalProps) {
  const isEditing = Boolean(initialExpense);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [expCurrency, setExpCurrency] = useState(currency);
  const [category, setCategory] = useState('general');
  const [expenseDate, setExpenseDate] = useState(() => toDateInputValue());
  const [notes, setNotes] = useState('');
  const [multiPayer, setMultiPayer] = useState(false);
  const [paidByUserId, setPaidByUserId] = useState(currentUserId);
  const [payerAmounts, setPayerAmounts] = useState<Record<string, string>>({});
  const [splitType, setSplitType] = useState<SplitType>('EQUAL');
  const [values, setValues] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [parseSource, setParseSource] = useState<'ai' | 'local' | null>(null);
  const [transcript, setTranscript] = useState('');
  const recognitionRef = useRef<{ stop: () => void; start: () => void } | null>(null);
  const manualStopRef = useRef(false);
  const priorSessionsRef = useRef('');
  const sessionTextRef = useRef('');
  const [voiceBatch, setVoiceBatch] = useState<
    Array<{ description: string; amount: string; category: string }>
  >([]);

  function applyItems(
    items: Array<{ description: string; amount: number | null; category: string }>,
    source: 'ai' | 'local'
  ) {
    setParseSource(source);
    if (items.length > 1) {
      setVoiceBatch(
        items.map((item) => ({
          description: item.description,
          amount: item.amount !== null ? String(item.amount) : '',
          category: item.category,
        }))
      );
    } else if (items.length === 1) {
      setVoiceBatch([]);
      const parsed = items[0];
      if (parsed.description) setDescription(parsed.description);
      if (parsed.amount !== null) setAmount(String(parsed.amount));
      setCategory(parsed.category);
    }
  }

  async function analyzeAndFill(spokenText: string) {
    const trimmed = spokenText.trim();
    if (!trimmed) return;
    setAnalyzing(true);
    try {
      const aiRes = await api.parseExpensesWithAi(trimmed);
      if (aiRes.usedAi && aiRes.expenses.length > 0) {
        applyItems(aiRes.expenses, 'ai');
        return;
      }
    } catch {
      // fall back to local parser on network/backend error
    } finally {
      setAnalyzing(false);
    }
    applyItems(parseSpokenExpenses(trimmed), 'local');
  }

  useEffect(() => {
    if (!open && listening) {
      manualStopRef.current = true;
      recognitionRef.current?.stop();
      setListening(false);
    }
  }, [open, listening]);

  function toggleVoiceInput() {
    if (listening) {
      manualStopRef.current = true;
      recognitionRef.current?.stop();
      setListening(false);
      const finalSpoken = `${priorSessionsRef.current} ${sessionTextRef.current}`.trim();
      setTranscript(finalSpoken);
      analyzeAndFill(finalSpoken);
      return;
    }

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Voice input is not supported in this browser. Try Chrome or Safari.');
      return;
    }

    setError(null);
    manualStopRef.current = false;
    priorSessionsRef.current = '';
    sessionTextRef.current = '';
    setTranscript('');

    const recognition = new SpeechRec();
    recognition.lang = 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event: {
      results: ArrayLike<{ 0?: { transcript: string } }>;
    }) => {
      // Rebuild full current session transcript from index 0 so no final/interim phrase is ever dropped
      let currentSession = '';
      for (let i = 0; i < event.results.length; i++) {
        const text = event.results[i]?.[0]?.transcript ?? '';
        if (text) {
          currentSession += `${text} `;
        }
      }
      sessionTextRef.current = currentSession.replace(/\s+/g, ' ').trim();
      const fullText = `${priorSessionsRef.current} ${sessionTextRef.current}`.trim();
      setTranscript(fullText);

      if (manualStopRef.current && fullText) {
        analyzeAndFill(fullText);
      }
    };

    recognition.onerror = (e: { error?: string }) => {
      if ((e?.error === 'no-speech' || e?.error === 'aborted') && !manualStopRef.current) {
        return;
      }
      manualStopRef.current = true;
      setListening(false);
      setError('Could not capture voice. Please check microphone permissions.');
    };

    recognition.onend = () => {
      // Commit this session's captured speech before restarting or stopping
      if (sessionTextRef.current) {
        priorSessionsRef.current = `${priorSessionsRef.current} ${sessionTextRef.current}`.trim();
        sessionTextRef.current = '';
      }
      if (!manualStopRef.current) {
        try {
          recognition.start();
          return;
        } catch {
          // fall through if restart fails
        }
      } else if (priorSessionsRef.current) {
        setTranscript(priorSessionsRef.current);
        analyzeAndFill(priorSessionsRef.current);
      }
      setListening(false);
    };

    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  useEffect(() => {
    if (!open) return;

    if (initialExpense) {
      setDescription(initialExpense.description);
      setAmount(String(initialExpense.amount));
      setExpCurrency(initialExpense.currency || currency);
      setCategory(initialExpense.category || 'general');
      setExpenseDate(toDateInputValue(initialExpense.date));
      setNotes(initialExpense.notes ?? '');
      setSplitType(initialExpense.splitType);

      if (initialExpense.paidBy.length > 1) {
        setMultiPayer(true);
        const pMap: Record<string, string> = {};
        initialExpense.paidBy.forEach((p) => {
          pMap[p.userId] = String(p.amount);
        });
        setPayerAmounts(pMap);
      } else {
        setMultiPayer(false);
        setPaidByUserId(initialExpense.paidBy[0]?.userId ?? currentUserId);
        setPayerAmounts({});
      }

      if (initialExpense.splitType === 'EQUAL') {
        setSelectedIds(initialExpense.splits.map((s) => s.userId));
        setValues({});
      } else {
        setSelectedIds(members.map((m) => m.userId));
        const splitMap: Record<string, string> = {};
        initialExpense.splits.forEach((s) => {
          if (initialExpense.splitType === 'EXACT') splitMap[s.userId] = String(s.amount);
          else if (initialExpense.splitType === 'PERCENTAGE') splitMap[s.userId] = String(s.percentage ?? 0);
          else if (initialExpense.splitType === 'SHARES') splitMap[s.userId] = String(s.shares ?? 1);
        });
        setValues(splitMap);
      }
    } else {
      setDescription('');
      setAmount('');
      setExpCurrency(currency);
      setCategory('general');
      setExpenseDate(toDateInputValue());
      setNotes('');
      setMultiPayer(false);
      setPaidByUserId(currentUserId);
      setPayerAmounts({});
      setSplitType('EQUAL');
      setSelectedIds(members.map((m) => m.userId));
      setValues({});
    }

    setVoiceBatch([]);
    setTranscript('');
    setParseSource(null);
    setError(null);
  }, [open, initialExpense, members, currentUserId, currency]);

  function handleSplitTypeChange(nextType: SplitType) {
    setSplitType(nextType);
    if (nextType === 'SHARES') {
      const next: Record<string, string> = {};
      members.forEach((m) => {
        next[m.userId] = values[m.userId] || '1';
      });
      setValues(next);
    }
  }

  function toggleParticipant(uid: string) {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const isoDate = expenseDate ? new Date(`${expenseDate}T12:00:00Z`).toISOString() : undefined;

    if (voiceBatch.length > 1 && !isEditing) {
      for (const item of voiceBatch) {
        const amt = Number(item.amount);
        if (!item.description.trim() || !Number.isFinite(amt) || amt <= 0) {
          setError('Each detected expense needs a description and a positive amount');
          return;
        }
      }
      setLoading(true);
      try {
        for (const item of voiceBatch) {
          await api.addExpense(groupId, {
            description: item.description.trim(),
            category: item.category,
            amount: Number(item.amount),
            currency: expCurrency,
            paidByUserId,
            splitType: 'EQUAL',
            participantIds: selectedIds,
            date: isoDate,
            notes: notes.trim() || undefined,
          });
        }
        setVoiceBatch([]);
        onCreated();
        onClose();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Failed to save expenses');
      } finally {
        setLoading(false);
      }
      return;
    }

    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setError('Enter a valid positive amount');
      return;
    }

    let payersPayload: Array<{ userId: string; amount: number }> | undefined;
    if (multiPayer) {
      payersPayload = members
        .map((m) => ({ userId: m.userId, amount: Number(payerAmounts[m.userId] || 0) }))
        .filter((p) => p.amount > 0);
      if (payersPayload.length === 0) {
        setError('Enter at least one positive payer amount');
        return;
      }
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

      const payload = {
        description,
        category,
        amount: numAmount,
        currency: expCurrency,
        paidByUserId: multiPayer ? undefined : paidByUserId,
        payers: payersPayload,
        splitType,
        participantIds: splitType === 'EQUAL' ? selectedIds : undefined,
        splits,
        date: isoDate,
        notes: notes.trim() || undefined,
      };

      if (initialExpense) {
        await api.updateExpense(groupId, initialExpense.id, payload);
      } else {
        await api.addExpense(groupId, payload);
      }

      setDescription('');
      setAmount('');
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Failed to ${isEditing ? 'update' : 'add'} expense`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} title={`${isEditing ? 'Edit' : 'Add'} Expense (${expCurrency})`} onClose={onClose}>
      {error && <div className="alert-error">{error}</div>}
      {!isEditing && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
            background: 'var(--surface-muted)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: '0.55rem 0.75rem',
            marginBottom: '0.9rem',
          }}
        >
          <div style={{ fontSize: '0.8rem', minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
              <strong>Voice Fill {analyzing ? '· Analyzing...' : ''}</strong>
              {parseSource === 'ai' && (
                <span
                  className="badge"
                  style={{
                    background: '#ecfdf5',
                    borderColor: '#a7f3d0',
                    color: '#065f46',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.2rem',
                  }}
                >
                  <Sparkles size={11} /> Parsed by Gemini AI
                </span>
              )}
              {parseSource === 'local' && (
                <span className="badge" title="Add GEMINI_API_KEY on backend to enable Gemini AI">
                  Local parser
                </span>
              )}
            </div>
            <div className="muted" style={{ fontSize: '0.74rem' }}>
              {transcript ? `"${transcript}"` : 'Say e.g. "Spent 450 on Swiggy for food"'}
            </div>
          </div>
          <button
            type="button"
            className={`btn ${listening ? 'btn-primary' : 'btn-secondary'}`}
            style={{ minHeight: 34, padding: '0.35rem 0.7rem', fontSize: '0.8rem' }}
            onClick={toggleVoiceInput}
          >
            {listening ? <MicOff size={14} /> : <Mic size={14} />}
            {listening ? 'Stop' : 'Speak'}
          </button>
        </div>
      )}
      <form onSubmit={handleSubmit}>
        {voiceBatch.length > 1 ? (
          <div className="stack" style={{ marginBottom: '1rem' }}>
            <div className="row-between">
              <strong style={{ fontSize: '0.9rem' }}>
                Detected {voiceBatch.length} Expenses
              </strong>
              <div style={{ display: 'flex', gap: '0.35rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 28, padding: '0.2rem 0.55rem', fontSize: '0.75rem' }}
                  onClick={() =>
                    setVoiceBatch((prev) => [
                      ...prev,
                      { description: '', amount: '', category: 'general' },
                    ])
                  }
                >
                  <Plus size={12} /> Add
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 28, padding: '0.2rem 0.55rem', fontSize: '0.75rem' }}
                  onClick={() => setVoiceBatch([])}
                >
                  Single Mode
                </button>
              </div>
            </div>
            {voiceBatch.map((item, idx) => (
              <div key={idx} className="card" style={{ padding: '0.75rem' }}>
                <div className="row-between" style={{ marginBottom: '0.45rem' }}>
                  <span className="muted" style={{ fontSize: '0.75rem' }}>
                    Expense #{idx + 1}
                  </span>
                  <button
                    type="button"
                    className="btn btn-danger-ghost"
                    style={{ minHeight: 26, padding: '0.15rem 0.35rem' }}
                    onClick={() =>
                      setVoiceBatch((prev) => prev.filter((_, i) => i !== idx))
                    }
                    aria-label="Remove item"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="field" style={{ marginBottom: '0.5rem' }}>
                  <input
                    type="text"
                    required
                    value={item.description}
                    onChange={(e) =>
                      setVoiceBatch((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, description: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Description"
                  />
                </div>
                <div className="grid-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={item.amount}
                    onChange={(e) =>
                      setVoiceBatch((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, amount: e.target.value } : row
                        )
                      )
                    }
                    placeholder={`Amount (${currency})`}
                  />
                  <select
                    value={item.category}
                    onChange={(e) =>
                      setVoiceBatch((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, category: e.target.value } : row
                        )
                      )
                    }
                  >
                    <option value="general">General</option>
                    <option value="food">Food & Dining</option>
                    <option value="travel">Travel</option>
                    <option value="utilities">Utilities</option>
                    <option value="entertainment">Entertainment</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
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
                <label htmlFor="exp-amount">Amount ({expCurrency})</label>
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
                <label htmlFor="exp-date">Date</label>
                <input
                  id="exp-date"
                  type="date"
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="exp-currency">Currency</label>
                <select
                  id="exp-currency"
                  value={expCurrency}
                  onChange={(e) => setExpCurrency(e.target.value)}
                >
                  {Array.from(new Set([currency, ...CURRENCIES])).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="exp-notes">Notes (Optional)</label>
              <input
                id="exp-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Receipt details, split context..."
              />
            </div>
          </>
        )}

        <div className="grid-2">
          <div className="field">
            <div className="row-between" style={{ marginBottom: '0.2rem' }}>
              <label htmlFor="exp-payer" style={{ margin: 0 }}>
                Paid By
              </label>
              {!voiceBatch.length && members.length > 1 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 24, padding: '0.1rem 0.45rem', fontSize: '0.72rem' }}
                  onClick={() => setMultiPayer((prev) => !prev)}
                >
                  {multiPayer ? 'Single Payer' : 'Multi-Payer'}
                </button>
              )}
            </div>
            {multiPayer && !voiceBatch.length ? (
              <div className="stack" style={{ gap: '0.35rem' }}>
                {members.map((m) => (
                  <div key={m.userId} className="row-between">
                    <span style={{ fontSize: '0.82rem' }}>{m.user?.name ?? m.userId}</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      style={{ width: 100 }}
                      placeholder="0.00"
                      value={payerAmounts[m.userId] ?? ''}
                      onChange={(e) =>
                        setPayerAmounts((prev) => ({ ...prev, [m.userId]: e.target.value }))
                      }
                    />
                  </div>
                ))}
              </div>
            ) : (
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
            )}
          </div>
          <div className="field">
            <label htmlFor="exp-split">Split Method</label>
            <select
              id="exp-split"
              value={splitType}
              onChange={(e) => handleSplitTypeChange(e.target.value as SplitType)}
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
                        splitType === 'PERCENTAGE' ? '%' : splitType === 'SHARES' ? 'shares' : expCurrency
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
            {loading
              ? 'Saving...'
              : voiceBatch.length > 1 && !isEditing
                ? `Save All (${voiceBatch.length})`
                : isEditing
                  ? 'Update Expense'
                  : 'Save Expense'}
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
