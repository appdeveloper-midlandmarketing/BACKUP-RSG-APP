import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  Switch,
  TouchableOpacity,
  Alert,
  Modal,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { useOffline } from '../context/OfflineContext';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { theme } from '../theme';
import { resolvePhotoUri, API_URL } from '../config';
import { FaceAuthModal } from '../plugins/faceAuth';
import { getPluginButtons } from '../plugins';

export const MoreScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { isUnfolded, horizontalPadding, maxContentWidth } = useResponsiveLayout();
  const {
    user,
    token,
    logout,
    refreshUser,
    biometricsEnabled,
    toggleBiometrics,
    biometricStatus,
  } = useAuth();

  const {
    pendingCount,
    isSyncing,
    queueItems,
    syncNow,
    refreshQueue,
  } = useOffline();

  const [profileModalVisible, setProfileModalVisible] = useState<boolean>(false);
  const [showFaceRegisterModal, setShowFaceRegisterModal] = useState<boolean>(false);
  const [photoError, setPhotoError] = useState<boolean>(false);
  const [heroPhotoError, setHeroPhotoError] = useState<boolean>(false);

  useEffect(() => {
    refreshUser().catch(() => {});
  }, []);

  const photoUri = resolvePhotoUri(user?.photo_url, API_URL);

  const handleToggleBiometrics = async (value: boolean) => {
    if (value) {
      // User wants to enable Face Authentication -> open registration modal
      setShowFaceRegisterModal(true);
    } else {
      // User toggles off -> disable and clear enrolled face data
      await toggleBiometrics(false);
      Alert.alert(
        'Face Authentication Deactivated',
        'Face Login has been turned off. You will sign in with your email and password.'
      );
    }
  };

  const handleFaceRegistered = async () => {
    await toggleBiometrics(true);
    setShowFaceRegisterModal(false);
    Alert.alert(
      'Face Registered Successfully',
      'Face Authentication is now active! You can easily sign in to the Guard App with your face on the login screen.'
    );
  };

  const handleLogout = () => {
    Alert.alert(
      'Confirm Sign Out',
      'Are you sure you want to log out of the RSG Guard Terminal?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Log Out', style: 'destructive', onPress: logout },
      ]
    );
  };

  const getInitials = (name?: string | null) => {
    if (!name) return 'SO';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  const renderAvatar = (size: number, isHero: boolean = false) => {
    const hasPhoto = !!photoUri && !(isHero ? heroPhotoError : photoError);
    const borderRadius = isHero ? size / 2 : 14;

    if (hasPhoto) {
      return (
        <Image
          source={{ uri: photoUri }}
          style={{
            width: size,
            height: size,
            borderRadius,
            backgroundColor: theme.colors.backgroundDarker,
          }}
          resizeMode="cover"
          onError={() => {
            if (isHero) {
              setHeroPhotoError(true);
            } else {
              setPhotoError(true);
            }
          }}
        />
      );
    }

    return (
      <View
        style={[
          styles.initialsAvatar,
          {
            width: size,
            height: size,
            borderRadius,
          },
        ]}
      >
        <Text style={[styles.initialsText, { fontSize: size * 0.38 }]}>
          {getInitials(user?.name)}
        </Text>
      </View>
    );
  };

  const positionTitle =
    user?.position ||
    (user?.role === 'manager' ? 'Operations Manager' : 'Security Officer');

  const employeeId = user?.id_number || 'SIA-RSG-2026';
  const licenceNo = user?.licence_number || user?.id_number || 'SIA-RSG-2026';
  const licenceExpiry = user?.licence_expiry_date || 'N/A';
  const brpExpiry = user?.brp_expiry_date || 'N/A';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
      {/* ─── Top Bar: < Setting ────────────────────────────────────── */}
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <MaterialCommunityIcons name="chevron-left" size={28} color={theme.colors.ink} />
          <View style={styles.topBarLogoFrame}>
            <Image
              source={require('../../assets/rsg-logo.png')}
              style={styles.topBarLogoImage}
              resizeMode="contain"
            />
          </View>
          <Text style={styles.topBarTitle}>Settings</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding },
          isUnfolded && { maxWidth: maxContentWidth, width: '100%', alignSelf: 'center' },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* ─── 1. First Card with Photo: Employee ID & Position ────── */}
        <TouchableOpacity
          activeOpacity={0.88}
          onPress={() => setProfileModalVisible(true)}
          style={styles.profileCard}
        >
          <View style={styles.avatarWrap}>
            {renderAvatar(62, false)}
          </View>

          <View style={styles.profileInfoCol}>
            <Text style={styles.profileName} numberOfLines={1}>
              {user?.name || 'Security Officer'}
            </Text>

            {/* Position Name */}
            <View style={styles.positionBadge}>
              <Text style={styles.positionText} numberOfLines={1}>
                {positionTitle}
              </Text>
            </View>

            {/* Employee ID */}
            <Text style={styles.employeeIdText}>
              ID: {employeeId}
            </Text>

            <View style={styles.viewProfileRow}>
              <Text style={styles.viewProfileText}>View profile</Text>
              <MaterialCommunityIcons name="chevron-right" size={13} color={theme.colors.textDim} />
            </View>
          </View>

          {/* 100% Circular Completion Ring Badge matching reference */}
          <View style={styles.completionRingContainer}>
            <View style={styles.completionRing}>
              <Text style={styles.completionPercent}>100%</Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* ─── 2. Official SIA Guard Credential Banner (Static View) ──── */}
        {/* Shows Licence Number, Licence Expiry Date, BRP Expiry Date */}
        <View style={styles.actionBannerCard}>
          <View style={styles.actionBannerHeaderRow}>
            <View style={styles.actionBannerIconBox}>
              <MaterialCommunityIcons name="shield-check" size={22} color={theme.colors.primary} />
            </View>
            <View style={styles.actionBannerTitleCol}>
              <Text style={styles.actionBannerTitle} numberOfLines={1}>
                Official SIA Guard Credential
              </Text>
              <Text style={styles.actionBannerSubtitle} numberOfLines={1}>
                Verified Operational License
              </Text>
            </View>
          </View>

          {/* Licence Details Breakdown Grid on Banner */}
          <View style={styles.bannerDetailsGrid}>
            <View style={styles.bannerDetailItem}>
              <Text style={styles.bannerDetailLabel}>Licence Number</Text>
              <Text style={styles.bannerDetailValue} numberOfLines={1}>
                {licenceNo}
              </Text>
            </View>

            <View style={styles.bannerDetailDivider} />

            <View style={styles.bannerDetailItem}>
              <Text style={styles.bannerDetailLabel}>Licence Expiry Date</Text>
              <Text style={styles.bannerDetailValue} numberOfLines={1}>
                {licenceExpiry}
              </Text>
            </View>

            <View style={styles.bannerDetailDivider} />

            <View style={styles.bannerDetailItem}>
              <Text style={styles.bannerDetailLabel}>BRP Expiry Date</Text>
              <Text style={styles.bannerDetailValue} numberOfLines={1}>
                {brpExpiry}
              </Text>
            </View>
          </View>
        </View>

        {/* ─── 3. Quick 2-Column Grid Cards ────────────────────────── */}
        <View style={styles.gridRow}>
          {/* Card 1: Offline Queue Storage (Interactive Sync) */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={syncNow}
            style={styles.gridCard}
          >
            <View style={styles.gridCardTop}>
              <View style={[styles.pillBadge, pendingCount > 0 ? styles.pillWarning : styles.pillSuccess]}>
                <Text style={[styles.pillBadgeText, pendingCount > 0 ? styles.pillWarningText : styles.pillSuccessText]}>
                  {pendingCount > 0 ? `${pendingCount} PENDING` : 'SYNCED'}
                </Text>
              </View>
              {isSyncing ? (
                <ActivityIndicator size="small" color={theme.colors.primary} />
              ) : (
                <MaterialCommunityIcons name="arrow-top-right" size={18} color={theme.colors.textDim} />
              )}
            </View>
            <Text style={styles.gridCardTitle}>Offline Queue</Text>
            <Text style={styles.gridCardSub} numberOfLines={1}>
              {pendingCount > 0 ? 'Tap to sync SQLite' : 'All transactions live'}
            </Text>
          </TouchableOpacity>

          {/* Card 2: Assigned Branch (Non-clickable, button function removed) */}
          <View style={styles.gridCard}>
            <View style={styles.gridCardTop}>
              <View style={[styles.pillBadge, styles.pillNeutral]}>
                <Text style={styles.pillBadgeText}>BRANCH</Text>
              </View>
              <MaterialCommunityIcons name="office-building-marker" size={18} color={theme.colors.primary} />
            </View>
            <Text style={styles.gridCardTitle} numberOfLines={1}>
              {user?.branch?.name || user?.branch_name || 'Central London Hub'}
            </Text>
            <Text style={styles.gridCardSub} numberOfLines={1}>
              {user?.branch?.address || 'Operational Scope'}
            </Text>
          </View>
        </View>

        {/* Note: The two cards below Account text have been removed as requested */}


        {/* ─── 4. Section: General ─────────────────────────────────── */}
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeaderLabel}>General</Text>
          <View style={styles.cardGroup}>
            {getPluginButtons()
              .filter((btn) => btn.id === 'timesheets')
              .map((btn) => (
                <React.Fragment key={btn.id}>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => {
                      if (btn.onPress) btn.onPress(navigation);
                      else if (btn.screenName) navigation.navigate(btn.screenName);
                    }}
                    style={styles.listRow}
                    accessibilityRole="button"
                    accessibilityLabel={btn.title}
                  >
                    <View style={styles.rowIconContainer}>
                      <MaterialCommunityIcons
                        name={(btn.iconName as any) || 'calendar-clock-outline'}
                        size={20}
                        color={theme.colors.primary}
                      />
                    </View>
                    <View style={styles.rowTextCol}>
                      <Text style={styles.rowTitle}>{btn.title}</Text>
                      {btn.subtitle ? (
                        <Text style={styles.rowSubtitle}>{btn.subtitle}</Text>
                      ) : null}
                    </View>
                    <MaterialCommunityIcons
                      name="chevron-right"
                      size={22}
                      color={theme.colors.borderLight}
                    />
                  </TouchableOpacity>
                  <View style={styles.rowDivider} />
                </React.Fragment>
              ))}

            {/* Notification */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                Alert.alert('Notifications', 'Shift reminders and emergency broadcast alerts are active.');
              }}
              style={styles.listRow}
            >
              <View style={styles.rowIconContainer}>
                <MaterialCommunityIcons name="bell-outline" size={20} color={theme.colors.ink} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>Notification</Text>
                <Text style={styles.rowSubtitle}>Duty alerts & shift reminders</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={22} color={theme.colors.borderLight} />
            </TouchableOpacity>

            <View style={styles.rowDivider} />

            {/* Security & Biometrics */}
            <View style={styles.listRow}>
              <View style={styles.rowIconContainer}>
                <MaterialCommunityIcons name="face-recognition" size={20} color={theme.colors.ink} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>Security & Biometrics</Text>
                <Text style={styles.rowSubtitle}>
                  {biometricsEnabled
                    ? 'Face Authentication active for easy login'
                    : 'Register your face for easy login'}
                </Text>
              </View>
              <Switch
                value={biometricsEnabled}
                onValueChange={handleToggleBiometrics}
                trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
                thumbColor={Platform.OS === 'android' ? '#ffffff' : undefined}
              />
            </View>

            <View style={styles.rowDivider} />

            {/* Help Center */}
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                Alert.alert(
                  'RSG Help Center',
                  '24/7 Control Room Dispatch: +44 800 000 774\nEmail: control@regionsecurityguarding.co.uk'
                );
              }}
              style={styles.listRow}
            >
              <View style={styles.rowIconContainer}>
                <MaterialCommunityIcons name="help-circle-outline" size={20} color={theme.colors.ink} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>Help Center</Text>
                <Text style={styles.rowSubtitle}>Emergency contacts & guard guides</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={22} color={theme.colors.borderLight} />
            </TouchableOpacity>
          </View>
        </View>

        {/* ─── 5. Offline Storage Sync (Server endpoint option removed) ─── */}
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeaderLabel}>Offline Storage & Sync</Text>
          <View style={styles.cardGroup}>
            <View style={styles.listRow}>
              <View style={styles.rowIconContainer}>
                <MaterialCommunityIcons name="database-sync" size={20} color={theme.colors.ink} />
              </View>
              <View style={styles.rowTextCol}>
                <Text style={styles.rowTitle}>SQLite Offline Storage</Text>
                <Text style={styles.rowSubtitle}>
                  {queueItems.length > 0
                    ? `${queueItems.length} transactions recorded locally`
                    : 'All scan records synchronized'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={syncNow}
                disabled={isSyncing}
                style={[styles.syncButton, isSyncing && styles.syncButtonDisabled]}
              >
                {isSyncing ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.syncButtonText}>Sync Now</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* ─── 6. Sign Out Button ──────────────────────────────────── */}
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={handleLogout}
          style={styles.logoutButton}
        >
          <MaterialCommunityIcons name="logout" size={20} color={theme.colors.danger} />
          <Text style={styles.logoutButtonText}>Sign Out</Text>
        </TouchableOpacity>

        <Text style={styles.versionFooter}>
          Region Security Guarding • Terminal v1.0.0 (Build 2026)
        </Text>
      </ScrollView>

      {/* ─── Profile Modal (Detailed View) ───────────────────────── */}
      <Modal
        visible={profileModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setProfileModalVisible(false)}
      >
        <SafeAreaView style={styles.modalSafeArea} edges={['top', 'bottom', 'left', 'right']}>
          {/* Modal Header */}
          <View style={styles.modalHeader}>
            <TouchableOpacity
              onPress={() => setProfileModalVisible(false)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              style={styles.modalBackBtn}
            >
              <MaterialCommunityIcons name="chevron-left" size={28} color={theme.colors.ink} />
              <View style={styles.topBarLogoFrame}>
                <Image
                  source={require('../../assets/rsg-logo.png')}
                  style={styles.topBarLogoImage}
                  resizeMode="contain"
                />
              </View>
              <Text style={styles.modalHeaderTitle}>Profile</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setProfileModalVisible(false)}
              style={styles.modalCloseIconBtn}
            >
              <MaterialCommunityIcons name="close" size={22} color={theme.colors.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={styles.modalScrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Centered Large Profile Photo with Edit Badge */}
            <View style={styles.modalHeroBlock}>
              <View style={styles.heroAvatarContainer}>
                {renderAvatar(96, true)}
                <View style={styles.photoEditBadge}>
                  <MaterialCommunityIcons name="shield-check" size={14} color="#ffffff" />
                </View>
              </View>

              <Text style={styles.heroGreeting}>
                Hello-{user?.name ? user.name.replace(/\s+/g, '') : 'Officer'}
              </Text>
              <Text style={styles.heroEmail}>
                {user?.email || 'officer@regionsecurityguarding.co.uk'}
              </Text>
            </View>

            {/* Credential Action Card */}
            <View style={styles.modalActionCard}>
              <View style={styles.modalActionIconBox}>
                <MaterialCommunityIcons name="shield-check" size={22} color={theme.colors.primary} />
              </View>
              <View style={styles.modalActionTextCol}>
                <Text style={styles.modalActionTitle}>Official SIA Guard Credential</Text>
                <Text style={styles.modalActionSubtitle}>
                  Verified Frontline Guard Officer
                </Text>
              </View>
            </View>

            {/* 2-Column Grid Cards */}
            <View style={styles.gridRow}>
              <View style={styles.gridCard}>
                <View style={styles.gridCardTop}>
                  <View style={[styles.pillBadge, styles.pillSuccess]}>
                    <Text style={[styles.pillBadgeText, styles.pillSuccessText]}>ACTIVE</Text>
                  </View>
                  <MaterialCommunityIcons name="arrow-top-right" size={18} color={theme.colors.textDim} />
                </View>
                <Text style={styles.gridCardTitle}>Assigned Branch</Text>
                <Text style={styles.gridCardSub} numberOfLines={1}>
                  {user?.branch?.name || user?.branch_name || 'Central London Hub'}
                </Text>
              </View>

              <View style={styles.gridCard}>
                <View style={styles.gridCardTop}>
                  <View style={[styles.pillBadge, styles.pillNeutral]}>
                    <Text style={styles.pillBadgeText}>BADGE</Text>
                  </View>
                  <MaterialCommunityIcons name="card-account-details-outline" size={18} color={theme.colors.primary} />
                </View>
                <Text style={styles.gridCardTitle}>ID: {employeeId}</Text>
                <Text style={styles.gridCardSub} numberOfLines={1}>
                  {positionTitle}
                </Text>
              </View>
            </View>

            {/* Detailed Operational & Personal Credentials */}
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionHeaderLabel}>Officer Credentials & Information</Text>
              <View style={styles.cardGroup}>
                <View style={styles.detailRow}>
                  <View style={styles.detailIconBox}>
                    <MaterialCommunityIcons name="account-outline" size={18} color={theme.colors.ink} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={styles.detailLabel}>Full Name</Text>
                    <Text style={styles.detailValue}>{user?.name || 'Security Officer'}</Text>
                  </View>
                </View>

                <View style={styles.rowDivider} />

                <View style={styles.detailRow}>
                  <View style={styles.detailIconBox}>
                    <MaterialCommunityIcons name="badge-account-outline" size={18} color={theme.colors.ink} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={styles.detailLabel}>Employee ID</Text>
                    <Text style={styles.detailValue}>{employeeId}</Text>
                  </View>
                </View>

                <View style={styles.rowDivider} />

                <View style={styles.detailRow}>
                  <View style={styles.detailIconBox}>
                    <MaterialCommunityIcons name="briefcase-outline" size={18} color={theme.colors.ink} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={styles.detailLabel}>Position</Text>
                    <Text style={styles.detailValue}>{positionTitle}</Text>
                  </View>
                </View>

                <View style={styles.rowDivider} />

                <View style={styles.detailRow}>
                  <View style={styles.detailIconBox}>
                    <MaterialCommunityIcons name="shield-account-outline" size={18} color={theme.colors.ink} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={styles.detailLabel}>SIA Licence Number</Text>
                    <Text style={styles.detailValue}>{licenceNo}</Text>
                  </View>
                </View>

                <View style={styles.rowDivider} />

                <View style={styles.detailRow}>
                  <View style={styles.detailIconBox}>
                    <MaterialCommunityIcons name="calendar-clock-outline" size={18} color={theme.colors.ink} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={styles.detailLabel}>Licence Expiry Date</Text>
                    <Text style={styles.detailValue}>{licenceExpiry}</Text>
                  </View>
                </View>

                <View style={styles.rowDivider} />

                <View style={styles.detailRow}>
                  <View style={styles.detailIconBox}>
                    <MaterialCommunityIcons name="card-bulleted-outline" size={18} color={theme.colors.ink} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={styles.detailLabel}>BRP Expiry Date</Text>
                    <Text style={styles.detailValue}>{brpExpiry}</Text>
                  </View>
                </View>

                <View style={styles.rowDivider} />

                <View style={styles.detailRow}>
                  <View style={styles.detailIconBox}>
                    <MaterialCommunityIcons name="office-building" size={18} color={theme.colors.ink} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={styles.detailLabel}>Assigned Branch</Text>
                    <Text style={styles.detailValue}>
                      {user?.branch?.name || user?.branch_name || 'Central London Hub'}
                    </Text>
                  </View>
                </View>

                <View style={styles.rowDivider} />

                <View style={styles.detailRow}>
                  <View style={styles.detailIconBox}>
                    <MaterialCommunityIcons name="email-outline" size={18} color={theme.colors.ink} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={styles.detailLabel}>Official Email</Text>
                    <Text style={styles.detailValue}>{user?.email}</Text>
                  </View>
                </View>

                {user?.phone ? (
                  <>
                    <View style={styles.rowDivider} />
                    <View style={styles.detailRow}>
                      <View style={styles.detailIconBox}>
                        <MaterialCommunityIcons name="phone-outline" size={18} color={theme.colors.ink} />
                      </View>
                      <View style={styles.detailTextCol}>
                        <Text style={styles.detailLabel}>Contact Phone</Text>
                        <Text style={styles.detailValue}>{user.phone}</Text>
                      </View>
                    </View>
                  </>
                ) : null}

                {user?.date_of_birth ? (
                  <>
                    <View style={styles.rowDivider} />
                    <View style={styles.detailRow}>
                      <View style={styles.detailIconBox}>
                        <MaterialCommunityIcons name="calendar-account" size={18} color={theme.colors.ink} />
                      </View>
                      <View style={styles.detailTextCol}>
                        <Text style={styles.detailLabel}>Date of Birth</Text>
                        <Text style={styles.detailValue}>{user.date_of_birth}</Text>
                      </View>
                    </View>
                  </>
                ) : null}
              </View>
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setProfileModalVisible(false)}
              style={styles.modalCloseBtn}
            >
              <Text style={styles.modalCloseBtnText}>Done</Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* ─── Face Authentication Registration Modal (Pluggable) ─── */}
      <FaceAuthModal
        visible={showFaceRegisterModal}
        mode="register"
        currentUser={user}
        currentToken={token}
        onClose={() => setShowFaceRegisterModal(false)}
        onSuccess={handleFaceRegistered}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f6f7f9',
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#f6f7f9',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  topBarLogoFrame: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 6,
  },
  topBarLogoImage: {
    width: '100%',
    height: '100%',
  },
  topBarTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#111111',
    letterSpacing: -0.3,
  },
  profileBadgeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 40,
  },

  /* ─── 1. First Card with Photo (Profile Card) ─── */
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 14,
    marginBottom: 12,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#edf0f4',
  },
  avatarWrap: {
    width: 62,
    height: 62,
    borderRadius: 14,
    overflow: 'hidden',
    marginRight: 14,
    backgroundColor: '#e2e8f0',
  },
  initialsAvatar: {
    backgroundColor: '#111111',
    justifyContent: 'center',
    alignItems: 'center',
  },
  initialsText: {
    color: '#ffffff',
    fontWeight: '800',
  },
  profileInfoCol: {
    flex: 1,
    justifyContent: 'center',
  },
  profileName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111111',
    letterSpacing: -0.2,
    marginBottom: 3,
  },
  positionBadge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(235, 5, 5, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 4,
  },
  positionText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#eb0505',
    textTransform: 'uppercase',
  },
  employeeIdText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#52525b',
    marginBottom: 4,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  viewProfileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewProfileText: {
    fontSize: 12,
    color: '#71717a',
    fontWeight: '500',
  },

  /* Circular completion 100% badge matching reference */
  completionRingContainer: {
    paddingLeft: 8,
  },
  completionRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2.5,
    borderColor: '#eb0505',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(235, 5, 5, 0.04)',
  },
  completionPercent: {
    fontSize: 11,
    fontWeight: '800',
    color: '#eb0505',
  },

  /* ─── 2. Official SIA Guard Credential Banner ─── */
  actionBannerCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
    borderWidth: 1,
    borderColor: '#edf0f4',
  },
  actionBannerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  actionBannerIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(235, 5, 5, 0.08)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  actionBannerTitleCol: {
    flex: 1,
  },
  actionBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 2,
  },
  actionBannerSubtitle: {
    fontSize: 11,
    color: '#71717a',
  },
  bannerDetailsGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: '#edf2f7',
  },
  bannerDetailItem: {
    flex: 1,
    alignItems: 'center',
  },
  bannerDetailLabel: {
    fontSize: 9.5,
    fontWeight: '600',
    color: '#71717a',
    marginBottom: 3,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  bannerDetailValue: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#111111',
    textAlign: 'center',
  },
  bannerDetailDivider: {
    width: 1,
    height: 24,
    backgroundColor: '#e2e8f0',
  },

  /* ─── 3. 2-Column Grid Row ─── */
  gridRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  gridCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
    borderWidth: 1,
    borderColor: '#edf0f4',
  },
  gridCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  pillBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pillBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  pillSuccess: {
    backgroundColor: 'rgba(5, 150, 105, 0.1)',
  },
  pillSuccessText: {
    color: '#059669',
  },
  pillWarning: {
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
  },
  pillWarningText: {
    color: '#d97706',
  },
  pillNeutral: {
    backgroundColor: '#f1f5f9',
  },
  gridCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 2,
  },
  gridCardSub: {
    fontSize: 11,
    color: '#71717a',
  },

  /* ─── Section Blocks & Card Groups ─── */
  sectionBlock: {
    marginBottom: 16,
  },
  sectionHeaderLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#52525b',
    marginBottom: 8,
    paddingLeft: 4,
  },
  cardGroup: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
    borderWidth: 1,
    borderColor: '#edf0f4',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 14,
  },
  rowIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#f4f4f5',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  rowTextCol: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 2,
  },
  rowSubtitle: {
    fontSize: 12,
    color: '#71717a',
  },
  rowDivider: {
    height: 1,
    backgroundColor: '#f4f4f5',
    marginLeft: 62,
  },
  badgeChevronRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pinkPillBadge: {
    backgroundColor: '#eb0505',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    minWidth: 20,
    alignItems: 'center',
  },
  pinkPillText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
  },
  syncButton: {
    backgroundColor: '#111111',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  syncButtonDisabled: {
    opacity: 0.6,
  },
  syncButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },

  /* ─── Sign Out Button ─── */
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: 'rgba(235, 5, 5, 0.25)',
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 4,
    marginBottom: 14,
  },
  logoutButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#eb0505',
  },
  versionFooter: {
    fontSize: 11,
    color: '#a1a1aa',
    textAlign: 'center',
    marginTop: 4,
  },

  /* ─── Modal Styles ─── */
  modalSafeArea: {
    flex: 1,
    backgroundColor: '#f6f7f9',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#f6f7f9',
  },
  modalBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  modalHeaderTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#111111',
    letterSpacing: -0.3,
  },
  modalCloseIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  modalScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 40,
  },
  modalHeroBlock: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  heroAvatarContainer: {
    position: 'relative',
    marginBottom: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 4,
  },
  photoEditBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#059669',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2.5,
    borderColor: '#ffffff',
  },
  heroGreeting: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111111',
    marginBottom: 4,
  },
  heroEmail: {
    fontSize: 13,
    color: '#71717a',
  },
  modalActionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
    borderWidth: 1,
    borderColor: '#edf0f4',
  },
  modalActionIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(235, 5, 5, 0.08)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  modalActionTextCol: {
    flex: 1,
  },
  modalActionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111111',
    marginBottom: 2,
  },
  modalActionSubtitle: {
    fontSize: 11,
    color: '#71717a',
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  detailIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#f4f4f5',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  detailTextCol: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 11,
    color: '#71717a',
    marginBottom: 2,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#111111',
  },
  modalCloseBtn: {
    backgroundColor: '#111111',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  modalCloseBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 15,
  },
});
