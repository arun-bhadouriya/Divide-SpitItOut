import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAndroidPairingUrl,
  getAndroidCompanionPref,
  getCompanionApkUrl,
  getDevicePlatform,
  getPlayApkUrl,
  setAndroidCompanionPref,
} from '../src/utils/androidCompanion.ts';

test('buildAndroidPairingUrl encodes apiUrl, ingestKey, webUrl, and userName', () => {
  const url = buildAndroidPairingUrl({
    apiUrl: 'https://tx.divide.example.com/',
    ingestKey: 'div_ing_abc123',
    webUrl: 'https://divide.example.com',
    userName: 'Arun B',
  });
  const parsed = new URL(url);
  assert.equal(parsed.protocol, 'divide:');
  assert.equal(parsed.host, 'pair');
  assert.equal(parsed.searchParams.get('apiUrl'), 'https://tx.divide.example.com');
  assert.equal(parsed.searchParams.get('ingestKey'), 'div_ing_abc123');
  assert.equal(parsed.searchParams.get('webUrl'), 'https://divide.example.com');
  assert.equal(parsed.searchParams.get('user'), 'Arun B');
});

test('getAndroidCompanionPref and setAndroidCompanionPref persist enable/later choices', () => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
  });

  assert.equal(getAndroidCompanionPref(), null);
  setAndroidCompanionPref('later');
  assert.equal(getAndroidCompanionPref(), 'later');
  setAndroidCompanionPref('enabled');
  assert.equal(getAndroidCompanionPref(), 'enabled');
  setAndroidCompanionPref(null);
  assert.equal(getAndroidCompanionPref(), null);
});

test('getCompanionApkUrl and getPlayApkUrl return expected download paths', () => {
  assert.equal(getCompanionApkUrl(), '/downloads/divide-android.apk');
  assert.equal(getPlayApkUrl(), '/downloads/divide-android-play.apk');
});

test('getDevicePlatform detects android, ios, and desktop user agents', () => {
  assert.equal(getDevicePlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'android');
  assert.equal(getDevicePlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'ios');
  assert.equal(getDevicePlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'desktop');
});
