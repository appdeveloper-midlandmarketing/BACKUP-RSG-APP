import React, { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { ExternalLink, MapPin } from 'lucide-react';
import type { Incident } from '../types';

interface IncidentMapProps {
  incident: Incident;
  height?: string;
}

// Marker icon for incident location
const incidentPinIcon = L.divIcon({
  className: 'rsg-incident-map-pin',
  html: `<div style="
    width: 36px;
    height: 36px;
    background-color: #eb0505;
    border: 3px solid #ffffff;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #ffffff;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.6);
  ">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/>
      <circle cx="12" cy="10" r="3"/>
    </svg>
  </div>`,
  iconSize: [36, 36],
  iconAnchor: [18, 36],
  popupAnchor: [0, -36],
});

function MapRecenter({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], 16, { animate: true });
  }, [lat, lng, map]);
  return null;
}

export const IncidentMap: React.FC<IncidentMapProps> = ({ incident, height = '320px' }) => {
  const hasCoords =
    incident.lat !== null &&
    incident.lat !== undefined &&
    incident.lng !== null &&
    incident.lng !== undefined &&
    !isNaN(Number(incident.lat)) &&
    !isNaN(Number(incident.lng));

  if (!hasCoords) {
    return (
      <div
        style={{
          height,
          backgroundColor: 'var(--color-bg-darker)',
          borderRadius: '8px',
          border: '1px dashed var(--color-border)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--color-text-muted)',
          padding: '24px',
          textAlign: 'center',
        }}
      >
        <MapPin size={32} style={{ marginBottom: '8px', opacity: 0.6 }} />
        <span style={{ fontWeight: 600, color: 'var(--color-text)', marginBottom: '4px' }}>
          {incident.location_name || 'No GPS Coordinates'}
        </span>
        <span style={{ fontSize: '0.85rem' }}>
          GPS coordinates were not recorded for this incident.
        </span>
      </div>
    );
  }

  const lat = Number(incident.lat);
  const lng = Number(incident.lng);
  const mapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;

  return (
    <div style={{ position: 'relative', width: '100%', borderRadius: '8px', overflow: 'hidden' }}>
      <div style={{ height, width: '100%', zIndex: 1 }}>
        <MapContainer
          center={[lat, lng]}
          zoom={16}
          scrollWheelZoom={false}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapRecenter lat={lat} lng={lng} />
          <Marker position={[lat, lng]} icon={incidentPinIcon}>
            <Popup>
              <div style={{ color: '#111', fontSize: '0.85rem', lineHeight: '1.4' }}>
                <strong style={{ color: '#eb0505', display: 'block', marginBottom: '4px' }}>
                  {incident.incident_number}
                </strong>
                <div>{incident.location_name}</div>
                <div style={{ fontSize: '0.75rem', color: '#666', marginTop: '4px' }}>
                  {lat.toFixed(5)}, {lng.toFixed(5)}
                </div>
              </div>
            </Popup>
          </Marker>
        </MapContainer>
      </div>

      {/* External Map Action Overlay */}
      <a
        href={mapsUrl}
        target="_blank"
        rel="noopener noreferrer"
        style={{
          position: 'absolute',
          bottom: '12px',
          right: '12px',
          zIndex: 999,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '6px 12px',
          backgroundColor: 'rgba(61, 61, 61, 0.95)',
          color: '#ffffff',
          borderRadius: '6px',
          border: '1px solid var(--color-border)',
          fontSize: '0.8rem',
          fontWeight: 600,
          textDecoration: 'none',
          boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
        }}
      >
        <ExternalLink size={14} /> Open in Google Maps
      </a>
    </div>
  );
};
