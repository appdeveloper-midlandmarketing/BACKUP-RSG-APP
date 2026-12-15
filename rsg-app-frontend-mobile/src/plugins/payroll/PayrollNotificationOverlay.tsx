import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  AppStateStatus,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { isRateLimited } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { theme } from '../../theme';
import { payrollMobileApi } from './api';
import {
  emitPayrollDataChanged,
  emitTicketSeen,
  navigateToPayrollScreen,
  subscribeTicketSeen,
} from './navigationBridge';
import { payrollStorage } from './storage';
import { payrollSyncManager } from './syncManager';
import type { PayrollReplyAlertItem } from './types';

const POLL_MS = 35_000;

async function dismissTicketOsNotifications(ticketId: string): Promise<void> {
  if (Platform.OS === 'web' || !ticketId) return;
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      presented
        .filter((item) => {
          const data = item.request?.content?.data as Record<string, unknown> | undefined;
          return (
            data?.screen === 'PayQueryDetail' &&
            String(data?.ticketId ?? '') === String(ticketId)
          );
        })
        .map((item) =>
          Notifications.dismissNotificationAsync(item.request.identifier).catch(() => {})
        )
    );
  } catch {
    // ignore dismiss errors
  }
}

export const PayrollNotificationOverlay: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const insets = useSafeAreaInsets();
  const [banner, setBanner] = useState<PayrollReplyAlertItem | null>(null);
  const bannerRef = useRef<PayrollReplyAlertItem | null>(null);
  bannerRef.current = banner;
  const slideAnim = useRef(new Animated.Value(-160)).current;
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isCheckingRef = useRef(false);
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
      duration: 200,
      useNativeDriver: true,
    }).start(() => setBanner(null));
  };

  const showBanner = useCallback(
    (item: PayrollReplyAlertItem) => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      setBanner(item);
      slideAnim.setValue(-160);
      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: true,
        tension: 65,
        friction: 11,
      }).start();
      hideTimerRef.current = setTimeout(dismissBanner, 6500);
    },
    [slideAnim]
  );

  const checkTicketsForUpdates = useCallback(async () => {
    if (!isAuthenticated || !user?.id || isCheckingRef.current || isRateLimited()) {
      return;
    }
    isCheckingRef.current = true;
    try {
      const [tickets, baseline] = await Promise.all([
        payrollMobileApi.listMyTickets(),
        payrollStorage.getNotificationBaseline(user.id),
      ]);

      await payrollStorage.cacheTickets(user.id, tickets);

      const nextMap: Record<string, string> = { ...baseline.lastNotifiedKeyByTicket };
      const freshAlerts: PayrollReplyAlertItem[] = [];

      for (const t of tickets) {
        const replyAt = t.last_reply_at || t.updated_at;
        const resolvedKey = t.status === 'RESOLVED' ? `resolved:${t.resolved_at || replyAt}` : '';
        const adminReplyKey =
          t.last_reply_role === 'admin' || t.status === 'ANSWERED'
            ? `admin_reply:${replyAt}:${t.message_count ?? 0}`
            : '';
        const currentKey = resolvedKey || adminReplyKey;
        if (!currentKey) continue;

        const prevKey = nextMap[t.id];
        if (baseline.initialized && prevKey !== currentKey) {
          const isResolved = t.status === 'RESOLVED';
          freshAlerts.push({
            id: `${t.id}_${currentKey}`,
            ticketId: t.id,
            ticketNumber: t.ticket_number,
            kind: isResolved ? 'resolved' : 'replied',
            title: isResolved
              ? `Pay Query ${t.ticket_number} Resolved`
              : `Reply on Pay Query ${t.ticket_number}`,
            body: isResolved
              ? t.resolution_note || 'Your pay query has been resolved. Tap to view.'
              : 'Admin replied to your pay query. Tap to view the message.',
            createdAt: new Date().toISOString(),
          });
        }
        nextMap[t.id] = currentKey;
      }

      await payrollStorage.saveNotificationBaseline(user.id, {
        initialized: true,
        lastNotifiedKeyByTicket: nextMap,
      });

      if (freshAlerts.length > 0) {
        emitPayrollDataChanged();
        const latest = freshAlerts[0];
        showBanner(latest);

        if (Platform.OS !== 'web') {
          Notifications.scheduleNotificationAsync({
            content: {
              title: latest.title,
              body: latest.body,
              data: {
                screen: 'PayQueryDetail',
                ticketId: latest.ticketId,
              },
            },
            trigger: null,
          }).catch(() => {});
        }
      }
    } catch {
      // Ignore background polling errors silently
    } finally {
      isCheckingRef.current = false;
    }
  }, [isAuthenticated, user?.id, showBanner]);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) return;

    payrollSyncManager.start(user.id);
    checkTicketsForUpdates().catch(() => {});

    // Real-time SSE sync for rate assignments, live attendance shifts, and completed daily payroll
    const unsubscribeSse = payrollMobileApi.subscribeMyPayrollEvents(() => {
      emitPayrollDataChanged();
    });

    const timer = setInterval(() => {
      if (!AppState.currentState || AppState.currentState === 'active') {
        checkTicketsForUpdates().catch(() => {});
      }
    }, POLL_MS);

    const appSub = AppState.addEventListener('change', (nextState) => {
      if (appStateRef.current.match(/inactive|background/) && nextState === 'active') {
        checkTicketsForUpdates().catch(() => {});
        emitPayrollDataChanged();
      }
      appStateRef.current = nextState;
    });

    const tapSub =
      Platform.OS !== 'web'
        ? Notifications.addNotificationResponseReceivedListener((response) => {
            const data: any = response?.notification?.request?.content?.data;
            if (data?.screen === 'PayQueryDetail' && data?.ticketId) {
              const tid = String(data.ticketId);
              emitTicketSeen(tid);
              navigateToPayrollScreen('PayQueryDetail', { ticketId: tid });
            }
          })
        : null;

    const unsubscribeSeen = subscribeTicketSeen((seenTicketId) => {
      dismissTicketOsNotifications(seenTicketId).catch(() => {});
      if (bannerRef.current && String(bannerRef.current.ticketId) === String(seenTicketId)) {
        dismissBanner();
      }
    });

    return () => {
      unsubscribeSse();
      unsubscribeSeen();
      clearInterval(timer);
      appSub.remove();
      tapSub?.remove();
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [isAuthenticated, user?.id, checkTicketsForUpdates]);

  if (!banner) return null;

  const handleOpenQuery = () => {
    const ticketId = banner.ticketId;
    emitTicketSeen(ticketId);
    dismissBanner();
    const opened = navigateToPayrollScreen('PayQueryDetail', { ticketId });
    if (!opened) {
      navigateToPayrollScreen('MyPayQueries');
    }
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
        onPress={handleOpenQuery}
        style={({ pressed }) => [styles.banner, pressed && styles.bannerPressed]}
        accessibilityRole="button"
        accessibilityLabel={`Open pay query ${banner.ticketNumber}`}
      >
        <View style={styles.iconWrap}>
          <MaterialCommunityIcons
            name={banner.kind === 'resolved' ? 'check-circle-outline' : 'message-reply-text'}
            size={22}
            color={banner.kind === 'resolved' ? theme.colors.success : theme.colors.primary}
          />
        </View>
        <View style={styles.textCol}>
          <Text style={styles.categoryLabel} numberOfLines={1}>
            PAY QUERY UPDATE
          </Text>
          <Text style={styles.title} numberOfLines={1}>
            {banner.title}
          </Text>
          <Text style={styles.body} numberOfLines={2}>
            {banner.body}
          </Text>
        </View>
        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            dismissBanner();
          }}
          hitSlop={10}
          accessibilityLabel="Dismiss notification"
          style={styles.closeBtn}
        >
          <MaterialCommunityIcons name="close" size={18} color={theme.colors.textDim} />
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
    zIndex: 9998,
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
    borderLeftColor: theme.colors.primary,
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
    backgroundColor: theme.colors.backgroundDarker,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  textCol: {
    flex: 1,
    marginRight: 6,
  },
  categoryLabel: {
    fontSize: 10,
    fontWeight: '700',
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
