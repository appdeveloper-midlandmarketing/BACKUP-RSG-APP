import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { incidentsApi } from './api';
import type { MobileIncident, IncidentStatus, IncidentSeverity, LocalAttachment } from './types';
import { useAuth } from '../../context/AuthContext';
import { formatDateTimeInZone, resolveBranchTimeZone } from '../../utils/timezone';

interface IncidentDetailScreenProps {
  navigation: any;
  route: {
    params: {
      incidentId: string;
      localData?: MobileIncident;
    };
  };
}

export const IncidentDetailScreen: React.FC<IncidentDetailScreenProps> = ({ navigation, route }) => {
  const { user } = useAuth();
  const { incidentId, localData } = route.params;
  const [incident, setIncident] = useState<MobileIncident | null>(localData || null);
  const [isLoading, setIsLoading] = useState(!localData);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const fetched = await incidentsApi.fetchIncidentById(incidentId);
        if (mounted && fetched) {
          setIncident(fetched);
        }
      } catch {
        // Fallback to local data
      } finally {
        if (mounted) setIsLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [incidentId]);

  const getStatusChip = (status: IncidentStatus) => {
    switch (status) {
      case 'draft':
        return (
          <View style={[styles.chipBase, styles.chipDraft]}>
            <MaterialCommunityIcons name="file-document-edit-outline" size={13} color={theme.colors.textMuted} />
            <Text style={styles.chipDraftText}>Draft</Text>
          </View>
        );
      case 'submitted':
        return (
          <View style={[styles.chipBase, styles.chipSubmitted]}>
            <MaterialCommunityIcons name="clock-outline" size={13} color="#d97706" />
            <Text style={styles.chipSubmittedText}>Submitted (Pending Review)</Text>
          </View>
        );
      case 'reviewed':
        return (
          <View style={[styles.chipBase, styles.chipReviewed]}>
            <MaterialCommunityIcons name="check-circle-outline" size={13} color="#2563eb" />
            <Text style={styles.chipReviewedText}>Reviewed by Manager</Text>
          </View>
        );
      case 'approved':
        return (
          <View style={[styles.chipBase, styles.chipApproved]}>
            <MaterialCommunityIcons name="shield-check-outline" size={13} color="#059669" />
            <Text style={styles.chipApprovedText}>Approved & Signed Off</Text>
          </View>
        );
      case 'closed':
        return (
          <View style={[styles.chipBase, styles.chipClosed]}>
            <MaterialCommunityIcons name="lock-outline" size={13} color={theme.colors.textDim} />
            <Text style={styles.chipClosedText}>Closed</Text>
          </View>
        );
    }
  };

  const getSeverityBadge = (severity: IncidentSeverity) => {
    const isCrit = severity === 'critical';
    return (
      <View style={[styles.severityBadge, isCrit && styles.severityCriticalBadge]}>
        <Text style={[styles.severityText, isCrit && styles.severityCriticalText]}>
          {severity.toUpperCase()} SEVERITY
        </Text>
      </View>
    );
  };

  if (isLoading && !incident) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <Header title="Incident Details" onPressBack={() => navigation.goBack()} />
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={styles.loadingText}>Loading incident report...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!incident) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <Header title="Incident Details" onPressBack={() => navigation.goBack()} />
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>Incident report not found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const attachments: LocalAttachment[] =
    incident.attachments ||
    (incident as any).incident_attachments ||
    [];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <Header
        title={incident.incident_number || 'Incident Report'}
        onPressBack={() => navigation.goBack()}
      />

      <ScrollView style={styles.container} contentContainerStyle={styles.contentContainer}>
        {/* Status & Severity Bar */}
        <View style={styles.statusRow}>
          {getStatusChip(incident.status)}
          {getSeverityBadge(incident.severity)}
        </View>

        {/* Title & Overview Card */}
        <Card style={styles.card}>
          <Text style={styles.incidentTitle}>{incident.title}</Text>

          <View style={styles.metaGrid}>
            <View style={styles.metaCell}>
              <Text style={styles.metaLabel}>Category</Text>
              <Text style={styles.metaVal}>{incident.category_name || 'General'}</Text>
            </View>

            <View style={styles.metaCell}>
              <Text style={styles.metaLabel}>Branch</Text>
              <Text style={styles.metaVal}>{incident.branch_name || 'Branch Site'}</Text>
            </View>

            <View style={styles.metaCell}>
              <Text style={styles.metaLabel}>Time of Event</Text>
              <Text style={styles.metaVal}>
                {formatDateTimeInZone(
                  incident.time_of_event,
                  resolveBranchTimeZone(incident, user?.branch),
                  { includeYear: true }
                )}
              </Text>
            </View>

            <View style={styles.metaCell}>
              <Text style={styles.metaLabel}>Location</Text>
              <Text style={styles.metaVal}>{incident.location_name}</Text>
            </View>
          </View>
        </Card>

        {/* Description Card */}
        <Card style={styles.card}>
          <Text style={styles.sectionHeading}>Description</Text>
          <Text style={styles.bodyText}>{incident.description}</Text>
        </Card>

        {/* Actions Taken Card */}
        <Card style={styles.card}>
          <Text style={styles.sectionHeading}>Actions Taken</Text>
          <Text style={styles.bodyText}>{incident.actions_taken}</Text>
        </Card>

        {/* Witnesses Card (if present) */}
        {incident.witnesses ? (
          <Card style={styles.card}>
            <Text style={styles.sectionHeading}>Witnesses</Text>
            <Text style={styles.bodyText}>{incident.witnesses}</Text>
          </Card>
        ) : null}

        {/* Photo & Video Evidence Gallery */}
        <Card style={styles.card}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>Evidence Attached</Text>
            <Text style={styles.evidenceCount}>{attachments.length} {attachments.length === 1 ? 'file' : 'files'}</Text>
          </View>

          {attachments.length === 0 ? (
            <Text style={styles.emptyEvidenceText}>No photos or videos attached.</Text>
          ) : (
            <View style={styles.photosGrid}>
              {attachments.map((file, idx) => {
                const uri = file.uri || (file as any).file_url;
                const isVideo = file.type?.startsWith('video') || file.name?.endsWith('.mp4');
                return (
                  <TouchableOpacity
                    key={file.id || idx}
                    activeOpacity={0.7}
                    onPress={() => {
                      if (!isVideo && uri) {
                        setSelectedPhoto(uri);
                      }
                    }}
                    style={styles.photoThumbWrapper}
                  >
                    {isVideo ? (
                      <View style={styles.videoThumb}>
                        <MaterialCommunityIcons name="video" size={32} color="#ffffff" />
                        <Text style={styles.videoLabel}>MP4 VIDEO</Text>
                      </View>
                    ) : (
                      <Image source={{ uri }} style={styles.photoThumb} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </Card>

        {/* Manager Sign-Off & Review Notes Card */}
        <Card style={styles.card}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>Manager Review & Notes</Text>
            <MaterialCommunityIcons name="shield-account" size={18} color={theme.colors.primary} />
          </View>

          {/* Reviewed Note */}
          <View style={styles.noteBlock}>
            <View style={styles.noteHeader}>
              <Text style={styles.noteStepTitle}>1. Review Step</Text>
              <Text style={styles.noteStatus}>
                {incident.reviewed_at ? 'Completed' : 'Pending'}
              </Text>
            </View>
            {incident.reviewed_by_name && (
              <Text style={styles.signerText}>Reviewed by: {incident.reviewed_by_name}</Text>
            )}
            {incident.review_notes ? (
              <Text style={styles.managerNoteContent}>"{incident.review_notes}"</Text>
            ) : (
              <Text style={styles.noNotePlaceholder}>No review comments logged yet.</Text>
            )}
          </View>

          {/* Approved Note */}
          <View style={styles.noteBlock}>
            <View style={styles.noteHeader}>
              <Text style={styles.noteStepTitle}>2. Approval Sign-Off</Text>
              <Text style={styles.noteStatus}>
                {incident.approved_at ? 'Approved' : 'Pending'}
              </Text>
            </View>
            {incident.approved_by_name && (
              <Text style={styles.signerText}>Approved by: {incident.approved_by_name}</Text>
            )}
            {incident.approval_notes ? (
              <Text style={styles.managerNoteContent}>"{incident.approval_notes}"</Text>
            ) : (
              <Text style={styles.noNotePlaceholder}>Awaiting managerial sign-off.</Text>
            )}
          </View>

          {/* Closed Note */}
          {incident.closed_at ? (
            <View style={[styles.noteBlock, styles.closedNoteBlock]}>
              <View style={styles.noteHeader}>
                <Text style={styles.noteStepTitle}>3. Closing Action Taken</Text>
                <Text style={[styles.noteStatus, { color: theme.colors.textDim }]}>Closed</Text>
              </View>
              {incident.closed_by_name && (
                <Text style={styles.signerText}>Closed by: {incident.closed_by_name}</Text>
              )}
              {incident.closing_notes ? (
                <Text style={styles.managerNoteContent}>"{incident.closing_notes}"</Text>
              ) : null}
            </View>
          ) : null}
        </Card>
      </ScrollView>

      {/* Full Photo Modal */}
      {selectedPhoto && (
        <Modal visible={Boolean(selectedPhoto)} transparent animationType="fade">
          <View style={styles.photoModalOverlay}>
            <TouchableOpacity
              style={styles.closePhotoBtn}
              onPress={() => setSelectedPhoto(null)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <MaterialCommunityIcons name="close" size={28} color="#ffffff" />
            </TouchableOpacity>
            <Image source={{ uri: selectedPhoto }} style={styles.fullImage} resizeMode="contain" />
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  container: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: theme.colors.textMuted,
  },
  errorText: {
    fontSize: 15,
    color: '#eb0505',
    fontWeight: '600',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipBase: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  chipDraft: {
    backgroundColor: theme.colors.backgroundDarker,
  },
  chipDraftText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textMuted,
  },
  chipSubmitted: {
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
  },
  chipSubmittedText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#d97706',
  },
  chipReviewed: {
    backgroundColor: 'rgba(37, 99, 235, 0.12)',
  },
  chipReviewedText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563eb',
  },
  chipApproved: {
    backgroundColor: 'rgba(5, 150, 105, 0.12)',
  },
  chipApprovedText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#059669',
  },
  chipClosed: {
    backgroundColor: 'rgba(113, 113, 122, 0.12)',
  },
  chipClosedText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textDim,
  },
  severityBadge: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: theme.colors.backgroundDarker,
  },
  severityCriticalBadge: {
    backgroundColor: 'rgba(235, 5, 5, 0.2)',
  },
  severityText: {
    fontSize: 11,
    fontWeight: '800',
    color: theme.colors.textDim,
  },
  severityCriticalText: {
    color: '#eb0505',
  },
  card: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  incidentTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 14,
    lineHeight: 24,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  metaCell: {
    width: '47%',
  },
  metaLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textDim,
    textTransform: 'uppercase',
  },
  metaVal: {
    fontSize: 13.5,
    fontWeight: '600',
    color: theme.colors.text,
    marginTop: 2,
  },
  sectionHeading: {
    fontSize: 14.5,
    fontWeight: '700',
    color: theme.colors.text,
    marginBottom: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  evidenceCount: {
    fontSize: 12,
    color: theme.colors.textMuted,
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.textMuted,
  },
  emptyEvidenceText: {
    fontSize: 13,
    color: theme.colors.textDim,
    fontStyle: 'italic',
  },
  photosGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  photoThumbWrapper: {
    width: 90,
    height: 90,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  photoThumb: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  videoThumb: {
    width: '100%',
    height: '100%',
    backgroundColor: '#1e293b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoLabel: {
    fontSize: 9,
    color: '#ffffff',
    fontWeight: '700',
    marginTop: 2,
  },
  noteBlock: {
    backgroundColor: theme.colors.backgroundDarker,
    padding: 12,
    borderRadius: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  closedNoteBlock: {
    borderColor: theme.colors.borderLight,
  },
  noteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  noteStepTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.text,
  },
  noteStatus: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  signerText: {
    fontSize: 12,
    color: theme.colors.textDim,
    marginBottom: 4,
  },
  managerNoteContent: {
    fontSize: 13,
    color: theme.colors.text,
    fontStyle: 'italic',
    lineHeight: 18,
  },
  noNotePlaceholder: {
    fontSize: 12,
    color: theme.colors.textDim,
    fontStyle: 'italic',
  },
  photoModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  closePhotoBtn: {
    position: 'absolute',
    top: 50,
    right: 20,
    zIndex: 10,
    padding: 8,
  },
  fullImage: {
    width: '94%',
    height: '80%',
  },
});
