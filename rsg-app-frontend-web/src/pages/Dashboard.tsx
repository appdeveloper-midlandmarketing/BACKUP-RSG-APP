import React, { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  Clock,
  AlertTriangle,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  ArrowRight,
  MapPin,
  CalendarDays,
  PlusCircle,
  TrendingUp,
  Activity,
  Sun,
  Moon,
  Cloud,
  CloudSun,
  CloudRain,
  CloudSnow,
  CloudLightning,
  CloudFog,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Table } from '../components/common/Table';
import type { Column } from '../components/common/Table';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { getPluginDashboardWidgets } from '../plugins';

// ─── Weather Helper & Types ──────────────────────────────────────────────────
interface WeatherInfo {
  text: string;
  icon: React.ReactNode;
}

function getWeatherInfo(code: number, isDay: number = 1): WeatherInfo {
  if (code === 0) {
    return isDay
      ? { text: 'Clear Sky', icon: <Sun size={20} style={{ color: '#f59e0b' }} /> }
      : { text: 'Clear Night', icon: <Moon size={20} style={{ color: '#818cf8' }} /> };
  }
  if (code === 1 || code === 2) {
    return { text: 'Partly Cloudy', icon: <CloudSun size={20} style={{ color: '#f59e0b' }} /> };
  }
  if (code === 3) {
    return { text: 'Overcast', icon: <Cloud size={20} style={{ color: 'var(--color-text-muted)' }} /> };
  }
  if (code === 45 || code === 48) {
    return { text: 'Foggy', icon: <CloudFog size={20} style={{ color: 'var(--color-text-muted)' }} /> };
  }
  if ([51, 53, 55, 56, 57].includes(code)) {
    return { text: 'Drizzle', icon: <CloudRain size={20} style={{ color: '#38bdf8' }} /> };
  }
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) {
    return { text: 'Rainy', icon: <CloudRain size={20} style={{ color: '#38bdf8' }} /> };
  }
  if ([71, 73, 75, 77, 85, 86].includes(code)) {
    return { text: 'Snowy', icon: <CloudSnow size={20} style={{ color: '#93c5fd' }} /> };
  }
  if ([95, 96, 99].includes(code)) {
    return { text: 'Thunderstorm', icon: <CloudLightning size={20} style={{ color: '#f59e0b' }} /> };
  }
  return { text: 'Cloudy', icon: <CloudSun size={20} style={{ color: '#f59e0b' }} /> };
}

