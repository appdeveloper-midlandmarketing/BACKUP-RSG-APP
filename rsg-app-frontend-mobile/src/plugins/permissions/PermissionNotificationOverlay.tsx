import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  AppStateStatus,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { isRateLimited } from '../../api/client';
import { theme } from '../../theme';
import { permissionsApi } from './api';
import type { PermissionRequest } from './types';

const POLL_MS = 30_000;

export const PermissionNotificationOverlay: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const insets = useSafeAreaInsets();
  const [activeRequest, setActiveRequest] = useState<PermissionRequest | null>(null);
  const [acting, setActing] = useState(false);
  const dismissedIdsRef = useRef<Set<string>>(new Set());
  const appStateRef = useRef<AppStateStatus>(
    (AppState.currentState as AppStateStatus) || 'active'
  );

  const checkIncoming = useCallback(async () => {
    if (!isAuthenticated || !user?.id || user.role !== 'employee') {
      setActiveRequest(null);
      return;
    }
    if (isRateLimited()) {
      return;
    }
    try {
      const list = await permissionsApi.getIncomingRequests();
      const pending = list.find(
        (r) =>
          r.status === 'pending_guard' &&
          r.my_response_status === 'pending' &&
          !dismissedIdsRef.current.has(r.id)
      );
      setActiveRequest(pending ?? null);
    } catch {
      // ignore background polling errors
    }
  }, [isAuthenticated, user?.id, user?.role]);

  useEffect(() => {
    dismissedIdsRef.current.clear();
    if (!isAuthenticated || !user?.id || user.role !== 'employee') {
      setActiveRequest(null);
      return;
    }

    checkIncoming();
    const timer = setInterval(() => {
      if (!AppState.currentState || AppState.currentState === 'active') {
        checkIncoming();
      }
    }, POLL_MS);

    const sub = AppState.addEventListener('change', (nextState) => {
      if (appStateRef.current.match(/inactive|background/) && nextState === 'active') {
        checkIncoming();
      }
      appStateRef.current = nextState;
    });

    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [isAuthenticated, user?.id, user?.role, checkIncoming]);

  const handleRespond = async (action: 'accept' | 'decline') => {
    if (!activeRequest || acting) return;
    setActing(true);
    try {
      await permissionsApi.respondToRequest(activeRequest.id, action);
      dismissedIdsRef.current.add(activeRequest.id);
      const guardName = activeRequest.guard_name || 'Guard';
      setActiveRequest(null);
      AppAlert.alert(
        action === 'accept' ? 'Overtime Assigned' : 'Request Declined',
        action === 'accept'
          ? `You accepted overtime cover for ${guardName} (${activeRequest.start_time}–${activeRequest.end_time}).`
          : 'You declined this cover request. If no other guard accepts, it will be sent to Admin.'
      );
      checkIncoming();
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Failed to respond');
    } finally {
      setActing(false);
    }
  };

  const handleDismiss = () => {
    if (activeRequest) {
      dismissedIdsRef.current.add(activeRequest.id);
    }
    setActiveRequest(null);
  };

  if (!activeRequest) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.container, { top: Math.max(insets.top + 8, 16) }]}
    >
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <View style={styles.iconWrap}>
            <MaterialCommunityIcons
              name="clock-alert-outline"
              size={20}
              color={theme.colors.textOnPrimary}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Overtime Cover Request</Text>
            <Text style={styles.sub}>
              {activeRequest.guard_name}
              {activeRequest.shift_name ? ` (${activeRequest.shift_name})` : ''}
            </Text>
          </View>
          <TouchableOpacity onPress={handleDismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <MaterialCommunityIcons name="close" size={20} color={theme.colors.textMuted} />
          </TouchableOpacity>
        </View>

        <Text style={styles.body}>
          Requested {activeRequest.hours}h permission on {activeRequest.permission_date} (
          {activeRequest.start_time}–{activeRequest.end_time}). You can cover this as overtime.
        </Text>

        <View style={styles.actions}>
          <TouchableOpacity
            style={styles.rejectBtn}
            disabled={acting}
            onPress={() => handleRespond('decline')}
          >
            <Text style={styles.rejectText}>Reject</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.acceptBtn}
            disabled={acting}
            onPress={() => handleRespond('accept')}
          >
            {acting ? (
              <ActivityIndicator size="small" color={theme.colors.textOnPrimary} />
            ) : (
              <Text style={styles.acceptText}>Accept (Overtime)</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 9999,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    borderColor: theme.colors.primary,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
  },
  sub: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  body: {
    fontSize: 13,
    color: theme.colors.text,
    lineHeight: 18,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  rejectBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
  },
  rejectText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  acceptBtn: {
    flex: 1.4,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
  },
  acceptText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textOnPrimary,
  },
});
