import { MobilePlugin } from '../types';

export const sosPlugin: MobilePlugin = {
  name: 'sos',
  enabled: true,
};

export default sosPlugin;
export * from './types';
export * from './api';
export * from './storage';
export * from './SosHomeCard';
export * from './SosFullScreenModal';
export * from './SosTriggerModal';
