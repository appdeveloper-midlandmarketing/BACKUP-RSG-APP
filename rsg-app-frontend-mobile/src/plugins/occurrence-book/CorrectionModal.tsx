import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Image,
  ActivityIndicator,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { theme } from '../../theme';
import { Button } from '../../components/common/Button';
import type { OccurrenceEntry, OccurrenceEntryType, LocalAttachment } from './types';
import { occurrenceBookApi } from './api';
import { occurrenceSyncManager } from './syncManager';

interface CorrectionModalProps {
  visible: boolean;
  onClose: () => void;
  entry: OccurrenceEntry | null;
  entryTypes: OccurrenceEntryType[];
  onSuccess: () => void;
}

const MAX_ATTACHMENTS = 5;
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

export const CorrectionModal: React.FC<CorrectionModalProps> = ({
  visible,
  onClose,
  entry,
  entryTypes,
  onSuccess,
}) => {
  const [correctionReason, setCorrectionReason] = useState('');
  const [narrative, setNarrative] = useState('');
  const [selectedType, setSelectedType] = useState('visitor');
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible && entry) {
      setCorrectionReason('');
      setNarrative(entry.narrative || '');
      setSelectedType(entry.type || entryTypes[0]?.key || 'visitor');
      setAttachments([]);
      setErrorMessage(null);
      setUploadProgress(null);
      setIsSubmitting(false);
    }
  }, [visible, entry, entryTypes]);

  const handlePickImages = async () => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      AppAlert.alert('Limit Reached', 'Up to 5 files allowed.');
      return;
    }
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_ATTACHMENTS - attachments.length,
        quality: 0.8,
      });
      if (!res.canceled && res.assets) {
        const newFiles = res.assets
          .filter((a) => !a.fileSize || a.fileSize <= MAX_FILE_SIZE_BYTES)
          .map((a) => ({
            uri: a.uri,
            name: a.fileName || `corr_img_${Date.now()}.jpg`,
            type: a.mimeType || 'image/jpeg',
            size: a.fileSize,
          }));
        setAttachments((prev) => [...prev, ...newFiles].slice(0, MAX_ATTACHMENTS));
      }
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Failed to select image.');
    }
  };

  const handlePickDocument = async () => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      AppAlert.alert('Limit Reached', 'Up to 5 files allowed.');
      return;
    }
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
      });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        const doc = res.assets[0];
        if (doc.size && doc.size > MAX_FILE_SIZE_BYTES) {
          AppAlert.alert('File Too Large', 'File exceeds 5 MB limit.');
          return;
        }
        const file: LocalAttachment = {
          uri: doc.uri,
          name: doc.name || `doc_${Date.now()}.pdf`,
          type: doc.mimeType || 'application/pdf',
          size: doc.size,
        };
        setAttachments((prev) => [...prev, file].slice(0, MAX_ATTACHMENTS));
      }
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Failed to select document.');
    }
  };

  const removeAttachment = (idx: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async () => {
    if (!correctionReason.trim() || correctionReason.trim().length < 3) {
      setErrorMessage('A mandatory correction reason is required (e.g. "Rectifying typo in contractor company name").');
      return;
    }
    if (!narrative.trim() || narrative.trim().length < 3) {
      setErrorMessage('Narrative description must be at least 3 characters.');
      return;
    }
    if (!entry) return;

    setIsSubmitting(true);
    setErrorMessage(null);
    setUploadProgress(0);

    const requestId = `req-ob-corr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    try {
      const formData = new FormData();
      formData.append('correction_reason', correctionReason.trim());
      formData.append('narrative', narrative.trim());
      formData.append('type', selectedType);
      formData.append('time_of_event', entry.time_of_event);
      formData.append('request_id', requestId);

      attachments.forEach((file) => {
        formData.append('files', {
          uri: file.uri,
          name: file.name,
          type: file.type,
        } as any);
      });

      await occurrenceBookApi.createCorrection(entry.id, formData, (progress) => {
        setUploadProgress(progress);
      });

      AppAlert.alert(
        'Correction Submitted',
        `Revision v${entry.version + 1} has been recorded in the immutable audit trail.`
      );
      onSuccess();
      onClose();
    } catch (err: any) {
      const isNetworkError =
        err?.isNetworkError ||
        !err?.status ||
        err?.status === 0 ||
        err?.code === 'NETWORK_ERROR' ||
        err?.code === 'TIMEOUT' ||
        /network|timeout|offline/i.test(err?.message || '');

      if (isNetworkError) {
        await occurrenceSyncManager.queueCorrection(
          entry.id,
          entry.branch_id,
          {
            correction_reason: correctionReason.trim(),
            narrative: narrative.trim(),
            type: selectedType,
          },
          entry.time_of_event,
          attachments,
          requestId
        );

        AppAlert.alert(
          'Offline Mode: Correction Queued',
          'Offline. Correction saved as Pending upload and will sync when online.',
          [{ text: 'OK', onPress: () => { onSuccess(); onClose(); } }]
        );
      } else {
        const serverMsg =
          err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to submit correction.';
        setErrorMessage(serverMsg);
      }
    } finally {
      setIsSubmitting(false);
      setUploadProgress(null);
    }
  };

  if (!entry) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheetContainer}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>Submit Entry Correction</Text>
              <Text style={styles.modalSubtitle}>
                {entry.entry_number} • Current Revision v{entry.version}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} disabled={isSubmitting}>
              <MaterialCommunityIcons name="close" size={22} color={theme.colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            {/* Regulatory Notice */}
            <View style={styles.noticeBox}>
              <MaterialCommunityIcons name="shield-lock-outline" size={18} color={theme.colors.warning} />
              <Text style={styles.noticeText}>
                Entries in the Daily Occurrence Book cannot be deleted or overwritten. This correction will create an immutable revision v{entry.version + 1} with full audit attribution.
              </Text>
            </View>

            {errorMessage && (
              <View style={styles.errorBox}>
                <MaterialCommunityIcons name="alert-circle" size={18} color={theme.colors.danger} />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            )}

            {uploadProgress !== null && (
              <View style={styles.progressContainer}>
                <Text style={styles.progressText}>Uploading correction files: {uploadProgress}%</Text>
                <View style={styles.progressBarTrack}>
                  <View style={[styles.progressBarFill, { width: `${uploadProgress}%` }]} />
                </View>
              </View>
            )}

            {/* Mandatory Reason */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Correction Reason * (Mandatory for Audit)</Text>
              <TextInput
                style={styles.reasonInput}
                placeholder="Reason for amendment (e.g., corrected badge ID from 102 to 104)"
                placeholderTextColor={theme.colors.textDim}
                value={correctionReason}
                onChangeText={setCorrectionReason}
              />
            </View>

            {/* Type selector */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Occurrence Category</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.typesRow}>
                {entryTypes.map((t) => {
                  const isSelected = selectedType === t.key;
                  return (
                    <TouchableOpacity
                      key={t.key}
                      style={[styles.typePill, isSelected && styles.typePillActive]}
                      onPress={() => setSelectedType(t.key)}
                    >
                      <Text style={[styles.typePillText, isSelected && styles.typePillTextActive]}>
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* Updated Narrative */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Updated Narrative *</Text>
              <TextInput
                style={styles.narrativeInput}
                multiline
                numberOfLines={5}
                value={narrative}
                onChangeText={setNarrative}
                textAlignVertical="top"
              />
            </View>

            {/* Optional additional attachments */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Additional Supporting Files (Optional)</Text>
              {attachments.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.attachmentScroll}>
                  {attachments.map((file, idx) => (
                    <View key={`${file.name}-${idx}`} style={styles.attachmentItem}>
                      {file.type.includes('image') ? (
                        <Image source={{ uri: file.uri }} style={styles.attachmentThumb} />
                      ) : (
                        <View style={styles.attachmentDocThumb}>
                          <MaterialCommunityIcons name="file-pdf-box" size={30} color={theme.colors.primary} />
                          <Text numberOfLines={1} style={styles.attachmentDocName}>{file.name}</Text>
                        </View>
                      )}
                      <TouchableOpacity
                        style={styles.removeFileBtn}
                        onPress={() => removeAttachment(idx)}
                        disabled={isSubmitting}
                      >
                        <MaterialCommunityIcons name="close-circle" size={20} color={theme.colors.danger} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              )}

              {attachments.length < MAX_ATTACHMENTS && (
                <View style={styles.attachBtnRow}>
                  <TouchableOpacity style={styles.attachBtn} onPress={handlePickImages} disabled={isSubmitting}>
                    <MaterialCommunityIcons name="image-plus" size={16} color={theme.colors.text} />
                    <Text style={styles.attachBtnText}>Add Photo</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.attachBtn} onPress={handlePickDocument} disabled={isSubmitting}>
                    <MaterialCommunityIcons name="file-pdf-box" size={16} color={theme.colors.warning} />
                    <Text style={styles.attachBtnText}>Add Document</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </ScrollView>

          {/* Footer Actions: Strictly NO delete button */}
          <View style={styles.modalFooter}>
            <Button
              title="Cancel"
              variant="outline"
              onPress={onClose}
              disabled={isSubmitting}
              style={{ flex: 1, marginRight: 8 }}
            />
            <Button
              title={isSubmitting ? 'Saving...' : `Save as v${entry.version + 1}`}
              variant="primary"
              onPress={handleSubmit}
              disabled={isSubmitting}
              isLoading={isSubmitting}
              style={{ flex: 2 }}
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
  body: {
    maxHeight: 500,
  },
  bodyContent: {
    padding: 20,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.warningBg,
    borderColor: theme.colors.warningBorder,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 16,
  },
  noticeText: {
    color: theme.colors.warning,
    fontSize: 12,
    marginLeft: 8,
    flex: 1,
    lineHeight: 16,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 16,
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: 13,
    marginLeft: 8,
    flex: 1,
  },
  progressContainer: {
    marginBottom: 14,
    backgroundColor: theme.colors.backgroundDarker,
    padding: 8,
    borderRadius: 6,
  },
  progressText: {
    fontSize: 11,
    color: theme.colors.text,
    marginBottom: 4,
  },
  progressBarTrack: {
    height: 4,
    backgroundColor: theme.colors.border,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: theme.colors.primary,
  },
  fieldGroup: {
    marginBottom: 16,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
    marginBottom: 8,
  },
  reasonInput: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: theme.colors.text,
  },
  typesRow: {
    flexDirection: 'row',
  },
  typePill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginRight: 8,
  },
  typePillActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  typePillText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  typePillTextActive: {
    color: theme.colors.textOnPrimary,
  },
  narrativeInput: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: theme.colors.text,
    minHeight: 110,
  },
  attachmentScroll: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  attachmentItem: {
    width: 75,
    height: 75,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    overflow: 'hidden',
    position: 'relative',
    marginRight: 8,
    backgroundColor: theme.colors.backgroundDarker,
  },
  attachmentThumb: {
    width: '100%',
    height: '100%',
  },
  attachmentDocThumb: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  attachmentDocName: {
    fontSize: 8.5,
    color: theme.colors.textMuted,
    marginTop: 2,
    textAlign: 'center',
  },
  removeFileBtn: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: '#fff',
    borderRadius: 10,
  },
  attachBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  attachBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 6,
    paddingVertical: 8,
    gap: 4,
  },
  attachBtnText: {
    fontSize: 12,
    color: theme.colors.text,
    fontWeight: '600',
  },
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
});
