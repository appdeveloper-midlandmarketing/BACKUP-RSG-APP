import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { Badge } from '../../components/common/Badge';
import { leaveApi, getLeaveFileUrl } from './api';
import { leaveStorage } from './storage';
import { leaveSyncManager } from './syncManager';
import { ApplyLeaveModal } from './ApplyLeaveModal';
import type { LeaveType, LeaveRequest, LeavePendingUpload, LeaveStatus } from './types';
import {
  permissionsApi,
  type PermissionRequest,
  type PermissionStatus,
} from '../permissions';
import { useAuth } from '../../context/AuthContext';
import {
  formatShiftRangeInZone,
  getTodayInZone,
  resolveBranchTimeZone,
} from '../../utils/timezone';

function getPermissionStatusBadge(status: PermissionStatus): {
  label: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case 'pending_guard':
      return { label: 'Awaiting Guard', color: theme.colors.warning, bg: theme.colors.warningBg };
    case 'needs_admin':
      return { label: 'Escalated to Admin', color: theme.colors.danger, bg: theme.colors.dangerBg };
    case 'assigned':
      return { label: 'Assigned / Overtime', color: theme.colors.success, bg: theme.colors.successBg };
    case 'resolved':
      return { label: 'Resolved by Admin', color: theme.colors.info, bg: theme.colors.infoBg };
    case 'rejected':
      return { label: 'Rejected', color: theme.colors.textMuted, bg: theme.colors.surfaceHover };
    case 'cancelled':
      return { label: 'Cancelled', color: theme.colors.textDim, bg: theme.colors.surfaceHover };
  }
}

const STATUS_FILTERS: Array<{ id: 'all' | LeaveStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'cancelled', label: 'Cancelled' },
];

