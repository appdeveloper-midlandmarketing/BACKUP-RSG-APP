import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { DEFAULT_SOS_SHORTCUT_SETTINGS, SosShortcutSettings } from './types';

const SETTINGS_KEY = 'rsg_sos_power_shortcut_settings_v1';
const memoryStore = new Map<string, string>();

type SettingsListener = (settings: SosShortcutSettings) => void;
const listeners = new Set<SettingsListener>();

async function setItem(key: string, value: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
        return;
      }
      memoryStore.set(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch {
    memoryStore.set(key, value);
  }
}

async function getItem(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
      return memoryStore.get(key) || null;
    }
    return await SecureStore.getItemAsync(key);
  } catch {
    return memoryStore.get(key) || null;
  }
}

export const sosShortcutStorage = {
  async getSettings(): Promise<SosShortcutSettings> {
    const raw = await getItem(SETTINGS_KEY);
    if (!raw) {
      return { ...DEFAULT_SOS_SHORTCUT_SETTINGS };
    }
    try {
      const parsed = JSON.parse(raw) as Partial<SosShortcutSettings>;
      return {
        ...DEFAULT_SOS_SHORTCUT_SETTINGS,
        ...parsed,
      };
    } catch {
      return { ...DEFAULT_SOS_SHORTCUT_SETTINGS };
    }
  },

  async saveSettings(next: SosShortcutSettings): Promise<SosShortcutSettings> {
    await setItem(SETTINGS_KEY, JSON.stringify(next));
    listeners.forEach((cb) => {
      try {
        cb(next);
      } catch {
        // Ignore subscriber errors
      }
    });
    return next;
  },

  async updateSettings(
    patch: Partial<SosShortcutSettings>
  ): Promise<SosShortcutSettings> {
    const current = await this.getSettings();
    const merged: SosShortcutSettings = { ...current, ...patch };
    return this.saveSettings(merged);
  },

  subscribe(listener: SettingsListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
