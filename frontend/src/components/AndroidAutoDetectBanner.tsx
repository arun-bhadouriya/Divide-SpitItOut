import { Smartphone, X } from 'lucide-react';

interface AndroidAutoDetectBannerProps {
  onEnableNow: () => void;
  onEnableLater: () => void;
}

export function AndroidAutoDetectBanner({
  onEnableNow,
  onEnableLater,
}: AndroidAutoDetectBannerProps) {
  return (
    <div
      className="card"
      role="region"
      aria-label="Enable Android transaction auto-detection"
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
        <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}>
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
          <div>
            <strong style={{ fontSize: '0.95rem' }}>
              Auto-detect UPI &amp; bank debits?
            </strong>
            <p className="muted" style={{ margin: '0.2rem 0 0.65rem', fontSize: '0.82rem' }}>
              Install Divide&apos;s lightweight Android Transaction Service to capture payment
              alerts in the background. You can also enable this anytime later from Detected
              Debits or Profile.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ minHeight: 34, padding: '0.35rem 0.8rem', fontSize: '0.82rem' }}
                onClick={onEnableNow}
              >
                Enable Now
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '0.35rem 0.8rem', fontSize: '0.82rem' }}
                onClick={onEnableLater}
              >
                Enable Later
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
