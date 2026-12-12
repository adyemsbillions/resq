// @ts-check
/**
 * Ship native code for real phones only.
 *
 * By default the APK carried native libraries for four CPU types, two of them
 * (x86, x86_64) used only by emulators. With Vosk's speech library on top,
 * that pushed the APK to ~193 MB. Every real Android phone in Nigeria runs
 * ARM, so we keep armeabi-v7a (older / budget 32-bit phones) and arm64-v8a
 * (everything modern) — still one APK that installs everywhere.
 *
 *  - reactNativeArchitectures: React Native only compiles its C++ for these
 *    (also makes builds faster).
 *  - ndk.abiFilters: strips every other ABI from prebuilt libraries too
 *    (Vosk, JNA, …), which reactNativeArchitectures alone doesn't touch.
 */
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

const ABIS = ['armeabi-v7a', 'arm64-v8a'];

/** @type {import('expo/config-plugins').ConfigPlugin} */
module.exports = (config) => {
  config = withGradleProperties(config, (cfg) => {
    cfg.modResults = cfg.modResults.filter(
      (item) => !(item.type === 'property' && item.key === 'reactNativeArchitectures'),
    );
    cfg.modResults.push({ type: 'property', key: 'reactNativeArchitectures', value: ABIS.join(',') });
    return cfg;
  });

  config = withAppBuildGradle(config, (cfg) => {
    const marker = '// resq: arm-only abiFilters';
    if (!cfg.modResults.contents.includes(marker)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /defaultConfig\s*\{/,
        (match) => `${match}\n        ${marker}\n        ndk { abiFilters ${ABIS.map((a) => `'${a}'`).join(', ')} }`,
      );
    }
    return cfg;
  });

  return config;
};
