import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { triggerTutorialReplay } from './storage';

export const TutorialHomeCard: React.FC = () => {
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => triggerTutorialReplay('Home')}
      accessibilityRole="button"
      accessibilityLabel="Replay App Tutorial"
      style={styles.card}
    >
      <View style={styles.iconBox}>
        <MaterialCommunityIcons
          name="school-outline"
          size={22}
          color={theme.colors.primary}
        />
      </View>
      <View style={styles.textCol}>
        <Text style={styles.title}>App Guide & Shift Reminders</Text>
        <Text style={styles.subtitle}>
          Tap to replay the interactive walkthrough. New pages also show their own guide on first visit.
        </Text>
      </View>
      <View style={styles.pill}>
        <Text style={styles.pillText}>Tour</Text>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 12,
    gap: 12,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: theme.colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
  },
  title: {
    color: theme.colors.text,
    fontSize: 14.5,
    fontWeight: '700',
  },
  subtitle: {
    color: theme.colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  pill: {
    backgroundColor: theme.colors.ink,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  pillText: {
    color: theme.colors.textOnInk,
    fontSize: 12,
    fontWeight: '700',
  },
});
