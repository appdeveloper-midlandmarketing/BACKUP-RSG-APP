import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

interface NativeSosPowerShortcutInterface {
  startListening: (threshold: number, windowMs: number) => Promise<boolean>;
  stopListening: () => Promise<void>;
  setVolumeHoldConfig?: (enabled: boolean, holdDurationMs: number) => Promise<boolean>;
  isAccessibilityServiceEnabled?: () => Promise<boolean>;
  openAccessibilitySettings?: () => Promise<boolean>;
  canDrawOverlays?: () => Promise<boolean>;
  openOverlaySettings?: () => Promise<boolean>;
  isIgnoringBatteryOptimizations?: () => Promise<boolean>;
  openBatteryOptimizationSettings?: () => Promise<boolean>;
}

const NativeModule: NativeSosPowerShortcutInterface | undefined =
  NativeModules.SosPowerShortcutModule;

const TRIPLE_POWER_PRESS_EVENT = 'onTriplePowerPress';
const VOLUME_HOLD_SOS_EVENT = 'onVolumeHoldSos';

export function isNativeModuleAvailable(): boolean {
  return (
    Platform.OS === 'android' &&
    Boolean(NativeModule?.setVolumeHoldConfig || NativeModule?.startListening)
  );
}

export async function setNativeVolumeHoldConfig(
  enabled: boolean,
  holdDurationMs: number
): Promise<boolean> {
  if (!isNativeModuleAvailable() || !NativeModule?.setVolumeHoldConfig) {
    return false;
  }
  try {
    return await NativeModule.setVolumeHoldConfig(enabled, holdDurationMs);
  } catch {
    return false;
  }
}

export async function isAccessibilityServiceEnabled(): Promise<boolean> {
  if (!isNativeModuleAvailable() || !NativeModule?.isAccessibilityServiceEnabled) {
    return false;
  }
  try {
    return await NativeModule.isAccessibilityServiceEnabled();
  } catch {
    return false;
  }
}

export async function openAccessibilitySettingsNative(): Promise<boolean> {
  if (!isNativeModuleAvailable() || !NativeModule?.openAccessibilitySettings) {
    return false;
  }
  try {
    return await NativeModule.openAccessibilitySettings();
  } catch {
    return false;
  }
}

export async function canDrawOverlaysNative(): Promise<boolean> {
  if (!isNativeModuleAvailable() || !NativeModule?.canDrawOverlays) {
    return false;
  }
  try {
    return await NativeModule.canDrawOverlays();
  } catch {
    return false;
  }
}

export async function openOverlaySettingsNative(): Promise<boolean> {
  if (!isNativeModuleAvailable() || !NativeModule?.openOverlaySettings) {
    return false;
  }
  try {
    return await NativeModule.openOverlaySettings();
  } catch {
    return false;
  }
}

export async function isIgnoringBatteryOptimizationsNative(): Promise<boolean> {
  if (!isNativeModuleAvailable() || !NativeModule?.isIgnoringBatteryOptimizations) {
    return false;
  }
  try {
    return await NativeModule.isIgnoringBatteryOptimizations();
  } catch {
    return false;
  }
}

export async function openBatteryOptimizationSettingsNative(): Promise<boolean> {
  if (!isNativeModuleAvailable() || !NativeModule?.openBatteryOptimizationSettings) {
    return false;
  }
  try {
    return await NativeModule.openBatteryOptimizationSettings();
  } catch {
    return false;
  }
}

export async function startNativePowerButtonListener(
  threshold: number,
  windowMs: number
): Promise<boolean> {
  if (!isNativeModuleAvailable() || !NativeModule) {
    return false;
  }
  try {
    return await NativeModule.startListening(threshold, windowMs);
  } catch {
    return false;
  }
}

export async function stopNativePowerButtonListener(): Promise<void> {
  if (!isNativeModuleAvailable() || !NativeModule) {
    return;
  }
  try {
    await NativeModule.stopListening();
  } catch {
    // Ignore stop errors
  }
}

export function subscribeNativeVolumeHoldSos(onTrigger: () => void): () => void {
  if (!isNativeModuleAvailable() || !NativeModule) {
    return () => {};
  }
  const emitter = new NativeEventEmitter(NativeModule as any);
  const sub = emitter.addListener(VOLUME_HOLD_SOS_EVENT, () => {
    onTrigger();
  });
  return () => {
    sub.remove();
  };
}

export function subscribeNativeTriplePowerPress(
  onTrigger: () => void
): () => void {
  if (!isNativeModuleAvailable() || !NativeModule) {
    return () => {};
  }
  const emitter = new NativeEventEmitter(NativeModule as any);
  const sub = emitter.addListener(TRIPLE_POWER_PRESS_EVENT, () => {
    onTrigger();
  });
  return () => {
    sub.remove();
  };
}
