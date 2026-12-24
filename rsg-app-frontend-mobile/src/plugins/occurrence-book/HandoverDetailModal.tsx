import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  TextInput,
  TouchableOpacity,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import type { OccurrenceHandover } from './types';
import { occurrenceBookApi } from './api';
import { useAuth } from '../../context/AuthContext';
import { formatDateTimeInZone, resolveBranchTimeZone } from '../../utils/timezone';

interface HandoverDetailModalProps {
  visible: boolean;
  onClose: () => void;
  handover: OccurrenceHandover | null;
  branchTimeZone?: string | null;
  onSuccess: () => void;
}

export const HandoverDetailModal: React.FC<HandoverDetailModalProps> = ({
  visible,
  onClose,
  handover,
  branchTimeZone,
  onSuccess,
}) => {
  const { user } = useAuth();
  const [ackNotes, setAckNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!handover) return null;

  const isPending = handover.status === 'pending' || handover.status === 'overdue';
  const handoverTz = resolveBranchTimeZone(handover, branchTimeZone, user?.branch);

  const handleAcknowledge = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const requestId = `req-ob-ack-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      await occurrenceBookApi.acknowledgeHandover(handover.id, ackNotes.trim() || undefined, requestId);
      AppAlert.alert('Handover Acknowledged', 'You have confirmed receipt of the shift handover and site equipment.');
      onSuccess();
      onClose();
    } catch (err: any) {
      const serverMsg =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Failed to acknowledge shift handover.';
      setErrorMessage(serverMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusVariant = (status: string) => {
    switch (status) {
      case 'acknowledged':
        return 'success';
      case 'overdue':
        return 'danger';
      case 'pending':
      default:
        return 'warning';
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheetContainer}>
          <View style={styles.modalHeader}>
            <View>
              <View style={styles.titleRow}>
                <Text style={styles.modalTitle}>{handover.handover_number}</Text>
                <Badge
                  label={handover.status.toUpperCase()}
                  variant={getStatusVariant(handover.status)}
                  style={{ marginLeft: 8 }}
                />
              </View>
              <Text style={styles.modalSubtitle}>
                {handover.branch_name || 'Site Location'} • {formatDateTimeInZone(handover.created_at, handoverTz, { includeYear: true })}
              </Text>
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

            {/* Officer Information Card */}
            <View style={styles.metaCard}>
              <View style={styles.metaRow}>
                <View style={styles.metaCol}>
                  <Text style={styles.metaLabel}>Offgoing Officer</Text>
                  <Text style={styles.metaValue}>{handover.offgoing_guard_name || 'Officer'}</Text>
                </View>
                <View style={styles.metaCol}>
                  <Text style={styles.metaLabel}>Incoming Officer</Text>
                  <Text style={styles.metaValue}>{handover.incoming_guard_name || 'Pending Handover'}</Text>
                </View>
              </View>
              {handover.acknowledged_at && (
                <View style={[styles.metaRow, { marginTop: 10 }]}>
                  <View style={styles.metaCol}>
                    <Text style={styles.metaLabel}>Acknowledged Time</Text>
                    <Text style={styles.metaValue}>
                      {formatDateTimeInZone(handover.acknowledged_at, handoverTz, { includeYear: true })}
                    </Text>
                  </View>
                </View>
              )}
            </View>

            {/* General Handover Notes */}
            {handover.notes ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Offgoing Officer Briefing Notes</Text>
                <View style={styles.narrativeBox}>
                  <Text style={styles.narrativeText}>{handover.notes}</Text>
                </View>
              </View>
            ) : null}

            {/* Checklist */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                Verified Equipment & Site Checklist ({handover.checklist?.length || 0})
              </Text>
              <View style={styles.checklistCard}>
                {handover.checklist?.map((item, idx) => (
                  <View key={item.id || idx} style={styles.checkItemRow}>
                    <MaterialCommunityIcons
                      name={item.completed ? 'check-circle' : 'close-circle'}
                      size={20}
                      color={item.completed ? theme.colors.success : theme.colors.danger}
                    />
                    <Text style={styles.checkItemText}>{item.title}</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Outstanding Tasks */}
            {handover.outstanding_actions && handover.outstanding_actions.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>
                  Outstanding Action Items ({handover.outstanding_actions.length})
                </Text>
                {handover.outstanding_actions.map((act, idx) => (
                  <View key={act.id || idx} style={styles.actionCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.actionTitle}>{act.description}</Text>
                      <Text
                        style={[
                          styles.actionPriority,
                          act.priority === 'high' && { color: theme.colors.danger },
                          act.priority === 'medium' && { color: theme.colors.warning },
                        ]}
                      >
                        Priority: {act.priority.toUpperCase()} • Status: {act.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* Acknowledgment Section if Pending */}
            {isPending && (
              <View style={styles.ackSection}>
                <Text style={styles.sectionTitle}>Incoming Officer Acknowledgement</Text>
                <TextInput
                  style={styles.ackInput}
                  placeholder="Optional confirmation note (e.g. Verified keys and radios in order)"
                  placeholderTextColor={theme.colors.textDim}
                  value={ackNotes}
                  onChangeText={setAckNotes}
                />
              </View>
            )}

            {handover.acknowledgment_notes ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Incoming Officer Note</Text>
                <View style={styles.narrativeBox}>
                  <Text style={styles.narrativeText}>{handover.acknowledgment_notes}</Text>
                </View>
              </View>
            ) : null}
          </ScrollView>

          {/* Footer Actions */}
          <View style={styles.modalFooter}>
            <Button
              title="Close"
              variant="outline"
              onPress={onClose}
              disabled={isSubmitting}
              style={{ flex: 1, marginRight: 8 }}
            />
            {isPending && (
              <Button
                title={isSubmitting ? 'Confirming...' : 'Acknowledge Handover'}
                variant="primary"
                onPress={handleAcknowledge}
                disabled={isSubmitting}
                isLoading={isSubmitting}
                style={{ flex: 1.8 }}
              />
            )}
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
    padding: 12,
  },
  narrativeText: {
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.text,
  },
  checklistCard: {
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 10,
  },
  checkItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    gap: 10,
  },
  checkItemText: {
    fontSize: 13,
    color: theme.colors.text,
    flex: 1,
  },
  actionCard: {
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 10,
    marginBottom: 8,
  },
  actionTitle: {
    fontSize: 13,
    color: theme.colors.text,
  },
  actionPriority: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 3,
  },
  ackSection: {
    marginTop: 10,
    marginBottom: 16,
  },
  ackInput: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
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
