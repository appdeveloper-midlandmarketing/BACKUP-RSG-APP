import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  RefreshControl,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { syncManager } from './syncManager';
import type { MobileIncident } from './types';
import { useAuth } from '../../context/AuthContext';
import { formatTimeInZone, resolveBranchTimeZone } from '../../utils/timezone';

interface PendingUploadsScreenProps {
  navigation: any;
}

export const PendingUploadsScreen: React.FC<PendingUploadsScreenProps> = ({ navigation }) => {
  const { user } = useAuth();
  const [pendingList, setPendingList] = useState<MobileIncident[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    // Subscribe to syncManager state
    const unsubscribe = syncManager.subscribe((list) => {
      setPendingList(list);
    });

    // Clock interval to update "Retrying in Xs" countdown
    const clock = setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => {
      unsubscribe();
      clearInterval(clock);
    };
  }, []);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await syncManager.checkAndSync();
    setIsRefreshing(false);
  };

  const handleRetrySingle = async (item: MobileIncident) => {
    const res = await syncManager.syncItem(item.id, true);
    if (!res.success) {
      AppAlert.alert('Upload Failed', res.error || 'Server rejected the report.');
    }
  };

  const handleDeleteSingle = (item: MobileIncident) => {
    AppAlert.alert(
      'Delete Pending Report?',
      `Discard "${item.title}" and its ${item.attachments?.length || 0} attached ${(item.attachments?.length || 0) === 1 ? 'file' : 'files'}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await syncManager.deleteItem(item.id);
          },
        },
      ]
    );
  };

  const handleSyncAll = async () => {
    for (const item of pendingList) {
      await syncManager.syncItem(item.id, true);
    }
  };

  const renderItem = ({ item }: { item: MobileIncident }) => {
    const isSyncing = Boolean(item.isSyncingNow);
    const retrySecs = item.nextRetryAt ? Math.max(0, Math.ceil((item.nextRetryAt - now) / 1000)) : 0;
    const progress = item.uploadProgress ?? 0;

    return (
      <Card style={styles.card}>
        {/* Top Header Row */}
        <View style={styles.cardHeaderRow}>
          <View style={styles.badgeRow}>
            {item.needsAttention ? (
              <View style={styles.badgeDanger}>
                <MaterialCommunityIcons name="alert-circle" size={14} color="#eb0505" />
                <Text style={styles.badgeDangerText}>Needs attention</Text>
              </View>
            ) : isSyncing ? (
              <View style={styles.badgeSyncing}>
                <ActivityIndicator size="small" color="#eb0505" style={{ marginRight: 4 }} />
                <Text style={styles.badgeSyncingText}>
                  {item.totalPhotos
                    ? `Uploading photo ${item.currentPhotoIndex || 1}/${item.totalPhotos} (${progress}%)`
                    : `Uploading (${progress}%)...`}
                </Text>
              </View>
            ) : retrySecs > 0 ? (
              <View style={styles.badgePending}>
                <MaterialCommunityIcons name="clock-outline" size={14} color="#d97706" />
                <Text style={styles.badgePendingText}>Retrying in {retrySecs}s</Text>
              </View>
            ) : (
              <View style={styles.badgePending}>
                <MaterialCommunityIcons name="cloud-upload-outline" size={14} color="#d97706" />
                <Text style={styles.badgePendingText}>Pending upload</Text>
              </View>
            )}

            <Badge
              label={item.severity.toUpperCase()}
              variant={
                item.severity === 'critical' || item.severity === 'high'
                  ? 'danger'
                  : item.severity === 'medium'
                  ? 'warning'
                  : 'neutral'
              }
            />
          </View>
        </View>

        {/* Title */}
        <Text style={styles.title}>{item.title}</Text>
        <Text style={styles.categoryText}>Category: {item.category_name || 'General Security'}</Text>

        {/* Location & Time of Event */}
        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <MaterialCommunityIcons name="map-marker-outline" size={14} color="#71717a" />
            <Text style={styles.metaText} numberOfLines={1}>{item.location_name}</Text>
          </View>
          <View style={styles.metaItem}>
            <MaterialCommunityIcons name="clock-time-four-outline" size={14} color="#71717a" />
            <Text style={styles.metaText}>
              {formatTimeInZone(item.time_of_event, resolveBranchTimeZone(item, user?.branch))}
            </Text>
          </View>
        </View>

        {/* Real Server Error Message Callout Box */}
        {(item.needsAttention || item.uploadError) && (
          <View
            style={[
              styles.errorBox,
              item.needsAttention && styles.errorBoxCritical,
            ]}
          >
            <MaterialCommunityIcons
              name={item.needsAttention ? 'alert-octagon' : 'alert-circle-outline'}
              size={18}
              color={item.needsAttention ? '#eb0505' : '#d97706'}
            />
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.errorTitle,
                  item.needsAttention && styles.errorTitleCritical,
                ]}
              >
                {item.needsAttention ? 'Server Error (Needs Attention):' : 'Last upload attempt failed:'}
              </Text>
              <Text style={styles.errorText}>
                {item.needsAttentionReason || item.uploadError || 'Network connection unavailable.'}
              </Text>
            </View>
          </View>
        )}

        {/* Live Upload Progress Bar */}
        {isSyncing && (
          <View style={styles.progressBarWrapper}>
            <View style={styles.progressBarTrack}>
              <View style={[styles.progressBarFill, { width: `${Math.max(5, progress)}%` }]} />
            </View>
            <Text style={styles.progressLabel}>{progress}%</Text>
          </View>
        )}

        {/* Attachments Preview Row */}
        {item.attachments && item.attachments.length > 0 && (
          <View style={styles.attachmentsSection}>
            <Text style={styles.attachmentsLabel}>
              Attachments ({item.attachments.length}):
            </Text>
            <View style={styles.thumbnailsRow}>
              {item.attachments.map((att, idx) => (
                <View key={att.id || idx} style={styles.thumbWrapper}>
                  {att.type?.startsWith('video/') ? (
                    <View style={styles.videoPlaceholder}>
                      <MaterialCommunityIcons name="video" size={20} color="#ffffff" />
                    </View>
                  ) : (
                    <Image source={{ uri: att.uri }} style={styles.thumbnail} resizeMode="cover" />
                  )}
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Action Buttons: Retry Now & Delete Draft */}
        <View style={styles.actionRow}>
          <View style={{ flex: 1.2 }}>
            <Button
              title={isSyncing ? 'Uploading...' : 'Retry now'}
              variant="primary"
              size="sm"
              disabled={isSyncing}
              onPress={() => handleRetrySingle(item)}
              leftIcon={
                isSyncing ? (
                  <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 6 }} />
                ) : (
                  <MaterialCommunityIcons name="reload" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                )
              }
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Delete draft"
              variant="outline"
              size="sm"
              disabled={isSyncing}
              onPress={() => handleDeleteSingle(item)}
              leftIcon={
                <MaterialCommunityIcons name="trash-can-outline" size={16} color="#eb0505" style={{ marginRight: 6 }} />
              }
              style={styles.deleteButton}
              textStyle={{ color: '#eb0505' }}
            />
          </View>
        </View>
      </Card>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <Header
        title="Pending Uploads"
        onPressBack={() => navigation.goBack()}
        rightAction={
          pendingList.length > 1 ? (
            <TouchableOpacity onPress={handleSyncAll} style={styles.syncAllHeaderBtn}>
              <Text style={styles.syncAllHeaderText}>Sync All</Text>
            </TouchableOpacity>
          ) : undefined
        }
      />

      <FlatList
        data={pendingList}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={theme.colors.primary}
            colors={[theme.colors.primary]}
          />
        }
        ListHeaderComponent={
          pendingList.length > 0 ? (
            <View style={styles.bannerInfo}>
              <MaterialCommunityIcons name="information-outline" size={18} color="#0284c7" />
              <Text style={styles.bannerInfoText}>
                Reports are saved safely on your device and retry automatically with backoff. They are never removed until the server confirms.
              </Text>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <MaterialCommunityIcons name="cloud-check-outline" size={48} color="#059669" />
            </View>
            <Text style={styles.emptyTitle}>All Reports Synced</Text>
            <Text style={styles.emptySubtitle}>
              You have no pending incident uploads waiting to sync with the server.
            </Text>
            <Button
              title="Back to Incidents"
              variant="outline"
              size="md"
              onPress={() => navigation.goBack()}
              style={{ marginTop: 20 }}
            />
          </View>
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
  listContent: {
    padding: 16,
    paddingBottom: 40,
  },
  bannerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(2, 132, 199, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(2, 132, 199, 0.25)',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  bannerInfoText: {
    flex: 1,
    fontSize: 12,
    color: '#0369a1',
    lineHeight: 17,
  },
  syncAllHeaderBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#eb0505',
  },
  syncAllHeaderText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  card: {
    marginBottom: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    backgroundColor: theme.colors.surface,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  badgePending: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgePendingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#d97706',
  },
  badgeSyncing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(235, 5, 5, 0.10)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeSyncingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#eb0505',
  },
  badgeDanger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(235, 5, 5, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeDangerText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#eb0505',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.text,
    marginBottom: 4,
  },
  categoryText: {
    fontSize: 13,
    color: theme.colors.textMuted,
    marginBottom: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginBottom: 12,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 12,
    color: '#71717a',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  errorBoxCritical: {
    backgroundColor: '#fff1f2',
    borderColor: '#fecdd3',
  },
  errorTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#b45309',
    marginBottom: 2,
  },
  errorTitleCritical: {
    color: '#e11d48',
  },
  errorText: {
    fontSize: 12,
    color: '#374151',
    lineHeight: 16,
  },
  progressBarWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  progressBarTrack: {
    flex: 1,
    height: 8,
    backgroundColor: '#f3f4f6',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#eb0505',
    borderRadius: 4,
  },
  progressLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#eb0505',
    width: 35,
  },
  attachmentsSection: {
    marginBottom: 14,
  },
  attachmentsLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textMuted,
    marginBottom: 6,
  },
  thumbnailsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  thumbWrapper: {
    width: 50,
    height: 50,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#e5e7eb',
  },
  thumbnail: {
    width: '100%',
    height: '100%',
  },
  videoPlaceholder: {
    flex: 1,
    backgroundColor: '#111111',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  deleteButton: {
    borderColor: 'rgba(235, 5, 5, 0.4)',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 20,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(5, 150, 105, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.text,
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 13,
    color: theme.colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
});
