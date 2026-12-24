import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  Platform,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SosMobileAlert, SosStatus } from './types';
import { sosMobileApi } from './api';
import { sosStorage } from './storage';
import { theme } from '../../theme';
import { useAuth } from '../../context/AuthContext';
import {
  formatDateTimeInZone,
  formatTimeInZone,
  resolveBranchTimeZone,
} from '../../utils/timezone';

interface SosFullScreenModalProps {
  visible: boolean;
  alert: SosMobileAlert | null;
  onDismiss: () => void;
  onAlertUpdated: (updated: SosMobileAlert) => void;
  controlRoomPhone: string;
}

export const SosFullScreenModal: React.FC<SosFullScreenModalProps> = ({
  visible,
  alert,
  onDismiss,
  onAlertUpdated,
  controlRoomPhone,
}) => {
  const { user } = useAuth();
  const branchTz = resolveBranchTimeZone(alert, user?.branch);
  const [isUpdatingSafety, setIsUpdatingSafety] = useState(false);
  const [safetyDialogVisible, setSafetyDialogVisible] = useState(false);
  const [safetyNote, setSafetyNote] = useState('');
  const pollTimerRef = useRef<any>(null);

  // Poll server for status updates (e.g. Acknowledged by manager, Resolved), or retry unsent alerts
  const pollServerStatus = useCallback(async () => {
    if (!alert || alert.status === 'resolved') return;

    // If the alert is not yet confirmed on server, retry transmitting the alert
    if (alert.status === 'not_sent' || alert.status === 'sending') {
      try {
        const reqId = alert.requestId || alert.id || `sos-${Date.now()}`;
        const payload = {
          lat: alert.lat,
          lng: alert.lng,
          accuracy_m: alert.accuracy_m ?? null,
          device_time: alert.device_time,
          shift_id: alert.shift_id || null,
          branch_id: alert.branch_id || null,
          note: alert.guard_note || 'Emergency SOS panic alert triggered from navigation bar',
          request_id: reqId,
        };

        const res = await sosMobileApi.triggerSos(payload);
        if (res?.alert) {
          const confirmedAlert: SosMobileAlert = {
            ...alert,
            id: res.alert.id,
            status: 'sent',
            server_time: res.alert.server_time,
            shift_id: res.alert.shift_id ?? alert.shift_id,
            shift_name: res.alert.shift_name || alert.shift_name,
            branch_id: res.alert.branch_id || alert.branch_id,
            branch_name: res.alert.branch_name || alert.branch_name,
          };
          if (payload.request_id) {
            await sosStorage.removePendingOfflineSos(payload.request_id);
          }
          await sosStorage.saveActiveAlert(confirmedAlert);
          onAlertUpdated(confirmedAlert);
        }
      } catch {
        // Suppress network errors during retry
      }
      return;
    }

    if (!alert.id) return;

    try {
      const res = await sosMobileApi.getSosById(alert.id);
      if (res?.alert) {
        const serverAlert = res.alert;
        const newStatus = serverAlert.status; // 'active', 'acknowledged', 'resolved'

        // Map server status to mobile status
        let mobileStatus: SosStatus = alert.status;
        if (newStatus === 'acknowledged') {
          mobileStatus = 'acknowledged';
        } else if (newStatus === 'resolved') {
          mobileStatus = 'resolved';
        } else if (newStatus === 'active') {
          mobileStatus = 'sent';
        }

        // Find who acknowledged/resolved
        let ackName: string | null = null;
        let ackTime: string | null = null;
        let resNote: string | null = null;
        let resTime: string | null = null;

        if (serverAlert.history && Array.isArray(serverAlert.history)) {
          const ackStep = serverAlert.history.find((h: any) => h.action === 'ACKNOWLEDGED');
          if (ackStep) {
            ackName = ackStep.performed_by_name || 'Operations Manager';
            ackTime = ackStep.created_at;
          }

          const resStep = serverAlert.history.find((h: any) => h.action === 'RESOLVED');
          if (resStep) {
            ackName = ackName || resStep.performed_by_name;
            resNote = resStep.note;
            resTime = resStep.created_at;
          }
        }

        const updated: SosMobileAlert = {
          ...alert,
          status: mobileStatus,
          shift_id: serverAlert.shift_id ?? alert.shift_id,
          shift_name: serverAlert.shift_name || alert.shift_name,
          branch_id: serverAlert.branch_id || alert.branch_id,
          branch_name: serverAlert.branch_name || alert.branch_name,
          acknowledged_by_name: ackName || alert.acknowledged_by_name,
          acknowledged_at: ackTime || alert.acknowledged_at,
          resolution_note: resNote || alert.resolution_note,
          resolved_at: resTime || alert.resolved_at,
          guard_note: serverAlert.guard_note || alert.guard_note,
        };

        await sosStorage.saveActiveAlert(updated);
        onAlertUpdated(updated);
      }
    } catch {
      // Suppress network errors during polling
    }
  }, [alert, onAlertUpdated]);

  useEffect(() => {
    if (!visible || !alert?.id || alert.status === 'resolved') {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    pollServerStatus();
    pollTimerRef.current = setInterval(pollServerStatus, 3000);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [visible, alert?.id, alert?.status, pollServerStatus]);

  if (!alert) return null;

  const handleCallControlRoom = async () => {
    const phone = controlRoomPhone || '+44 800 002 9494';
    const telUrl = `tel:${phone.replace(/\s+/g, '')}`;
    try {
      const supported = await Linking.canOpenURL(telUrl);
      if (supported) {
        await Linking.openURL(telUrl);
      } else {
        AppAlert.alert('Phone Call', `Please dial Control Room directly at: ${phone}`);
      }
    } catch {
      AppAlert.alert('Control Room Phone', phone);
    }
  };

  const handleSendGuardSafetyUpdate = async (type: 'safe' | 'false_alarm') => {
    if (alert.status === 'not_sent' && type === 'false_alarm') {
      await sosStorage.clearActiveAlert();
      await sosStorage.clearPendingOfflineSos();
      onDismiss();
      AppAlert.alert('Alert Cancelled', 'Offline pending alarm was cancelled.');
      return;
    }

    if (!alert.id) {
      AppAlert.alert('Alert Pending', 'Please wait until the initial alert connects to the server.');
      return;
    }

    setIsUpdatingSafety(true);
    setSafetyDialogVisible(false);
    try {
      const text =
        type === 'safe'
          ? "I'm safe now (Situation resolved)"
          : 'False alarm (Accidental panic button press)';

      await sosMobileApi.guardUpdate(alert.id, type, text);

      const updated: SosMobileAlert = {
        ...alert,
        guard_note: text,
      };

      await sosStorage.saveActiveAlert(updated);
      onAlertUpdated(updated);

      AppAlert.alert(
        'Safety Update Sent',
        'Status sent to Operations Room. A manager will review and close this alert.'
      );
    } catch (err: any) {
      AppAlert.alert(
        'Offline Update',
        'Could not reach server right now. The manager will verify your status upon connection.'
      );
    } finally {
      setIsUpdatingSafety(false);
    }
  };

  const isSending = alert.status === 'sending';
  const isNotSent = alert.status === 'not_sent';
  const isSent = alert.status === 'sent';
  const isAcknowledged = alert.status === 'acknowledged';
  const isResolved = alert.status === 'resolved';

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onDismiss}>
      <View style={styles.container}>
        {/* Urgent Red Header Banner */}
        <View style={styles.headerBanner}>
          <View style={styles.headerIconBubble}>
            <MaterialCommunityIcons name="alarm-light" size={32} color="#eb0505" />
          </View>
          <Text style={styles.headerTitle}>SOS sent. Help is being alerted</Text>
          <Text style={styles.headerSubtitle}>
            Emergency panic signal active • Operations control notified
          </Text>
        </View>

        <ScrollView contentContainerStyle={styles.content} bounces={false}>
          {/* ─── LIVE STATUS STEPPER ─────────────────────────────────────────── */}
          <View style={styles.statusCard}>
            <Text style={styles.statusCardTitle}>Emergency Incident Status</Text>

            {/* Step 1: Transmission */}
            <View style={styles.stepRow}>
              <View
                style={[
                  styles.stepDot,
                  isNotSent
                    ? styles.stepDotWarning
                    : isSending
                    ? styles.stepDotSending
                    : styles.stepDotSuccess,
                ]}
              >
                {isSending ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : isNotSent ? (
                  <MaterialCommunityIcons name="wifi-off" size={14} color="#ffffff" />
                ) : (
                  <MaterialCommunityIcons name="check" size={14} color="#ffffff" />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.stepTitle}>
                  {isNotSent
                    ? 'Not sent yet, retrying...'
                    : isSending
                    ? 'Sending alert to control room...'
                    : 'Alert confirmed by server'}
                </Text>
                <Text style={styles.stepDesc}>
                  {isNotSent
                    ? 'Device is currently offline. Retrying automatically in background.'
                    : isSending
                    ? 'Transmitting encrypted panic signal and GPS fix.'
                    : `Received by RSG server at ${formatTimeInZone(alert.device_time, branchTz, { includeSeconds: true })}`}
                </Text>
              </View>
            </View>

            {/* Step 2: Manager Acknowledgment */}
            <View style={styles.stepRow}>
              <View
                style={[
                  styles.stepDot,
                  isAcknowledged || isResolved ? styles.stepDotSuccess : styles.stepDotPending,
                ]}
              >
                {isAcknowledged || isResolved ? (
                  <MaterialCommunityIcons name="check" size={14} color="#ffffff" />
                ) : (
                  <MaterialCommunityIcons name="clock-outline" size={14} color="#71717a" />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.stepTitle}>
                  {isAcknowledged || isResolved
                    ? `Acknowledged by ${alert.acknowledged_by_name || 'Operations Manager'}`
                    : 'Awaiting Manager Acknowledgement'}
                </Text>
                <Text style={styles.stepDesc}>
                  {isAcknowledged || isResolved
                    ? `Manager in active incident response${alert.acknowledged_at ? ` (${formatTimeInZone(alert.acknowledged_at, branchTz, { includeSeconds: true })})` : ''}.`
                    : 'A manager must review and acknowledge the live alarm siren.'}
                </Text>
              </View>
            </View>

            {/* Step 3: Resolution & Closure */}
            <View style={[styles.stepRow, { borderBottomWidth: 0 }]}>
              <View
                style={[
                  styles.stepDot,
                  isResolved ? styles.stepDotSuccess : styles.stepDotPending,
                ]}
              >
                {isResolved ? (
                  <MaterialCommunityIcons name="shield-check" size={14} color="#ffffff" />
                ) : (
                  <MaterialCommunityIcons name="shield-outline" size={14} color="#71717a" />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.stepTitle}>
                  {isResolved ? 'Incident Formally Resolved' : 'Resolution by Operations Manager'}
                </Text>
                <Text style={styles.stepDesc}>
                  {isResolved
                    ? `Action taken: "${alert.resolution_note || 'Resolved by management'}"`
                    : 'Only an operations manager can close and resolve this incident.'}
                </Text>
              </View>
            </View>
          </View>

          {/* Offline Retrying Notice Banner */}
          {isNotSent && (
            <View style={styles.offlineNoticeBox}>
              <MaterialCommunityIcons name="sync-alert" size={20} color="#d97706" />
              <View style={{ flex: 1 }}>
                <Text style={styles.offlineNoticeTitle}>Not sent yet, retrying...</Text>
                <Text style={styles.offlineNoticeDesc}>
                  Connection lost. Still broadcasting your signal. Tap Call Control Room below for immediate contact.
                </Text>
              </View>
            </View>
          )}

          {/* Guard Safety Confirmation Notice if posted */}
          {alert.guard_note && (
            <View style={styles.guardNoteBox}>
              <MaterialCommunityIcons name="shield-alert" size={20} color="#d97706" />
              <View style={{ flex: 1 }}>
                <Text style={styles.guardNoteTitle}>Guard Safety Note Sent</Text>
                <Text style={styles.guardNoteText}>"{alert.guard_note}"</Text>
                <Text style={styles.guardNoteSub}>
                  Manager resolution is still required to formally close the incident.
                </Text>
              </View>
            </View>
          )}

          {/* Incident Geolocation & Details Box */}
          <View style={styles.detailsCard}>
            <Text style={styles.detailsCardTitle}>Incident Information</Text>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Assigned Site / Branch:</Text>
              <Text style={styles.detailValue}>{alert.branch_name || 'Main Operational Branch'}</Text>
            </View>

            {alert.shift_name && (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Active Shift:</Text>
                <Text style={styles.detailValue}>{alert.shift_name}</Text>
              </View>
            )}

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Triggered Time:</Text>
              <Text style={styles.detailValue}>
                {formatDateTimeInZone(alert.device_time, branchTz, { includeYear: true, includeSeconds: true })}
              </Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>GPS Coordinates:</Text>
              <Text style={styles.detailValue}>
                {Number(alert.lat).toFixed(6)}, {Number(alert.lng).toFixed(6)}
              </Text>
            </View>

            {/* Weak GPS indicator */}
            {alert.is_last_known && (
              <View style={styles.weakGpsBadge}>
                <MaterialCommunityIcons name="map-marker-alert" size={16} color="#d97706" />
                <Text style={styles.weakGpsText}>
                  Weak GPS signal — transmitted last known location (±{alert.accuracy_m ? Math.round(alert.accuracy_m) : 50}m)
                </Text>
              </View>
            )}
          </View>

          {/* ─── ACTION BUTTONS (Large & High Contrast) ────────────────────── */}
          <View style={styles.actionButtonGroup}>
            {/* 1. CALL CONTROL ROOM BUTTON (Always available, number from server) */}
            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.callButton}
              onPress={handleCallControlRoom}
            >
              <MaterialCommunityIcons name="phone-in-talk" size={24} color="#ffffff" />
              <View>
                <Text style={styles.callButtonText}>Call Control Room</Text>
                <Text style={styles.callButtonSub}>{controlRoomPhone || '+44 800 002 9494'}</Text>
              </View>
            </TouchableOpacity>

            {/* 2. I'M SAFE NOW / FALSE ALARM BUTTON */}
            {!isResolved && (
              <TouchableOpacity
                activeOpacity={0.85}
                style={styles.safeButton}
                onPress={() => setSafetyDialogVisible(true)}
                disabled={isUpdatingSafety}
              >
                {isUpdatingSafety ? (
                  <ActivityIndicator size="small" color="#111111" />
                ) : (
                  <>
                    <MaterialCommunityIcons name="shield-check" size={22} color="#111111" />
                    <Text style={styles.safeButtonText}>I'm Safe Now / False Alarm</Text>
                  </>
                )}
              </TouchableOpacity>
            )}

            {/* 3. MINIMIZE OR CLOSE BUTTON */}
            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.minimizeButton}
              onPress={async () => {
                if (isResolved) {
                  await sosStorage.clearActiveAlert();
                }
                onDismiss();
              }}
            >
              <Text style={styles.minimizeButtonText}>
                {isResolved ? 'Close & Return to Home' : 'Minimise (Keep Active in Background)'}
              </Text>
            </TouchableOpacity>

            {/* 4. DISCARD OFFLINE ALERT (Only when unsent / offline) */}
            {isNotSent && (
              <TouchableOpacity
                activeOpacity={0.85}
                style={[styles.minimizeButton, { backgroundColor: '#fee2e2', marginTop: 10 }]}
                onPress={async () => {
                  await sosStorage.clearActiveAlert();
                  await sosStorage.clearPendingOfflineSos();
                  onDismiss();
                }}
              >
                <Text style={[styles.minimizeButtonText, { color: '#dc2626' }]}>
                  Discard Unsent Alert
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>

        {/* ─── SAFETY UPDATE MODAL SHEET ───────────────────────────────────── */}
        {safetyDialogVisible && (
          <View style={styles.safetyOverlay}>
            <View style={styles.safetySheet}>
              <Text style={styles.safetySheetTitle}>Report Safety Status</Text>
              <Text style={styles.safetySheetDesc}>
                Notify operations room of your safety status. An operations manager must still formally close the incident.
              </Text>

              <TouchableOpacity
                style={styles.safetyOptionButton}
                onPress={() => handleSendGuardSafetyUpdate('safe')}
              >
                <MaterialCommunityIcons name="checkbox-marked-circle" size={22} color="#059669" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.safetyOptionTitle}>I'm Safe Now</Text>
                  <Text style={styles.safetyOptionSub}>Situation resolved, guard and site are secure</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.safetyOptionButton}
                onPress={() => handleSendGuardSafetyUpdate('false_alarm')}
              >
                <MaterialCommunityIcons name="alert-circle-outline" size={22} color="#d97706" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.safetyOptionTitle}>False Alarm</Text>
                  <Text style={styles.safetyOptionSub}>Accidental panic button activation, no danger</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cancelSafetyButton}
                onPress={() => setSafetyDialogVisible(false)}
              >
                <Text style={styles.cancelSafetyText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  headerBanner: {
    backgroundColor: '#eb0505',
    paddingTop: Platform.OS === 'ios' ? 54 : 36,
    paddingBottom: 24,
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  headerIconBubble: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#ffffff',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.92)',
    textAlign: 'center',
    marginTop: 4,
    fontWeight: '500',
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  statusCard: {
    borderRadius: 16,
    padding: 20,
    backgroundColor: '#f5f6f8',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginBottom: 16,
  },
  statusCardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#111111',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 16,
  },
  stepRow: {
    flexDirection: 'row',
    gap: 14,
    paddingBottom: 16,
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  stepDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  stepDotSuccess: {
    backgroundColor: '#059669',
  },
  stepDotWarning: {
    backgroundColor: '#d97706',
  },
  stepDotSending: {
    backgroundColor: '#eb0505',
  },
  stepDotPending: {
    backgroundColor: '#e5e7eb',
  },
  stepTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111111',
  },
  stepDesc: {
    fontSize: 12,
    color: '#52525b',
    marginTop: 2,
    lineHeight: 17,
  },
  offlineNoticeBox: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(217, 119, 6, 0.35)',
    marginBottom: 16,
    alignItems: 'center',
  },
  offlineNoticeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#d97706',
  },
  offlineNoticeDesc: {
    fontSize: 12,
    color: '#52525b',
    marginTop: 2,
    lineHeight: 16,
  },
  guardNoteBox: {
    flexDirection: 'row',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#fef3c7',
    borderWidth: 1,
    borderColor: '#f59e0b',
    marginBottom: 16,
    alignItems: 'center',
  },
  guardNoteTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#b45309',
  },
  guardNoteText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111111',
    marginTop: 2,
  },
  guardNoteSub: {
    fontSize: 11,
    color: '#78350f',
    marginTop: 2,
  },
  detailsCard: {
    borderRadius: 16,
    padding: 18,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    marginBottom: 20,
    gap: 10,
  },
  detailsCardTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#111111',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  detailLabel: {
    fontSize: 12,
    color: '#71717a',
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#111111',
    textAlign: 'right',
  },
  weakGpsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
    padding: 8,
    backgroundColor: 'rgba(217, 119, 6, 0.1)',
    borderRadius: 8,
  },
  weakGpsText: {
    fontSize: 11,
    color: '#d97706',
    fontWeight: '600',
    flex: 1,
  },
  actionButtonGroup: {
    gap: 12,
  },
  callButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: '#111111',
    paddingVertical: 18,
    paddingHorizontal: 20,
    borderRadius: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 3,
  },
  callButtonText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#ffffff',
  },
  callButtonSub: {
    fontSize: 11,
    color: '#d1d5db',
    fontWeight: '500',
  },
  safeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#d1d5db',
    paddingVertical: 16,
    borderRadius: 14,
  },
  safeButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111111',
  },
  minimizeButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  minimizeButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#71717a',
  },
  safetyOverlay: {
    position: 'absolute',
    inset: 0,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  safetySheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    gap: 14,
  },
  safetySheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#111111',
  },
  safetySheetDesc: {
    fontSize: 13,
    color: '#52525b',
    lineHeight: 18,
    marginBottom: 6,
  },
  safetyOptionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#f5f6f8',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  safetyOptionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111111',
  },
  safetyOptionSub: {
    fontSize: 12,
    color: '#71717a',
    marginTop: 2,
  },
  cancelSafetyButton: {
    alignItems: 'center',
    paddingVertical: 14,
    marginTop: 4,
  },
  cancelSafetyText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#71717a',
  },
});
