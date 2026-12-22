import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { useAuth } from '../../context/AuthContext';
import { generateRequestId } from '../../utils/uuid';
import type {
  LocalPayQueryAttachment,
  PayQueryCategory,
  PendingPayQueryItem,
} from './types';
import {
  PAY_QUERY_CATEGORIES,
  formatShortDayDate,
  formatWeekRange,
} from './utils';
import { formatPayrollApiError, payrollMobileApi } from './api';
import { payrollStorage } from './storage';
import { isRetryablePayrollError } from './syncManager';
import { emitPayrollDataChanged } from './navigationBridge';

interface RaisePayQueryScreenProps {
  navigation: {
    navigate: (screen: string, params?: Record<string, any>) => void;
    goBack: () => void;
  };
  route?: {
    params?: {
      periodId?: string;
      weekStart?: string;
      weekEnd?: string;
      workDate?: string;
      defaultCategory?: PayQueryCategory;
      dayLabel?: string;
    };
  };
}

const MAX_ATTACHMENTS = 3;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'application/pdf']);

interface FormAttachment extends LocalPayQueryAttachment {
  localKey: string;
}

function normalizeAttachmentMeta(
  uri: string,
  rawName?: string | null,
  rawMime?: string | null
): { name: string; mime: string; allowed: boolean } {
  const lowerUri = uri.toLowerCase();
  const lowerName = (rawName || '').toLowerCase();
  const lowerMime = (rawMime || '').toLowerCase();

  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf') || lowerUri.endsWith('.pdf')) {
    return {
      name: rawName && lowerName.endsWith('.pdf') ? rawName : `pay_query_${Date.now()}.pdf`,
      mime: 'application/pdf',
      allowed: true,
    };
  }
  if (lowerMime === 'image/png' || lowerName.endsWith('.png') || lowerUri.endsWith('.png')) {
    return {
      name: rawName && lowerName.endsWith('.png') ? rawName : `pay_query_${Date.now()}.png`,
      mime: 'image/png',
      allowed: true,
    };
  }
  if (
    lowerMime === 'image/jpeg' ||
    lowerMime === 'image/jpg' ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerUri.endsWith('.jpg') ||
    lowerUri.endsWith('.jpeg')
  ) {
    return {
      name:
        rawName && (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg'))
          ? rawName
          : `pay_query_${Date.now()}.jpg`,
      mime: 'image/jpeg',
      allowed: true,
    };
  }

  return {
    name: rawName || `attachment_${Date.now()}`,
    mime: lowerMime || 'application/octet-stream',
    allowed: ALLOWED_MIME_TYPES.has(lowerMime),
  };
}

