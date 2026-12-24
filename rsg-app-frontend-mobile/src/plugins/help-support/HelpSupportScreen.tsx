import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../api/client';
import { theme } from '../../theme';
import { getPluginButtons } from '../../plugins';
import { formatDateTimeInZone, resolveBranchTimeZone } from '../../utils/timezone';

type RequestType = 'login_unlock' | 'checkin_unlock' | 'general';

interface SupportRequestItem {
  id: string;
  request_number: string;
  request_type: RequestType;
  reason: string;
  status: 'pending' | 'in_progress' | 'resolved' | 'rejected';
  admin_notes?: string | null;
  created_at: string;
}

export interface HelpSupportScreenProps {
  navigation?: any;
  mode?: 'pre_auth' | 'authenticated';
  initialEmail?: string;
  onClose?: () => void;
}

const makeRequestId = () =>
  `hlp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const HelpSupportScreen: React.FC<HelpSupportScreenProps> = ({
  navigation,
  mode,
  initialEmail = '',
  onClose,
}) => {
  const { user, isAuthenticated } = useAuth();
  const isPreAuth = mode === 'pre_auth' || (!isAuthenticated && !user);

  const [email, setEmail] = useState(initialEmail);
  const [requestType, setRequestType] = useState<RequestType>(
    isPreAuth ? 'login_unlock' : 'checkin_unlock'
  );
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [myRequests, setMyRequests] = useState<SupportRequestItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  const payrollQueryButtons = !isPreAuth
    ? getPluginButtons().filter(
        (btn) => btn.id === 'raise-pay-query' || btn.id === 'my-pay-queries'
      )
    : [];

  useEffect(() => {
    if (initialEmail && !email) {
      setEmail(initialEmail);
    }
  }, [initialEmail]);

  const loadMyRequests = useCallback(async () => {
    if (isPreAuth) return;
    setLoadingList(true);
    try {
      const res = await apiFetch<{ requests: SupportRequestItem[] }>(
        '/help-support/my-requests',
        { method: 'GET' }
      );
      setMyRequests(Array.isArray(res?.requests) ? res.requests : []);
    } catch {
      // Silently ignore list errors on initial load
    } finally {
      setLoadingList(false);
    }
  }, [isPreAuth]);

  useEffect(() => {
    loadMyRequests();
  }, [loadMyRequests]);

  const handleBack = () => {
    if (onClose) {
      onClose();
    } else if (navigation?.canGoBack?.()) {
      navigation.goBack();
    }
  };

  const handleSubmit = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (isPreAuth && !email.trim()) {
      setErrorMsg('Please enter your account email or username.');
      return;
    }
    if (!reason.trim() || reason.trim().length < 3) {
      setErrorMsg('Please enter a reason for your unlock/support request.');
      return;
    }

    setSubmitting(true);
    try {
      const request_id = makeRequestId();
      if (isPreAuth) {
        const res = await apiFetch<{ request?: SupportRequestItem; message?: string }>(
          '/help-support/public/login-unlock',
          {
            method: 'POST',
            body: {
              email: email.trim(),
              reason: reason.trim(),
              request_id,
            },
          }
        );
        const refNum = res?.request?.request_number
          ? ` (Ref: ${res.request.request_number})`
          : '';
        setSuccessMsg(
          `${res?.message || 'Login unlock request submitted.'}${refNum}`
        );
        setReason('');
      } else {
        const res = await apiFetch<{ request?: SupportRequestItem; message?: string }>(
          '/help-support/requests',
          {
            method: 'POST',
            body: {
              request_type: requestType,
              reason: reason.trim(),
              request_id,
            },
          }
        );
        const refNum = res?.request?.request_number
          ? ` (Ref: ${res.request.request_number})`
          : '';
        setSuccessMsg(
          `${res?.message || 'Support request submitted.'}${refNum}`
        );
        setReason('');
        loadMyRequests();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to submit request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'resolved':
        return theme.colors.success;
      case 'rejected':
        return theme.colors.danger;
      case 'in_progress':
        return theme.colors.info;
      default:
        return theme.colors.warning;
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={handleBack}
          style={styles.backBtn}
          accessibilityLabel="Close Help and Support"
        >
          <MaterialCommunityIcons name="arrow-left" size={22} color={theme.colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Help &amp; Support</Text>
          <Text style={styles.headerSubtitle}>
            {isPreAuth
              ? 'Request login account unlock'
              : 'Request check-in unlock or support'}
          </Text>
        </View>
        <MaterialCommunityIcons name="lifebuoy" size={24} color={theme.colors.primary} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Form Card */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              {isPreAuth ? 'Login Unlock Request' : 'Submit Support Request'}
            </Text>
            <Text style={styles.cardDesc}>
              {isPreAuth
                ? 'Locked out after 3 failed attempts? Request an account unlock and password reset.'
                : 'Reached your check-out limit? Submit a request to unlock shift check-in.'}
            </Text>

            {errorMsg && (
              <View style={styles.errorBox}>
                <MaterialCommunityIcons
                  name="alert-circle"
                  size={18}
                  color={theme.colors.danger}
                />
                <Text style={styles.errorText}>{errorMsg}</Text>
              </View>
            )}

            {successMsg && (
              <View style={styles.successBox}>
                <MaterialCommunityIcons
                  name="check-circle"
                  size={18}
                  color={theme.colors.success}
                />
                <Text style={styles.successText}>{successMsg}</Text>
              </View>
            )}

            {isPreAuth ? (
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Account Email or Username</Text>
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="Enter your email or username"
                  placeholderTextColor={theme.colors.textMuted}
                  autoCapitalize="none"
                  keyboardType="email-address"
                />
              </View>
            ) : (
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Request Type</Text>
                <View style={styles.chipRow}>
                  <TouchableOpacity
                    style={[
                      styles.chip,
                      requestType === 'checkin_unlock' && styles.chipActive,
                    ]}
                    onPress={() => setRequestType('checkin_unlock')}
                  >
                    <MaterialCommunityIcons
                      name="clock-alert-outline"
                      size={16}
                      color={
                        requestType === 'checkin_unlock'
                          ? theme.colors.textOnPrimary
                          : theme.colors.textMuted
                      }
                    />
                    <Text
                      style={[
                        styles.chipText,
                        requestType === 'checkin_unlock' && styles.chipTextActive,
                      ]}
                    >
                      Unlock Check-In / Out
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.chip,
                      requestType === 'general' && styles.chipActive,
                    ]}
                    onPress={() => setRequestType('general')}
                  >
                    <MaterialCommunityIcons
                      name="lifebuoy"
                      size={16}
                      color={
                        requestType === 'general'
                          ? theme.colors.textOnPrimary
                          : theme.colors.textMuted
                      }
                    />
                    <Text
                      style={[
                        styles.chipText,
                        requestType === 'general' && styles.chipTextActive,
                      ]}
                    >
                      General Support
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Reason</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={reason}
                onChangeText={setReason}
                placeholder={
                  isPreAuth
                    ? 'Explain why your account is locked (e.g. forgot password, 3 failed attempts)...'
                    : 'Explain why you need your check-in unlocked or how we can help...'
                }
                placeholderTextColor={theme.colors.textMuted}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
              />
            </View>

            <TouchableOpacity
              style={[styles.submitBtn, submitting && styles.submitBtnDisabled]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={theme.colors.textOnPrimary} />
              ) : (
                <>
                  <MaterialCommunityIcons
                    name="send"
                    size={18}
                    color={theme.colors.textOnPrimary}
                  />
                  <Text style={styles.submitBtnText}>Submit Request</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* Payroll Queries Section (Authenticated Mode, via plugin registry) */}
          {!isPreAuth && payrollQueryButtons.length > 0 && navigation && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Payroll Queries</Text>
              <Text style={styles.cardDesc}>
                Questions about your hours, pay rate, overtime, or missing shifts? Raise or track a payroll query here.
              </Text>
              <View style={styles.payrollButtonsWrap}>
                {payrollQueryButtons.map((btn) => (
                  <TouchableOpacity
                    key={btn.id}
                    style={styles.payrollActionRow}
                    activeOpacity={0.75}
                    onPress={() => {
                      if (btn.onPress) {
                        btn.onPress(navigation);
                      } else if (btn.screenName) {
                        navigation.navigate(btn.screenName);
                      }
                    }}
                  >
                    <View style={styles.payrollIconBox}>
                      <MaterialCommunityIcons
                        name={(btn.iconName as any) || 'cash-multiple'}
                        size={20}
                        color={theme.colors.primary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.payrollActionTitle}>{btn.title}</Text>
                      {btn.subtitle ? (
                        <Text style={styles.payrollActionSub}>{btn.subtitle}</Text>
                      ) : null}
                    </View>
                    <MaterialCommunityIcons
                      name="chevron-right"
                      size={20}
                      color={theme.colors.textMuted}
                    />
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* My Requests List (Authenticated Mode) */}
          {!isPreAuth && (
            <View style={styles.card}>
              <View style={styles.listHeaderRow}>
                <Text style={styles.cardTitle}>My Recent Requests</Text>
                <TouchableOpacity onPress={loadMyRequests} disabled={loadingList}>
                  <MaterialCommunityIcons
                    name="refresh"
                    size={20}
                    color={theme.colors.textMuted}
                  />
                </TouchableOpacity>
              </View>

              {loadingList ? (
                <ActivityIndicator
                  size="small"
                  color={theme.colors.primary}
                  style={{ marginVertical: 16 }}
                />
              ) : myRequests.length === 0 ? (
                <Text style={styles.emptyText}>No support requests submitted yet.</Text>
              ) : (
                myRequests.map((item) => (
                  <View key={item.id} style={styles.requestItem}>
                    <View style={styles.requestTopRow}>
                      <Text style={styles.requestNumber}>{item.request_number}</Text>
                      <View
                        style={[
                          styles.statusPill,
                          { borderColor: getStatusColor(item.status) },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusText,
                            { color: getStatusColor(item.status) },
                          ]}
                        >
                          {item.status.toUpperCase()}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.requestTypeLabel}>
                      {item.request_type === 'checkin_unlock'
                        ? 'Check-In Unlock'
                        : item.request_type === 'login_unlock'
                        ? 'Login Unlock'
                        : 'General Support'}
                    </Text>
                    <Text style={styles.requestReason}>{item.reason}</Text>
                    {item.admin_notes ? (
                      <Text style={styles.adminNotes}>
                        Admin Note: {item.admin_notes}
                      </Text>
                    ) : null}
                    <Text style={styles.requestDate}>
                      {formatDateTimeInZone(item.created_at, resolveBranchTimeZone(user?.branch), { includeYear: true })}
                    </Text>
                  </View>
                ))
              )}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  backBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: theme.colors.background,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: theme.colors.text,
  },
  headerSubtitle: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  scrollContent: {
    padding: 16,
    gap: 16,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 12,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.text,
  },
  cardDesc: {
    fontSize: 13,
    color: theme.colors.textMuted,
    lineHeight: 19,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
  },
  input: {
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: theme.colors.text,
  },
  textArea: {
    minHeight: 100,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  chipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  chipTextActive: {
    color: theme.colors.textOnPrimary,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: theme.colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    marginTop: 4,
  },
  submitBtnDisabled: {
    opacity: 0.65,
  },
  submitBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.textOnPrimary,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: theme.colors.danger,
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    borderRadius: 10,
    padding: 10,
  },
  successText: {
    flex: 1,
    fontSize: 13,
    color: theme.colors.success,
  },
  listHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    color: theme.colors.textMuted,
    textAlign: 'center',
    paddingVertical: 12,
  },
  requestItem: {
    backgroundColor: theme.colors.background,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 4,
  },
  requestTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  requestNumber: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textMuted,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  requestTypeLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  requestReason: {
    fontSize: 13,
    color: theme.colors.text,
  },
  adminNotes: {
    fontSize: 12,
    color: theme.colors.info,
    marginTop: 2,
  },
  requestDate: {
    fontSize: 11,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
  payrollButtonsWrap: {
    gap: 10,
  },
  payrollActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: theme.colors.background,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  payrollIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  payrollActionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  payrollActionSub: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 2,
  },
});
