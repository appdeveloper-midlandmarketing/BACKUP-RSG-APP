import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import type { OccurrenceEntry } from './types';
import { occurrenceBookApi, getOccurrenceFileUrl } from './api';
import { useAuth } from '../../context/AuthContext';
import { formatDateTimeInZone, resolveBranchTimeZone } from '../../utils/timezone';

interface OccurrenceDetailModalProps {
  visible: boolean;
  onClose: () => void;
  entry: OccurrenceEntry | null;
  branchTimeZone?: string | null;
  onOpenCorrection: (entry: OccurrenceEntry) => void;
}

export const OccurrenceDetailModal: React.FC<OccurrenceDetailModalProps> = ({
  visible,
  onClose,
  entry: initialEntry,
  branchTimeZone,
  onOpenCorrection,
}) => {
  const { user } = useAuth();
  const [showHistory, setShowHistory] = useState(false);
  const [fullEntry, setFullEntry] = useState<OccurrenceEntry | null>(initialEntry);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);

  useEffect(() => {
    if (visible && initialEntry) {
      setFullEntry(initialEntry);
      setShowHistory(false);
      // Fetch fresh details with full version history and attachments
      setIsLoadingDetails(true);
      occurrenceBookApi
        .getEntryById(initialEntry.id)
        .then((detailed) => {
          if (detailed) setFullEntry(detailed);
        })
        .catch(() => {
          // Keep initial entry on network error
        })
        .finally(() => {
          setIsLoadingDetails(false);
        });
    }
  }, [visible, initialEntry]);

  if (!fullEntry) return null;

  const versions = fullEntry.versions || [];
  const attachments = fullEntry.attachments || [];
  const isCorrected = fullEntry.version > 1;
  const entryTz = resolveBranchTimeZone(fullEntry, branchTimeZone, user?.branch);

  const handleOpenDoc = (url: string) => {
    const fullUrl = getOccurrenceFileUrl(url);
    Linking.openURL(fullUrl).catch(() => {});
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheetContainer}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <View style={styles.titleRow}>
                <Text style={styles.modalTitle}>{fullEntry.entry_number}</Text>
                {isCorrected ? (
                  <Badge label="Corrected" variant="warning" style={{ marginLeft: 8 }} />
                ) : (
                  <Badge label="Original" variant="info" style={{ marginLeft: 8 }} />
                )}
                <Badge label={`v${fullEntry.version}`} variant="neutral" style={{ marginLeft: 4 }} />
              </View>
              <Text style={styles.modalSubtitle}>
                {fullEntry.branch_name || 'Site Location'} • {formatDateTimeInZone(fullEntry.time_of_event, entryTz, { includeYear: true })}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <MaterialCommunityIcons name="close" size={22} color={theme.colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            {isLoadingDetails && (
              <View style={styles.loadingBanner}>
                <ActivityIndicator size="small" color={theme.colors.primary} />
                <Text style={styles.loadingBannerText}>Loading latest audit version history...</Text>
              </View>
            )}

            {/* Metadata Card */}
            <View style={styles.metaCard}>
              <View style={styles.metaRow}>
                <View style={styles.metaCol}>
                  <Text style={styles.metaLabel}>Category</Text>
                  <Text style={styles.metaValue}>{fullEntry.type.toUpperCase()}</Text>
                </View>
                <View style={styles.metaCol}>
                  <Text style={styles.metaLabel}>Logged By</Text>
                  <Text style={styles.metaValue}>{fullEntry.author_name || 'Officer'}</Text>
                </View>
              </View>
              <View style={[styles.metaRow, { marginTop: 10 }]}>
                <View style={styles.metaCol}>
                  <Text style={styles.metaLabel}>Shift Session</Text>
                  <Text style={styles.metaValue}>{fullEntry.shift_name || 'Rota Duty'}</Text>
                </View>
                <View style={styles.metaCol}>
                  <Text style={styles.metaLabel}>Report Status</Text>
                  <Text style={styles.metaValue}>
                    {fullEntry.is_hidden_from_report ? 'Excluded from PDF' : 'Included in Daily PDF'}
                  </Text>
                </View>
              </View>
            </View>

            {/* Narrative Content */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Observation Narrative</Text>
              <View style={styles.narrativeBox}>
                <Text style={styles.narrativeText}>{fullEntry.narrative}</Text>
              </View>
            </View>

            {/* Attachments */}
            {attachments.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>
                  Attached Photos & Documents ({attachments.length})
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.attachmentsRow}>
                  {attachments.map((att) => {
                    const fullUrl = getOccurrenceFileUrl(att.file_url);
                    const isImg = att.file_type?.includes('image') || att.file_name?.match(/\.(jpg|jpeg|png)$/i);
                    return (
                      <TouchableOpacity
                        key={att.id}
                        style={styles.attachmentCard}
                        onPress={() => handleOpenDoc(att.file_url)}
                      >
                        {isImg ? (
                          <Image source={{ uri: fullUrl }} style={styles.attachmentThumb} />
                        ) : (
                          <View style={styles.docThumb}>
                            <MaterialCommunityIcons name="file-pdf-box" size={32} color={theme.colors.primary} />
                            <Text numberOfLines={1} style={styles.docName}>{att.original_name || att.file_name}</Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Version History Audit Log */}
            {versions.length > 0 && (
              <View style={styles.section}>
                <TouchableOpacity
                  style={styles.historyToggle}
                  onPress={() => setShowHistory(!showHistory)}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <MaterialCommunityIcons name="history" size={18} color={theme.colors.primary} />
                    <Text style={styles.historyToggleText}>
                      Audit Version History ({versions.length} {versions.length === 1 ? 'version' : 'versions'})
                    </Text>
                  </View>
                  <MaterialCommunityIcons
                    name={showHistory ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={theme.colors.textMuted}
                  />
                </TouchableOpacity>

                {showHistory && (
                  <View style={styles.historyContainer}>
                    {versions.map((ver) => (
                      <View key={ver.id} style={styles.historyItem}>
                        <View style={styles.historyBadgeRow}>
                          <Badge
                            label={`v${ver.version_number}${ver.version_number === 1 ? ' (Initial)' : ''}`}
                            variant={ver.version_number === fullEntry.version ? 'success' : 'neutral'}
                          />
                          <Text style={styles.historyDate}>
                            {formatDateTimeInZone(ver.created_at, entryTz, { includeYear: true })}
                          </Text>
                        </View>
                        {ver.correction_reason && (
                          <Text style={styles.historyReason}>
                            Reason: {ver.correction_reason}
                          </Text>
                        )}
                        <Text style={styles.historyAuthor}>
                          Editor: {ver.author_name}
                        </Text>
                        <Text style={styles.historyNarrative} numberOfLines={3}>
                          "{ver.narrative}"
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
          </ScrollView>

          {/* Footer Actions: Strictly NO delete button anywhere */}
          <View style={styles.modalFooter}>
            <Button
              title="Close"
              variant="outline"
              onPress={onClose}
              style={{ flex: 1, marginRight: 8 }}
            />
            <Button
              title="Correct Entry"
              variant="primary"
              onPress={() => {
                onClose();
                onOpenCorrection(fullEntry);
              }}
              style={{ flex: 1.5 }}
            />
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
    maxHeight: '90%',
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
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  modalTitle: {
    fontSize: 16,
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
  body: {
    maxHeight: 500,
  },
  bodyContent: {
    padding: 20,
  },
  loadingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
    padding: 8,
    borderRadius: 6,
    marginBottom: 12,
    gap: 8,
  },
  loadingBannerText: {
    fontSize: 11,
    color: theme.colors.textMuted,
  },
  metaCard: {
    backgroundColor: theme.colors.backgroundDarker,
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 16,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metaCol: {
    flex: 1,
  },
  metaLabel: {
    fontSize: 11,
    color: theme.colors.textMuted,
    textTransform: 'uppercase',
  },
  metaValue: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
    marginTop: 2,
  },
  section: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 8,
  },
  narrativeBox: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    padding: 14,
  },
  narrativeText: {
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.text,
  },
  attachmentsRow: {
    flexDirection: 'row',
  },
  attachmentCard: {
    width: 90,
    height: 90,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginRight: 10,
    backgroundColor: theme.colors.backgroundDarker,
  },
  attachmentThumb: {
    width: '100%',
    height: '100%',
  },
  docThumb: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  docName: {
    fontSize: 10,
    color: theme.colors.textMuted,
    marginTop: 4,
    textAlign: 'center',
  },
  historyToggle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  historyToggleText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.primary,
    marginLeft: 6,
  },
  historyContainer: {
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: 8,
  },
  historyItem: {
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 6,
    padding: 10,
    marginBottom: 8,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.primary,
  },
  historyBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  historyDate: {
    fontSize: 11,
    color: theme.colors.textDim,
  },
  historyReason: {
    fontSize: 12,
    fontStyle: 'italic',
    color: theme.colors.warning,
    marginBottom: 2,
  },
  historyAuthor: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginBottom: 4,
  },
  historyNarrative: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
});