function getInitials(name?: string): string {
  if (!name) return 'SO';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatDutyDuration(checkInAt?: string | null): string {
  if (!checkInAt) return 'Just started';
  const checkInTime = new Date(checkInAt).getTime();
  if (isNaN(checkInTime)) return 'Active';
  const diffMs = Math.max(0, Date.now() - checkInTime);
  const totalMins = Math.floor(diffMs / (1000 * 60));
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins}m on post`;
  return `${hours}h ${mins}m on post`;
}

// ─── Skeleton Loader Component ───────────────────────────────────────────────
const Skeleton: React.FC<{ width?: string | number; height?: string | number; borderRadius?: string }> = ({
  width = '100%',
  height = '20px',
  borderRadius = 'var(--radius-md)',
}) => (
  <div
    style={{
      width,
      height,
      borderRadius,
      backgroundColor: 'var(--color-bg-darker)',
      backgroundImage:
        'linear-gradient(90deg, rgba(255,255,255,0) 0, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0) 100%)',
      backgroundSize: '200% 100%',
      animation: 'rsgShimmer 1.5s infinite',
    }}
  />
);

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  // Live Clock with seconds
  const [currentTime, setCurrentTime] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Format Greeting by time of day
  const hour = currentTime.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const adminFirstName = user?.name ? user.name.trim().split(/\s+/)[0] : 'Manager';

  // Format Dates and Times
  const dateFormatted = useMemo(() => {
    return currentTime.toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, [currentTime]);

  const localTimeFormatted = useMemo(() => {
    return currentTime.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }, [currentTime]);

  const utcTimeFormatted = useMemo(() => {
    const hh = String(currentTime.getUTCHours()).padStart(2, '0');
    const mm = String(currentTime.getUTCMinutes()).padStart(2, '0');
    const ss = String(currentTime.getUTCSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss} UTC`;
  }, [currentTime]);

  // ─── Core Dashboard Stats (Auto-refresh every 30 seconds) ───────────────────
  const {
    data: stats,
    isLoading: statsLoading,
    refetch,
    error: statsError,
  } = useQuery({
    queryKey: ['dashboardStats'],
    queryFn: () => api.getDashboardStats(),
    refetchInterval: 30000,
  });

  const activeEmployees = stats?.activeEmployees ?? [];
  const recentAlerts = stats?.recentAlerts ?? [];

  // ─── Branch Data for fallback weather location ─────────────────────────────
  const { data: branchesData } = useQuery({
    queryKey: ['dashboardBranches'],
    queryFn: () => api.getBranches({ limit: 5 }),
    staleTime: 5 * 60 * 1000,
  });

  const firstBranch = branchesData?.items?.[0];

  // Weather Coordinates & City state
  const [weatherCoords, setWeatherCoords] = useState<{ lat: number; lng: number; city: string }>({
    lat: 51.5074,
    lng: -0.1278,
    city: 'London',
  });

  // Attempt browser location if allowed; fallback to first branch
  useEffect(() => {
    let resolved = false;

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          resolved = true;
          const lat = position.coords.latitude;
          const lng = position.coords.longitude;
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
            // Use fallback city
          }
          setWeatherCoords({ lat, lng, city });
        },
        () => {
          // Geolocation denied or unavailable -> fallback to branch
          if (!resolved && firstBranch?.lat && firstBranch?.lng) {
            setWeatherCoords({
              lat: Number(firstBranch.lat),
              lng: Number(firstBranch.lng),
              city: firstBranch.city || firstBranch.name || 'Branch Area',
            });
          }
        },
        { timeout: 4000 }
      );
    } else if (firstBranch?.lat && firstBranch?.lng) {
      setWeatherCoords({
        lat: Number(firstBranch.lat),
        lng: Number(firstBranch.lng),
        city: firstBranch.city || firstBranch.name || 'Branch Area',
      });
    }
  }, [firstBranch]);

  // Open-Meteo Weather query (refreshes every 15 minutes)
  const {
    data: weatherData,
    isLoading: weatherLoading,
    isError: weatherError,
  } = useQuery({
    queryKey: ['dashboardWeather', weatherCoords.lat, weatherCoords.lng],
    queryFn: async () => {
      const res = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${weatherCoords.lat}&longitude=${weatherCoords.lng}&current_weather=true`
      );
      if (!res.ok) throw new Error('Weather unavailable');
      return res.json();
    },
    refetchInterval: 15 * 60 * 1000,
    staleTime: 10 * 60 * 1000,
    retry: 1,
  });

  const weatherInfo = useMemo(() => {
    if (!weatherData?.current_weather) return null;
    return getWeatherInfo(
      weatherData.current_weather.weathercode,
      weatherData.current_weather.is_day
    );
  }, [weatherData]);

  // ─── Attendance This Week Data ─────────────────────────────────────────────
  const sevenDaysAgo = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }, []);

  const todayEnd = useMemo(() => {
    const d = new Date();
    d.setHours(23, 59, 59, 999);
    return d.toISOString();
  }, []);

  const { data: attendanceWeekData, isLoading: attendanceWeekLoading } = useQuery({
    queryKey: ['dashboardAttendanceWeek', sevenDaysAgo, todayEnd],
    queryFn: () =>
      api.getAttendance({
        start_date: sevenDaysAgo,
        end_date: todayEnd,
        limit: 100,
      }),
    refetchInterval: 60000,
  });

  const weekAttendanceChart = useMemo(() => {
    const records = attendanceWeekData?.items ?? [];
    const days: { label: string; dateStr: string; count: number }[] = [];
    const now = new Date();

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const dayLabel = d.toLocaleDateString('en-GB', { weekday: 'short' });
      const dateKey = d.toISOString().slice(0, 10);
      days.push({ label: dayLabel, dateStr: dateKey, count: 0 });
    }

    records.forEach((rec: any) => {
      const ts = rec.check_in_at || rec.created_at;
      if (ts) {
        const key = ts.slice(0, 10);
        const match = days.find((d) => d.dateStr === key);
        if (match) match.count += 1;
      }
    });

    const maxCount = Math.max(...days.map((d) => d.count), 1);
    const totalCount = days.reduce((sum, d) => sum + d.count, 0);
    return { days, maxCount, totalCount };
  }, [attendanceWeekData]);

  // ─── Patrol Logs & Completion Rate ─────────────────────────────────────────
  const { data: patrolLogsData, isLoading: patrolLoading } = useQuery({
    queryKey: ['dashboardPatrolLogs'],
    queryFn: () => api.getPatrolLogs({ limit: 100 }),
    refetchInterval: 60000,
  });

  const patrolStats = useMemo(() => {
    const logs = patrolLogsData?.items ?? [];
    const completed = logs.filter((l: any) => !l.is_anomaly).length;
    const missed = stats?.missedPatrolsCount || logs.filter((l: any) => l.is_anomaly).length || 0;
    const total = completed + missed;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
    return {
      completed,
      missed,
      total,
      rate,
      hasData: logs.length > 0 || (stats?.missedPatrolsCount ?? 0) > 0,
    };
  }, [patrolLogsData, stats?.missedPatrolsCount]);

  // ─── Stat Cards Definitions ────────────────────────────────────────────────
  const statCards = [
    {
      key: 'onDuty',
      label: 'ON DUTY NOW',
      value: stats?.onDutyCount ?? 0,
      icon: <Users size={22} />,
      color: 'var(--color-success)',
      bgColor: 'var(--color-success-bg)',
      borderColor: 'var(--color-success)',
      trendText: 'Verified at branch posts',
      trendIcon: <TrendingUp size={13} style={{ color: 'var(--color-success)' }} />,
      path: '/attendance',
    },
    {
      key: 'late',
      label: 'LATE TODAY',
      value: stats?.lateCount ?? 0,
      icon: <Clock size={22} />,
      color: 'var(--color-warning)',
      bgColor: 'var(--color-warning-bg)',
      borderColor: 'var(--color-warning)',
      trendText: 'Past shift schedule',
      trendIcon: <Activity size={13} style={{ color: 'var(--color-warning)' }} />,
      path: '/attendance',
    },
    {
      key: 'absent',
      label: 'ABSENT GUARDS',
      value: stats?.absentCount ?? 0,
      icon: <AlertTriangle size={22} />,
      color: 'var(--color-danger)',
      bgColor: 'var(--color-danger-bg)',
      borderColor: 'var(--color-danger)',
      trendText: 'Auto-flagged absent',
      trendIcon: <Activity size={13} style={{ color: 'var(--color-danger)' }} />,
      path: '/attendance',
    },
    {
      key: 'missedPatrols',
      label: 'MISSED PATROLS',
      value: stats?.missedPatrolsCount ?? 0,
      icon: <QrCode size={22} />,
      color: 'var(--color-warning)',
      bgColor: 'var(--color-warning-bg)',
      borderColor: 'var(--color-warning)',
      trendText: 'Overdue checkpoints',
      trendIcon: <Activity size={13} style={{ color: 'var(--color-warning)' }} />,
      path: '/patrol',
    },
    {
      key: 'openAlerts',
      label: 'OPEN ALERTS',
      value: stats?.openAlertsCount ?? 0,
      icon: <ShieldAlert size={22} />,
      color: 'var(--color-primary)',
      bgColor: 'var(--color-primary-muted)',
      borderColor: 'var(--color-primary)',
      trendText: 'Requires manager action',
      trendIcon: <Activity size={13} style={{ color: 'var(--color-primary)' }} />,
      path: '/alerts',
    },
  ];

  // ─── Table Columns for Guard Roster ────────────────────────────────────────
  const columns: Column<any>[] = [
    {
      key: 'officer',
      header: 'Officer',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '50%',
              backgroundColor: 'var(--color-primary-muted)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-primary)',
              fontWeight: 700,
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              textTransform: 'uppercase',
            }}
          >
            {getInitials(row.user?.name)}
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontWeight: 600,
                color: 'var(--color-text)',
                fontSize: '14px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {row.user?.name || 'Security Officer'}
            </div>
            <div
              style={{
                fontSize: '12px',
                color: 'var(--color-text-muted)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {row.user?.email || 'N/A'}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'branch',
      header: 'Branch Hub',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-text)' }}>
          <MapPin size={14} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
          <span style={{ fontSize: '13px', fontWeight: 500 }}>
            {row.shift?.branch?.name || 'Main Branch'}
          </span>
        </div>
      ),
    },
    {
      key: 'shift',
      header: 'Assigned Shift',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--color-text)' }}>
            {row.shift?.name || 'Standard Shift'}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-dim)', marginTop: '2px' }}>
            {row.shift?.start_time && row.shift?.end_time
              ? `${row.shift.start_time} - ${row.shift.end_time}`
              : 'Active Shift'}
          </div>
        </div>
      ),
    },
    {
      key: 'duration',
      header: 'Time on Post',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Clock size={14} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
          <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
            {formatDutyDuration(row.check_in_at)}
          </span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'right',
      render: () => <span className="badge badge-success">On Duty</span>,
    },
  ];

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
        animation: 'rsgFadeIn 0.3s ease-out',
      }}
    >
      {/* Dynamic Keyframes for Shimmer & Pulses */}
      <style>{`
        @keyframes rsgShimmer {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
        @keyframes rsgPulse {
          0% { transform: scale(1); opacity: 0.8; }
          50% { transform: scale(1.8); opacity: 0; }
          100% { transform: scale(1); opacity: 0; }
        }
        @keyframes rsgFadeIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      <ErrorBanner message={statsError ? (statsError as any).message : null} />

      {/* =========================================================================
          1. WELCOME BANNER (Big Rounded Card, Soft Look)
         ========================================================================= */}
      <div
        style={{
          borderRadius: '16px',
          padding: '24px 28px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          boxShadow: 'var(--shadow-md)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '20px',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Soft Background Accent Glow */}
        <div
          style={{
            position: 'absolute',
            top: '-50px',
            right: '-50px',
            width: '180px',
            height: '180px',
            borderRadius: '50%',
            backgroundColor: 'var(--color-primary-muted)',
            filter: 'blur(45px)',
            pointerEvents: 'none',
          }}
        />

        {/* Left Side: Greeting & Clock */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', zIndex: 1, minWidth: '280px' }}>
          <div>
            <h1
              style={{
                fontSize: '24px',
                fontWeight: 800,
                color: 'var(--color-text)',
                margin: 0,
                letterSpacing: '-0.02em',
                lineHeight: 1.2,
              }}
            >
              {greeting}, {adminFirstName}
            </h1>
            <p
              style={{
                fontSize: '14px',
                color: 'var(--color-text-muted)',
                margin: '4px 0 0 0',
              }}
            >
              Operational Command Centre • Real-time personnel and site safety.
            </p>
          </div>

          {/* Live Clock & Date */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '10px',
              fontSize: '13px',
              color: 'var(--color-text-muted)',
              marginTop: '2px',
            }}
          >
            <span style={{ fontWeight: 600, color: 'var(--color-text)' }}>{dateFormatted}</span>
            <span style={{ color: 'var(--color-border)' }}>•</span>
            <span
              style={{
                fontFamily: 'monospace',
                fontSize: '14px',
                fontWeight: 700,
                color: 'var(--color-text)',
                backgroundColor: 'var(--color-bg-darker)',
                padding: '2px 8px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-border)',
              }}
            >
              {localTimeFormatted}
            </span>
            <span style={{ fontSize: '11px', color: 'var(--color-text-dim)', fontWeight: 500 }}>
              ({utcTimeFormatted})
            </span>
          </div>
        </div>

        {/* Center: Open-Meteo Weather Widget Card */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '12px',
            padding: '10px 18px',
            borderRadius: '12px',
            backgroundColor: 'var(--color-bg-darker)',
            border: '1px solid var(--color-border)',
            boxShadow: 'var(--shadow-sm)',
            zIndex: 1,
          }}
        >
          {weatherLoading ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Skeleton width="22px" height="22px" borderRadius="50%" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <Skeleton width="60px" height="14px" />
                <Skeleton width="45px" height="10px" />
              </div>
            </div>
          ) : weatherError || !weatherInfo ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                color: 'var(--color-text-muted)',
                fontSize: '12px',
              }}
            >
              <Cloud size={16} />
              <span>Weather unavailable</span>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {weatherInfo.icon}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                  <span style={{ fontSize: '17px', fontWeight: 800, color: 'var(--color-text)' }}>
                    {Math.round(weatherData.current_weather.temperature)}°C
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                    {weatherInfo.text}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: '11px',
                    color: 'var(--color-text-dim)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    marginTop: '1px',
                  }}
                >
                  <MapPin size={11} style={{ opacity: 0.7 }} />
                  <span>{weatherCoords.city}</span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right Side: Quick Action Buttons */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', zIndex: 1 }}>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<MapPin size={15} />}
            onClick={() => navigate('/live-map')}
          >
            Live Map
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<CalendarDays size={15} />}
            onClick={() => navigate('/shifts')}
          >
            Assign Shift
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<PlusCircle size={15} />}
            onClick={() => navigate('/attendance')}
          >
            Manual Attendance
          </Button>
        </div>
      </div>

      {/* =========================================================================
          2. THE 5 STAT CARDS (Bigger Numbers, Soft Icons, Hover Lift)
         ========================================================================= */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '16px',
        }}
      >
        {statCards.map((card) => {
          if (statsLoading) {
            return (
              <div
                key={card.key}
                style={{
                  borderRadius: '16px',
                  padding: '20px',
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  boxShadow: 'var(--shadow-sm)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Skeleton width="80px" height="12px" />
                  <Skeleton width="38px" height="38px" borderRadius="10px" />
                </div>
                <Skeleton width="60px" height="32px" />
                <Skeleton width="100px" height="12px" />
              </div>
            );
          }

          return (
            <div
              key={card.key}
              onClick={() => navigate(card.path)}
              style={{
                borderRadius: '16px',
                padding: '20px',
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                borderLeft: `4px solid ${card.borderColor}`,
                boxShadow: 'var(--shadow-sm)',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                transition:
                  'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-4px)';
                e.currentTarget.style.boxShadow = 'var(--shadow-md)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.boxShadow = 'var(--shadow-sm)';
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 700,
                    color: 'var(--color-text-muted)',
                    letterSpacing: '0.04em',
                  }}
                >
                  {card.label}
                </span>
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '10px',
                    backgroundColor: card.bgColor,
                    color: card.color,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {card.icon}
                </div>
              </div>

              <div
                style={{
                  fontSize: '32px',
                  fontWeight: 800,
                  color: 'var(--color-text)',
                  lineHeight: 1.1,
                  margin: '12px 0 8px 0',
                }}
              >
                {card.value}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  color: 'var(--color-text-muted)',
                }}
              >
                {card.trendIcon}
                <span>{card.trendText}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Plugin Dashboard Badge Slot (renders nothing when plugins are disabled) */}
      {(() => {
        const pluginWidgets = getPluginDashboardWidgets();
        if (pluginWidgets.length === 0) return null;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {pluginWidgets.map((w) => (
              <React.Fragment key={w.name}>{w.element}</React.Fragment>
            ))}
          </div>
        );
      })()}

      {/* =========================================================================
          3. CHART ROW (Attendance This Week Bar Chart & Patrol Completion Ring)
         ========================================================================= */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '20px',
        }}
      >
        {/* Chart 1: Attendance this week (Bar Chart) */}
        <div
          style={{
            borderRadius: '16px',
            padding: '22px 24px',
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            boxShadow: 'var(--shadow-sm)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '16px',
            }}
          >
            <div>
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--color-text)', margin: 0 }}>
                Attendance This Week
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', margin: '2px 0 0 0' }}>
                Daily active guard shifts across hubs
              </p>
            </div>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--color-primary)',
                backgroundColor: 'var(--color-primary-muted)',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
              }}
            >
              {weekAttendanceChart.totalCount} logged
            </span>
          </div>

          {attendanceWeekLoading ? (
            <div style={{ height: '140px', display: 'flex', alignItems: 'flex-end', gap: '12px' }}>
              {[1, 2, 3, 4, 5, 6, 7].map((i) => (
                <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <Skeleton height={`${30 + i * 12}px`} />
                  <Skeleton height="14px" />
                </div>
              ))}
            </div>
          ) : weekAttendanceChart.totalCount === 0 ? (
            <div
              style={{
                padding: '36px 16px',
                textAlign: 'center',
                color: 'var(--color-text-muted)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <CalendarDays size={32} style={{ opacity: 0.35, marginBottom: '8px' }} />
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-muted)' }}>
                No attendance shifts logged for the past 7 days.
              </p>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
                gap: '8px',
                height: '140px',
                paddingTop: '20px',
              }}
            >
              {weekAttendanceChart.days.map((day) => {
                const barHeight = Math.max(
                  8,
                  Math.round((day.count / weekAttendanceChart.maxCount) * 90)
                );
                return (
                  <div
                    key={day.dateStr}
                    style={{
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '8px',
                      height: '100%',
                      justifyContent: 'flex-end',
                    }}
                  >
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: day.count > 0 ? 'var(--color-text)' : 'var(--color-text-dim)',
                      }}
                    >
                      {day.count}
                    </span>
                    <div
                      style={{
                        width: '100%',
                        maxWidth: '28px',
                        height: `${barHeight}px`,
                        backgroundColor:
                          day.count > 0 ? 'var(--color-primary)' : 'var(--color-bg-darker)',
                        borderRadius: '4px 4px 2px 2px',
                        transition: 'height 0.3s ease',
                      }}
                    />
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        color: 'var(--color-text-muted)',
                      }}
                    >
                      {day.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Chart 2: Patrol completion (Ring Chart) */}
        <div
          style={{
            borderRadius: '16px',
            padding: '22px 24px',
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            boxShadow: 'var(--shadow-sm)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '16px',
            }}
          >
            <div>
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--color-text)', margin: 0 }}>
                Patrol Completion
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', margin: '2px 0 0 0' }}>
                QR checkpoint verification performance
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/patrol')}
              rightIcon={<ArrowRight size={14} />}
            >
              Patrols
            </Button>
          </div>

          {patrolLoading ? (
            <div style={{ height: '140px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Skeleton width="100px" height="100px" borderRadius="50%" />
            </div>
          ) : !patrolStats.hasData ? (
            <div
              style={{
                padding: '36px 16px',
                textAlign: 'center',
                color: 'var(--color-text-muted)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <QrCode size={32} style={{ opacity: 0.35, marginBottom: '8px' }} />
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-muted)' }}>
                No checkpoint scan activity recorded yet.
              </p>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-around',
                gap: '20px',
                height: '140px',
              }}
            >
              {/* SVG Donut Ring */}
              <div style={{ position: 'relative', width: '100px', height: '100px' }}>
                <svg width="100" height="100" viewBox="0 0 100 100">
                  {/* Background Track */}
                  <circle
                    cx="50"
                    cy="50"
                    r="38"
                    fill="transparent"
                    stroke="var(--color-bg-darker)"
                    strokeWidth="9"
                  />
                  {/* Progress Arc */}
                  <circle
                    cx="50"
                    cy="50"
                    r="38"
                    fill="transparent"
                    stroke={patrolStats.rate >= 80 ? 'var(--color-success)' : 'var(--color-warning)'}
                    strokeWidth="9"
                    strokeDasharray={2 * Math.PI * 38}
                    strokeDashoffset={
                      2 * Math.PI * 38 - (patrolStats.rate / 100) * (2 * Math.PI * 38)
                    }
                    strokeLinecap="round"
                    transform="rotate(-90 50 50)"
                    style={{ transition: 'stroke-dashoffset 0.6s ease' }}
                  />
                </svg>
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <span style={{ fontSize: '18px', fontWeight: 800, color: 'var(--color-text)' }}>
                    {patrolStats.rate}%
                  </span>
                  <span style={{ fontSize: '10px', color: 'var(--color-text-muted)', fontWeight: 600 }}>
                    RATE
                  </span>
                </div>
              </div>

              {/* Legend & Breakdown */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      width: '10px',
                      height: '10px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--color-success)',
                    }}
                  />
                  <span style={{ fontSize: '13px', color: 'var(--color-text)', fontWeight: 600 }}>
                    {patrolStats.completed} Completed
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      width: '10px',
                      height: '10px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--color-warning)',
                    }}
                  />
                  <span style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>
                    {patrolStats.missed} Missed / Anomaly
                  </span>
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                  Total {patrolStats.total} expected scans
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* =========================================================================
          4. MAIN GRID: ON-DUTY GUARD ROSTER & URGENT ALERTS QUEUE
         ========================================================================= */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
          gap: '24px',
        }}
      >
        {/* On-Duty Active Guards Roster */}
        <Card
          title={
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span>On-Duty Guard Roster</span>
              {/* Pulsing Live Dot */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span
                  style={{
                    position: 'relative',
                    display: 'inline-flex',
                    width: '7px',
                    height: '7px',
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      inset: 0,
                      borderRadius: '50%',
                      backgroundColor: 'var(--color-success)',
                      animation: 'rsgPulse 1.8s infinite',
                    }}
                  />
                  <span
                    style={{
                      width: '7px',
                      height: '7px',
                      borderRadius: '50%',
                      backgroundColor: 'var(--color-success)',
                      display: 'inline-block',
                    }}
                  />
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: 'var(--color-success)',
                    letterSpacing: '0.04em',
                  }}
                >
                  LIVE
                </span>
              </div>
            </div>
          }
          subtitle="Real-time verified guard attendance at client sites"
          action={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/attendance')}
              rightIcon={<ArrowRight size={14} />}
            >
              View Grid
            </Button>
          }
        >
          <Table
            columns={columns}
            data={activeEmployees}
            keyExtractor={(item) => item.id}
            isLoading={statsLoading}
            emptyMessage="No security officers currently clocked into an active shift."
          />
        </Card>

        {/* Urgent Operations Alerts Queue */}
        <Card
          title="Urgent Alerts Queue"
          subtitle="Operational anomalies, panic SOS and geofence breaches"
          action={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/alerts')}
              rightIcon={<ArrowRight size={14} />}
            >
              All Alerts
            </Button>
          }
        >
          {statsLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  style={{
                    padding: '14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <Skeleton width="140px" height="14px" />
                  <Skeleton width="100%" height="18px" />
                </div>
              ))}
            </div>
          ) : recentAlerts.length === 0 ? (
            <div
              style={{
                padding: '48px 16px',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  width: '52px',
                  height: '52px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--color-success-bg)',
                  color: 'var(--color-success)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '12px',
                }}
              >
                <ShieldCheck size={28} />
              </div>
              <div
                style={{
                  fontWeight: 700,
                  fontSize: '15px',
                  color: 'var(--color-text)',
                  marginBottom: '4px',
                }}
              >
                All Systems Normal
              </div>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--color-text-muted)' }}>
                No active operational alerts or missed patrols detected.
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {recentAlerts.map((alert: any) => (
                <div
                  key={alert.id}
                  style={{
                    padding: '12px 16px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-bg-darker)',
                    border: '1px solid var(--color-border)',
                    borderLeft: `4px solid ${
                      alert.severity === 'critical' || alert.severity === 'high'
                        ? 'var(--color-danger)'
                        : 'var(--color-warning)'
                    }`,
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: '12px',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '4px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span
                        className={`badge ${
                          alert.severity === 'critical' || alert.severity === 'high'
                            ? 'badge-danger'
                            : 'badge-warning'
                        }`}
                      >
                        {alert.severity}
                      </span>
                      <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>
                        {alert.type?.replace('_', ' ').toUpperCase()}
                      </span>
                      <span style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>
                        • {alert.branch?.name || 'Branch Hub'}
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: '13px',
                        color: 'var(--color-text-muted)',
                        lineHeight: 1.4,
                      }}
                    >
                      {alert.message}
                    </div>
                  </div>

                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      await api.updateAlertStatus(alert.id, 'acknowledged');
                      refetch();
                    }}
                  >
                    Ack
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
