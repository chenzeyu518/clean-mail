import type { CapacitorConfig } from '@capacitor/cli';

// The web UI in public/ is the app. Native shells only add the icon,
// splash and (later) Keychain/Keystore + push plugins. Mail traffic
// still goes through server/server.mjs — point server.url at your own
// deployed instance before building a release.
const config: CapacitorConfig = {
  appId: 'top.selleraikit.cleanmail',
  appName: '清邮',
  webDir: 'public',
  // server: { url: 'https://mail.example.com', cleartext: false },
};

export default config;
