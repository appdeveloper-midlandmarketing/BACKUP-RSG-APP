import { createNavigationContainerRef } from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef<any>();

export function navigateFromRoot(name: string, params?: Record<string, any>): boolean {
  if (!navigationRef.isReady()) {
    return false;
  }
  try {
    navigationRef.navigate(name, params);
    return true;
  } catch {
    return false;
  }
}