export const RaisePayQueryScreen: React.FC<RaisePayQueryScreenProps> = ({ navigation, route }) => {
  const { user } = useAuth();
  const userId = user?.id ? String(user.id) : '';
  const params = route?.params || {};

  const [category, setCategory] = useState<PayQueryCategory>(
    params.defaultCategory || (params.workDate ? 'missing_hours' : 'other')
  );
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [attachments, setAttachments] = useState<FormAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [pickingMedia, setPickingMedia] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string>(() => generateRequestId());

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const targetDescription = useMemo(() => {
    if (params.workDate) {
      return `Day: ${formatShortDayDate(params.workDate)}${params.dayLabel ? ` (${params.dayLabel})` : ''}`;
    }
    if (params.weekStart && params.weekEnd) {
      return `Week: ${formatWeekRange(params.weekStart, params.weekEnd)}`;
    }
    if (params.periodId) {
      return 'Selected pay week';
    }
    return 'General pay query';
  }, [params.dayLabel, params.periodId, params.weekEnd, params.weekStart, params.workDate]);

  const validateAndAddAsset = async (
    uri: string,
    rawName?: string | null,
    rawMime?: string | null,
    rawSize?: number | null
  ) => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      AppAlert.alert('Limit Reached', `You can attach up to ${MAX_ATTACHMENTS} files per query.`);
      return;
    }

    const meta = normalizeAttachmentMeta(uri, rawName, rawMime);
    if (!meta.allowed) {
      AppAlert.alert('Unsupported File', 'Only JPG, PNG, and PDF files are allowed.');
      return;
    }

    let size = rawSize ?? 0;
    if (!size) {
      try {
        const info = await FileSystem.getInfoAsync(uri);
        if (info.exists && typeof (info as any).size === 'number') {
          size = (info as any).size;
        }
      } catch {
        size = 0;
      }
    }

    if (size > MAX_FILE_BYTES) {
      AppAlert.alert('File Too Large', `"${meta.name}" exceeds the 5 MB file size limit.`);
      return;
    }

    const persistentUri = await payrollStorage.persistAttachment(uri, meta.name);
    const nextItem: FormAttachment = {
      localKey: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      uri: persistentUri,
      name: meta.name,
      type: meta.mime,
      size,
    };

    if (!mountedRef.current) return;
    setAttachments((prev) => [...prev, nextItem].slice(0, MAX_ATTACHMENTS));
  };

  const handleCamera = async () => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      AppAlert.alert('Limit Reached', `Maximum ${MAX_ATTACHMENTS} attachments allowed.`);
      return;
    }
    setPickingMedia(true);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        AppAlert.alert('Permission Needed', 'Camera access is needed to take a photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.length) {
        const asset = res.assets[0];
        await validateAndAddAsset(asset.uri, asset.fileName, asset.mimeType, asset.fileSize);
      }
    } catch (err: any) {
      AppAlert.alert('Camera Error', err?.message || 'Could not capture photo.');
    } finally {
      if (mountedRef.current) setPickingMedia(false);
    }
  };

  const handleGallery = async () => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      AppAlert.alert('Limit Reached', `Maximum ${MAX_ATTACHMENTS} attachments allowed.`);
      return;
    }
    setPickingMedia(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        AppAlert.alert('Permission Needed', 'Photo library access is needed to choose an image.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_ATTACHMENTS - attachments.length,
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.length) {
        for (const asset of res.assets) {
          await validateAndAddAsset(asset.uri, asset.fileName, asset.mimeType, asset.fileSize);
        }
      }
    } catch (err: any) {
      AppAlert.alert('Gallery Error', err?.message || 'Could not choose photo.');
    } finally {
      if (mountedRef.current) setPickingMedia(false);
    }
  };

  const handlePdf = async () => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      AppAlert.alert('Limit Reached', `Maximum ${MAX_ATTACHMENTS} attachments allowed.`);
      return;
    }
    setPickingMedia(true);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
      });
      if (!res.canceled && res.assets?.length) {
        const doc = res.assets[0];
        await validateAndAddAsset(doc.uri, doc.name, doc.mimeType, doc.size);
      }
    } catch (err: any) {
      AppAlert.alert('Document Error', err?.message || 'Could not attach document.');
    } finally {
      if (mountedRef.current) setPickingMedia(false);
    }
  };

  const handleRemoveAttachment = (localKey: string) => {
    setAttachments((prev) => prev.filter((a) => a.localKey !== localKey));
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setErrorMsg(null);

    const trimmedMsg = message.trim();
    if (trimmedMsg.length < 5) {
      setErrorMsg('Please explain your query in at least 5 characters.');
      return;
    }

    const requestId = activeRequestId || generateRequestId();
    const cleanAttachments: LocalPayQueryAttachment[] = attachments.map(
      ({ uri, name, type, size }) => ({ uri, name, type, size })
    );
    setSubmitting(true);

    try {
      const res = await payrollMobileApi.createMyTicket({
        request_id: requestId,
        category,
        period_id: params.periodId,
        work_date: params.workDate || null,
        subject: subject.trim() || undefined,
        message: trimmedMsg,
        attachments: cleanAttachments,
      });

      emitPayrollDataChanged();
      if (!mountedRef.current) return;

      AppAlert.alert('Query Sent', 'Your pay query has been sent to the payroll team.', [
        {
          text: 'View Query',
          onPress: () =>
            navigation.navigate('PayQueryDetail', {
              ticketId: res.ticket.id,
            }),
        },
      ]);
    } catch (err: any) {
      if (!mountedRef.current) return;

      if (isRetryablePayrollError(err)) {
        if (userId) {
          const queueItem: PendingPayQueryItem = {
            id: `pq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            kind: 'create_ticket',
            request_id: requestId,
            user_id: userId,
            category,
            period_id: params.periodId,
            work_date: params.workDate || null,
            subject: subject.trim() || undefined,
            message: trimmedMsg,
            attachments: cleanAttachments,
            created_at: new Date().toISOString(),
            attempts: 1,
            is_syncing: false,
            needs_attention: false,
            last_error: formatPayrollApiError(err, 'No internet connection.'),
          };

          await payrollStorage.enqueuePendingUpload(userId, queueItem);
          emitPayrollDataChanged();
        }

        AppAlert.alert(
          'Saved Offline (Pending upload)',
          'Offline. Query saved as Pending upload and will send when connection returns.',
          [
            {
              text: 'OK',
              onPress: () => navigation.navigate('MyPayQueries'),
            },
          ]
        );
      } else {
        setErrorMsg(formatPayrollApiError(err, 'Could not submit your query.'));
        setActiveRequestId(generateRequestId());
      }
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  return (
    <View style={styles.root}>
      <Header
        title="Ask Payroll"
        subtitle={targetDescription}
        onPressBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Card style={styles.targetCard}>
            <View style={styles.targetRow}>
              <MaterialCommunityIcons
                name={params.workDate ? 'calendar-today' : 'calendar-week'}
                size={20}
                color={theme.colors.primary}
              />
              <Text style={styles.targetText}>{targetDescription}</Text>
            </View>
          </Card>

          {errorMsg ? (
            <Card style={styles.errorCard}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </Card>
          ) : null}

          <Card style={styles.sectionCard}>
            <Text style={styles.sectionLabel}>Category</Text>
            <View style={styles.categoryWrap}>
              {PAY_QUERY_CATEGORIES.map((item) => {
                const selected = category === item.key;
                return (
                  <TouchableOpacity
                    key={item.key}
                    onPress={() => setCategory(item.key)}
                    disabled={submitting}
                    style={[styles.categoryChip, selected && styles.categoryChipActive]}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.categoryChipText,
                        selected && styles.categoryChipTextActive,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.sectionLabel, styles.fieldSpacing]}>
              Short title (optional)
            </Text>
            <TextInput
              value={subject}
              onChangeText={setSubject}
              editable={!submitting}
              placeholder="e.g. Overtime hours on Saturday"
              placeholderTextColor={theme.colors.textDim}
              maxLength={120}
              style={styles.input}
            />

            <Text style={[styles.sectionLabel, styles.fieldSpacing]}>
              What happened? *
            </Text>
            <TextInput
              value={message}
              onChangeText={setMessage}
              editable={!submitting}
              multiline
              numberOfLines={5}
              textAlignVertical="top"
              placeholder="Explain clearly what looks wrong with your hours, rate, or pay..."
              placeholderTextColor={theme.colors.textDim}
              maxLength={2000}
              style={[styles.input, styles.textArea]}
            />
          </Card>

          <Card style={styles.sectionCard}>
            <View style={styles.attHeader}>
              <View>
                <Text style={styles.sectionLabel}>
                  Attachments ({attachments.length}/{MAX_ATTACHMENTS})
                </Text>
                <Text style={styles.attHint}>JPG, PNG or PDF up to 5 MB each</Text>
              </View>
              {pickingMedia ? <ActivityIndicator size="small" color={theme.colors.primary} /> : null}
            </View>

            <View style={styles.pickerBtnRow}>
              <TouchableOpacity
                onPress={handleCamera}
                disabled={submitting || pickingMedia || attachments.length >= MAX_ATTACHMENTS}
                style={[
                  styles.pickerBtn,
                  attachments.length >= MAX_ATTACHMENTS && styles.pickerBtnDisabled,
                ]}
              >
                <MaterialCommunityIcons name="camera-outline" size={20} color={theme.colors.text} />
                <Text style={styles.pickerBtnText}>Camera</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleGallery}
                disabled={submitting || pickingMedia || attachments.length >= MAX_ATTACHMENTS}
                style={[
                  styles.pickerBtn,
                  attachments.length >= MAX_ATTACHMENTS && styles.pickerBtnDisabled,
                ]}
              >
                <MaterialCommunityIcons name="image-outline" size={20} color={theme.colors.text} />
                <Text style={styles.pickerBtnText}>Gallery</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handlePdf}
                disabled={submitting || pickingMedia || attachments.length >= MAX_ATTACHMENTS}
                style={[
                  styles.pickerBtn,
                  attachments.length >= MAX_ATTACHMENTS && styles.pickerBtnDisabled,
                ]}
              >
                <MaterialCommunityIcons
                  name="file-pdf-box"
                  size={20}
                  color={theme.colors.text}
                />
                <Text style={styles.pickerBtnText}>PDF</Text>
              </TouchableOpacity>
            </View>

            {attachments.length > 0 ? (
              <View style={styles.previewList}>
                {attachments.map((att) => {
                  const isPdf = att.type === 'application/pdf';
                  const sizeMb =
                    att.size > 0 ? `${(att.size / (1024 * 1024)).toFixed(2)} MB` : null;
                  return (
                    <View key={att.localKey} style={styles.previewRow}>
                      {isPdf ? (
                        <View style={styles.pdfThumb}>
                          <MaterialCommunityIcons
                            name="file-pdf-box"
                            size={28}
                            color={theme.colors.primary}
                          />
                        </View>
                      ) : (
                        <Image source={{ uri: att.uri }} style={styles.imageThumb} />
                      )}
                      <View style={styles.previewInfo}>
                        <Text style={styles.previewName} numberOfLines={1}>
                          {att.name}
                        </Text>
                        <Text style={styles.previewMeta}>
                          {isPdf ? 'PDF' : 'Image'}
                          {sizeMb ? ` • ${sizeMb}` : ''}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => handleRemoveAttachment(att.localKey)}
                        disabled={submitting}
                        style={styles.removeBtn}
                        accessibilityLabel={`Remove ${att.name}`}
                      >
                        <MaterialCommunityIcons
                          name="close-circle"
                          size={22}
                          color={theme.colors.danger}
                        />
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </Card>

          <Button
            title={submitting ? 'Sending query...' : 'Send Pay Query'}
            variant="primary"
            size="lg"
            isLoading={submitting}
            disabled={submitting}
            onPress={handleSubmit}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.colors.backgroundDarker,
  },
  flex: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 32,
    gap: 12,
  },
  targetCard: {
    paddingVertical: 12,
  },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  targetText: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.text,
  },
  errorCard: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: 14,
    fontWeight: '600',
  },
  sectionCard: {
    gap: 8,
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  fieldSpacing: {
    marginTop: 10,
  },
  categoryWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  categoryChip: {
    minHeight: 42,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: theme.colors.surfaceHover,
    borderWidth: 1,
    borderColor: theme.colors.border,
    justifyContent: 'center',
  },
  categoryChipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  categoryChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  categoryChipTextActive: {
    color: theme.colors.textOnPrimary,
  },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: theme.colors.text,
    backgroundColor: theme.colors.surface,
  },
  textArea: {
    minHeight: 120,
  },
  attHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  attHint: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  pickerBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  pickerBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceHover,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  pickerBtnDisabled: {
    opacity: 0.45,
  },
  pickerBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  previewList: {
    gap: 8,
    marginTop: 6,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  imageThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: theme.colors.surfaceHover,
  },
  pdfThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: theme.colors.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewInfo: {
    flex: 1,
  },
  previewName: {
    fontSize: 14,
    fontWeight: '600',
    color: theme.colors.text,
  },
  previewMeta: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  removeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
