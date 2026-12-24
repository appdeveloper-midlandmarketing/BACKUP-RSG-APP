import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { useAuth } from '../../context/AuthContext';
import type { PayQueryStatus, PayQueryTicket, PendingPayQueryItem } from './types';
import {
  formatDateTimeCompact,
  formatShortDayDate,
  formatWeekRange,
  getQueryCategoryLabel,
  getQueryStatusMeta,
} from './utils';
import { formatPayrollApiError, isForbiddenPayrollError, payrollMobileApi } from './api';
import { payrollStorage } from './storage';
import { payrollSyncManager } from './syncManager';
import { subscribePayrollDataChanged } from './navigationBridge';
import { PayrollListSkeleton } from './PayrollSkeleton';
import { resolveBranchTimeZone } from '../../utils/timezone';

interface MyPayQueriesScreenProps {
  navigation: {
    navigate: (screen: string, params?: Record<string, any>) => void;
    goBack: () => void;
  };
}

type QueryFilter = 'ALL' | 'OPEN' | 'ANSWERED' | 'RESOLVED';

const FILTER_TABS: { key: QueryFilter; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'OPEN', label: 'Open' },
  { key: 'ANSWERED', label: 'Answered' },
  { key: 'RESOLVED', label: 'Resolved' },
];

