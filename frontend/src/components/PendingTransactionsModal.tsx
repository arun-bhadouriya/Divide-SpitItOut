import { FormEvent, useEffect, useState } from 'react';
import { BellRing, CheckCircle2, KeyRound, ShieldCheck, Smartphone, XCircle } from 'lucide-react';
import {
  api,
  ApiError,
  getStoredIngestKey,
  getTransactionApiBase,
  setStoredIngestKey,
} from '../api/client';
import {
  isAndroidNativeApp,
  isNotificationAccessGranted,
  openNotificationAccessSettings,
  syncNativeTransactionListener,
} from '../native/transactionListener';
import {
  getAndroidCompanionPref,
  isAndroidWebBrowser,
} from '../utils/androidCompanion';
import type { DetectedTransaction } from '../types';
import { Modal } from './Modal';

interface PendingTransactionsModalProps {
  open: boolean;
  transactions: DetectedTransaction[];
  onClose: () => void;
  onAddToGroup: (tx: DetectedTransaction) => void;
  onRefresh: () => void;
  onOpenAndroidSetup?: () => void;
}

export function PendingTransactionsModal({
  open,
  transactions,
  onClose,
  onAddToGroup,
  onRefresh,
  onOpenAndroidSetup,
}: PendingTransactionsModalProps) {
  const [testSms, setTestSms] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [ingestKey, setIngestKey] = useState<string | null>(() => getStoredIngestKey());
  const [nativeGranted, setNativeGranted] = useState(false);
  const isAndroidApp = isAndroidNativeApp();
  const isAndroidBrowser = isAndroidWebBrowser();
  const companionEnabled = getAndroidCompanionPref() === 'enabled' && Boolean(ingestKey);

  useEffect(() => {
    if (open && isAndroidApp) {
      isNotificationAccessGranted().then(setNativeGranted);
    }
    if (open) {
      setIngestKey(getStoredIngestKey());
      onRefresh();
    }
  }, [open, isAndroidApp, onRefresh]);

  const ingestUrl = `${getTransactionApiBase()}/api/transactions/ingest`;

  async function handleGenerateIngestKey() {
    setStatusMsg(null);
    setLoading(true);
    try {
      const res = await api.generateIngestKey();
      setStoredIngestKey(res.ingestKey);
      setIngestKey(res.ingestKey);
      await syncNativeTransactionListener(getTransactionApiBase(), res.ingestKey);
      setStatusMsg('Generated a new scoped ingest key (previous keys invalidated).');
    } catch (err) {
      setStatusMsg(err instanceof ApiError ? err.message : 'Failed to generate ingest key');
    } finally {
      setLoading(false);
    }
  }

  async function handleRevokeIngestKey() {
    setStatusMsg(null);
    setLoading(true);
    try {
      await api.revokeIngestKey();
      setStoredIngestKey(null);
      setIngestKey(null);
      setStatusMsg('Revoked scoped ingest key.');
    } catch (err) {
      setStatusMsg(err instanceof ApiError ? err.message : 'Failed to revoke ingest key');
    } finally {
      setLoading(false);
    }
  }

  async function handleIngestTest(e: FormEvent) {
    e.preventDefault();
    if (!testSms.trim()) return;
    setStatusMsg(null);
    setLoading(true);
    try {
      const res = await api.ingestSmsTransaction(testSms, 'MANUAL_TEST');
      if (res.ignored) {
        setStatusMsg(`Ignored: ${res.reason}`);
      } else {
        setTestSms('');
        setStatusMsg('Debit transaction detected and queued for review!');
        onRefresh();
      }
    } catch (err) {
      setStatusMsg(err instanceof ApiError ? err.message : 'Failed to process SMS');
    } finally {
      setLoading(false);
    }
  }

  async function handleDismiss(id: string) {
    try {
      await api.dismissTransaction(id);
      onRefresh();
    } catch (err) {
      setStatusMsg(err instanceof ApiError ? err.message : 'Failed to dismiss transaction');
    }
  }

  return (
    <Modal open={open} title={`Detected Debit Transactions (${transactions.length})`} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        Only debit/spend alerts (not OTPs or credits) are queued here so you can review and add
        them to any group when you open Divide.
      </p>

      {isAndroidApp && (
        <div
          className="card"
          style={{
            marginBottom: '0.9rem',
            background: nativeGranted ? 'var(--primary-soft)' : '#fef3c7',
            borderColor: nativeGranted ? '#a7f3d0' : '#fcd34d',
            padding: '0.75rem 0.9rem',
          }}
        >
          <div className="row-between">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
              <ShieldCheck size={16} />
              <strong>
                {nativeGranted
                  ? 'Android Auto-Detection Active'
                  : 'Enable Notification Access for Auto-Detect'}
              </strong>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: 32, padding: '0.25rem 0.6rem', fontSize: '0.75rem' }}
              onClick={() => openNotificationAccessSettings()}
            >
              {nativeGranted ? 'Settings' : 'Enable'}
            </button>
          </div>
        </div>
      )}

      {!isAndroidApp && onOpenAndroidSetup && (
        <div
          className="card"
          style={{
            marginBottom: '0.9rem',
            background: companionEnabled ? 'var(--primary-soft)' : 'var(--surface-muted)',
            borderColor: companionEnabled ? '#a7f3d0' : 'var(--border)',
            padding: '0.75rem 0.9rem',
          }}
        >
          <div className="row-between" style={{ gap: '0.6rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem' }}>
              <Smartphone size={16} />
              <div>
                <strong>
                  {companionEnabled
                    ? 'Android Transaction Microservice Paired'
                    : isAndroidBrowser
                      ? 'Enable Android Auto-Detect Microservice'
                      : 'Android Companion Microservice'}
                </strong>
                <div className="muted" style={{ fontSize: '0.75rem' }}>
                  {companionEnabled
                    ? 'Manage APK install, pairing key, or revoke access.'
                    : 'Install the lightweight Android listener APK to queue debits automatically.'}
                </div>
              </div>
            </div>
            <button
              type="button"
              className={companionEnabled ? 'btn btn-secondary' : 'btn btn-primary'}
              style={{ minHeight: 32, padding: '0.25rem 0.65rem', fontSize: '0.76rem', flexShrink: 0 }}
              onClick={() => {
                onClose();
                onOpenAndroidSetup();
              }}
            >
              {companionEnabled ? 'Manage' : 'Enable Now'}
            </button>
          </div>
        </div>
      )}

      {transactions.length === 0 ? (
        <div className="card empty-state" style={{ padding: '1.5rem 1rem', marginBottom: '1rem' }}>
          <BellRing size={26} style={{ marginBottom: '0.4rem' }} />
          <div>No pending debit transactions right now.</div>
        </div>
      ) : (
        <div className="stack" style={{ marginBottom: '1rem' }}>
          {transactions.map((tx) => (
            <div key={tx.id} className="card" style={{ padding: '0.85rem 1rem' }}>
              <div className="row-between">
                <div>
                  <strong>{tx.merchant}</strong>
                  <div className="muted" style={{ fontSize: '0.78rem' }}>
                    {tx.category} · {new Date(tx.createdAt).toLocaleString()}
                  </div>
                </div>
                <strong className="amount-neg">
                  {tx.amount} {tx.currency}
                </strong>
              </div>
              <div
                className="muted"
                style={{
                  fontSize: '0.76rem',
                  marginTop: '0.4rem',
                  background: 'var(--surface-muted)',
                  padding: '0.4rem 0.6rem',
                  borderRadius: 6,
                }}
              >
                {tx.rawText}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.6rem' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1, minHeight: 34, fontSize: '0.82rem' }}
                  onClick={() => onAddToGroup(tx)}
                >
                  <CheckCircle2 size={14} /> Add to Group
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 34, fontSize: '0.82rem' }}
                  onClick={() => handleDismiss(tx.id)}
                >
                  <XCircle size={14} /> Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleIngestTest} style={{ marginBottom: '0.9rem' }}>
        <div className="field" style={{ marginBottom: '0.5rem' }}>
          <label htmlFor="ingest-test-sms">Simulate / Queue an SMS</label>
          <input
            id="ingest-test-sms"
            type="text"
            value={testSms}
            onChange={(e) => setTestSms(e.target.value)}
            placeholder="e.g., Rs. 450 debited at Swiggy via UPI (or try an OTP!)"
          />
        </div>
        {statusMsg && (
          <div className="muted" style={{ marginBottom: '0.5rem', color: 'var(--primary-dark)' }}>
            {statusMsg}
          </div>
        )}
        <button type="submit" className="btn btn-secondary btn-full" disabled={loading}>
          {loading ? 'Checking...' : 'Filter & Queue SMS'}
        </button>
      </form>

      <button
        type="button"
        className="btn btn-secondary btn-full"
        style={{ fontSize: '0.8rem' }}
        onClick={() => setShowSetup((prev) => !prev)}
      >
        <Smartphone size={15} />{' '}
        {showSetup ? 'Hide Phone Auto-Detect Setup' : 'How to Auto-Detect Phone SMS (iPhone / Android)'}
      </button>

      {showSetup && (
        <div
          className="card"
          style={{
            marginTop: '0.75rem',
            background: 'var(--surface-muted)',
            fontSize: '0.8rem',
          }}
        >
          <p style={{ marginTop: 0 }}>
            <strong>iPhone (Apple Shortcuts Automation):</strong>
          </p>
          <ol style={{ paddingLeft: '1.15rem', margin: '0.25rem 0 0.75rem' }}>
            <li>Open <strong>Shortcuts → Automation → + → Message</strong>.</li>
            <li>Set <strong>Message Contains</strong> to <code>debited</code> (or <code>spent</code>).</li>
            <li>
              Add <strong>Get Contents of URL</strong>:
              <br />
              URL: <code>{ingestUrl}</code>
              <br />
              Method: <code>POST</code>, Body JSON: <code>{`{"rawText": "<Shortcut Input>"}`}</code>
            </li>
            <li>
              Header: <code>X-Ingest-Key: &lt;scoped-ingest-key&gt;</code>
            </li>
          </ol>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ minHeight: 32, fontSize: '0.75rem' }}
              disabled={loading}
              onClick={handleGenerateIngestKey}
            >
              <KeyRound size={13} /> {ingestKey ? 'Rotate Ingest Key' : 'Generate Ingest Key'}
            </button>
            {ingestKey && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 32, fontSize: '0.75rem' }}
                  onClick={async () => {
                    await navigator.clipboard.writeText(ingestKey);
                    setCopiedToken(true);
                    setTimeout(() => setCopiedToken(false), 2000);
                  }}
                >
                  {copiedToken ? 'Copied Key!' : 'Copy Ingest Key'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  style={{ minHeight: 32, fontSize: '0.75rem' }}
                  disabled={loading}
                  onClick={handleRevokeIngestKey}
                >
                  Revoke
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
