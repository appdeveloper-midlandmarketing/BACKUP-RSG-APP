import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { incidentsApi } from './api';
import { incidentsStorage } from './storage';
import { syncManager } from './syncManager';
import { useCheckInStatus } from './useCheckInStatus';
import type { MobileIncident, IncidentStatus, IncidentSeverity } from './types';
import { useAuth } from '../../context/AuthContext';
import { formatDateTimeInZone, resolveBranchTimeZone } from '../../utils/timezone';

interface MyIncidentsScreenProps {
  navigation: any;
}

export const MyIncidentsScreen: React.FC<MyIncidentsScreenProps> = ({ navigation }) => {
  const { user } = useAuth();
  const { isCheckedIn, isCheckingStatus } = useCheckInStatus();
  const [incidents, setIncidents] = useState<MobileIncident[]>([]);
  const [pendingUploads, setPendingUploads] = useState<MobileIncident[]>([]);
  const [drafts, setDrafts] = useState<MobileIncident[]>([]);
  const [filterTab, setFilterTab] = useState<'all' | 'pending' | 'drafts'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Load all incidents (local pending + local drafts + server list)
  const loadIncidents = async () => {
    try {
      const localPending = await incidentsStorage.getPendingUploads();
      const localDrafts = await incidentsStorage.getDrafts();
      setPendingUploads(localPending);
      setDrafts(localDrafts);

      let serverItems: MobileIncident[] = [];
      try {
        serverItems = await incidentsApi.fetchMyIncidents(1, 50);
      } catch (err) {
        // If offline, continue with local items
      }

      // Merge avoiding duplicate IDs
      const pendingIds = new Set(localPending.map((p) => p.id));
      const draftIds = new Set(localDrafts.map((d) => d.id));

      const combined: MobileIncident[] = [
        ...localPending,
        ...localDrafts,
        ...serverItems.filter((s) => !pendingIds.has(s.id) && !draftIds.has(s.id)),
      ];

      setIncidents(combined);
    } catch {
      // ignore
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadIncidents();
    }, [])
  );

  const onRefresh = () => {
    setIsRefreshing(true);
    loadIncidents();
  };

  const handleSyncNow = async () => {
    setIsSyncing(true);
    try {
      const { synced, failed } = await syncManager.syncPendingUploads();
      await loadIncidents();
      if (failed === 0 && synced > 0) {
        AppAlert.alert('Sync Complete', `Successfully uploaded ${synced} incident report${synced > 1 ? 's' : ''}.`);
      } else if (failed > 0) {
        AppAlert.alert('Sync Incomplete', `${synced} uploaded, ${failed} failed to upload. Will retry when connection improves.`);
      } else {
        AppAlert.alert('Up to Date', 'All incident reports are synced with the server.');
      }
    } catch (err: any) {
      AppAlert.alert('Sync Error', err?.message || 'Could not connect to server.');
    } finally {
      setIsSyncing(false);
    }
  };

  const getStatusChip = (status: IncidentStatus, isPending?: boolean) => {
    if (isPending) {
      return (
        <View style={[styles.chipBase, styles.chipPending]}>
          <MaterialCommunityIcons name="cloud-upload-outline" size={12} color="#d97706" />
          <Text style={styles.chipPendingText}>Pending upload</Text>
        </View>
      );
    }

    switch (status) {
      case 'draft':
        return (
          <View style={[styles.chipBase, styles.chipDraft]}>
            <MaterialCommunityIcons name="file-document-edit-outline" size={12} color={theme.colors.textMuted} />
            <Text style={styles.chipDraftText}>Draft</Text>
          </View>
        );
      case 'submitted':
        return (
          <View style={[styles.chipBase, styles.chipSubmitted]}>
            <MaterialCommunityIcons name="clock-outline" size={12} color="#d97706" />
            <Text style={styles.chipSubmittedText}>Submitted</Text>
          </View>
        );
      case 'reviewed':
        return (
          <View style={[styles.chipBase, styles.chipReviewed]}>
            <MaterialCommunityIcons name="check-circle-outline" size={12} color="#2563eb" />
            <Text style={styles.chipReviewedText}>Reviewed</Text>
          </View>
        );
      case 'approved':
        return (
          <View style={[styles.chipBase, styles.chipApproved]}>
            <MaterialCommunityIcons name="shield-check-outline" size={12} color="#059669" />
            <Text style={styles.chipApprovedText}>Approved</Text>
          </View>
        );
      case 'closed':
        return (
          <View style={[styles.chipBase, styles.chipClosed]}>
            <MaterialCommunityIcons name="lock-outline" size={12} color={theme.colors.textDim} />
            <Text style={styles.chipClosedText}>Closed</Text>
          </View>
        );
    }
  };

  const getSeverityBadge = (severity: IncidentSeverity) => {
    const isCrit = severity === 'critical';
    return (
      <View style={[styles.severityBadge, isCrit && styles.severityCriticalBadge]}>
        <Text style={[styles.severityText, isCrit && styles.severityCriticalText]}>
          {severity.toUpperCase()}
        </Text>
      </View>
    );
  };

  // Filtered List
  const displayItems = incidents.filter((item) => {
    if (filterTab === 'pending') return item.isPendingUpload;
    if (filterTab === 'drafts') return item.status === 'draft';
    return true;
  });

  const renderItem = ({ item }: { item: MobileIncident }) => {
    const isDraft = item.status === 'draft';
    const isPending = item.isPendingUpload;

    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => {
          if (isDraft) {
            navigation.navigate('ReportIncident', { draftId: item.id });
          } else if (isPending) {
            navigation.navigate('PendingUploads');
          } else {
            navigation.navigate('IncidentDetail', { incidentId: item.id, localData: item });
          }
        }}
        style={styles.cardWrapper}
      >
        <Card style={styles.incidentCard}>
          <View style={styles.cardHeader}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {getStatusChip(item.status, isPending)}
              {getSeverityBadge(item.severity)}
              <Text style={styles.categoryName} numberOfLines={1}>
                {item.category_name || 'General Incident'}
              </Text>
            </View>

            <MaterialCommunityIcons name="chevron-right" size={20} color={theme.colors.borderLight} />
          </View>

          <Text style={styles.incidentTitle} numberOfLines={2}>
            {item.title}
          </Text>

          <View style={styles.cardMetaRow}>
            <View style={styles.metaItem}>
              <MaterialCommunityIcons name="clock-outline" size={14} color={theme.colors.textDim} />
              <Text style={styles.metaText}>
                {formatDateTimeInZone(
                  item.time_of_event,
                  resolveBranchTimeZone(item, user?.branch),
                  { includeYear: true }
                )}
              </Text>
            </View>

            <View style={styles.metaItem}>
              <MaterialCommunityIcons name="map-marker-outline" size={14} color={theme.colors.textDim} />
              <Text style={styles.metaText} numberOfLines={1}>
                {item.location_name}
              </Text>
            </View>

            {item.attachments && item.attachments.length > 0 && (
              <View style={styles.metaItem}>
                <MaterialCommunityIcons name="paperclip" size={14} color={theme.colors.textDim} />
                <Text style={styles.metaText}>{item.attachments.length} {item.attachments.length === 1 ? 'file' : 'files'}</Text>
              </View>
            )}
          </View>

          {/* Quick Edit Action if Draft */}
          {isDraft && (
            <View style={styles.draftActionRow}>
              <Text style={styles.draftNote}>Saved locally on device</Text>
              <TouchableOpacity
                style={[styles.draftEditBtn, !isCheckedIn && { opacity: 0.45 }]}
                disabled={!isCheckedIn}
                onPress={() => {
                  if (!isCheckedIn) return;
                  navigation.navigate('ReportIncident', { draftId: item.id });
                }}
              >
                <MaterialCommunityIcons
                  name="pencil"
                  size={14}
                  color={isCheckedIn ? theme.colors.primary : theme.colors.textDim}
                />
                <Text style={[styles.draftEditText, !isCheckedIn && { color: theme.colors.textDim }]}>
                  Edit Draft
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Pending Upload Warning & Retry */}
          {isPending && (
            <View style={styles.pendingActionRow}>
              <Text style={styles.pendingNote}>
                {item.uploadError ? `Error: ${item.uploadError}` : 'Waiting for connection to upload...'}
              </Text>
              <TouchableOpacity style={styles.retryBtn} onPress={handleSyncNow} disabled={isSyncing}>
                <MaterialCommunityIcons name="sync" size={14} color="#d97706" />
                <Text style={styles.retryBtnText}>Retry Upload</Text>
              </TouchableOpacity>
            </View>
          )}
        </Card>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <Header
        title="My Incidents"
        onPressBack={() => navigation.goBack()}
        rightAction={
          <TouchableOpacity
            onPress={() => {
              if (!isCheckedIn) return;
              navigation.navigate('ReportIncident');
            }}
            disabled={!isCheckedIn}
            style={[styles.headerPlusBtn, !isCheckedIn && { opacity: 0.4 }]}
          >
            <MaterialCommunityIcons
              name="plus"
              size={24}
              color={isCheckedIn ? theme.colors.primary : theme.colors.textDim}
            />
          </TouchableOpacity>
        }
      />

      {!isCheckingStatus && !isCheckedIn && (
        <View style={styles.disabledNoticeBanner}>
          <MaterialCommunityIcons name="lock-outline" size={16} color={theme.colors.textMuted} />
          <Text style={styles.disabledNoticeText}>
            Check in to your shift to report or edit incidents.
          </Text>
        </View>
      )}

      {/* Filter Tabs */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabButton, filterTab === 'all' && styles.tabButtonActive]}
          onPress={() => setFilterTab('all')}
        >
          <Text style={[styles.tabText, filterTab === 'all' && styles.tabTextActive]}>
            All ({incidents.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabButton, filterTab === 'pending' && styles.tabButtonActive]}
          onPress={() => setFilterTab('pending')}
        >
          <Text style={[styles.tabText, filterTab === 'pending' && styles.tabTextActive]}>
            Pending ({pendingUploads.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabButton, filterTab === 'drafts' && styles.tabButtonActive]}
          onPress={() => setFilterTab('drafts')}
        >
          <Text style={[styles.tabText, filterTab === 'drafts' && styles.tabTextActive]}>
            Drafts ({drafts.length})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Global Sync Banner if Pending Uploads Exist */}
      {pendingUploads.length > 0 && (
        <View style={styles.syncBanner}>
          <MaterialCommunityIcons name="cloud-upload" size={18} color="#d97706" />
          <Text style={styles.syncBannerText}>
            {pendingUploads.length} report{pendingUploads.length > 1 ? 's' : ''} stored offline
          </Text>
          <TouchableOpacity style={styles.syncNowBtn} onPress={handleSyncNow} disabled={isSyncing}>
            {isSyncing ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.syncNowText}>Sync Now</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* Incidents List */}
      <FlatList
        data={displayItems}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
        ListEmptyComponent={
          isLoading ? (
            <ActivityIndicator size="large" color={theme.colors.primary} style={{ marginTop: 40 }} />
          ) : (
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons name="clipboard-text-off-outline" size={48} color={theme.colors.textDim} />
              <Text style={styles.emptyTitle}>No incident reports found</Text>
              <Text style={styles.emptySubtitle}>
                {filterTab === 'pending'
                  ? 'No incidents waiting for upload.'
                  : filterTab === 'drafts'
                  ? 'No drafts currently saved.'
                  : 'You have not submitted any incident reports yet.'}
              </Text>
              <Button
                title="Report New Incident"
                variant="primary"
                size="md"
                disabled={!isCheckedIn}
                onPress={() => {
                  if (!isCheckedIn) return;
                  navigation.navigate('ReportIncident');
                }}
                style={{ marginTop: 16 }}
              />
            </View>
          )
        }
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  headerPlusBtn: {
    padding: 6,
  },
  disabledNoticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.inkMuted,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  disabledNoticeText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  tabBar: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
  },
  tabButtonActive: {
    backgroundColor: theme.colors.primaryMuted,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  tabTextActive: {
    color: theme.colors.primary,
    fontWeight: '700',
  },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(217, 119, 6, 0.25)',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  syncBannerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: '#d97706',
  },
  syncNowBtn: {
    backgroundColor: '#d97706',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 6,
  },
  syncNowText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  listContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
  cardWrapper: {
    marginBottom: 4,
  },
  incidentCard: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  categoryName: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  chipBase: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  chipPending: {
    backgroundColor: 'rgba(217, 119, 6, 0.15)',
  },
  chipPendingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#d97706',
  },
  chipDraft: {
    backgroundColor: theme.colors.backgroundDarker,
  },
  chipDraftText: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  chipSubmitted: {
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
  },
  chipSubmittedText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#d97706',
  },
  chipReviewed: {
    backgroundColor: 'rgba(37, 99, 235, 0.12)',
  },
  chipReviewedText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563eb',
  },
  chipApproved: {
    backgroundColor: 'rgba(5, 150, 105, 0.12)',
  },
  chipApprovedText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  chipClosed: {
    backgroundColor: 'rgba(113, 113, 122, 0.12)',
  },
  chipClosedText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textDim,
  },
  severityBadge: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
    backgroundColor: theme.colors.backgroundDarker,
  },
  severityCriticalBadge: {
    backgroundColor: 'rgba(235, 5, 5, 0.15)',
  },
  severityText: {
    fontSize: 10,
    fontWeight: '700',
    color: theme.colors.textDim,
  },
  severityCriticalText: {
    color: '#eb0505',
  },
  incidentTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 8,
    lineHeight: 20,
  },
  cardMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 12,
    color: theme.colors.textDim,
  },
  draftActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  draftNote: {
    fontSize: 11.5,
    color: theme.colors.textDim,
    fontStyle: 'italic',
  },
  draftEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  draftEditText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  pendingActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(217, 119, 6, 0.25)',
  },
  pendingNote: {
    flex: 1,
    fontSize: 11.5,
    color: '#d97706',
    marginRight: 8,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(217, 119, 6, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  retryBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#d97706',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 24,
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
  },
});
