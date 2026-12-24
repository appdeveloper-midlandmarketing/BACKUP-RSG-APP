import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Mask, Rect } from 'react-native-svg';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { navigationRef } from '../../navigation/navigationRef';
import { theme } from '../../theme';
import { PAGE_TUTORIALS, resolvePageTutorialKey } from './tutorialSteps';
import { subscribeTutorialReplay, tutorialStorage } from './storage';
import type { TutorialTargetPoint } from './types';

interface SpotlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

const BUBBLE_WIDTH = 248;
const ARROW_SIZE = 9;

export const TutorialOverlay: React.FC = () => {
  const { user, isAuthenticated, isLocked, needsPinSetup } = useAuth();
  const windowDims = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { horizontalPadding, isUnfolded, tabBarMaxWidth } = useResponsiveLayout();

  const [containerSize, setContainerSize] = useState({
    width: windowDims.width,
    height: windowDims.height,
  });

  const [visible, setVisible] = useState(false);
  const [activePageKey, setActivePageKey] = useState<string>('Home');
  const [stepIndex, setStepIndex] = useState(0);

  const lastCheckedRouteRef = useRef<string | null>(null);

  const width = containerSize.width || windowDims.width;
  const height = containerSize.height || windowDims.height;

  const triggerForRouteIfFirstTime = useCallback(
    (routeName?: string) => {
      if (!isAuthenticated || isLocked || needsPinSetup || !user?.id) return;
      const pageKey = resolvePageTutorialKey(routeName);
      if (!pageKey || !PAGE_TUTORIALS[pageKey]) return;

      let cancelled = false;
      tutorialStorage.hasCompletedPage(user.id, pageKey).then((done) => {
        if (cancelled || done) return;
        setActivePageKey(pageKey);
        setStepIndex(0);
        setVisible(true);
      });

      return () => {
        cancelled = true;
      };
    },
    [isAuthenticated, isLocked, needsPinSetup, user?.id]
  );

  // Auto-start per-page tutorial on first visit to any screen
  useEffect(() => {
    if (!isAuthenticated || isLocked || needsPinSetup || !user?.id) {
      setVisible(false);
      lastCheckedRouteRef.current = null;
      return;
    }

    let cleanupCheck: (() => void) | undefined;

    const handleRouteCheck = () => {
      if (!navigationRef.isReady()) return;
      const routeName = navigationRef.getCurrentRoute()?.name;
      if (!routeName || routeName === lastCheckedRouteRef.current) return;
      lastCheckedRouteRef.current = routeName;
      if (cleanupCheck) cleanupCheck();
      cleanupCheck = triggerForRouteIfFirstTime(routeName);
    };

    const initialTimer = setTimeout(handleRouteCheck, 500);
    const unsubscribe = navigationRef.addListener('state', () => {
      setTimeout(handleRouteCheck, 250);
    });

    return () => {
      clearTimeout(initialTimer);
      if (cleanupCheck) cleanupCheck();
      unsubscribe();
    };
  }, [isAuthenticated, isLocked, needsPinSetup, user?.id, triggerForRouteIfFirstTime]);

  // Manual replay from TutorialHomeCard
  useEffect(() => {
    return subscribeTutorialReplay((requestedPageKey) => {
      const currentRoute = navigationRef.isReady()
        ? navigationRef.getCurrentRoute()?.name
        : 'Home';
      const resolved =
        requestedPageKey && PAGE_TUTORIALS[requestedPageKey]
          ? requestedPageKey
          : resolvePageTutorialKey(currentRoute) || 'Home';

      setActivePageKey(resolved);
      setStepIndex(0);
      setVisible(true);
    });
  }, []);

  const finishTutorial = useCallback(async () => {
    setVisible(false);
    if (user?.id && activePageKey) {
      await tutorialStorage.markPageCompleted(user.id, activePageKey);
    }
  }, [user?.id, activePageKey]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      finishTutorial();
      return true;
    });
    return () => sub.remove();
  }, [visible, finishTutorial]);

  const pageTutorial = PAGE_TUTORIALS[activePageKey] || PAGE_TUTORIALS.Home;
  const steps = pageTutorial.steps;
  const currentStep = steps[stepIndex] || steps[0];

  const handleNext = useCallback(() => {
    if (stepIndex < steps.length - 1) {
      setStepIndex((prev) => prev + 1);
    } else {
      finishTutorial();
    }
  }, [stepIndex, steps.length, finishTutorial]);

  // Exact cutout rectangle for each target button/control
  const spotlight = useMemo<SpotlightRect | null>(() => {
    const t: TutorialTargetPoint = currentStep.target;
    if (t === 'center') return null;

    const bottomInset = Math.max(insets.bottom, 12);
    const topBase = insets.top;
    const contentWidth = Math.min(width - 16, width - (horizontalPadding - 4) * 2);
    const contentLeft = Math.max(8, horizontalPadding - 4);
    const effectiveTabWidth = isUnfolded ? Math.min(width - 28, tabBarMaxWidth) : width - 28;
    const tabLeft = (width - effectiveTabWidth) / 2;

    switch (t) {
      // Home Screen
      case 'home_qr_btn':
        return { x: width - horizontalPadding - 96, y: topBase + 14, width: 44, height: 44, radius: 22 };
      case 'home_profile_btn':
        return { x: width - horizontalPadding - 44, y: topBase + 14, width: 44, height: 44, radius: 22 };
      case 'home_date_strip':
        return { x: contentLeft, y: topBase + 84, width: contentWidth, height: 70, radius: 14 };
      case 'home_break_btn':
        return {
          x: contentLeft,
          y: topBase + 368,
          width: Math.round(contentWidth * 0.485),
          height: 96,
          radius: 14,
        };
      case 'home_total_days_btn':
        return {
          x: contentLeft + Math.round(contentWidth * 0.515),
          y: topBase + 368,
          width: Math.round(contentWidth * 0.485),
          height: 96,
          radius: 14,
        };
      case 'home_swipe_btn':
        return {
          x: contentLeft,
          y: topBase + 478,
          width: contentWidth,
          height: 62,
          radius: 31,
        };
      case 'home_refresh_gps_btn':
        return {
          x: width - horizontalPadding - 62,
          y: topBase + 650,
          width: 40,
          height: 40,
          radius: 20,
        };
      case 'sos_btn':
        return {
          x: width / 2 - 36,
          y: height - bottomInset - 86,
          width: 72,
          height: 72,
          radius: 36,
        };
      case 'bottom_tabs_bar':
        return {
          x: tabLeft,
          y: height - bottomInset - 66,
          width: effectiveTabWidth,
          height: 66,
          radius: 33,
        };

      // Calendar Screen (Header variant="profile" ends at topBase + 56)
      case 'cal_overtime_btn':
        return { x: width - horizontalPadding - 196, y: topBase + 62, width: 90, height: 34, radius: 10 };
      case 'cal_leaves_btn':
        return { x: width - horizontalPadding - 98, y: topBase + 62, width: 98, height: 34, radius: 10 };
      case 'cal_month_arrows':
        return { x: contentLeft + 6, y: topBase + 120, width: contentWidth - 12, height: 38, radius: 12 };
      case 'cal_grid':
        return { x: contentLeft, y: topBase + 162, width: contentWidth, height: 245, radius: 14 };

      // Shift Rota Screen (Header variant="profile" ends at topBase + 56)
      case 'rota_tabs':
        return { x: contentLeft, y: topBase + 62, width: contentWidth, height: 40, radius: 12 };
      case 'rota_insights_btn':
        return { x: contentLeft, y: topBase + 112, width: contentWidth, height: 52, radius: 12 };

      // Occurrence Book (Logs) Screen (Header variant="profile" ends at topBase + 56)
      case 'dob_tabs':
        return { x: contentLeft, y: topBase + 64, width: contentWidth, height: 44, radius: 12 };
      case 'dob_add_entry_btn':
        return { x: width - horizontalPadding - 106, y: topBase + 118, width: 106, height: 42, radius: 10 };
      case 'dob_search_filter':
        return { x: contentLeft, y: topBase + 118, width: contentWidth - 114, height: 42, radius: 10 };

      // QR Patrol Screen (Header variant="default" ends at topBase + 55)
      case 'patrol_camera':
        return { x: contentLeft, y: topBase + 70, width: contentWidth, height: 230, radius: 16 };
      case 'patrol_manual_entry':
        return { x: contentLeft, y: topBase + 314, width: contentWidth, height: 52, radius: 12 };

      // Settings / More Screen (Header variant="profile" ends at topBase + 56)
      case 'more_profile_card':
        return { x: contentLeft, y: topBase + 68, width: contentWidth, height: 205, radius: 16 };
      case 'more_mypay_card':
        return { x: contentLeft, y: topBase + 286, width: Math.round(contentWidth * 0.485), height: 94, radius: 14 };
      case 'more_menu_list':
        return { x: contentLeft, y: topBase + 420, width: contentWidth, height: 195, radius: 16 };

      // Leaves Screen (Header variant="default" ends at topBase + 55)
      case 'leaves_apply_btn':
        return { x: width - horizontalPadding - 98, y: topBase + 82, width: 86, height: 36, radius: 12 };
      case 'leaves_filters':
        return { x: contentLeft, y: topBase + 216, width: contentWidth, height: 40, radius: 12 };
      case 'leaves_permissions':
        return { x: contentLeft, y: topBase + 360, width: contentWidth, height: 100, radius: 14 };

      // Overtime Details / Generic
      case 'ot_list':
        return { x: contentLeft, y: topBase + 78, width: contentWidth, height: 170, radius: 16 };
      case 'top_action':
        return { x: contentLeft, y: topBase + 70, width: contentWidth, height: 64, radius: 14 };
      case 'main_area':
        return { x: contentLeft, y: topBase + 80, width: contentWidth, height: 170, radius: 16 };
      default:
        return null;
    }
  }, [
    currentStep.target,
    width,
    height,
    insets.top,
    insets.bottom,
    horizontalPadding,
    isUnfolded,
    tabBarMaxWidth,
  ]);

  // Compute speech-bubble position + triangle pointer offset
  const bubbleLayout = useMemo(() => {
    const bottomInset = Math.max(insets.bottom, 12);
    const bubbleW = Math.min(BUBBLE_WIDTH, width - 32);

    if (!spotlight) {
      return {
        left: (width - bubbleW) / 2,
        top: height * 0.38,
        width: bubbleW,
        arrowDirection: null as 'up' | 'down' | null,
        arrowLeft: bubbleW / 2 - ARROW_SIZE,
      };
    }

    const targetCenterX = spotlight.x + spotlight.width / 2;
    const targetBottom = spotlight.y + spotlight.height;
    const placeBelow = spotlight.y + spotlight.height / 2 < height * 0.56;

    const left = Math.max(
      14,
      Math.min(width - bubbleW - 14, targetCenterX - bubbleW / 2)
    );

    const arrowLeft = Math.max(
      18,
      Math.min(bubbleW - 18 - ARROW_SIZE * 2, targetCenterX - left - ARROW_SIZE)
    );

    if (placeBelow) {
      return {
        left,
        top: targetBottom + 12,
        width: bubbleW,
        arrowDirection: 'up' as const,
        arrowLeft,
      };
    }

    // Place above spotlight
    const estimatedBubbleH = 132;
    return {
      left,
      top: Math.max(insets.top + 16, spotlight.y - estimatedBubbleH - 14),
      bottom: height - spotlight.y + 12,
      width: bubbleW,
      arrowDirection: 'down' as const,
      arrowLeft,
      maxTop: Math.max(insets.top + 16, height - bottomInset - 220),
    };
  }, [spotlight, width, height, insets.top, insets.bottom]);

  const isLast = stepIndex === steps.length - 1;
  const bottomInset = Math.max(insets.bottom, 12);

  return (
    <View
      pointerEvents={visible ? 'auto' : 'none'}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (w > 0 && h > 0 && (w !== containerSize.width || h !== containerSize.height)) {
          setContainerSize({ width: w, height: h });
        }
      }}
      style={styles.rootContainer}
    >
      {visible && (
        <View style={styles.overlayLayer}>
          {/* Dimmed Backdrop with Clean Cutout & Dashed White Border */}
          <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <Mask id="rsg-tutorial-cutout">
                <Rect x={0} y={0} width={width} height={height} fill={theme.colors.surface} />
                {spotlight && (
                  <Rect
                    x={spotlight.x}
                    y={spotlight.y}
                    width={spotlight.width}
                    height={spotlight.height}
                    rx={spotlight.radius}
                    ry={spotlight.radius}
                    fill={theme.colors.ink}
                  />
                )}
              </Mask>
            </Defs>
            <Rect
              x={0}
              y={0}
              width={width}
              height={height}
              fill={theme.colors.overlayHeavy}
              mask="url(#rsg-tutorial-cutout)"
            />
            {spotlight && (
              <Rect
                x={spotlight.x}
                y={spotlight.y}
                width={spotlight.width}
                height={spotlight.height}
                rx={spotlight.radius}
                ry={spotlight.radius}
                fill="none"
                stroke={theme.colors.surface}
                strokeWidth={1.6}
                strokeDasharray="5,4"
              />
            )}
          </Svg>

          {/* Tapping the spotlighted element also advances */}
          {spotlight && (
            <Pressable
              onPress={handleNext}
              accessibilityRole="button"
              accessibilityLabel={`${currentStep.title}. Tap to continue`}
              style={{
                position: 'absolute',
                left: spotlight.x,
                top: spotlight.y,
                width: spotlight.width,
                height: spotlight.height,
                borderRadius: spotlight.radius,
              }}
            />
          )}

          {/* Compact White Speech-Bubble Card with Triangle Pointer */}
          <View
            style={[
              styles.bubbleContainer,
              {
                left: bubbleLayout.left,
                width: bubbleLayout.width,
                ...(bubbleLayout.arrowDirection === 'down'
                  ? { bottom: (bubbleLayout as any).bottom }
                  : { top: bubbleLayout.top }),
              },
            ]}
          >
            {bubbleLayout.arrowDirection === 'up' && (
              <View
                style={[
                  styles.arrowUp,
                  { left: bubbleLayout.arrowLeft },
                ]}
              />
            )}

            <View style={styles.bubbleCard}>
              <Text style={styles.bubbleTitle}>{currentStep.title}</Text>
              <Text style={styles.bubbleDesc}>{currentStep.description}</Text>

              <View style={styles.bubbleFooter}>
                <Text style={styles.stepCounter}>
                  {stepIndex + 1}/{steps.length}
                </Text>

                <TouchableOpacity
                  onPress={handleNext}
                  activeOpacity={0.85}
                  style={styles.nextPill}
                  accessibilityRole="button"
                  accessibilityLabel={isLast ? 'OK' : 'Next'}
                >
                  <Text style={styles.nextPillText}>{isLast ? 'OK' : 'Next'}</Text>
                </TouchableOpacity>
              </View>
            </View>

            {bubbleLayout.arrowDirection === 'down' && (
              <View
                style={[
                  styles.arrowDown,
                  { left: bubbleLayout.arrowLeft },
                ]}
              />
            )}
          </View>

          {/* Floating Circular X Dismiss Button */}
          <TouchableOpacity
            onPress={finishTutorial}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Close tutorial"
            style={[
              styles.closeCircleBtn,
              { bottom: bottomInset + 82, right: 20 },
            ]}
          >
            <MaterialCommunityIcons
              name="close"
              size={22}
              color={theme.colors.surface}
            />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  rootContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    elevation: 9999,
  },
  overlayLayer: {
    flex: 1,
  },
  bubbleContainer: {
    position: 'absolute',
  },
  bubbleCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 14,
  },
  bubbleTitle: {
    color: theme.colors.text,
    fontSize: 13.5,
    fontWeight: '700',
    marginBottom: 4,
  },
  bubbleDesc: {
    color: theme.colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
  },
  bubbleFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepCounter: {
    color: theme.colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  nextPill: {
    backgroundColor: theme.colors.ink,
    paddingHorizontal: 18,
    paddingVertical: 7,
    borderRadius: 8,
  },
  nextPillText: {
    color: theme.colors.textOnInk,
    fontSize: 13,
    fontWeight: '700',
  },
  arrowUp: {
    width: 0,
    height: 0,
    marginLeft: 0,
    borderLeftWidth: ARROW_SIZE,
    borderRightWidth: ARROW_SIZE,
    borderBottomWidth: ARROW_SIZE,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: theme.colors.surface,
  },
  arrowDown: {
    width: 0,
    height: 0,
    borderLeftWidth: ARROW_SIZE,
    borderRightWidth: ARROW_SIZE,
    borderTopWidth: ARROW_SIZE,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: theme.colors.surface,
  },
  closeCircleBtn: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.overlayPill,
    borderWidth: 1.5,
    borderColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 14,
  },
});
