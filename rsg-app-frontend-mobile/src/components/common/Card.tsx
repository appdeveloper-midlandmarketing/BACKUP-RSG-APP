import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { theme } from '../../theme';

interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  highlightBorder?: boolean;
}

export const Card: React.FC<CardProps> = ({ children, style, highlightBorder = false }) => {
  return (
    <View
      style={[
        styles.card,
        highlightBorder && styles.highlight,
        style,
      ]}
    >
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.base,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 5,
  },
  highlight: {
    borderLeftWidth: 4,
    borderLeftColor: theme.colors.primary,
  },
});
