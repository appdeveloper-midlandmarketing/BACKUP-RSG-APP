import React from 'react';
import { BookOpen } from 'lucide-react';
import type { WebPlugin } from '../types';
import { OccurrenceBookPage } from './pages/OccurrenceBookPage';

export const occurrenceBookPlugin: WebPlugin = {
  name: 'occurrence-book',
  enabled: true,
  navItem: {
    key: 'occurrence-book',
    to: '/occurrence-book',
    label: 'Occurrence Book',
    icon: <BookOpen size={20} />,
  },
  routes: [
    {
      path: 'occurrence-book',
      element: <OccurrenceBookPage />,
    },
  ],
};

export default occurrenceBookPlugin;
export type * from './types';
export * from './api';
