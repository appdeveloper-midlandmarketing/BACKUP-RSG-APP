import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { permissionsApi } from './api';
import { RequestPermissionModal } from './RequestPermissionModal';
import type { PermissionRequest, PermissionStatus } from './types';
import { useAuth } from '../../context/AuthContext';
import { formatShiftRangeInZone, resolveBranchTimeZone } from '../../utils/timezone';

function getStatusBadge(status: PermissionStatus): {
  label: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case 'pending_guard':
      return {
        label: 'Awaiting Guard',
        color: theme.colors.warning,
        bg: theme.colors.warningBg,
      };
    case 'needs_admin':
      return {
        label: 'Escalated to Admin',
        color: theme.colors.danger,
        bg: theme.colors.dangerBg,
      };
    case 'assigned':
      return {
        label: 'Assigned / Overtime',
        color: theme.colors.success,
        bg: theme.colors.successBg,
      };
    case 'resolved':
      return {
        label: 'Resolved by Admin',
        color: theme.colors.info,
        bg: theme.colors.infoBg,
      };
    case 'rejected':
      return {
        label: 'Rejected',
        color: theme.colors.textMuted,
        bg: theme.colors.surfaceHover,
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        color: theme.colors.textDim,
        bg: theme.colors.surfaceHover,
      };
  }
}

