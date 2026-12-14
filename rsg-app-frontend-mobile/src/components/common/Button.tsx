import React from 'react';
import {
  Pressable,
  Text,
  ActivityIndicator,
  StyleSheet,
  ViewStyle,
  TextStyle,
  View,
} from 'react-native';
import { theme } from '../../theme';

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'clock' | 'danger';
  size?: 'sm' | 'md' | 'lg' | 'giant';
  isLoading?: boolean;
  disabled?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  style?: ViewStyle;
  textStyle?: TextStyle;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled = false,
  leftIcon,
  rightIcon,
  style,
  textStyle,
}) => {
  const getContainerStyle = (pressed: boolean): ViewStyle[] => {
    const list: ViewStyle[] = [styles.base];

    switch (size) {
      case 'sm':
        list.push(styles.sizeSm);
        break;
      case 'lg':
        list.push(styles.sizeLg);
        break;
      case 'giant':
        list.push(styles.sizeGiant);
        break;
      default:
        list.push(styles.sizeMd);
    }

    switch (variant) {
      case 'clock':
        list.push(styles.variantClock);
        if (pressed) list.push(styles.pressedInk);
        break;
      case 'secondary':
        list.push(styles.variantSecondary);
        if (pressed) list.push(styles.pressedSecondary);
        break;
      case 'outline':
        list.push(styles.variantOutline);
        if (pressed) list.push(styles.pressedOutline);
        break;
      case 'danger':
        list.push(styles.variantDanger);
        if (pressed) list.push(styles.pressedInk);
        break;
      default:
        list.push(styles.variantPrimary);
        if (pressed) list.push(styles.pressedInk);
    }

    if (disabled || isLoading) {
      list.push(styles.disabled);
    }

    if (style) {
      list.push(style);
    }

    return list;
  };

  const getTextStyle = (pressed: boolean): TextStyle[] => {
    const list: TextStyle[] = [styles.textBase];

    switch (size) {
      case 'sm':
        list.push(styles.textSm);
        break;
      case 'lg':
        list.push(styles.textLg);
        break;
      case 'giant':
        list.push(styles.textGiant);
        break;
      default:
        list.push(styles.textMd);
    }

    switch (variant) {
      case 'outline':
        list.push(pressed ? styles.textPrimary : styles.textOutline);
        break;
      case 'secondary':
        list.push(pressed ? styles.textPrimary : styles.textSecondary);
        break;
      default:
        list.push(styles.textPrimary);
    }

    if (textStyle) {
      list.push(textStyle);
    }

    return list;
  };

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || isLoading}
      style={({ pressed }) => getContainerStyle(pressed)}
    >
      {({ pressed }) =>
        isLoading ? (
          <ActivityIndicator color={theme.colors.textOnPrimary} size="small" />
        ) : (
          <View style={styles.contentRow}>
            {leftIcon && <View style={styles.leftIconContainer}>{leftIcon}</View>}
            <Text style={getTextStyle(pressed)}>{title}</Text>
            {rightIcon && <View style={styles.rightIconContainer}>{rightIcon}</View>}
          </View>
        )
      }
    </Pressable>
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: theme.borderRadius.md,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  leftIconContainer: {
    marginRight: theme.spacing.sm,
  },
  rightIconContainer: {
    marginLeft: theme.spacing.sm,
  },

  sizeSm: {
    minHeight: 38,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  sizeMd: {
    minHeight: theme.touchTargets.minHeight,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
  },
  sizeLg: {
    minHeight: theme.touchTargets.buttonLg,
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.md,
  },
  sizeGiant: {
    minHeight: theme.touchTargets.clockButton,
    paddingHorizontal: theme.spacing.xxl,
    paddingVertical: theme.spacing.lg,
    borderRadius: theme.borderRadius.lg,
  },

  variantPrimary: {
    backgroundColor: theme.colors.primary,
    borderWidth: 0,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 5,
  },
  variantClock: {
    backgroundColor: theme.colors.primary,
    borderWidth: 0,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 6,
  },
  variantSecondary: {
    backgroundColor: theme.colors.surface,
    borderWidth: 0,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 4,
  },
  variantOutline: {
    backgroundColor: theme.colors.surface,
    borderWidth: 0,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 4,
  },
  variantDanger: {
    backgroundColor: theme.colors.ink,
    borderWidth: 0,
    shadowColor: theme.colors.ink,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
  },
  pressedInk: {
    backgroundColor: theme.colors.ink,
  },
  pressedSecondary: {
    backgroundColor: theme.colors.ink,
  },
  pressedOutline: {
    backgroundColor: theme.colors.primary,
  },

  disabled: {
    opacity: 0.55,
  },

  textBase: {
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  textSm: {
    fontSize: theme.typography.fontSizes.sm,
  },
  textMd: {
    fontSize: theme.typography.fontSizes.base,
  },
  textLg: {
    fontSize: theme.typography.fontSizes.md,
  },
  textGiant: {
    fontSize: theme.typography.fontSizes.xl,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },

  textPrimary: {
    color: theme.colors.textOnPrimary,
  },
  textSecondary: {
    color: theme.colors.ink,
  },
  textOutline: {
    color: theme.colors.text,
  },
});
