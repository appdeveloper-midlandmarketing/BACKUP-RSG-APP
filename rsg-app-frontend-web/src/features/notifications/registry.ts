import type { NotificationSourceDefinition } from './types';

/**
 * Shared notification-source registry (mirrors the sidebar plugin registry).
 * Sources register themselves here so the NotificationBell stays decoupled
 * and new plugins can contribute notifications without editing the bell.
 */
const registeredSources: NotificationSourceDefinition[] = [];

export function registerNotificationSource(source: NotificationSourceDefinition): void {
  const existingIdx = registeredSources.findIndex((s) => s.id === source.id);
  if (existingIdx >= 0) {
    registeredSources[existingIdx] = source;
  } else {
    registeredSources.push(source);
  }
  registeredSources.sort((a, b) => a.order - b.order);
}

export function getRegisteredNotificationSources(): readonly NotificationSourceDefinition[] {
  return registeredSources;
}
