import { useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function InstallPwaBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosHintVisible, setIsIosHintVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);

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

    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua);
    if (isIos) {
      setIsIosHintVisible(true);
    }

    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (dismissed) return null;

  if (deferredPrompt) {
    return (
      <div className="install-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <Smartphone size={18} />
          <div>
            <strong style={{ fontSize: '0.85rem' }}>Install Divide</strong>
            <div style={{ fontSize: '0.75rem', opacity: 0.9 }}>
              Add to your home screen for instant access
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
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

  if (isIosHintVisible) {
    return (
      <div className="install-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem' }}>
          <Smartphone size={16} />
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
