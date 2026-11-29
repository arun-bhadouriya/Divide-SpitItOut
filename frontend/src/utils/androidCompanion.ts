import { isAndroidNativeApp } from '../native/transactionListener.ts';

export type AndroidCompanionPref = 'enabled' | 'later' | null;

const PREF_KEY = 'divide_android_companion_pref';

export function isAndroidWebBrowser(): boolean {
  if (isAndroidNativeApp()) return false;
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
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
    : '/downloads/divide-transaction-service.apk';
}

export function buildAndroidPairingUrl(params: {
  apiUrl: string;
  ingestKey: string;
  webUrl?: string;
  userName?: string;
}): string {
  const qs = new URLSearchParams();
  qs.set('apiUrl', params.apiUrl.replace(/\/+$/, ''));
  qs.set('ingestKey', params.ingestKey);
  if (params.webUrl) {
    qs.set('webUrl', params.webUrl);
  }
  if (params.userName) {
    qs.set('user', params.userName);
  }
  return `divide://pair?${qs.toString()}`;
}
