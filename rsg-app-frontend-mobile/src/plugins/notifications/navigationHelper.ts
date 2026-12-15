import { navigateFromRoot } from '../../navigation/navigationRef';
import type { NotificationCategory } from './types';

/**
 * Navigates to the screen corresponding to a notification's targetScreen/category.
 * Handover notifications open OccurrenceBook directly on the Handovers tab.
 */
export function navigateToNotificationTarget(params: {
  targetScreen?: string;
  category?: NotificationCategory;
  entityId?: string;
}): void {
  const { targetScreen, category, entityId } = params;
  const resolvedScreen =
    targetScreen ||
    (category === 'handover'
      ? 'OccurrenceBook'
      : category === 'shift'
      ? 'Rota'
      : category === 'leave'
      ? 'MyLeaves'
      : 'Home');

  if (resolvedScreen === 'OccurrenceBook') {
    navigateFromRoot('Main', {
      screen: 'OccurrenceBook',
      params: {
        initialTab: 'handovers',
        ...(entityId ? { handoverId: entityId } : {}),
      },
    });
    return;
  }

  if (resolvedScreen === 'Home' || resolvedScreen === 'Rota') {
    navigateFromRoot('Main', { screen: resolvedScreen });
    return;
  }

  if (!navigateFromRoot(resolvedScreen)) {
    navigateFromRoot('Main', { screen: 'Home' });
  }
}
