/**
 * Region Security Guarding (RSG) Mobile Theme Tokens
 * White background (#ffffff) with Red (#eb0505) & Black (#111111) design and onClick colors.
 * Define colors once here; never hardcode hex values elsewhere.
 */

export const theme = {
  colors: {
    // Brand Core (Red & Black design + onClick accents)
    primary: '#eb0505',
    primaryHover: '#c80404',
    primaryActive: '#b30404',
    primaryMuted: 'rgba(235, 5, 5, 0.10)',
    primaryBorder: 'rgba(235, 5, 5, 0.35)',

    // Black / Ink accents (design & onClick press states)
    ink: '#111111',
    inkHover: '#262626',
    inkMuted: 'rgba(17, 17, 17, 0.06)',
    inkBorder: 'rgba(17, 17, 17, 0.18)',
    black: '#000000',

    // Surfaces & Backgrounds (Pure White base)
    background: '#ffffff',
    backgroundDarker: '#f5f6f8',
    surface: '#ffffff',
    surfaceHover: '#f3f4f6',
    surfaceHighlight: '#4a4a4a',
    surfaceTranslucent: 'rgba(255, 255, 255, 0.96)',

    // Borders & Dividers
    border: '#e5e7eb',
    borderLight: '#d1d5db',

    // Text & Content
    text: '#111111',
    textMuted: '#52525b',
    textDim: '#71717a',
    textOnPrimary: '#ffffff',
    textOnInk: '#ffffff',

    // Shadow & Overlays
    shadow: '#0f172a',
    overlayDark: 'rgba(0, 0, 0, 0.45)',
    overlayHeavy: 'rgba(0, 0, 0, 0.85)',
    overlayPill: 'rgba(0, 0, 0, 0.65)',

    // Functional & Status Indicators
    success: '#059669',
    successBg: 'rgba(5, 150, 105, 0.10)',
    successBorder: 'rgba(5, 150, 105, 0.35)',
    welfareBadgeBg: '#05976a',
    warning: '#d97706',
    warningBg: 'rgba(217, 119, 6, 0.12)',
    warningBorder: 'rgba(217, 119, 6, 0.35)',
    danger: '#eb0505',
    dangerBg: 'rgba(235, 5, 5, 0.10)',
    dangerBorder: 'rgba(235, 5, 5, 0.35)',
    info: '#111111',
    infoBg: 'rgba(17, 17, 17, 0.06)',
    infoBorder: 'rgba(17, 17, 17, 0.18)',

    // Floating Navigation Bar (Black pill capsule + red scoop accent matching custom UI)
    navBarBackground: '#0d0d0d',
    navBarBorder: 'rgba(255, 255, 255, 0.08)',
    navBarAura: 'rgba(235, 5, 5, 0.45)',
    navBarAuraSoft: 'rgba(235, 5, 5, 0.20)',
    navBarInactiveIcon: '#ffffff',
    navBarInactiveText: '#a1a1aa',
    navBarActive: '#eb0505',
    navBarShadow: '#000000',
    navBarQrBorder: 'rgba(255, 255, 255, 0.25)',
    navBarRedWave: '#eb0505',

    // Home Screen Header (Curved black wave + red ribbon accent matching reference mockup)
    homeHeaderBackground: '#000000',
    homeHeaderTitle: '#ffffff',
    homeHeaderSubtitle: '#9ca3af',
    homeHeaderRedAccent: '#eb0505',
    homeHeaderGlow: 'rgba(235, 5, 5, 0.35)',
    homeHeaderLogoBg: '#ffffff',
    homeHeaderLogoBorder: 'rgba(255, 255, 255, 0.4)',
    homeHeaderLogoGlow: 'rgba(255, 255, 255, 0.25)',

    // Home Date Strip (Black default cards + Red on-press/selected)
    dateStripDefaultBg: '#111111',
    dateStripDefaultBorder: '#27272a',
    dateStripDefaultText: '#ffffff',
    dateStripDefaultWeekday: '#a1a1aa',
    dateStripActiveBg: '#eb0505',
    dateStripActiveBorder: '#eb0505',
    dateStripActiveText: '#ffffff',
    dateStripActiveWeekday: '#ffffff',

    // Geofence Range Card (Pure black capsule with glowing red accent bar)
    geoCardBg: '#000000',
    geoCardBorder: '#262626',
    geoCardShadow: '#000000',
    geoCardPinBg: '#ffffff',
    geoCardPinIcon: '#000000',
    geoCardTitle: '#ffffff',
    geoCardSubtitle: '#9ca3af',
    geoCardGpsText: '#ffffff',
    geoCardGpsDot: '#eb0505',
    geoCardGpsLiveBg: 'rgba(34, 197, 94, 0.14)',
    geoCardGpsLiveDot: '#22c55e',
    geoCardGpsLiveText: '#4ade80',
    geoCardGpsErrorBg: 'rgba(235, 5, 5, 0.14)',
    geoCardGpsErrorText: '#f87171',
    geoCardGpsLocatingBg: 'rgba(217, 119, 6, 0.14)',
    geoCardGpsLocatingText: '#fbbf24',
    geoCardInsetBg: '#141414',
    geoCardInsetBorder: '#262626',
    geoCardActionBtnBg: '#eb0505',
    geoCardActionBtnIcon: '#ffffff',
    geoCardDistanceText: '#e4e4e7',
    geoCardAccuracyText: '#d4d4d8',
    geoCardRefreshBg: 'rgba(255, 255, 255, 0.04)',
    geoCardRefreshIcon: '#ffffff',
    geoCardMeterTrack: 'rgba(255, 255, 255, 0.12)',
    geoCardOutOfRangeText: '#ef4444',
    geoCardInRangeText: '#4ade80',
    geoCardBottomBar: '#eb0505',
    geoCardBottomBarGlow: 'rgba(235, 5, 5, 0.65)',

    // Floating Leave Action Button (matching reference mockup styling)
    leaveAction: '#eb0505',
    leaveActionHover: '#eb0505',
  },

  // Dedicated palette for the Login screen (black & red curved header + light auth card)
  loginColors: {
    // Top Header Banner
    headerBackground: '#000000',
    headerGlow: 'rgba(235, 5, 5, 0.14)',
    headerAccent: '#eb0505',
    headerTitle: '#ffffff',
    headerSubtitle: '#d1d5db',
    logoBadgeBackground: '#ffffff',
    logoBadgeBorder: 'rgba(255, 255, 255, 0.2)',

    // Page Background
    pageBackground: '#f3f4f6',

    // Auth Card
    cardBackground: '#ffffff',
    cardBorder: '#e5e7eb',
    cardShadow: '#0f172a',
    shieldBadgeBg: '#fde8ea',
    shieldBadgeIcon: '#c80404',
    cardTitle: '#111827',
    cardSubtitle: '#6b7280',

    // Form Fields
    labelText: '#1f2937',
    labelIcon: '#374151',
    inputBackground: '#f3f4f6',
    inputBorder: '#e2e5ea',
    inputBorderFocused: '#eb0505',
    inputText: '#111827',
    inputPlaceholder: '#9ca3af',
    inputIcon: '#6b7280',

    // Buttons
    primaryButtonBg: '#eb0505',
    primaryButtonShadow: '#eb0505',
    primaryButtonText: '#ffffff',
    secondaryButtonBg: '#ffffff',
    secondaryButtonBorder: '#d1d5db',
    secondaryButtonText: '#111827',

    // Alerts
    errorBg: '#fef2f2',
    errorBorder: '#fecaca',
    errorText: '#b91c1c',
  },

  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    base: 16,
    lg: 20,
    xl: 24,
    xxl: 32,
    giant: 48,
  },

  borderRadius: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    full: 9999,
  },

  typography: {
    fontSizes: {
      xs: 11,
      sm: 13,
      base: 15,
      md: 17,
      lg: 20,
      xl: 24,
      xxl: 30,
      hero: 38,
    },
    lineHeights: {
      tight: 1.2,
      normal: 1.4,
      relaxed: 1.6,
    },
  },

  touchTargets: {
    minHeight: 48,
    buttonLg: 56,
    clockButton: 64,
  },
} as const;

export const loginColors = theme.loginColors;

export type Theme = typeof theme;
