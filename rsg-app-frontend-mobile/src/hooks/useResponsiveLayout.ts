import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export interface ResponsiveLayout {
  width: number;
  height: number;
  /** True when the device is unfolded (e.g. Pixel Fold, Galaxy Z Fold inner display) or a compact tablet (>= 600dp). */
  isUnfolded: boolean;
  /** True on large tablets / wide landscape (>= 840dp). */
  isWide: boolean;
  /** Horizontal outer padding for screen content. */
  horizontalPadding: number;
  /** Gap between left and right panes in split-view mode. */
  paneGap: number;
  /** Maximum width for centered single-column content on unfolded screens. */
  maxContentWidth: number;
  /** Maximum width for the floating bottom tab bar on unfolded screens. */
  tabBarMaxWidth: number;
  /** Bottom padding for scroll containers so content never peeks or gets hidden under the floating tab bar. */
  bottomTabClearance: number;
}

export const FOLDABLE_BREAKPOINT = 600;
export const WIDE_BREAKPOINT = 840;

/**
 * Provides live, fold/unfold-reactive layout metrics for RSG Guard Terminal.
 * Automatically updates when the user folds, unfolds, or rotates the device.
 */
export function useResponsiveLayout(): ResponsiveLayout {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const isUnfolded = width >= FOLDABLE_BREAKPOINT;
  const isWide = width >= WIDE_BREAKPOINT;

  return {
    width,
    height,
    isUnfolded,
    isWide,
    horizontalPadding: isUnfolded ? 24 : 16,
    paneGap: isUnfolded ? 20 : 0,
    maxContentWidth: 680,
    tabBarMaxWidth: 520,
    bottomTabClearance: Math.max(insets.bottom, 12) + 104,
  };
}
