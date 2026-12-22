import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { Header } from '../../components/common/Header';
import { theme } from '../../theme';
import { notificationMonitor } from './monitorService';
import { notificationStorage } from './storage';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NotificationCategory,
  NotificationItem,
  NotificationPreferences,
} from './types';

type FilterType = 'all' | NotificationCategory;

const FILTER_OPTIONS: Array<{ key: FilterType; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'welfare', label: 'Welfare' },
  { key: 'handover', label: 'Handovers' },
  { key: 'shift', label: 'Shifts' },
  { key: 'leave', label: 'Leave' },
];

function getCategoryStyle(category: NotificationCategory): {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  color: string;
  bg: string;
  label: string;
} {
  switch (category) {
    case 'welfare':
      return {
        icon: 'heart-pulse',
        color: theme.colors.primary,
        bg: theme.colors.primaryMuted,
        label: 'Welfare Alert',
      };
    case 'handover':
      return {
        icon: 'swap-horizontal-bold',
        color: theme.colors.warning,
        bg: theme.colors.warningBg,
        label: 'Handover',
      };
    case 'shift':
      return {
        icon: 'calendar-account',
        color: theme.colors.info,
        bg: theme.colors.infoBg,
        label: 'Shift Assigned',
      };
    case 'leave':
      return {
        icon: 'calendar-check',
        color: theme.colors.success,
        bg: theme.colors.successBg,
        label: 'Leave Approved',
      };
  }
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export const NotificationsScreen: React.FC<{ navigation: any }> = ({
  navigation,
}) => {
  const { user } = useAuth();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES
  );
  const [filter, setFilter] = useState<FilterType>('all');
  const [showSettings, setShowSettings] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    if (!user?.id) return;
    try {
      const [history, storedPrefs] = await Promise.all([
        notificationStorage.getHistory(user.id),
        notificationStorage.getPreferences(user.id),
      ]);
      setItems(history);
      setPrefs(storedPrefs);
      // Once the user opens the Notifications screen, dismiss presented OS tray notifications & active banner
      if (history.length > 0) {
        notificationStorage.notifySeen(history.map((item) => item.id));
      } else {
        notificationStorage.notifySeen('all');
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadData();
    const unsub = notificationMonitor.subscribe((updatedHistory) => {
      setItems(updatedHistory);
    });
    return unsub;
  }, [loadData]);

  const handleRefresh = async () => {
    if (!user?.id) return;
    setRefreshing(true);
    try {
      const updated = await notificationMonitor.checkNow(user.id);
      setItems(updated);
    } finally {
      setRefreshing(false);
    }
  };

  const handlePressItem = async (item: NotificationItem) => {
    if (user?.id && !item.read) {
      const updated = await notificationStorage.markAsRead(user.id, item.id);
      setItems(updated);
    }

    try {
      if (item.targetScreen === 'OccurrenceBook') {
        navigation.navigate('Main', {
          screen: 'OccurrenceBook',
          params: {
            initialTab: 'handovers',
            ...(item.entityId ? { handoverId: item.entityId } : {}),
          },
        });
      } else if (
        item.targetScreen === 'Home' ||
        item.targetScreen === 'Rota'
      ) {
        navigation.navigate('Main', { screen: item.targetScreen });
      } else {
        navigation.navigate(item.targetScreen);
      }
    } catch {
      navigation.navigate('Main', { screen: 'Home' });
    }
  };

  const handleMarkAllRead = async () => {
    if (!user?.id) return;
    const updated = await notificationStorage.markAllAsRead(user.id);
    setItems(updated);
  };

  const handleClearAll = () => {
    if (!user?.id || items.length === 0) return;
    AppAlert.alert(
      'Clear Notifications',
      'Remove all notifications from your history?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: async () => {
            await notificationStorage.clearHistory(user.id);
            setItems([]);
          },
        },
      ]
    );
  };

  const updatePref = async (
    key: keyof NotificationPreferences,
    value: boolean
  ) => {
    if (!user?.id) return;
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    await notificationStorage.savePreferences(user.id, next);
  };

  const handleSendTest = async () => {
    if (!user?.id) return;
    const updated = await notificationMonitor.sendTestNotification(user.id);
    setItems(updated);
  };

  const unreadCount = items.filter((i) => !i.read).length;
  const filteredItems =
    filter === 'all' ? items : items.filter((i) => i.category === filter);

  return (
    <View style={styles.container}>
      <Header
        title="Notifications"
        subtitle={
          unreadCount > 0 ? `${unreadCount} unread ${unreadCount === 1 ? 'alert' : 'alerts'}` : 'All caught up'
        }
        onPressBack={() => navigation.goBack()}
        showProfileButton={false}
        rightAction={
          <TouchableOpacity
            onPress={() => setShowSettings((prev) => !prev)}
            style={styles.headerActionBtn}
            accessibilityLabel="Notification settings"
          >
            <MaterialCommunityIcons
              name={showSettings ? 'bell-outline' : 'cog-outline'}
              size={22}
              color={theme.colors.ink}
            />
          </TouchableOpacity>
        }
      />

      {showSettings ? (
        <View style={styles.settingsCard}>
          <Text style={styles.settingsTitle}>Alert Preferences</Text>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>Welfare Check Alerts</Text>
              <Text style={styles.settingHint}>
                Push notification when a safety check is triggered
              </Text>
            </View>
            <Switch
              value={prefs.welfareEnabled}
              onValueChange={(v) => updatePref('welfareEnabled', v)}
              trackColor={{
                false: theme.colors.border,
                true: theme.colors.primary,
              }}
              thumbColor={theme.colors.textOnPrimary}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>Shift Handover Alerts</Text>
              <Text style={styles.settingHint}>
                Notify when shift staff submits a handover
              </Text>
            </View>
            <Switch
              value={prefs.handoverEnabled}
              onValueChange={(v) => updatePref('handoverEnabled', v)}
              trackColor={{
                false: theme.colors.border,
                true: theme.colors.primary,
              }}
              thumbColor={theme.colors.textOnPrimary}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>Shift Assignment Alerts</Text>
              <Text style={styles.settingHint}>
                Notify when a new shift is assigned to your rota
              </Text>
            </View>
            <Switch
              value={prefs.shiftEnabled}
              onValueChange={(v) => updatePref('shiftEnabled', v)}
              trackColor={{
                false: theme.colors.border,
                true: theme.colors.primary,
              }}
              thumbColor={theme.colors.textOnPrimary}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>Leave Approved Alerts</Text>
              <Text style={styles.settingHint}>
                Notify when your leave request is approved
              </Text>
            </View>
            <Switch
              value={prefs.leaveEnabled}
              onValueChange={(v) => updatePref('leaveEnabled', v)}
              trackColor={{
                false: theme.colors.border,
                true: theme.colors.primary,
              }}
              thumbColor={theme.colors.textOnPrimary}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingTextWrap}>
              <Text style={styles.settingLabel}>Sound & Vibration</Text>
              <Text style={styles.settingHint}>
                Play alert tone and vibrate on new notifications
              </Text>
            </View>
            <Switch
              value={prefs.soundEnabled && prefs.vibrationEnabled}
              onValueChange={async (v) => {
                if (!user?.id) return;
                const next = {
                  ...prefs,
                  soundEnabled: v,
                  vibrationEnabled: v,
                };
                setPrefs(next);
                await notificationStorage.savePreferences(user.id, next);
              }}
              trackColor={{
                false: theme.colors.border,
                true: theme.colors.primary,
              }}
              thumbColor={theme.colors.textOnPrimary}
            />
          </View>

          <TouchableOpacity style={styles.testBtn} onPress={handleSendTest}>
            <MaterialCommunityIcons
              name="bell-ring-outline"
              size={18}
              color={theme.colors.textOnPrimary}
            />
            <Text style={styles.testBtnText}>Send Test Notification</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Filter Chips & Action Row */}
      <View style={styles.toolbar}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={FILTER_OPTIONS}
          keyExtractor={(item) => item.key}
          contentContainerStyle={styles.filterList}
          renderItem={({ item }) => {
            const active = filter === item.key;
            return (
              <TouchableOpacity
                onPress={() => setFilter(item.key)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    active && styles.filterChipTextActive,
                  ]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          }}
        />
        {items.length > 0 && (
          <View style={styles.bulkActions}>
            {unreadCount > 0 && (
              <TouchableOpacity
                onPress={handleMarkAllRead}
                style={styles.bulkBtn}
              >
                <Text style={styles.bulkBtnText}>Mark all read</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={handleClearAll} style={styles.bulkBtn}>
              <Text style={styles.bulkBtnDanger}>Clear</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filteredItems}
          keyExtractor={(item) => item.id}
          contentContainerStyle={
            filteredItems.length === 0 ? styles.emptyContainer : styles.listContent
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary]}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <MaterialCommunityIcons
                name="bell-check-outline"
                size={52}
                color={theme.colors.textDim}
              />
              <Text style={styles.emptyTitle}>No notifications yet</Text>
              <Text style={styles.emptySubtitle}>
                Welfare alerts, shift handovers, new shift assignments, and
                approved leave updates will appear here.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const meta = getCategoryStyle(item.category);
            return (
              <Pressable
                onPress={() => handlePressItem(item)}
                style={({ pressed }) => [
                  styles.card,
                  !item.read && styles.cardUnread,
                  pressed && styles.cardPressed,
                ]}
              >
                <View style={[styles.cardIcon, { backgroundColor: meta.bg }]}>
                  <MaterialCommunityIcons
                    name={meta.icon}
                    size={22}
                    color={meta.color}
                  />
                </View>
                <View style={styles.cardBody}>
                  <View style={styles.cardTopRow}>
                    <Text style={[styles.cardTag, { color: meta.color }]}>
                      {meta.label}
                    </Text>
                    <View style={styles.cardTimeRow}>
                      <Text style={styles.cardTime}>
                        {formatRelativeTime(item.createdAt)}
                      </Text>
                      {!item.read && <View style={styles.unreadDot} />}
                    </View>
                  </View>
                  <Text style={styles.cardTitle}>{item.title}</Text>
                  <Text style={styles.cardMessage}>{item.body}</Text>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
  },
  headerActionBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: theme.colors.inkMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsCard: {
    backgroundColor: theme.colors.surface,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  settingsTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 10,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  settingTextWrap: {
    flex: 1,
    paddingRight: 12,
  },
  settingLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.text,
  },
  settingHint: {
    fontSize: 12,
    color: theme.colors.textDim,
    marginTop: 1,
  },
  testBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: theme.colors.primary,
    paddingVertical: 11,
    borderRadius: 10,
  },
  testBtnText: {
    color: theme.colors.textOnPrimary,
    fontWeight: '700',
    fontSize: 14,
  },
  toolbar: {
    paddingTop: 10,
    paddingBottom: 6,
  },
  filterList: {
    paddingHorizontal: 14,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  filterChipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  filterChipTextActive: {
    color: theme.colors.textOnPrimary,
  },
  bulkActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 16,
  },
  bulkBtn: {
    paddingVertical: 4,
  },
  bulkBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.ink,
  },
  bulkBtnDanger: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.primary,
  },
  listContent: {
    padding: 14,
    paddingBottom: 32,
    gap: 10,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  centerState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: theme.colors.text,
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surface,
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  cardUnread: {
    borderColor: theme.colors.primaryBorder,
  },
  cardPressed: {
    backgroundColor: theme.colors.surfaceHover,
  },
  cardIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  cardBody: {
    flex: 1,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  cardTag: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  cardTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardTime: {
    fontSize: 11,
    color: theme.colors.textDim,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.primary,
  },
  cardTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 3,
  },
  cardMessage: {
    fontSize: 13,
    color: theme.colors.textMuted,
    lineHeight: 18,
  },
});
