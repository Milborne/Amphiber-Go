import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.amphiber.echo',
  appName: 'Amphiber',
  webDir: 'dist',
  backgroundColor: '#03101c',
  android: {
    backgroundColor: '#03101c',
    allowMixedContent: false,
    webContentsDebuggingEnabled: false
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 900,
      launchAutoHide: true,
      backgroundColor: '#03101c',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false
    }
  }
};

export default config;
