import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Card } from '../../components/common/Card';
import type { OccurrencePendingUpload } from './types';
import { occurrenceStorage } from './storage';
import { occurrenceSyncManager } from './syncManager';
import { useAuth } from '../../context/AuthContext';
import { formatDateTimeInZone, resolveBranchTimeZone } from '../../utils/timezone';

interface PendingUploadsModalProps {
  visible: boolean;
  onClose: () => void;
  onSynced: () => void;
  branchTimeZone?: string | null;
}

export const PendingUploadsModal: React.FC<PendingUploadsModalProps> = ({
  visible,
  onClose,
  onSynced,
  branchTimeZone,
}) => {
  const { user } = useAuth();
  const resolvedTz = resolveBranchTimeZone(branchTimeZone, user?.branch);
  const [pendingList, setPendingList] = useState<OccurrencePendingUpload[]>([]);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      occurrenceStorage.getPendingUploads().then(setPendingList);
    }
  }, [visible]);

  useEffect(() => {
    const unsubscribe = occurrenceSyncManager.subscribe((list) => {
      setPendingList(list);
    });
    return unsubscribe;
  }, []);

  const handleRetryItem = async (item: OccurrencePendingUpload) => {
    setRetryingId(item.id);
    try {
      const res = await occurrenceSyncManager.syncItem(item.id, true);
      if (res.success) {
        AppAlert.alert('Synced', 'Item successfully uploaded to the server.');
        onSynced();
      } else {
        AppAlert.alert('Upload Failed', res.error || 'Server rejected the upload.');
      }
    } finally {
      setRetryingId(null);
    }
  };

  const handleRetryAll = async () => {
    for (const item of pendingList) {
      await occurrenceSyncManager.syncItem(item.id, true);
    }
    onSynced();
  };

  const handleDiscard = (item: OccurrencePendingUpload) => {
    AppAlert.alert(
      'Discard Pending Item',
      'Are you sure you want to remove this pending upload from your phone?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: async () => {
            await occurrenceStorage.removePendingUpload(item.id);
            setPendingList(await occurrenceStorage.getPendingUploads());
          },
        },
      ]
    );
  };

  const renderItem = ({ item }: { item: OccurrencePendingUpload }) => {
    const isRetrying = retryingId === item.id || item.is_syncing;
    const kindLabel =
      item.kind === 'entry' ? 'Occurrence Entry' : item.kind === 'correction' ? 'Entry Correction' : 'Shift Handover';

    return (
      <Card style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <View style={styles.badgeRow}>
              <Badge label={kindLabel.toUpperCase()} variant="info" />
              {item.needs_attention && (
                <Badge label="Needs Attention" variant="danger" style={{ marginLeft: 6 }} />
              )}
              {item.is_syncing && (
                <Badge label="Syncing..." variant="warning" style={{ marginLeft: 6 }} />
              )}
            </View>
            <Text style={styles.eventTime}>
              Event Time: {formatDateTimeInZone(item.time_of_event, resolvedTz, { includeYear: true })}
            </Text>
          </View>

          <TouchableOpacity
            onPress={() => handleDiscard(item)}
            style={styles.discardBtn}
            disabled={isRetrying}
          >
            <MaterialCommunityIcons name="trash-can-outline" size={20} color={theme.colors.danger} />
          </TouchableOpacity>
        </View>

        {/* Narrative / content summary */}
        <Text style={styles.narrativeText} numberOfLines={2}>
          {item.kind === 'entry' && item.data.narrative}
          {item.kind === 'correction' && `Reason: ${item.data.correction_reason}`}
          {item.kind === 'handover' && (item.data.notes || 'Shift Handover Briefing')}
        </Text>

        {/* Attachments info */}
        {item.files && item.files.length > 0 && (
          <View style={styles.attachmentRow}>
            <MaterialCommunityIcons name="paperclip" size={14} color={theme.colors.primary} />
            <Text style={styles.attachmentText}>
              {item.files.length} attached {item.files.length === 1 ? 'file' : 'files'}
            </Text>
          </View>
        )}

        {/* Real server error display */}
        {item.last_error && (
          <View style={styles.errorContainer}>
            <MaterialCommunityIcons name="alert-circle-outline" size={15} color={theme.colors.danger} />
            <Text style={styles.errorText}>
              {item.last_error}
              {item.last_error_status ? ` (HTTP ${item.last_error_status})` : ''}
            </Text>
          </View>
        )}

        {/* Upload Progress bar */}
        {item.upload_progress !== undefined && item.upload_progress > 0 && item.upload_progress < 100 && (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${item.upload_progress}%` }]} />
          </View>
        )}

        <View style={styles.footerRow}>
          <Text style={styles.attemptText}>
            Attempts: {item.attempt_count || 0}
          </Text>
          <TouchableOpacity
            style={[styles.retryBtn, isRetrying && { opacity: 0.6 }]}
            onPress={() => handleRetryItem(item)}
            disabled={isRetrying}
          >
            {isRetrying ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <MaterialCommunityIcons name="sync" size={15} color="#fff" />
                <Text style={styles.retryBtnText}>Retry Upload</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </Card>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheetContainer}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>Pending Offline Uploads</Text>
              <Text style={styles.modalSubtitle}>
                {pendingList.length} {pendingList.length === 1 ? 'item' : 'items'} awaiting server confirmation
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <MaterialCommunityIcons name="close" size={22} color={theme.colors.textMuted} />
            </TouchableOpacity>
          </View>

          {pendingList.length > 0 && (
            <View style={styles.topActionsBar}>
              <Text style={styles.syncHint}>
                Network & 5xx errors auto-retry. 4xx errors require manual review.
              </Text>
              <TouchableOpacity style={styles.retryAllBtn} onPress={handleRetryAll}>
                <MaterialCommunityIcons name="cloud-upload" size={16} color="#fff" />
                <Text style={styles.retryAllBtnText}>Retry All</Text>
              </TouchableOpacity>
            </View>
          )}

          <FlatList
            data={pendingList}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <MaterialCommunityIcons name="check-circle-outline" size={48} color={theme.colors.success} />
                <Text style={styles.emptyTitle}>All Caught Up!</Text>
                <Text style={styles.emptySubtitle}>
                  No pending offline logs or handovers. All events are confirmed on the server.
                </Text>
              </View>
            }
          />

          <View style={styles.modalFooter}>
            <Button title="Close" variant="outline" onPress={onClose} style={{ flex: 1 }} />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '88%',
    paddingBottom: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: theme.colors.text,
  },
  modalSubtitle: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
  },
  topActionsBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 8,
    backgroundColor: theme.colors.backgroundDarker,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  syncHint: {
    fontSize: 11,
    color: theme.colors.textMuted,
    flex: 1,
    marginRight: 10,
  },
  retryAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    gap: 4,
  },
  retryAllBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  listContent: {
    padding: 16,
  },
  card: {
    marginBottom: 12,
    backgroundColor: theme.colors.backgroundDarker,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  eventTime: {
    fontSize: 11,
    color: theme.colors.textDim,
    marginTop: 4,
  },
  discardBtn: {
    padding: 4,
  },
  narrativeText: {
    fontSize: 13,
    color: theme.colors.text,
    lineHeight: 18,
    marginBottom: 6,
  },
  attachmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 6,
  },
  attachmentText: {
    fontSize: 11.5,
    color: theme.colors.primary,
    fontWeight: '600',
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.dangerBg,
    padding: 8,
    borderRadius: 6,
    gap: 6,
    marginBottom: 8,
  },
  errorText: {
    fontSize: 12,
    color: theme.colors.danger,
    flex: 1,
  },
  progressTrack: {
    height: 4,
    backgroundColor: theme.colors.border,
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFill: {
    height: '100%',
    backgroundColor: theme.colors.primary,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: 8,
  },
  attemptText: {
    fontSize: 11,
    color: theme.colors.textDim,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    gap: 4,
  },
  retryBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.text,
    marginTop: 10,
  },
  emptySubtitle: {
    fontSize: 13,
    color: theme.colors.textMuted,
    textAlign: 'center',
    marginTop: 4,
  },
  modalFooter: {
    paddingHorizontal: 20,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
});
