import React, { useRef } from 'react';
import { ActiveWelfareCheck } from './types';
import { WelfareFullScreenModal } from './WelfareFullScreenModal';
import { useWelfareCheck, welfareController } from './useWelfareCheck';

export const WelfareBannerOverlay: React.FC = () => {
  const welfare = useWelfareCheck();
  const lastActiveCheckRef = useRef<ActiveWelfareCheck | null>(null);

  if (welfare.activeCheck) {
    lastActiveCheckRef.current = welfare.activeCheck;
  }

  const isDue = Boolean(
    welfare.isClockedIn &&
      welfare.activeCheck &&
      welfare.activeCheck.status === 'pending' &&
      !welfare.bannerDismissed
  );
  const showSuccess = Boolean(welfare.successMessage);
  const visible = isDue || showSuccess;

  const displayCheck = welfare.activeCheck ?? (showSuccess ? lastActiveCheckRef.current : null);

  return (
    <WelfareFullScreenModal
      visible={visible}
      activeCheck={displayCheck}
      remainingSeconds={welfare.remainingSeconds}
      isSubmitting={welfare.isSubmitting}
      successMessage={welfare.successMessage}
      errorMessage={welfare.errorMessage}
      onConfirmSafe={() => welfareController.confirmSafe()}
      onDismiss={() => welfareController.dismissBanner()}
    />
  );
};
