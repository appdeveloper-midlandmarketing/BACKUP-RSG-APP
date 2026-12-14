import React from 'react';
import { View, Text, StyleSheet, Pressable, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../../theme';
import { useOffline } from '../../context/OfflineContext';

interface HeaderProps {
  title: string;
  subtitle?: string;
  onPressQueue?: () => void;
  onPressProfile?: () => void;
  onPressBack?: () => void;
  rightAction?: React.ReactNode;
  showProfileButton?: boolean;
  showQrButton?: boolean;
  variant?: 'default' | 'profile';
}

export const Header: React.FC<HeaderProps> = ({
  title,
  subtitle,
  onPressQueue,
  onPressProfile,
  onPressBack,
  rightAction,
  showProfileButton = true,
  variant = 'default',
}) => {
  const isProfileVariant = variant === 'profile';
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const route = useRoute();
  const { pendingCount, isSyncing, syncNow } = useOffline();

  const isProfileActive = route.name === 'More';
  const isPatrolActive = route.name === 'Patrol';

  const handleProfilePress = () => {
    if (onPressProfile) {
      onPressProfile();
      return;
    }
    if (!isProfileActive) {
      navigation.navigate('More');
    }
  };


  return (
    <View
      style={[
        isProfileVariant ? styles.profileContainer : styles.container,
        { paddingTop: insets.top + theme.spacing.sm },
      ]}
    >
      <View style={styles.topRow}>
        <View style={isProfileVariant ? styles.profileTitleSection : styles.titleSection}>
          {onPressBack && (
            <Pressable
              onPress={onPressBack}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [
                isProfileVariant ? styles.profileBackButton : styles.backButton,
                !isProfileVariant && pressed && styles.iconButtonPressed,
                isProfileVariant && pressed && styles.profileBackButtonPressed,
              ]}
            >
              {({ pressed }) => (
                <MaterialCommunityIcons
                  name={isProfileVariant ? 'chevron-left' : 'arrow-left'}
                  size={isProfileVariant ? 28 : 22}
                  color={
                    !isProfileVariant && pressed
                      ? theme.colors.textOnInk
                      : theme.colors.ink
                  }
                />
              )}
            </Pressable>
          )}
          <View style={isProfileVariant ? styles.profileLogoFrame : styles.logoFrame}>
            <Image
              source={require('../../../assets/rsg-logo.png')}
              style={styles.logoImage}
              resizeMode="contain"
            />
          </View>
          <View style={styles.titleTextColumn}>
            <Text
              style={isProfileVariant ? styles.profileTitle : styles.title}
              numberOfLines={1}
            >
              {title}
            </Text>
            {subtitle && !isProfileVariant && (
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            )}
          </View>
        </View>

        <View style={styles.rightSection}>
          {rightAction}

          

          {showProfileButton && (
            <Pressable
              onPress={handleProfilePress}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Open officer profile"
              style={({ pressed }) => [
                isProfileVariant ? styles.profileBadgeBtn : styles.iconButton,
                isProfileActive && styles.iconButtonActive,
                !isProfileVariant && pressed && styles.iconButtonPressed,
                isProfileVariant && pressed && styles.profileBadgeBtnPressed,
              ]}
            >
              <MaterialCommunityIcons
                name="account"
                size={20}
                color={theme.colors.text}
              />
            </Pressable>
          )}

          {pendingCount > 0 && (
            <Pressable
              onPress={onPressQueue || syncNow}
              style={({ pressed }) => [
                styles.offlineChip,
                pressed && styles.offlineChipPressed,
              ]}
            >
              <MaterialCommunityIcons
                name={isSyncing ? 'cloud-sync' : 'cloud-alert'}
                size={15}
                color={theme.colors.warning}
              />
              <Text style={styles.offlineChipText}>
                {isSyncing ? 'Syncing...' : `${pendingCount} Pending`}
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.colors.background,
    paddingHorizontal: theme.spacing.base,
    paddingBottom: theme.spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  profileContainer: {
    backgroundColor: theme.colors.background,
    paddingHorizontal: theme.spacing.base,
    paddingBottom: 10,
  },
  profileTitleSection: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginRight: theme.spacing.sm,
  },
  profileBackButton: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileBackButtonPressed: {
    opacity: 0.7,
  },
  profileLogoFrame: {
    width: 32,
    height: 32,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 6,
  },
  profileTitle: {
    fontSize: theme.typography.fontSizes.lg,
    fontWeight: '700',
    color: theme.colors.ink,
    letterSpacing: -0.3,
  },
  profileBadgeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: theme.colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  profileBadgeBtnPressed: {
    opacity: 0.75,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  titleSection: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginRight: theme.spacing.sm,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconButtonPressed: {
    backgroundColor: theme.colors.ink,
    borderColor: theme.colors.ink,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconButtonActive: {
    borderColor: theme.colors.primary,
  },
  logoFrame: {
    width: 38,
    height: 38,
    borderRadius: theme.borderRadius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  titleTextColumn: {
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    fontSize: theme.typography.fontSizes.md,
    fontWeight: '800',
    color: theme.colors.text,
    letterSpacing: -0.2,
  },
  subtitle: {
    fontSize: theme.typography.fontSizes.xs,
    color: theme.colors.textMuted,
    marginTop: 1,
  },
  rightSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  offlineChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.warningBg,
    borderColor: theme.colors.warningBorder,
    borderWidth: 1,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 4,
    borderRadius: theme.borderRadius.full,
    gap: 4,
  },
  offlineChipPressed: {
    opacity: 0.75,
  },
  offlineChipText: {
    color: theme.colors.warning,
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: '700',
  },
});
