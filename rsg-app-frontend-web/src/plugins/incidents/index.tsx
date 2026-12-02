import React from 'react';
import { FileText } from 'lucide-react';
import type { WebPlugin } from '../types';
import { IncidentsPage } from './pages/IncidentsPage';
import { IncidentDetailPage } from './pages/IncidentDetailPage';
import { IncidentCategoriesPage } from './pages/IncidentCategoriesPage';

export const incidentsPlugin: WebPlugin = {
  name: 'incidents',
  enabled: true,
  navItem: {
    key: 'incidents',
    to: '/incidents',
    label: 'Incidents',
    icon: <FileText size={20} />,
  },
  routes: [
    {
      path: 'incidents',
      element: <IncidentsPage />,
    },
    {
      path: 'incidents/categories',
      element: <IncidentCategoriesPage />,
    },
    {
      path: 'incidents/:id',
      element: <IncidentDetailPage />,
    },
  ],
};

export default incidentsPlugin;
export type * from './types';
export * from './api';