export const MyPayQueriesScreen: React.FC<MyPayQueriesScreenProps> = ({ navigation }) => {
  const { user } = useAuth();
  const userId = user?.id ? String(user.id) : '';
  const branchTz = useMemo(() => resolveBranchTimeZone(user?.branch), [user?.branch]);

  const [filter, setFilter] = useState<QueryFilter>('ALL');
  const [tickets, setTickets] = useState<PayQueryTicket[]>([]);
  const [pendingUploads, setPendingUploads] = useState<PendingPayQueryItem[]>([]);
  const [seenMap, setSeenMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [forbiddenMsg, setForbiddenMsg] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [usingCache, setUsingCache] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadQueries = useCallback(
    async (isRefresh = false) => {
      if (!userId) return;
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);
      setForbiddenMsg(null);

      try {
        const [queue, seen] = await Promise.all([
          payrollStorage.getPendingUploads(userId),
          payrollStorage.getSeenReplyMap(userId),
        ]);
        if (mountedRef.current) {
          setPendingUploads(queue.filter((item) => item.kind === 'create_ticket'));
          setSeenMap(seen);
        }

        await payrollSyncManager.checkAndSync().catch(() => undefined);

        const refreshedQueue = await payrollStorage.getPendingUploads(userId);
        if (mountedRef.current) {
          setPendingUploads(refreshedQueue.filter((item) => item.kind === 'create_ticket'));
        }

        const ticketList = await payrollMobileApi.listMyTickets();
        await payrollStorage.cacheTickets(userId, ticketList);

        if (!mountedRef.current) return;
        setTickets(ticketList);
        setUsingCache(false);
        setLastUpdatedAt(new Date().toISOString());
      } catch (err: any) {
        if (!mountedRef.current) return;

        if (isForbiddenPayrollError(err)) {
          setForbiddenMsg(
            formatPayrollApiError(err, 'You do not have permission to view pay queries.')
          );
          return;
        }

        const cached = await payrollStorage.getCachedTickets(userId);
        if (cached && mountedRef.current) {
          setTickets(cached.tickets);
          setLastUpdatedAt(cached.cached_at);
          setUsingCache(true);
        } else {
          setErrorMsg(formatPayrollApiError(err, 'Could not load pay queries.'));
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [userId]
  );

  useEffect(() => {
    loadQueries(false);
    const unsubSync = payrollSyncManager.subscribe(() => {
      loadQueries(false);
    });
    const unsubData = subscribePayrollDataChanged(() => {
      loadQueries(false);
    });
    return () => {
      unsubSync();
      unsubData();
    };
  }, [loadQueries]);

  const filteredTickets = useMemo(() => {
    if (filter === 'ALL') return tickets;
    if (filter === 'OPEN') {
      return tickets.filter((t) =>
        (['OPEN', 'IN_REVIEW', 'REOPENED'] as PayQueryStatus[]).includes(t.status)
      );
    }
    return tickets.filter((t) => t.status === filter);
  }, [filter, tickets]);

  const handleRetryPending = async (item: PendingPayQueryItem) => {
    if (!userId) return;
    setSyncingId(item.id);
    try {
      await payrollSyncManager.syncItem(userId, item.id, true);
      await loadQueries(false);
    } finally {
      if (mountedRef.current) setSyncingId(null);
    }
  };

  const handleDiscardPending = async (id: string) => {
    if (!userId) return;
    await payrollStorage.removePendingUpload(userId, id);
    const nextQueue = await payrollStorage.getPendingUploads(userId);
    if (mountedRef.current) {
      setPendingUploads(nextQueue.filter((item) => item.kind === 'create_ticket'));
    }
  };

  const renderTargetLabel = (t: PayQueryTicket): string => {
    if (t.work_date) return `Day: ${formatShortDayDate(t.work_date)}`;
    if (t.period_start_date && t.period_end_date) {
      return `Week: ${formatWeekRange(t.period_start_date, t.period_end_date)}`;
    }
    return 'General query';
  };

  const hasUnreadAdminReply = (t: PayQueryTicket): boolean => {
    if (t.last_reply_role !== 'admin' || !t.last_reply_at) return false;
    const seenAt = seenMap[t.id];
    return !seenAt || seenAt < t.last_reply_at;
  };

  const renderPendingSection = () => {
    if (pendingUploads.length === 0) return null;
    return (
      <View style={styles.pendingSection}>
        <Text style={styles.pendingSectionTitle}>
          Pending upload ({pendingUploads.length})
        </Text>
        <Text style={styles.pendingSectionHint}>
          Not sent to payroll yet. Will upload automatically when online.
        </Text>
        {pendingUploads.map((item) => {
          const busy = syncingId === item.id || item.is_syncing;
          return (
            <Card key={item.id} style={styles.pendingCard}>
              <View style={styles.rowBetween}>
                <View style={styles.pendingBadge}>
                  <MaterialCommunityIcons
                    name={item.needs_attention ? 'alert-circle-outline' : 'cloud-upload-outline'}
                    size={15}
                    color={item.needs_attention ? theme.colors.danger : theme.colors.warning}
                  />
                  <Text
                    style={[
                      styles.pendingBadgeText,
                      item.needs_attention && { color: theme.colors.danger },
                    ]}
                  >
                    {item.needs_attention ? 'Needs attention' : 'Pending upload'}
                  </Text>
                </View>
                <Text style={styles.timeText}>{formatDateTimeCompact(item.created_at, branchTz)}</Text>
              </View>

              <Text style={styles.ticketTitle}>
                {item.subject || getQueryCategoryLabel(item.category || 'other')}
              </Text>
              <Text style={styles.targetText}>
                {item.work_date
                  ? `Day: ${formatShortDayDate(item.work_date)}`
                  : item.period_id
                  ? 'Selected pay week'
                  : 'General query'}
              </Text>
              <Text style={styles.previewText} numberOfLines={2}>
                {item.message}
              </Text>
              {item.last_error ? (
                <Text style={styles.pendingError}>{item.last_error}</Text>
              ) : null}

              <View style={styles.pendingActions}>
                <Button
                  title={busy ? 'Retrying...' : 'Retry Now'}
                  variant="secondary"
                  size="sm"
                  isLoading={busy}
                  disabled={busy}
                  onPress={() => handleRetryPending(item)}
                />
                <Button
                  title="Discard"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onPress={() => handleDiscardPending(item.id)}
                />
              </View>
            </Card>
          );
        })}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <Header
        title="My Queries"
        subtitle="Questions about your pay"
        onPressBack={() => navigation.goBack()}
        rightAction={
          <TouchableOpacity
            onPress={() => navigation.navigate('RaisePayQuery')}
            style={styles.newBtn}
          >
            <MaterialCommunityIcons name="plus" size={20} color={theme.colors.textOnPrimary} />
            <Text style={styles.newBtnText}>Ask</Text>
          </TouchableOpacity>
        }
      />

      <View style={styles.filterBar}>
        {FILTER_TABS.map((tab) => {
          const active = filter === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setFilter(tab.key)}
              style={[styles.filterTab, active && styles.filterTabActive]}
            >
              <Text style={[styles.filterTabText, active && styles.filterTabTextActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {usingCache && lastUpdatedAt ? (
        <View style={styles.offlineBar}>
          <MaterialCommunityIcons name="cloud-off-outline" size={16} color={theme.colors.warning} />
          <Text style={styles.offlineBarText}>
            Offline view • Last updated {formatDateTimeCompact(lastUpdatedAt, branchTz)}
          </Text>
        </View>
      ) : null}

      {forbiddenMsg ? (
        <View style={styles.centerState}>
          <Card style={styles.errorCard}>
            <Text style={styles.errorTitle}>Access Denied (403)</Text>
            <Text style={styles.errorText}>{forbiddenMsg}</Text>
          </Card>
        </View>
      ) : loading && !refreshing && tickets.length === 0 ? (
        <View style={styles.skeletonWrap}>
          <PayrollListSkeleton rows={4} />
        </View>
      ) : (
        <FlatList
          data={filteredTickets}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => loadQueries(true)}
              tintColor={theme.colors.primary}
            />
          }
          ListHeaderComponent={
            <>
              {errorMsg ? (
                <Card style={styles.errorCard}>
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </Card>
              ) : null}
              {renderPendingSection()}
            </>
          }
          ListEmptyComponent={
            pendingUploads.length === 0 ? (
              <Card style={styles.emptyCard}>
                <MaterialCommunityIcons
                  name="message-question-outline"
                  size={36}
                  color={theme.colors.textDim}
                />
                <Text style={styles.emptyTitle}>No pay queries yet</Text>
                <Text style={styles.emptySubtitle}>
                  If something looks wrong on your pay, tap "Ask" or open any day in My Pay to
                  send a question.
                </Text>
                <Button
                  title="Ask Payroll a Question"
                  variant="primary"
                  size="md"
                  onPress={() => navigation.navigate('RaisePayQuery')}
                />
              </Card>
            ) : undefined
          }
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const statusMeta = getQueryStatusMeta(item.status);
            const unread = hasUnreadAdminReply(item);
            const lastReplyIso = item.last_reply_at || item.updated_at;

            return (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => navigation.navigate('PayQueryDetail', { ticketId: item.id })}
              >
                <Card
                  style={{
                    ...styles.ticketCard,
                    ...(unread ? styles.ticketCardUnread : {}),
                  }}
                >
                  <View style={styles.rowBetween}>
                    <View
                      style={[
                        styles.statusChip,
                        {
                          backgroundColor: statusMeta.bgColor,
                          borderColor: statusMeta.borderColor,
                        },
                      ]}
                    >
                      <Text style={[styles.statusChipText, { color: statusMeta.textColor }]}>
                        {statusMeta.label}
                      </Text>
                    </View>

                    {unread ? (
                      <View style={styles.unreadPill}>
                        <Text style={styles.unreadPillText}>New reply</Text>
                      </View>
                    ) : null}
                  </View>

                  <Text style={styles.ticketTitle}>
                    {item.subject || getQueryCategoryLabel(item.category)}
                  </Text>
                  <Text style={styles.targetText}>
                    {getQueryCategoryLabel(item.category)} • {renderTargetLabel(item)}
                  </Text>
                  <Text style={styles.timeText}>
                    Last reply: {formatDateTimeCompact(lastReplyIso, branchTz)}
                  </Text>
                </Card>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
  },
  newBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: theme.colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  newBtnText: {
    color: theme.colors.textOnPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  filterBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  filterTab: {
    flex: 1,
    minHeight: 38,
    borderRadius: 8,
    backgroundColor: theme.colors.surfaceHover,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterTabActive: {
    backgroundColor: theme.colors.primary,
  },
  filterTabText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textMuted,
  },
  filterTabTextActive: {
    color: theme.colors.textOnPrimary,
  },
  offlineBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: theme.colors.warningBg,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.warningBorder,
  },
  offlineBarText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.warning,
  },
  skeletonWrap: {
    padding: 16,
  },
  centerState: {
    padding: 16,
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
    gap: 10,
  },
  pendingSection: {
    gap: 8,
    marginBottom: 8,
  },
  pendingSectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
  },
  pendingSectionHint: {
    fontSize: 13,
    color: theme.colors.textMuted,
  },
  pendingCard: {
    borderColor: theme.colors.warningBorder,
    backgroundColor: theme.colors.surface,
    gap: 6,
  },
  pendingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: theme.colors.warningBg,
  },
  pendingBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.warning,
  },
  pendingError: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.danger,
  },
  pendingActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  ticketCard: {
    gap: 6,
  },
  ticketCardUnread: {
    borderColor: theme.colors.primary,
    borderWidth: 1.5,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  unreadPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: theme.colors.primary,
  },
  unreadPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: theme.colors.textOnPrimary,
  },
  ticketTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.text,
  },
  targetText: {
    fontSize: 13,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  previewText: {
    fontSize: 14,
    color: theme.colors.text,
  },
  timeText: {
    fontSize: 12,
    color: theme.colors.textDim,
  },
  errorCard: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
    marginBottom: 10,
  },
  errorTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.danger,
    marginBottom: 4,
  },
  errorText: {
    fontSize: 14,
    color: theme.colors.danger,
    fontWeight: '600',
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 28,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.text,
  },
  emptySubtitle: {
    fontSize: 14,
    color: theme.colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 4,
  },
});
