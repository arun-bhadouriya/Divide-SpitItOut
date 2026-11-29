import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.divide.app',
  appName: 'Divide',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
