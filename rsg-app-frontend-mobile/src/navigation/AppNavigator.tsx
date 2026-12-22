import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { navigationRef } from './navigationRef';
import {
  createBottomTabNavigator,
  BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import Svg, { Path, Rect } from 'react-native-svg';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { offlineDb } from '../services/database';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { theme } from '../theme';
import { SplashScreen } from '../screens/SplashScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { AppLockScreen } from '../screens/AppLockScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { CalendarScreen } from '../screens/CalendarScreen';
import { PatrolScreen } from '../screens/PatrolScreen';
import { RotaScreen } from '../screens/RotaScreen';
import { InsightsScreen } from '../screens/InsightsScreen';
import { MoreScreen } from '../screens/MoreScreen';
import { OccurrenceBookScreen } from '../plugins/occurrence-book';
import { getPluginScreens, getPluginTabs, getPluginRootOverlays, getPluginAppOverlays } from '../plugins';
import { SosTriggerModal } from '../plugins/sos';

interface NavIconProps {
  color: string;
  size?: number;
  isFocused?: boolean;
}

/** 1. Home Icon matching the custom navbar logo artwork */
const HomeNavIcon: React.FC<NavIconProps> = ({ color, size = 24, isFocused = false }) => (
  <Svg width={size} height={size} viewBox="0 0 28 28" fill="none">
    <Path
      d="M18.5 5.5V8.8M21 6.8V11.2"
      stroke={color}
      strokeWidth={isFocused ? 2.4 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M3.5 13.2L13.1 4.6C13.6 4.1 14.4 4.1 14.9 4.6L24.5 13.2"
      stroke={color}
      strokeWidth={isFocused ? 2.4 : 2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M6 12.8V22C6 23.1 6.9 24 8 24H20C21.1 24 22 23.1 22 22V12.8"
      stroke={color}
      strokeWidth={isFocused ? 2.4 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M11.5 24V18.5C11.5 17.1 12.6 16 14 16C15.4 16 16.5 17.1 16.5 18.5V24"
      stroke={color}
      strokeWidth={isFocused ? 2.4 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

/** 2. Calendar Icon matching the user's reference image:
 * Solid rounded header bar with dual loop rings, and 3-row grid blocks.
 */
const CalendarNavIcon: React.FC<NavIconProps> = ({ color, size = 24, isFocused = false }) => (
  <Svg width={size} height={size} viewBox="0 0 28 28" fill="none">
    {/* Calendar Outer Rounded Border */}
    <Rect
      x="3.5"
      y="5"
      width="21"
      height="20"
      rx="5"
      stroke={color}
      strokeWidth={isFocused ? 2.5 : 2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Solid Header Bar */}
    <Path
      d="M3.5 11.2H24.5V9.5C24.5 7 22.5 5 20 5H8C5.5 5 3.5 7 3.5 9.5V11.2Z"
      fill={color}
    />

    {/* Dual Top Hanging Posts / Rings */}
    <Rect
      x="7.5"
      y="2.5"
      width="2.8"
      height="6"
      rx="1.4"
      fill="#0d0d0d"
      stroke={color}
      strokeWidth={1.8}
    />
    <Rect
      x="17.7"
      y="2.5"
      width="2.8"
      height="6"
      rx="1.4"
      fill="#0d0d0d"
      stroke={color}
      strokeWidth={1.8}
    />

    {/* Calendar Grid Day Blocks (Exact 3-Row Pattern from Reference Image) */}
    {/* Row 1 (Cols 2, 3, 4 - empty at col 1) */}
    <Rect x="10.8" y="13.2" width="2.4" height="2.4" rx="0.5" fill={color} />
    <Rect x="14.8" y="13.2" width="2.4" height="2.4" rx="0.5" fill={color} />
    <Rect x="18.8" y="13.2" width="2.4" height="2.4" rx="0.5" fill={color} />

    {/* Row 2 (Cols 1, 2, 3, 4) */}
    <Rect x="6.8" y="16.8" width="2.4" height="2.4" rx="0.5" fill={color} />
    <Rect x="10.8" y="16.8" width="2.4" height="2.4" rx="0.5" fill={color} />
    <Rect x="14.8" y="16.8" width="2.4" height="2.4" rx="0.5" fill={color} />
    <Rect x="18.8" y="16.8" width="2.4" height="2.4" rx="0.5" fill={color} />

    {/* Row 3 (Cols 1, 2, 3, 4) */}
    <Rect x="6.8" y="20.4" width="2.4" height="2.4" rx="0.5" fill={color} />
    <Rect x="10.8" y="20.4" width="2.4" height="2.4" rx="0.5" fill={color} />
    <Rect x="14.8" y="20.4" width="2.4" height="2.4" rx="0.5" fill={color} />
    <Rect x="18.8" y="20.4" width="2.4" height="2.4" rx="0.5" fill={color} />
  </Svg>
);

/** 3. Shift (Briefcase) Icon matching the custom navbar logo artwork */
const ShiftNavIcon: React.FC<NavIconProps> = ({ color, size = 24, isFocused = false }) => (
  <Svg width={size} height={size} viewBox="0 0 28 28" fill="none">
    <Path
      d="M10 8.5V6.8C10 5.5 11 4.5 12.3 4.5H15.7C17 4.5 18 5.5 18 6.8V8.5"
      stroke={color}
      strokeWidth={isFocused ? 2.4 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Rect
      x="3.5"
      y="8.5"
      width="21"
      height="15.5"
      rx="4.5"
      stroke={color}
      strokeWidth={isFocused ? 2.4 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path
      d="M3.5 14.5C6 15.5 9 15.5 11 15.5M17 15.5C19 15.5 22 15.5 24.5 14.5"
      stroke={color}
      strokeWidth={isFocused ? 2 : 1.7}
      strokeLinecap="round"
    />
    <Rect
      x="11.2"
      y="13"
      width="5.6"
      height="4.8"
      rx="1.3"
      stroke={color}
      strokeWidth={isFocused ? 2 : 1.8}
      fill={isFocused ? color : 'none'}
      fillOpacity={isFocused ? 0.25 : 0}
    />
  </Svg>
);

/** 4. Logs (Clipboard) Icon matching the user's reference image:
 * Rounded clipboard with top clip and 3 rounded horizontal lines.
 */
const LogsNavIcon: React.FC<NavIconProps> = ({ color, size = 24, isFocused = false }) => (
  <Svg width={size} height={size} viewBox="0 0 28 28" fill="none">
    {/* Clipboard Board Body with Top Cutout */}
    <Path
      d="M9.2 7H7.5C5.8 7 4.5 8.3 4.5 10V22.2C4.5 24 5.8 25.5 7.5 25.5H20.5C22.2 25.5 23.5 24 23.5 22.2V10C23.5 8.3 22.2 7 20.5 7H18.8"
      stroke={color}
      strokeWidth={isFocused ? 2.6 : 2.3}
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Top Clip (Dome + Trapezoid Clamp) */}
    <Path
      d="M10 7.8L11.2 4.2C11.5 3.3 12.3 2.7 13.2 2.7H14.8C15.7 2.7 16.5 3.3 16.8 4.2L18 7.8C18.3 8.6 17.7 9.5 16.8 9.5H11.2C10.3 9.5 9.7 8.6 10 7.8Z"
      fill={color}
    />

    {/* 3 Bold Horizontal Pill Lines */}
    <Path
      d="M9.5 13H18.5M9.5 17H18.5M9.5 21H18.5"
      stroke={color}
      strokeWidth={isFocused ? 2.6 : 2.3}
      strokeLinecap="round"
    />
  </Svg>
);

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const getTabIconName = (routeName: string, isFocused: boolean): IconName => {
  switch (routeName) {
    case 'Home':
      return isFocused ? 'home' : 'home-variant-outline';
    case 'Calendar':
      return isFocused ? 'calendar-month' : 'calendar-month-outline';
    case 'Patrol':
      return 'qrcode-scan';
    case 'Rota':
      return isFocused ? 'briefcase' : 'briefcase-outline';
    case 'OccurrenceBook':
      return isFocused ? 'notebook' : 'notebook-outline';
    case 'Insights':
      return 'chart-bar';
    default: {
      const pluginTab = getPluginTabs().find((t) => t.name === routeName);
      if (pluginTab?.iconName) {
        return pluginTab.iconName as IconName;
      }
      return 'circle-outline';
    }
  }
};

const renderNavIcon = (routeName: string, isFocused: boolean, color: string) => {
  switch (routeName) {
    case 'Home':
      return <HomeNavIcon color={color} size={24} isFocused={isFocused} />;
    case 'Calendar':
      return <CalendarNavIcon color={color} size={24} isFocused={isFocused} />;
    case 'Rota':
      return <ShiftNavIcon color={color} size={24} isFocused={isFocused} />;
    case 'OccurrenceBook':
      return <LogsNavIcon color={color} size={24} isFocused={isFocused} />;
    default: {
      const iconName = getTabIconName(routeName, isFocused);
      return <MaterialCommunityIcons name={iconName} size={23} color={color} />;
    }
  }
};

const isActiveAttendanceRecord = (att: any): boolean =>
  Boolean(att && (att.status === 'checked_in' || att.status === 'in_progress') && !att.check_out_at);

const CustomTabBar: React.FC<BottomTabBarProps> = ({
  state,
  descriptors,
  navigation,
  insets,
}) => {
  const { user } = useAuth();
  const [sosModalVisible, setSosModalVisible] = useState(false);
  const [activeAttendance, setActiveAttendance] = useState<any | null>(null);
  const isCheckedIn = isActiveAttendanceRecord(activeAttendance);
  const { isUnfolded, tabBarMaxWidth } = useResponsiveLayout();

  useEffect(() => {
    let mounted = true;

    const applyAttendance = (att: any) => {
      if (!mounted) return;
      if (isActiveAttendanceRecord(att)) {
        setActiveAttendance(att);
      } else {
        setActiveAttendance(null);
        setSosModalVisible(false);
      }
    };

    const unsubscribe = offlineDb.subscribeCache('active_attendance', applyAttendance);

    // Sync initial check-in status from server (with offline cache fallback)
    api
      .getCurrentAttendance()
      .then((att) => applyAttendance(att))
      .catch(async () => {
        const cached = await offlineDb.getCache<any>('active_attendance');
        applyAttendance(cached);
      });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [user?.id]);

  const handlePress = (route: (typeof state.routes)[number], isFocused: boolean) => {
    const event = navigation.emit({
      type: 'tabPress',
      target: route.key,
      canPreventDefault: true,
    });

    if (!isFocused && !event.defaultPrevented) {
      navigation.navigate(route.name, route.params);
    }
  };

  const handleLongPress = (routeKey: string) => {
    navigation.emit({
      type: 'tabLongPress',
      target: routeKey,
    });
  };

  const renderTabItem = (route: (typeof state.routes)[number], index: number) => {
    const isFocused = state.index === index;
    const { options } = descriptors[route.key];
    const label =
      typeof options.tabBarLabel === 'string'
        ? options.tabBarLabel
        : options.title ?? route.name;

    const iconName = getTabIconName(route.name, isFocused);
    const tintColor = isFocused ? theme.colors.navBarActive : theme.colors.navBarInactiveIcon;
    const labelColor = isFocused ? theme.colors.navBarActive : theme.colors.navBarInactiveText;

    return (
      <Pressable
        key={route.key}
        accessibilityRole="button"
        accessibilityState={isFocused ? { selected: true } : {}}
        accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
        onPress={() => handlePress(route, isFocused)}
        onLongPress={() => handleLongPress(route.key)}
        style={({ pressed }) => [
          styles.tabItem,
          pressed && styles.tabItemPressed,
        ]}
      >
        {renderNavIcon(route.name, isFocused, tintColor)}
        <Text
          numberOfLines={1}
          style={[
            styles.tabBarLabel,
            { color: labelColor },
            isFocused && styles.tabBarLabelActive,
          ]}
        >
          {label}
        </Text>

        {/* Active horizontal red line indicator directly under the label */}
        <View
          style={[
            styles.activeUnderline,
            isFocused && styles.activeUnderlineVisible,
          ]}
        />
      </Pressable>
    );
  };

  const bottomInset = Math.max(insets.bottom, 12);

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.tabBarWrapper,
        { paddingBottom: bottomInset },
      ]}
    >
      {/* Solid safe-area backdrop so scrolled text never peeks below the floating pill */}
      <View
        pointerEvents="none"
        style={[
          styles.tabBarBottomMask,
          { height: bottomInset + 22 },
        ]}
      />

      {/* Centered container: full-width on phone, maxWidth-constrained on unfolded foldables */}
      <View
        pointerEvents="box-none"
        style={[
          styles.tabBarInner,
          isUnfolded && { maxWidth: tabBarMaxWidth, alignSelf: 'center' },
        ]}
      >
        {/* Main Floating Black Pill Bar */}
        <View style={styles.tabBarSurface}>
          {/* Left items: Home (0), Calendar (1) */}
          {state.routes.slice(0, 2).map((route, idx) => renderTabItem(route, idx))}

          {/* Center Spacer for Floating SOS Action Button */}
          <View key="center-spacer" style={styles.centerSpacer} />

          {/* Right items: Shift / Rota (2), Insights (3), plus any plugin tabs */}
          {state.routes.slice(2).map((route, idx) => renderTabItem(route, idx + 2))}
        </View>

        {/* Center Raised Red SOS Action Button (dimmed & disabled until check-in) */}
        <View pointerEvents="box-none" style={styles.floatingButtonOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Emergency SOS Panic"
            accessibilityState={{ disabled: !isCheckedIn }}
            disabled={!isCheckedIn}
            onPress={() => {
              if (!isCheckedIn) return;
              setSosModalVisible(true);
            }}
            style={({ pressed }) => [
              styles.floatingSosButton,
              !isCheckedIn && styles.floatingSosButtonDisabled,
              isCheckedIn && pressed && styles.floatingSosButtonPressed,
            ]}
          >
            <Text style={styles.floatingSosButtonText}>SOS</Text>
          </Pressable>
        </View>
      </View>

      {/* SOS Trigger & Emergency Console Modal */}
      {isCheckedIn && (
        <SosTriggerModal
          visible={sosModalVisible}
          onClose={() => setSosModalVisible(false)}
          activeShift={activeAttendance?.shift}
        />
      )}
    </View>
  );
};

const MainTabs: React.FC = () => {
  return (
    <Tab.Navigator
      tabBar={(props) => <CustomTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarShowLabel: false,
        tabBarStyle: {
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: 'transparent',
          borderTopWidth: 0,
          elevation: 0,
          shadowOpacity: 0,
        },
        sceneStyle: { backgroundColor: theme.colors.background },
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{ tabBarLabel: 'Home' }}
      />

      <Tab.Screen
        name="Calendar"
        component={CalendarScreen}
        options={{ tabBarLabel: 'Calendar' }}
      />

      <Tab.Screen
        name="Rota"
        component={RotaScreen}
        options={{ tabBarLabel: 'Shift', tabBarAccessibilityLabel: 'Shift Rota' }}
      />

      <Tab.Screen
        name="OccurrenceBook"
        component={OccurrenceBookScreen}
        options={{
          tabBarLabel: 'Logs',
          tabBarAccessibilityLabel: 'Daily Occurrence Book',
        }}
      />

      {/* Dynamic Plugin Tabs */}
      {getPluginTabs().map((tab) => (
        <Tab.Screen
          key={tab.name}
          name={tab.name}
          component={tab.component}
          options={{
            tabBarLabel: tab.label,
            tabBarAccessibilityLabel: tab.accessibilityLabel || tab.label,
          }}
        />
      ))}
    </Tab.Navigator>
  );
};

export const AppNavigator: React.FC = () => {
  const { isAuthenticated, isLoading, isLocked, needsPinSetup } = useAuth();
  const [isSplashComplete, setIsSplashComplete] = useState(false);

  if (!isSplashComplete) {
    return (
      <SplashScreen
        isReady={!isLoading}
        onFinish={() => setIsSplashComplete(true)}
      />
    );
  }

  if (isAuthenticated && needsPinSetup) {
    return (
      <View style={{ flex: 1 }}>
        <AppLockScreen mode="setup" />
      </View>
    );
  }

  if (isAuthenticated && isLocked) {
    return (
      <View style={{ flex: 1 }}>
        <AppLockScreen mode="unlock" />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <NavigationContainer ref={navigationRef}>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {isAuthenticated ? (
            <>
              <Stack.Screen name="Main" component={MainTabs} />
              <Stack.Screen name="Patrol" component={PatrolScreen} />
              <Stack.Screen name="Insights" component={InsightsScreen} />
              <Stack.Screen name="More" component={MoreScreen} />
              {getPluginScreens().map((screen) => (
                <Stack.Screen
                  key={screen.name}
                  name={screen.name}
                  component={screen.component}
                  options={screen.options || { headerShown: false }}
                />
              ))}
            </>
          ) : (
            <Stack.Screen name="Login" component={LoginScreen} />
          )}
        </Stack.Navigator>
      </NavigationContainer>
      {isAuthenticated &&
        !isLocked &&
        !needsPinSetup &&
        getPluginRootOverlays().map((Overlay, idx) => (
          <Overlay key={`plugin-overlay-${idx}`} />
        ))}
      {getPluginAppOverlays().map((Overlay, idx) => (
        <Overlay key={`plugin-app-overlay-${idx}`} />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: theme.colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabBarWrapper: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 14,
    borderWidth: 0,
    elevation: 0,
    shadowOpacity: 0,
  },
  tabBarBottomMask: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: theme.colors.background,
  },
  tabBarInner: {
    width: '100%',
    position: 'relative',
  },
  tabBarSurface: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.navBarBackground,
    borderRadius: 34,
    height: 64,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: theme.colors.navBarBorder,
    shadowColor: theme.colors.navBarShadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 12,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    minHeight: 52,
  },
  tabItemPressed: {
    opacity: 0.75,
  },
  tabBarLabel: {
    fontSize: 10.5,
    fontWeight: '500',
    marginTop: 2,
    letterSpacing: -0.1,
  },
  tabBarLabelActive: {
    fontWeight: '700',
  },
  activeUnderline: {
    width: 26,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: 'transparent',
    marginTop: 3,
  },
  activeUnderlineVisible: {
    backgroundColor: theme.colors.navBarActive,
  },
  centerSpacer: {
    width: 66,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingButtonOverlay: {
    position: 'absolute',
    top: -18,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 99,
    elevation: 24,
  },
  floatingSosButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.colors.primary,
    borderWidth: 2,
    borderColor: theme.colors.navBarQrBorder || '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.95,
    shadowRadius: 16,
    elevation: 24,
  },
  floatingSosButtonPressed: {
    transform: [{ scale: 0.94 }],
    backgroundColor: theme.colors.primaryHover || '#cc0404',
  },
  floatingSosButtonDisabled: {
    opacity: 0.4,
    shadowOpacity: 0.15,
    elevation: 4,
  },
  floatingSosButtonText: {
    color: theme.colors.textOnPrimary || '#ffffff',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
});
