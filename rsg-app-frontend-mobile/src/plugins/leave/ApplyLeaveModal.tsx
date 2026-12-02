import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Platform,
  Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { theme } from '../../theme';
import { leaveApi } from './api';
import { leaveStorage } from './storage';
import { leaveSyncManager } from './syncManager';
import type { LeaveType, LocalLeaveAttachment, HalfDayPeriod } from './types';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB limit

interface ApplyLeaveModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialStartDate?: string;
  initialEndDate?: string;
}

export const ApplyLeaveModal: React.FC<ApplyLeaveModalProps> = ({
  visible,
  onClose,
  onSuccess,
  initialStartDate,
  initialEndDate,
}) => {
  const insets = useSafeAreaInsets();
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [selectedTypeId, setSelectedTypeId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>(initialStartDate || todayStr);
  const [endDate, setEndDate] = useState<string>(initialEndDate || todayStr);
  const [isHalfDay, setIsHalfDay] = useState<boolean>(false);
  const [halfDayPeriod, setHalfDayPeriod] = useState<HalfDayPeriod>('morning');
  const [reason, setReason] = useState<string>('');
  const [attachment, setAttachment] = useState<LocalLeaveAttachment | null>(null);

  const [isLoadingTypes, setIsLoadingTypes] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      if (initialStartDate) setStartDate(initialStartDate);
      if (initialEndDate) setEndDate(initialEndDate);
      setFormError(null);
      setUploadProgress(0);
      loadLeaveTypes();
    }
  }, [visible, initialStartDate, initialEndDate]);

  const loadLeaveTypes = async () => {
    setIsLoadingTypes(true);
    try {
      const types = await leaveApi.getLeaveTypes();
      setLeaveTypes(types);
      await leaveStorage.cacheLeaveTypes(types);
      if (types.length > 0 && !selectedTypeId) {
        setSelectedTypeId(types[0].id);
      }
    } catch {
      // Offline fallback: load cached types
      const cached = await leaveStorage.getCachedLeaveTypes();
      if (cached.length > 0) {
        setLeaveTypes(cached);
        if (!selectedTypeId) setSelectedTypeId(cached[0].id);
      }
    } finally {
      setIsLoadingTypes(false);
    }
  };

  const selectedType = useMemo(
    () => leaveTypes.find((t) => t.id === selectedTypeId),
    [leaveTypes, selectedTypeId]
  );

  // Automatically reset half-day if start date and end date differ
  const isSingleDay = startDate === endDate;
  useEffect(() => {
    if (!isSingleDay && isHalfDay) {
      setIsHalfDay(false);
    }
  }, [isSingleDay, isHalfDay]);

  // Calculate day count
  const calculatedDays = useMemo(() => {
    if (!startDate || !endDate) return 0;
    if (endDate < startDate) return 0;
    if (isSingleDay && isHalfDay) return 0.5;

    const start = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
    return diffDays;
  }, [startDate, endDate, isSingleDay, isHalfDay]);

  const handlePickImage = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        quality: 0.8,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        const asset = res.assets[0];
        if (asset.fileSize && asset.fileSize > MAX_FILE_SIZE_BYTES) {
          Alert.alert('File Too Large', 'Selected image exceeds the 5 MB limit.');
          return;
        }
        setAttachment({
          uri: asset.uri,
          name: asset.fileName || `leave_${Date.now()}.jpg`,
          type: asset.mimeType || 'image/jpeg',
          size: asset.fileSize,
        });
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to select image.');
    }
  };

  const handleTakePhoto = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Needed', 'Camera permission is required to capture photos.');
        return;
      }

      const res = await ImagePicker.launchCameraAsync({
        allowsEditing: false,
        quality: 0.8,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        const asset = res.assets[0];
        if (asset.fileSize && asset.fileSize > MAX_FILE_SIZE_BYTES) {
          Alert.alert('File Too Large', 'Captured photo exceeds 5 MB limit.');
          return;
        }
        setAttachment({
          uri: asset.uri,
          name: asset.fileName || `leave_cam_${Date.now()}.jpg`,
          type: asset.mimeType || 'image/jpeg',
          size: asset.fileSize,
        });
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to capture photo.');
    }
  };

  const handlePickDocument = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        const doc = res.assets[0];
        if (doc.size && doc.size > MAX_FILE_SIZE_BYTES) {
          Alert.alert('File Too Large', 'Selected file exceeds the 5 MB limit.');
          return;
        }
        setAttachment({
          uri: doc.uri,
          name: doc.name || `leave_doc_${Date.now()}.pdf`,
          type: doc.mimeType || (doc.name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
          size: doc.size,
        });
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to select document.');
    }
  };

  const handleSubmit = async () => {
    setFormError(null);

    if (!selectedTypeId) {
      setFormError('Please select a leave type.');
      return;
    }
    if (!startDate.trim() || !endDate.trim()) {
      setFormError('Please provide both start and end dates.');
      return;
    }
    if (endDate < startDate) {
      setFormError('End date cannot be earlier than start date.');
      return;
    }

    // Check balance if leave type enforces balance
    if (selectedType && selectedType.needs_balance) {
      const remaining = selectedType.balance?.remaining_days ?? 0;
      if (calculatedDays > remaining) {
        setFormError(
          `Insufficient balance. You have ${remaining} day(s) remaining for ${selectedType.label}, but requested ${calculatedDays} day(s).`
        );
        return;
      }
    }

    setIsSubmitting(true);
    setUploadProgress(0);

    const requestId = `req-leave-mob-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    try {
      const formData = new FormData();
      formData.append('request_id', requestId);
      formData.append('leave_type_id', selectedTypeId);
      formData.append('start_date', startDate.trim());
      formData.append('end_date', endDate.trim());
      formData.append('is_half_day', String(isHalfDay && isSingleDay));
      if (isHalfDay && isSingleDay) {
        formData.append('half_day_period', halfDayPeriod);
      }
      if (reason.trim()) {
        formData.append('reason', reason.trim());
      }
      if (attachment) {
        formData.append('file', {
          uri: attachment.uri,
          name: attachment.name,
          type: attachment.type,
        } as any);
      }

      await leaveApi.createLeaveRequest(formData, (progress) => {
        setUploadProgress(progress);
      });

      Alert.alert(
        'Leave Request Submitted',
        `Your request for ${calculatedDays} day(s) has been submitted for branch manager review.`
      );
      resetForm();
      onSuccess();
      onClose();
    } catch (err: any) {
      const isNetworkError =
        err?.isNetworkError ||
        !err?.status ||
        err?.status === 0 ||
        err?.code === 'NETWORK_ERROR' ||
        err?.code === 'TIMEOUT' ||
        /network|offline|failed to fetch/i.test(err?.message || '');

      if (isNetworkError) {
        // Save request offline in pending uploads queue
        await leaveSyncManager.queueRequest({
          leave_type_id: selectedTypeId,
          leave_type_label: selectedType?.label || selectedType?.name,
          start_date: startDate.trim(),
          end_date: endDate.trim(),
          is_half_day: isHalfDay && isSingleDay,
          half_day_period: isHalfDay && isSingleDay ? halfDayPeriod : null,
          days_count: calculatedDays,
          reason: reason.trim() || null,
          attachment,
          request_id: requestId,
        });

        Alert.alert(
          'Offline: Request Saved',
          'You are currently offline. Your leave request has been saved securely on this device and will automatically upload once your connection is restored.'
        );
        resetForm();
        onSuccess();
        onClose();
      } else {
        // Show real server error message
        const serverMsg =
          err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to submit leave request.';
        setFormError(serverMsg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetForm = () => {
    setReason('');
    setAttachment(null);
    setIsHalfDay(false);
    setFormError(null);
    setUploadProgress(0);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <TouchableOpacity style={styles.modalDismissArea} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.modalSheet,
            { paddingBottom: Math.max(insets.bottom, 16) + 16 },
          ]}
        >
          <View style={styles.modalTopHandle} />

          {/* Header */}
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleGroup}>
              <View style={styles.modalIconBadge}>
                <MaterialCommunityIcons name="calendar-plus" size={20} color="#ffffff" />
              </View>
              <View>
                <Text style={styles.modalTitle}>Apply for Leave</Text>
                <Text style={styles.modalSubtitle}>Submit request to branch manager</Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.modalCloseBtn}
              accessibilityLabel="Close apply leave modal"
            >
              <MaterialCommunityIcons name="close" size={20} color={theme.colors.text} />
            </TouchableOpacity>
          </View>

          {/* Form Error Banner */}
          {formError && (
            <View style={styles.modalErrorBox}>
              <MaterialCommunityIcons name="alert-circle-outline" size={18} color="#eb0505" style={{ marginRight: 6 }} />
              <Text style={styles.modalErrorText}>{formError}</Text>
            </View>
          )}

          {/* Upload Progress */}
          {uploadProgress > 0 && uploadProgress < 100 && (
            <View style={styles.progressContainer}>
              <View style={[styles.progressBar, { width: `${uploadProgress}%` }]} />
              <Text style={styles.progressText}>Uploading attachment: {uploadProgress}%</Text>
            </View>
          )}

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
            {/* Leave Type Selector with Server Remaining Balances */}
            <Text style={styles.fieldLabel}>Leave Type & Entitlement</Text>
            {isLoadingTypes && leaveTypes.length === 0 ? (
              <ActivityIndicator size="small" color={theme.colors.primary} style={{ marginVertical: 12 }} />
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.leaveTypeScroll}>
                {leaveTypes.map((type) => {
                  const isSelected = selectedTypeId === type.id;
                  const remaining = type.balance?.remaining_days;
                  const balanceText =
                    type.needs_balance && remaining !== undefined
                      ? `${remaining}d left`
                      : type.needs_balance
                        ? '0d left'
                        : 'Unlimited';

                  return (
                    <TouchableOpacity
                      key={type.id}
                      onPress={() => setSelectedTypeId(type.id)}
                      style={[
                        styles.leaveTypeCard,
                        isSelected && styles.leaveTypeCardSelected,
                      ]}
                      activeOpacity={0.7}
                    >
                      <View style={styles.leaveTypeCardTop}>
                        <MaterialCommunityIcons
                          name={
                            type.name.includes('annual')
                              ? 'calendar-heart'
                              : type.name.includes('medical')
                                ? 'hospital-box-outline'
                                : type.name.includes('casual')
                                  ? 'clock-outline'
                                  : 'calendar-blank'
                          }
                          size={18}
                          color={isSelected ? '#ffffff' : theme.colors.textMuted}
                        />
                        <Text
                          style={[
                            styles.leaveTypeBadgeText,
                            isSelected && styles.leaveTypeBadgeTextSelected,
                          ]}
                        >
                          {balanceText}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.leaveTypeLabel,
                          isSelected && styles.leaveTypeLabelSelected,
                        ]}
                        numberOfLines={1}
                      >
                        {type.label || type.name}
                      </Text>
                      {type.minimum_notice_days > 0 && (
                        <Text style={styles.noticeHint}>
                          Min notice: {type.minimum_notice_days}d
                        </Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {/* Date Inputs */}
            <View style={styles.dateInputsRow}>
              <View style={styles.dateInputCol}>
                <Text style={styles.fieldLabel}>Start Date (YYYY-MM-DD)</Text>
                <View style={styles.inputWrapper}>
                  <MaterialCommunityIcons
                    name="calendar-start"
                    size={16}
                    color={theme.colors.textDim}
                    style={{ marginRight: 6 }}
                  />
                  <TextInput
                    style={styles.textInput}
                    value={startDate}
                    onChangeText={setStartDate}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={theme.colors.textDim}
                  />
                </View>
              </View>

              <View style={styles.dateInputCol}>
                <Text style={styles.fieldLabel}>End Date (YYYY-MM-DD)</Text>
                <View style={styles.inputWrapper}>
                  <MaterialCommunityIcons
                    name="calendar-end"
                    size={16}
                    color={theme.colors.textDim}
                    style={{ marginRight: 6 }}
                  />
                  <TextInput
                    style={styles.textInput}
                    value={endDate}
                    onChangeText={setEndDate}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={theme.colors.textDim}
                  />
                </View>
              </View>
            </View>

            {/* Duration Display & Half Day Switch */}
            <View style={styles.durationCard}>
              <View style={styles.durationRow}>
                <MaterialCommunityIcons name="clock-time-four-outline" size={18} color={theme.colors.primary} />
                <Text style={styles.durationText}>
                  Requested Duration:{' '}
                  <Text style={styles.durationHighlight}>
                    {calculatedDays} {calculatedDays === 1 ? 'day' : 'days'}
                  </Text>
                </Text>
              </View>

              {/* Half Day Option: Allowed only when start_date === end_date */}
              {isSingleDay ? (
                <View style={styles.halfDaySection}>
                  <View style={styles.halfDayToggleRow}>
                    <Text style={styles.halfDayLabel}>Half Day Leave (0.5 day)</Text>
                    <TouchableOpacity
                      onPress={() => setIsHalfDay(!isHalfDay)}
                      style={[styles.switchTrack, isHalfDay && styles.switchTrackActive]}
                      activeOpacity={0.8}
                    >
                      <View style={[styles.switchThumb, isHalfDay && styles.switchThumbActive]} />
                    </TouchableOpacity>
                  </View>

                  {isHalfDay && (
                    <View style={styles.periodRow}>
                      <TouchableOpacity
                        onPress={() => setHalfDayPeriod('morning')}
                        style={[
                          styles.periodBtn,
                          halfDayPeriod === 'morning' && styles.periodBtnActive,
                        ]}
                      >
                        <MaterialCommunityIcons
                          name="weather-sunny"
                          size={16}
                          color={halfDayPeriod === 'morning' ? '#ffffff' : theme.colors.textMuted}
                        />
                        <Text
                          style={[
                            styles.periodBtnText,
                            halfDayPeriod === 'morning' && styles.periodBtnTextActive,
                          ]}
                        >
                          Morning
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => setHalfDayPeriod('afternoon')}
                        style={[
                          styles.periodBtn,
                          halfDayPeriod === 'afternoon' && styles.periodBtnActive,
                        ]}
                      >
                        <MaterialCommunityIcons
                          name="weather-sunset"
                          size={16}
                          color={halfDayPeriod === 'afternoon' ? '#ffffff' : theme.colors.textMuted}
                        />
                        <Text
                          style={[
                            styles.periodBtnText,
                            halfDayPeriod === 'afternoon' && styles.periodBtnTextActive,
                          ]}
                        >
                          Afternoon
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ) : null}
            </View>

            {/* Optional Attachment (Visible when allowed by leave type) */}
            {selectedType?.attachment_allowed && (
              <View style={styles.attachmentSection}>
                <View style={styles.attachmentHeader}>
                  <Text style={styles.fieldLabel}>Supporting Document / Medical Note</Text>
                  <Text style={styles.fieldHint}>(JPG, PNG, PDF up to 5 MB)</Text>
                </View>

                {attachment ? (
                  <View style={styles.attachmentPreviewCard}>
                    {attachment.type.startsWith('image/') ? (
                      <Image source={{ uri: attachment.uri }} style={styles.previewThumb} />
                    ) : (
                      <MaterialCommunityIcons name="file-pdf-box" size={32} color="#eb0505" />
                    )}
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={styles.attachmentName} numberOfLines={1}>
                        {attachment.name}
                      </Text>
                      {attachment.size && (
                        <Text style={styles.attachmentSize}>
                          {(attachment.size / (1024 * 1024)).toFixed(2)} MB
                        </Text>
                      )}
                    </View>
                    <TouchableOpacity
                      onPress={() => setAttachment(null)}
                      style={styles.removeAttachBtn}
                    >
                      <MaterialCommunityIcons name="close-circle" size={20} color="#eb0505" />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.attachmentButtonsRow}>
                    <TouchableOpacity
                      onPress={handleTakePhoto}
                      style={styles.attachBtn}
                      activeOpacity={0.7}
                    >
                      <MaterialCommunityIcons name="camera" size={18} color="#ffffff" />
                      <Text style={styles.attachBtnText}>Camera</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={handlePickImage}
                      style={styles.attachBtn}
                      activeOpacity={0.7}
                    >
                      <MaterialCommunityIcons name="image" size={18} color="#ffffff" />
                      <Text style={styles.attachBtnText}>Gallery</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={handlePickDocument}
                      style={styles.attachBtn}
                      activeOpacity={0.7}
                    >
                      <MaterialCommunityIcons name="file-document" size={18} color="#ffffff" />
                      <Text style={styles.attachBtnText}>Document</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

            {/* Reason Input */}
            <Text style={styles.fieldLabel}>Reason (Optional)</Text>
            <TextInput
              style={styles.textAreaInput}
              value={reason}
              onChangeText={setReason}
              placeholder="State reason or notes for your manager..."
              placeholderTextColor={theme.colors.textDim}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />

            {/* Action Buttons */}
            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={onClose}
                style={styles.cancelBtn}
                disabled={isSubmitting}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleSubmit}
                style={[styles.submitBtn, isSubmitting && styles.submitBtnDisabled]}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <MaterialCommunityIcons
                      name="send"
                      size={16}
                      color="#ffffff"
                      style={{ marginRight: 6 }}
                    />
                    <Text style={styles.submitBtnText}>Submit Leave Request</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: theme.colors.overlayDark,
    justifyContent: 'flex-end',
  },
  modalDismissArea: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingHorizontal: 20,
    paddingTop: 12,
    maxHeight: '90%',
  },
  modalTopHandle: {
    width: 38,
    height: 4,
    backgroundColor: theme.colors.borderLight,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  modalIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: theme.colors.text,
  },
  modalSubtitle: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 1,
  },
  modalCloseBtn: {
    padding: 6,
    borderRadius: 16,
    backgroundColor: theme.colors.backgroundDarker,
  },
  modalErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.dangerBg,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.primary,
    padding: 10,
    borderRadius: 6,
    marginBottom: 12,
  },
  modalErrorText: {
    color: theme.colors.primary,
    fontSize: 13,
    flex: 1,
    lineHeight: 18,
  },
  progressContainer: {
    height: 18,
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 12,
    justifyContent: 'center',
  },
  progressBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: theme.colors.primary,
  },
  progressText: {
    fontSize: 10,
    color: theme.colors.textOnPrimary,
    textAlign: 'center',
    fontWeight: '600',
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
    marginBottom: 6,
    marginTop: 8,
  },
  fieldHint: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginLeft: 6,
    marginTop: 8,
  },
  leaveTypeScroll: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  leaveTypeCard: {
    width: 135,
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 10,
    marginRight: 8,
  },
  leaveTypeCardSelected: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primaryMuted,
  },
  leaveTypeCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  leaveTypeBadgeText: {
    fontSize: 11,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  leaveTypeBadgeTextSelected: {
    color: theme.colors.primary,
  },
  leaveTypeLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  leaveTypeLabelSelected: {
    color: theme.colors.primary,
  },
  noticeHint: {
    fontSize: 10,
    color: theme.colors.textMuted,
    marginTop: 4,
  },
  dateInputsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  dateInputCol: {
    flex: 1,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    height: 42,
  },
  textInput: {
    flex: 1,
    color: theme.colors.text,
    fontSize: 13,
  },
  durationCard: {
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 12,
    marginTop: 12,
  },
  durationRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  durationText: {
    fontSize: 13,
    color: theme.colors.text,
    marginLeft: 8,
  },
  durationHighlight: {
    fontWeight: '700',
    color: theme.colors.primary,
  },
  halfDaySection: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  halfDayToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  halfDayLabel: {
    fontSize: 13,
    color: theme.colors.text,
    fontWeight: '500',
  },
  switchTrack: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: theme.colors.borderLight,
    padding: 2,
    justifyContent: 'center',
  },
  switchTrackActive: {
    backgroundColor: theme.colors.primary,
  },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: theme.colors.surface,
  },
  switchThumbActive: {
    alignSelf: 'flex-end',
  },
  periodRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  periodBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 6,
    paddingVertical: 8,
    gap: 6,
  },
  periodBtnActive: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primaryMuted,
  },
  periodBtnText: {
    fontSize: 12,
    color: theme.colors.textMuted,
    fontWeight: '600',
  },
  periodBtnTextActive: {
    color: theme.colors.primary,
  },
  attachmentSection: {
    marginTop: 10,
  },
  attachmentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  attachmentButtonsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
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
    paddingVertical: 8,
    gap: 6,
  },
  attachBtnText: {
    fontSize: 12,
    color: theme.colors.text,
    fontWeight: '500',
  },
  attachmentPreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    padding: 8,
    marginTop: 6,
  },
  previewThumb: {
    width: 40,
    height: 40,
    borderRadius: 4,
  },
  attachmentName: {
    fontSize: 12,
    color: theme.colors.text,
    fontWeight: '600',
  },
  attachmentSize: {
    fontSize: 10,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  removeAttachBtn: {
    padding: 6,
  },
  textAreaInput: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    padding: 10,
    color: theme.colors.text,
    fontSize: 13,
    minHeight: 70,
    marginTop: 4,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    color: theme.colors.textMuted,
    fontSize: 14,
    fontWeight: '600',
  },
  submitBtn: {
    flex: 2,
    backgroundColor: theme.colors.primary,
    borderRadius: 8,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnDisabled: {
    opacity: 0.6,
  },
  submitBtnText: {
    color: theme.colors.textOnPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
});
