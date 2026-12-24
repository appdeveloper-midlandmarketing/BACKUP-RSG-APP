import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Pressable,
  ActivityIndicator,
  Linking,
  Vibration,
  Platform,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { theme } from '../../theme';
import { api } from '../../services/api';
import { offlineDb } from '../../services/database';
import { generateRequestId } from '../../utils/uuid';
import { SosMobileAlert, PendingOfflineSos } from './types';
import { sosMobileApi } from './api';
import { sosStorage } from './storage';
import { SosFullScreenModal } from './SosFullScreenModal';
import {
  addDaysPlain,
  getDayOfWeekPlain,
  getLocalPartsInZone,
  resolveBranchTimeZone,
} from '../../utils/timezone';

const isRotaItemActiveOnDate = (r: any, dateStr: string, dow: number): boolean => {
  const start = String(r.start_date || '').slice(0, 10);
  const end = r.end_date ? String(r.end_date).slice(0, 10) : null;
  if (!start || (end && end < start)) return false;
  if (start > dateStr || (end && end < dateStr)) return false;
  const isExcluded = Boolean(Array.isArray(r.excluded_dates) && r.excluded_dates.includes(dateStr));
  if (isExcluded) return false;
  const dowMatches =
    !r.days_of_week ||
    !Array.isArray(r.days_of_week) ||
    r.days_of_week.length === 0 ||
    r.days_of_week.includes(dow);
  return dowMatches;
};

const pickCurrentShiftFromRota = (rota: any[] | null | undefined): any | null => {
  if (!Array.isArray(rota) || rota.length === 0) return null;
  const now = new Date();

  const parseMin = (t?: string): number => {
    if (!t) return 0;
    const [h, m] = t.split(':').map(Number);
    return Number.isNaN(h) || Number.isNaN(m) ? 0 : h * 60 + m;
  };

  // Prefer a shift currently in progress in its branch's IANA timezone (including overnight shift started yesterday)
  for (const r of rota) {
    const shift = r?.shift;
    if (!shift) continue;
    const tz = resolveBranchTimeZone(r, shift);
    const parts = getLocalPartsInZone(now, tz);
    const todayStr = parts.date;
    const todayDow = parts.weekday;
    const yesterdayStr = addDaysPlain(todayStr, -1);
    const yesterdayDow = getDayOfWeekPlain(yesterdayStr);
    const nowMinutes = parts.minutesSinceMidnight;

    const startMin = parseMin(shift.start_time);
    const endMin = parseMin(shift.end_time);
    const isOvernight = endMin < startMin;
    const activeToday = isRotaItemActiveOnDate(r, todayStr, todayDow);
    const activeYesterday = isRotaItemActiveOnDate(r, yesterdayStr, yesterdayDow);

    const inProgress = isOvernight
      ? (activeToday && nowMinutes >= startMin) || (activeYesterday && nowMinutes < endMin)
      : activeToday && nowMinutes >= startMin && nowMinutes < endMin;

    if (inProgress) return shift;
  }

  // Otherwise pick a shift scheduled for today in its branch's IANA timezone
  const todayItem = rota.find((r) => {
    if (!r?.shift) return false;
    const tz = resolveBranchTimeZone(r, r.shift);
    const parts = getLocalPartsInZone(now, tz);
    return isRotaItemActiveOnDate(r, parts.date, parts.weekday);
  });
  return todayItem?.shift || null;
};

interface SosTriggerModalProps {
  visible: boolean;
  onClose: () => void;
  activeShift?: any;
}

