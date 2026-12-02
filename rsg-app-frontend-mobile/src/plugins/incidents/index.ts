import type { MobilePlugin } from '../types';
import { IncidentHomeWidget } from './IncidentHomeWidget';
import { ReportIncidentScreen } from './ReportIncidentScreen';
import { MyIncidentsScreen } from './MyIncidentsScreen';
import { IncidentDetailScreen } from './IncidentDetailScreen';
import { PendingUploadsScreen } from './PendingUploadsScreen';

export const incidentsPlugin: MobilePlugin = {
  name: 'incidents',
  enabled: true,
  homeSpot: 'bottom',
  homeOrder: 30,
  homeWidget: IncidentHomeWidget,
  screens: [
    {
      name: 'ReportIncident',
      component: ReportIncidentScreen,
      options: { headerShown: false },
    },
    {
      name: 'MyIncidents',
      component: MyIncidentsScreen,
      options: { headerShown: false },
    },
    {
      name: 'IncidentDetail',
      component: IncidentDetailScreen,
      options: { headerShown: false },
    },
    {
      name: 'PendingUploads',
      component: PendingUploadsScreen,
      options: { headerShown: false },
    },
  ],
  buttons: [
    {
      id: 'report-incident',
      title: 'Report Incident',
      subtitle: 'Log security breach, hazard or incident',
      iconName: 'file-document-edit-outline',
      screenName: 'ReportIncident',
    },
    {
      id: 'my-incidents',
      title: 'Incidents',
      subtitle: 'My incident reports & manager notes',
      iconName: 'clipboard-list-outline',
      screenName: 'MyIncidents',
    },
  ],
};

export default incidentsPlugin;
export type * from './types';
export * from './api';
export * from './storage';
export * from './IncidentHomeWidget';
export * from './ReportIncidentScreen';
export * from './MyIncidentsScreen';
export * from './IncidentDetailScreen';
export * from './PendingUploadsScreen';
export * from './syncManager';
