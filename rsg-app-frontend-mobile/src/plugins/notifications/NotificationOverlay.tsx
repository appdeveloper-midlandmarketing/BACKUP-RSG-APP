import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  AppStateStatus,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { theme } from '../../theme';
import { notificationMonitor } from './monitorService';
import { navigateToNotificationTarget } from './navigationHelper';
import { notificationStorage } from './storage';
import { pushService } from './pushService';
import type { NotificationCategory, NotificationItem } from './types';

function getCategoryMeta(category: NotificationCategory): {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  color: string;
  label: string;
} {
  switch (category) {
    case 'welfare':
      return {
        icon: 'heart-pulse',
        color: theme.colors.primary,
        label: 'Welfare Alert',
      };
    case 'handover':
      return {
        icon: 'swap-horizontal-bold',
        color: theme.colors.warning,
        label: 'Shift Handover',
      };
    case 'shift':
      return {
        icon: 'calendar-account',
        color: theme.colors.info,
        label: 'Shift Assigned',
      };
    case 'leave':
      return {
        icon: 'calendar-check',
        color: theme.colors.success,
        label: 'Leave Approved',
      };
  }
}

export const NotificationOverlay: React.FC = () => {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [bannerItem, setBannerItem] = useState<NotificationItem | null>(null);
  const bannerItemRef = useRef<NotificationItem | null>(null);
  bannerItemRef.current = bannerItem;
  const slideAnim = useRef(new Animated.Value(-140)).current;
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appStateRef = useRef<AppStateStatus>(
    (AppState.currentState as AppStateStatus) || 'active'
  );

  const dismissBanner = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    Animated.timing(slideAnim, {
      toValue: -160,
      duration: 220,
      useNativeDriver: true,
    }).start(() => {
      setBannerItem(null);
    });
  };

  const showBanner = (item: NotificationItem) => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
    }
    setBannerItem(item);
    slideAnim.setValue(-160);
    Animated.spring(slideAnim, {
      toValue: 0,
      useNativeDriver: true,
      tension: 65,
      friction: 11,
    }).start();

    hideTimerRef.current = setTimeout(() => {
      dismissBanner();
    }, 6000);
  };

  useEffect(() => {
    const userId = user?.id;
    if (!userId) {
      notificationMonitor.stop();
      pushService.unregisterRemotePushToken().catch(() => {});
      return;
    }

    notificationMonitor.start(userId);
    pushService.registerRemotePushToken().catch(() => {});

    // Handle cold-start tap when app was opened from a closed-state notification
    pushService.getInitialNotificationTap().then((data) => {
      if (!data) return;
      if (data.notificationId) {
        notificationStorage.markAsRead(userId, data.notificationId).catch(() => {});
      }
      navigateToNotificationTarget({
        targetScreen: data.targetScreen,
        category: data.category,
        entityId: data.entityId,
      });
    }).catch(() => {});

    const unsubscribeMonitor = notificationMonitor.subscribe(
      (_history, newlyAdded) => {
        if (newlyAdded.length > 0) {
          showBanner(newlyAdded[0]);
        }
      }
    );

    const unsubscribeTap = pushService.addTapListener((data) => {
      if (data.notificationId) {
        notificationStorage.markAsRead(userId, data.notificationId).catch(() => {});
      }
      navigateToNotificationTarget({
        targetScreen: data.targetScreen,
        category: data.category,
        entityId: data.entityId,
      });
    });

    const unsubscribeSeen = notificationStorage.subscribeNotificationsSeen((seenIds) => {
      const current = bannerItemRef.current;
      if (!current) return;
      if (seenIds === 'all' || seenIds.includes(current.id)) {
        dismissBanner();
      }
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (
        appStateRef.current.match(/inactive|background/) &&
        nextState === 'active'
      ) {
        notificationMonitor.checkNow(userId).catch(() => {});
      }
      appStateRef.current = nextState;
    });

    return () => {
      unsubscribeMonitor();
      unsubscribeTap();
      unsubscribeSeen();
      appStateSub.remove();
      notificationMonitor.stop();
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, [user?.id]);

  if (!bannerItem) {
    return null;
  }

  const meta = getCategoryMeta(bannerItem.category);

  const handlePressBanner = () => {
    const target = bannerItem;
    if (user?.id) {
      notificationStorage.markAsRead(user.id, target.id).catch(() => {});
    }
    dismissBanner();
    navigateToNotificationTarget({
      targetScreen: target.targetScreen,
      category: target.category,
      entityId: target.entityId,
    });
  };

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        {
          top: Math.max(insets.top, 10) + 6,
          transform: [{ translateY: slideAnim }],
        },
      ]}
    >
      <Pressable
        onPress={handlePressBanner}
        style={({ pressed }) => [
          styles.banner,
          { borderLeftColor: meta.color },
          pressed && styles.bannerPressed,
        ]}
      >
        <View style={[styles.iconWrap, { backgroundColor: theme.colors.inkMuted }]}>
          <MaterialCommunityIcons name={meta.icon} size={22} color={meta.color} />
        </View>
        <View style={styles.textColumn}>
          <Text style={styles.categoryLabel} numberOfLines={1}>
            {meta.label}
          </Text>
          <Text style={styles.title} numberOfLines={1}>
            {bannerItem.title}
          </Text>
          <Text style={styles.body} numberOfLines={2}>
            {bannerItem.body}
          </Text>
        </View>
        <Pressable
          onPress={dismissBanner}
          hitSlop={10}
          accessibilityLabel="Dismiss notification"
          style={styles.closeBtn}
        >
          <MaterialCommunityIcons
            name="close"
            size={18}
            color={theme.colors.textDim}
          />
        </Pressable>
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 9999,
    elevation: 20,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderLeftWidth: 4,
    paddingVertical: 12,
    paddingHorizontal: 12,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 10,
  },
  bannerPressed: {
    opacity: 0.92,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  textColumn: {
    flex: 1,
    marginRight: 6,
  },
  categoryLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: theme.colors.textDim,
    marginBottom: 1,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  body: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
    lineHeight: 16,
  },
  closeBtn: {
    padding: 4,
  },
});
