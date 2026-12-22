const {
  withAndroidManifest,
  withInfoPlist,
} = require('@expo/config-plugins');

/**
 * Expo Config Plugin for RSG 3x Power Button SOS Shortcut.
 * Configures Android & iOS permissions in native manifests during `expo prebuild` / EAS Build.
 */
function withSosPowerShortcut(config) {
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    if (!manifest['uses-permission']) {
      manifest['uses-permission'] = [];
    }

    const requiredPermissions = [
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
      'android.permission.WAKE_LOCK',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.VIBRATE',
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_BACKGROUND_LOCATION',
    ];

    const existing = new Set(
      manifest['uses-permission'].map((p) => p.$?.['android:name'])
    );

    for (const perm of requiredPermissions) {
      if (!existing.has(perm)) {
        manifest['uses-permission'].push({
          $: { 'android:name': perm },
        });
      }
    }

    const application = manifest.application?.[0];
    if (application) {
      if (!application.service) {
        application.service = [];
      }
      const hasService = application.service.some(
        (s) => s.$?.['android:name'] === '.SosPowerShortcutService'
      );
      if (!hasService) {
        application.service.push({
          $: {
            'android:name': '.SosPowerShortcutService',
            'android:exported': 'false',
            'android:foregroundServiceType': 'specialUse',
          },
          property: [
            {
              $: {
                'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
                'android:value': 'emergency_sos_power_shortcut',
              },
            },
          ],
        });
      }
      const hasAccessibilityService = application.service.some(
        (s) => s.$?.['android:name'] === '.SosVolumeHoldAccessibilityService'
      );
      if (!hasAccessibilityService) {
        application.service.push({
          $: {
            'android:name': '.SosVolumeHoldAccessibilityService',
            'android:permission': 'android.permission.BIND_ACCESSIBILITY_SERVICE',
            'android:exported': 'false',
          },
          'intent-filter': [
            {
              action: [
                {
                  $: { 'android:name': 'android.accessibilityservice.AccessibilityService' },
                },
              ],
            },
          ],
          'meta-data': [
            {
              $: {
                'android:name': 'android.accessibilityservice',
                'android:resource': '@xml/sos_accessibility_service_config',
              },
            },
          ],
        });
      }
    }

    return modConfig;
  });

  config = withInfoPlist(config, (modConfig) => {
    const plist = modConfig.modResults;
    if (!plist.NSLocationAlwaysAndWhenInUseUsageDescription) {
      plist.NSLocationAlwaysAndWhenInUseUsageDescription =
        'Location permission is required to attach your GPS coordinates when SOS is triggered via device shortcut.';
    }
    if (!plist.NSLocationWhenInUseUsageDescription) {
      plist.NSLocationWhenInUseUsageDescription =
        'Location permission is required to verify geofence boundaries and emergency SOS alerts.';
    }
    return modConfig;
  });

  return config;
}

module.exports = withSosPowerShortcut;
