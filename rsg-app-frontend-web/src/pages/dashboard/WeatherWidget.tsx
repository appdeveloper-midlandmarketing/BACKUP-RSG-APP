import React, { useEffect, useMemo, useState } from 'react';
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

interface WeatherInfo {
  text: string;
  icon: React.ReactNode;
}

function getWeatherInfo(code: number, isDay = 1): WeatherInfo {
  if (code === 0) {
    return isDay
      ? { text: 'Clear Sky', icon: <Sun size={18} style={{ color: 'var(--color-warning)' }} /> }
      : { text: 'Clear Night', icon: <Moon size={18} style={{ color: 'var(--color-info)' }} /> };
  }
  if (code === 1 || code === 2) {
    return {
      text: 'Partly Cloudy',
      icon: <CloudSun size={18} style={{ color: 'var(--color-warning)' }} />,
    };
  }
  if (code === 3) {
    return {
      text: 'Overcast',
      icon: <Cloud size={18} style={{ color: 'var(--color-text-muted)' }} />,
    };
  }
  if (code === 45 || code === 48) {
    return {
      text: 'Foggy',
      icon: <CloudFog size={18} style={{ color: 'var(--color-text-muted)' }} />,
    };
  }
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) {
    return {
      text: [51, 53, 55, 56, 57].includes(code) ? 'Drizzle' : 'Rainy',
      icon: <CloudRain size={18} style={{ color: 'var(--color-info)' }} />,
    };
  }
  if ([71, 73, 75, 77, 85, 86].includes(code)) {
    return {
      text: 'Snowy',
      icon: <CloudSnow size={18} style={{ color: 'var(--color-info)' }} />,
    };
  }
  if ([95, 96, 99].includes(code)) {
    return {
      text: 'Thunderstorm',
      icon: <CloudLightning size={18} style={{ color: 'var(--color-warning)' }} />,
    };
  }
  return {
    text: 'Cloudy',
    icon: <CloudSun size={18} style={{ color: 'var(--color-warning)' }} />,
  };
}

export const WeatherWidgetSkeleton: React.FC = () => (
  <div className="dash-weather-box" aria-hidden="true">
    <div className="dash-skel" style={{ width: '34px', height: '34px', borderRadius: '10px' }} />
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <div className="dash-skel" style={{ width: '88px', height: '14px' }} />
      <div className="dash-skel" style={{ width: '64px', height: '10px' }} />
    </div>
  </div>
);

const WeatherWidget: React.FC = React.memo(() => {
  const isVisible = usePageVisible();

  const { data: branchesData } = useQuery({
    queryKey: ['dashboardBranches'],
    queryFn: () => api.getBranches({ limit: 5 }),
    staleTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const firstBranch = branchesData?.items?.[0];

  const [coords, setCoords] = useState<{ lat: number; lng: number; city: string }>({
    lat: 51.5074,
    lng: -0.1278,
    city: 'London',
  });

  useEffect(() => {
    let cancelled = false;
    let resolvedFromGeo = false;

    const applyBranchFallback = () => {
      if (!cancelled && !resolvedFromGeo && firstBranch?.lat && firstBranch?.lng) {
        setCoords({
          lat: Number(firstBranch.lat),
          lng: Number(firstBranch.lng),
          city: firstBranch.city || firstBranch.name || 'Branch Area',
        });
      }
    };

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          resolvedFromGeo = true;
          const lat = Number(position.coords.latitude.toFixed(3));
          const lng = Number(position.coords.longitude.toFixed(3));
          let city = 'Local Area';
          try {
            const geoRes = await fetch(
              `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`
            );
            if (geoRes.ok) {
              const geoData = await geoRes.json();
              city = geoData.city || geoData.locality || 'Local Area';
            }
          } catch {
            // Keep default city label
          }
          if (!cancelled) setCoords({ lat, lng, city });
        },
        applyBranchFallback,
        { timeout: 3500 }
      );
    } else {
      applyBranchFallback();
    }

    return () => {
      cancelled = true;
    };
  }, [firstBranch]);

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
          <Cloud size={17} style={{ color: 'var(--color-text-muted)' }} />
        </div>
        <div>
          <div className="dash-weather-desc">Weather unavailable</div>
          <div className="dash-weather-city">
            <MapPin size={10} />
            <span>{coords.city}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dash-weather-box" aria-label={`Weather in ${coords.city}`}>
      <div className="dash-weather-icon-tile">{info.icon}</div>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
          <span className="dash-weather-temp">
            {Math.round(data.current_weather.temperature)}°C
          </span>
          <span className="dash-weather-desc">{info.text}</span>
        </div>
        <div className="dash-weather-city">
          <MapPin size={10} style={{ flexShrink: 0 }} />
          <span>{coords.city}</span>
        </div>
      </div>
    </div>
  );
});

WeatherWidget.displayName = 'WeatherWidget';

export default WeatherWidget;
