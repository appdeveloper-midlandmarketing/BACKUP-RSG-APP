import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { Card } from '../../components/common/Card';
import { Button } from '../../components/common/Button';
import { incidentsStorage } from './storage';
import { syncManager } from './syncManager';
import { isActiveAttendanceRecord } from './useCheckInStatus';
import type { MobileIncident } from './types';

interface IncidentHomeWidgetProps {
  isClockedIn?: boolean;
  activeShift?: any;
  currentAttendance?: any;
}

export const IncidentHomeWidget: React.FC<IncidentHomeWidgetProps> = ({
  isClockedIn = false,
  activeShift,
  currentAttendance,
}) => {
  const isIncidentActive = Boolean(
    isClockedIn && (activeShift || isActiveAttendanceRecord(currentAttendance))
  );
  const navigation = useNavigation<any>();
  const [pendingList, setPendingList] = useState<MobileIncident[]>([]);
  const [draftCount, setDraftCount] = useState(0);

  const checkDrafts = async () => {
    try {
      const drafts = await incidentsStorage.getDrafts();
      setDraftCount(drafts.length);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    // Start background auto-retry loop
    syncManager.start();

    // Subscribe to pending upload state updates
    const unsubscribe = syncManager.subscribe((list) => {
      setPendingList(list);
    });

    checkDrafts();
    const interval = setInterval(checkDrafts, 10000);

    return () => {
      unsubscribe();
      clearInterval(interval);
    };
  }, []);

  if (!isIncidentActive) {
    return null;
  }

  const pendingCount = pendingList.length;
  const hasNeedsAttention = pendingList.some((p) => p.needsAttention);
  const isSyncingAny = pendingList.some((p) => p.isSyncingNow);

  return (
    <Card style={isIncidentActive ? styles.card : { ...styles.card, ...styles.cardDisabled }}>
      <View style={styles.headerRow}>
        <View style={[styles.iconCircle, !isIncidentActive && styles.iconCircleDisabled]}>
          <MaterialCommunityIcons
            name="file-document-outline"
            size={24}
            color={isIncidentActive ? theme.colors.primary : theme.colors.textDim}
          />
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, !isIncidentActive && styles.titleDisabled]}>
              Incident Reporting
            </Text>
            {!isIncidentActive && (
              <View style={styles.lockedBadge}>
                <MaterialCommunityIcons name="lock-outline" size={12} color={theme.colors.textDim} />
                <Text style={styles.lockedBadgeText}>Disabled</Text>
              </View>
            )}
          </View>
          <Text style={styles.subtitle}>
            {isIncidentActive
              ? 'Report breaches, property damage, or site safety hazards.'
              : 'Available only while checked in to an active shift.'}
          </Text>
        </View>
      </View>

      {/* Offline pending badge indicator: Tapping opens "Pending uploads" screen */}
      {pendingCount > 0 && (
        <Pressable
          style={[
            styles.pendingBanner,
            hasNeedsAttention && styles.pendingBannerAttention,
          ]}
          disabled={!isIncidentActive}
          onPress={() => {
            if (!isIncidentActive) return;
            navigation.navigate('PendingUploads');
          }}
          accessibilityRole="button"
          accessibilityLabel="Open pending uploads list"
        >
          <MaterialCommunityIcons
            name={
              hasNeedsAttention
                ? 'alert-circle'
                : isSyncingAny
                ? 'cloud-sync'
                : 'cloud-upload-outline'
            }
            size={16}
            color={hasNeedsAttention ? '#eb0505' : '#d97706'}
          />
          <Text
            style={[
              styles.pendingText,
              hasNeedsAttention && styles.pendingTextAttention,
            ]}
          >
            {hasNeedsAttention
              ? `${pendingCount} incident report${pendingCount > 1 ? 's' : ''} (Needs attention)`
              : isSyncingAny
              ? `Syncing ${pendingCount} incident report${pendingCount > 1 ? 's' : ''}...`
              : `${pendingCount} incident report${pendingCount > 1 ? 's' : ''} pending upload`}
          </Text>
          <MaterialCommunityIcons
            name="chevron-right"
            size={16}
            color={hasNeedsAttention ? '#eb0505' : '#d97706'}
          />
        </Pressable>
      )}

      {/* Action Buttons */}
      <View style={styles.actionRow} pointerEvents={isIncidentActive ? 'auto' : 'none'}>
        <View style={{ flex: 1.15 }}>
          <Button
            title="Report Incident"
            variant="primary"
            size="md"
            disabled={!isIncidentActive}
            style={
              isIncidentActive
                ? styles.actionButton
                : { ...styles.actionButton, ...styles.actionButtonDisabled }
            }
            textStyle={
              isIncidentActive
                ? styles.actionButtonText
                : { ...styles.actionButtonText, ...styles.actionButtonTextDisabled }
            }
            onPress={() => {
              if (!isIncidentActive) return;
              navigation.navigate('ReportIncident');
            }}
            leftIcon={
              <MaterialCommunityIcons
                name={isIncidentActive ? 'plus-circle-outline' : 'lock-outline'}
                size={18}
                color={isIncidentActive ? theme.colors.textOnPrimary : theme.colors.textDim}
              />
            }
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            title={draftCount > 0 ? `Incidents (${draftCount})` : 'My Incidents'}
            variant="outline"
            size="md"
            disabled={!isIncidentActive}
            style={
              isIncidentActive
                ? styles.actionButton
                : { ...styles.actionButton, ...styles.actionButtonDisabledOutline }
            }
            textStyle={
              isIncidentActive
                ? styles.actionButtonText
                : { ...styles.actionButtonText, ...styles.actionButtonTextDisabled }
            }
            onPress={() => {
              if (!isIncidentActive) return;
              navigation.navigate('Incidents');
            }}
            leftIcon={
              <MaterialCommunityIcons
                name="clipboard-text-outline"
                size={18}
                color={isIncidentActive ? theme.colors.ink : theme.colors.textDim}
              />
            }
          />
        </View>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    padding: 16,
    marginVertical: 8,
    borderRadius: 14,
  },
  cardDisabled: {
    opacity: 0.72,
    backgroundColor: theme.colors.backgroundDarker,
    borderColor: theme.colors.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleDisabled: {
    backgroundColor: theme.colors.inkMuted,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.text,
  },
  titleDisabled: {
    color: theme.colors.textMuted,
  },
  lockedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.inkMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  lockedBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.textDim,
  },
  subtitle: {
    fontSize: 12.5,
    color: theme.colors.textMuted,
    marginTop: 2,
    lineHeight: 16,
  },
  pendingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(217, 119, 6, 0.3)',
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginBottom: 12,
  },
  pendingBannerAttention: {
    backgroundColor: 'rgba(235, 5, 5, 0.10)',
    borderColor: 'rgba(235, 5, 5, 0.35)',
  },
  pendingText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#d97706',
  },
  pendingTextAttention: {
    color: '#eb0505',
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionButton: {
    paddingHorizontal: theme.spacing.md,
  },
  actionButtonDisabled: {
    backgroundColor: theme.colors.border,
    shadowOpacity: 0,
    elevation: 0,
    opacity: 1,
  },
  actionButtonDisabledOutline: {
    backgroundColor: theme.colors.surfaceHover,
    borderWidth: 1,
    borderColor: theme.colors.border,
    shadowOpacity: 0,
    elevation: 0,
    opacity: 1,
  },
  actionButtonText: {
    fontSize: 14,
  },
  actionButtonTextDisabled: {
    color: theme.colors.textDim,
  },
});
