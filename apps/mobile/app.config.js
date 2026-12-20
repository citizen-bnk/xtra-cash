const { expo } = require('./app.json');
const fireIceUat = process.env.EXPO_PUBLIC_UAT_FIRE_ICE_BRAND === '1';

// EAS file environment variable: Firebase client configuration for Android push.
// Server-side FCM credentials are managed separately in the Expo dashboard.
module.exports = {
  ...expo,
  ...(fireIceUat ? {
    icon: './assets/uat-brand/store.png',
    web: { ...expo.web, favicon: './assets/uat-brand/favicon.png' },
    plugins: expo.plugins.map((plugin) => {
      if (Array.isArray(plugin) && plugin[0] === 'expo-splash-screen') {
        return [plugin[0], { ...plugin[1], image: './assets/uat-brand/adaptive.png', backgroundColor: '#120D22' }];
      }
      if (plugin === 'expo-notifications') {
        return [plugin, { icon: './assets/uat-brand/notification.png' }];
      }
      return plugin;
    }),
  } : {}),
  android: {
    ...expo.android,
    ...(fireIceUat ? { adaptiveIcon: {
      foregroundImage: './assets/uat-brand/store-adaptive.png',
      backgroundColor: '#141414',
    } } : {}),
    ...(process.env.GOOGLE_SERVICES_JSON
      ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
      : {}),
  },
};
