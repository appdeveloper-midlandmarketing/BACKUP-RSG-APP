import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Header } from '../components/common/Header';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { theme } from '../theme';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { api } from '../services/api';
import { RotaItem } from '../types/shift';
import { useAuth } from '../context/AuthContext';
import {
  formatShiftRangeInZone,
  getDayOfWeekPlain,
  getTodayInZone,
  resolveBranchTimeZone,
} from '../utils/timezone';

export const RotaScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { user } = useAuth();
  const { isUnfolded, horizontalPadding, paneGap, bottomTabClearance } = useResponsiveLayout();
  const [rotaItems, setRotaItems] = useState<RotaItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [serverError, setServerError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'today'>('all');
  const [isCachedData, setIsCachedData] = useState<boolean>(false);

  const fetchRota = async () => {
    setIsLoading(true);
    setServerError(null);
    try {
      const data = await api.getMyRota();
      setRotaItems(data);
      setIsCachedData(false);
    } catch (err: any) {
      setServerError(err.message || 'Failed to load shifts from server.');
      setIsCachedData(true);
    } finally {
      setIsLoading(false);
    }
  };

  // Refresh when the screen opens
  useFocusEffect(
    useCallback(() => {
      fetchRota();
    }, [])
  );

  const isItemActiveToday = (item: RotaItem): boolean => {
    const itemTz = resolveBranchTimeZone(item, item.shift, user?.branch);
    const itemTodayStr = getTodayInZone(itemTz);
    const start = String(item.start_date || '').slice(0, 10);
    const end = item.end_date ? String(item.end_date).slice(0, 10) : null;
    const isExcluded = Boolean(item.excluded_dates?.includes(itemTodayStr));
    if (start > itemTodayStr || (end && end < itemTodayStr) || isExcluded) return false;
    if (Array.isArray(item.days_of_week) && item.days_of_week.length > 0) {
      return item.days_of_week.includes(getDayOfWeekPlain(itemTodayStr));
    }
    return true;
  };

  const todayShifts = rotaItems.filter(isItemActiveToday);

  const upcomingShifts = rotaItems.filter((item) => {
    const itemTz = resolveBranchTimeZone(item, item.shift, user?.branch);
    const itemTodayStr = getTodayInZone(itemTz);
    const end = item.end_date ? String(item.end_date).slice(0, 10) : null;
    return !end || end >= itemTodayStr;
  });

  const filteredRota =
    filter === 'today'
      ? todayShifts
      : filter === 'upcoming'
      ? upcomingShifts
      : rotaItems;

  const renderShiftCard = (item: RotaItem, key?: string) => {
    const shift = item.shift;
    const branch = shift.branch;
    const itemTz = resolveBranchTimeZone(item, shift, user?.branch);
    const itemTodayStr = getTodayInZone(itemTz);
    const start = String(item.start_date || '').slice(0, 10);
    const end = item.end_date ? String(item.end_date).slice(0, 10) : null;
    const isToday = isItemActiveToday(item);
    const timeWindowLabel = formatShiftRangeInZone(shift.start_time, shift.end_time, itemTz, itemTodayStr);

    return (
      <Card
        key={key}
        style={styles.shiftCard}
        highlightBorder={isToday}
      >
        <View style={styles.cardHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.shiftName}>{shift.name}</Text>
            {branch && (
              <View style={styles.branchRow}>
                <MaterialCommunityIcons name="office-building" size={14} color={theme.colors.textMuted} />
                <Text style={styles.branchName}>{branch.name}</Text>
              </View>
            )}
          </View>

          <Badge
            label={isToday ? 'Today' : 'Assigned'}
            variant={isToday ? 'success' : 'info'}
          />
        </View>

        {branch?.address && (
          <View style={styles.addressRow}>
            <MaterialCommunityIcons name="map-marker-outline" size={14} color={theme.colors.textDim} />
            <Text style={styles.addressText} numberOfLines={1}>
              {branch.address}
            </Text>
          </View>
        )}

        <View style={styles.detailsDivider} />

        <View style={styles.metaGrid}>
          <View style={styles.metaCell}>
            <Text style={styles.metaCellLabel}>Time Window</Text>
            <Text style={styles.metaCellValue}>
              {timeWindowLabel}
            </Text>
          </View>

          <View style={styles.metaCell}>
            <Text style={styles.metaCellLabel}>Active Dates</Text>
            <Text style={styles.metaCellValue}>
              {start} → {end || 'Ongoing'}
            </Text>
          </View>

          <View style={styles.metaCell}>
            <Text style={styles.metaCellLabel}>Validation</Text>
            <Text style={styles.metaCellValue}>
              {shift.check_type === 'gps' ? 'GPS Radius' : 'QR Checkpoint'}
            </Text>
          </View>

          <View style={styles.metaCell}>
            <Text style={styles.metaCellLabel}>Break Time</Text>
            <Text style={styles.metaCellValue}>
              {shift.lunch_deduction_minutes} mins
            </Text>
          </View>
        </View>
      </Card>
    );
  };

  const renderItem = ({ item }: { item: RotaItem }) => renderShiftCard(item);

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom', 'left', 'right']}>
      <Header
        title="Shifts"
        variant="profile"
        onPressBack={() => navigation.navigate('Home')}
        onPressQueue={() => navigation.navigate('More')}
        onPressProfile={() => navigation.navigate('More')}
      />

      {/* Filter Tabs (folded / standard phone only) */}
      {!isUnfolded && (
        <View style={styles.filterRow}>
          <TouchableOpacity
            style={[styles.filterTab, filter === 'all' && styles.filterTabActive]}
            onPress={() => setFilter('all')}
          >
            <Text
              style={[
                styles.filterTabText,
                filter === 'all' && styles.filterTabTextActive,
              ]}
            >
              All Shifts ({rotaItems.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterTab, filter === 'today' && styles.filterTabActive]}
            onPress={() => setFilter('today')}
          >
            <Text
              style={[
                styles.filterTabText,
                filter === 'today' && styles.filterTabTextActive,
              ]}
            >
              Today's Duty
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterTab, filter === 'upcoming' && styles.filterTabActive]}
            onPress={() => setFilter('upcoming')}
          >
            <Text
              style={[
                styles.filterTabText,
                filter === 'upcoming' && styles.filterTabTextActive,
              ]}
            >
              Upcoming
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Insights Quick-Access Bar (full width on folded phone; placed inside left pane when unfolded) */}
      {!isUnfolded && (
        <View style={[styles.insightsIconRow, { paddingHorizontal: horizontalPadding }]}>
          <TouchableOpacity
            style={styles.insightsIconBtn}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('Insights')}
            accessibilityRole="button"
            accessibilityLabel="Shift and Attendance Insights"
          >
            <View style={styles.insightsBtnLeft}>
              <View style={styles.insightsIconInner}>
                <MaterialCommunityIcons name="chart-bar" size={20} color={theme.colors.primary} />
              </View>
              <View style={styles.insightsTextWrap}>
                <Text style={styles.insightsBtnTitle}>Insights</Text>
                <Text style={styles.insightsBtnSub} numberOfLines={1}>
                  Shift insights
                </Text>
              </View>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color={theme.colors.primary} />
          </TouchableOpacity>
        </View>
      )}

      {/* Real Server Error Notice */}
      {serverError && (
        <View style={styles.errorNotice}>
          <MaterialCommunityIcons name="alert-circle-outline" size={18} color={theme.colors.danger} />
          <Text style={styles.errorNoticeText}>{serverError}</Text>
          <TouchableOpacity onPress={fetchRota} style={styles.retryBtn}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      {isCachedData && !serverError && (
        <View style={styles.cachedNotice}>
          <MaterialCommunityIcons name="cloud-off-outline" size={16} color={theme.colors.warning} />
          <Text style={styles.cachedNoticeText}>
            Showing cached rota (Offline Mode).
          </Text>
        </View>
      )}

      {isUnfolded ? (
        <View
          style={[
            styles.splitContainer,
            { paddingHorizontal: horizontalPadding, gap: paneGap },
          ]}
        >
          {/* Left Pane: Compact Insights Banner + All Shifts */}
          <ScrollView
            style={styles.splitPane}
            contentContainerStyle={[
              styles.splitPaneContent,
              { paddingBottom: bottomTabClearance },
            ]}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={isLoading}
                onRefresh={fetchRota}
                tintColor={theme.colors.primary}
                colors={[theme.colors.primary]}
              />
            }
          >
            <TouchableOpacity
              style={styles.insightsIconBtnCompact}
              activeOpacity={0.8}
              onPress={() => navigation.navigate('Insights')}
              accessibilityRole="button"
              accessibilityLabel="Shift and Attendance Insights"
            >
              <View style={styles.insightsBtnLeft}>
                <View style={styles.insightsIconInnerCompact}>
                  <MaterialCommunityIcons name="chart-bar" size={16} color={theme.colors.primary} />
                </View>
                <View style={styles.insightsTextWrap}>
                  <Text style={styles.insightsBtnTitle}>Insights</Text>
                  <Text style={styles.insightsBtnSub} numberOfLines={1}>
                    Worked hours, punctuality & logs
                  </Text>
                </View>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={18} color={theme.colors.primary} />
            </TouchableOpacity>

            <View style={styles.paneSectionHeader}>
              <View style={styles.paneSectionTitleRow}>
                <View style={styles.paneSectionIconPrimary}>
                  <MaterialCommunityIcons
                    name="briefcase-outline"
                    size={16}
                    color={theme.colors.primary}
                  />
                </View>
                <Text style={styles.paneSectionTitle}>All Shifts</Text>
              </View>
              <View style={styles.paneCountPillPrimary}>
                <Text style={styles.paneCountPillPrimaryText}>{rotaItems.length}</Text>
              </View>
            </View>

            {rotaItems.length === 0 ? (
              !isLoading && (
                <Card style={styles.paneEmptyCard}>
                  <MaterialCommunityIcons
                    name="calendar-blank-outline"
                    size={40}
                    color={theme.colors.textDim}
                  />
                  <Text style={styles.paneEmptyTitle}>No shift assigned</Text>
                  <Text style={styles.paneEmptySubtitle}>
                    You currently have no shifts assigned.
                  </Text>
                  <Button
                    title="Refresh"
                    onPress={fetchRota}
                    variant="primary"
                    size="sm"
                    style={{ marginTop: 12 }}
                  />
                </Card>
              )
            ) : (
              rotaItems.map((item) => renderShiftCard(item, `all-${item.id}`))
            )}
          </ScrollView>

          {/* Right Pane: Today's Duty & Upcoming */}
          <ScrollView
            style={styles.splitPane}
            contentContainerStyle={[
              styles.splitPaneContent,
              { paddingBottom: bottomTabClearance },
            ]}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={isLoading}
                onRefresh={fetchRota}
                tintColor={theme.colors.primary}
                colors={[theme.colors.primary]}
              />
            }
          >
            {/* Today's Duty Section */}
            <View style={styles.paneSectionHeader}>
              <View style={styles.paneSectionTitleRow}>
                <View style={styles.paneSectionIconSuccess}>
                  <MaterialCommunityIcons
                    name="calendar-today"
                    size={16}
                    color={theme.colors.success}
                  />
                </View>
                <Text style={styles.paneSectionTitle}>Today's Duty</Text>
              </View>
              <View style={styles.paneCountPillSuccess}>
                <Text style={styles.paneCountPillSuccessText}>{todayShifts.length}</Text>
              </View>
            </View>

            {todayShifts.length === 0 ? (
              !isLoading && (
                <Card style={styles.paneEmptyCard}>
                  <MaterialCommunityIcons
                    name="calendar-check-outline"
                    size={32}
                    color={theme.colors.textDim}
                  />
                  <Text style={styles.paneEmptyTitle}>No duty for today</Text>
                  <Text style={styles.paneEmptySubtitle}>
                    No shift on your rota for today.
                  </Text>
                </Card>
              )
            ) : (
              todayShifts.map((item) => renderShiftCard(item, `today-${item.id}`))
            )}

            {/* Upcoming Section */}
            <View style={[styles.paneSectionHeader, styles.paneSectionSpacer]}>
              <View style={styles.paneSectionTitleRow}>
                <View style={styles.paneSectionIconInk}>
                  <MaterialCommunityIcons
                    name="calendar-clock"
                    size={16}
                    color={theme.colors.ink}
                  />
                </View>
                <Text style={styles.paneSectionTitle}>Upcoming</Text>
              </View>
              <View style={styles.paneCountPillInk}>
                <Text style={styles.paneCountPillInkText}>{upcomingShifts.length}</Text>
              </View>
            </View>

            {upcomingShifts.length === 0 ? (
              !isLoading && (
                <Card style={styles.paneEmptyCard}>
                  <MaterialCommunityIcons
                    name="calendar-blank-outline"
                    size={32}
                    color={theme.colors.textDim}
                  />
                  <Text style={styles.paneEmptyTitle}>No upcoming shifts</Text>
                  <Text style={styles.paneEmptySubtitle}>
                    Upcoming rota shifts will appear here.
                  </Text>
                </Card>
              )
            ) : (
              upcomingShifts.map((item) => renderShiftCard(item, `upcoming-${item.id}`))
            )}
          </ScrollView>
        </View>
      ) : (
        <FlatList
          data={filteredRota}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={[
            styles.listContent,
            { paddingHorizontal: horizontalPadding, paddingBottom: bottomTabClearance },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={isLoading}
              onRefresh={fetchRota}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary]}
            />
          }
          ListEmptyComponent={
            !isLoading ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons name="calendar-blank-outline" size={56} color={theme.colors.textDim} />
                <Text style={styles.emptyTitle}>No shift assigned</Text>
                <Text style={styles.emptySubtitle}>
                  No shifts match the selected filter.
                </Text>
                <Button
                  title="Refresh"
                  onPress={fetchRota}
                  variant="primary"
                  style={{ marginTop: 16 }}
                />
              </View>
            ) : undefined
          }
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  insightsIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.xs,
    backgroundColor: theme.colors.background,
  },
  insightsIconBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 46,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  insightsBtnLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: theme.spacing.sm,
  },
  insightsIconInner: {
    width: 32,
    height: 32,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  insightsIconBtnCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 40,
    paddingHorizontal: theme.spacing.md,
    marginBottom: theme.spacing.sm,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  insightsIconInnerCompact: {
    width: 26,
    height: 26,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  insightsTextWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: theme.spacing.sm,
  },
  insightsBtnTitle: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.text,
  },
  insightsBtnSub: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    flex: 1,
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: theme.spacing.base,
    paddingVertical: theme.spacing.sm,
    backgroundColor: theme.colors.backgroundDarker,
    gap: theme.spacing.sm,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  filterTabActive: {
    backgroundColor: theme.colors.primary, // #eb0505 per AGENTS.md
    borderColor: theme.colors.primary,
  },
  filterTabText: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  filterTabTextActive: {
    color: theme.colors.textOnPrimary,
    fontWeight: '700',
  },
  cachedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.warningBg,
    paddingHorizontal: theme.spacing.base,
    paddingVertical: 6,
    gap: 6,
  },
  cachedNoticeText: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.warning,
    fontWeight: '500',
  },
  listContent: {
    paddingHorizontal: theme.spacing.base,
    paddingTop: theme.spacing.sm,
    paddingBottom: 110,
  },
  shiftCard: {
    marginBottom: theme.spacing.base,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 0,
  },
  shiftName: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.text,
  },
  branchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: theme.spacing.sm,
  },
  branchName: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  addressText: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
  },
  detailsDivider: {
    height: 1,
    backgroundColor: theme.colors.border,
    marginVertical: theme.spacing.md,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: theme.spacing.sm,
  },
  metaCell: {
    width: '50%',
    paddingRight: theme.spacing.sm,
  },
  metaCellLabel: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
    marginBottom: 2,
  },
  metaCellValue: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.text,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.giant,
  },
  emptyTitle: {
    fontSize: theme.typography.fontSizes.lg,
    fontWeight: '700',
    color: theme.colors.textMuted,
    marginTop: theme.spacing.md,
  },
  emptySubtitle: {
    fontSize: theme.typography.fontSizes.sm,
    color: theme.colors.textDim,
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: theme.spacing.xl,
  },
  errorNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.dangerBg,
    paddingHorizontal: theme.spacing.base,
    paddingVertical: 10,
    gap: 8,
  },
  errorNoticeText: {
    flex: 1,
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.danger,
    fontWeight: '600',
  },
  retryBtn: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.borderRadius.sm,
  },
  retryBtnText: {
    color: theme.colors.textOnPrimary,
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
  },
  splitContainer: {
    flex: 1,
    flexDirection: 'row',
  },
  splitPane: {
    flex: 1,
    minWidth: 0,
  },
  splitPaneContent: {
    paddingTop: theme.spacing.sm,
  },
  paneSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  paneSectionSpacer: {
    marginTop: theme.spacing.sm,
  },
  paneSectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  paneSectionIconPrimary: {
    width: 28,
    height: 28,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paneSectionIconSuccess: {
    width: 28,
    height: 28,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.successBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paneSectionIconInk: {
    width: 28,
    height: 28,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.inkMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paneSectionTitle: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.text,
  },
  paneCountPillPrimary: {
    minWidth: 24,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paneCountPillPrimaryText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.textOnPrimary,
  },
  paneCountPillSuccess: {
    minWidth: 24,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.successBg,
    borderWidth: 1,
    borderColor: theme.colors.successBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paneCountPillSuccessText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.success,
  },
  paneCountPillInk: {
    minWidth: 24,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.inkMuted,
    borderWidth: 1,
    borderColor: theme.colors.inkBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paneCountPillInkText: {
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  paneEmptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: theme.spacing.xl,
    marginBottom: theme.spacing.base,
  },
  paneEmptyTitle: {
    fontSize: theme.typography.fontSizes.sm,
    fontWeight: '700',
    color: theme.colors.textMuted,
    marginTop: theme.spacing.sm,
  },
  paneEmptySubtitle: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textDim,
    textAlign: 'center',
    marginTop: 4,
  },
});
