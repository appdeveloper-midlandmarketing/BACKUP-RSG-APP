import React from 'react';

export const SkeletonBox: React.FC<{ width?: string; height?: string }> = ({
  width = '100%',
  height = '20px',
}) => <div className="pr-skeleton" style={{ width, height }} />;

export const PayrollPageSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px' }}>
      {[1, 2, 3, 4].map((i) => (
        <SkeletonBox key={i} height="84px" />
      ))}
    </div>
    {Array.from({ length: rows }).map((_, idx) => (
      <SkeletonBox key={idx} height="58px" />
    ))}
  </div>
);
