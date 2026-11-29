import { Capacitor, registerPlugin } from '@capacitor/core';

interface TransactionListenerPlugin {
  configure(options: { transactionApiUrl: string; authToken: string }): Promise<void>;
  isPermissionGranted(): Promise<{ granted: boolean }>;
  openNotificationSettings(): Promise<void>;
}

const TransactionListener = registerPlugin<TransactionListenerPlugin>('TransactionListener');

export function isAndroidNativeApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function syncNativeTransactionListener(
  transactionApiUrl: string,
  authToken: string
): Promise<void> {
  if (!isAndroidNativeApp()) return;
  try {
    await TransactionListener.configure({ transactionApiUrl, authToken });
  } catch {
    // ignore if plugin unavailable
  }
}

export async function isNotificationAccessGranted(): Promise<boolean> {
  if (!isAndroidNativeApp()) return false;
  try {
    const res = await TransactionListener.isPermissionGranted();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

export async function openNotificationAccessSettings(): Promise<void> {
  if (!isAndroidNativeApp()) return;
  await TransactionListener.openNotificationSettings();
}
