import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { useAuth } from '../../context/AuthContext';
import { theme } from '../../theme';
import { payrollMobileApi, isForbiddenPayrollError, formatPayrollApiError } from './api';
import {
  emitPayrollDataChanged,
  registerPayrollNavigator,
  subscribePayrollDataChanged,
} from './navigationBridge';
import { payrollStorage } from './storage';
import { payrollSyncManager } from './syncManager';
import type { GuardDailyPayView, PayPeriodChipStatus, PendingPayQueryItem } from './types';
import {
  addDaysYmd,
  formatDateTimeCompact,
  formatMoneyPence,
  formatWeekRange,
  getDayChipMeta,
  getMondayOfWeekYmd,
  getTodayYmd,
} from './utils';

export const PayrollHomeCard: React.FC = () => {
  const navigation = useNavigation<any>();
  const { user, isAuthenticated } = useAuth();
  const userId = user?.id || '';

  const [hideAmounts, setHideAmounts] = useState(false);
  const [weekTotalPence, setWeekTotalPence] = useState<number | null>(null);
  const [hasPendingReview, setHasPendingReview] = useState(false);
  const [weekChip, setWeekChip] = useState<PayPeriodChipStatus>('PROVISIONAL');
  const [currency, setCurrency] = useState('GBP');
  const [newRepliesCount, setNewRepliesCount] = useState(0);
  const [pendingQueue, setPendingQueue] = useState<PendingPayQueryItem[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [forbiddenMsg, setForbiddenMsg] = useState<string | null>(null);
  const [isOfflineCache, setIsOfflineCache] = useState(false);

  const mondayYmd = getMondayOfWeekYmd(getTodayYmd());
  const sundayYmd = addDaysYmd(mondayYmd, 6);

  useEffect(() => {
    registerPayrollNavigator((screenName, params) => {
      navigation.navigate(screenName, params);
    });
  }, [navigation]);

  const computeWeekFromDays = (days: GuardDailyPayView[]) => {
    let total = 0;
    let pendingRev = false;
    let allApprovedOrLocked = days.length > 0;
    let hasLocked = false;
    for (const d of days) {
      if (d.is_pending_review || d.status_chip === 'PENDING_REVIEW') {
        pendingRev = true;
      }
      if (d.amount_pence !== null) total += d.amount_pence;
      if (d.status === 'LOCKED') hasLocked = true;
      if (d.status !== 'APPROVED' && d.status !== 'LOCKED') {
        allApprovedOrLocked = false;
      }
    }
    const chip: PayPeriodChipStatus = pendingRev
      ? 'PENDING_REVIEW'
      : allApprovedOrLocked
      ? hasLocked
        ? 'LOCKED'
        : 'APPROVED'
      : 'PROVISIONAL';
    return { total: pendingRev ? null : total, pendingRev, chip };
  };

  const refreshCard = useCallback(async () => {
    if (!isAuthenticated || !userId) return;

    const [hiddenPref, cachedDays, cachedPeriods, cachedTickets, seenMap] = await Promise.all([
      payrollStorage.getHideAmounts(userId),
      payrollStorage.getCachedDaysRange(userId, mondayYmd, sundayYmd),
      payrollStorage.getCachedPeriods(userId),
      payrollStorage.getCachedTickets(userId),
      payrollStorage.getSeenReplyMap(userId),
    ]);
    setHideAmounts(hiddenPref);

    if (cachedDays) {
      const calc = computeWeekFromDays(cachedDays.days);
      setWeekTotalPence(calc.total);
      setHasPendingReview(calc.pendingRev);
      setWeekChip(calc.chip);
      setCurrency(cachedDays.currency || 'GBP');
      setLastUpdated(cachedDays.cached_at);
    } else if (cachedPeriods) {
      const match = cachedPeriods.periods.find((p) => p.start_date === mondayYmd);
      if (match) {
        setWeekTotalPence(match.weekly_total_pence);
        setHasPendingReview(match.has_pending_review);
        setWeekChip(match.status_chip);
      }
      setLastUpdated(cachedPeriods.cached_at);
    }

    if (cachedTickets) {
      const unseen = cachedTickets.tickets.filter(
        (t) =>
          (t.last_reply_role === 'admin' || t.status === 'ANSWERED' || t.status === 'RESOLVED') &&
          (!seenMap[t.id] ||
            new Date(t.last_reply_at || t.updated_at).getTime() > new Date(seenMap[t.id]).getTime())
      ).length;
      setNewRepliesCount(unseen);
    }

    try {
      const [daysRes, ticketsRes] = await Promise.all([
        payrollMobileApi.getMyDays(mondayYmd, sundayYmd),
        payrollMobileApi.listMyTickets(),
      ]);
      await Promise.all([
        payrollStorage.cacheDaysRange(userId, mondayYmd, sundayYmd, daysRes),
        payrollStorage.cacheTickets(userId, ticketsRes),
      ]);

      const calc = computeWeekFromDays(daysRes.days);
      setWeekTotalPence(calc.total);
      setHasPendingReview(calc.pendingRev);
      setWeekChip(calc.chip);
      setCurrency(daysRes.currency || 'GBP');
      setLastUpdated(new Date().toISOString());
      setIsOfflineCache(false);
      setForbiddenMsg(null);

      const latestSeen = await payrollStorage.getSeenReplyMap(userId);
      const unseen = ticketsRes.filter(
        (t) =>
          (t.last_reply_role === 'admin' || t.status === 'ANSWERED' || t.status === 'RESOLVED') &&
          (!latestSeen[t.id] ||
            new Date(t.last_reply_at || t.updated_at).getTime() >
              new Date(latestSeen[t.id]).getTime())
      ).length;
      setNewRepliesCount(unseen);
    } catch (err) {
      if (isForbiddenPayrollError(err)) {
        setForbiddenMsg(formatPayrollApiError(err, 'Access restricted.'));
      } else {
        setIsOfflineCache(true);
      }
    }
  }, [isAuthenticated, userId, mondayYmd, sundayYmd]);

  useEffect(() => {
    if (!userId || !isAuthenticated) return;
    payrollSyncManager.start(userId);
    const unsubQueue = payrollSyncManager.subscribe((items) => setPendingQueue(items));
    const unsubData = subscribePayrollDataChanged(() => {
      refreshCard().catch(() => {});
    });
    refreshCard().catch(() => {});
    return () => {
      unsubQueue();
      unsubData();
    };
  }, [userId, isAuthenticated, refreshCard]);

  const togglePrivacy = async () => {
    if (!userId) return;
    const next = !hideAmounts;
    setHideAmounts(next);
    await payrollStorage.setHideAmounts(userId, next);
    emitPayrollDataChanged();
  };

  const chipMeta = getDayChipMeta(weekChip);

  return (
    <Card style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.iconCircle}>
          <MaterialCommunityIcons name="cash-multiple" size={24} color={theme.colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>My Pay</Text>
            <View
              style={[
                styles.chip,
                { backgroundColor: chipMeta.bgColor, borderColor: chipMeta.borderColor },
              ]}
            >
              <Text style={[styles.chipText, { color: chipMeta.textColor }]}>
                {chipMeta.label}
              </Text>
            </View>
          </View>
          <Text style={styles.subtitle}>{formatWeekRange(mondayYmd, sundayYmd)}</Text>
        </View>
        <Pressable
          onPress={togglePrivacy}
          hitSlop={10}
          style={styles.eyeBtn}
          accessibilityRole="button"
          accessibilityLabel={hideAmounts ? 'Show pay amounts' : 'Hide pay amounts'}
        >
          <MaterialCommunityIcons
            name={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            size={20}
            color={theme.colors.textMuted}
          />
        </Pressable>
      </View>

      {forbiddenMsg ? (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{forbiddenMsg}</Text>
        </View>
      ) : (
        <View style={styles.amountRow}>
          <View>
            <Text style={styles.amountLabel}>This week so far</Text>
            <Text style={styles.amountValue}>
              {hasPendingReview
                ? hideAmounts
                  ? '£••••'
                  : 'Pending review'
                : formatMoneyPence(weekTotalPence ?? 0, hideAmounts, currency)}
            </Text>
          </View>
          {isOfflineCache && lastUpdated && (
            <Text style={styles.cacheText}>Last updated {formatDateTimeCompact(lastUpdated)}</Text>
          )}
        </View>
      )}

      {newRepliesCount > 0 && (
        <Pressable
          style={styles.badgeBanner}
          onPress={() => navigation.navigate('MyPayQueries')}
          accessibilityRole="button"
          accessibilityLabel="View pay queries with new replies"
        >
          <MaterialCommunityIcons name="message-badge" size={16} color={theme.colors.primary} />
          <Text style={styles.badgeBannerText}>
            {newRepliesCount} pay quer{newRepliesCount === 1 ? 'y has' : 'ies have'} a new reply
          </Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={theme.colors.primary} />
        </Pressable>
      )}

      {pendingQueue.length > 0 && (
        <Pressable
          style={styles.pendingBanner}
          onPress={() => navigation.navigate('MyPayQueries')}
          accessibilityRole="button"
        >
          <MaterialCommunityIcons
            name="cloud-upload-outline"
            size={16}
            color={theme.colors.warning}
          />
          <Text style={styles.pendingText}>
            {pendingQueue.length} pay quer{pendingQueue.length === 1 ? 'y' : 'ies'} pending upload
          </Text>
          <MaterialCommunityIcons name="chevron-right" size={16} color={theme.colors.warning} />
        </Pressable>
      )}

      <View style={styles.actionRow}>
        <View style={{ flex: 1 }}>
          <Button
            title="Open My Pay"
            variant="primary"
            size="md"
            onPress={() => navigation.navigate('MyPay')}
            leftIcon={
              <MaterialCommunityIcons
                name="wallet-outline"
                size={18}
                color={theme.colors.textOnPrimary}
                style={{ marginRight: 6 }}
              />
            }
          />
        </View>
        <View style={{ flex: 0.9 }}>
          <Button
            title={newRepliesCount > 0 ? `Queries (${newRepliesCount})` : 'My Queries'}
            variant="secondary"
            size="md"
            onPress={() => navigation.navigate('MyPayQueries')}
          />
        </View>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: theme.colors.text,
  },
  subtitle: {
    fontSize: 12.5,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  eyeBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  amountLabel: {
    fontSize: 12,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  amountValue: {
    fontSize: 22,
    fontWeight: '900',
    color: theme.colors.text,
    marginTop: 2,
  },
  cacheText: {
    fontSize: 11,
    color: theme.colors.textDim,
  },
  noticeBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: theme.colors.dangerBg,
    borderWidth: 1,
    borderColor: theme.colors.dangerBorder,
  },
  noticeText: {
    fontSize: 12.5,
    color: theme.colors.danger,
    fontWeight: '600',
  },
  badgeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: theme.colors.primaryMuted,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
  },
  badgeBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: theme.colors.warningBg,
    borderWidth: 1,
    borderColor: theme.colors.warningBorder,
  },
  pendingText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.warning,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
