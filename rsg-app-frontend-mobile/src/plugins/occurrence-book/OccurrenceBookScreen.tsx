import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { theme } from '../../theme';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { occurrenceBookApi } from './api';
import { occurrenceStorage } from './storage';
import { occurrenceSyncManager } from './syncManager';
import type {
  OccurrenceEntry,
  OccurrenceHandover,
  OccurrenceEntryType,
  OccurrenceHandoverTemplate,
  OccurrencePendingUpload,
} from './types';
import { CreateEntryModal } from './CreateEntryModal';
import { OccurrenceDetailModal } from './OccurrenceDetailModal';
import { CorrectionModal } from './CorrectionModal';
import { CreateHandoverModal } from './CreateHandoverModal';
import { HandoverDetailModal } from './HandoverDetailModal';
import { PendingUploadsModal } from './PendingUploadsModal';
import {
  addDaysPlain,
  formatDateTimeInZone,
  getTodayInZone,
  resolveBranchTimeZone,
} from '../../utils/timezone';

export const OccurrenceBookScreen: React.FC<{
  navigation: any;
  route?: { params?: { initialTab?: 'entries' | 'handovers'; handoverId?: string } };
}> = ({ navigation, route }) => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'entries' | 'handovers'>(
    route?.params?.initialTab === 'handovers' ? 'handovers' : 'entries'
  );

  // Active Branch & Rota shift info
  const [activeBranchId, setActiveBranchId] = useState<string>('');
  const [activeBranchName, setActiveBranchName] = useState<string>('');
  const [activeBranchTimeZone, setActiveBranchTimeZone] = useState<string | null>(null);
  const [activeShiftId, setActiveShiftId] = useState<string | null>(null);
  const [isCheckedIn, setIsCheckedIn] = useState<boolean>(false);

  const resolvedBranchTz = useMemo(
    () => resolveBranchTimeZone(activeBranchTimeZone, user?.branch),
    [activeBranchTimeZone, user?.branch]
  );

  // Occurrence Log Entries State
  const [entries, setEntries] = useState<OccurrenceEntry[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');

  // Filter Modal & Date Filter State
  const [selectedDate, setSelectedDate] = useState<string>(''); // YYYY-MM-DD or empty for all
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [draftTypeFilter, setDraftTypeFilter] = useState('all');
  const [draftDate, setDraftDate] = useState('');
  const [draftHandoverStatus, setDraftHandoverStatus] = useState('all');
  const [customDateInput, setCustomDateInput] = useState('');

  // Handovers State
  const [handovers, setHandovers] = useState<OccurrenceHandover[]>([]);
  const [handoversLoading, setHandoversLoading] = useState(false);
  const [handoverStatusFilter, setHandoverStatusFilter] = useState('all');

  // Metadata - loaded dynamically from server, never hardcoded dummy types
  const [entryTypes, setEntryTypes] = useState<OccurrenceEntryType[]>([]);
  const [handoverTemplates, setHandoverTemplates] = useState<OccurrenceHandoverTemplate[]>([]);

  // Pending Uploads State
  const [pendingUploads, setPendingUploads] = useState<OccurrencePendingUpload[]>([]);
  const [pendingModalVisible, setPendingModalVisible] = useState(false);

  // Modals
  const [createEntryVisible, setCreateEntryVisible] = useState(false);
  const [detailEntry, setDetailEntry] = useState<OccurrenceEntry | null>(null);
  const [correctionEntry, setCorrectionEntry] = useState<OccurrenceEntry | null>(null);
  const [createHandoverVisible, setCreateHandoverVisible] = useState(false);
  const [detailHandover, setDetailHandover] = useState<OccurrenceHandover | null>(null);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Start background sync manager
  useEffect(() => {
    occurrenceSyncManager.start();
    const unsub = occurrenceSyncManager.subscribe((list) => {
      setPendingUploads(list);
    });
    return () => {
      unsub();
      occurrenceSyncManager.stop();
    };
  }, []);

  // Switch tab when navigated to via notification (e.g. handover alert)
  const handledHandoverParamRef = React.useRef<string | null>(null);
  useEffect(() => {
    const targetTab = route?.params?.initialTab;
    if (targetTab === 'handovers' || targetTab === 'entries') {
      setActiveTab(targetTab);
    }
    const targetHandoverId = route?.params?.handoverId;
    if (targetHandoverId && handledHandoverParamRef.current !== targetHandoverId) {
      setActiveTab('handovers');
      const match = handovers.find((h) => String(h.id) === String(targetHandoverId));
      if (match) {
        handledHandoverParamRef.current = targetHandoverId;
        setDetailHandover(match);
      }
    }
  }, [route?.params?.initialTab, route?.params?.handoverId, handovers]);

  // Load initial branch and shift context
  const loadContext = useCallback(async () => {
    try {
      const activeShift = await api.getCurrentAttendance();
      const checkedInBranchId = activeShift?.shift?.branch?.id || activeShift?.branch?.id;
      const checkedInBranchName = activeShift?.shift?.branch?.name || activeShift?.branch?.name;
      if (checkedInBranchId) {
        setIsCheckedIn(true);
        setActiveBranchId(checkedInBranchId);
        setActiveBranchName(checkedInBranchName || 'Site Location');
        setActiveBranchTimeZone(resolveBranchTimeZone(activeShift, user?.branch));
        setActiveShiftId(activeShift.shift_id || null);
        return;
      }
      setIsCheckedIn(false);
    } catch {
      setIsCheckedIn(false);
    }

    try {
      const rota = await api.getMyRota();
      if (rota && rota.length > 0 && rota[0].shift?.branch?.id) {
        setActiveBranchId(rota[0].shift.branch.id);
        setActiveBranchName(rota[0].shift.branch.name || 'Assigned Duty');
        setActiveBranchTimeZone(resolveBranchTimeZone(rota[0], rota[0].shift, user?.branch));
        setActiveShiftId(rota[0].shift.id || null);
      }
    } catch {
      // fallback
    }
  }, []);

  // Load entry types and handover templates from server (with offline cache fallback)
  const loadMetadata = useCallback(async () => {
    // 1. Entry Types
    try {
      const types = await occurrenceBookApi.getEntryTypes();
      if (types && types.length > 0) {
        setEntryTypes(types);
        await occurrenceStorage.cacheEntryTypes(types);
      }
    } catch {
      const cached = await occurrenceStorage.getCachedEntryTypes();
      if (cached && cached.length > 0) {
        setEntryTypes(cached);
      }
    }

    // 2. Handover Templates
    try {
      const tmpls = await occurrenceBookApi.getHandoverTemplates();
      if (tmpls && tmpls.length > 0) {
        setHandoverTemplates(tmpls);
        await occurrenceStorage.cacheHandoverTemplates(tmpls);
      }
    } catch {
      const cached = await occurrenceStorage.getCachedHandoverTemplates();
      if (cached && cached.length > 0) {
        setHandoverTemplates(cached);
      }
    }
  }, []);

  const fetchEntries = useCallback(async () => {
    setEntriesLoading(true);
    setErrorMessage(null);
    try {
      const res = await occurrenceBookApi.getEntries({
        branch_id: activeBranchId || undefined,
        type: typeFilter !== 'all' ? typeFilter : undefined,
        date: selectedDate || undefined,
        search: searchQuery.trim() || undefined,
        limit: 50,
      });
      setEntries(res?.entries || []);
    } catch (err: any) {
      const serverMsg =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Failed to load occurrence log entries.';
      setErrorMessage(serverMsg);
    } finally {
      setEntriesLoading(false);
    }
  }, [activeBranchId, typeFilter, selectedDate, searchQuery]);

  const fetchHandovers = useCallback(async () => {
    setHandoversLoading(true);
    setErrorMessage(null);
    try {
      const res = await occurrenceBookApi.getHandovers({
        branch_id: activeBranchId || undefined,
        status: handoverStatusFilter !== 'all' ? handoverStatusFilter : undefined,
        date: selectedDate || undefined,
        limit: 50,
      });
      setHandovers(res?.handovers || []);
    } catch (err: any) {
      const serverMsg =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Failed to load shift handovers.';
      setErrorMessage(serverMsg);
    } finally {
      setHandoversLoading(false);
    }
  }, [activeBranchId, handoverStatusFilter, selectedDate]);

  useFocusEffect(
    useCallback(() => {
      loadContext();
      loadMetadata();
      if (activeTab === 'handovers') {
        fetchHandovers();
      }
    }, [loadContext, loadMetadata, activeTab, fetchHandovers])
  );

  useEffect(() => {
    if (activeTab === 'entries') {
      fetchEntries();
    } else {
      fetchHandovers();
    }
  }, [activeTab, fetchEntries, fetchHandovers]);

  const todayStr = useMemo(() => getTodayInZone(resolvedBranchTz), [resolvedBranchTz]);
  const yesterdayStr = useMemo(() => addDaysPlain(todayStr, -1), [todayStr]);

  const activeFilterCount =
    activeTab === 'entries'
      ? (typeFilter !== 'all' ? 1 : 0) + (selectedDate ? 1 : 0)
      : (handoverStatusFilter !== 'all' ? 1 : 0) + (selectedDate ? 1 : 0);

  const openFilterModal = () => {
    setDraftTypeFilter(typeFilter);
    setDraftDate(selectedDate);
    setDraftHandoverStatus(handoverStatusFilter);
    setCustomDateInput(
      selectedDate && selectedDate !== todayStr && selectedDate !== yesterdayStr
        ? selectedDate
        : ''
    );
    setShowFilterModal(true);
  };

  // Date selection helper inside filter modal
  const handleSelectQuickDate = (type: 'all' | 'today' | 'yesterday') => {
    setCustomDateInput('');
    if (type === 'all') {
      setDraftDate('');
    } else if (type === 'today') {
      setDraftDate(todayStr);
    } else if (type === 'yesterday') {
      setDraftDate(yesterdayStr);
    }
  };

  const handleApplyFilters = () => {
    let finalDate = draftDate;
    const trimmedCustom = customDateInput.trim();
    if (trimmedCustom) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedCustom)) {
        AppAlert.alert('Invalid Date', 'Please enter a valid date in YYYY-MM-DD format.');
        return;
      }
      finalDate = trimmedCustom;
    }

    setSelectedDate(finalDate);
    if (activeTab === 'entries') {
      setTypeFilter(draftTypeFilter);
    } else {
      setHandoverStatusFilter(draftHandoverStatus);
    }
    setShowFilterModal(false);
  };

  const handleResetFilters = () => {
    setDraftTypeFilter('all');
    setDraftDate('');
    setDraftHandoverStatus('all');
    setCustomDateInput('');
    setSelectedDate('');
    if (activeTab === 'entries') {
      setTypeFilter('all');
    } else {
      setHandoverStatusFilter('all');
    }
    setShowFilterModal(false);
  };

  // Rendering Entries
  const renderEntryItem = ({ item }: { item: OccurrenceEntry }) => {
    const isCorrected = item.version > 1;
    const hasAttachments = item.attachments && item.attachments.length > 0;

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setDetailEntry(item)}
      >
        <Card style={styles.entryCard} highlightBorder={isCorrected}>
          <View style={styles.cardHeaderRow}>
            <View style={{ flex: 1 }}>
              <View style={styles.numberRow}>
                <Text style={styles.entryNumber}>{item.entry_number}</Text>
                {/* Domain Requirement: "Corrected" tag */}
                {isCorrected ? (
                  <Badge label="Corrected" variant="warning" style={{ marginLeft: 6 }} />
                ) : null}
                <Badge label={`v${item.version}`} variant="neutral" style={{ marginLeft: 4 }} />
              </View>
              <Text style={styles.entryTime}>
                {formatDateTimeInZone(
                  item.time_of_event,
                  resolveBranchTimeZone(item, resolvedBranchTz),
                  { includeYear: true }
                )}
              </Text>
            </View>
            <Badge label={item.type.toUpperCase()} variant="info" />
          </View>

          <Text style={styles.narrativeSnippet} numberOfLines={2}>
            {item.narrative}
          </Text>

          <View style={styles.divider} />

          <View style={styles.cardFooterRow}>
            <View style={styles.authorRow}>
              <MaterialCommunityIcons name="account-circle-outline" size={15} color={theme.colors.textMuted} />
              <Text style={styles.authorName}>{item.author_name || 'Officer'}</Text>
            </View>
            {hasAttachments && (
              <View style={styles.attachmentBadge}>
                <MaterialCommunityIcons name="paperclip" size={14} color={theme.colors.primary} />
                <Text style={styles.attachmentCount}>
                  {item.attachments?.length} {item.attachments?.length === 1 ? 'file' : 'files'}
                </Text>
              </View>
            )}
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  // Rendering Handovers
  const renderHandoverItem = ({ item }: { item: OccurrenceHandover }) => {
    const isPending = item.status === 'pending' || item.status === 'overdue';
    const completedChecklist = item.checklist?.filter((c) => c.completed).length || 0;
    const totalChecklist = item.checklist?.length || 0;

    const getBadgeVariant = (st: string) => {
      switch (st) {
        case 'acknowledged':
          return 'success';
        case 'overdue':
          return 'danger';
        default:
          return 'warning';
      }
    };

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setDetailHandover(item)}
      >
        <Card style={styles.entryCard} highlightBorder={isPending}>
          <View style={styles.cardHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.entryNumber}>{item.handover_number}</Text>
              <Text style={styles.entryTime}>
                Logged: {formatDateTimeInZone(
                  item.created_at,
                  resolveBranchTimeZone(item, resolvedBranchTz),
                  { includeYear: true }
                )}
              </Text>
            </View>
            <Badge label={item.status.toUpperCase()} variant={getBadgeVariant(item.status)} />
          </View>

          <View style={styles.handoverGuardsRow}>
            <Text style={styles.handoverGuardText}>
              From: <Text style={{ fontWeight: '700', color: theme.colors.text }}>{item.offgoing_guard_name || 'Offgoing'}</Text>
            </Text>
            <Text style={styles.handoverGuardText}>
              To: <Text style={{ fontWeight: '700', color: theme.colors.text }}>{item.incoming_guard_name || 'Incoming'}</Text>
            </Text>
          </View>

          {item.notes ? (
            <Text style={styles.narrativeSnippet} numberOfLines={2}>
              "{item.notes}"
            </Text>
          ) : null}

          <View style={styles.divider} />

          <View style={styles.cardFooterRow}>
            <View style={styles.checklistSummary}>
              <MaterialCommunityIcons name="checkbox-marked-circle-outline" size={15} color={theme.colors.success} />
              <Text style={styles.checklistSummaryText}>
                {completedChecklist}/{totalChecklist} Checklist items
              </Text>
            </View>
            {item.outstanding_actions && item.outstanding_actions.length > 0 && (
              <View style={styles.actionBadge}>
                <MaterialCommunityIcons name="alert-circle-outline" size={14} color={theme.colors.warning} />
                <Text style={styles.actionBadgeText}>
                  {item.outstanding_actions.length} action item
                </Text>
              </View>
            )}
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['bottom', 'left', 'right']}>
      <Header
        title="Occurrence Book"
        variant="profile"
        onPressBack={() => navigation.navigate('Home')}
        onPressQueue={() => setPendingModalVisible(true)}
        onPressProfile={() => navigation.navigate('More')}
      />

      {/* Offline Pending Uploads Banner */}
      {pendingUploads.length > 0 && (
        <TouchableOpacity
          style={styles.pendingBanner}
          onPress={() => setPendingModalVisible(true)}
          activeOpacity={0.8}
        >
          <MaterialCommunityIcons name="cloud-upload-outline" size={18} color="#fff" />
          <Text style={styles.pendingBannerText}>
            {pendingUploads.length} {pendingUploads.length === 1 ? 'upload' : 'uploads'} pending sync
          </Text>
          <View style={styles.pendingReviewPill}>
            <Text style={styles.pendingReviewText}>Review</Text>
            <MaterialCommunityIcons name="chevron-right" size={14} color="#fff" />
          </View>
        </TouchableOpacity>
      )}

      {/* Top Segmented Tab Switcher */}
      <View style={styles.tabSwitcher}>
        <TouchableOpacity
          style={[styles.switchBtn, activeTab === 'entries' && styles.switchBtnActive]}
          onPress={() => setActiveTab('entries')}
        >
          <MaterialCommunityIcons
            name="book-open-outline"
            size={18}
            color={activeTab === 'entries' ? '#ffffff' : theme.colors.textMuted}
          />
          <Text style={[styles.switchBtnText, activeTab === 'entries' && styles.switchBtnTextActive]}>
            Site Log Entries
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.switchBtn, activeTab === 'handovers' && styles.switchBtnActive]}
          onPress={() => setActiveTab('handovers')}
        >
          <MaterialCommunityIcons
            name="account-switch-outline"
            size={18}
            color={activeTab === 'handovers' ? '#ffffff' : theme.colors.textMuted}
          />
          <Text style={[styles.switchBtnText, activeTab === 'handovers' && styles.switchBtnTextActive]}>
            Shift Handovers
          </Text>
        </TouchableOpacity>
      </View>

      {/* Action and Filter Controls Row */}
      <View style={styles.actionsBar}>
        {activeTab === 'entries' ? (
          <>
            <View style={styles.searchBox}>
              <MaterialCommunityIcons name="magnify" size={18} color={theme.colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search log or OB#..."
                placeholderTextColor={theme.colors.textDim}
                value={searchQuery}
                onChangeText={setSearchQuery}
                onSubmitEditing={fetchEntries}
              />
              {searchQuery ? (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <MaterialCommunityIcons name="close" size={16} color={theme.colors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Unified Filter Trigger Button */}
            <TouchableOpacity
              style={[styles.filterBtn, activeFilterCount > 0 && styles.filterBtnActive]}
              onPress={openFilterModal}
            >
              <MaterialCommunityIcons
                name="filter-variant"
                size={18}
                color={activeFilterCount > 0 ? theme.colors.primary : theme.colors.text}
              />
              <Text style={[styles.filterBtnText, activeFilterCount > 0 && styles.filterBtnTextActive]}>
                Filter
              </Text>
              {activeFilterCount > 0 && (
                <View style={styles.filterCountBadge}>
                  <Text style={styles.filterCountText}>{activeFilterCount}</Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.primaryActionBtn}
              onPress={() => setCreateEntryVisible(true)}
            >
              <MaterialCommunityIcons name="plus" size={18} color="#ffffff" />
              <Text style={styles.primaryActionBtnText}>Add Entry</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Text style={styles.branchStatusText} numberOfLines={1}>
                {activeBranchName || 'Current Site Location'}
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.filterBtn, activeFilterCount > 0 && styles.filterBtnActive]}
              onPress={openFilterModal}
            >
              <MaterialCommunityIcons
                name="filter-variant"
                size={18}
                color={activeFilterCount > 0 ? theme.colors.primary : theme.colors.text}
              />
              <Text style={[styles.filterBtnText, activeFilterCount > 0 && styles.filterBtnTextActive]}>
                Filter
              </Text>
              {activeFilterCount > 0 && (
                <View style={styles.filterCountBadge}>
                  <Text style={styles.filterCountText}>{activeFilterCount}</Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.primaryActionBtn}
              onPress={() => setCreateHandoverVisible(true)}
            >
              <MaterialCommunityIcons name="plus" size={18} color="#ffffff" />
              <Text style={styles.primaryActionBtnText}>Handover</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Real Server Error Notice */}
      {errorMessage && (
        <View style={styles.errorNotice}>
          <MaterialCommunityIcons name="alert-circle-outline" size={18} color={theme.colors.danger} />
          <Text style={styles.errorNoticeText}>{errorMessage}</Text>
          <TouchableOpacity
            onPress={activeTab === 'entries' ? fetchEntries : fetchHandovers}
            style={styles.retryBtn}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Main Content List */}
      {activeTab === 'entries' ? (
        <FlatList
          data={entries}
          keyExtractor={(item) => item.id}
          renderItem={renderEntryItem}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={entriesLoading}
              onRefresh={fetchEntries}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary]}
            />
          }
          ListEmptyComponent={
            !entriesLoading ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons name="book-open-page-variant-outline" size={54} color={theme.colors.textDim} />
                <Text style={styles.emptyTitle}>No Occurrence Logs</Text>
                <Text style={styles.emptySubtitle}>
                  No events recorded for this branch{selectedDate ? ` on ${selectedDate}` : ''}.
                </Text>
                <Button
                  title="Log First Occurrence"
                  onPress={() => setCreateEntryVisible(true)}
                  variant="primary"
                  style={{ marginTop: 16 }}
                />
              </View>
            ) : undefined
          }
        />
      ) : (
        <FlatList
          data={handovers}
          keyExtractor={(item) => item.id}
          renderItem={renderHandoverItem}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={handoversLoading}
              onRefresh={fetchHandovers}
              tintColor={theme.colors.primary}
              colors={[theme.colors.primary]}
            />
          }
          ListEmptyComponent={
            !handoversLoading ? (
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons name="account-switch-outline" size={54} color={theme.colors.textDim} />
                <Text style={styles.emptyTitle}>No Shift Handovers</Text>
                <Text style={styles.emptySubtitle}>
                  {isCheckedIn
                    ? `No shift handovers found from the previous shift${selectedDate ? ` on ${selectedDate}` : ''}.`
                    : 'Check in to your shift to view incoming handovers from the previous shift.'}
                </Text>
                <Button
                  title="Initiate Shift Handover"
                  onPress={() => setCreateHandoverVisible(true)}
                  variant="primary"
                  style={{ marginTop: 16 }}
                />
              </View>
            ) : undefined
          }
        />
      )}

      {/* Unified Filter Modal (Type/Status + Date) */}
      <Modal
        visible={showFilterModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowFilterModal(false)}
      >
        <View style={styles.filterModalBackdrop}>
          <View style={styles.filterModalCard}>
            <View style={styles.filterModalHeader}>
              <Text style={styles.filterModalTitle}>
                {activeTab === 'entries' ? 'Filter Occurrence Logs' : 'Filter Shift Handovers'}
              </Text>
              <TouchableOpacity onPress={() => setShowFilterModal(false)}>
                <MaterialCommunityIcons name="close" size={20} color={theme.colors.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.filterModalScroll} showsVerticalScrollIndicator={false}>
              {/* Entry Type Filter (Entries tab) */}
              {activeTab === 'entries' ? (
                <View style={styles.filterSection}>
                  <Text style={styles.filterSectionLabel}>Entry Type</Text>
                  <View style={styles.filterChipsWrap}>
                    <TouchableOpacity
                      style={[styles.filterPill, draftTypeFilter === 'all' && styles.filterPillActive]}
                      onPress={() => setDraftTypeFilter('all')}
                    >
                      <Text
                        style={[
                          styles.filterPillText,
                          draftTypeFilter === 'all' && styles.filterPillTextActive,
                        ]}
                      >
                        All Types
                      </Text>
                    </TouchableOpacity>
                    {entryTypes.map((t) => (
                      <TouchableOpacity
                        key={t.key}
                        style={[styles.filterPill, draftTypeFilter === t.key && styles.filterPillActive]}
                        onPress={() => setDraftTypeFilter(t.key)}
                      >
                        <Text
                          style={[
                            styles.filterPillText,
                            draftTypeFilter === t.key && styles.filterPillTextActive,
                          ]}
                        >
                          {t.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : (
                <View style={styles.filterSection}>
                  <Text style={styles.filterSectionLabel}>Status</Text>
                  <View style={styles.filterChipsWrap}>
                    {[
                      { key: 'all', label: 'All Statuses' },
                      { key: 'pending', label: 'Pending' },
                      { key: 'acknowledged', label: 'Acknowledged' },
                      { key: 'overdue', label: 'Overdue' },
                    ].map((s) => (
                      <TouchableOpacity
                        key={s.key}
                        style={[
                          styles.filterPill,
                          draftHandoverStatus === s.key && styles.filterPillActive,
                        ]}
                        onPress={() => setDraftHandoverStatus(s.key)}
                      >
                        <Text
                          style={[
                            styles.filterPillText,
                            draftHandoverStatus === s.key && styles.filterPillTextActive,
                          ]}
                        >
                          {s.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {/* Date Filter */}
              <View style={styles.filterSection}>
                <Text style={styles.filterSectionLabel}>Date</Text>
                <View style={styles.quickDateRow}>
                  <TouchableOpacity
                    style={[
                      styles.quickDateBtn,
                      draftDate === '' && !customDateInput.trim() && styles.quickDateBtnActive,
                    ]}
                    onPress={() => handleSelectQuickDate('all')}
                  >
                    <Text
                      style={[
                        styles.quickDateBtnText,
                        draftDate === '' && !customDateInput.trim() && styles.quickDateBtnTextActive,
                      ]}
                    >
                      All Dates
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.quickDateBtn,
                      draftDate === todayStr && !customDateInput.trim() && styles.quickDateBtnActive,
                    ]}
                    onPress={() => handleSelectQuickDate('today')}
                  >
                    <Text
                      style={[
                        styles.quickDateBtnText,
                        draftDate === todayStr && !customDateInput.trim() && styles.quickDateBtnTextActive,
                      ]}
                    >
                      Today
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.quickDateBtn,
                      draftDate === yesterdayStr && !customDateInput.trim() && styles.quickDateBtnActive,
                    ]}
                    onPress={() => handleSelectQuickDate('yesterday')}
                  >
                    <Text
                      style={[
                        styles.quickDateBtnText,
                        draftDate === yesterdayStr && !customDateInput.trim() && styles.quickDateBtnTextActive,
                      ]}
                    >
                      Yesterday
                    </Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.customDateLabel}>Or Custom Date (YYYY-MM-DD):</Text>
                <TextInput
                  style={styles.customDateInput}
                  placeholder="YYYY-MM-DD (e.g. 2026-11-24)"
                  placeholderTextColor={theme.colors.textDim}
                  value={customDateInput}
                  onChangeText={setCustomDateInput}
                />
              </View>
            </ScrollView>

            <View style={styles.filterModalActions}>
              <Button
                title="Reset"
                variant="outline"
                size="sm"
                onPress={handleResetFilters}
                style={{ flex: 1, marginRight: 8 }}
              />
              <Button
                title="Apply Filters"
                variant="primary"
                size="sm"
                onPress={handleApplyFilters}
                style={{ flex: 1.5 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Modals */}
      <CreateEntryModal
        visible={createEntryVisible}
        onClose={() => setCreateEntryVisible(false)}
        branchId={activeBranchId}
        branchTimeZone={resolvedBranchTz}
        shiftId={activeShiftId}
        entryTypes={entryTypes}
        onSuccess={fetchEntries}
      />

      <OccurrenceDetailModal
        visible={Boolean(detailEntry)}
        onClose={() => setDetailEntry(null)}
        entry={detailEntry}
        branchTimeZone={resolvedBranchTz}
        onOpenCorrection={(entry) => setCorrectionEntry(entry)}
      />

      <CorrectionModal
        visible={Boolean(correctionEntry)}
        onClose={() => setCorrectionEntry(null)}
        entry={correctionEntry}
        entryTypes={entryTypes}
        onSuccess={fetchEntries}
      />

      <CreateHandoverModal
        visible={createHandoverVisible}
        onClose={() => setCreateHandoverVisible(false)}
        branchId={activeBranchId}
        shiftId={activeShiftId}
        checklistTemplates={handoverTemplates}
        onSuccess={fetchHandovers}
      />

      <HandoverDetailModal
        visible={Boolean(detailHandover)}
        onClose={() => setDetailHandover(null)}
        handover={detailHandover}
        branchTimeZone={resolvedBranchTz}
        onSuccess={fetchHandovers}
      />

      <PendingUploadsModal
        visible={pendingModalVisible}
        onClose={() => setPendingModalVisible(false)}
        branchTimeZone={resolvedBranchTz}
        onSynced={() => {
          fetchEntries();
          fetchHandovers();
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.warning,
    marginHorizontal: 16,
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 8,
  },
  pendingBannerText: {
    color: '#fff',
    fontSize: 12.5,
    fontWeight: '700',
    flex: 1,
  },
  pendingReviewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    gap: 2,
  },
  pendingReviewText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
  },
  tabSwitcher: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  switchBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 8,
    gap: 6,
  },
  switchBtnActive: {
    backgroundColor: theme.colors.primary,
  },
  switchBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  switchBtnTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  actionsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 8,
    gap: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: theme.colors.text,
    marginLeft: 6,
    paddingVertical: 0,
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 40,
    gap: 6,
  },
  filterBtnActive: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.primary,
  },
  filterBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: theme.colors.text,
  },
  filterBtnTextActive: {
    color: theme.colors.primary,
    fontWeight: '700',
  },
  filterCountBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  filterCountText: {
    color: theme.colors.textOnPrimary,
    fontSize: 10.5,
    fontWeight: '700',
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 8,
    gap: 4,
  },
  primaryActionBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '700',
  },
  branchStatusText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  filterPillActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  filterPillTextActive: {
    color: theme.colors.textOnPrimary,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 90,
  },
  entryCard: {
    marginBottom: 10,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  numberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  entryNumber: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  entryTime: {
    fontSize: 11,
    color: theme.colors.textDim,
    marginTop: 2,
  },
  narrativeSnippet: {
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.text,
    marginBottom: 8,
  },
  handoverGuardsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.backgroundDarker,
    padding: 8,
    borderRadius: 6,
    marginBottom: 8,
  },
  handoverGuardText: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  divider: {
    height: 1,
    backgroundColor: theme.colors.border,
    marginBottom: 8,
  },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  authorName: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  attachmentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  attachmentCount: {
    fontSize: 11.5,
    fontWeight: '600',
    color: theme.colors.primary,
  },
  checklistSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  checklistSummaryText: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  actionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionBadgeText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: theme.colors.warning,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 50,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.text,
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 20,
  },
  errorNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 10,
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
  },
  errorNoticeText: {
    flex: 1,
    fontSize: 12,
    color: theme.colors.danger,
    marginLeft: 6,
  },
  retryBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: theme.colors.danger,
    borderRadius: 4,
  },
  retryBtnText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  filterModalBackdrop: {
    flex: 1,
    backgroundColor: theme.colors.overlayDark,
    justifyContent: 'center',
    padding: 20,
  },
  filterModalCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    maxHeight: '80%',
  },
  filterModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  filterModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.text,
  },
  filterModalScroll: {
    marginBottom: 14,
  },
  filterSection: {
    marginBottom: 16,
  },
  filterSectionLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: theme.colors.textMuted,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  filterChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  quickDateRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  quickDateBtn: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  quickDateBtnActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  quickDateBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.text,
  },
  quickDateBtnTextActive: {
    color: theme.colors.textOnPrimary,
    fontWeight: '700',
  },
  customDateLabel: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginBottom: 6,
  },
  customDateInput: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: theme.colors.text,
  },
  filterModalActions: {
    flexDirection: 'row',
  },
});
