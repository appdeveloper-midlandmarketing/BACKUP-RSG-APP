import React, { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import { ExternalLink, MapPin } from 'lucide-react';
import type { SosAlert } from '../types';
import {
  extractBranchTimeZone,
  formatTimeInZone,
  formatUtcTooltip,
} from '../../../utils/timezone';

interface SOSMapProps {
  alert: SosAlert;
  height?: string;
}

// Custom pulsing red panic beacon icon
const sosGuardIcon = L.divIcon({
  className: 'rsg-map-icon-sos',
  html: `<div style="
    width: 38px;
    height: 38px;
    background-color: #eb0505;
    border: 3px solid #ffffff;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #ffffff;
    box-shadow: 0 0 18px rgba(235, 5, 5, 0.9);
    animation: rsgSosPulse 1.2s infinite;
  ">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 9v4"/><path d="M12 17h.01"/><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
    </svg>
  </div>`,
  iconSize: [38, 38],
  iconAnchor: [19, 19],
});

// Branch hub icon
const branchIcon = L.divIcon({
  className: 'rsg-map-icon-branch',
  html: `<div style="
    width: 32px;
    height: 32px;
    background-color: #262626;
    border: 2px solid #eb0505;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #ffffff;
    box-shadow: 0 0 8px rgba(0,0,0,0.5);
  ">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><path d="M9 22v-4h6v4"/>
    </svg>
  </div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 16],
});

function MapRecenter({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], 16);
  }, [lat, lng, map]);
  return null;
}

export const SOSMap: React.FC<SOSMapProps> = ({ alert, height = '320px' }) => {
  const lat = Number(alert.lat);
  const lng = Number(alert.lng);
  const accuracy = alert.accuracy_m ? Number(alert.accuracy_m) : null;
  const mapUrl = `https://maps.google.com/?q=${lat},${lng}`;

  const hasBranchCoords =
    alert.branch_lat !== undefined &&
    alert.branch_lng !== undefined &&
    !isNaN(Number(alert.branch_lat)) &&
    !isNaN(Number(alert.branch_lng));

  return (
    <div style={{ position: 'relative', width: '100%', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
      <style>{`
        @keyframes rsgSosPulse {
          0% {
            box-shadow: 0 0 0 0 rgba(235, 5, 5, 0.85);
            transform: scale(0.98);
          }
          70% {
            box-shadow: 0 0 0 22px rgba(235, 5, 5, 0);
            transform: scale(1.05);
          }
          100% {
            box-shadow: 0 0 0 0 rgba(235, 5, 5, 0);
            transform: scale(0.98);
          }
        }
      `}</style>

      {/* Direct Google Maps External Button */}
      <a
        href={mapUrl}
        target="_blank"
        rel="noopener noreferrer"
        style={{
          position: 'absolute',
          top: '12px',
          right: '12px',
          zIndex: 1000,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '8px 14px',
          backgroundColor: 'rgba(38, 38, 38, 0.92)',
          color: 'var(--color-text)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--color-border)',
          fontSize: '12px',
          fontWeight: 600,
          textDecoration: 'none',
          boxShadow: 'var(--shadow-md)',
          backdropFilter: 'blur(4px)',
          transition: 'all 0.2s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor = 'var(--color-primary)';
          e.currentTarget.style.color = '#ffffff';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = 'rgba(38, 38, 38, 0.92)';
          e.currentTarget.style.color = 'var(--color-text)';
        }}
      >
        <ExternalLink size={14} />
        <span>Open in Google Maps</span>
      </a>

      {/* Lat/Lng readout badge */}
      <div
        style={{
          position: 'absolute',
          bottom: '12px',
          left: '12px',
          zIndex: 1000,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '6px 12px',
          backgroundColor: 'rgba(38, 38, 38, 0.88)',
          color: 'var(--color-text)',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--color-border)',
          fontSize: '11px',
          fontFamily: 'monospace',
          backdropFilter: 'blur(4px)',
        }}
      >
        <MapPin size={12} style={{ color: 'var(--color-primary)' }} />
        <span>{lat.toFixed(6)}, {lng.toFixed(6)}</span>
        {accuracy && (
          <span style={{ color: 'var(--color-text-muted)' }}>(±{Math.round(accuracy)}m)</span>
        )}
      </div>

      <MapContainer
        center={[lat, lng]}
        zoom={16}
        scrollWheelZoom={false}
        style={{ height, width: '100%', backgroundColor: 'var(--color-bg-darker)' }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapRecenter lat={lat} lng={lng} />

        {/* Accuracy Circle */}
        {accuracy && accuracy > 0 && (
          <Circle
            center={[lat, lng]}
            radius={accuracy}
            pathOptions={{
              color: '#eb0505',
              fillColor: '#eb0505',
              fillOpacity: 0.18,
              weight: 1,
              dashArray: '4, 4',
            }}
          />
        )}

        {/* SOS Guard Location Marker */}
        <Marker position={[lat, lng]} icon={sosGuardIcon}>
          <Popup>
            <div style={{ color: '#000', fontSize: '13px', lineHeight: 1.4 }}>
              <strong>🚨 Guard SOS Location</strong>
              <div>Guard: {alert.user_name || 'Security Officer'}</div>
              <div>Branch: {alert.branch_name}</div>
              <div title={formatUtcTooltip(alert.server_time)}>
                Time: {formatTimeInZone(alert.server_time, extractBranchTimeZone(alert), { includeSeconds: true })}
              </div>
            </div>
          </Popup>
        </Marker>

        {/* Branch Marker if available */}
        {hasBranchCoords && (
          <Marker
            position={[Number(alert.branch_lat), Number(alert.branch_lng)]}
            icon={branchIcon}
          >
            <Popup>
              <div style={{ color: '#000', fontSize: '13px' }}>
                <strong>Branch Hub: {alert.branch_name}</strong>
                <div>{alert.branch_address || ''}</div>
              </div>
            </Popup>
          </Marker>
        )}
      </MapContainer>
    </div>
  );
};
