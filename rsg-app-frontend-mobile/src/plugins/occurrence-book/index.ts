import type { MobilePlugin } from '../types';
import { OccurrenceBookScreen } from './OccurrenceBookScreen';
import { HandoverHomeCard } from './HandoverHomeCard';

export const occurrenceBookPlugin: MobilePlugin = {
  name: 'occurrence-book',
  enabled: true,
  screens: [
    {
      name: 'OccurrenceBook',
      component: OccurrenceBookScreen,
      options: { headerShown: false },
    },
  ],
  buttons: [
    {
      id: 'occurrence-book',
      title: 'Occurrence Book',
      subtitle: 'Daily site event log & shift handovers',
      iconName: 'book-open-page-variant',
      screenName: 'OccurrenceBook',
    },
  ],
  homeWidget: HandoverHomeCard,
  homeSpot: 'middle',
  homeOrder: 25,
};

export default occurrenceBookPlugin;
export * from './types';
export * from './api';
export * from './storage';
export * from './syncManager';
export * from './OccurrenceBookScreen';
export * from './CreateEntryModal';
export * from './OccurrenceDetailModal';
export * from './CorrectionModal';
export * from './CreateHandoverModal';
export * from './HandoverDetailModal';
export * from './PendingUploadsModal';
export * from './HandoverHomeCard';
