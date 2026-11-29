import { FormEvent, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Plus, Sparkles, Trash2 } from 'lucide-react';
import { api, ApiError } from '../api/client';
import type { GroupMember, SimplifiedDebt, SplitType } from '../types';
import { parseSpokenExpenses } from '../utils/smsParser';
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
    if (open) {
      setPaidByUserId(currentUserId);
      setSelectedIds(members.map((m) => m.userId));
      const initial: Record<string, string> = {};
      members.forEach((m) => {
        initial[m.userId] = splitType === 'SHARES' ? '1' : '';
      });
      setValues(initial);
      setVoiceBatch([]);
      setTranscript('');
      setParseSource(null);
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

    if (voiceBatch.length > 1) {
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
            paidByUserId,
            splitType: 'EQUAL',
            participantIds: selectedIds,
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
          </>
        )}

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
            {loading
              ? 'Saving...'
              : voiceBatch.length > 1
                ? `Save All (${voiceBatch.length})`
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
