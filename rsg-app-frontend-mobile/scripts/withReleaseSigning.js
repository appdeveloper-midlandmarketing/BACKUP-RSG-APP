const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('@expo/config-plugins');

/**
 * Copies rsg-release.keystore into android/app/ and configures
 * signingConfigs.release in app/build.gradle so every prebuild
 * produces APKs signed with the same permanent key (enabling in-place updates).
 */
module.exports = function withReleaseSigning(config) {
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const src = path.join(modConfig.modRequest.projectRoot, 'rsg-release.keystore');
      const dest = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'rsg-release.keystore');
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dest);
      }
      return modConfig;
    },
  ]);

  config = withAppBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes("storeFile file('rsg-release.keystore')")) {
      contents = contents.replace(
        /signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\}\s*\}/,
        `signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
        release {
            storeFile file('rsg-release.keystore')
            storePassword 'rsg123456'
            keyAlias 'rsg-key'
            keyPassword 'rsg123456'
        }
    }`,
      );
      contents = contents.replace(
        /(release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
        '$1signingConfig signingConfigs.release',
      );
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });

  return config;
};
