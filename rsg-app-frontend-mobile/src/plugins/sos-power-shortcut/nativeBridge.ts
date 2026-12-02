import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

interface NativeSosPowerShortcutInterface {
  startListening: (threshold: number, windowMs: number) => Promise<boolean>;
  stopListening: () => Promise<void>;
}

const NativeModule: NativeSosPowerShortcutInterface | undefined =
  NativeModules.SosPowerShortcutModule;

const TRIPLE_POWER_PRESS_EVENT = 'onTriplePowerPress';

export function isNativeModuleAvailable(): boolean {
  return Platform.OS === 'android' && Boolean(NativeModule?.startListening);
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
