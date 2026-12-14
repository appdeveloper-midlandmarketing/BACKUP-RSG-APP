import React, { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  MapPin,
  Moon,
  Sun,
} from 'lucide-react';
import { api } from '../../api/client';
import { usePageVisible } from './clockStore';
import type { DashboardBranchOption } from './dashboardTypes';

interface WeatherInfo {
  text: string;
  icon: React.ReactNode;
}

function getWeatherInfo(code: number, isDay = 1): WeatherInfo {
  if (code === 0) {
    return isDay
      ? { text: 'Clear Sky', icon: <Sun size={17} style={{ color: 'var(--color-warning)' }} /> }
      : { text: 'Clear Night', icon: <Moon size={17} style={{ color: 'var(--color-info)' }} /> };
  }
  if (code === 1 || code === 2) {
    return {
      text: 'Partly Cloudy',
      icon: <CloudSun size={17} style={{ color: 'var(--color-warning)' }} />,
    };
  }
  if (code === 3) {
    return {
      text: 'Overcast',
      icon: <Cloud size={17} style={{ color: 'var(--dash-text-muted)' }} />,
    };
  }
  if (code === 45 || code === 48) {
    return {
      text: 'Foggy',
      icon: <CloudFog size={17} style={{ color: 'var(--dash-text-muted)' }} />,
    };
  }
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) {
    return {
      text: [51, 53, 55, 56, 57].includes(code) ? 'Drizzle' : 'Rainy',
      icon: <CloudRain size={17} style={{ color: 'var(--color-info)' }} />,
    };
  }
  if ([71, 73, 75, 77, 85, 86].includes(code)) {
    return {
      text: 'Snowy',
      icon: <CloudSnow size={17} style={{ color: 'var(--color-info)' }} />,
    };
  }
  if ([95, 96, 99].includes(code)) {
    return {
      text: 'Thunderstorm',
      icon: <CloudLightning size={17} style={{ color: 'var(--color-warning)' }} />,
    };
  }
  return {
    text: 'Cloudy',
    icon: <CloudSun size={17} style={{ color: 'var(--color-warning)' }} />,
  };
}

export const WeatherWidgetSkeleton: React.FC = () => (
  <div className="dash-weather-box" aria-hidden="true">
    <div className="dash-skel" style={{ width: '32px', height: '32px', borderRadius: '10px' }} />
    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
      <div className="dash-skel" style={{ width: '82px', height: '13px' }} />
      <div className="dash-skel" style={{ width: '60px', height: '10px' }} />
    </div>
  </div>
);

interface WeatherWidgetProps {
  firstBranch?: DashboardBranchOption | null;
}

const WeatherWidget: React.FC<WeatherWidgetProps> = React.memo(({ firstBranch }) => {
  const isVisible = usePageVisible();

  const { data: fallbackBranchRes } = useQuery({
    queryKey: ['dashboardWeatherBranchFallback'],
    queryFn: () => api.getBranches({ limit: 1 }),
    enabled: !firstBranch,
    staleTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const resolvedBranch = firstBranch ?? fallbackBranchRes?.items?.[0] ?? null;

  const coords = useMemo(() => {
    const lat = resolvedBranch?.lat !== undefined ? Number(resolvedBranch.lat) : NaN;
    const lng = resolvedBranch?.lng !== undefined ? Number(resolvedBranch.lng) : NaN;
    if (!Number.isNaN(lat) && !Number.isNaN(lng) && (lat !== 0 || lng !== 0)) {
      return {
        lat: Number(lat.toFixed(4)),
        lng: Number(lng.toFixed(4)),
        label: resolvedBranch?.name || 'Primary Branch',
        hasBranch: true,
      };
    }
    return {
      lat: 51.5074,
      lng: -0.1278,
      label: resolvedBranch?.name || 'London HQ',
      hasBranch: Boolean(resolvedBranch),
    };
  }, [resolvedBranch]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['dashboardWeather', coords.lat, coords.lng],
    queryFn: async ({ signal }) => {
      const res = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current_weather=true`,
        { signal }
      );
      if (!res.ok) throw new Error('Weather unavailable');
      return res.json();
    },
    refetchInterval: isVisible ? 15 * 60 * 1000 : false,
    refetchIntervalInBackground: false,
    staleTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
    retry: 1,
  });

  const info = useMemo(() => {
    if (!data?.current_weather) return null;
    return getWeatherInfo(data.current_weather.weathercode, data.current_weather.is_day);
  }, [data]);

  if (isLoading && !data) {
    return <WeatherWidgetSkeleton />;
  }

  if (isError || !info) {
    return (
      <div className="dash-weather-box" role="status" aria-label="Weather unavailable">
        <div className="dash-weather-icon-tile">
          <Cloud size={16} style={{ color: 'var(--dash-text-muted)' }} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="dash-weather-desc">Weather unavailable</div>
          <div className="dash-weather-city">
            <MapPin size={10} style={{ flexShrink: 0 }} />
            <span>{coords.label}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dash-weather-box" aria-label={`Weather at ${coords.label}`}>
      <div className="dash-weather-icon-tile">{info.icon}</div>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
          <span className="dash-weather-temp dash-num">
            {Math.round(data.current_weather.temperature)}°C
          </span>
          <span className="dash-weather-desc">{info.text}</span>
        </div>
        <div className="dash-weather-city" title={coords.label}>
          <MapPin size={10} style={{ flexShrink: 0 }} />
          <span>{coords.label}</span>
        </div>
      </div>
    </div>
  );
});

WeatherWidget.displayName = 'WeatherWidget';

export default WeatherWidget;
