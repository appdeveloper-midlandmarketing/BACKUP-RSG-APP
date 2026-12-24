import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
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
  PayQueryAttachment,
  PayQueryMessage,
  PayQueryTicket,
  PendingPayQueryItem,
} from './types';
import {
  formatDateTimeCompact,
  formatShortDayDate,
  formatWeekRange,
  getQueryCategoryLabel,
  getQueryOutcomeLabel,
  getQueryStatusMeta,
} from './utils';
import {
  formatPayrollApiError,
  getPayrollAttachmentUrl,
  isForbiddenPayrollError,
  payrollMobileApi,
} from './api';
import { payrollStorage } from './storage';
import { isRetryablePayrollError, payrollSyncManager } from './syncManager';
import {
  emitPayrollDataChanged,
  emitTicketSeen,
  subscribePayrollDataChanged,
} from './navigationBridge';
import { PayrollListSkeleton } from './PayrollSkeleton';
import { resolveBranchTimeZone } from '../../utils/timezone';

interface PayQueryDetailScreenProps {
  navigation: {
    navigate: (screen: string, params?: Record<string, any>) => void;
    goBack: () => void;
  };
  route?: {
    params?: {
      ticketId: string;
    };
  };
}

interface FormAttachment extends LocalPayQueryAttachment {
  localKey: string;
}

