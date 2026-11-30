import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import {
  downloadApkWithNotifications,
  getCompanionApkUrl,
  getDevicePlatform,
} from '../utils/androidCompanion';
import { PlatformOsIcon } from './PlatformIcons';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function InstallPwaBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosHintVisible, setIsIosHintVisible] = useState(false);
  const [isAndroidFallbackVisible, setIsAndroidFallbackVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const platform = getDevicePlatform();

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      ('standalone' in navigator && (navigator as { standalone?: boolean }).standalone === true);

    if (isStandalone) return;

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);

    if (platform === 'ios') {
      setIsIosHintVisible(true);
    } else if (platform === 'android') {
      setIsAndroidFallbackVisible(true);
    }

    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, [platform]);

  if (dismissed) return null;

  if (deferredPrompt) {
    return (
      <div className="install-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <PlatformOsIcon platform={platform} size={18} />
          <div>
            <strong style={{ fontSize: '0.85rem' }}>
              {platform === 'android' ? 'Install Divide for Android' : 'Install Divide'}
            </strong>
            <div style={{ fontSize: '0.75rem', opacity: 0.9 }}>
              {platform === 'android'
                ? 'Install PWA or download the native Android APK for SMS tracking'
                : 'Add to your home screen for instant access'}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          {platform === 'android' && (
            <button
              type="button"
              className="btn install-btn"
              onClick={() =>
                downloadApkWithNotifications({
                  url: getCompanionApkUrl(),
                  filename: 'divide-android.apk',
                })
              }
            >
              <Download size={14} /> APK
            </button>
          )}
          <button
            type="button"
            className="btn install-btn"
            onClick={async () => {
              await deferredPrompt.prompt();
              const choice = await deferredPrompt.userChoice;
              if (choice.outcome === 'accepted') {
                setDeferredPrompt(null);
              }
            }}
          >
            <Download size={14} /> Install
          </button>
          <button
            type="button"
            className="install-close"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss install prompt"
          >
            <X size={15} />
          </button>
        </div>
      </div>
    );
  }

  if (isAndroidFallbackVisible) {
    return (
      <div className="install-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem' }}>
          <PlatformOsIcon platform="android" size={16} />
          <span>Get the native Android app for automatic SMS &amp; UPI expense capture</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <button
            type="button"
            className="btn install-btn"
            onClick={() =>
              downloadApkWithNotifications({
                url: getCompanionApkUrl(),
                filename: 'divide-android.apk',
              })
            }
          >
            <Download size={14} /> Get APK
          </button>
          <button
            type="button"
            className="install-close"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss Android app banner"
          >
            <X size={15} />
          </button>
        </div>
      </div>
    );
  }

  if (isIosHintVisible) {
    return (
      <div className="install-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem' }}>
          <PlatformOsIcon platform="ios" size={16} />
          <span>
            Install on iPhone: tap <strong>Share</strong> → <strong>Add to Home Screen</strong>
          </span>
        </div>
        <button
          type="button"
          className="install-close"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss iOS install tip"
        >
          <X size={15} />
        </button>
      </div>
    );
  }

  return null;
}
