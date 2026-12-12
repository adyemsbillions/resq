// @ts-check
/**
 * Disguise mode: lets RESQ appear on the home screen as "Calculator".
 *
 * Someone controlling or checking a victim's phone (domestic abuse is the
 * main case) must not be able to spot a safety app. Android supports changing
 * an app's launcher icon and name through <activity-alias> entries, switched
 * at runtime with PackageManager.setComponentEnabledSetting — the standard,
 * Play-allowed way apps offer alternate icons.
 *
 * This plugin:
 *  - moves the LAUNCHER intent filter off MainActivity onto two aliases:
 *      .LauncherDefault     — RESQ icon + name (enabled)
 *      .LauncherCalculator  — calculator icon + "Calculator" (disabled)
 *  - adds the calculator icon as vector drawables (adaptive on Android 8+).
 *
 * The switch itself lives in modules/resq-listener-service (setDisguise), and
 * the in-app calculator screen in src/components/DisguiseCalculator.tsx.
 */
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const ALIASES = [
  { name: '.LauncherDefault', enabled: 'true', icon: '@mipmap/ic_launcher', roundIcon: '@mipmap/ic_launcher_round', label: '@string/app_name' },
  { name: '.LauncherCalculator', enabled: 'false', icon: '@drawable/ic_calculator', roundIcon: '@drawable/ic_calculator', label: 'Calculator' },
];

// A plain calculator glyph — white body, dark keypad — that reads as a stock
// utility app on any launcher.
const FOREGROUND = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
  <path android:fillColor="#FFFFFF" android:pathData="M36,28h36a4,4 0 0 1 4,4v44a4,4 0 0 1 -4,4h-36a4,4 0 0 1 -4,-4v-44a4,4 0 0 1 4,-4z"/>
  <path android:fillColor="#3C4043" android:pathData="M39,33h30v10h-30z"/>
  <path android:fillColor="#3C4043" android:pathData="M39,48h7v6h-7zM50.5,48h7v6h-7zM62,48h7v6h-7zM39,58h7v6h-7zM50.5,58h7v6h-7zM39,68h7v6h-7zM50.5,68h7v6h-7z"/>
  <path android:fillColor="#F29900" android:pathData="M62,58h7v16h-7z"/>
</vector>
`;

const ADAPTIVE = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/ic_calculator_background"/>
  <foreground android:drawable="@drawable/ic_calculator_foreground"/>
</adaptive-icon>
`;

// Pre-Android 8 launchers: the glyph on a rounded grey square.
const LEGACY = `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item>
    <shape android:shape="rectangle">
      <solid android:color="#5F6368"/>
      <corners android:radius="12dp"/>
    </shape>
  </item>
  <item android:drawable="@drawable/ic_calculator_foreground"/>
</layer-list>
`;

const COLORS = `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <color name="ic_calculator_background">#5F6368</color>
</resources>
`;

/** @type {import('expo/config-plugins').ConfigPlugin} */
const withDisguiseManifest = (config) =>
  withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (!app) return cfg;
    const main = (app.activity ?? []).find((a) => a.$['android:name'] === '.MainActivity');
    if (!main) return cfg;

    // Take MAIN/LAUNCHER off the activity itself (keep its other filters, e.g.
    // the resq:// deep link) — the aliases provide the launcher entries.
    const isLauncher = (f) =>
      (f.action ?? []).some((a) => a.$['android:name'] === 'android.intent.action.MAIN') &&
      (f.category ?? []).some((c) => c.$['android:name'] === 'android.intent.category.LAUNCHER');
    main['intent-filter'] = (main['intent-filter'] ?? []).filter((f) => !isLauncher(f));

    // Idempotent: replace any aliases from a previous run.
    const names = new Set(ALIASES.map((a) => a.name));
    app['activity-alias'] = (app['activity-alias'] ?? []).filter((a) => !names.has(a.$['android:name']));
    for (const alias of ALIASES) {
      app['activity-alias'].push({
        $: {
          'android:name': alias.name,
          'android:targetActivity': '.MainActivity',
          'android:enabled': alias.enabled,
          'android:exported': 'true',
          'android:icon': alias.icon,
          'android:roundIcon': alias.roundIcon,
          'android:label': alias.label,
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
            category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
          },
        ],
      });
    }
    return cfg;
  });

/** @type {import('expo/config-plugins').ConfigPlugin} */
const withDisguiseResources = (config) =>
  withDangerousMod(config, [
    'android',
    async (cfg) => {
      const res = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
      const write = (dir, file, contents) => {
        fs.mkdirSync(path.join(res, dir), { recursive: true });
        fs.writeFileSync(path.join(res, dir, file), contents);
      };
      write('drawable', 'ic_calculator_foreground.xml', FOREGROUND);
      write('drawable', 'ic_calculator.xml', LEGACY);
      write('drawable-anydpi-v26', 'ic_calculator.xml', ADAPTIVE);
      write('values', 'ic_calculator_colors.xml', COLORS);
      return cfg;
    },
  ]);

/** @type {import('expo/config-plugins').ConfigPlugin} */
module.exports = (config) => withDisguiseResources(withDisguiseManifest(config));
