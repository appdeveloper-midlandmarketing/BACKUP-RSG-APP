import type { MobilePlugin } from '../types';
import { TutorialOverlay } from './TutorialOverlay';
import { TutorialHomeCard } from './TutorialHomeCard';

export const appTutorialPlugin: MobilePlugin = {
  name: 'app-tutorial',
  enabled: true,
  rootOverlay: TutorialOverlay,
  homeWidget: TutorialHomeCard,
  homeOrder: 95,
};

export default appTutorialPlugin;
