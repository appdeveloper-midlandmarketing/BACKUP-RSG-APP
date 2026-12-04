import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  PanResponder,
  ActivityIndicator,
  LayoutChangeEvent,
  ViewStyle,
  Platform,
  AccessibilityActionEvent,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';

const TRACK_HEIGHT = theme.touchTargets.clockButton; // 64px large touch target
const TRACK_BORDER_WIDTH = 1;
const TRACK_PADDING = 5;
const THUMB_SIZE = TRACK_HEIGHT - TRACK_BORDER_WIDTH * 2 - TRACK_PADDING * 2; // 52px square-rounded thumb
const SWIPE_THRESHOLD_RATIO = 0.72;
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export interface SwipeButtonProps {
  title: string;
  loadingTitle?: string;
  onSwipeSuccess: () => void | Promise<void>;
  variant?: 'primary' | 'danger';
  disabled?: boolean;
  isLoading?: boolean;
  thumbIcon?: React.ReactNode;
  style?: ViewStyle;
  onSwipeStart?: () => void;
  onSwipeEnd?: () => void;
  resetKey?: string | number | boolean;
}

/**
 * Tactile horizontal swipe button modeled on the reference UI kit:
 * - White rounded-square thumb on the left with red/black arrow icon
 * - Red (#eb0505) track for Check In, Black (#111111) track for Clock Out
 */
