// @ts-check
/**
 * RESQ background/armed config plugin.
 *
 * Adds the Android manifest pieces needed for RESQ to keep listening while
 * the app is backgrounded or the screen is off:
 *
 *  - FOREGROUND_SERVICE + FOREGROUND_SERVICE_MICROPHONE — required (Android
 *    14+, API 34) to run a microphone foreground service, which is the only
 *    supported way for a normal app to keep the mic open in the background.
 *  - RECEIVE_BOOT_COMPLETED — so RESQ can re-arm itself after a reboot.
 *  - WAKE_LOCK — so the CPU keeps running (and the recognizer keeps hearing)
 *    with the screen off.
 *  - POST_NOTIFICATIONS — the ongoing "RESQ is armed" foreground notification.
 *
 * This plugin only declares permissions. The foreground service itself (and
 * its <service>/<receiver> manifest entries) lives in the local module
 * modules/resq-listener-service — see RESQ-ALWAYS-ON.md.
 *
 * Add it to app.json under "plugins":  "./plugins/withResqBackground"
 */
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

const BACKGROUND_PERMISSIONS = [
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.WAKE_LOCK',
  'android.permission.POST_NOTIFICATIONS',
  // Lets RESQ send the SOS SMS from the user's own SIM (their airtime, works
  // offline) instead of always spending the server's SMS credit. See
  // modules/resq-direct-sms and src/services/directSmsService.ts.
  'android.permission.SEND_SMS',
];

/** @type {import('expo/config-plugins').ConfigPlugin} */
const withResqBackground = (config) => {
  // Merge our permissions in without clobbering any already declared in
  // app.json's android.permissions list.
  config = AndroidConfig.Permissions.withPermissions(config, BACKGROUND_PERMISSIONS);

  // Make sure the manifest advertises the microphone foreground-service type
  // on the <application> level tools, so a service that declares
  // android:foregroundServiceType="microphone" is accepted on Android 14+.
  config = withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    // Nothing else to inject here yet — the service element is contributed by
    // the wake-word engine's own plugin. This block is the hook for adding a
    // custom <service android:foregroundServiceType="microphone"> later.
    void app;
    return cfg;
  });

  return config;
};

module.exports = withResqBackground;
