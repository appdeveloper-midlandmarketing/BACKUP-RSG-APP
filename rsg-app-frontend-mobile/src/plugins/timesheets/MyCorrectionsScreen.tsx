import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { timesheetsApi } from './api';
import { timesheetsStorage } from './storage';
import { timesheetsSyncManager } from './syncManager';
import type {
  CorrectionStatus,
  PendingCorrectionUpload,
  TimesheetCorrection,
} from './types';

const STATUS_FILTERS: Array<{ id: 'all' | CorrectionStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
];

export const MyCorrectionsScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const { horizontalPadding } = useResponsiveLayout();

  const [corrections, setCorrections] = useState<TimesheetCorrection[]>([]);
  const [pendingUploads, setPendingUploads] = useState<PendingCorrectionUpload[]>([]);
  const [filter, setFilter] = useState<'all' | CorrectionStatus>('all');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const loadCorrections = useCallback(async () => {
    setServerError(null);
    try {
      const [res, offlineList] = await Promise.all([
        timesheetsApi.getMyCorrections({ limit: 100 }),
        timesheetsStorage.getPendingCorrections(),
      ]);
      setCorrections(res.corrections || []);
      setPendingUploads(offlineList);
      await timesheetsStorage.cacheMyCorrections(res.corrections || []);
    } catch (err: any) {
      const msg = err?.message || 'Unable to load correction requests.';
      setServerError(msg);
      const [cached, offlineList] = await Promise.all([
        timesheetsStorage.getCachedMyCorrections(),
        timesheetsStorage.getPendingCorrections(),
      ]);
      setCorrections(cached);
      setPendingUploads(offlineList);
    } finally {
      setIsLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCorrections();
    }, [loadCorrections])
  );

  useEffect(() => {
    const unsub = timesheetsSyncManager.subscribe((list) => {
      setPendingUploads(list);
    });
    return unsub;
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await timesheetsSyncManager.checkAndSync();
    await loadCorrections();
  };

  const handleManualRetry = async (item: PendingCorrectionUpload) => {
    setRetryingId(item.id);
    try {
      const res = await timesheetsSyncManager.syncItem(item.id, true);
      if (res.success) {
        Alert.alert('Uploaded', 'Correction request submitted to the server.');
        await loadCorrections();
      } else {
        Alert.alert('Upload Failed', res.error || 'Server rejected the request.');
      }
    } finally {
      setRetryingId(null);
    }
  };

  const handleDiscardPending = (item: PendingCorrectionUpload) => {
    Alert.alert(
      'Discard Pending Correction',
      `Remove offline correction for ${item.date}?`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: async () => {
            await timesheetsSyncManager.discardPending(item.id);
          },
        },
      ]
    );
  };

  const filteredCorrections = useMemo(() => {
    if (filter === 'all') return corrections;
    return corrections.filter((c) => c.status === filter);
  }, [corrections, filter]);

  const getStatusBadge = (status: CorrectionStatus) => {
    switch (status) {
      case 'approved':
        return <Badge label="Approved" variant="success" />;
      case 'rejected':
        return <Badge label="Rejected" variant="danger" />;
      default:
        return <Badge label="Pending" variant="warning" />;
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom', 'left', 'right']}>
      <Header
        title="My Corrections"
        subtitle="Correction Requests & Manager Notes"
        onPressBack={() => navigation.goBack()}
        onPressProfile={() => navigation.navigate('More')}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingHorizontal: horizontalPadding,
            paddingBottom: Math.max(insets.bottom, 16) + 24,
          },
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
            <View style={styles.errorRow}>
              <MaterialCommunityIcons
                name="alert-circle-outline"
                size={20}
                color={theme.colors.danger}
              />
              <Text style={styles.errorText}>{serverError}</Text>
            </View>
            <Button
              title="Retry"
              size="sm"
              variant="outline"
              onPress={loadCorrections}
              style={styles.retryInlineBtn}
            />
          </Card>
        )}

        {/* Offline Pending Upload Section */}
        {pendingUploads.length > 0 && (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionTitle}>
              Pending Upload ({pendingUploads.length})
            </Text>
            {pendingUploads.map((item) => (
              <Card
                key={item.id}
                style={styles.pendingCard}
                highlightBorder={item.needs_attention}
              >
                <View style={styles.cardTopRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardDate}>{item.date}</Text>
                    <Text style={styles.cardSub}>
                      {item.shift_name || 'Shift Correction'}
                    </Text>
                  </View>
                  <Badge
                    label={item.needs_attention ? 'Rejected (4xx)' : 'Pending upload'}
                    variant={item.needs_attention ? 'danger' : 'warning'}
                  />
                </View>

                <Text style={styles.timesText}>
                  Requested: {item.requested_check_in} – {item.requested_check_out}
                  {item.requested_break_minutes > 0
                    ? ` (Break ${item.requested_break_minutes}m)`
                    : ''}
                </Text>
                <Text style={styles.reasonText}>Reason: {item.reason}</Text>

                {item.last_error && (
                  <View style={styles.noteBoxDanger}>
                    <Text style={styles.noteBoxDangerText}>
                      {item.needs_attention
                        ? `Server rejected (won't auto-retry): ${item.last_error}`
                        : `Waiting to retry (attempt ${item.retry_count}): ${item.last_error}`}
                    </Text>
                  </View>
                )}

                <View style={styles.pendingActionsRow}>
                  <Button
                    title={retryingId === item.id ? 'Sending...' : 'Retry Now'}
                    size="md"
                    variant="primary"
                    isLoading={retryingId === item.id}
                    disabled={retryingId === item.id}
                    onPress={() => handleManualRetry(item)}
                    style={{ flex: 1 }}
                  />
                  <Button
                    title="Discard"
                    size="md"
                    variant="outline"
                    disabled={retryingId === item.id}
                    onPress={() => handleDiscardPending(item)}
                  />
                </View>
              </Card>
            ))}
          </View>
        )}

        {/* Filter Pills */}
        <View style={styles.filterRow}>
          {STATUS_FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <TouchableOpacity
                key={f.id}
                onPress={() => setFilter(f.id)}
                style={[styles.filterPill, active && styles.filterPillActive]}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {isLoading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={styles.loadingText}>Loading your corrections...</Text>
          </View>
        ) : filteredCorrections.length === 0 ? (
          <Card style={styles.emptyCard}>
            <MaterialCommunityIcons
              name="clipboard-check-outline"
              size={40}
              color={theme.colors.textDim}
            />
            <Text style={styles.emptyTitle}>No correction requests</Text>
            <Text style={styles.emptySubtitle}>
              Tap any day on My Timesheet to request a time correction.
            </Text>
          </Card>
        ) : (
          filteredCorrections.map((c) => (
            <Card key={c.id} style={styles.correctionCard}>
              <View style={styles.cardTopRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardDate}>{c.work_date}</Text>
                  {c.week_start && (
                    <Text style={styles.cardSub}>
                      Week {c.week_start} – {c.week_end}
                    </Text>
                  )}
                </View>
                {getStatusBadge(c.status)}
              </View>

              <View style={styles.timesCompareBox}>
                <View style={styles.timeCol}>
                  <Text style={styles.timeColLabel}>Recorded</Text>
                  <Text style={styles.timeColValueMuted}>
                    {c.original_check_in || '--:--'} – {c.original_check_out || 'MISSING'}
                  </Text>
                </View>
                <MaterialCommunityIcons
                  name="arrow-right"
                  size={18}
                  color={theme.colors.textMuted}
                />
                <View style={styles.timeCol}>
                  <Text style={styles.timeColLabel}>Requested</Text>
                  <Text style={styles.timeColValue}>
                    {c.requested_check_in} – {c.requested_check_out}
                  </Text>
                </View>
              </View>

              <Text style={styles.reasonText}>Reason: {c.reason}</Text>

              {c.manager_note ? (
                <View style={styles.managerNoteBox}>
                  <View style={styles.managerNoteHeader}>
                    <MaterialCommunityIcons
                      name="message-text-outline"
                      size={15}
                      color={theme.colors.ink}
                    />
                    <Text style={styles.managerNoteLabel}>
                      Manager Note{c.reviewer_name ? ` (${c.reviewer_name})` : ''}
                    </Text>
                  </View>
                  <Text style={styles.managerNoteText}>{c.manager_note}</Text>
                </View>
              ) : null}
            </Card>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
  },
  scrollContent: {
    paddingTop: theme.spacing.base,
  },
  errorCard: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
    marginBottom: theme.spacing.md,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  errorText: {
    flex: 1,
    color: theme.colors.danger,
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '600',
  },
  retryInlineBtn: {
    marginTop: theme.spacing.sm,
    alignSelf: 'flex-start',
  },
  sectionBlock: {
    marginBottom: theme.spacing.md,
  },
  sectionTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.ink,
    marginBottom: theme.spacing.sm,
  },
  pendingCard: {
    marginBottom: theme.spacing.sm,
  },
  pendingActionsRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.md,
  },
  filterRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.md,
  },
  filterPill: {
    flex: 1,
    minHeight: 42,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  filterPillActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  filterText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  filterTextActive: {
    color: theme.colors.textOnPrimary,
  },
  centerBox: {
    paddingVertical: theme.spacing.giant,
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  loadingText: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textMuted,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
  },
  emptyTitle: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.ink,
    marginTop: theme.spacing.sm,
  },
  emptySubtitle: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginTop: 4,
  },
  correctionCard: {
    marginBottom: theme.spacing.md,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: theme.spacing.sm,
  },
  cardDate: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  cardSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  timesCompareBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: theme.borderRadius.sm,
    padding: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  timeCol: {
    flex: 1,
  },
  timeColLabel: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
    fontWeight: '600',
  },
  timeColValue: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '800',
    color: theme.colors.ink,
    marginTop: 2,
  },
  timeColValueMuted: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '600',
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  timesText: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.ink,
    marginBottom: 4,
  },
  reasonText: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.text,
  },
  managerNoteBox: {
    marginTop: theme.spacing.sm,
    padding: theme.spacing.sm,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.backgroundDarker,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.primary,
  },
  managerNoteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  managerNoteLabel: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  managerNoteText: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textMuted,
  },
  noteBoxDanger: {
    marginTop: theme.spacing.sm,
    padding: theme.spacing.sm,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.dangerBg,
    borderWidth: 1,
    borderColor: theme.colors.dangerBorder,
  },
  noteBoxDangerText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '600',
    color: theme.colors.danger,
  },
});
