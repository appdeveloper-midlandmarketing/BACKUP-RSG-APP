import React, { useState, useEffect } from 'react';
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
import type { OccurrenceHandoverTemplate } from './types';
import { occurrenceBookApi } from './api';
import { occurrenceSyncManager } from './syncManager';

interface CreateHandoverModalProps {
  visible: boolean;
  onClose: () => void;
  branchId: string;
  shiftId?: string | null;
  checklistTemplates: OccurrenceHandoverTemplate[];
  onSuccess: () => void;
}

export const CreateHandoverModal: React.FC<CreateHandoverModalProps> = ({
  visible,
  onClose,
  branchId,
  shiftId,
  checklistTemplates,
  onSuccess,
}) => {
  const [notes, setNotes] = useState('');
  const [checklist, setChecklist] = useState<
    Array<{ id: string; title: string; completed: boolean; notes: string }>
  >([]);
  const [outstandingActions, setOutstandingActions] = useState<
    Array<{ id: string; description: string; priority: 'low' | 'medium' | 'high' }>
  >([]);
  const [actionDesc, setActionDesc] = useState('');
  const [actionPriority, setActionPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setNotes('');
      setActionDesc('');
      setActionPriority('medium');
      setErrorMessage(null);
      setIsSubmitting(false);

      if (checklistTemplates.length > 0) {
        setChecklist(
          checklistTemplates
            .filter((t) => t.is_active)
            .map((t) => ({
              id: t.id,
              title: t.title,
              completed: false,
              notes: '',
            }))
        );
      } else {
        setChecklist([
          { id: '1', title: 'Master Keys, Access Cards & Site FOBs Handed Over', completed: false, notes: '' },
          { id: '2', title: 'Radios, Bodycams & Patrol Scanners Operational', completed: false, notes: '' },
          { id: '3', title: 'Fire Alarm Panel & Intruder Panels Inspected', completed: false, notes: '' },
          { id: '4', title: 'Perimeter Doors, Gates & Windows Locked', completed: false, notes: '' },
          { id: '5', title: 'Occurrence Log & Incident Reports Briefed', completed: false, notes: '' },
        ]);
      }
      setOutstandingActions([]);
    }
  }, [visible, checklistTemplates]);

  const toggleChecklistItem = (index: number) => {
    setChecklist((prev) =>
      prev.map((item, i) => (i === index ? { ...item, completed: !item.completed } : item))
    );
  };

  const addOutstandingAction = () => {
    if (!actionDesc.trim()) return;
    setOutstandingActions((prev) => [
      ...prev,
      {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        description: actionDesc.trim(),
        priority: actionPriority,
      },
    ]);
    setActionDesc('');
  };

  const removeAction = (id: string) => {
    setOutstandingActions((prev) => prev.filter((a) => a.id !== id));
  };

  const handleSubmit = async () => {
    if (!branchId) {
      setErrorMessage('Branch ID is required.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    const requestId = `req-ob-ho-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const payload = {
      branch_id: branchId,
      shift_id: shiftId || undefined,
      notes: notes.trim() || undefined,
      ack_deadline_minutes: 60,
      request_id: requestId,
      checklist: checklist.map((c) => ({
        title: c.title,
        completed: c.completed,
        notes: c.notes || undefined,
      })),
      outstanding_actions: outstandingActions.map((a) => ({
        description: a.description,
        priority: a.priority,
        status: 'open' as const,
      })),
    };

    try {
      await occurrenceBookApi.createHandover(payload);
      AppAlert.alert('Success', 'Shift handover briefing submitted for incoming officer.');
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
        await occurrenceSyncManager.queueHandover(branchId, payload, requestId);
        AppAlert.alert(
          'Offline Mode: Handover Queued',
          'Offline. Shift handover saved as Pending upload and will sync when online.',
          [{ text: 'OK', onPress: () => { onSuccess(); onClose(); } }]
        );
      } else {
        const serverMsg =
          err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to submit shift handover briefing.';
        setErrorMessage(serverMsg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheetContainer}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>Initiate Shift Handover</Text>
              <Text style={styles.modalSubtitle}>Officer Handover Briefing & Site Checklist</Text>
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

            {/* Shift Checklist */}
            <Text style={styles.sectionHeading}>Mandatory Handover Checklist</Text>
            <View style={styles.checklistContainer}>
              {checklist.map((item, index) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.checkItem}
                  onPress={() => toggleChecklistItem(index)}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons
                    name={item.completed ? 'checkbox-marked' : 'checkbox-blank-outline'}
                    size={22}
                    color={item.completed ? theme.colors.success : theme.colors.textMuted}
                  />
                  <Text
                    style={[
                      styles.checkTitle,
                      item.completed && styles.checkTitleCompleted,
                    ]}
                  >
                    {item.title}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Outstanding Tasks / Actions */}
            <Text style={[styles.sectionHeading, { marginTop: 18 }]}>Outstanding Tasks & Follow-ups</Text>
            {outstandingActions.map((act) => (
              <View key={act.id} style={styles.actionItem}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.actionText}>{act.description}</Text>
                  <Text
                    style={[
                      styles.actionPriority,
                      act.priority === 'high' && { color: theme.colors.danger },
                      act.priority === 'medium' && { color: theme.colors.warning },
                    ]}
                  >
                    Priority: {act.priority.toUpperCase()}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => removeAction(act.id)} style={{ padding: 4 }}>
                  <MaterialCommunityIcons name="trash-can-outline" size={20} color={theme.colors.danger} />
                </TouchableOpacity>
              </View>
            ))}

            <View style={styles.addActionBox}>
              <TextInput
                style={styles.actionInput}
                placeholder="e.g. Contractor pass #29 still active in Zone B"
                placeholderTextColor={theme.colors.textDim}
                value={actionDesc}
                onChangeText={setActionDesc}
              />
              <View style={styles.priorityRow}>
                {(['low', 'medium', 'high'] as const).map((p) => (
                  <TouchableOpacity
                    key={p}
                    style={[
                      styles.priorityPill,
                      actionPriority === p && styles.priorityPillActive,
                    ]}
                    onPress={() => setActionPriority(p)}
                  >
                    <Text
                      style={[
                        styles.priorityPillText,
                        actionPriority === p && styles.priorityPillTextActive,
                      ]}
                    >
                      {p.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  style={[styles.addBtn, !actionDesc.trim() && { opacity: 0.5 }]}
                  onPress={addOutstandingAction}
                  disabled={!actionDesc.trim()}
                >
                  <MaterialCommunityIcons name="plus" size={18} color="#fff" />
                  <Text style={styles.addBtnText}>Add</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Handover Briefing Notes */}
            <View style={styles.fieldGroup}>
              <Text style={styles.sectionHeading}>Briefing Notes for Incoming Officer</Text>
              <TextInput
                style={styles.notesInput}
                multiline
                numberOfLines={4}
                placeholder="Special client instructions, equipment statuses, pending visitor arrivals..."
                placeholderTextColor={theme.colors.textDim}
                value={notes}
                onChangeText={setNotes}
                textAlignVertical="top"
              />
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
              title={isSubmitting ? 'Submitting...' : 'Submit Handover'}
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
  sectionHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 8,
  },
  checklistContainer: {
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 8,
  },
  checkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  checkTitle: {
    fontSize: 13,
    color: theme.colors.text,
    marginLeft: 10,
    flex: 1,
  },
  checkTitleCompleted: {
    color: theme.colors.textMuted,
    textDecorationLine: 'line-through',
  },
  actionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.backgroundDarker,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  actionText: {
    fontSize: 13,
    color: theme.colors.text,
  },
  actionPriority: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  addActionBox: {
    backgroundColor: theme.colors.backgroundDarker,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 16,
  },
  actionInput: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 6,
    padding: 10,
    fontSize: 13,
    color: theme.colors.text,
    marginBottom: 8,
  },
  priorityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  priorityPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  priorityPillActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  priorityPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textMuted,
  },
  priorityPillTextActive: {
    color: '#fff',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 'auto',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    gap: 4,
  },
  addBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  fieldGroup: {
    marginTop: 8,
  },
  notesInput: {
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: theme.colors.text,
    minHeight: 90,
  },
  modalFooter: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
});