const MAX_ATTACHMENTS = 3;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'application/pdf']);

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
      name: rawName && lowerName.endsWith('.pdf') ? rawName : `reply_${Date.now()}.pdf`,
      mime: 'application/pdf',
      allowed: true,
    };
  }
  if (lowerMime === 'image/png' || lowerName.endsWith('.png') || lowerUri.endsWith('.png')) {
    return {
      name: rawName && lowerName.endsWith('.png') ? rawName : `reply_${Date.now()}.png`,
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
          : `reply_${Date.now()}.jpg`,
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

export const PayQueryDetailScreen: React.FC<PayQueryDetailScreenProps> = ({
  navigation,
  route,
}) => {
  const { user } = useAuth();
  const userId = user?.id ? String(user.id) : '';
  const branchTz = resolveBranchTimeZone(user?.branch);
  const ticketId = route?.params?.ticketId || '';

  const [ticket, setTicket] = useState<PayQueryTicket | null>(null);
  const [messages, setMessages] = useState<PayQueryMessage[]>([]);
  const [pendingReplies, setPendingReplies] = useState<PendingPayQueryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [forbiddenMsg, setForbiddenMsg] = useState<string | null>(null);
  const [usingCache, setUsingCache] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<FormAttachment[]>([]);
  const [pickingMedia, setPickingMedia] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyRequestId, setReplyRequestId] = useState<string>(() => generateRequestId());

  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopening, setReopening] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [reopenRequestId, setReopenRequestId] = useState<string>(() => generateRequestId());

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    if (ticketId) {
      emitTicketSeen(ticketId);
    }
    return () => {
      mountedRef.current = false;
    };
  }, [ticketId]);

  const loadDetail = useCallback(
    async (isRefresh = false) => {
      if (!ticketId || !userId) return;
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);
      setForbiddenMsg(null);

      try {
        const queue = await payrollStorage.getPendingUploads(userId);
        if (mountedRef.current) {
          setPendingReplies(
            queue.filter((q) => q.kind === 'reply_message' && q.ticket_id === ticketId)
          );
        }

        const res = await payrollMobileApi.getMyTicketDetail(ticketId);
        await payrollStorage.cacheTicketDetail(userId, ticketId, res.ticket, res.messages);

        const seenMarker = res.ticket.last_reply_at || res.ticket.updated_at;
        if (seenMarker) {
          await payrollStorage.markTicketReplySeen(userId, ticketId, seenMarker);
        }
        emitTicketSeen(ticketId);

        if (!mountedRef.current) return;
        setTicket(res.ticket);
        setMessages(res.messages);
        setUsingCache(false);
        setLastUpdatedAt(new Date().toISOString());
      } catch (err: any) {
        if (!mountedRef.current) return;

        if (isForbiddenPayrollError(err)) {
          setForbiddenMsg(
            formatPayrollApiError(err, 'You do not have permission to view this pay query.')
          );
          return;
        }

        const cached = await payrollStorage.getCachedTicketDetail(userId, ticketId);
        if (cached && mountedRef.current) {
          setTicket(cached.ticket);
          setMessages(cached.messages);
          setUsingCache(true);
          setLastUpdatedAt(cached.cached_at);
        } else {
          setErrorMsg(formatPayrollApiError(err, 'Could not load query details.'));
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [ticketId, userId]
  );

  useEffect(() => {
    loadDetail(false);
    const unsubSync = payrollSyncManager.subscribe(() => {
      loadDetail(false);
    });
    const unsubData = subscribePayrollDataChanged(() => {
      loadDetail(false);
    });
    return () => {
      unsubSync();
      unsubData();
    };
  }, [loadDetail]);

  const addAttachment = async (
    uri: string,
    rawName?: string | null,
    rawMime?: string | null,
    rawSize?: number | null
  ) => {
    if (replyAttachments.length >= MAX_ATTACHMENTS) {
      AppAlert.alert('Limit Reached', `Maximum ${MAX_ATTACHMENTS} attachments allowed.`);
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
      AppAlert.alert('File Too Large', `"${meta.name}" exceeds the 5 MB limit.`);
      return;
    }

    const persistentUri = await payrollStorage.persistAttachment(uri, meta.name);
    if (!mountedRef.current) return;
    setReplyAttachments((prev) =>
      [
        ...prev,
        {
          localKey: `rep_att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          uri: persistentUri,
          name: meta.name,
          type: meta.mime,
          size,
        },
      ].slice(0, MAX_ATTACHMENTS)
    );
  };

  const handleCamera = async () => {
    setPickingMedia(true);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        AppAlert.alert('Permission Needed', 'Camera access is needed to capture a photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (!res.canceled && res.assets?.length) {
        const asset = res.assets[0];
        await addAttachment(asset.uri, asset.fileName, asset.mimeType, asset.fileSize);
      }
    } catch (err: any) {
      AppAlert.alert('Camera Error', err?.message || 'Could not capture photo.');
    } finally {
      if (mountedRef.current) setPickingMedia(false);
    }
  };

  const handleGallery = async () => {
    setPickingMedia(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        AppAlert.alert('Permission Needed', 'Photo library access is needed.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_ATTACHMENTS - replyAttachments.length,
        quality: 0.85,
      });
      if (!res.canceled && res.assets?.length) {
        for (const asset of res.assets) {
          await addAttachment(asset.uri, asset.fileName, asset.mimeType, asset.fileSize);
        }
      }
    } catch (err: any) {
      AppAlert.alert('Gallery Error', err?.message || 'Could not choose photo.');
    } finally {
      if (mountedRef.current) setPickingMedia(false);
    }
  };

  const handlePdf = async () => {
    setPickingMedia(true);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png'],
        copyToCacheDirectory: true,
      });
      if (!res.canceled && res.assets?.length) {
        const doc = res.assets[0];
        await addAttachment(doc.uri, doc.name, doc.mimeType, doc.size);
      }
    } catch (err: any) {
      AppAlert.alert('Document Error', err?.message || 'Could not attach document.');
    } finally {
      if (mountedRef.current) setPickingMedia(false);
    }
  };

  const handleSendReply = async () => {
    if (sendingReply || !ticketId) return;
    setReplyError(null);

    const trimmed = replyText.trim();
    if (!trimmed) {
      setReplyError('Please enter a message before sending.');
      return;
    }

    const reqId = replyRequestId || generateRequestId();
    const cleanAttachments: LocalPayQueryAttachment[] = replyAttachments.map(
      ({ uri, name, type, size }) => ({ uri, name, type, size })
    );
    setSendingReply(true);

    try {
      const res = await payrollMobileApi.replyToMyTicket(ticketId, {
        request_id: reqId,
        message: trimmed,
        attachments: cleanAttachments,
      });

      if (!mountedRef.current) return;
      setTicket(res.ticket);
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      setReplyText('');
      setReplyAttachments([]);
      setReplyRequestId(generateRequestId());
      emitPayrollDataChanged();
    } catch (err: any) {
      if (!mountedRef.current) return;

      if (isRetryablePayrollError(err)) {
        if (userId) {
          const item: PendingPayQueryItem = {
            id: `pqr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            kind: 'reply_message',
            request_id: reqId,
            user_id: userId,
            ticket_id: ticketId,
            message: trimmed,
            attachments: cleanAttachments,
            created_at: new Date().toISOString(),
            attempts: 1,
            is_syncing: false,
            needs_attention: false,
            last_error: formatPayrollApiError(err, 'No internet connection.'),
          };
          await payrollStorage.enqueuePendingUpload(userId, item);
          const queue = await payrollStorage.getPendingUploads(userId);
          if (mountedRef.current) {
            setPendingReplies(
              queue.filter((q) => q.kind === 'reply_message' && q.ticket_id === ticketId)
            );
          }
        }
        setReplyText('');
        setReplyAttachments([]);
        setReplyRequestId(generateRequestId());
        emitPayrollDataChanged();
        AppAlert.alert(
          'Saved Offline (Pending upload)',
          'Offline. Reply saved and will send when connection returns.'
        );
      } else {
        setReplyError(formatPayrollApiError(err, 'Could not send reply.'));
        setReplyRequestId(generateRequestId());
      }
    } finally {
      if (mountedRef.current) setSendingReply(false);
    }
  };

  const confirmAndReopen = async () => {
    if (!ticketId || reopening) return;
    const trimmedReason = reopenReason.trim();
    if (trimmedReason.length < 3) {
      setReopenError('Please enter a short reason to reopen this query.');
      return;
    }

    setReopening(true);
    setReopenError(null);
    const reqId = reopenRequestId || generateRequestId();

    try {
      const res = await payrollMobileApi.reopenMyTicket(ticketId, {
        request_id: reqId,
        reason: trimmedReason,
      });

      if (!mountedRef.current) return;
      setTicket(res.ticket);
      setMessages(res.messages);
      setReopenModalOpen(false);
      setReopenReason('');
      setReopenRequestId(generateRequestId());
      emitPayrollDataChanged();
    } catch (err: any) {
      if (!mountedRef.current) return;
      setReopenError(formatPayrollApiError(err, 'Could not reopen this query.'));
      setReopenRequestId(generateRequestId());
    } finally {
      if (mountedRef.current) setReopening(false);
    }
  };

  const openAttachment = (att: PayQueryAttachment) => {
    const fullUrl = getPayrollAttachmentUrl(att.file_url);
    if (!fullUrl) return;
    if (att.mime_type.startsWith('image/')) {
      setPreviewImageUrl(fullUrl);
      return;
    }
    Linking.openURL(fullUrl).catch(() => {
      AppAlert.alert('Cannot Open File', 'Unable to open this attachment link on your device.');
    });
  };

  const statusMeta = ticket ? getQueryStatusMeta(ticket.status) : null;
  const targetLabel = ticket
    ? ticket.work_date
      ? `Day: ${formatShortDayDate(ticket.work_date)}`
      : ticket.period_start_date && ticket.period_end_date
      ? `Week: ${formatWeekRange(ticket.period_start_date, ticket.period_end_date)}`
      : 'Pay query'
    : '';

  return (
    <View style={styles.root}>
      <Header
        title={ticket?.ticket_number || 'Pay Query'}
        subtitle={targetLabel || undefined}
        onPressBack={() => navigation.goBack()}
      />

      {usingCache && lastUpdatedAt ? (
        <View style={styles.offlineBar}>
          <MaterialCommunityIcons name="cloud-off-outline" size={16} color={theme.colors.warning} />
          <Text style={styles.offlineBarText}>
            Offline view • Last updated {formatDateTimeCompact(lastUpdatedAt, branchTz)}
          </Text>
        </View>
      ) : null}

      {forbiddenMsg ? (
        <View style={styles.padded}>
          <Card style={styles.errorCard}>
            <Text style={styles.errorTitle}>Access Denied (403)</Text>
            <Text style={styles.errorText}>{forbiddenMsg}</Text>
          </Card>
        </View>
      ) : loading && !refreshing && !ticket ? (
        <View style={styles.padded}>
          <PayrollListSkeleton rows={4} />
        </View>
      ) : !ticket ? (
        <View style={styles.padded}>
          <Card style={styles.errorCard}>
            <Text style={styles.errorText}>{errorMsg || 'Query not found.'}</Text>
          </Card>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => loadDetail(true)}
                tintColor={theme.colors.primary}
              />
            }
          >
            <Card style={styles.summaryCard}>
              <View style={styles.rowBetween}>
                {statusMeta ? (
                  <View
                    style={[
                      styles.statusChip,
                      {
                        backgroundColor: statusMeta.bgColor,
                        borderColor: statusMeta.borderColor,
                      },
                    ]}
                  >
                    <Text style={[styles.statusChipText, { color: statusMeta.textColor }]}>
                      {statusMeta.label}
                    </Text>
                  </View>
                ) : null}
                <Text style={styles.metaText}>{formatDateTimeCompact(ticket.created_at, branchTz)}</Text>
              </View>

              <Text style={styles.subject}>
                {ticket.subject || getQueryCategoryLabel(ticket.category)}
              </Text>
              <Text style={styles.categoryLine}>
                {getQueryCategoryLabel(ticket.category)} • {targetLabel}
              </Text>
            </Card>

            {ticket.status === 'RESOLVED' ? (
              <Card style={styles.resolutionCard}>
                <View style={styles.resolutionHeader}>
                  <MaterialCommunityIcons
                    name="check-decagram"
                    size={20}
                    color={theme.colors.success}
                  />
                  <Text style={styles.resolutionTitle}>
                    Outcome: {getQueryOutcomeLabel(ticket.resolution_outcome)}
                  </Text>
                </View>
                {ticket.resolution_note ? (
                  <Text style={styles.resolutionNote}>{ticket.resolution_note}</Text>
                ) : null}
                {ticket.resolved_at ? (
                  <Text style={styles.resolutionMeta}>
                    Resolved {formatDateTimeCompact(ticket.resolved_at, branchTz)}
                    {ticket.resolved_by_name ? ` by ${ticket.resolved_by_name}` : ''}
                  </Text>
                ) : null}

                {ticket.can_reopen ? (
                  <View style={styles.reopenBox}>
                    {ticket.reopen_deadline_at ? (
                      <Text style={styles.reopenHint}>
                        You can reopen this query until{' '}
                        {formatDateTimeCompact(ticket.reopen_deadline_at, branchTz)}.
                      </Text>
                    ) : null}
                    <Button
                      title="Reopen Query"
                      variant="outline"
                      size="md"
                      onPress={() => {
                        setReopenError(null);
                        setReopenModalOpen(true);
                      }}
                    />
                  </View>
                ) : null}
              </Card>
            ) : null}

            <Text style={styles.sectionHeading}>Messages</Text>
            {messages.map((msg) => {
              const isGuard = msg.author_role === 'guard';
              return (
                <Card
                  key={msg.id}
                  style={{
                    ...styles.msgCard,
                    ...(isGuard ? styles.msgGuard : styles.msgAdmin),
                  }}
                >
                  <View style={styles.rowBetween}>
                    <Text style={styles.msgAuthor}>
                      {isGuard ? 'You' : msg.author_name || 'Payroll Team'}
                    </Text>
                    <Text style={styles.metaText}>{formatDateTimeCompact(msg.created_at, branchTz)}</Text>
                  </View>
                  <Text style={styles.msgBody}>{msg.body}</Text>

                  {msg.attachments?.length > 0 ? (
                    <View style={styles.msgAttachments}>
                      {msg.attachments.map((att, idx) => {
                        const url = getPayrollAttachmentUrl(att.file_url);
                        const isImg = att.mime_type.startsWith('image/');
                        return (
                          <TouchableOpacity
                            key={`${msg.id}_att_${idx}`}
                            onPress={() => openAttachment(att)}
                            style={styles.msgAttChip}
                          >
                            {isImg && url ? (
                              <Image source={{ uri: url }} style={styles.msgAttThumb} />
                            ) : (
                              <MaterialCommunityIcons
                                name="file-pdf-box"
                                size={22}
                                color={theme.colors.primary}
                              />
                            )}
                            <Text style={styles.msgAttName} numberOfLines={1}>
                              {att.original_name || att.file_name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : null}
                </Card>
              );
            })}

            {pendingReplies.map((pr) => (
              <Card key={pr.id} style={styles.pendingReplyCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.pendingBadgeText}>
                    {pr.needs_attention ? 'Needs attention' : 'Pending upload (not sent yet)'}
                  </Text>
                  <Text style={styles.metaText}>{formatDateTimeCompact(pr.created_at, branchTz)}</Text>
                </View>
                <Text style={styles.msgBody}>{pr.message}</Text>
                {pr.last_error ? <Text style={styles.errorText}>{pr.last_error}</Text> : null}
              </Card>
            ))}

            {ticket.status !== 'RESOLVED' ? (
              <Card style={styles.composerCard}>
                <Text style={styles.composerLabel}>Reply to Payroll</Text>
                {replyError ? <Text style={styles.errorText}>{replyError}</Text> : null}
                <TextInput
                  value={replyText}
                  onChangeText={setReplyText}
                  editable={!sendingReply}
                  multiline
                  numberOfLines={3}
                  textAlignVertical="top"
                  placeholder="Write a reply..."
                  placeholderTextColor={theme.colors.textDim}
                  style={styles.replyInput}
                />

                <View style={styles.attToolbar}>
                  <TouchableOpacity
                    onPress={handleCamera}
                    disabled={sendingReply || pickingMedia || replyAttachments.length >= MAX_ATTACHMENTS}
                    style={styles.attToolBtn}
                  >
                    <MaterialCommunityIcons name="camera-outline" size={18} color={theme.colors.text} />
                    <Text style={styles.attToolText}>Camera</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleGallery}
                    disabled={sendingReply || pickingMedia || replyAttachments.length >= MAX_ATTACHMENTS}
                    style={styles.attToolBtn}
                  >
                    <MaterialCommunityIcons name="image-outline" size={18} color={theme.colors.text} />
                    <Text style={styles.attToolText}>Gallery</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handlePdf}
                    disabled={sendingReply || pickingMedia || replyAttachments.length >= MAX_ATTACHMENTS}
                    style={styles.attToolBtn}
                  >
                    <MaterialCommunityIcons name="file-pdf-box" size={18} color={theme.colors.text} />
                    <Text style={styles.attToolText}>PDF</Text>
                  </TouchableOpacity>
                  {pickingMedia ? (
                    <ActivityIndicator size="small" color={theme.colors.primary} />
                  ) : null}
                </View>

                {replyAttachments.length > 0 ? (
                  <View style={styles.replyAttList}>
                    {replyAttachments.map((att) => (
                      <View key={att.localKey} style={styles.replyAttRow}>
                        <Text style={styles.replyAttName} numberOfLines={1}>
                          {att.name}
                        </Text>
                        <TouchableOpacity
                          onPress={() =>
                            setReplyAttachments((prev) =>
                              prev.filter((a) => a.localKey !== att.localKey)
                            )
                          }
                          disabled={sendingReply}
                        >
                          <MaterialCommunityIcons
                            name="close-circle"
                            size={20}
                            color={theme.colors.danger}
                          />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                ) : null}

                <Button
                  title={sendingReply ? 'Sending...' : 'Send Reply'}
                  variant="primary"
                  size="md"
                  isLoading={sendingReply}
                  disabled={sendingReply}
                  onPress={handleSendReply}
                />
              </Card>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      {/* Image Preview Modal */}
      <Modal
        visible={Boolean(previewImageUrl)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImageUrl(null)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={styles.modalClose}
            onPress={() => setPreviewImageUrl(null)}
          >
            <MaterialCommunityIcons name="close" size={26} color={theme.colors.textOnPrimary} />
          </TouchableOpacity>
          {previewImageUrl ? (
            <Image
              source={{ uri: previewImageUrl }}
              style={styles.fullImage}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>

      {/* Reopen Confirmation Modal */}
      <Modal
        visible={reopenModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!reopening) setReopenModalOpen(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <Card style={styles.reopenDialog}>
            <Text style={styles.dialogTitle}>Reopen Pay Query</Text>
            <Text style={styles.dialogSubtitle}>
              Confirm why this pay query still needs attention from payroll:
            </Text>
            {reopenError ? <Text style={styles.errorText}>{reopenError}</Text> : null}
            <TextInput
              value={reopenReason}
              onChangeText={setReopenReason}
              editable={!reopening}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              placeholder="e.g. Adjustment still does not cover all 2 hours"
              placeholderTextColor={theme.colors.textDim}
              style={styles.replyInput}
            />
            <View style={styles.dialogBtns}>
              <View style={styles.flex}>
                <Button
                  title="Cancel"
                  variant="outline"
                  size="md"
                  disabled={reopening}
                  onPress={() => setReopenModalOpen(false)}
                />
              </View>
              <View style={styles.flex}>
                <Button
                  title={reopening ? 'Reopening...' : 'Confirm Reopen'}
                  variant="primary"
                  size="md"
                  isLoading={reopening}
                  disabled={reopening}
                  onPress={confirmAndReopen}
                />
              </View>
            </View>
          </Card>
        </View>
      </Modal>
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
  padded: {
    padding: 16,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
    gap: 12,
  },
  offlineBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: theme.colors.warningBg,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.warningBorder,
  },
  offlineBarText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.warning,
  },
  summaryCard: {
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  metaText: {
    fontSize: 12,
    color: theme.colors.textDim,
  },
  subject: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.text,
  },
  categoryLine: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  resolutionCard: {
    backgroundColor: theme.colors.successBg,
    borderColor: theme.colors.successBorder,
    gap: 8,
  },
  resolutionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  resolutionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.success,
  },
  resolutionNote: {
    fontSize: 14,
    color: theme.colors.text,
    lineHeight: 20,
  },
  resolutionMeta: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  reopenBox: {
    gap: 8,
    marginTop: 4,
  },
  reopenHint: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
    marginTop: 4,
  },
  msgCard: {
    gap: 6,
  },
  msgGuard: {
    borderColor: theme.colors.border,
  },
  msgAdmin: {
    borderColor: theme.colors.infoBorder,
    backgroundColor: theme.colors.infoBg,
  },
  msgAuthor: {
    fontSize: 13,
    fontWeight: '800',
    color: theme.colors.text,
  },
  msgBody: {
    fontSize: 14,
    color: theme.colors.text,
    lineHeight: 20,
  },
  msgAttachments: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  msgAttChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
    maxWidth: '100%',
  },
  msgAttThumb: {
    width: 28,
    height: 28,
    borderRadius: 4,
  },
  msgAttName: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.text,
    maxWidth: 180,
  },
  pendingReplyCard: {
    borderColor: theme.colors.warningBorder,
    backgroundColor: theme.colors.warningBg,
    gap: 6,
  },
  pendingBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.warning,
  },
  composerCard: {
    gap: 10,
  },
  composerLabel: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.text,
  },
  replyInput: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: theme.colors.text,
    backgroundColor: theme.colors.surface,
    minHeight: 84,
  },
  attToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  attToolBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceHover,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  attToolText: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  replyAttList: {
    gap: 6,
  },
  replyAttRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: theme.colors.surfaceHover,
  },
  replyAttName: {
    flex: 1,
    fontSize: 13,
    color: theme.colors.text,
    marginRight: 8,
  },
  errorCard: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
  },
  errorTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.danger,
    marginBottom: 4,
  },
  errorText: {
    fontSize: 13,
    color: theme.colors.danger,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: theme.colors.ink,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalClose: {
    position: 'absolute',
    top: 48,
    right: 20,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  fullImage: {
    width: '100%',
    height: '80%',
  },
  reopenDialog: {
    width: '100%',
    gap: 10,
  },
  dialogTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: theme.colors.text,
  },
  dialogSubtitle: {
    fontSize: 14,
    color: theme.colors.textMuted,
  },
  dialogBtns: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
});
