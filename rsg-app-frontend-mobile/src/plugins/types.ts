import React from 'react';

export interface MobilePluginScreen {
  name: string;
  component: React.ComponentType<any>;
  options?: any;
}

export interface MobilePluginTab {
  name: string;
  component: React.ComponentType<any>;
  label: string;
  iconName?: string;
  accessibilityLabel?: string;
}

export interface MobilePluginButton {
  id: string;
  title: string;
  subtitle?: string;
  iconName?: string;
  screenName?: string;
  onPress?: (navigation: any) => void;
}

export type PluginHomeSpot = 'top' | 'middle' | 'bottom' | number;

export interface MobilePlugin {
  name: string;
  enabled: boolean;
  screens?: MobilePluginScreen[];
  tabs?: MobilePluginTab[];
  buttons?: MobilePluginButton[];
  homeWidget?: React.ComponentType<any>;
  homeSpot?: PluginHomeSpot;
  homeOrder?: number;
  profileQuickCard?: React.ComponentType<any>;
  rootOverlay?: React.ComponentType<any>;
  onAttendanceEvent?: () => void;
}
