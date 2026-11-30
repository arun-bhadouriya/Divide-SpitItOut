import { useEffect, useState } from 'react';
import { Copy, Download, ExternalLink, KeyRound, Mail, RefreshCw } from 'lucide-react';
import {
  api,
  ApiError,
  getStoredIngestKey,
  getTransactionApiBase,
  setStoredIngestKey,
} from '../api/client';
import {
  downloadApkWithNotifications,
  getCompanionApkUrl,
  getDevicePlatform,
  getIosAppUrl,
  getPlayApkUrl,
  type DevicePlatform,
} from '../utils/androidCompanion';
import { Modal } from './Modal';
import { AndroidOsIcon, AppleOsIcon } from './PlatformIcons';

interface MobileAppModalProps {
  open: boolean;
  userName?: string;
  onClose: () => void;
  onOpenAndroidPairing: () => void;
}

export function MobileAppModal({
  open,
  onClose,
  onOpenAndroidPairing,
}: MobileAppModalProps) {
  const detectedPlatform = getDevicePlatform();
  const [selectedTab, setSelectedTab] = useState<'android' | 'ios'>(
    detectedPlatform === 'ios' ? 'ios' : 'android'
  );
  const [ingestKey, setIngestKey] = useState<string | null>(() => getStoredIngestKey());
  const [emailAddress, setEmailAddress] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const iosAppUrl = getIosAppUrl();
  const txIngestUrl = `${getTransactionApiBase()}/api/transactions/ingest`;

  useEffect(() => {
    if (!open) return;
    setSelectedTab(detectedPlatform === 'ios' ? 'ios' : 'android');
    setIngestKey(getStoredIngestKey());
    setErrorMsg(null);
    setStatusMsg(null);
    api
      .me()
      .then((res) => {
        if (res.ingestEmailAddress) setEmailAddress(res.ingestEmailAddress);
      })
      .catch(() => {});
  }, [open, detectedPlatform]);

  async function handleDownload(url: string, filename: string) {
    setErrorMsg(null);
    setDownloading(true);
    setProgress(0);
    setStatusMsg(`Downloading ${filename}...`);
    try {
      await downloadApkWithNotifications({
        url,
        filename,
        onProgress: (pct) => setProgress(pct),
      });
      setStatusMsg(`${filename} downloaded! Tap it in your Downloads or notification shade to install.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloading(false);
    }
  }

  async function handleGenerateKey() {
    setErrorMsg(null);
    try {
      const res = await api.generateIngestKey();
      setStoredIngestKey(res.ingestKey);
      setIngestKey(res.ingestKey);
      setStatusMsg('Generated scoped ingest key for iOS Shortcuts & Apps Script.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to generate key');
    }
  }

  async function handleRotateEmailAlias() {
    setErrorMsg(null);
    try {
      const res = await api.generateEmailAlias();
      setEmailAddress(res.ingestEmailAddress);
      setStatusMsg('Updated email forwarding alias.');
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to generate email alias');
    }
  }

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      setErrorMsg('Clipboard unavailable.');
    }
  }

  const titleByPlatform: Record<DevicePlatform, string> = {
    android: 'Download Divide for Android',
    ios: 'Divide for iPhone & iOS',
    desktop: 'Download Divide Mobile Apps',
  };

  return (
    <Modal open={open} title={titleByPlatform[detectedPlatform]} onClose={onClose}>
      <div className="auth-tabs" role="tablist" style={{ marginBottom: '0.85rem' }}>
        <button
          type="button"
          role="tab"
          aria-selected={selectedTab === 'android'}
          className={`auth-tab ${selectedTab === 'android' ? 'active' : ''}`}
          onClick={() => setSelectedTab('android')}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
        >
          <AndroidOsIcon size={15} /> Android (.apk)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={selectedTab === 'ios'}
          className={`auth-tab ${selectedTab === 'ios' ? 'active' : ''}`}
          onClick={() => setSelectedTab('ios')}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
        >
          <AppleOsIcon size={15} /> iPhone / iOS
        </button>
      </div>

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

      {selectedTab === 'android' ? (
        <div className="stack">
          <div className="card" style={{ padding: '0.9rem 1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
              <AndroidOsIcon size={18} />
              <strong>Divide Native Android App</strong>
            </div>
            <p className="muted" style={{ margin: '0 0 0.7rem', fontSize: '0.82rem' }}>
              Full Kotlin app with automatic SMS inbox scan, real-time SMS/UPI notification capture,
              email forwarding hub, and offline queue sync.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-primary btn-full"
                disabled={downloading}
                onClick={() => handleDownload(getCompanionApkUrl(), 'divide-android.apk')}
              >
                <Download size={16} />{' '}
                {downloading
                  ? `Downloading${progress !== null ? ` (${progress}%)` : '...'}`
                  : 'Download Full Android App (.apk)'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-full"
                style={{ fontSize: '0.8rem', minHeight: 34 }}
                disabled={downloading}
                onClick={() => handleDownload(getPlayApkUrl(), 'divide-android-play.apk')}
              >
                <Download size={14} /> Download Play-Safe Build (Notifications Only)
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-full"
                style={{ fontSize: '0.8rem', minHeight: 34 }}
                onClick={() => {
                  onClose();
                  onOpenAndroidPairing();
                }}
              >
                <ExternalLink size={14} /> Open Android Pairing &amp; Setup
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div className="card" style={{ padding: '0.9rem 1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
              <AppleOsIcon size={18} />
              <strong>1. Install on iPhone</strong>
            </div>
            {iosAppUrl ? (
              <a
                href={iosAppUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary btn-full"
              >
                <ExternalLink size={15} /> Open Divide iOS App / TestFlight
              </a>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>
                In Safari on iPhone, tap <strong>Share</strong> →{' '}
                <strong>Add to Home Screen</strong> to install the Divide iOS PWA, or build the
                native SwiftUI app from <code>Divide-ios</code> in Xcode.
              </p>
            )}
          </div>

          <div className="card" style={{ padding: '0.9rem 1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
              <KeyRound size={16} />
              <strong>2. Auto-Track Bank SMS &amp; Apple Pay (iOS Shortcuts)</strong>
            </div>
            <p className="muted" style={{ margin: '0 0 0.55rem', fontSize: '0.8rem' }}>
              In Apple <strong>Shortcuts → Automation → +</strong>, create a{' '}
              <strong>Message</strong> (contains <code>debited</code>) or{' '}
              <strong>Transaction</strong> (Apple Pay) automation with{' '}
              <strong>Run Immediately</strong> enabled, and POST to:
            </p>
            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', marginBottom: '0.5rem' }}>
              <code style={{ fontSize: '0.74rem', wordBreak: 'break-all', flex: 1 }}>{txIngestUrl}</code>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 28, padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
                onClick={() => copy('url', txIngestUrl)}
              >
                <Copy size={12} /> {copied === 'url' ? 'Copied' : 'Copy'}
              </button>
            </div>
            {ingestKey ? (
              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <code style={{ fontSize: '0.74rem', wordBreak: 'break-all', flex: 1 }}>{ingestKey}</code>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 28, padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
                  onClick={() => copy('key', ingestKey)}
                >
                  <Copy size={12} /> {copied === 'key' ? 'Copied' : 'Copy Key'}
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-primary btn-full" onClick={handleGenerateKey}>
                <KeyRound size={15} /> Generate Ingest Key for iOS Shortcuts
              </button>
            )}
          </div>

          <div className="card" style={{ padding: '0.9rem 1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
              <Mail size={16} />
              <strong>3. Free Email Auto-Forwarding (iCloud / Gmail / Outlook)</strong>
            </div>
            {emailAddress ? (
              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <code style={{ fontSize: '0.75rem', wordBreak: 'break-all', flex: 1 }}>{emailAddress}</code>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 28, padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
                  onClick={() => copy('email', emailAddress)}
                >
                  <Copy size={12} /> {copied === 'email' ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ minHeight: 28, padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
                  onClick={handleRotateEmailAlias}
                  aria-label="Rotate email forwarding alias"
                >
                  <RefreshCw size={12} />
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-secondary btn-full" onClick={handleRotateEmailAlias}>
                Generate Email Forwarding Alias
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
