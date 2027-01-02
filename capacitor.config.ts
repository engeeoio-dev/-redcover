import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.redcover.app',
  appName: 'Redcover',
  webDir: 'dist',
  server: {
    url: 'https://redcover.app',
    androidScheme: 'https',
    cleartext: false,
    allowNavigation: [
      'redcover.app',
      '*.redcover.app',
      'accounts.google.com',
      '*.google.com',
      '*.firebaseapp.com',
      '*.googleapis.com',
    ],
  },
  android: {
    allowMixedContent: false,
    captureInput: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#E43136',
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: false,
    },
  },
};

export default config;
