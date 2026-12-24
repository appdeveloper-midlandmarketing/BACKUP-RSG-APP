import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { Header } from '../../components/common/Header';
import { useAuth } from '../../context/AuthContext';
import { theme } from '../../theme';
import { emitPayrollDataChanged } from './navigationBridge';
import { payrollStorage } from './storage';
import type { GuardDailyPayView } from './types';
import {
  deriveDayDisplayStatus,
  explainPendingReviewSimple,
  formatHoursFromMinutes,
  formatMoneyPence,
  formatShortDayDate,
  formatTimeOnly,
  getDayChipMeta,
  getPayLineLabel,
} from './utils';
import { resolveBranchTimeZone } from '../../utils/timezone';

export const PayDayDetailScreen: React.FC<{ navigation: any; route: any }> = ({
  navigation,
  route,
}) => {
  const { user } = useAuth();
  const userId = user?.id || '';
  const insets = useSafeAreaInsets();
  const day: GuardDailyPayView | undefined = route.params?.day;
  const currency: string = route.params?.currency || 'GBP';
  const [hideAmounts, setHideAmounts] = useState(false);

  useEffect(() => {
    if (!userId) return;
    payrollStorage.getHideAmounts(userId).then(setHideAmounts).catch(() => {});
  }, [userId]);

  const togglePrivacy = async () => {
    if (!userId) return;
    const next = !hideAmounts;
    setHideAmounts(next);
    await payrollStorage.setHideAmounts(userId, next);
    emitPayrollDataChanged();
  };

  if (!day) {
    return (
      <View style={styles.screen}>
        <Header title="Day Detail" onPressBack={() => navigation.goBack()} showProfileButton={false} />
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyText}>No pay day data was provided.</Text>
        </View>
      </View>
    );
  }

  const displayStatus = deriveDayDisplayStatus(day);
  const chip = getDayChipMeta(displayStatus);
  const att = day.attendance;
  const dayTz = resolveBranchTimeZone(day, att, route.params?.branchTimeZone, user?.branch);

  return (
    <View style={styles.screen}>
      <Header
        title={formatShortDayDate(day.work_date, true)}
        subtitle={day.shift_name || att?.shift_name || 'Daily pay breakdown'}
        onPressBack={() => navigation.goBack()}
        showProfileButton={false}
        rightAction={
          <TouchableOpacity
            onPress={togglePrivacy}
            style={styles.eyeButton}
            accessibilityRole="button"
            accessibilityLabel={hideAmounts ? 'Show amounts' : 'Hide amounts'}
          >
            <MaterialCommunityIcons
              name={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
              size={22}
              color={theme.colors.ink}
            />
          </TouchableOpacity>
        }
      />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 28 }]}
      >
        {/* Status & Total Card */}
        <Card style={styles.heroCard}>
          <View style={styles.heroRow}>
            <View>
              <Text style={styles.heroLabel}>Day Pay</Text>
              <Text style={styles.heroAmount}>
                {day.is_pending_review
                  ? hideAmounts
                    ? '£••••'
                    : day.status_chip === 'IN_PROGRESS'
                    ? 'In progress'
                    : 'Pending review'
                  : formatMoneyPence(day.amount_pence ?? 0, hideAmounts, currency)}
              </Text>
              <Text style={styles.heroHours}>
                Paid time: {formatHoursFromMinutes(day.total_paid_minutes)}
              </Text>
            </View>
            <View
              style={[
                styles.chip,
                { backgroundColor: chip.bgColor, borderColor: chip.borderColor },
              ]}
            >
              <Text style={[styles.chipText, { color: chip.textColor }]}>{chip.label}</Text>
            </View>
          </View>
        </Card>

        {/* Pending Review Simple Explanation */}
        {day.is_pending_review && (
          <Card style={styles.warningCard}>
            <View style={styles.cardHeaderRow}>
              <MaterialCommunityIcons
                name="clock-alert-outline"
                size={20}
                color={theme.colors.warning}
              />
              <Text style={styles.warningTitle}>What is being checked</Text>
            </View>
            <Text style={styles.warningBody}>{explainPendingReviewSimple(day)}</Text>
          </Card>
        )}

        {/* Attendance Used */}
        <Card style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Attendance Used</Text>
          {!att && !day.branch_name && !day.shift_name ? (
            <Text style={styles.mutedText}>
              No attendance record linked (leave, rest day, or adjustment only).
            </Text>
          ) : (
            <View style={styles.attGrid}>
              <View style={styles.attRow}>
                <Text style={styles.attLabel}>Branch</Text>
                <Text style={styles.attValue}>
                  {att?.branch_name || day.branch_name || '—'}
                </Text>
              </View>
              <View style={styles.attRow}>
                <Text style={styles.attLabel}>Shift</Text>
                <Text style={styles.attValue}>{att?.shift_name || day.shift_name || '—'}</Text>
              </View>
              <View style={styles.attRow}>
                <Text style={styles.attLabel}>Clock-in</Text>
                <Text style={styles.attValue}>{formatTimeOnly(att?.check_in_at, dayTz)}</Text>
              </View>
              <View style={styles.attRow}>
                <Text style={styles.attLabel}>Clock-out</Text>
                <Text style={styles.attValue}>
                  {att?.check_out_at
                    ? `${formatTimeOnly(att.check_out_at, dayTz)}${
                        att.system_generated ? ' (Auto)' : ''
                      }`
                    : att
                    ? 'Missing / Active'
                    : '—'}
                </Text>
              </View>
            </View>
          )}
        </Card>

        {/* Pay Lines */}
        <Card style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Pay Breakdown</Text>
          {day.lines.length === 0 ? (
            <Text style={styles.mutedText}>
              {day.is_pending_review
                ? 'Pay lines will appear once checks finish.'
                : 'No pay lines recorded for this day.'}
            </Text>
          ) : (
            <View style={styles.linesWrap}>
              {day.lines.map((line, idx) => (
                <View key={idx} style={styles.lineRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.lineTitle}>
                      {getPayLineLabel(line.line_type, line.premium_kind)}
                    </Text>
                    <Text style={styles.lineSub}>
                      {formatHoursFromMinutes(line.minutes)} @{' '}
                      {formatMoneyPence(line.rate_pence, hideAmounts, currency)}/hr
                    </Text>
                    {line.note ? <Text style={styles.lineNote}>{line.note}</Text> : null}
                  </View>
                  <Text style={styles.lineAmount}>
                    {formatMoneyPence(line.amount_pence, hideAmounts, currency)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </Card>

        {/* Why This Amount */}
        <Card style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Why this amount</Text>
          {day.explanation.length === 0 && day.notes.length === 0 ? (
            <Text style={styles.mutedText}>No explanation details for this date.</Text>
          ) : (
            <View style={styles.bulletList}>
              {day.explanation.map((step, i) => (
                <Text key={`exp-${i}`} style={styles.bulletItem}>
                  • {step}
                </Text>
              ))}
              {day.notes.map((note, i) => (
                <Text key={`note-${i}`} style={styles.bulletMuted}>
                  • {note}
                </Text>
              ))}
            </View>
          )}
        </Card>

        {/* Large Touch CTA: Ask about this day */}
        <Button
          title="Ask about this day"
          variant="primary"
          size="lg"
          onPress={() =>
            navigation.navigate('RaisePayQuery', {
              periodId: day.period_id || undefined,
              workDate: day.work_date,
              contextLabel: formatShortDayDate(day.work_date, true),
            })
          }
          leftIcon={
            <MaterialCommunityIcons
              name="help-circle-outline"
              size={20}
              color={theme.colors.textOnPrimary}
              style={{ marginRight: 8 }}
            />
          }
        />
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  eyeButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyText: {
    fontSize: 14,
    color: theme.colors.textMuted,
  },
  heroCard: {
    padding: 16,
  },
  heroRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  heroLabel: {
    fontSize: 13,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  heroAmount: {
    fontSize: 28,
    fontWeight: '900',
    color: theme.colors.text,
    marginTop: 2,
  },
  heroHours: {
    fontSize: 13,
    color: theme.colors.textMuted,
    marginTop: 4,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  warningCard: {
    backgroundColor: theme.colors.warningBg,
    borderColor: theme.colors.warningBorder,
    gap: 8,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  warningTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: theme.colors.warning,
  },
  warningBody: {
    fontSize: 13.5,
    lineHeight: 20,
    color: theme.colors.text,
  },
  sectionCard: {
    gap: 10,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
  },
  mutedText: {
    fontSize: 13,
    color: theme.colors.textMuted,
  },
  attGrid: {
    gap: 8,
  },
  attRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  attLabel: {
    fontSize: 13,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  attValue: {
    fontSize: 13.5,
    fontWeight: '700',
    color: theme.colors.text,
  },
  linesWrap: {
    gap: 10,
  },
  lineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  lineTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  lineSub: {
    fontSize: 12.5,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  lineNote: {
    fontSize: 12,
    color: theme.colors.textDim,
    marginTop: 2,
  },
  lineAmount: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
  },
  bulletList: {
    gap: 6,
  },
  bulletItem: {
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.text,
  },
  bulletMuted: {
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.textMuted,
  },
});
