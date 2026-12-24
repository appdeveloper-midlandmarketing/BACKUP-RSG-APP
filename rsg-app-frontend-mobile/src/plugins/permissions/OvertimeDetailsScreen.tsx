import React, { useCallback, useMemo, useState } from 'react';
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
import { useAuth } from '../../context/AuthContext';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { Badge } from '../../components/common/Badge';
import { permissionsApi } from './api';
import type { PermissionRequest } from './types';
import { formatShiftRangeInZone, resolveBranchTimeZone } from '../../utils/timezone';

export const OvertimeDetailsScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const [incoming, setIncoming] = useState<PermissionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const inc = await permissionsApi.getIncomingRequests();
      setIncoming(inc);
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Failed to load overtime details');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const assignedOvertime = useMemo(
    () =>
      incoming.filter(
        (p) => p.status === 'assigned' && (!user?.id || p.assigned_guard_id === user.id)
      ),
    [incoming, user?.id]
  );

  const pendingOffers = useMemo(
    () =>
      incoming.filter(
        (p) => p.status === 'pending_guard' && p.my_response_status === 'pending'
      ),
    [incoming]
  );

  const totalHours = useMemo(
    () => assignedOvertime.reduce((sum, p) => sum + Number(p.hours || 0), 0),
    [assignedOvertime]
  );

  const handleRespond = async (item: PermissionRequest, action: 'accept' | 'decline') => {
    setActingId(item.id);
    try {
      await permissionsApi.respondToRequest(item.id, action);
      await loadData();
      const itemTz = resolveBranchTimeZone(item, user?.branch);
      const rangeStr = formatShiftRangeInZone(item.start_time, item.end_time, itemTz, item.permission_date);
      AppAlert.alert(
        action === 'accept' ? 'Overtime Assigned' : 'Declined',
        action === 'accept'
          ? `Overtime shift (${rangeStr}) on ${item.permission_date} is now assigned to you.`
          : 'Your response has been recorded.'
      );
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Action failed');
    } finally {
      setActingId(null);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
      <Header
        title="Overtime Details"
        subtitle="Assigned Overtime Shifts & Offers"
        onPressBack={() => navigation.goBack()}
        showProfileButton={false}
      />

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
                loadData();
              }}
              tintColor={theme.colors.primary}
            />
          }
        >
          {/* Summary */}
          <View style={styles.summaryRow}>
            <Card style={styles.summaryCard}>
              <Text style={styles.summaryValue}>{assignedOvertime.length}</Text>
              <Text style={styles.summaryLabel}>Overtime Shifts</Text>
            </Card>
            <Card style={styles.summaryCard}>
              <Text style={styles.summaryValue}>{totalHours.toFixed(1)}h</Text>
              <Text style={styles.summaryLabel}>Total OT Hours</Text>
            </Card>
            <Card style={styles.summaryCard}>
              <Text style={[styles.summaryValue, { color: theme.colors.warning }]}>
                {pendingOffers.length}
              </Text>
              <Text style={styles.summaryLabel}>Pending Offers</Text>
            </Card>
          </View>

          {/* Pending Offers */}
          {pendingOffers.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Pending Overtime Offers</Text>
              {pendingOffers.map((item) => (
                <Card key={`offer-${item.id}`} style={styles.card} highlightBorder>
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>
                        Cover for {item.guard_name}
                      </Text>
                      <Text style={styles.cardSub}>
                        {item.branch_name || 'Same Branch'}
                        {item.shift_name ? ` • ${item.shift_name}` : ''}
                      </Text>
                    </View>
                    <Badge label="Overtime Offer" variant="warning" />
                  </View>

                  <View style={styles.metaRow}>
                    <View style={styles.metaChip}>
                      <MaterialCommunityIcons
                        name="calendar-outline"
                        size={15}
                        color={theme.colors.primary}
                      />
                      <Text style={styles.metaChipText}>{item.permission_date}</Text>
                    </View>
                    <View style={styles.metaChip}>
                      <MaterialCommunityIcons
                        name="clock-outline"
                        size={15}
                        color={theme.colors.primary}
                      />
                      <Text style={styles.metaChipText}>
                        {formatShiftRangeInZone(item.start_time, item.end_time, resolveBranchTimeZone(item, user?.branch), item.permission_date)} ({item.hours}h)
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.reasonText}>Reason: {item.reason}</Text>

                  <View style={styles.actionsRow}>
                    <TouchableOpacity
                      style={styles.declineBtn}
                      disabled={actingId === item.id}
                      onPress={() => handleRespond(item, 'decline')}
                    >
                      <Text style={styles.declineBtnText}>Reject</Text>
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
                </Card>
              ))}
            </View>
          )}

          {/* Assigned Overtime Shifts */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Assigned Overtime Shifts</Text>
            {assignedOvertime.length === 0 ? (
              <Card style={styles.emptyCard}>
                <MaterialCommunityIcons
                  name="clock-check-outline"
                  size={38}
                  color={theme.colors.textDim}
                />
                <Text style={styles.emptyTitle}>No overtime shifts assigned yet</Text>
                <Text style={styles.emptySub}>
                  Accepted overtime cover requests will appear here and on your Calendar below your regular shift.
                </Text>
              </Card>
            ) : (
              assignedOvertime.map((item) => (
                <Card key={`ot-${item.id}`} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>
                        Overtime Shift{item.shift_name ? ` (${item.shift_name})` : ''}
                      </Text>
                      <Text style={styles.cardSub}>
                        {item.branch_name || 'Site Assignment'} • Covering {item.guard_name}
                      </Text>
                    </View>
                    <Badge label="Overtime" variant="success" />
                  </View>

                  <View style={styles.metaRow}>
                    <View style={styles.metaChip}>
                      <MaterialCommunityIcons
                        name="calendar-outline"
                        size={15}
                        color={theme.colors.primary}
                      />
                      <Text style={styles.metaChipText}>{item.permission_date}</Text>
                    </View>
                    <View style={styles.metaChip}>
                      <MaterialCommunityIcons
                        name="clock-outline"
                        size={15}
                        color={theme.colors.primary}
                      />
                      <Text style={styles.metaChipText}>
                        {formatShiftRangeInZone(item.start_time, item.end_time, resolveBranchTimeZone(item, user?.branch), item.permission_date)}
                      </Text>
                    </View>
                    <View style={styles.metaChip}>
                      <MaterialCommunityIcons
                        name="timer-outline"
                        size={15}
                        color={theme.colors.ink}
                      />
                      <Text style={styles.metaChipText}>{item.hours}h OT</Text>
                    </View>
                  </View>
                </Card>
              ))
            )}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    padding: 16,
    gap: 16,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  summaryCard: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 8,
  },
  summaryValue: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  summaryLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textMuted,
    marginTop: 4,
    textAlign: 'center',
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
  },
  card: {
    padding: 14,
    gap: 10,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
  },
  cardSub: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.backgroundDarker,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  metaChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.text,
  },
  reasonText: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  declineBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
  },
  declineBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  acceptBtn: {
    flex: 1.4,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
  },
  acceptBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textOnPrimary,
  },
  emptyCard: {
    alignItems: 'center',
    padding: 28,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
  },
  emptySub: {
    fontSize: 12,
    color: theme.colors.textMuted,
    textAlign: 'center',
  },
});
