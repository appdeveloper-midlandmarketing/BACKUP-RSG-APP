import React, { useCallback, useEffect, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle } from 'react-leaflet';
import L from 'leaflet';
import { Building2, MapPin, Users, RefreshCw } from 'lucide-react';
import { clientApi } from '../api/client';
import { ClientBranchItem } from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Skeleton } from '../components/common/Skeleton';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { EmptyState } from '../components/common/EmptyState';
import {
  formatBranchZoneName,
  formatTimeInZone,
  formatViewerLocalTooltip,
  getBranchTimeZone,
} from '../utils/timezone';

// Fix Leaflet default marker icon issue with bundlers
const customIcon = new L.Icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

export const Branches: React.FC = () => {
  const [branches, setBranches] = useState<ClientBranchItem[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<ClientBranchItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBranches = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await clientApi.getBranches();
      const list = res || [];
      setBranches(list);
      setSelectedBranch((prev) => {
        if (prev) {
          const updated = list.find((b) => b.id === prev.id);
          if (updated) return updated;
        }
        return list.length > 0 ? list[0] : null;
      });
    } catch (err: any) {
      setError(err.message || 'Failed to retrieve branch sites.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadBranches();
  }, [loadBranches]);

  const hasValidCoords = (b?: ClientBranchItem | null): b is ClientBranchItem =>
    Boolean(b && Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lng)));

  const mappableBranches = branches.filter(hasValidCoords);
  const centerBranch = hasValidCoords(selectedBranch) ? selectedBranch : mappableBranches[0];

  const defaultCenter: [number, number] = centerBranch
    ? [Number(centerBranch.lat), Number(centerBranch.lng)]
    : [52.4862, -1.8904]; // Default UK coords

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1rem',
          marginBottom: '1.5rem',
        }}
      >
        <div>
          <h1
            style={{
              fontSize: '1.625rem',
              fontWeight: 800,
              color: 'var(--color-text)',
              margin: '0 0 0.25rem 0',
            }}
          >
            Branches & Site Map
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
            Assigned premises, geographical boundaries, and active guard deployment status.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => loadBranches(true)}
          loading={refreshing}
          icon={<RefreshCw size={15} className={refreshing ? 'spin' : ''} />}
        >
          Refresh
        </Button>
      </div>

      {error && <ErrorBanner message={error} type="error" onDismiss={() => setError(null)} />}

      {loading ? (
        <div className="branches-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 360px) 1fr', gap: '1.5rem' }}>
          <Skeleton height="500px" />
          <Skeleton height="500px" />
        </div>
      ) : branches.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Building2 size={40} />}
            title="No branches assigned"
            description="No active branches are linked to your organisation."
          />
        </Card>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(280px, 360px) 1fr',
            gap: '1.5rem',
            alignItems: 'start',
          }}
          className="branches-grid"
        >
          {/* Branch List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {branches.map((b) => {
              const isSelected = selectedBranch?.id === b.id;
              return (
                <div
                  key={b.id}
                  onClick={() => setSelectedBranch(b)}
                  style={{
                    backgroundColor: isSelected ? 'var(--color-surface-hover)' : 'var(--color-surface)',
                    border: isSelected ? '2px solid var(--color-primary)' : '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '1.25rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <div
                        style={{
                          width: '36px',
                          height: '36px',
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: isSelected ? 'var(--color-primary)' : 'var(--color-bg-darker)',
                          color: isSelected ? '#ffffff' : 'var(--color-text)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Building2 size={18} />
                      </div>
                      <div>
                        <h3
                          style={{
                            margin: 0,
                            fontSize: '1rem',
                            fontWeight: 700,
                            color: 'var(--color-text)',
                          }}
                        >
                          {b.name}
                        </h3>
                        <div
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--color-text-muted)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            marginTop: '0.2rem',
                          }}
                        >
                          <MapPin size={12} />
                          {b.address || 'Address on record'}
                        </div>
                      </div>
                    </div>

                    <span
                      style={{
                        fontSize: '0.6875rem',
                        fontWeight: 700,
                        padding: '0.2rem 0.5rem',
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: b.on_duty_guards.length > 0 ? 'var(--color-success-bg)' : 'var(--color-bg-darker)',
                        color: b.on_duty_guards.length > 0 ? 'var(--color-success)' : 'var(--color-text-muted)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {b.on_duty_guards.length} On Duty
                    </span>
                  </div>

                  {/* Expanded detail for selected branch */}
                  {isSelected && (
                    <div
                      style={{
                        marginTop: '1.25rem',
                        paddingTop: '1rem',
                        borderTop: '1px solid var(--color-border)',
                      }}
                    >
                      <div style={{ display: 'flex', gap: '1rem', marginBottom: '1rem', fontSize: '0.75rem' }}>
                        <div>
                          <span style={{ color: 'var(--color-text-muted)' }}>Geofence Radius: </span>
                          <strong style={{ color: 'var(--color-text)' }}>{b.radius_m}m</strong>
                        </div>
                        <div>
                          <span style={{ color: 'var(--color-text-muted)' }}>Time Zone: </span>
                          <strong style={{ color: 'var(--color-text)' }}>
                            {formatBranchZoneName(
                              getBranchTimeZone(b),
                              new Date(),
                              b.timeZoneLabel
                            )}
                          </strong>
                        </div>
                      </div>

                      <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--color-text)', marginBottom: '0.5rem' }}>
                        Active Guards at this Site:
                      </div>

                      {b.on_duty_guards.length === 0 ? (
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                          No guards currently clocked in at this branch.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                          {b.on_duty_guards.map((g, i) => {
                            const guardTz = g.branchTimeZone || getBranchTimeZone(b);
                            return (
                              <div
                                key={i}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  backgroundColor: 'var(--color-bg-darker)',
                                  border: '1px solid var(--color-border)',
                                  borderRadius: 'var(--radius-md)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '0.5rem',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                  <Users size={14} color="var(--color-success)" />
                                  <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--color-text)' }}>
                                    {g.name}
                                  </span>
                                </div>
                                <div style={{ textAlign: 'right', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                                  <div>Shift: {g.shift}</div>
                                  {g.clock_in_time && (
                                    <div
                                      style={{ fontVariantNumeric: 'tabular-nums' }}
                                      title={formatViewerLocalTooltip(g.clock_in_time)}
                                    >
                                      In {formatTimeInZone(g.clock_in_time, guardTz)}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Interactive Leaflet Map */}
          <Card padded={false} style={{ height: '540px', overflow: 'hidden', position: 'relative' }}>
            <MapContainer
              key={selectedBranch?.id || 'map'}
              center={defaultCenter}
              zoom={14}
              scrollWheelZoom={false}
              style={{ height: '100%', width: '100%' }}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />

              {mappableBranches.map((b) => {
                const guards = Array.isArray(b.on_duty_guards) ? b.on_duty_guards : [];
                return (
                  <React.Fragment key={b.id}>
                    <Marker position={[Number(b.lat), Number(b.lng)]} icon={customIcon}>
                      <Popup>
                        <div style={{ color: '#1a1a1a', fontSize: '0.875rem' }}>
                          <strong>{b.name}</strong>
                          <br />
                          {b.address || 'Client Site'}
                          <br />
                          <span style={{ color: '#10b981', fontWeight: 600 }}>
                            {guards.length} {guards.length === 1 ? 'guard' : 'guards'} on duty
                          </span>
                        </div>
                      </Popup>
                    </Marker>
                    <Circle
                      center={[Number(b.lat), Number(b.lng)]}
                      radius={Number(b.radius_m) || 100}
                      pathOptions={{
                        color: '#eb0505',
                        fillColor: '#eb0505',
                        fillOpacity: 0.15,
                        weight: 2,
                      }}
                    />
                  </React.Fragment>
                );
              })}
            </MapContainer>

            {/* Map overlay legend */}
            <div
              style={{
                position: 'absolute',
                bottom: '16px',
                right: '16px',
                backgroundColor: 'var(--color-surface-translucent)',
                backdropFilter: 'blur(4px)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                padding: '0.5rem 0.75rem',
                fontSize: '0.75rem',
                color: 'var(--color-text)',
                zIndex: 400,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
              }}
            >
              <span
                style={{
                  width: '12px',
                  height: '12px',
                  borderRadius: '50%',
                  border: '2px solid #eb0505',
                  backgroundColor: 'rgba(235, 5, 5, 0.2)',
                  display: 'inline-block',
                }}
              />
              <span>Geofence Boundary</span>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
