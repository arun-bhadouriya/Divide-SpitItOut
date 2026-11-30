import { useState } from 'react';
import { BellRing, Download, Smartphone, X } from 'lucide-react';
import {
  downloadApkWithNotifications,
  getCompanionApkUrl,
} from '../utils/androidCompanion';

interface AndroidAutoDetectBannerProps {
  onEnableNow: () => void;
  onEnableLater: () => void;
}

export function AndroidAutoDetectBanner({
  onEnableNow,
  onEnableLater,
}: AndroidAutoDetectBannerProps) {
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleQuickDownload() {
    setDownloading(true);
    setProgress(0);
    setNotice('Downloading Divide Android App (.apk)...');
    try {
      await downloadApkWithNotifications({
        url: getCompanionApkUrl(),
        filename: 'divide-android.apk',
        onProgress: (pct) => setProgress(pct),
      });
      setNotice('Download complete! Tap the APK in your notification shade or Downloads folder to install.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      className="card"
      role="region"
      aria-label="Download Divide Android app or enable auto-detection"
      style={{
        marginBottom: '1rem',
        background: 'linear-gradient(135deg, #ecfdf5 0%, #f0fdfa 100%)',
        borderColor: '#a7f3d0',
        padding: '0.9rem 1rem',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start', flex: 1 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: 'var(--primary)',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <Smartphone size={18} />
          </div>
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: '0.95rem' }}>
              Get the Divide Android App for SMS &amp; UPI Auto-Detection
            </strong>
            <p className="muted" style={{ margin: '0.2rem 0 0.65rem', fontSize: '0.82rem' }}>
              Download our native Android APK to track bank SMS, push notifications, and email
              receipts automatically, or open Setup to pair an existing install.
            </p>

            {notice && (
              <div
                role="status"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  marginBottom: '0.6rem',
                  padding: '0.45rem 0.65rem',
                  borderRadius: 8,
                  background: '#ffffff',
                  border: '1px solid #99f6e4',
                  fontSize: '0.78rem',
                  color: 'var(--primary-dark)',
                }}
              >
                <BellRing size={14} />
                <span>
                  {notice}
                  {downloading && progress !== null ? ` (${progress}%)` : ''}
                </span>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ minHeight: 34, padding: '0.35rem 0.8rem', fontSize: '0.82rem' }}
                disabled={downloading}
                onClick={handleQuickDownload}
              >
                <Download size={14} />{' '}
                {downloading
                  ? `Downloading${progress !== null ? ` ${progress}%` : '...'}`
                  : 'Download Android App (.apk)'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '0.35rem 0.8rem', fontSize: '0.82rem' }}
                onClick={onEnableNow}
              >
                Setup &amp; Pair
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '0.35rem 0.8rem', fontSize: '0.82rem' }}
                onClick={onEnableLater}
              >
                Later
              </button>
            </div>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ minHeight: 28, padding: '0.2rem 0.4rem' }}
          onClick={onEnableLater}
          aria-label="Enable auto-detect later"
          title="Enable later"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