export const MyLeavesScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const branchTz = useMemo(() => resolveBranchTimeZone(user?.branch), [user?.branch]);
  const todayStr = useMemo(() => getTodayInZone(branchTz), [branchTz]);

  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [pendingUploads, setPendingUploads] = useState<LeavePendingUpload[]>([]);
  const [selectedFilter, setSelectedFilter] = useState<'all' | LeaveStatus>('all');

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [serverError, setServerError] = useState<string | null>(null);

  // Apply Leave Modal state
  const [isApplyModalVisible, setIsApplyModalVisible] = useState<boolean>(false);

  // Retrying pending upload item ID
  const [retryingId, setRetryingId] = useState<string | null>(null);
  // Cancelling request ID
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // Permissions & Overtime Cover state
  const [permTab, setPermTab] = useState<'incoming' | 'mine'>('incoming');
  const [incomingPerms, setIncomingPerms] = useState<PermissionRequest[]>([]);
  const [myPerms, setMyPerms] = useState<PermissionRequest[]>([]);
  const [actingPermId, setActingPermId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setServerError(null);
    try {
      const [typesRes, requestsRes, offlineList, incPermsRes, myPermsRes] = await Promise.all([
        leaveApi.getLeaveTypes().catch(async () => await leaveStorage.getCachedLeaveTypes()),
        leaveApi.getMyLeaveRequests().catch(async () => await leaveStorage.getCachedLeaveRequests()),
        leaveStorage.getPendingUploads(),
        permissionsApi.getIncomingRequests().catch(() => [] as PermissionRequest[]),
        permissionsApi.getMyRequests().catch(() => [] as PermissionRequest[]),
      ]);

      setLeaveTypes(typesRes);
      setRequests(requestsRes);
      setPendingUploads(offlineList);
      setIncomingPerms(incPermsRes);
      setMyPerms(myPermsRes);

      await Promise.all([
        leaveStorage.cacheLeaveTypes(typesRes),
        leaveStorage.cacheLeaveRequests(requestsRes),
      ]);
    } catch (err: any) {
      setServerError(err.message || 'Unable to load leave data.');
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  useEffect(() => {
    const unsubscribe = leaveSyncManager.subscribe((list) => {
      setPendingUploads(list);
    });
    return unsubscribe;
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    await leaveSyncManager.checkAndSync();
  };

  const filteredRequests = useMemo(() => {
    if (selectedFilter === 'all') return requests;
    return requests.filter((r) => r.status === selectedFilter);
  }, [requests, selectedFilter]);

  const handleCancelRequest = (req: LeaveRequest) => {
    const isApproved = req.status === 'approved';
    const isPastOrToday = req.start_date <= todayStr;

    if (isApproved && isPastOrToday) {
      AppAlert.alert('Cannot Cancel', 'Approved leave cannot be cancelled once the start date has arrived.');
      return;
    }

    AppAlert.alert(
      'Cancel Leave Request',
      `Cancel leave request #${req.request_number} (${req.start_date} to ${req.end_date})? Deducted days will be refunded.`,
      [
        { text: 'Keep Leave', style: 'cancel' },
        {
          text: 'Cancel Leave',
          style: 'destructive',
          onPress: async () => {
            setCancellingId(req.id);
            try {
              await leaveApi.cancelLeaveRequest(req.id, 'Cancelled by employee');
              AppAlert.alert('Success', 'Leave request cancelled.');
              await loadData();
            } catch (err: any) {
              const msg =
                err?.response?.data?.error?.message ||
                err?.message ||
                'Failed to cancel leave request.';
              AppAlert.alert('Cancellation Error', msg);
            } finally {
              setCancellingId(null);
            }
          },
        },
      ]
    );
  };

  const handleRetryPendingUpload = async (id: string) => {
    setRetryingId(id);
    try {
      const res = await leaveSyncManager.syncItem(id, true);
      if (res.success) {
        AppAlert.alert('Synced', 'Leave request uploaded successfully.');
        await loadData();
      } else {
        AppAlert.alert('Upload Error', res.error || 'Retry failed.');
      }
    } finally {
      setRetryingId(null);
    }
  };

  const pendingIncomingPermCount = useMemo(
    () =>
      incomingPerms.filter(
        (r) => r.status === 'pending_guard' && r.my_response_status === 'pending'
      ).length,
    [incomingPerms]
  );

  const handlePermissionRespond = (item: PermissionRequest, action: 'accept' | 'decline') => {
    const title = action === 'accept' ? 'Accept Cover Request?' : 'Decline Cover Request?';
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
          setActingPermId(item.id);
          try {
            await permissionsApi.respondToRequest(item.id, action);
            await loadData();
            AppAlert.alert(
              action === 'accept' ? 'Assigned' : 'Declined',
              action === 'accept'
                ? 'You are now assigned to cover this permission.'
                : 'Your response has been recorded.'
            );
          } catch (err: any) {
            AppAlert.alert('Error', err?.message || 'Action failed');
          } finally {
            setActingPermId(null);
          }
        },
      },
    ]);
  };

  const handleCancelPermission = (item: PermissionRequest) => {
    AppAlert.alert('Cancel Permission?', 'Cancel this permission request?', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes, Cancel',
        style: 'destructive',
        onPress: async () => {
          setActingPermId(item.id);
          try {
            await permissionsApi.cancelRequest(item.id);
            await loadData();
          } catch (err: any) {
            AppAlert.alert('Error', err?.message || 'Failed to cancel');
          } finally {
            setActingPermId(null);
          }
        },
      },
    ]);
  };

  const getStatusBadge = (status: LeaveStatus) => {
    switch (status) {
      case 'approved':
        return <Badge label="Approved" variant="success" />;
      case 'pending':
        return <Badge label="Pending" variant="warning" />;
      case 'rejected':
        return <Badge label="Rejected" variant="danger" />;
      case 'cancelled':
        return <Badge label="Cancelled" variant="neutral" />;
      default:
        return <Badge label={status} variant="neutral" />;
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom', 'left', 'right']}>
      <Header
        title="Leave Management"
        subtitle="Entitlements & Time Off Requests"
        onPressBack={() => navigation.goBack()}
        onPressProfile={() => navigation.navigate('More')}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 12) + 24 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary]}
          />
        }
      >
        {serverError && (
          <Card style={styles.errorCard}>
            <Text style={styles.errorText}>{serverError}</Text>
          </Card>
        )}

        {/* White & Red Leave Summary Banner */}
        <View style={styles.leaveBanner}>
          <View style={styles.leaveBannerIconBox}>
            <MaterialCommunityIcons name="calendar-clock" size={24} color={theme.colors.textOnPrimary} />
          </View>
          <View style={styles.leaveBannerContent}>
            <Text style={styles.leaveBannerTitle}>Leave & Time Off</Text>
            <Text style={styles.leaveBannerSubtitle}>
              {requests.filter((r) => r.status === 'pending').length} pending •{' '}
              {requests.filter((r) => r.status === 'approved').length} approved •{' '}
              {myPerms.length} permission{myPerms.length === 1 ? '' : 's'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => setIsApplyModalVisible(true)}
            style={styles.leaveBannerBtn}
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="plus" size={16} color={theme.colors.textOnPrimary} />
            <Text style={styles.leaveBannerBtnText}>Apply</Text>
          </TouchableOpacity>
        </View>

        {/* Pending Uploads Section (Offline Queue) */}
        {pendingUploads.length > 0 && (
          <Card style={styles.pendingQueueCard} highlightBorder>
            <View style={styles.pendingQueueHeader}>
              <View style={styles.pendingBadgeIcon}>
                <MaterialCommunityIcons name="cloud-upload-outline" size={18} color="#eb0505" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.pendingQueueTitle}>
                  Pending Uploads ({pendingUploads.length})
                </Text>
                <Text style={styles.pendingQueueSub}>
                  Saved offline on this device. Retrying network and 5xx errors automatically.
                </Text>
              </View>
            </View>

            {pendingUploads.map((item) => (
              <View key={item.id} style={styles.pendingItemRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pendingItemDates}>
                    {item.start_date} → {item.end_date}{' '}
                    <Text style={{ color: '#eb0505' }}>({item.days_count}d)</Text>
                  </Text>
                  <Text style={styles.pendingItemType}>
                    Type: {item.leave_type_label || 'Leave'}
                    {item.is_half_day ? ` (${item.half_day_period || 'half day'})` : ''}
                  </Text>
                  {item.last_error && (
                    <Text style={styles.pendingItemError} numberOfLines={2}>
                      Error: {item.last_error}
                    </Text>
                  )}
                </View>

                <TouchableOpacity
                  onPress={() => handleRetryPendingUpload(item.id)}
                  style={styles.retryBtn}
                  disabled={retryingId === item.id || item.is_syncing}
                >
                  {retryingId === item.id || item.is_syncing ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <>
                      <MaterialCommunityIcons name="reload" size={14} color="#ffffff" />
                      <Text style={styles.retryBtnText}>Retry</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            ))}
          </Card>
        )}

        {/* Leave Balances Carousel / Cards */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Leave Balances</Text>
          <Text style={styles.sectionSub}>Yearly Entitlement & Remaining</Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.balancesContainer}
        >
          {leaveTypes.map((type) => {
            const bal = type.balance;
            const remaining = bal?.remaining_days;
            const used = bal?.used_days ?? 0;
            const pending = bal?.pending_days ?? 0;
            const entitlement = bal?.entitlement_days ?? type.default_days_per_year ?? 0;

            return (
              <Card key={type.id} style={styles.balanceCard}>
                <View style={styles.balanceCardHeader}>
                  <Text style={styles.balanceTypeTitle} numberOfLines={1}>
                    {type.label || type.name}
                  </Text>
                  <MaterialCommunityIcons
                    name={
                      type.name.includes('annual')
                        ? 'calendar-heart'
                        : type.name.includes('medical')
                          ? 'hospital-box'
                          : type.name.includes('casual')
                            ? 'clock-check'
                            : 'calendar-clock'
                    }
                    size={20}
                    color="#eb0505"
                  />
                </View>

                {type.needs_balance ? (
                  <>
                    <View style={styles.remainingBigRow}>
                      <Text style={styles.remainingBigNumber}>
                        {remaining !== undefined ? remaining : '--'}
                      </Text>
                      <Text style={styles.remainingBigLabel}>days left</Text>
                    </View>

                    <View style={styles.balanceStatsRow}>
                      <View style={styles.balanceStatCol}>
                        <Text style={styles.balanceStatNum}>{entitlement}</Text>
                        <Text style={styles.balanceStatLabel}>Total</Text>
                      </View>
                      <View style={styles.balanceStatDivider} />
                      <View style={styles.balanceStatCol}>
                        <Text style={styles.balanceStatNum}>{used}</Text>
                        <Text style={styles.balanceStatLabel}>Used</Text>
                      </View>
                      <View style={styles.balanceStatDivider} />
                      <View style={styles.balanceStatCol}>
                        <Text style={styles.balanceStatNum}>{pending}</Text>
                        <Text style={styles.balanceStatLabel}>Pending</Text>
                      </View>
                    </View>
                  </>
                ) : (
                  <View style={styles.unlimitedBox}>
                    <Text style={styles.unlimitedText}>Unlimited</Text>
                    <Text style={styles.unlimitedSub}>No balance deduction</Text>
                  </View>
                )}
              </Card>
            );
          })}
        </ScrollView>

        {/* Filter Chips */}
        <View style={styles.filterBar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {STATUS_FILTERS.map((f) => {
              const isSelected = selectedFilter === f.id;
              return (
                <TouchableOpacity
                  key={f.id}
                  onPress={() => setSelectedFilter(f.id)}
                  style={[styles.filterChip, isSelected && styles.filterChipSelected]}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      isSelected && styles.filterChipTextSelected,
                    ]}
                  >
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Requests List */}
        <View style={styles.requestsSectionHeader}>
          <Text style={styles.sectionTitle}>
            {selectedFilter === 'all'
              ? 'All Requests'
              : `${selectedFilter.charAt(0).toUpperCase() + selectedFilter.slice(1)} Requests`}
          </Text>
          <Text style={styles.requestsCountText}>
            {filteredRequests.length} request{filteredRequests.length === 1 ? '' : 's'}
          </Text>
        </View>

        {isLoading ? (
          <ActivityIndicator size="large" color={theme.colors.primary} style={{ marginVertical: 32 }} />
        ) : filteredRequests.length === 0 ? (
          <Card style={styles.emptyCard}>
            <MaterialCommunityIcons name="calendar-remove" size={40} color={theme.colors.textDim} />
            <Text style={styles.emptyTitle}>No Leave Requests Found</Text>
            <Text style={styles.emptySub}>
              {selectedFilter === 'all'
                ? 'You have not submitted any leave requests yet.'
                : `No requests with status "${selectedFilter}".`}
            </Text>
          </Card>
        ) : (
          filteredRequests.map((req) => {
            const canCancel =
              req.status === 'pending' ||
              (req.status === 'approved' && req.start_date > todayStr);

            return (
              <Card key={req.id} style={styles.requestCard}>
                <View style={styles.requestCardTop}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.requestNumberRow}>
                      <Text style={styles.requestNumber}>#{req.request_number}</Text>
                      {req.added_by_manager && (
                        <View style={styles.managerBadge}>
                          <Text style={styles.managerBadgeText}>Added by Manager</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.requestTypeTitle}>
                      {req.leave_type_label || req.leave_type_name || 'Leave'}
                    </Text>
                  </View>
                  {getStatusBadge(req.status)}
                </View>

                {/* Date & Duration Row */}
                <View style={styles.requestDatesRow}>
                  <MaterialCommunityIcons name="calendar-range" size={16} color="#eb0505" />
                  <Text style={styles.requestDatesText}>
                    {req.start_date} {req.start_date !== req.end_date ? `to ${req.end_date}` : ''}
                  </Text>
                  <View style={styles.durationBadge}>
                    <Text style={styles.durationBadgeText}>
                      {req.days_count} {req.days_count === 1 ? 'day' : 'days'}
                      {req.is_half_day ? ` (${req.half_day_period || 'half day'})` : ''}
                    </Text>
                  </View>
                </View>

                {/* Reason */}
                {req.reason ? (
                  <View style={styles.reasonBox}>
                    <Text style={styles.reasonLabel}>Reason:</Text>
                    <Text style={styles.reasonText}>{req.reason}</Text>
                  </View>
                ) : null}

                {/* Manager Note (if present) */}
                {req.manager_note ? (
                  <View
                    style={[
                      styles.managerNoteBox,
                      req.status === 'rejected' && styles.managerNoteBoxDanger,
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="comment-account-outline"
                      size={16}
                      color={req.status === 'rejected' ? theme.colors.primary : theme.colors.textMuted}
                      style={{ marginRight: 6 }}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.managerNoteTitle}>Manager Note:</Text>
                      <Text style={styles.managerNoteText}>{req.manager_note}</Text>
                    </View>
                  </View>
                ) : null}

                {/* Clashing Shifts Notice */}
                {req.clashing_shifts && req.clashing_shifts.length > 0 ? (
                  <View style={styles.clashNoticeBox}>
                    <MaterialCommunityIcons name="alert-outline" size={15} color="#f59e0b" style={{ marginRight: 6 }} />
                    <Text style={styles.clashNoticeText}>
                      {req.clashing_shifts.length} overlapping {req.clashing_shifts.length === 1 ? 'shift' : 'shifts'} excluded from rota.
                    </Text>
                  </View>
                ) : null}

                {/* Attachment Link */}
                {req.attachment_url && (
                  <View style={styles.attachmentLinkRow}>
                    <MaterialCommunityIcons name="paperclip" size={15} color="#eb0505" />
                    <Text style={styles.attachmentLinkText} numberOfLines={1}>
                      {req.attachment_name || 'View Attachment'}
                    </Text>
                  </View>
                )}

                {/* Cancel Button */}
                {canCancel && (
                  <View style={styles.cardActionsRow}>
                    <TouchableOpacity
                      onPress={() => handleCancelRequest(req)}
                      style={styles.cancelRequestBtn}
                      disabled={cancellingId === req.id}
                      activeOpacity={0.7}
                    >
                      {cancellingId === req.id ? (
                        <ActivityIndicator size="small" color="#eb0505" />
                      ) : (
                        <>
                          <MaterialCommunityIcons name="close" size={15} color="#eb0505" />
                          <Text style={styles.cancelRequestBtnText}>Cancel Request</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                )}
              </Card>
            );
          })
        )}

        {/* Permissions & Overtime Cover Data (merged from PermissionsScreen) */}
        <View style={[styles.sectionHeader, { marginTop: 18 }]}>
          <Text style={styles.sectionTitle}>Permissions & Overtime Cover</Text>
          <Text style={styles.sectionSub}>Hourly (1h–4h) & Half-Day Cover Requests</Text>
        </View>

        <View style={styles.permTabs}>
          <TouchableOpacity
            style={[styles.permTab, permTab === 'incoming' && styles.permTabActive]}
            onPress={() => setPermTab('incoming')}
          >
            <Text style={[styles.permTabText, permTab === 'incoming' && styles.permTabTextActive]}>
              Cover Requests {pendingIncomingPermCount > 0 ? `(${pendingIncomingPermCount})` : ''}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.permTab, permTab === 'mine' && styles.permTabActive]}
            onPress={() => setPermTab('mine')}
          >
            <Text style={[styles.permTabText, permTab === 'mine' && styles.permTabTextActive]}>
              My Permissions ({myPerms.length})
            </Text>
          </TouchableOpacity>
        </View>

        {(permTab === 'incoming' ? incomingPerms : myPerms).length === 0 ? (
          <Card style={styles.emptyCard}>
            <MaterialCommunityIcons
              name="clock-check-outline"
              size={38}
              color={theme.colors.textDim}
            />
            <Text style={styles.emptyTitle}>
              {permTab === 'incoming'
                ? 'No Cover Requests Found'
                : 'No Permission Requests Found'}
            </Text>
            <Text style={styles.emptySub}>
              {permTab === 'incoming'
                ? 'No cover requests from same-branch guards.'
                : 'Tap "+ Apply" above and switch to Permission to request cover.'}
            </Text>
          </Card>
        ) : (
          (permTab === 'incoming' ? incomingPerms : myPerms).map((item) => {
            const badge = getPermissionStatusBadge(item.status);
            const canRespond =
              permTab === 'incoming' &&
              item.status === 'pending_guard' &&
              item.my_response_status === 'pending';
            const canCancelPerm =
              permTab === 'mine' &&
              (item.status === 'pending_guard' || item.status === 'needs_admin');

            return (
              <Card key={`perm-${item.id}`} style={styles.requestCard}>
                <View style={styles.requestCardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.requestNumber}>#{item.request_number}</Text>
                    <Text style={styles.requestTypeTitle}>
                      {permTab === 'incoming'
                        ? `${item.guard_name} needs cover`
                        : item.duration_type === 'half_day'
                        ? 'Half Day Permission'
                        : `${item.hours}h Hourly Permission`}
                    </Text>
                    {item.shift_name ? (
                      <Text style={styles.sectionSub}>{item.shift_name}</Text>
                    ) : null}
                  </View>
                  <View style={[styles.permBadge, { backgroundColor: badge.bg }]}>
                    <Text style={[styles.permBadgeText, { color: badge.color }]}>{badge.label}</Text>
                  </View>
                </View>

                <View style={styles.requestDatesRow}>
                  <MaterialCommunityIcons name="calendar-clock" size={16} color={theme.colors.primary} />
                  <Text style={styles.requestDatesText}>
                    {item.permission_date} • {formatShiftRangeInZone(item.start_time, item.end_time, resolveBranchTimeZone(item, user?.branch), item.permission_date)} ({item.hours}h)
                  </Text>
                </View>

                {item.branch_name ? (
                  <View style={styles.permMetaRow}>
                    <MaterialCommunityIcons
                      name="map-marker-outline"
                      size={15}
                      color={theme.colors.textMuted}
                    />
                    <Text style={styles.permMetaText}>{item.branch_name}</Text>
                  </View>
                ) : null}

                <View style={styles.reasonBox}>
                  <Text style={styles.reasonLabel}>Reason:</Text>
                  <Text style={styles.reasonText}>{item.reason}</Text>
                </View>

                {item.assigned_guard_name ? (
                  <View style={styles.permAssignedBox}>
                    <MaterialCommunityIcons
                      name="account-check"
                      size={16}
                      color={theme.colors.success}
                    />
                    <Text style={styles.permAssignedText}>
                      Covered by: {item.assigned_guard_name} (
                      {item.assignment_source === 'guard_accepted'
                        ? 'Accepted'
                        : 'Admin Assigned'}
                      )
                    </Text>
                  </View>
                ) : null}

                {canRespond && (
                  <View style={styles.permActionsRow}>
                    <TouchableOpacity
                      style={styles.permDeclineBtn}
                      disabled={actingPermId === item.id}
                      onPress={() => handlePermissionRespond(item, 'decline')}
                    >
                      <Text style={styles.permDeclineText}>Decline</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.permAcceptBtn}
                      disabled={actingPermId === item.id}
                      onPress={() => handlePermissionRespond(item, 'accept')}
                    >
                      {actingPermId === item.id ? (
                        <ActivityIndicator size="small" color={theme.colors.textOnPrimary} />
                      ) : (
                        <Text style={styles.permAcceptText}>Accept (Overtime)</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                )}

                {canCancelPerm && (
                  <View style={styles.cardActionsRow}>
                    <TouchableOpacity
                      onPress={() => handleCancelPermission(item)}
                      style={styles.cancelRequestBtn}
                      disabled={actingPermId === item.id}
                      activeOpacity={0.7}
                    >
                      {actingPermId === item.id ? (
                        <ActivityIndicator size="small" color={theme.colors.primary} />
                      ) : (
                        <>
                          <MaterialCommunityIcons name="close" size={15} color={theme.colors.primary} />
                          <Text style={styles.cancelRequestBtnText}>Cancel Permission</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                )}
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Apply Leave Modal */}
      <ApplyLeaveModal
        visible={isApplyModalVisible}
        onClose={() => setIsApplyModalVisible(false)}
        onSuccess={loadData}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  leaveBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
    borderLeftWidth: 4,
    borderLeftColor: theme.colors.primary,
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  leaveBannerIconBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  leaveBannerContent: {
    flex: 1,
  },
  leaveBannerTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
  },
  leaveBannerSubtitle: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  leaveBannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 4,
  },
  leaveBannerBtnText: {
    color: theme.colors.textOnPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  errorCard: {
    backgroundColor: theme.colors.dangerBg,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.primary,
    padding: 12,
    marginBottom: 12,
  },
  errorText: {
    color: theme.colors.primary,
    fontSize: 13,
    fontWeight: '600',
  },
  pendingQueueCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
  },
  pendingQueueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  pendingBadgeIcon: {
    width: 32,
    height: 32,
    borderRadius: 6,
    backgroundColor: theme.colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  pendingQueueTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  pendingQueueSub: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginTop: 1,
  },
  pendingItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.backgroundDarker,
    padding: 10,
    borderRadius: 6,
    marginTop: 6,
  },
  pendingItemDates: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
  },
  pendingItemType: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  pendingItemError: {
    fontSize: 10,
    color: theme.colors.primary,
    marginTop: 2,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 4,
    marginLeft: 8,
  },
  retryBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textOnPrimary,
  },
  sectionHeader: {
    marginTop: 4,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.text,
  },
  sectionSub: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 1,
  },
  balancesContainer: {
    flexDirection: 'row',
    paddingVertical: 4,
    gap: 10,
  },
  balanceCard: {
    width: 175,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    padding: 12,
  },
  balanceCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  balanceTypeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
    flex: 1,
    marginRight: 6,
  },
  remainingBigRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginVertical: 4,
  },
  remainingBigNumber: {
    fontSize: 26,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  remainingBigLabel: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginLeft: 6,
  },
  balanceStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginTop: 8,
  },
  balanceStatCol: {
    alignItems: 'center',
    flex: 1,
  },
  balanceStatNum: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.text,
  },
  balanceStatLabel: {
    fontSize: 9,
    color: theme.colors.textMuted,
    marginTop: 1,
  },
  balanceStatDivider: {
    width: 1,
    backgroundColor: theme.colors.border,
  },
  unlimitedBox: {
    marginVertical: 14,
  },
  unlimitedText: {
    fontSize: 20,
    fontWeight: '700',
    color: theme.colors.text,
  },
  unlimitedSub: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  filterBar: {
    marginTop: 14,
    marginBottom: 6,
  },
  filterChip: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginRight: 8,
  },
  filterChipSelected: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  filterChipText: {
    fontSize: 12,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  filterChipTextSelected: {
    color: theme.colors.textOnPrimary,
  },
  requestsSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: 10,
    marginBottom: 8,
  },
  requestsCountText: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 36,
    backgroundColor: theme.colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginTop: 10,
  },
  emptySub: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 4,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  requestCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
  },
  requestCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  requestNumberRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  requestNumber: {
    fontSize: 11,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  managerBadge: {
    backgroundColor: theme.colors.primaryMuted,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginLeft: 6,
  },
  managerBadgeText: {
    fontSize: 9,
    color: theme.colors.primary,
    fontWeight: '600',
  },
  requestTypeTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginTop: 2,
  },
  requestDatesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 4,
  },
  requestDatesText: {
    fontSize: 13,
    color: theme.colors.text,
    marginLeft: 6,
    fontWeight: '500',
  },
  durationBadge: {
    backgroundColor: theme.colors.backgroundDarker,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  durationBadgeText: {
    fontSize: 11,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  reasonBox: {
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 6,
    padding: 8,
    marginTop: 6,
  },
  reasonLabel: {
    fontSize: 10,
    color: theme.colors.textMuted,
    fontWeight: '600',
    marginBottom: 2,
  },
  reasonText: {
    fontSize: 12,
    color: theme.colors.text,
  },
  managerNoteBox: {
    flexDirection: 'row',
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 6,
    padding: 8,
    marginTop: 6,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.borderLight,
  },
  managerNoteBoxDanger: {
    borderLeftColor: theme.colors.primary,
    backgroundColor: theme.colors.dangerBg,
  },
  managerNoteTitle: {
    fontSize: 10,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  managerNoteText: {
    fontSize: 12,
    color: theme.colors.text,
    marginTop: 1,
  },
  clashNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.warningBg,
    borderRadius: 6,
    padding: 6,
    marginTop: 6,
  },
  clashNoticeText: {
    fontSize: 11,
    color: theme.colors.warning,
    flex: 1,
  },
  attachmentLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  attachmentLinkText: {
    fontSize: 11,
    color: theme.colors.primary,
    marginLeft: 4,
  },
  cardActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    marginTop: 10,
    paddingTop: 10,
  },
  cancelRequestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.primary,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 4,
  },
  cancelRequestBtnText: {
    fontSize: 12,
    color: theme.colors.primary,
    fontWeight: '600',
  },
  floatingButtonContainer: {
    position: 'absolute',
    right: 20,
    zIndex: 99,
  },
  floatingApplyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 24,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 5,
    elevation: 6,
  },
  floatingApplyText: {
    color: theme.colors.textOnPrimary,
    fontWeight: '700',
    fontSize: 14,
  },
  permTabs: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  permTab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
  },
  permTabActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  permTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  permTabTextActive: {
    color: theme.colors.textOnPrimary,
    fontWeight: '700',
  },
  permBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  permBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  permMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  permMetaText: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  permAssignedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    borderRadius: 8,
    backgroundColor: theme.colors.successBg,
    marginTop: 4,
  },
  permAssignedText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.success,
  },
  permActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  permDeclineBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
  },
  permDeclineText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  permAcceptBtn: {
    flex: 1.4,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
  },
  permAcceptText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textOnPrimary,
  },
});