export const PermissionsScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'incoming' | 'mine'>('incoming');
  const [incoming, setIncoming] = useState<PermissionRequest[]>([]);
  const [myRequests, setMyRequests] = useState<PermissionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [modalVisible, setModalVisible] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [inc, mine] = await Promise.all([
        permissionsApi.getIncomingRequests(),
        permissionsApi.getMyRequests(),
      ]);
      setIncoming(inc);
      setMyRequests(mine);
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Failed to load permissions');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  const pendingIncomingCount = incoming.filter(
    (r) => r.status === 'pending_guard' && r.my_response_status === 'pending'
  ).length;

  const handleRespond = (item: PermissionRequest, action: 'accept' | 'decline') => {
    const title =
      action === 'accept' ? 'Accept Cover Request?' : 'Decline Cover Request?';
    const itemTz = resolveBranchTimeZone(item, user?.branch);
    const rangeStr = formatShiftRangeInZone(item.start_time, item.end_time, itemTz, item.permission_date);
    const msg =
      action === 'accept'
        ? `You will be assigned to cover ${item.guard_name} on ${item.permission_date} (${rangeStr}).`
        : 'If all notified guards decline, this will be escalated to Admin to assign another guard.';

    AppAlert.alert(title, msg, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: action === 'accept' ? 'Accept & Assign Me' : 'Decline',
        style: action === 'accept' ? 'default' : 'destructive',
        onPress: async () => {
          setActingId(item.id);
          try {
            await permissionsApi.respondToRequest(item.id, action);
            await loadAll();
            AppAlert.alert(
              action === 'accept' ? 'Assigned' : 'Declined',
              action === 'accept'
                ? 'You are now assigned to cover this permission.'
                : 'Your response has been recorded.'
            );
          } catch (err: any) {
            AppAlert.alert('Error', err?.message || 'Action failed');
          } finally {
            setActingId(null);
          }
        },
      },
    ]);
  };

  const handleCancelOwn = (item: PermissionRequest) => {
    AppAlert.alert('Cancel Permission?', 'Cancel this permission request?', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes, Cancel',
        style: 'destructive',
        onPress: async () => {
          setActingId(item.id);
          try {
            await permissionsApi.cancelRequest(item.id);
            await loadAll();
          } catch (err: any) {
            AppAlert.alert('Error', err?.message || 'Failed to cancel');
          } finally {
            setActingId(null);
          }
        },
      },
    ]);
  };

  const list = activeTab === 'incoming' ? incoming : myRequests;

  return (
    <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
      <Header
        title="Permissions"
        subtitle="Overtime Cover & Requests"
        onPressBack={() => navigation.goBack()}
        showProfileButton={false}
        rightAction={
          <TouchableOpacity
            style={styles.addBtn}
            onPress={() => setModalVisible(true)}
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="plus" size={18} color={theme.colors.textOnPrimary} />
            <Text style={styles.addBtnText}>Request</Text>
          </TouchableOpacity>
        }
      />

      {/* Tabs */}
      <View style={styles.tabs}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'incoming' && styles.tabActive]}
          onPress={() => setActiveTab('incoming')}
        >
          <Text style={[styles.tabText, activeTab === 'incoming' && styles.tabTextActive]}>
            Cover Requests {pendingIncomingCount > 0 ? `(${pendingIncomingCount})` : ''}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'mine' && styles.tabActive]}
          onPress={() => setActiveTab('mine')}
        >
          <Text style={[styles.tabText, activeTab === 'mine' && styles.tabTextActive]}>
            My Requests ({myRequests.length})
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadAll();
              }}
              tintColor={theme.colors.primary}
            />
          }
        >
          {list.length === 0 ? (
            <Card style={styles.emptyCard}>
              <MaterialCommunityIcons
                name="clock-check-outline"
                size={40}
                color={theme.colors.textDim}
              />
              <Text style={styles.emptyText}>
                {activeTab === 'incoming'
                  ? 'No cover requests from same-branch guards.'
                  : 'You have not requested any permissions yet.'}
              </Text>
            </Card>
          ) : (
            list.map((item) => {
              const badge = getStatusBadge(item.status);
              const canRespond =
                activeTab === 'incoming' &&
                item.status === 'pending_guard' &&
                item.my_response_status === 'pending';
              const canCancel =
                activeTab === 'mine' &&
                (item.status === 'pending_guard' || item.status === 'needs_admin');

              return (
                <Card key={item.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>
                        {activeTab === 'incoming'
                          ? `${item.guard_name} needs cover`
                          : item.duration_type === 'half_day'
                          ? 'Half Day Permission'
                          : `${item.hours}h Hourly Permission`}
                      </Text>
                      <Text style={styles.cardSub}>
                        {item.request_number}
                        {item.shift_name ? ` • ${item.shift_name}` : ''}
                      </Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.badgeText, { color: badge.color }]}>{badge.label}</Text>
                    </View>
                  </View>

                  <View style={styles.metaRow}>
                    <MaterialCommunityIcons
                      name="calendar-clock"
                      size={16}
                      color={theme.colors.textMuted}
                    />
                    <Text style={styles.metaText}>
                      {item.permission_date} • {formatShiftRangeInZone(item.start_time, item.end_time, resolveBranchTimeZone(item, user?.branch), item.permission_date)} ({item.hours}h)
                    </Text>
                  </View>

                  {item.branch_name && (
                    <View style={styles.metaRow}>
                      <MaterialCommunityIcons
                        name="map-marker-outline"
                        size={16}
                        color={theme.colors.textMuted}
                      />
                      <Text style={styles.metaText}>{item.branch_name}</Text>
                    </View>
                  )}

                  <Text style={styles.reasonText}>Reason: {item.reason}</Text>

                  {item.assigned_guard_name && (
                    <View style={styles.assignedBox}>
                      <MaterialCommunityIcons
                        name="account-check"
                        size={16}
                        color={theme.colors.success}
                      />
                      <Text style={styles.assignedText}>
                        Covered by: {item.assigned_guard_name} (
                        {item.assignment_source === 'guard_accepted'
                          ? 'Accepted'
                          : 'Admin Assigned'}
                        )
                      </Text>
                    </View>
                  )}

                  {activeTab === 'incoming' &&
                    item.my_response_status &&
                    item.my_response_status !== 'pending' && (
                      <Text style={styles.respondedText}>
                        Your response: {item.my_response_status.toUpperCase()}
                      </Text>
                    )}

                  {canRespond && (
                    <View style={styles.actionsRow}>
                      <TouchableOpacity
                        style={styles.declineBtn}
                        disabled={actingId === item.id}
                        onPress={() => handleRespond(item, 'decline')}
                      >
                        <Text style={styles.declineBtnText}>Decline</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.acceptBtn}
                        disabled={actingId === item.id}
                        onPress={() => handleRespond(item, 'accept')}
                      >
                        {actingId === item.id ? (
                          <ActivityIndicator size="small" color={theme.colors.textOnPrimary} />
                        ) : (
                          <Text style={styles.acceptBtnText}>Accept (Overtime)</Text>
                        )}
                      </TouchableOpacity>
                    </View>
                  )}

                  {canCancel && (
                    <TouchableOpacity
                      style={styles.cancelBtn}
                      disabled={actingId === item.id}
                      onPress={() => handleCancelOwn(item)}
                    >
                      <Text style={styles.cancelBtnText}>Cancel Request</Text>
                    </TouchableOpacity>
                  )}
                </Card>
              );
            })
          )}
        </ScrollView>
      )}

      <RequestPermissionModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onSubmitted={loadAll}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  addBtnText: {
    color: theme.colors.textOnPrimary,
    fontWeight: '700',
    fontSize: 13,
  },
  tabs: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
  },
  tabActive: {
    backgroundColor: theme.colors.primary,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  tabTextActive: {
    color: theme.colors.textOnPrimary,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    padding: 16,
    gap: 12,
  },
  emptyCard: {
    alignItems: 'center',
    padding: 32,
    gap: 10,
  },
  emptyText: {
    color: theme.colors.textMuted,
    fontSize: 14,
    textAlign: 'center',
  },
  card: {
    padding: 16,
    gap: 8,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.text,
  },
  cardSub: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    fontSize: 13,
    color: theme.colors.textMuted,
  },
  reasonText: {
    fontSize: 13,
    color: theme.colors.text,
    marginTop: 2,
  },
  assignedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.successBg,
    padding: 8,
    borderRadius: 8,
  },
  assignedText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.success,
  },
  respondedText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textDim,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  declineBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
  },
  declineBtnText: {
    color: theme.colors.text,
    fontWeight: '700',
    fontSize: 14,
  },
  acceptBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
  },
  acceptBtnText: {
    color: theme.colors.textOnPrimary,
    fontWeight: '700',
    fontSize: 14,
  },
  cancelBtn: {
    marginTop: 4,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
  },
  cancelBtnText: {
    color: theme.colors.danger,
    fontWeight: '600',
    fontSize: 13,
  },
});
