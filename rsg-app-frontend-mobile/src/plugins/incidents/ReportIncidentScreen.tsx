import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { AppAlert } from '../../components/common/AppAlertModal';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import * as FileSystem from 'expo-file-system';
import { theme } from '../../theme';
import { Header } from '../../components/common/Header';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { Badge } from '../../components/common/Badge';
import { locationService } from '../../services/location';
import { useAuth } from '../../context/AuthContext';
import { incidentsApi } from './api';
import { incidentsStorage } from './storage';
import { useCheckInStatus } from './useCheckInStatus';
import type { IncidentCategory, IncidentSeverity, LocalAttachment, MobileIncident } from './types';
import {
  formatDateTimeInZone,
  getLocalPartsInZone,
  getShortZoneLabel,
  resolveBranchTimeZone,
  zonedWallClockToUtcIso,
} from '../../utils/timezone';

interface ReportIncidentScreenProps {
  navigation: any;
  route: {
    params?: {
      draftId?: string;
    };
  };
}

export const ReportIncidentScreen: React.FC<ReportIncidentScreenProps> = ({ navigation, route }) => {
  const { user } = useAuth();
  const branchTz = resolveBranchTimeZone(user?.branch);
  const { isCheckedIn, isCheckingStatus } = useCheckInStatus();
  const draftId = route?.params?.draftId;

  const formatEditableBranchDateTime = (isoOrDate: string | Date): string => {
    const parts = getLocalPartsInZone(isoOrDate, branchTz);
    return `${parts.date} ${parts.hhmm}`;
  };

  // Form State
  const [incidentId, setIncidentId] = useState<string>(draftId || `inc-${Date.now()}`);
  const [title, setTitle] = useState('');
  const [categories, setCategories] = useState<IncidentCategory[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [severity, setSeverity] = useState<IncidentSeverity>('medium');
  const [locationName, setLocationName] = useState('');
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [isGpsLoading, setIsGpsLoading] = useState(false);
  const [timeOfEvent, setTimeOfEvent] = useState(new Date().toISOString());
  const [timeDisplay, setTimeDisplay] = useState(() => formatEditableBranchDateTime(new Date()));
  const [description, setDescription] = useState('');
  const [actionsTaken, setActionsTaken] = useState('');
  const [witnesses, setWitnesses] = useState('');
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);

  // Category Modal State
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

  // Status & Progress State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // 1. Fetch categories on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const fetched = await incidentsApi.fetchCategories();
        if (mounted) {
          setCategories(fetched);
          if (fetched.length > 0 && !selectedCategoryId) {
            setSelectedCategoryId(fetched[0].id);
            if (fetched[0].default_severity) {
              setSeverity(fetched[0].default_severity);
            }
          }
        }
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('Could not load categories:', err);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // 2. Load draft if editing existing draft
  useEffect(() => {
    if (!draftId) return;
    (async () => {
      const drafts = await incidentsStorage.getDrafts();
      const draft = drafts.find((d) => d.id === draftId);
      if (draft) {
        setTitle(draft.title || '');
        setSelectedCategoryId(draft.category_id || '');
        setSeverity(draft.severity || 'medium');
        setLocationName(draft.location_name || '');
        setLat(draft.lat ?? null);
        setLng(draft.lng ?? null);
        const draftTime = draft.time_of_event || new Date().toISOString();
        setTimeOfEvent(draftTime);
        setTimeDisplay(formatEditableBranchDateTime(draftTime));
        setDescription(draft.description || '');
        setActionsTaken(draft.actions_taken || '');
        setWitnesses(draft.witnesses || '');
        setAttachments(draft.attachments || []);
      }
    })();
  }, [draftId]);

  // 3. Acquire initial GPS snapshot if no location is set
  const acquireGps = async () => {
    setIsGpsLoading(true);
    try {
      const pos = await locationService.getCurrentPosition(200);
      setLat(pos.lat);
      setLng(pos.lng);
      setGpsAccuracy(pos.accuracy_m);

      // Attempt reverse geocoding for friendly street name
      try {
        const reverse = await Location.reverseGeocodeAsync({
          latitude: pos.lat,
          longitude: pos.lng,
        });
        if (reverse && reverse.length > 0) {
          const item = reverse[0];
          const parts = [item.name, item.street, item.city, item.postalCode].filter(Boolean);
          if (parts.length > 0) {
            setLocationName(parts.join(', '));
          } else {
            setLocationName(`Site GPS: ${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}`);
          }
        } else {
          setLocationName(`Site GPS: ${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}`);
        }
      } catch {
        setLocationName(`Site GPS: ${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}`);
      }
    } catch (err: any) {
      if (!locationName) {
        setLocationName(user?.branch?.name ? `${user.branch.name} Patrol Zone` : 'On-Site Location');
      }
    } finally {
      setIsGpsLoading(false);
    }
  };

  useEffect(() => {
    if (!draftId) {
      acquireGps();
    }
  }, [draftId]);

  // Camera / Gallery Handlers
  const handlePickMedia = async (source: 'camera' | 'library') => {
    if (attachments.length >= 10) {
      AppAlert.alert('Limit Reached', 'You can attach up to 10 photo or video files per incident report.');
      return;
    }

    try {
      let result: ImagePicker.ImagePickerResult;

      if (source === 'camera') {
        const cameraPerm = await ImagePicker.requestCameraPermissionsAsync();
        if (!cameraPerm.granted) {
          AppAlert.alert('Permission Required', 'Camera access is required to capture incident evidence.');
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images', 'videos'],
          quality: 0.85,
        });
      } else {
        const libraryPerm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!libraryPerm.granted) {
          AppAlert.alert('Permission Required', 'Gallery access is required to choose evidence photos/videos.');
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images', 'videos'],
          allowsMultipleSelection: true,
          selectionLimit: 10 - attachments.length,
          quality: 0.85,
        });
      }

      if (result.canceled || !result.assets) return;

      const newFiles: LocalAttachment[] = [];

      for (const asset of result.assets) {
        // Validate file size (10 MB max)
        let fileSize = asset.fileSize;
        if (!fileSize && asset.uri) {
          try {
            const info = await FileSystem.getInfoAsync(asset.uri);
            if (info.exists) fileSize = (info as any).size;
          } catch {
            fileSize = 1024 * 1024;
          }
        }

        if (fileSize && fileSize > 10 * 1024 * 1024) {
          AppAlert.alert('File Too Large', `File "${asset.fileName || 'Asset'}" exceeds the 10 MB size limit.`);
          continue;
        }

        const isVideo = asset.type === 'video' || asset.uri.toLowerCase().endsWith('.mp4');
        const defaultName = isVideo ? `incident_video_${Date.now()}.mp4` : `incident_photo_${Date.now()}.jpg`;
        const fileName = asset.fileName || defaultName;
        const mimeType = isVideo ? 'video/mp4' : 'image/jpeg';

        // Persist file into permanent documentDirectory immediately so it is never lost!
        const persistentUri = await incidentsStorage.persistMediaFile(asset.uri, fileName);

        newFiles.push({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          uri: persistentUri,
          name: fileName,
          type: mimeType,
          size: fileSize || 0,
        });
      }

      if (newFiles.length > 0) {
        setAttachments((prev) => [...prev, ...newFiles].slice(0, 10));
      }
    } catch (err: any) {
      AppAlert.alert('Attachment Error', err?.message || 'Could not select media file');
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  // Save Draft Handler
  const handleSaveDraft = async () => {
    if (!isCheckedIn) {
      AppAlert.alert('Check-In Required', 'Incident reporting is only active while you are checked in to a shift.');
      return;
    }
    setIsSavingDraft(true);
    setErrorMessage(null);
    try {
      const selectedCat = categories.find((c) => c.id === selectedCategoryId);
      const draftIncident: MobileIncident = {
        id: incidentId,
        title: title.trim() || 'Untitled Incident Draft',
        category_id: selectedCategoryId || (categories[0]?.id ?? 'cat-general'),
        category_name: selectedCat?.name || 'General',
        severity,
        status: 'draft',
        location_name: locationName.trim() || 'On-Site',
        lat,
        lng,
        time_of_event: timeOfEvent,
        description: description.trim(),
        actions_taken: actionsTaken.trim(),
        witnesses: witnesses.trim() || null,
        branch_id: user?.branch_id || undefined,
        branch_name: user?.branch?.name || undefined,
        guard_id: user?.id,
        guard_name: user?.name,
        attachments,
        created_at: new Date().toISOString(),
      };

      await incidentsStorage.saveDraft(draftIncident);
      AppAlert.alert('Draft Saved', 'Incident draft has been saved safely on your device.', [
        { text: 'OK', onPress: () => navigation.navigate('MyIncidents') },
      ]);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to save draft locally');
    } finally {
      setIsSavingDraft(false);
    }
  };

  // Submit Incident Handler
  const handleSubmit = async () => {
    if (!isCheckedIn) {
      AppAlert.alert('Check-In Required', 'Incident reporting is only active while you are checked in to a shift.');
      return;
    }
    setErrorMessage(null);

    // Validation (matching backend zod schema)
    if (title.trim().length < 3) {
      setErrorMessage('Incident title must be at least 3 characters.');
      return;
    }
    if (!selectedCategoryId) {
      setErrorMessage('Please select an incident category.');
      return;
    }
    if (locationName.trim().length < 2) {
      setErrorMessage('Location description must be at least 2 characters.');
      return;
    }
    if (description.trim().length < 5) {
      setErrorMessage('Detailed description is required (minimum 5 characters).');
      return;
    }
    if (actionsTaken.trim().length < 2) {
      setErrorMessage('Actions taken must be documented (minimum 2 characters).');
      return;
    }

    setIsSubmitting(true);
    setUploadProgress(0);

    const selectedCat = categories.find((c) => c.id === selectedCategoryId);
    const incidentRecord: MobileIncident = {
      id: incidentId,
      title: title.trim(),
      category_id: selectedCategoryId,
      category_name: selectedCat?.name || 'General',
      severity,
      status: 'submitted',
      location_name: locationName.trim(),
      lat,
      lng,
      time_of_event: timeOfEvent,
      description: description.trim(),
      actions_taken: actionsTaken.trim(),
      witnesses: witnesses.trim() || null,
      branch_id: user?.branch_id || undefined,
      branch_name: user?.branch?.name || undefined,
      guard_id: user?.id,
      guard_name: user?.name,
      attachments,
      created_at: new Date().toISOString(),
    };

    try {
      // Attempt live upload to backend with upload progress tracking
      const result = await incidentsApi.createIncident(
        {
          title: incidentRecord.title,
          category_id: incidentRecord.category_id,
          severity: incidentRecord.severity,
          location_name: incidentRecord.location_name,
          lat: incidentRecord.lat,
          lng: incidentRecord.lng,
          time_of_event: incidentRecord.time_of_event,
          description: incidentRecord.description,
          actions_taken: incidentRecord.actions_taken,
          witnesses: incidentRecord.witnesses || undefined,
          status: 'submitted',
          branch_id: incidentRecord.branch_id,
          request_id: `req-inc-${incidentId}`,
          attachments,
        },
        (progress) => {
          setUploadProgress(progress);
        }
      );

      // If this was an existing draft, remove draft copy
      if (draftId) {
        await incidentsStorage.deleteDraft(draftId);
      }

      setIsSubmitting(false);
      setUploadProgress(null);

      AppAlert.alert(
        'Incident Submitted',
        `Incident ${result.incident_number || 'report'} submitted for review.`,
        [{ text: 'View Incidents', onPress: () => navigation.navigate('MyIncidents') }]
      );
    } catch (err: any) {
      setIsSubmitting(false);
      setUploadProgress(null);

      const status = typeof err?.status === 'number' ? err.status : err?.response?.status;
      const isOfflineOrServerDown =
        Boolean(err?.isNetworkError) || !status || status === 0 || status >= 500;

      if (!isOfflineOrServerDown) {
        const msg =
          err?.message ||
          err?.response?.data?.error?.message ||
          'Unable to submit incident. Please check all required fields.';
        setErrorMessage(msg);
        AppAlert.alert('Submission Failed', msg);
        return;
      }

      // Network failure or offline -> Queue locally without losing photos!
      // Requirement 5: "If the internet is off, save the incident and photos on the phone and send them when the internet comes back. Show 'Pending upload' until the server confirms. Never lose the photos."
      await incidentsStorage.queuePendingUpload(incidentRecord);
      if (draftId) {
        await incidentsStorage.deleteDraft(draftId);
      }

      AppAlert.alert(
        'Saved Offline (Pending Upload)',
        'Offline. Incident report and media saved locally and will upload when connection returns.',
        [{ text: 'OK', onPress: () => navigation.navigate('MyIncidents') }]
      );
    }
  };

  const selectedCategory = categories.find((c) => c.id === selectedCategoryId);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <Header
        title={draftId ? 'Edit Incident Draft' : 'Report Incident'}
        onPressBack={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentContainer}
        keyboardShouldPersistTaps="handled"
      >
        {!isCheckingStatus && !isCheckedIn && (
          <View style={styles.errorBanner}>
            <MaterialCommunityIcons name="lock-outline" size={18} color={theme.colors.danger} />
            <Text style={styles.errorText}>
              Incident reporting is disabled. Please check in to your shift first.
            </Text>
          </View>
        )}
        {/* Error Banner */}
        {errorMessage && (
          <View style={styles.errorBanner}>
            <MaterialCommunityIcons name="alert-circle-outline" size={20} color="#eb0505" />
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        )}

        {/* Upload Progress Bar */}
        {uploadProgress !== null && (
          <View style={styles.progressContainer}>
            <View style={styles.progressHeader}>
              <Text style={styles.progressLabel}>Uploading incident & evidence photos...</Text>
              <Text style={styles.progressPercent}>{uploadProgress}%</Text>
            </View>
            <View style={styles.progressBarTrack}>
              <View style={[styles.progressBarFill, { width: `${uploadProgress}%` }]} />
            </View>
          </View>
        )}

        {/* 1. Incident Title */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Incident Title *</Text>
          <TextInput
            style={styles.textInput}
            value={title}
            onChangeText={(t) => {
              setTitle(t);
              if (errorMessage) setErrorMessage(null);
            }}
            placeholder="e.g. Unauthorized entry attempt at perimeter fence"
            placeholderTextColor={theme.colors.textDim}
          />
        </View>

        {/* 2. Category Selector */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Category *</Text>
          <TouchableOpacity
            style={styles.dropdownButton}
            onPress={() => setShowCategoryPicker(true)}
            activeOpacity={0.7}
          >
            <Text style={styles.dropdownText}>
              {selectedCategory?.name || 'Select Category...'}
            </Text>
            <MaterialCommunityIcons name="chevron-down" size={22} color={theme.colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Category Picker Modal / List */}
        {showCategoryPicker && (
          <Card style={styles.categoryPickerCard}>
            <View style={styles.categoryPickerHeader}>
              <Text style={styles.categoryPickerTitle}>Select Incident Category</Text>
              <TouchableOpacity onPress={() => setShowCategoryPicker(false)}>
                <MaterialCommunityIcons name="close" size={20} color={theme.colors.textMuted} />
              </TouchableOpacity>
            </View>
            {categories.map((cat) => (
              <TouchableOpacity
                key={cat.id}
                style={[
                  styles.categoryItem,
                  selectedCategoryId === cat.id && styles.categoryItemSelected,
                ]}
                onPress={() => {
                  setSelectedCategoryId(cat.id);
                  if (cat.default_severity) {
                    setSeverity(cat.default_severity);
                  }
                  setShowCategoryPicker(false);
                }}
              >
                <Text
                  style={[
                    styles.categoryItemText,
                    selectedCategoryId === cat.id && styles.categoryItemTextSelected,
                  ]}
                >
                  {cat.name}
                </Text>
                {selectedCategoryId === cat.id && (
                  <MaterialCommunityIcons name="check" size={18} color={theme.colors.primary} />
                )}
              </TouchableOpacity>
            ))}
          </Card>
        )}

        {/* 3. Severity Level */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Severity Level *</Text>
          <View style={styles.severityRow}>
            {(['low', 'medium', 'high', 'critical'] as IncidentSeverity[]).map((sev) => {
              const isSelected = severity === sev;
              return (
                <TouchableOpacity
                  key={sev}
                  activeOpacity={0.7}
                  onPress={() => setSeverity(sev)}
                  style={[
                    styles.severityChip,
                    isSelected && styles.severityChipSelected,
                    isSelected && sev === 'critical' && styles.severityCriticalSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.severityChipText,
                      isSelected && styles.severityChipTextSelected,
                    ]}
                  >
                    {sev.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* 4. Location (filled from GPS, can be edited) */}
        <View style={styles.inputGroup}>
          <View style={styles.labelRow}>
            <Text style={styles.inputLabel}>Incident Location *</Text>
            <TouchableOpacity onPress={acquireGps} style={styles.gpsRefreshBtn} activeOpacity={0.6}>
              {isGpsLoading ? (
                <ActivityIndicator size="small" color={theme.colors.primary} />
              ) : (
                <>
                  <MaterialCommunityIcons name="crosshairs-gps" size={14} color={theme.colors.primary} />
                  <Text style={styles.gpsRefreshText}>Update GPS</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.textInput}
            value={locationName}
            onChangeText={setLocationName}
            placeholder="e.g. Loading Bay 2, Main Entrance"
            placeholderTextColor={theme.colors.textDim}
          />
          {lat != null && lng != null && (
            <Text style={styles.coordinatesText}>
              GPS Coordinates: {lat.toFixed(5)}, {lng.toFixed(5)}{' '}
              {gpsAccuracy != null ? `(±${Math.round(gpsAccuracy)}m)` : ''}
            </Text>
          )}
        </View>

        {/* 5. Time of Event */}
        <View style={styles.inputGroup}>
          <View style={styles.labelRow}>
            <Text style={styles.inputLabel}>
              Time of Event ({getShortZoneLabel(branchTz)}) *
            </Text>
            <TouchableOpacity
              onPress={() => {
                const now = new Date();
                setTimeOfEvent(now.toISOString());
                setTimeDisplay(formatEditableBranchDateTime(now));
              }}
            >
              <Text style={styles.gpsRefreshText}>Set to Now</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.textInput}
            value={timeDisplay}
            onChangeText={(t) => {
              setTimeDisplay(t);
              const match = t.trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})$/);
              if (match) {
                const utcIso = zonedWallClockToUtcIso(match[1], match[2], branchTz);
                if (utcIso) setTimeOfEvent(utcIso);
              }
            }}
            placeholder="YYYY-MM-DD HH:MM"
            placeholderTextColor={theme.colors.textDim}
          />
          <Text style={styles.coordinatesText}>
            Branch time: {formatDateTimeInZone(timeOfEvent, branchTz, { includeYear: true })}
          </Text>
        </View>

        {/* 6. Description */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Description of Incident *</Text>
          <TextInput
            style={[styles.textInput, styles.multilineInput]}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            value={description}
            onChangeText={(t) => {
              setDescription(t);
              if (errorMessage) setErrorMessage(null);
            }}
            placeholder="Describe what happened, who was involved, and any damage..."
            placeholderTextColor={theme.colors.textDim}
          />
        </View>

        {/* 7. Actions Taken */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Actions Taken *</Text>
          <TextInput
            style={[styles.textInput, styles.multilineInput]}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            value={actionsTaken}
            onChangeText={(t) => {
              setActionsTaken(t);
              if (errorMessage) setErrorMessage(null);
            }}
            placeholder="Actions taken on scene (e.g. secured entry door, reported to police, notified site manager)..."
            placeholderTextColor={theme.colors.textDim}
          />
        </View>

        {/* 8. Witnesses */}
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Witnesses (Optional)</Text>
          <TextInput
            style={styles.textInput}
            value={witnesses}
            onChangeText={setWitnesses}
            placeholder="Names, contact details, or statements of witnesses..."
            placeholderTextColor={theme.colors.textDim}
          />
        </View>

        {/* 9. Photos or Videos (Camera or Gallery, max 10 files) */}
        <View style={styles.inputGroup}>
          <View style={styles.labelRow}>
            <Text style={styles.inputLabel}>
              Photo & Video Evidence ({attachments.length}/10)
            </Text>
            <Text style={styles.mediaHelpText}>JPG, PNG, MP4 up to 10 MB</Text>
          </View>

          {/* Capture / Pick Buttons */}
          <View style={styles.mediaActionsRow}>
            <TouchableOpacity
              style={styles.mediaActionButton}
              onPress={() => handlePickMedia('camera')}
              activeOpacity={0.7}
              disabled={attachments.length >= 10}
            >
              <MaterialCommunityIcons name="camera-outline" size={20} color={theme.colors.primary} />
              <Text style={styles.mediaActionText}>Take Photo / Video</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.mediaActionButton}
              onPress={() => handlePickMedia('library')}
              activeOpacity={0.7}
              disabled={attachments.length >= 10}
            >
              <MaterialCommunityIcons name="image-multiple-outline" size={20} color={theme.colors.primary} />
              <Text style={styles.mediaActionText}>Choose from Gallery</Text>
            </TouchableOpacity>
          </View>

          {/* Previews Grid with Remove Button */}
          {attachments.length > 0 && (
            <View style={styles.previewsGrid}>
              {attachments.map((file) => {
                const isVideo = file.type.startsWith('video') || file.name.endsWith('.mp4');
                return (
                  <View key={file.id} style={styles.previewCard}>
                    {isVideo ? (
                      <View style={styles.videoPlaceholder}>
                        <MaterialCommunityIcons name="video-vintage" size={28} color="#ffffff" />
                        <Text style={styles.videoBadge}>MP4 VIDEO</Text>
                      </View>
                    ) : (
                      <Image source={{ uri: file.uri }} style={styles.previewImage} />
                    )}

                    {/* Remove cross */}
                    <TouchableOpacity
                      style={styles.removeBtn}
                      onPress={() => handleRemoveAttachment(file.id)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <MaterialCommunityIcons name="close" size={14} color="#ffffff" />
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* 10. Action Buttons: "Save Draft" and "Submit" */}
        <View style={styles.bottomButtonsContainer}>
          <Button
            title={isSavingDraft ? 'Saving Draft...' : 'Save Draft'}
            variant="outline"
            size="lg"
            onPress={handleSaveDraft}
            disabled={!isCheckedIn || isSubmitting || isSavingDraft}
            leftIcon={<MaterialCommunityIcons name="content-save-outline" size={20} color={theme.colors.ink} style={{ marginRight: 6 }} />}
          />

          <Button
            title={isSubmitting ? 'Submitting...' : 'Submit Incident'}
            variant="primary"
            size="lg"
            onPress={handleSubmit}
            isLoading={isSubmitting}
            disabled={!isCheckedIn || isSubmitting || isSavingDraft}
            leftIcon={<MaterialCommunityIcons name="send-check-outline" size={20} color="#ffffff" style={{ marginRight: 6 }} />}
          />
        </View>
      </ScrollView>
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
    gap: 16,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    backgroundColor: 'rgba(235, 5, 5, 0.1)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(235, 5, 5, 0.35)',
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: '#eb0505',
    fontWeight: '600',
  },
  progressContainer: {
    backgroundColor: theme.colors.backgroundDarker,
    padding: 12,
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
  progressLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: theme.colors.text,
  },
  progressPercent: {
    fontSize: 12.5,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  progressBarTrack: {
    height: 8,
    backgroundColor: theme.colors.border,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: theme.colors.primary,
    borderRadius: 4,
  },
  inputGroup: {
    gap: 6,
  },
  inputLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.text,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  gpsRefreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  gpsRefreshText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.primary,
  },
  coordinatesText: {
    fontSize: 11.5,
    color: theme.colors.textDim,
    marginTop: 2,
  },
  mediaHelpText: {
    fontSize: 11,
    color: theme.colors.textDim,
  },
  textInput: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: theme.colors.text,
  },
  multilineInput: {
    minHeight: 88,
    paddingTop: 12,
  },
  dropdownButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  dropdownText: {
    fontSize: 15,
    color: theme.colors.text,
    fontWeight: '500',
  },
  categoryPickerCard: {
    padding: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginTop: -8,
  },
  categoryPickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    marginBottom: 6,
  },
  categoryPickerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.colors.textMuted,
    textTransform: 'uppercase',
  },
  categoryItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  categoryItemSelected: {
    backgroundColor: theme.colors.primaryMuted,
  },
  categoryItemText: {
    fontSize: 14,
    color: theme.colors.text,
  },
  categoryItemTextSelected: {
    fontWeight: '700',
    color: theme.colors.primary,
  },
  severityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  severityChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.backgroundDarker,
  },
  severityChipSelected: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primaryMuted,
  },
  severityCriticalSelected: {
    borderColor: '#eb0505',
    backgroundColor: 'rgba(235, 5, 5, 0.2)',
  },
  severityChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.textMuted,
  },
  severityChipTextSelected: {
    color: theme.colors.primary,
  },
  mediaActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  mediaActionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: theme.colors.backgroundDarker,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.borderLight,
    borderRadius: 10,
    paddingVertical: 14,
  },
  mediaActionText: {
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.text,
  },
  previewsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 4,
  },
  previewCard: {
    position: 'relative',
    width: 80,
    height: 80,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  previewImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  videoPlaceholder: {
    width: '100%',
    height: '100%',
    backgroundColor: '#1e293b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBadge: {
    fontSize: 9,
    color: '#ffffff',
    fontWeight: '700',
    marginTop: 2,
  },
  removeBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomButtonsContainer: {
    gap: 12,
    marginTop: 8,
  },
});
