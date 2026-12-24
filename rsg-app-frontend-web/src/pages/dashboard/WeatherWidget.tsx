import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
} from 'lucide-react';
import { api } from '../../api/client';
import { setActiveLocationTimeZone } from '../../utils/timezone';
import { usePageVisible } from './clockStore';
import { parseBranchCoordinates } from './globeDataUtils';
import type { DashboardBranchOption } from './dashboardTypes';

type GeoAttemptState = 'loading' | 'ready' | 'fallback';

interface StoredCoords {
  lat: number;
  lng: number;
  savedAt: number;
}

interface BigDataCloudParsed {
  lat: number | null;
  lng: number | null;
  placeName: string | null;
  timeZone: string | null;
}

const GEO_DENIED_STORAGE_KEY = 'rsg_weather_geo_denied';
const GEO_COORDS_STORAGE_KEY = 'rsg_weather_geo_coords';
const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const GEO_TIMEOUT_MS = 8_000;

function readGeoDenied(): boolean {
  try {
    return localStorage.getItem(GEO_DENIED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeGeoDenied(denied: boolean): void {
  try {
    if (denied) localStorage.setItem(GEO_DENIED_STORAGE_KEY, 'true');
    else localStorage.removeItem(GEO_DENIED_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function readStoredCoords(): StoredCoords | null {
  try {
    const raw = localStorage.getItem(GEO_COORDS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCoords>;
    if (
      typeof parsed.lat === 'number' &&
      typeof parsed.lng === 'number' &&
      typeof parsed.savedAt === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng) &&
      parsed.lat >= -90 &&
      parsed.lat <= 90 &&
      parsed.lng >= -180 &&
      parsed.lng <= 180 &&
      Date.now() - parsed.savedAt < FIFTEEN_MIN_MS
    ) {
      return { lat: parsed.lat, lng: parsed.lng, savedAt: parsed.savedAt };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writeStoredCoords(lat: number, lng: number): void {
  try {
    const payload: StoredCoords = { lat, lng, savedAt: Date.now() };
    localStorage.setItem(GEO_COORDS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

function isValidIanaTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed === 'auto') return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

function parseBigDataCloudResponse(json: any): BigDataCloudParsed {
  const latRaw = typeof json?.latitude === 'number' ? json.latitude : Number(json?.latitude);
  const lngRaw = typeof json?.longitude === 'number' ? json.longitude : Number(json?.longitude);
  const hasCoords =
    Number.isFinite(latRaw) &&
    Number.isFinite(lngRaw) &&
    latRaw >= -90 &&
    latRaw <= 90 &&
    lngRaw >= -180 &&
    lngRaw <= 180 &&
    !(latRaw === 0 && lngRaw === 0);

  const locality = typeof json?.locality === 'string' ? json.locality.trim() : '';
  const city = typeof json?.city === 'string' ? json.city.trim() : '';
  const region =
    typeof json?.principalSubdivision === 'string' ? json.principalSubdivision.trim() : '';
  const country = typeof json?.countryName === 'string' ? json.countryName.trim() : '';

  let placeName: string | null = null;
  if (locality && city && locality.toLowerCase() !== city.toLowerCase()) {
    placeName = `${locality}, ${city}`;
  } else {
    placeName = city || locality || region || country || null;
  }

  let timeZone: string | null = null;
  const informative: any[] = Array.isArray(json?.localityInfo?.informative)
    ? json.localityInfo.informative
    : [];
  for (const entry of informative) {
    const desc = typeof entry?.description === 'string' ? entry.description.toLowerCase() : '';
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    if (desc.includes('time zone') && isValidIanaTimeZone(name)) {
      timeZone = name;
      break;
    }
  }

  return {
    lat: hasCoords ? Number(latRaw.toFixed(4)) : null,
    lng: hasCoords ? Number(lngRaw.toFixed(4)) : null,
    placeName,
    timeZone,
  };
}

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
      icon: <Cloud size={18} style={{ color: 'var(--dash-text-muted)' }} />,
    };
  }
  if (code === 45 || code === 48) {
    return {
      text: 'Foggy',
      icon: <CloudFog size={18} style={{ color: 'var(--dash-text-muted)' }} />,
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
    <div className="dash-skel" style={{ width: '36px', height: '36px', borderRadius: '10px', flexShrink: 0 }} />
    <div className="dash-skel" style={{ width: '40px', height: '20px', flexShrink: 0 }} />
    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flex: 1, minWidth: 0 }}>
      <div className="dash-skel" style={{ width: '78px', height: '11px' }} />
      <div className="dash-skel" style={{ width: '108px', height: '10px' }} />
    </div>
  </div>
);

interface WeatherWidgetProps {
  firstBranch?: DashboardBranchOption | null;
  onTimeZoneChange?: (timeZone: string | null) => void;
}

const WeatherWidget: React.FC<WeatherWidgetProps> = React.memo(
  ({ firstBranch = null, onTimeZoneChange }) => {
    const isVisible = usePageVisible();
    const hasGeoApi = typeof navigator !== 'undefined' && 'geolocation' in navigator;

    const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(() => {
      const cached = readStoredCoords();
      return cached ? { lat: cached.lat, lng: cached.lng } : null;
    });

    const [geoState, setGeoState] = useState<GeoAttemptState>(() => {
      if (!hasGeoApi || readGeoDenied()) return 'fallback';
      return readStoredCoords() ? 'ready' : 'loading';
    });

    const geoTimerRef = useRef<number | null>(null);
    const clearGeoTimer = useCallback(() => {
      if (geoTimerRef.current !== null) {
        window.clearTimeout(geoTimerRef.current);
        geoTimerRef.current = null;
      }
    }, []);

    // Silently try browser geolocation once on load (unless previously denied)
    useEffect(() => {
      if (!hasGeoApi || geoState !== 'loading') return;

      let settled = false;

      geoTimerRef.current = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        setGeoState('fallback');
      }, GEO_TIMEOUT_MS + 400);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (settled) return;
          settled = true;
          clearGeoTimer();
          const lat = Number(pos.coords.latitude.toFixed(4));
          const lng = Number(pos.coords.longitude.toFixed(4));
          writeGeoDenied(false);
          writeStoredCoords(lat, lng);
          setUserCoords({ lat, lng });
          setGeoState('ready');
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearGeoTimer();
          if (err.code === err.PERMISSION_DENIED) {
            writeGeoDenied(true);
          }
          setGeoState('fallback');
        },
        {
          enableHighAccuracy: false,
          timeout: GEO_TIMEOUT_MS,
          maximumAge: FIFTEEN_MIN_MS,
        }
      );

      return () => {
        settled = true;
        clearGeoTimer();
      };
    }, [hasGeoApi, geoState, clearGeoTimer]);

    // Step 2: Approximate network location via BigDataCloud WITHOUT coordinates
    const approxQuery = useQuery({
      queryKey: ['dashboardWeatherApprox'],
      queryFn: async ({ signal }): Promise<BigDataCloudParsed> => {
        const res = await fetch(
          'https://api.bigdatacloud.net/data/reverse-geocode-client?localityLanguage=en',
          { signal }
        );
        if (!res.ok) throw new Error('Approximate location unavailable');
        const json = await res.json();
        const parsed = parseBigDataCloudResponse(json);
        if (parsed.lat === null || parsed.lng === null) {
          throw new Error('Approximate coordinates unavailable');
        }
        return parsed;
      },
      enabled: geoState === 'fallback',
      staleTime: FIFTEEN_MIN_MS,
      gcTime: 30 * 60 * 1000,
      retry: 1,
    });

    // Step 3: First branch fallback ONLY if both browser geolocation and BigDataCloud IP fail
    const needsBranchFallback =
      geoState === 'fallback' && !approxQuery.isLoading && !approxQuery.data;

    const { data: fallbackBranchRes } = useQuery({
      queryKey: ['dashboardWeatherBranchFallback'],
      queryFn: () => api.getBranches({ limit: 1 }),
      enabled: needsBranchFallback && !firstBranch,
      staleTime: 10 * 60 * 1000,
      placeholderData: keepPreviousData,
    });

    const resolvedFirstBranch = firstBranch ?? fallbackBranchRes?.items?.[0] ?? null;

    const activeLocation = useMemo(() => {
      if (geoState === 'ready' && userCoords) {
        return {
          kind: 'precise' as const,
          lat: userCoords.lat,
          lng: userCoords.lng,
          branchName: null as string | null,
          branchTz: null as string | null,
        };
      }

      if (
        geoState === 'fallback' &&
        approxQuery.data &&
        approxQuery.data.lat !== null &&
        approxQuery.data.lng !== null
      ) {
        return {
          kind: 'approximate' as const,
          lat: approxQuery.data.lat,
          lng: approxQuery.data.lng,
          branchName: null as string | null,
          branchTz: null as string | null,
        };
      }

      if (needsBranchFallback && resolvedFirstBranch) {
        const parsed = parseBranchCoordinates(resolvedFirstBranch);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          return {
            kind: 'branch' as const,
            lat: Number(parsed.lat.toFixed(4)),
            lng: Number(parsed.lng.toFixed(4)),
            branchName: resolvedFirstBranch.name || 'Primary Branch',
            branchTz:
              typeof (resolvedFirstBranch as any).timezone === 'string' &&
              isValidIanaTimeZone((resolvedFirstBranch as any).timezone)
                ? String((resolvedFirstBranch as any).timezone)
                : null,
          };
        }
      }

      return null;
    }, [geoState, userCoords, approxQuery.data, needsBranchFallback, resolvedFirstBranch]);

    // Reverse geocode precise geolocation via BigDataCloud free client-side endpoint (no API key)
    const placeQuery = useQuery({
      queryKey: ['dashboardWeatherPlace', activeLocation?.lat ?? null, activeLocation?.lng ?? null],
      queryFn: async ({ signal }): Promise<BigDataCloudParsed> => {
        if (!activeLocation) return { lat: null, lng: null, placeName: null, timeZone: null };
        const res = await fetch(
          `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${activeLocation.lat}&longitude=${activeLocation.lng}&localityLanguage=en`,
          { signal }
        );
        if (!res.ok) throw new Error('Reverse geocode failed');
        const json = await res.json();
        return parseBigDataCloudResponse(json);
      },
      enabled: activeLocation?.kind === 'precise',
      staleTime: FIFTEEN_MIN_MS,
      gcTime: 30 * 60 * 1000,
      retry: 1,
    });

    // Weather from Open-Meteo with timezone=auto (15m cache, also refetched by Refresh button)
    const weatherQuery = useQuery({
      queryKey: ['dashboardWeather', activeLocation?.lat ?? null, activeLocation?.lng ?? null],
      queryFn: async ({ signal }) => {
        if (!activeLocation) throw new Error('No weather coordinates');
        const res = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${activeLocation.lat}&longitude=${activeLocation.lng}&current_weather=true&timezone=auto`,
          { signal }
        );
        if (!res.ok) throw new Error('Weather unavailable');
        return res.json();
      },
      enabled: Boolean(activeLocation),
      refetchInterval: isVisible ? FIFTEEN_MIN_MS : false,
      refetchIntervalInBackground: false,
      staleTime: FIFTEEN_MIN_MS,
      gcTime: 30 * 60 * 1000,
      retry: 1,
    });

    // Propagate IANA time zone of resolved location to the clock/greeting
    const resolvedTimeZone = useMemo(() => {
      const omTz = weatherQuery.data?.timezone;
      if (isValidIanaTimeZone(omTz)) return omTz.trim();
      if (activeLocation?.kind === 'precise' && isValidIanaTimeZone(placeQuery.data?.timeZone)) {
        return placeQuery.data!.timeZone;
      }
      if (activeLocation?.kind === 'approximate' && isValidIanaTimeZone(approxQuery.data?.timeZone)) {
        return approxQuery.data!.timeZone;
      }
      if (activeLocation?.kind === 'branch' && isValidIanaTimeZone(activeLocation.branchTz)) {
        return activeLocation.branchTz;
      }
      return null;
    }, [
      weatherQuery.data?.timezone,
      activeLocation?.kind,
      activeLocation?.branchTz,
      placeQuery.data?.timeZone,
      approxQuery.data?.timeZone,
    ]);

    useEffect(() => {
      onTimeZoneChange?.(resolvedTimeZone);
      if (resolvedTimeZone) {
        setActiveLocationTimeZone(resolvedTimeZone);
      }
    }, [onTimeZoneChange, resolvedTimeZone]);

    const info = useMemo(() => {
      if (!weatherQuery.data?.current_weather) return null;
      return getWeatherInfo(
        weatherQuery.data.current_weather.weathercode,
        weatherQuery.data.current_weather.is_day
      );
    }, [weatherQuery.data]);

    const placeName = useMemo(() => {
      if (!activeLocation) return 'Your location';
      if (activeLocation.kind === 'precise') {
        return placeQuery.data?.placeName || 'Your location';
      }
      if (activeLocation.kind === 'approximate') {
        return approxQuery.data?.placeName || 'Your location';
      }
      return activeLocation.branchName || 'Your location';
    }, [activeLocation, placeQuery.data?.placeName, approxQuery.data?.placeName]);

    const isApproximate = activeLocation?.kind === 'approximate';
    const isResolving =
      geoState === 'loading' ||
      (geoState === 'fallback' && approxQuery.isLoading) ||
      (Boolean(activeLocation) && weatherQuery.isLoading && !weatherQuery.data);

    if (isResolving) {
      return <WeatherWidgetSkeleton />;
    }

    if (!activeLocation || weatherQuery.isError || !info) {
      return (
        <div className="dash-weather-box" role="status" aria-label="Weather unavailable">
          <div className="dash-weather-icon-tile">
            <Cloud size={18} style={{ color: 'var(--dash-text-muted)' }} />
          </div>
          <div className="dash-weather-info">
            <div className="dash-weather-desc">Weather unavailable</div>
          </div>
        </div>
      );
    }

    const tempC = Math.round(weatherQuery.data.current_weather.temperature);

    return (
      <div
        className="dash-weather-box"
        aria-label={`Weather in ${placeName}: ${tempC}°C, ${info.text}`}
      >
        <div className="dash-weather-icon-tile" aria-hidden="true">
          {info.icon}
        </div>
        <span className="dash-weather-temp dash-num">{tempC}°C</span>
        <div className="dash-weather-info">
          <div className="dash-weather-desc" title={info.text}>
            {info.text}
          </div>
          <div className="dash-weather-city" title={placeName}>
            {isApproximate && (
              <span
                className="dash-weather-approx"
                title="Approximate location"
                aria-label="Approximate location"
              >
                ≈
              </span>
            )}
            <span className="dash-weather-place-text" title={placeName}>
              {placeName}
            </span>
          </div>
        </div>
      </div>
    );
  }
);

WeatherWidget.displayName = 'WeatherWidget';

export default WeatherWidget;
