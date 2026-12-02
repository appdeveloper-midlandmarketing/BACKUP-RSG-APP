import { MobilePlugin } from '../types';
import { WelfareBannerOverlay } from './WelfareBannerOverlay';

export const welfareCheckPlugin: MobilePlugin = {
  name: 'welfare-check',
  enabled: true,
  rootOverlay: WelfareBannerOverlay,
};

export * from './types';
export * from './api';
export * from './storage';
export * from './useWelfareCheck';
export * from './WelfareCountdownBadge';
export * from './WelfareBannerOverlay';
export * from './WelfareHomeCard';
export * from './WelfareFullScreenModal';
