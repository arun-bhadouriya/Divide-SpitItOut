import { isAndroidNativeApp } from '../native/transactionListener.ts';

export type AndroidCompanionPref = 'enabled' | 'later' | null;

const PREF_KEY = 'divide_android_companion_pref';

export type DevicePlatform = 'android' | 'ios' | 'desktop';

export function isAndroidWebBrowser(): boolean {
  if (isAndroidNativeApp()) return false;
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

export function isIosWebBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isTouchMac = /macintosh/i.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document;
  return /iphone|ipad|ipod/i.test(ua) || isTouchMac;
}

export function getDevicePlatform(userAgentOverride?: string): DevicePlatform {
  if (userAgentOverride !== undefined) {
    if (/android/i.test(userAgentOverride)) return 'android';
    if (/iphone|ipad|ipod/i.test(userAgentOverride)) return 'ios';
    return 'desktop';
  }
  if (isAndroidNativeApp() || isAndroidWebBrowser()) return 'android';
  if (isIosWebBrowser()) return 'ios';
  return 'desktop';
}

export function getIosAppUrl(): string | null {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const configured = env?.VITE_IOS_APP_URL;
  return configured && configured.trim() ? configured.trim() : null;
}

export function getAndroidCompanionPref(): AndroidCompanionPref {
  try {
    const val = localStorage.getItem(PREF_KEY);
    if (val === 'enabled' || val === 'later') return val;
  } catch {
    // ignore storage failures
  }
  return null;
}

export function setAndroidCompanionPref(pref: AndroidCompanionPref): void {
  try {
    if (pref) {
      localStorage.setItem(PREF_KEY, pref);
    } else {
      localStorage.removeItem(PREF_KEY);
    }
  } catch {
    // ignore storage failures
  }
}

export function getCompanionApkUrl(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const configured = env?.VITE_ANDROID_APK_URL;
  return configured && configured.trim()
    ? configured.trim()
    : '/downloads/divide-android.apk';
}

export function getPlayApkUrl(): string {
  return '/downloads/divide-android-play.apk';
}

export function buildAndroidPairingUrl(params: {
  apiUrl: string;
  ingestKey: string;
  webUrl?: string;
  userName?: string;
  coreApiUrl?: string;
}): string {
  const qs = new URLSearchParams();
  qs.set('apiUrl', params.apiUrl.replace(/\/+$/, ''));
  qs.set('ingestKey', params.ingestKey);
  if (params.coreApiUrl) {
    qs.set('coreApiUrl', params.coreApiUrl.replace(/\/+$/, ''));
  }
  if (params.webUrl) {
    qs.set('webUrl', params.webUrl);
  }
  if (params.userName) {
    qs.set('user', params.userName);
  }
  return `divide://pair?${qs.toString()}`;
}

export async function requestPwaNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    const perm = await Notification.requestPermission();
    return perm === 'granted';
  } catch {
    return false;
  }
}

export async function showPwaDownloadNotification(
  title: string,
  body: string,
  tag = 'divide-apk-download'
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, {
          body,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          tag,
        });
        return;
      }
    }
    new Notification(title, { body, icon: '/icon-192.png', tag });
  } catch {
    // ignore notification errors on unsupported browsers
  }
}

export async function downloadApkWithNotifications(options: {
  url: string;
  filename: string;
  onProgress?: (percent: number | null) => void;
}): Promise<void> {
  const { url, filename, onProgress } = options;
  await requestPwaNotificationPermission();
  await showPwaDownloadNotification(
    'Downloading Divide Android App',
    `Fetching ${filename}...`,
    'divide-apk-download'
  );

  try {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Download failed (${res.status})`);
    }

    const total = Number(res.headers.get('content-length') || 0);
    const reader = res.body?.getReader();

    let blob: Blob;
    if (reader) {
      const chunks: BlobPart[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          if (total > 0) {
            onProgress?.(Math.min(100, Math.round((received / total) * 100)));
          } else {
            onProgress?.(null);
          }
        }
      }
      blob = new Blob(chunks, { type: 'application/vnd.android.package-archive' });
    } else {
      blob = await res.blob();
      onProgress?.(100);
    }

    const blobUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

    await showPwaDownloadNotification(
      'Divide Android App Downloaded',
      `Open ${filename} from your Downloads or notification shade to install.`,
      'divide-apk-download'
    );
  } catch {
    // Fallback to direct browser download
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    await showPwaDownloadNotification(
      'Divide Android Download Started',
      `Check your browser downloads for ${filename}.`,
      'divide-apk-download'
    );
  }
}
