import type { PageTutorial } from './types';

export const PAGE_TUTORIALS: Record<string, PageTutorial> = {
  Home: {
    pageKey: 'Home',
    pageLabel: 'HOME',
    steps: [
      {
        id: 'home-welcome',
        title: 'RSG Guard Terminal',
        description:
          'Quick guide to every button on your Home screen. Each new page you open will also show its button guide on your first visit.',
        iconName: 'shield-check',
        target: 'center',
      },
      {
        id: 'home-qr',
        title: 'QR Patrol Button',
        description:
          'Tap this button to open the camera and scan site checkpoint QR codes during your patrol.',
        iconName: 'qrcode-scan',
        target: 'home_qr_btn',
      },
      {
        id: 'home-profile',
        title: 'Profile & Settings Button',
        description:
          'Tap this button to open Settings, My Pay, Reset PIN, 3x Power SOS, and Help & Support.',
        iconName: 'account-circle',
        target: 'home_profile_btn',
      },
      {
        id: 'home-dates',
        title: 'Date Selector',
        description:
          'Tap any date here to view that day’s check-in, check-out, and break records.',
        iconName: 'calendar-today',
        target: 'home_date_strip',
      },
      {
        id: 'home-break',
        title: 'Break Time Button',
        description:
          'Tap START when your break begins and tap STOP when you return to duty.',
        iconName: 'silverware-fork-knife',
        target: 'home_break_btn',
      },
      {
        id: 'home-total-days',
        title: 'Total Days Button',
        description:
          'Tap this card to open Attendance Insights and view your monthly working days.',
        iconName: 'calendar-check-outline',
        target: 'home_total_days_btn',
      },
      {
        id: 'home-swipe',
        title: 'Swipe to Check In / Out',
        description:
          'Slide this button to the right to Check In at shift start, and slide again to Clock Out when finished.',
        iconName: 'gesture-swipe-right',
        target: 'home_swipe_btn',
      },
      {
        id: 'home-gps-refresh',
        title: 'Refresh GPS Button',
        description:
          'Tap this button to update your live GPS distance to the site geofence before checking in.',
        iconName: 'refresh',
        target: 'home_refresh_gps_btn',
      },
      {
        id: 'home-sos',
        title: 'Emergency SOS Button',
        description:
          'Tap this red button in an emergency (once checked in) to alert the Control Room with your live GPS.',
        iconName: 'alert-octagon',
        target: 'sos_btn',
      },
      {
        id: 'home-tabs',
        title: 'Bottom Navigation Bar',
        description:
          'Tap these tabs to switch between Home, Calendar, Shift Rota, and Occurrence Book Logs.',
        iconName: 'view-dashboard',
        target: 'bottom_tabs_bar',
      },
    ],
  },

  Calendar: {
    pageKey: 'Calendar',
    pageLabel: 'CALENDAR',
    steps: [
      {
        id: 'cal-overtime',
        title: 'Overtime Button',
        description:
          'Tap this button to view your assigned overtime shifts and overtime offers.',
        iconName: 'clock-plus-outline',
        target: 'cal_overtime_btn',
      },
      {
        id: 'cal-leaves',
        title: 'My Leaves Button',
        description:
          'Tap this button to check leave balances, apply for leave, or track request status.',
        iconName: 'calendar-account',
        target: 'cal_leaves_btn',
      },
      {
        id: 'cal-arrows',
        title: 'Month & Today Buttons',
        description:
          'Use the arrows to switch months, or tap Today to jump straight back to today’s date.',
        iconName: 'calendar-arrow-right',
        target: 'cal_month_arrows',
      },
      {
        id: 'cal-grid',
        title: 'Calendar Dates',
        description:
          'Tap any date to see that day’s shift, attendance times, or leave details below.',
        iconName: 'calendar-month',
        target: 'cal_grid',
      },
    ],
  },

  Rota: {
    pageKey: 'Rota',
    pageLabel: 'SHIFT ROTA',
    steps: [
      {
        id: 'rota-tabs',
        title: 'Shift Filter Buttons',
        description:
          'Tap All Shifts, Today’s Duty, or Upcoming to filter your assigned shifts.',
        iconName: 'briefcase-clock',
        target: 'rota_tabs',
      },
      {
        id: 'rota-insights',
        title: 'Shift Insights Button',
        description:
          'Tap this button to open Attendance Insights and view your working hours and stats.',
        iconName: 'chart-bar',
        target: 'rota_insights_btn',
      },
    ],
  },

  OccurrenceBook: {
    pageKey: 'OccurrenceBook',
    pageLabel: 'OCCURRENCE BOOK',
    steps: [
      {
        id: 'dob-tabs',
        title: 'Logs & Handovers Tabs',
        description:
          'Switch between Site Log Entries and Shift Handovers using these two buttons.',
        iconName: 'notebook-edit',
        target: 'dob_tabs',
      },
      {
        id: 'dob-add',
        title: '+ Add Entry Button',
        description:
          'Tap this button to create a new Occurrence Book entry or attach site photos.',
        iconName: 'plus-circle',
        target: 'dob_add_entry_btn',
      },
      {
        id: 'dob-search',
        title: 'Search & Filter Buttons',
        description:
          'Use Search or Filter to quickly find past log entries by OB number or category.',
        iconName: 'filter-variant',
        target: 'dob_search_filter',
      },
    ],
  },

  Patrol: {
    pageKey: 'Patrol',
    pageLabel: 'QR PATROL',
    steps: [
      {
        id: 'patrol-cam',
        title: 'QR Camera Scanner',
        description:
          'Point the camera at a site checkpoint QR code (tap Grant Camera Access if asked).',
        iconName: 'qrcode-scan',
        target: 'patrol_camera',
      },
      {
        id: 'patrol-manual',
        title: 'Manual Token Button',
        description:
          'Tap here if you need to enter a checkpoint token manually when a QR tag is damaged.',
        iconName: 'keyboard-outline',
        target: 'patrol_manual_entry',
      },
    ],
  },

  More: {
    pageKey: 'More',
    pageLabel: 'SETTINGS & PROFILE',
    steps: [
      {
        id: 'more-profile',
        title: 'View Profile Button',
        description:
          'Tap here to view your full officer profile, SIA Licence, and BRP expiry details.',
        iconName: 'badge-account-horizontal',
        target: 'more_profile_card',
      },
      {
        id: 'more-pay',
        title: 'My Pay Summary',
        description:
          'View your current weekly pay summary at a glance. To raise a pay query, open Help & Support.',
        iconName: 'cash-multiple',
        target: 'more_mypay_card',
      },
      {
        id: 'more-list',
        title: 'Security & Support Options',
        description:
          'Use these buttons to Reset PIN, set up 3x Power SOS, check Pending Sync, or contact Help & Support.',
        iconName: 'shield-key',
        target: 'more_menu_list',
      },
    ],
  },

  Insights: {
    pageKey: 'Insights',
    pageLabel: 'INSIGHTS',
    steps: [
      {
        id: 'insights-main',
        title: 'Attendance Insights',
        description:
          'Use this screen to review your total working days, hours logged, and monthly attendance breakdown.',
        iconName: 'chart-areaspline',
        target: 'main_area',
      },
    ],
  },

  MyPay: {
    pageKey: 'MyPay',
    pageLabel: 'MY PAY',
    steps: [
      {
        id: 'pay-main',
        title: 'Pay & Query Buttons',
        description:
          'Tap any pay period or day to see shift earnings, or tap Raise Pay Query to report a pay issue.',
        iconName: 'cash-multiple',
        target: 'top_action',
      },
    ],
  },

  MyLeaves: {
    pageKey: 'MyLeaves',
    pageLabel: 'LEAVES',
    steps: [
      {
        id: 'leaves-apply',
        title: '+ Apply Leave Button',
        description:
          'Tap this button to submit a new leave request with dates, reason, and optional attachment.',
        iconName: 'calendar-plus',
        target: 'leaves_apply_btn',
      },
      {
        id: 'leaves-filters',
        title: 'Status Filter Buttons',
        description:
          'Tap All, Pending, Approved, Rejected, or Cancelled to filter your leave requests.',
        iconName: 'filter-outline',
        target: 'leaves_filters',
      },
      {
        id: 'leaves-perms',
        title: 'Permissions & Cover Buttons',
        description:
          'Use Cover Requests or My Permissions below to manage short-hour permissions and overtime cover.',
        iconName: 'clock-check-outline',
        target: 'leaves_permissions',
      },
    ],
  },

  MyIncidents: {
    pageKey: 'MyIncidents',
    pageLabel: 'INCIDENTS',
    steps: [
      {
        id: 'incidents-main',
        title: 'Report Incident Button',
        description:
          'Tap to submit a new site incident report with severity and photos, or tap any item to view details.',
        iconName: 'alert-circle-outline',
        target: 'top_action',
      },
    ],
  },

  ReportIncident: {
    pageKey: 'ReportIncident',
    pageLabel: 'REPORT INCIDENT',
    steps: [
      {
        id: 'report-inc-main',
        title: 'Submit Incident Form',
        description:
          'Select category and severity, attach photos if needed, and tap Submit to send the report.',
        iconName: 'file-document-edit-outline',
        target: 'main_area',
      },
    ],
  },

  Notifications: {
    pageKey: 'Notifications',
    pageLabel: 'NOTIFICATIONS',
    steps: [
      {
        id: 'notif-main',
        title: 'Notification Items',
        description:
          'Tap any notification to open the related shift, leave, pay query, or alert directly.',
        iconName: 'bell-ring-outline',
        target: 'main_area',
      },
    ],
  },

  Permissions: {
    pageKey: 'Permissions',
    pageLabel: 'OVERTIME & PERMISSIONS',
    steps: [
      {
        id: 'perm-main',
        title: 'Overtime & Permission Actions',
        description:
          'Tap to accept/decline assigned overtime offers or submit a new permission request.',
        iconName: 'clock-alert-outline',
        target: 'ot_list',
      },
    ],
  },

  HelpSupport: {
    pageKey: 'HelpSupport',
    pageLabel: 'HELP & SUPPORT',
    steps: [
      {
        id: 'help-main',
        title: 'Submit Support Request',
        description:
          'Choose a request type, enter your reason, and tap Submit to send an unlock or help request.',
        iconName: 'lifebuoy',
        target: 'main_area',
      },
    ],
  },

  SosPowerShortcut: {
    pageKey: 'SosPowerShortcut',
    pageLabel: 'SOS SHORTCUT',
    steps: [
      {
        id: 'sos-power-main',
        title: '3x Power SOS Toggle',
        description:
          'Turn this switch ON to trigger an emergency SOS alert by pressing the Power button 3 times quickly.',
        iconName: 'power-standby',
        target: 'main_area',
      },
    ],
  },
};

export function resolvePageTutorialKey(routeName?: string): string | null {
  if (!routeName) return null;
  if (PAGE_TUTORIALS[routeName]) return routeName;
  if (routeName === 'Main') return 'Home';
  if (
    routeName === 'MyPayQueries' ||
    routeName === 'PayQueryDetail' ||
    routeName === 'RaisePayQuery'
  ) {
    return 'HelpSupport';
  }
  if (routeName === 'IncidentDetail' || routeName === 'PendingUploads') {
    return 'MyIncidents';
  }
  if (routeName === 'OvertimeDetails') {
    return 'Permissions';
  }
  return null;
}
