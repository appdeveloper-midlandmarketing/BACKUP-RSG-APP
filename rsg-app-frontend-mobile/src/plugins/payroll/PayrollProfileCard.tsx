import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { theme } from '../../theme';
import { isForbiddenPayrollError, payrollMobileApi } from './api';
import { registerPayrollNavigator, subscribePayrollDataChanged } from './navigationBridge';
import { payrollStorage } from './storage';
import type { GuardDailyPayView } from './types';
import { addDaysYmd, formatMoneyPence, getMondayOfWeekYmd, getTodayYmd } from './utils';

interface PayrollProfileCardProps {
  navigation: any;
}

export const PayrollProfileCard: React.FC<PayrollProfileCardProps> = ({ navigation }) => {
  const { user, isAuthenticated } = useAuth();
  const userId = user?.id || '';

  const [hideAmounts, setHideAmounts] = useState(false);
  const [weekTotalPence, setWeekTotalPence] = useState<number | null>(null);
  const [hourlyRatePence, setHourlyRatePence] = useState<number | null>(null);
  const [liveGrossPence, setLiveGrossPence] = useState<number | null>(null);
  const [hasPendingReview, setHasPendingReview] = useState(false);
  const [currency, setCurrency] = useState('GBP');
  const [newRepliesCount, setNewRepliesCount] = useState(0);
  const [isForbidden, setIsForbidden] = useState(false);

  const mondayYmd = getMondayOfWeekYmd(getTodayYmd());
  const sundayYmd = addDaysYmd(mondayYmd, 6);

  const computeWeekSummary = (days: GuardDailyPayView[]) => {
    let total = 0;
    let pendingRev = false;
    for (const d of days) {
      if (d.is_pending_review || d.status_chip === 'PENDING_REVIEW') {
        pendingRev = true;
      }
      if (d.amount_pence !== null) {
        total += d.amount_pence;
      }
    }
    return { total: pendingRev ? null : total, pendingRev };
  };

  const refreshSummary = useCallback(async () => {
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
      const calc = computeWeekSummary(cachedDays.days);
      setWeekTotalPence(calc.total);
      setHasPendingReview(calc.pendingRev);
      setCurrency(cachedDays.currency || 'GBP');
    } else if (cachedPeriods) {
      const match = cachedPeriods.periods.find((p) => p.start_date === mondayYmd);
      if (match) {
        setWeekTotalPence(match.weekly_total_pence);
        setHasPendingReview(match.has_pending_review);
      }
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
      const [daysRes, ticketsRes, liveRes] = await Promise.all([
        payrollMobileApi.getMyDays(mondayYmd, sundayYmd),
        payrollMobileApi.listMyTickets(),
        payrollMobileApi.getMyLivePayroll().catch(() => null),
      ]);
      if (liveRes) {
        setHourlyRatePence(liveRes.current_rate.hourly_rate_pence);
        setLiveGrossPence(liveRes.active_shift?.live_gross_pence ?? null);
      }
      await Promise.all([
        payrollStorage.cacheDaysRange(userId, mondayYmd, sundayYmd, daysRes),
        payrollStorage.cacheTickets(userId, ticketsRes),
      ]);

      const calc = computeWeekSummary(daysRes.days);
      setWeekTotalPence(calc.total);
      setHasPendingReview(calc.pendingRev);
      setCurrency(daysRes.currency || 'GBP');
      setIsForbidden(false);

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
        setIsForbidden(true);
      }
    }
  }, [isAuthenticated, userId, mondayYmd, sundayYmd]);

  useEffect(() => {
    registerPayrollNavigator((screenName, params) => {
      navigation.navigate(screenName, params);
    });
  }, [navigation]);

  useEffect(() => {
    if (!userId || !isAuthenticated) return;
    const unsub = subscribePayrollDataChanged(() => {
      refreshSummary().catch(() => {});
    });
    refreshSummary().catch(() => {});
    return () => {
      unsub();
    };
  }, [userId, isAuthenticated, refreshSummary]);

  const subtitle = isForbidden
    ? 'Weekly pay & queries'
    : liveGrossPence !== null
    ? `Live ${formatMoneyPence(liveGrossPence, hideAmounts, currency)} · shift active`
    : hasPendingReview
    ? hideAmounts
      ? '£•••• this week'
      : 'Pending review'
    : weekTotalPence !== null && weekTotalPence > 0
    ? `${formatMoneyPence(weekTotalPence, hideAmounts, currency)} this week`
    : hourlyRatePence !== null
    ? `${formatMoneyPence(hourlyRatePence, hideAmounts, currency)}/hr assigned`
    : 'Weekly pay & queries';

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={() => navigation.navigate('MyPay')}
      style={styles.gridCard}
      accessibilityRole="button"
      accessibilityLabel="Open My Pay"
    >
      <View style={styles.gridCardTop}>
        <View
          style={[
            styles.pillBadge,
            newRepliesCount > 0 ? styles.pillHighlight : styles.pillSuccess,
          ]}
        >
          <Text
            style={[
              styles.pillBadgeText,
              newRepliesCount > 0 ? styles.pillHighlightText : styles.pillSuccessText,
            ]}
          >
            {newRepliesCount > 0 ? `${newRepliesCount} NEW` : 'PAYROLL'}
          </Text>
        </View>
        <MaterialCommunityIcons name="arrow-top-right" size={18} color={theme.colors.textDim} />
      </View>
      <Text style={styles.gridCardTitle} numberOfLines={1}>
        My Pay
      </Text>
      <Text style={styles.gridCardSub} numberOfLines={1}>
        {subtitle}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  gridCard: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.lg,
    padding: 14,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  gridCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  pillBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pillBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  pillSuccess: {
    backgroundColor: theme.colors.successBg,
  },
  pillSuccessText: {
    color: theme.colors.success,
  },
  pillHighlight: {
    backgroundColor: theme.colors.primaryMuted,
  },
  pillHighlightText: {
    color: theme.colors.primary,
  },
  gridCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 2,
  },
  gridCardSub: {
    fontSize: 11,
    color: theme.colors.textDim,
  },
});
