import type { MobilePlugin } from '../types';
import { GpsMockBlockOverlay } from './GpsMockBlockOverlay';

export { GpsMockBlockOverlay } from './GpsMockBlockOverlay';
export { gpsSecurityService } from './gpsSecurityService';
export type { MockCheckReason, MockLocationCheckResult } from './gpsSecurityService';

export const gpsSecurityPlugin: MobilePlugin = {
  name: 'gps-security',
  enabled: true,
  appOverlay: GpsMockBlockOverlay,
};

export default gpsSecurityPlugin;
