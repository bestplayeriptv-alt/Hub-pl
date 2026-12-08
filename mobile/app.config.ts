import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'HUB DE PLATAFORMAS',
  slug: 'hub-de-plataformas',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'dark',
  newArchEnabled: false,
  splash: {
    image: './assets/splash-icon.png',
    resizeMode: 'contain',
    backgroundColor: '#09090B',
  },
  android: {
    package: 'br.com.hubdeplataformas.app',
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#09090B',
    },
  },
  ios: {
    bundleIdentifier: 'br.com.hubdeplataformas.app',
    supportsTablet: true,
  },
  plugins: [
    [
      'expo-secure-store',
      {
        configureAndroidBackup: true,
      },
    ],
  ],
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_URL ?? '',
  },
});
