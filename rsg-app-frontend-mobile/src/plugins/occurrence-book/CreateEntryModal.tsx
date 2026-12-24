import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Image,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { theme } from '../../theme';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import type { OccurrenceEntryType, LocalAttachment } from './types';
import { occurrenceSyncManager } from './syncManager';
import { occurrenceBookApi } from './api';
import { useAuth } from '../../context/AuthContext';
import {
  formatDateTimeInZone,
  getLocalPartsInZone,
  getShortZoneLabel,
  resolveBranchTimeZone,
  zonedWallClockToUtcIso,
} from '../../utils/timezone';

interface CreateEntryModalProps {
  visible: boolean;
  onClose: () => void;
  branchId: string;
  branchTimeZone?: string | null;
  shiftId?: string | null;
  entryTypes: OccurrenceEntryType[];
  onSuccess: () => void;
}

const MAX_ATTACHMENTS = 5;
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const CreateEntryModal: React.FC<CreateEntryModalProps> = ({
  visible,
  onClose,
  branchId,
  branchTimeZone,
  shiftId,
  entryTypes,
  onSuccess,
}) => {
  const { user } = useAuth();
  const resolvedTz = resolveBranchTimeZone(branchTimeZone, user?.branch);
  const [selectedType, setSelectedType] = useState('visitor');
  const [narrative, setNarrative] = useState('');
  const [eventDate, setEventDate] = useState<Date>(new Date());
  const [isEditingTime, setIsEditingTime] = useState(false);
  const [customTimeInput, setCustomTimeInput] = useState('');

  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setNarrative('');
      setSelectedType(entryTypes[0]?.key || 'visitor');
      const now = new Date();
      setEventDate(now);
      const localParts = getLocalPartsInZone(now, resolvedTz);
      setCustomTimeInput(`${localParts.date} ${localParts.hhmm}`);
      setIsEditingTime(false);
      setAttachments([]);
      setErrorMessage(null);
      setUploadProgress(null);
      setIsSubmitting(false);
    }
  }, [visible, entryTypes, resolvedTz]);

  const handlePickImages = async () => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      AppAlert.alert('Limit Reached', 'You can attach up to 5 files per entry.');
      return;
    }

    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        AppAlert.alert('Permission Needed', 'Camera roll access is required to attach images.');
        return;
      }

      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_ATTACHMENTS - attachments.length,
        quality: 0.8,
      });

      if (!res.canceled && res.assets) {
        const newFiles: LocalAttachment[] = [];
        for (const asset of res.assets) {
          if (asset.fileSize && asset.fileSize > MAX_FILE_SIZE_BYTES) {
            AppAlert.alert('File Too Large', `Image ${asset.fileName || ''} exceeds the 5 MB limit.`);
            continue;
          }
          newFiles.push({
            uri: asset.uri,
            name: asset.fileName || `image_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.jpg`,
            type: asset.mimeType || 'image/jpeg',
            size: asset.fileSize,
          });
        }
        setAttachments((prev) => [...prev, ...newFiles].slice(0, MAX_ATTACHMENTS));
      }
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Failed to select image.');
    }
  };

  const handleTakePhoto = async () => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      AppAlert.alert('Limit Reached', 'You can attach up to 5 files per entry.');
      return;
    }

    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        AppAlert.alert('Permission Needed', 'Camera permission is required to capture photos.');
        return;
      }

      const res = await ImagePicker.launchCameraAsync({
        allowsEditing: false,
        quality: 0.8,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        const asset = res.assets[0];
        if (asset.fileSize && asset.fileSize > MAX_FILE_SIZE_BYTES) {
          AppAlert.alert('File Too Large', 'Captured photo exceeds 5 MB limit.');
          return;
        }
        const file: LocalAttachment = {
          uri: asset.uri,
          name: asset.fileName || `photo_${Date.now()}.jpg`,
          type: asset.mimeType || 'image/jpeg',
          size: asset.fileSize,
        };
        setAttachments((prev) => [...prev, file].slice(0, MAX_ATTACHMENTS));
      }
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Failed to capture photo.');
    }
  };

  const handlePickDocument = async () => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      AppAlert.alert('Limit Reached', 'You can attach up to 5 files per entry.');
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
          AppAlert.alert('File Too Large', 'Selected PDF/file exceeds 5 MB limit.');
          return;
        }
        const file: LocalAttachment = {
          uri: doc.uri,
          name: doc.name || `doc_${Date.now()}.pdf`,
          type: doc.mimeType || (doc.name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
          size: doc.size,
        };
        setAttachments((prev) => [...prev, file].slice(0, MAX_ATTACHMENTS));
      }
    } catch (err: any) {
      AppAlert.alert('Error', err?.message || 'Failed to select document.');
    }
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const applyCustomTime = () => {
    try {
      const match = customTimeInput.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})$/);
      if (!match) {
        AppAlert.alert('Invalid Format', 'Please enter date & time in YYYY-MM-DD HH:MM format.');
        return;
      }
      const utcIso = zonedWallClockToUtcIso(match[1], match[2], resolvedTz);
      if (!utcIso) {
        AppAlert.alert('Invalid Format', 'Please enter a valid date & time in YYYY-MM-DD HH:MM format.');
        return;
      }
      setEventDate(new Date(utcIso));
      setIsEditingTime(false);
    } catch {
      AppAlert.alert('Invalid Format', 'Could not parse date time.');
    }
  };

  const handleSubmit = async () => {
    if (!narrative.trim() || narrative.trim().length < 3) {
      setErrorMessage('Narrative description must be at least 3 characters.');
      return;
    }
    if (!branchId) {
      setErrorMessage('Branch ID is required. Please check your active shift or duty.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setUploadProgress(0);

    const timeOfEventIso = eventDate.toISOString();
    const requestId = `req-ob-mob-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    try {
      const formData = new FormData();
      formData.append('branch_id', branchId);
      formData.append('type', selectedType);
      formData.append('time_of_event', timeOfEventIso);
      formData.append('narrative', narrative.trim());
      if (shiftId) formData.append('shift_id', shiftId);
      formData.append('request_id', requestId);

      attachments.forEach((file) => {
        formData.append('files', {
          uri: file.uri,
          name: file.name,
          type: file.type,
        } as any);
      });

      await occurrenceBookApi.createEntry(formData, (progress) => {
        setUploadProgress(progress);
      });

      AppAlert.alert('Success', 'Occurrence entry recorded in the Daily Occurrence Book.');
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
        // Domain rule: Save offline as "Pending upload"
        await occurrenceSyncManager.queueEntry(
          branchId,
          { type: selectedType, narrative: narrative.trim(), shift_id: shiftId || undefined },
          timeOfEventIso,
          attachments,
          requestId
        );

        AppAlert.alert(
          'Offline Mode: Saved Locally',
          'Offline. Entry and attachments saved as Pending upload and will sync when online.',
          [{ text: 'OK', onPress: () => { onSuccess(); onClose(); } }]
        );
      } else {
        // Real server error message display
        const serverMsg =
          err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to record occurrence entry.';
        setErrorMessage(serverMsg);
      }
    } finally {
      setIsSubmitting(false);
      setUploadProgress(null);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheetContainer}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>Log Occurrence Event</Text>
              <Text style={styles.modalSubtitle}>Daily Occurrence Book (DOB) Site Log</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} disabled={isSubmitting}>
              <MaterialCommunityIcons name="close" size={22} color={theme.colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
            {errorMessage && (
              <View style={styles.errorBox}>
                <MaterialCommunityIcons name="alert-circle" size={18} color={theme.colors.danger} />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            )}

            {/* Upload progress indicator */}
            {uploadProgress !== null && (
              <View style={styles.progressContainer}>
                <View style={styles.progressHeader}>
                  <Text style={styles.progressText}>Uploading attachments: {uploadProgress}%</Text>
                  <ActivityIndicator size="small" color={theme.colors.primary} />
                </View>
                <View style={styles.progressBarTrack}>
                  <View style={[styles.progressBarFill, { width: `${uploadProgress}%` }]} />
                </View>
              </View>
            )}

            {/* Event Category Selector */}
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

            {/* Event Time (Default now, editable) */}
            <View style={styles.fieldGroup}>
              <View style={styles.timeLabelRow}>
                <Text style={styles.fieldLabel}>Event Timestamp (Real Event Time)</Text>
                <TouchableOpacity onPress={() => setIsEditingTime(!isEditingTime)}>
                  <Text style={styles.editTimeBtnText}>{isEditingTime ? 'Done' : 'Edit Time'}</Text>
                </TouchableOpacity>
              </View>

              {!isEditingTime ? (
                <View style={styles.timestampBox}>
                  <MaterialCommunityIcons name="clock-outline" size={18} color={theme.colors.textMuted} />
                  <Text style={styles.timestampText}>
                    {formatDateTimeInZone(eventDate, resolvedTz, { includeYear: true })}
                  </Text>
                  <Badge label="Now / Selected" variant="info" style={{ marginLeft: 'auto' }} />
                </View>
              ) : (
                <View style={styles.editTimeContainer}>
                  <Text style={styles.timeHelpText}>
                    Format: YYYY-MM-DD HH:MM ({getShortZoneLabel(resolvedTz)} branch time)
                  </Text>
                  <View style={styles.timeInputRow}>
                    <TextInput
                      style={styles.timeInput}
                      value={customTimeInput}
                      onChangeText={setCustomTimeInput}
                      placeholder="YYYY-MM-DD HH:MM"
                      placeholderTextColor={theme.colors.textDim}
                    />
                    <TouchableOpacity style={styles.timeApplyBtn} onPress={applyCustomTime}>
                      <Text style={styles.timeApplyBtnText}>Set</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>

            {/* Narrative Input */}
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Event Narrative & Observations *</Text>
              <TextInput
                style={styles.narrativeInput}
                multiline
                numberOfLines={5}
                placeholder="Detailed log of event, persons involved, vehicle plates, contractors, perimeter checks..."
                placeholderTextColor={theme.colors.textDim}
                value={narrative}
                onChangeText={setNarrative}
                textAlignVertical="top"
              />
            </View>

            {/* Attachments Section: Up to 5 files (JPG, PNG, PDF max 5 MB) */}
            <View style={styles.fieldGroup}>
              <View style={styles.attachmentHeaderRow}>
                <Text style={styles.fieldLabel}>Attachments ({attachments.length}/{MAX_ATTACHMENTS})</Text>
                <Text style={styles.attachmentLimitHint}>JPG, PNG, PDF up to 5 MB</Text>
              </View>

              {/* Previews List with remove button */}
              {attachments.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.attachmentScroll}>
                  {attachments.map((file, idx) => (
                    <View key={`${file.name}-${idx}`} style={styles.attachmentItem}>
                      {file.type.includes('image') ? (
                        <Image source={{ uri: file.uri }} style={styles.attachmentThumb} />
                      ) : (
                        <View style={styles.attachmentDocThumb}>
                          <MaterialCommunityIcons name="file-pdf-box" size={32} color={theme.colors.primary} />
                          <Text numberOfLines={1} style={styles.attachmentDocName}>{file.name}</Text>
                        </View>
                      )}
                      <TouchableOpacity
                        style={styles.removeFileBtn}
                        onPress={() => removeAttachment(idx)}
                        disabled={isSubmitting}
                      >
                        <MaterialCommunityIcons name="close-circle" size={22} color={theme.colors.danger} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              )}

              {/* Action Buttons for attachments */}
              {attachments.length < MAX_ATTACHMENTS && (
                <View style={styles.attachmentActionButtonsRow}>
                  <TouchableOpacity
                    style={styles.attachBtn}
                    onPress={handleTakePhoto}
                    disabled={isSubmitting}
                  >
                    <MaterialCommunityIcons name="camera" size={18} color={theme.colors.primary} />
                    <Text style={styles.attachBtnText}>Camera</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.attachBtn}
                    onPress={handlePickImages}
                    disabled={isSubmitting}
                  >
                    <MaterialCommunityIcons name="image-multiple" size={18} color={theme.colors.text} />
                    <Text style={styles.attachBtnText}>Gallery</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.attachBtn}
                    onPress={handlePickDocument}
                    disabled={isSubmitting}
                  >
                    <MaterialCommunityIcons name="file-pdf-box" size={18} color={theme.colors.warning} />
                    <Text style={styles.attachBtnText}>PDF Doc</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.modalFooter}>
            <Button
              title="Cancel"
              variant="outline"
              onPress={onClose}
              disabled={isSubmitting}
              style={{ flex: 1, marginRight: 8 }}
            />
            <Button
              title={isSubmitting ? 'Submitting...' : 'Record Entry'}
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
    maxHeight: '92%',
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
    maxHeight: 520,
  },
  bodyContent: {
    padding: 20,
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
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  progressText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.text,
  },
  progressBarTrack: {
    height: 6,
    backgroundColor: theme.colors.border,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: theme.colors.primary,
  },
  fieldGroup: {
    marginTop: 16,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
    marginBottom: 8,
  },
  typesRow: {
    flexDirection: 'row',
    marginBottom: 6,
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
  timeLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  editTimeBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.primary,
  },
  timestampBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  timestampText: {
    fontSize: 13,
    color: theme.colors.text,
    marginLeft: 8,
  },
  editTimeContainer: {
    backgroundColor: theme.colors.backgroundDarker,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  timeHelpText: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginBottom: 6,
  },
  timeInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  timeInput: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
    color: theme.colors.text,
  },
  timeApplyBtn: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: 6,
  },
  timeApplyBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 12,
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
  attachmentHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  attachmentLimitHint: {
    fontSize: 11,
    color: theme.colors.textMuted,
  },
  attachmentScroll: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  attachmentItem: {
    width: 80,
    height: 80,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    overflow: 'hidden',
    position: 'relative',
    marginRight: 10,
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
    fontSize: 9,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  removeFileBtn: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: '#fff',
    borderRadius: 11,
  },
  attachmentActionButtonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  attachBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    paddingVertical: 10,
    gap: 6,
  },
  attachBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.text,
  },
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
});