export const SwipeButton: React.FC<SwipeButtonProps> = ({
  title,
  loadingTitle = 'PROCESSING...',
  onSwipeSuccess,
  variant = 'primary',
  disabled = false,
  isLoading = false,
  thumbIcon,
  style,
  onSwipeStart,
  onSwipeEnd,
  resetKey,
}) => {
  const [trackWidth, setTrackWidth] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);

  const panX = useRef(new Animated.Value(0)).current;
  const chevronPulse = useRef(new Animated.Value(0)).current;

  const trackWidthRef = useRef<number>(0);
  const maxSlideRef = useRef<number>(0);
  const isDisabledRef = useRef<boolean>(disabled || isLoading);
  const isLoadingRef = useRef<boolean>(isLoading);
  const isTriggeredRef = useRef<boolean>(false);
  const prevLoadingRef = useRef<boolean>(isLoading);
  const prevResetKeyRef = useRef<string | number | boolean | undefined>(resetKey);
  const onSwipeSuccessRef = useRef(onSwipeSuccess);
  const onSwipeStartRef = useRef(onSwipeStart);
  const onSwipeEndRef = useRef(onSwipeEnd);

  isDisabledRef.current = disabled || isLoading;
  isLoadingRef.current = isLoading;
  onSwipeSuccessRef.current = onSwipeSuccess;
  onSwipeStartRef.current = onSwipeStart;
  onSwipeEndRef.current = onSwipeEnd;

  const maxSlide = Math.max(0, trackWidth - TRACK_BORDER_WIDTH * 2 - TRACK_PADDING * 2 - THUMB_SIZE);

  const resetThumb = useCallback(() => {
    isTriggeredRef.current = false;
    setIsCompleted(false);
    Animated.spring(panX, {
      toValue: 0,
      tension: 120,
      friction: 14,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  }, [panX]);

  useEffect(() => {
    const wasLoading = prevLoadingRef.current;
    prevLoadingRef.current = isLoading;

    if (wasLoading && !isLoading) {
      resetThumb();
    } else if (isLoading && maxSlideRef.current > 0) {
      isTriggeredRef.current = true;
      setIsCompleted(true);
      panX.setValue(maxSlideRef.current);
    }
  }, [isLoading, panX, resetThumb]);

  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      if (!isLoading) {
        resetThumb();
      }
    }
  }, [resetKey, isLoading, resetThumb]);

  useEffect(() => {
    if (disabled) {
      setIsDragging(false);
      onSwipeEndRef.current?.();
      if (!isLoading) {
        resetThumb();
      }
    }
  }, [disabled, isLoading, resetThumb]);

  useEffect(() => {
    if (disabled || isLoading || isCompleted || isDragging) {
      chevronPulse.stopAnimation();
      chevronPulse.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(chevronPulse, {
          toValue: 1,
          duration: 1100,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(chevronPulse, {
          toValue: 0,
          duration: 700,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ])
    );
    loop.start();

    return () => {
      loop.stop();
    };
  }, [disabled, isLoading, isCompleted, isDragging, chevronPulse]);

  const triggerSwipe = useCallback(
    (max: number) => {
      isTriggeredRef.current = true;
      setIsCompleted(true);

      Animated.timing(panX, {
        toValue: max,
        duration: 120,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();

      Promise.resolve(onSwipeSuccessRef.current())
        .catch(() => {
          // Caller handles and surfaces errors via alerts/state
        })
        .finally(() => {
          if (!isLoadingRef.current) {
            resetThumb();
          }
        });
    },
    [panX, resetThumb]
  );

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () =>
        !isDisabledRef.current && !isTriggeredRef.current && maxSlideRef.current > 0,
      onStartShouldSetPanResponderCapture: () =>
        !isDisabledRef.current && !isTriggeredRef.current && maxSlideRef.current > 0,
      onMoveShouldSetPanResponder: (_, gs) =>
        !isDisabledRef.current &&
        !isTriggeredRef.current &&
        maxSlideRef.current > 0 &&
        Math.abs(gs.dx) > 2,
      onMoveShouldSetPanResponderCapture: (_, gs) =>
        !isDisabledRef.current &&
        !isTriggeredRef.current &&
        maxSlideRef.current > 0 &&
        Math.abs(gs.dx) > Math.abs(gs.dy),
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,

      onPanResponderGrant: () => {
        panX.stopAnimation();
        setIsDragging(true);
        onSwipeStartRef.current?.();
      },

      onPanResponderMove: (_, gs) => {
        if (isDisabledRef.current || isTriggeredRef.current) return;
        const clamped = Math.max(0, Math.min(gs.dx, maxSlideRef.current));
        panX.setValue(clamped);
      },

      onPanResponderRelease: (_, gs) => {
        setIsDragging(false);
        onSwipeEndRef.current?.();
        if (isDisabledRef.current || isTriggeredRef.current) return;

        const max = maxSlideRef.current;
        const clamped = Math.max(0, Math.min(gs.dx, max));
        if (max > 0 && clamped >= max * SWIPE_THRESHOLD_RATIO) {
          triggerSwipe(max);
        } else {
          resetThumb();
        }
      },

      onPanResponderTerminate: () => {
        setIsDragging(false);
        onSwipeEndRef.current?.();
        if (!isTriggeredRef.current) {
          resetThumb();
        }
      },
    })
  ).current;

  const handleLayout = (event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    if (width > 0 && width !== trackWidthRef.current) {
      const nextMax = Math.max(0, width - TRACK_BORDER_WIDTH * 2 - TRACK_PADDING * 2 - THUMB_SIZE);
      trackWidthRef.current = width;
      maxSlideRef.current = nextMax;
      setTrackWidth(width);

      if (isLoadingRef.current || isTriggeredRef.current) {
        panX.setValue(nextMax);
      }
    }
  };

  const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (
      event.nativeEvent.actionName === 'activate' &&
      !isDisabledRef.current &&
      !isTriggeredRef.current
    ) {
      triggerSwipe(maxSlideRef.current);
    }
  };

  const isPrimary = variant === 'primary';
  const isDisabledVisual = disabled && !isLoading;
  const safeMax = Math.max(1, maxSlide);
  const safeFadeEnd = Math.max(0.5, safeMax * 0.55);

  const labelOpacity = panX.interpolate({
    inputRange: [0, safeFadeEnd],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const fillTranslateX = panX.interpolate({
    inputRange: [0, safeMax],
    outputRange: [-(Math.max(1, trackWidth) - TRACK_PADDING - THUMB_SIZE / 2), 0],
    extrapolate: 'clamp',
  });

  const fillOpacity = panX.interpolate({
    inputRange: [0, Math.min(12, safeMax)],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const chevronOneOpacity = chevronPulse.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0.45, 1, 0.45],
  });
  const chevronTwoOpacity = chevronPulse.interpolate({
    inputRange: [0, 0.3, 0.8, 1],
    outputRange: [0.25, 0.45, 1, 0.3],
  });

  const thumbIconColor = isPrimary ? theme.colors.background : theme.colors.background;

  return (
    <View
      style={[
        styles.shadowWrapper,
        isPrimary ? styles.shadowPrimary : styles.shadowDanger,
        style,
      ]}
    >
      <View
        onLayout={handleLayout}
        accessible
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ disabled: disabled || isLoading, busy: isLoading }}
        accessibilityActions={[{ name: 'activate', label: title }]}
        onAccessibilityAction={handleAccessibilityAction}
        style={[
          styles.track,
          isPrimary ? styles.trackPrimary : styles.trackDanger,
        ]}
      >
        {trackWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.fillBar,
              isPrimary ? styles.fillPrimary : styles.fillDanger,
              {
                width: trackWidth,
                opacity: fillOpacity,
                transform: [{ translateX: fillTranslateX }],
              },
            ]}
          />
        )}

        {!isLoading && !isCompleted && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.labelContainer,
              isDisabledVisual && styles.labelContainerCentered,
              { opacity: labelOpacity },
            ]}
          >
            <Text
              selectable={false}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              style={styles.labelText}
            >
              {title}
            </Text>

            {!isDisabledVisual && (
              <View style={styles.chevronsRow}>
                <Animated.View style={{ opacity: chevronOneOpacity }}>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={19}
                    color={theme.colors.textOnPrimary}
                  />
                </Animated.View>
                <Animated.View style={[styles.secondChevron, { opacity: chevronTwoOpacity }]}>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={19}
                    color={theme.colors.textOnPrimary}
                  />
                </Animated.View>
              </View>
            )}
          </Animated.View>
        )}

        {(isLoading || isCompleted) && (
          <View pointerEvents="none" style={styles.loadingLabelContainer}>
            <Text
              selectable={false}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              style={styles.labelText}
            >
              {loadingTitle}
            </Text>
          </View>
        )}

        {!isDisabledVisual && (
          <Animated.View
            {...panResponder.panHandlers}
            style={[
              styles.thumb,
              isDragging && styles.thumbActive,
              {
                backgroundColor: isPrimary
          ? '#111111' // Red track → Black thumb
          : '#EB0505', // Black track → Red thumb

                transform: [
                  { translateX: panX },
                  { scale: isDragging ? 1.04 : 1 },
                ],
              },
            ]}
          >
            {isLoading ? (
              <ActivityIndicator color={thumbIconColor} size="small" />
            ) : (
              thumbIcon || (
                <MaterialCommunityIcons
                  name="arrow-right"
                  size={24}
                  color={thumbIconColor}
                />
              )
            )}
          </Animated.View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  shadowWrapper: {
    width: '100%',
    height: TRACK_HEIGHT,
    borderRadius: theme.borderRadius.lg,
  },
  shadowPrimary: {
    backgroundColor: theme.colors.primary,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 6,
  },
  shadowDanger: {
    backgroundColor: theme.colors.ink,
    shadowColor: theme.colors.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 5,
  },
  track: {
    width: '100%',
    height: TRACK_HEIGHT,
    borderRadius: theme.borderRadius.lg,
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
    borderWidth: TRACK_BORDER_WIDTH,
  },
  trackPrimary: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  trackDanger: {
    backgroundColor: theme.colors.ink,
    borderColor: theme.colors.ink,
  },
  fillBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: theme.borderRadius.lg,
  },
  fillPrimary: {
    backgroundColor: theme.colors.ink,
  },
  fillDanger: {
    backgroundColor: theme.colors.primary,
  },
  labelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: THUMB_SIZE + TRACK_PADDING + 8,
    paddingRight: TRACK_PADDING + 12,
  },
  labelContainerCentered: {
    paddingLeft: theme.spacing.base,
    paddingRight: theme.spacing.base,
  },
  loadingLabelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: TRACK_PADDING + 14,
    paddingRight: THUMB_SIZE + TRACK_PADDING + 8,
  },
  labelText: {
    color: theme.colors.textOnPrimary,
    fontSize: theme.typography.fontSizes.base,
    fontWeight: '700',
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  chevronsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: theme.spacing.xs,
  },
  secondChevron: {
    marginLeft: -10,
  },
  thumb: {
    position: 'absolute',
    left: TRACK_PADDING,
    top: TRACK_PADDING,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.ink,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: theme.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 4,
  },
  thumbActive: {
    shadowOpacity: 0.3,
    elevation: 7,
  },
});
