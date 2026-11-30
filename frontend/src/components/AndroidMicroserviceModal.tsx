import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  api,
  ApiError,
  getCoreApiBase,
  getStoredIngestKey,
  getTransactionApiBase,
  setStoredIngestKey,
} from '../api/client';
import {
  buildAndroidPairingUrl,
  downloadApkWithNotifications,
  getAndroidCompanionPref,
  getCompanionApkUrl,
  getPlayApkUrl,
  setAndroidCompanionPref,
} from '../utils/androidCompanion';
import { Modal } from './Modal';

interface AndroidMicroserviceModalProps {
  open: boolean;
  userName?: string;
  onClose: () => void;
  onEnabledChange?: () => void;
  onOpenDetectedDebits?: () => void;
}

export function AndroidMicroserviceModal({
  open,
  userName,
  onClose,
  onEnabledChange,
  onOpenDetectedDebits,
}: AndroidMicroserviceModalProps) {
  const [ingestKey, setIngestKey] = useState<string | null>(() => getStoredIngestKey());
  const [downloadedApk, setDownloadedApk] = useState(false);
  const [downloadingApk, setDownloadingApk] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [copiedField, setCopiedField] = useState<'key' | 'url' | 'pair' | null>(null);

  const apkUrl = getCompanionApkUrl();
  const playApkUrl = getPlayApkUrl();
  const apiBase = getTransactionApiBase();
  const pref = getAndroidCompanionPref();

  useEffect(() => {
    if (open) {
      setIngestKey(getStoredIngestKey());
      setStatusMsg(null);
      setErrorMsg(null);
    }
  }, [open]);

  async function ensureIngestKey(): Promise<string> {
    const existing = getStoredIngestKey();
    if (existing) return existing;
    const res = await api.generateIngestKey();
    setStoredIngestKey(res.ingestKey);
    setIngestKey(res.ingestKey);
    return res.ingestKey;
  }

  async function handleDownloadApk(url: string, filename: string) {
    setErrorMsg(null);
    setDownloadingApk(true);
    setDownloadProgress(0);
    setStatusMsg(`Downloading ${filename}...`);
    try {
      await downloadApkWithNotifications({
        url,
        filename,
        onProgress: (pct) => setDownloadProgress(pct),
      });
      setDownloadedApk(true);
      setStatusMsg(
        `${filename} downloaded! Open it from your notification shade or Downloads folder to install.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to download APK');
    } finally {
      setDownloadingApk(false);
    }
  }

  async function handlePairApp() {
    setErrorMsg(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      const key = await ensureIngestKey();
      setAndroidCompanionPref('enabled');
      onEnabledChange?.();
      const pairingUrl = buildAndroidPairingUrl({
        apiUrl: apiBase,
        ingestKey: key,
        coreApiUrl: getCoreApiBase(),
        webUrl: window.location.origin,
        userName,
      });
      setStatusMsg(
        'Opening Divide Listener on your phone. If nothing opened, install the APK in Step 1 or use Manual Pair below.'
      );
      window.location.href = pairingUrl;
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to prepare pairing key');
    } finally {
      setLoading(false);
    }
  }

  async function handleRotateKey() {
    setErrorMsg(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      const res = await api.generateIngestKey();
      setStoredIngestKey(res.ingestKey);
      setIngestKey(res.ingestKey);
      setAndroidCompanionPref('enabled');
      onEnabledChange?.();
      setStatusMsg('Generated a new scoped ingest key (previous keys invalidated).');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to rotate ingest key');
    } finally {
      setLoading(false);
    }
  }

  async function handleDisableAndRevoke() {
    setErrorMsg(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      await api.revokeIngestKey();
      setStoredIngestKey(null);
      setIngestKey(null);
      setAndroidCompanionPref('later');
      onEnabledChange?.();
      setStatusMsg('Ingest key revoked and auto-detection disabled. You can re-enable anytime.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to revoke ingest key');
    } finally {
      setLoading(false);
    }
  }

  function handleEnableLater() {
    setAndroidCompanionPref('later');
    onEnabledChange?.();
    onClose();
  }

  async function copyValue(field: 'key' | 'url' | 'pair', value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setErrorMsg('Clipboard unavailable — copy the value manually.');
    }
  }

  const pairingUrl = ingestKey
    ? buildAndroidPairingUrl({
        apiUrl: apiBase,
        ingestKey,
        coreApiUrl: getCoreApiBase(),
        webUrl: window.location.origin,
        userName,
      })
    : '';

  return (
    <Modal open={open} title="Android Transaction Microservice" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        Android browsers cannot read bank or UPI notifications directly. Install Divide&apos;s
        lightweight companion service to automatically queue debit alerts for your review.
      </p>

      {errorMsg && <div className="alert-error">{errorMsg}</div>}
      {statusMsg && (
        <div
          className="card"
          style={{
            marginBottom: '0.85rem',
            background: 'var(--primary-soft)',
            borderColor: '#a7f3d0',
            padding: '0.65rem 0.85rem',
            fontSize: '0.82rem',
            color: 'var(--primary-dark)',
          }}
        >
          {statusMsg}
        </div>
      )}

      <div className="stack">
        {/* Step 1 */}
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <div className="row-between" style={{ marginBottom: '0.4rem' }}>
            <strong>1. Install Divide Native Android App (.apk)</strong>
            {downloadedApk && (
              <span className="badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary-dark)' }}>
                Downloaded
              </span>
            )}
          </div>
          <p className="muted" style={{ margin: '0 0 0.7rem', fontSize: '0.82rem' }}>
            Download the standalone Divide Android app (SMS inbox + push notifications + email
            capture). When prompted by Android, allow installing from your browser and tap{' '}
            <strong>Install</strong>.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-primary btn-full"
              disabled={downloadingApk}
              onClick={() => handleDownloadApk(apkUrl, 'divide-android.apk')}
            >
              <Download size={16} />{' '}
              {downloadingApk
                ? `Downloading APK${downloadProgress !== null ? ` (${downloadProgress}%)` : '...'}`
                : 'Download Divide Android (.apk)'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-full"
              style={{ fontSize: '0.78rem', minHeight: 34 }}
              disabled={downloadingApk}
              onClick={() => handleDownloadApk(playApkUrl, 'divide-android-play.apk')}
            >
              <Download size={14} /> Download Notification-Only Flavor (No SMS Permission)
            </button>
          </div>
        </div>

        {/* Step 2 */}
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <div className="row-between" style={{ marginBottom: '0.4rem' }}>
            <strong>2. Pair with Your Divide Account</strong>
            {ingestKey && pref === 'enabled' && (
              <span className="badge" style={{ background: 'var(--primary-soft)', color: 'var(--primary-dark)' }}>
                <CheckCircle2 size={12} /> Key Ready
              </span>
            )}
          </div>
          <p className="muted" style={{ margin: '0 0 0.7rem', fontSize: '0.82rem' }}>
            Generates a scoped ingest key (<code>div_ing_...</code>) and opens the Android
            microservice to link your account automatically.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-full"
            disabled={loading}
            onClick={handlePairApp}
          >
            <Link2 size={16} />{' '}
            {loading ? 'Preparing Pairing...' : 'Pair & Open Transaction Service'}
          </button>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.6rem' }}>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: 32, fontSize: '0.76rem' }}
              onClick={() => setShowManual((v) => !v)}
            >
              <KeyRound size={13} /> {showManual ? 'Hide Manual Pair' : 'Manual Pair Details'}
            </button>
            {ingestKey && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 32, fontSize: '0.76rem' }}
                  disabled={loading}
                  onClick={handleRotateKey}
                >
                  <RefreshCw size={13} /> Rotate Key
                </button>
                <button
                  type="button"
                  className="btn btn-danger-ghost"
                  style={{ minHeight: 32, fontSize: '0.76rem' }}
                  disabled={loading}
                  onClick={handleDisableAndRevoke}
                >
                  Disable &amp; Revoke
                </button>
              </>
            )}
          </div>

          {showManual && (
            <div
              style={{
                marginTop: '0.7rem',
                padding: '0.7rem',
                background: 'var(--surface-muted)',
                borderRadius: 8,
                fontSize: '0.78rem',
              }}
            >
              <div style={{ marginBottom: '0.45rem' }}>
                <strong>Transaction API URL:</strong>
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', marginTop: '0.2rem' }}>
                  <code style={{ wordBreak: 'break-all', flex: 1 }}>{apiBase}</code>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ minHeight: 28, padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
                    onClick={() => copyValue('url', apiBase)}
                  >
                    <Copy size={12} /> {copiedField === 'url' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {ingestKey ? (
                <>
                  <div style={{ marginBottom: '0.45rem' }}>
                    <strong>Scoped Ingest Key:</strong>
                    <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', marginTop: '0.2rem' }}>
                      <code style={{ wordBreak: 'break-all', flex: 1 }}>{ingestKey}</code>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ minHeight: 28, padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
                        onClick={() => copyValue('key', ingestKey)}
                      >
                        <Copy size={12} /> {copiedField === 'key' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                  <div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ minHeight: 28, padding: '0.2rem 0.55rem', fontSize: '0.74rem' }}
                      onClick={() => copyValue('pair', pairingUrl)}
                    >
                      <ExternalLink size={12} />{' '}
                      {copiedField === 'pair' ? 'Copied Pairing Link!' : 'Copy divide://pair Link'}
                    </button>
                  </div>
                </>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  Tap <strong>Pair &amp; Open Transaction Service</strong> above to generate your
                  ingest key first.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Step 3 */}
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.35rem' }}>
            <ShieldCheck size={16} color="var(--primary)" />
            <strong>3. Grant Notification Access in Android</strong>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
            In the <strong>Divide Listener</strong> app, tap{' '}
            <strong>Enable Notification Access</strong> and turn on{' '}
            <strong>Divide Transaction Detector</strong>. Only debit alerts are forwarded; OTPs and
            credits stay ignored on-device.
          </p>
        </div>
      </div>

      <div className="row-between" style={{ marginTop: '1rem', gap: '0.5rem' }}>
        <button type="button" className="btn btn-secondary" onClick={handleEnableLater}>
          Enable Later
        </button>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {onOpenDetectedDebits && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onClose();
                onOpenDetectedDebits();
              }}
            >
              Open Detected Debits
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
