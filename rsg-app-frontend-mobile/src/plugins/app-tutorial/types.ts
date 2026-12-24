export type TutorialTargetPoint =
  | 'center'
  | 'home_qr_btn'
  | 'home_profile_btn'
  | 'home_date_strip'
  | 'home_break_btn'
  | 'home_total_days_btn'
  | 'home_swipe_btn'
  | 'home_refresh_gps_btn'
  | 'sos_btn'
  | 'bottom_tabs_bar'
  | 'cal_overtime_btn'
  | 'cal_leaves_btn'
  | 'cal_month_arrows'
  | 'cal_grid'
  | 'rota_tabs'
  | 'rota_insights_btn'
  | 'dob_tabs'
  | 'dob_add_entry_btn'
  | 'dob_search_filter'
  | 'patrol_camera'
  | 'patrol_manual_entry'
  | 'more_profile_card'
  | 'more_mypay_card'
  | 'more_menu_list'
  | 'leaves_apply_btn'
  | 'leaves_filters'
  | 'leaves_permissions'
  | 'ot_list'
  | 'top_action'
  | 'main_area';

export interface TutorialStep {
  id: string;
  title: string;
  description: string;
  iconName: string;
  target: TutorialTargetPoint;
}

export interface PageTutorial {
  pageKey: string;
  pageLabel: string;
  steps: TutorialStep[];
}
