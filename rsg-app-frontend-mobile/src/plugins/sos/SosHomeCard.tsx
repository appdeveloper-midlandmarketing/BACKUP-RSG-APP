import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  Animated,
  Vibration,
  Alert,
  Platform,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import * as Location from 'expo-location';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SosMobileAlert, PendingOfflineSos } from './types';
import { sosMobileApi } from './api';
import { sosStorage } from './storage';
import { generateRequestId } from '../../utils/uuid';
import { SosFullScreenModal } from './SosFullScreenModal';
import { theme } from '../../theme';

interface SosHomeCardProps {
  isClockedIn: boolean;
  activeShift?: any;
  currentAttendance?: any;
}

const HOLD_DURATION_MS = 3000;
const CIRCLE_RADIUS = 52;
const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * CIRCLE_RADIUS;

export const SosHomeCard: React.FC<SosHomeCardProps> = () => {
  return null;
};

const styles = StyleSheet.create({
  cardContainer: {
    marginVertical: 12,
  },
  activeIncidentBox: {
    borderRadius: 16,
    padding: 18,
    backgroundColor: '#fff1f2',
    borderWidth: 2,
    borderColor: '#eb0505',
    gap: 14,
  },
  activeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  blinkingIconBubble: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ffffff',
    borderWidth: 2,
    borderColor: '#eb0505',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeTitle: {
    fontSize: 14,
    fontWeight: '900',
    color: '#eb0505',
    letterSpacing: 0.5,
  },
  activeSubtitle: {
    fontSize: 12,
    color: '#52525b',
    marginTop: 2,
  },
  activeStatusHighlight: {
    fontWeight: '800',
    color: '#111111',
  },
  viewEmergencyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#eb0505',
    paddingVertical: 14,
    borderRadius: 12,
    shadowColor: '#eb0505',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 4,
  },
  viewEmergencyButtonText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#ffffff',
  },
  sosButtonContainer: {
    borderRadius: 20,
    padding: 22,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  sosHeader: {
    alignItems: 'center',
    marginBottom: 16,
  },
  sosTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#eb0505',
    letterSpacing: 0.6,
  },
  sosSubtitle: {
    fontSize: 12,
    color: '#71717a',
    textAlign: 'center',
    marginTop: 3,
  },
  circleWrapper: {
    width: 136,
    height: 136,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginVertical: 6,
  },
  svgOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  bigRedButton: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: '#eb0505',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#eb0505',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 8,
  },
  bigRedButtonPressed: {
    backgroundColor: '#c80404',
    transform: [{ scale: 0.96 }],
  },
  bigButtonDisabled: {
    backgroundColor: '#d4d4d8',
    shadowColor: '#ee1212',
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 2,
  },
  sosButtonLabel: {
    fontSize: 22,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 1,
    marginTop: 2,
  },
  sosButtonLabelDisabled: {
    color: '#71717a',
  },
  sosTitleDisabled: {
    color: '#71717a',
  },
  feedbackHint: {
    fontSize: 12,
    color: '#71717a',
    textAlign: 'center',
    marginTop: 12,
  },
  feedbackHintDisabled: {
    color: '#71717a',
    fontWeight: '700',
    fontSize: 13,
  },
  confirmOverlay: {
    position: 'absolute',
    inset: -20,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
    padding: 24,
  },
  confirmBox: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  confirmIconBubble: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#fee2e2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  confirmTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#111111',
    marginBottom: 8,
    textAlign: 'center',
  },
  confirmDesc: {
    fontSize: 13,
    color: '#52525b',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 20,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  confirmCancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#52525b',
  },
  confirmSendBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#eb0505',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#eb0505',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 3,
  },
  confirmSendText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 0.4,
  },
});
