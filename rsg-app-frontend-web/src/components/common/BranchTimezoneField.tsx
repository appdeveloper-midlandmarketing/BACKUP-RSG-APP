import React, { useMemo, useState } from 'react';
import { Globe, Search, X } from 'lucide-react';
import {
  getShortZoneLabel,
  getSupportedIanaTimeZones,
  isValidIanaTimeZone,
} from '../../utils/timezone';

interface BranchTimezoneFieldProps {
  timeZone: string;
  detectedFromPin: boolean;
  isDetecting?: boolean;
  detectionError?: string | null;
  onChange: (nextZone: string, manualOverride: boolean) => void;
}

export const BranchTimezoneField: React.FC<BranchTimezoneFieldProps> = ({
  timeZone,
  detectedFromPin,
  isDetecting = false,
  detectionError = null,
  onChange,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const allZones = useMemo(() => {
    const raw = getSupportedIanaTimeZones();
    const priority = ['Asia/Kolkata', 'Europe/London', 'Europe/Dublin', 'Asia/Dubai', 'America/New_York', 'UTC'];
    const ordered = [
      ...priority.filter((z) => raw.includes(z)),
      ...raw.filter((z) => !priority.includes(z)),
    ];
    return ordered.map((tz) => ({
      tz,
      label: getShortZoneLabel(tz),
    }));
  }, []);

  const filteredZones = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allZones.slice(0, 80);
    return allZones
      .filter(
        (item) =>
          item.tz.toLowerCase().includes(q) ||
          item.label.toLowerCase().includes(q)
      )
      .slice(0, 80);
  }, [allZones, searchQuery]);

  const hasValidZone = isValidIanaTimeZone(timeZone);
  const shortLabel = hasValidZone ? getShortZoneLabel(timeZone) : '';

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        padding: '10px 12px',
        backgroundColor: 'var(--color-bg-darker)',
        border: `1px solid ${!hasValidZone && !isDetecting ? 'var(--color-danger)' : 'var(--color-border)'}`,
        borderRadius: 'var(--radius-md)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
          <Globe size={15} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
          {isDetecting ? (
            <span style={{ color: 'var(--color-text-muted)' }}>
              Detecting time zone from map pin...
            </span>
          ) : hasValidZone ? (
            <span style={{ color: 'var(--color-text)' }}>
              <strong>Time zone:</strong> {timeZone} ({shortLabel})
              {detectedFromPin ? ', detected from the map pin' : ''}
            </span>
          ) : (
            <span style={{ color: 'var(--color-danger)' }}>
              Time zone required — pin a location on the map or select a zone.
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setPickerOpen((prev) => !prev);
            setSearchQuery('');
          }}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            color: 'var(--color-text)',
            textDecoration: 'underline',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {pickerOpen ? 'Close' : hasValidZone ? 'Change' : 'Choose'}
        </button>
      </div>

      {detectionError && (
        <div style={{ fontSize: '12px', color: 'var(--color-warning)' }}>
          {detectionError}
        </div>
      )}

      {pickerOpen && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            marginTop: '4px',
            padding: '8px',
            backgroundColor: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: '10px',
                color: 'var(--color-text-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search IANA time zone (e.g. Asia/Kolkata, IST, Europe/London)..."
              autoFocus
              style={{
                width: '100%',
                backgroundColor: 'var(--color-bg-darker)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-sm)',
                padding: '7px 30px 7px 30px',
                fontSize: '13px',
                outline: 'none',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                style={{
                  position: 'absolute',
                  right: '8px',
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-text-muted)',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'flex',
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div
            style={{
              maxHeight: '190px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            {filteredZones.length === 0 ? (
              <div style={{ padding: '10px', fontSize: '12px', color: 'var(--color-text-muted)', textAlign: 'center' }}>
                No matching IANA time zones found.
              </div>
            ) : (
              filteredZones.map((item) => {
                const isSelected = item.tz === timeZone;
                return (
                  <button
                    key={item.tz}
                    type="button"
                    onClick={() => {
                      onChange(item.tz, true);
                      setPickerOpen(false);
                      setSearchQuery('');
                    }}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      width: '100%',
                      textAlign: 'left',
                      padding: '6px 10px',
                      borderRadius: 'var(--radius-sm)',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '13px',
                      backgroundColor: isSelected ? 'var(--color-primary)' : 'transparent',
                      color: isSelected ? '#ffffff' : 'var(--color-text)',
                    }}
                  >
                    <span>{item.tz}</span>
                    <span
                      style={{
                        fontSize: '11px',
                        fontFamily: 'monospace',
                        opacity: isSelected ? 0.95 : 0.75,
                      }}
                    >
                      {item.label}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