export const SosTriggerModal: React.FC<SosTriggerModalProps> = ({
  visible,
  onClose,
  activeShift,
}) => {
  const [activeAlert, setActiveAlert] = useState<SosMobileAlert | null>(null);
  const [fullModalVisible, setFullModalVisible] = useState(false);
  const [isTriggering, setIsTriggering] = useState(false);
  const [controlRoomPhone, setControlRoomPhone] = useState('+44 800 002 9494');
  const [emergencyNumber, setEmergencyNumber] = useState('999');
  const [resolvedShift, setResolvedShift] = useState<any>(null);
  const [configBranchName, setConfigBranchName] = useState<string | undefined>(undefined);

  const resolveCurrentShift = useCallback(async (): Promise<any | null> => {
    if (activeShift) return activeShift;

    try {
      let activeAtt: any = null;
      try {
        activeAtt = await api.getCurrentAttendance();
      } catch {
        activeAtt = await offlineDb.getCache<any>('active_attendance');
      }
      if (
        activeAtt &&
        (activeAtt.status === 'checked_in' || activeAtt.status === 'in_progress') &&
        activeAtt.shift
      ) {
        return activeAtt.shift;
      }

      let rota: any[] | null = null;
      try {
        rota = await api.getMyRota();
      } catch {
        rota = await offlineDb.getCache<any[]>('my_rota');
      }
      return pickCurrentShiftFromRota(rota);
    } catch {
      return null;
    }
  }, [activeShift]);

  // Load active alert, resolved shift, and config on open
  useEffect(() => {
    if (!visible) return;

    let isMounted = true;
    sosStorage.getActiveAlert().then((saved) => {
      if (isMounted && saved) {
        setActiveAlert(saved);
        if (saved.status !== 'resolved') {
          // If there's already an active emergency, open the full console immediately
          setFullModalVisible(true);
        }
      }
    });

    resolveCurrentShift().then((shift) => {
      if (isMounted) {
        setResolvedShift(shift);
      }
    });

    sosMobileApi.getConfig().then((cfg) => {
      if (isMounted && cfg) {
        if (cfg.control_room_phone) {
          setControlRoomPhone(cfg.control_room_phone);
          sosStorage.saveControlRoomPhone(cfg.control_room_phone);
        }
        if (cfg.emergency_services_number) {
          setEmergencyNumber(cfg.emergency_services_number);
        }
        if (cfg.branch_name) {
          setConfigBranchName(cfg.branch_name);
        }
      }
    });

    return () => {
      isMounted = false;
    };
  }, [visible, resolveCurrentShift]);

  const handleCall = async (phone: string, label: string) => {
    const cleanPhone = phone.replace(/\s+/g, '');
    const telUrl = `tel:${cleanPhone}`;
    try {
      const can = await Linking.canOpenURL(telUrl);
      if (can) {
        await Linking.openURL(telUrl);
      } else {
        AppAlert.alert(label, `Direct dial unavailable. Please call: ${phone}`);
      }
    } catch {
      AppAlert.alert(label, `Please call: ${phone}`);
    }
  };

  const handleTriggerEmergency = async () => {
    if (isTriggering) return;
    setIsTriggering(true);

    try {
      Vibration.vibrate(Platform.OS === 'android' ? 500 : [0, 500]);
    } catch {
      // Ignore vibration errors
    }

    const requestId = generateRequestId();
    const deviceTime = new Date().toISOString();

    const effectiveShift = activeShift || resolvedShift || (await resolveCurrentShift());

    let lat = 51.5074;
    let lng = -0.1278;
    let accuracy_m: number | null = null;
    let isLastKnown = false;

    try {
      let position: Location.LocationObject | null = null;
      try {
        position = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
        ]);
      } catch {
        position = null;
      }

      if (!position) {
        try {
          position = await Location.getLastKnownPositionAsync();
          if (position) {
            isLastKnown = true;
          }
        } catch {
          position = null;
        }
      }

      if (position && position.coords) {
        lat = position.coords.latitude;
        lng = position.coords.longitude;
        accuracy_m = position.coords.accuracy ?? null;
        if (accuracy_m && accuracy_m > 150) {
          isLastKnown = true;
        }
      } else if (effectiveShift?.branch?.lat && effectiveShift?.branch?.lng) {
        lat = Number(effectiveShift.branch.lat);
        lng = Number(effectiveShift.branch.lng);
        isLastKnown = true;
      }
    } catch {
      isLastKnown = true;
      if (effectiveShift?.branch?.lat && effectiveShift?.branch?.lng) {
        lat = Number(effectiveShift.branch.lat);
        lng = Number(effectiveShift.branch.lng);
      }
    }

    const newAlert: SosMobileAlert = {
      requestId,
      status: 'sending',
      lat,
      lng,
      accuracy_m,
      is_last_known: isLastKnown,
      device_time: deviceTime,
      shift_id: effectiveShift?.id || null,
      shift_name: effectiveShift?.name || 'On-Duty Shift',
      branch_id: effectiveShift?.branch_id || effectiveShift?.branch?.id,
      branch_name: effectiveShift?.branch?.name || configBranchName || 'Current Site',
      created_at: deviceTime,
    };

    setActiveAlert(newAlert);
    await sosStorage.saveActiveAlert(newAlert);
    setIsTriggering(false);
    setFullModalVisible(true);

    // Send payload to backend
    const payload = {
      lat,
      lng,
      accuracy_m,
      device_time: deviceTime,
      shift_id: newAlert.shift_id,
      branch_id: newAlert.branch_id,
      note: 'Emergency SOS panic alert triggered from navigation bar',
      request_id: requestId,
    };

    try {
      const res = await sosMobileApi.triggerSos(payload);
      if (res?.alert) {
        const confirmedAlert: SosMobileAlert = {
          ...newAlert,
          id: res.alert.id,
          status: 'sent',
          server_time: res.alert.server_time,
          shift_id: res.alert.shift_id ?? newAlert.shift_id,
          shift_name: res.alert.shift_name || newAlert.shift_name,
          branch_id: res.alert.branch_id || newAlert.branch_id,
          branch_name: res.alert.branch_name || newAlert.branch_name,
        };
        setActiveAlert(confirmedAlert);
        await sosStorage.saveActiveAlert(confirmedAlert);
      }
    } catch {
      // Offline fallback: save for retry
      const offlineAlert: SosMobileAlert = {
        ...newAlert,
        status: 'not_sent',
      };
      setActiveAlert(offlineAlert);
      await sosStorage.saveActiveAlert(offlineAlert);

      const pendingItem: PendingOfflineSos = {
        requestId,
        payload,
        attemptCount: 1,
        createdAt: deviceTime,
      };
      await sosStorage.savePendingOfflineSos(pendingItem);
    }
  };

  return (
    <>
      <Modal
        visible={visible && !fullModalVisible}
        transparent
        animationType="fade"
        onRequestClose={onClose}
      >
        <Pressable style={styles.backdrop} onPress={onClose}>
          <Pressable style={styles.sheetContainer} onPress={(e) => e.stopPropagation()}>
            {/* Header bar */}
            <View style={styles.topHandle} />

            <View style={styles.headerRow}>
              <View style={styles.headerTitleGroup}>
                <View style={styles.alertIconBadge}>
                  <MaterialCommunityIcons name="alarm-light" size={24} color="#ffffff" />
                </View>
                <View>
                  <Text style={styles.title}>Emergency SOS</Text>
                  <Text style={styles.subtitle}>Distress & Security Alert</Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={onClose}
                style={styles.closeButton}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <MaterialCommunityIcons name="close" size={20} color={theme.colors.textMuted} />
              </TouchableOpacity>
            </View>

            {/* In-progress banner if active */}
            {activeAlert && activeAlert.status !== 'resolved' ? (
              <View style={styles.activeBanner}>
                <MaterialCommunityIcons name="alert-decagram" size={22} color={theme.colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.activeBannerTitle}>Active Emergency In Progress</Text>
                  <Text style={styles.activeBannerText}>
                    Status: {activeAlert.status === 'acknowledged' ? 'Acknowledged' : 'Distress Sent'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.activeBannerBtn}
                  onPress={() => setFullModalVisible(true)}
                >
                  <Text style={styles.activeBannerBtnText}>View</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Description */}
            <Text style={styles.description}>
              Triggering SOS alerts Control Room and Duty Managers with your live GPS location.
            </Text>

            {/* Big Trigger Button */}
            <TouchableOpacity
              style={[styles.triggerButton, isTriggering && styles.triggerButtonDisabled]}
              onPress={handleTriggerEmergency}
              disabled={isTriggering}
              activeOpacity={0.88}
              accessibilityRole="button"
              accessibilityLabel="Trigger SOS Now"
            >
              {isTriggering ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <MaterialCommunityIcons name="alarm-light" size={26} color="#ffffff" />
                  <Text style={styles.triggerButtonText}>TRIGGER EMERGENCY SOS</Text>
                </>
              )}
            </TouchableOpacity>

            {/* Quick Emergency Phone Actions */}
            <View style={styles.phoneSection}>
              <TouchableOpacity
                style={styles.phoneButton}
                onPress={() => handleCall(controlRoomPhone, 'Control Room')}
                accessibilityRole="button"
                accessibilityLabel="Call Control Room"
              >
                <MaterialCommunityIcons name="phone" size={18} color={theme.colors.text} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.phoneButtonTitle}>Call Control Room</Text>
                  <Text style={styles.phoneButtonSubtitle}>{controlRoomPhone}</Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={theme.colors.textMuted} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.phoneButton}
                onPress={() => handleCall(emergencyNumber, 'Emergency Services')}
                accessibilityRole="button"
                accessibilityLabel="Call Emergency Services"
              >
                <MaterialCommunityIcons name="police-badge" size={18} color={theme.colors.danger} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.phoneButtonTitle, { color: theme.colors.danger }]}>
                    Call Emergency Services ({emergencyNumber})
                  </Text>
                  <Text style={styles.phoneButtonSubtitle}>Police / Ambulance / Fire</Text>
                </View>
                <MaterialCommunityIcons name="chevron-right" size={20} color={theme.colors.textMuted} />
              </TouchableOpacity>
            </View>

            {/* Cancel Button */}
            <TouchableOpacity style={styles.cancelButton} onPress={onClose}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Full-Screen Alert Console */}
      <SosFullScreenModal
        visible={fullModalVisible}
        alert={activeAlert}
        onDismiss={() => {
          setFullModalVisible(false);
          onClose();
        }}
        onAlertUpdated={(updated) => setActiveAlert(updated)}
        controlRoomPhone={controlRoomPhone}
      />
    </>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    paddingTop: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  topHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: theme.colors.border,
    alignSelf: 'center',
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  alertIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: theme.colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: theme.colors.text,
  },
  subtitle: {
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: 1,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: theme.colors.surfaceHighlight || '#4a4a4a',
    justifyContent: 'center',
    alignItems: 'center',
  },
  activeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2b1b1b',
    borderWidth: 1,
    borderColor: theme.colors.primary,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    gap: 10,
  },
  activeBannerTitle: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  activeBannerText: {
    color: theme.colors.textMuted,
    fontSize: 11,
    marginTop: 1,
  },
  activeBannerBtn: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  activeBannerBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  description: {
    fontSize: 13,
    color: theme.colors.textMuted,
    lineHeight: 18,
    marginBottom: 20,
  },
  triggerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.primary,
    borderRadius: 14,
    paddingVertical: 16,
    gap: 10,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 8,
    marginBottom: 16,
  },
  triggerButtonDisabled: {
    opacity: 0.6,
  },
  triggerButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  phoneSection: {
    gap: 10,
    marginBottom: 14,
  },
  phoneButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  phoneButtonTitle: {
    color: theme.colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  phoneButtonSubtitle: {
    color: theme.colors.textMuted,
    fontSize: 11,
    marginTop: 1,
  },
  cancelButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  cancelButtonText: {
    color: theme.colors.textMuted,
    fontSize: 14,
    fontWeight: '600',
  },
});
