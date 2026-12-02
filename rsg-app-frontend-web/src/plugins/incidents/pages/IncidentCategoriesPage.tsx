import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Settings,
  Plus,
  ArrowLeft,
  Edit2,
  CheckCircle2,
  XCircle,
  Tag,
  Shield,
  Layers,
} from 'lucide-react';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { incidentsApi } from '../api';
import type { IncidentCategory, IncidentSeverity } from '../types';
import { CategoryModal } from '../components/CategoryModal';

export const IncidentCategoriesPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [modalCategory, setModalCategory] = useState<IncidentCategory | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // 1. Fetch Categories
  const {
    data: categories = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['incidentCategoriesAdmin'],
    queryFn: () => incidentsApi.getCategories(),
  });

  // Create Category Mutation
  const createMutation = useMutation({
    mutationFn: (payload: any) => incidentsApi.createCategory(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['incidentCategoriesAdmin'] });
      queryClient.invalidateQueries({ queryKey: ['incidentCategories'] });
      setIsModalOpen(false);
      setModalCategory(null);
    },
  });

  // Update Category Mutation
  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) =>
      incidentsApi.updateCategory(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['incidentCategoriesAdmin'] });
      queryClient.invalidateQueries({ queryKey: ['incidentCategories'] });
      setIsModalOpen(false);
      setModalCategory(null);
    },
  });

  const getSeverityBadge = (severity: IncidentSeverity) => {
    switch (severity) {
      case 'low':
        return (
          <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 600, backgroundColor: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>
            Low
          </span>
        );
      case 'medium':
        return (
          <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 600, backgroundColor: 'rgba(59, 130, 246, 0.15)', color: '#3b82f6' }}>
            Medium
          </span>
        );
      case 'high':
        return (
          <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 600, backgroundColor: 'rgba(245, 158, 11, 0.2)', color: '#f59e0b' }}>
            High
          </span>
        );
      case 'critical':
        return (
          <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 700, backgroundColor: 'rgba(235, 5, 5, 0.25)', color: '#ff4d4d' }}>
            CRITICAL
          </span>
        );
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <Button
            variant="secondary"
            onClick={() => navigate('/incidents')}
            style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <ArrowLeft size={16} /> Back to Incidents
          </Button>

          <div>
            <h1
              style={{
                fontSize: '1.65rem',
                fontWeight: 700,
                color: 'var(--color-text)',
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
              }}
            >
              <Settings size={26} color="var(--color-primary)" />
              Incident Categories Settings
            </h1>
            <p style={{ margin: '4px 0 0 0', color: 'var(--color-text-muted)', fontSize: '0.88rem' }}>
              Define standard incident classifications, default severities, and activation toggles.
            </p>
          </div>
        </div>

        <Button
          variant="primary"
          onClick={() => {
            setModalCategory(null);
            setIsModalOpen(true);
          }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <Plus size={18} /> Add Category
        </Button>
      </div>

      {error && <ErrorBanner message={(error as Error)?.message} />}

      {/* Table Card */}
      <Card style={{ overflow: 'hidden', padding: 0 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
          <thead>
            <tr
              style={{
                backgroundColor: 'var(--color-bg-darker)',
                borderBottom: '1px solid var(--color-border)',
              }}
            >
              <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                Category Name
              </th>
              <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                Default Severity
              </th>
              <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                Description
              </th>
              <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
                Status
              </th>
              <th style={{ padding: '12px 16px', fontSize: '0.78rem', color: 'var(--color-text-muted)', textAlign: 'right' }}>
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={5} style={{ padding: '36px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                  Loading incident categories...
                </td>
              </tr>
            ) : categories.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '36px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                  No categories configured. Click "Add Category" to create one.
                </td>
              </tr>
            ) : (
              categories.map((cat) => (
                <tr
                  key={cat.id}
                  style={{
                    borderBottom: '1px solid var(--color-border)',
                    opacity: cat.is_active ? 1 : 0.6,
                  }}
                >
                  <td style={{ padding: '14px 16px', fontWeight: 600, color: 'var(--color-text)', fontSize: '0.9rem' }}>
                    {cat.name}
                  </td>
                  <td style={{ padding: '14px 16px' }}>
                    {getSeverityBadge(cat.default_severity)}
                  </td>
                  <td style={{ padding: '14px 16px', color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>
                    {cat.description || '—'}
                  </td>
                  <td style={{ padding: '14px 16px' }}>
                    {cat.is_active ? (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          color: 'var(--color-success)',
                          fontSize: '0.82rem',
                          fontWeight: 500,
                        }}
                      >
                        <CheckCircle2 size={14} /> Active
                      </span>
                    ) : (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          color: 'var(--color-text-dim)',
                          fontSize: '0.82rem',
                        }}
                      >
                        <XCircle size={14} /> Inactive
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setModalCategory(cat);
                        setIsModalOpen(true);
                      }}
                      style={{ padding: '4px 10px', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                      <Edit2 size={14} /> Edit
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      {/* Add / Edit Category Modal */}
      <CategoryModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setModalCategory(null);
        }}
        category={modalCategory}
        onSubmit={async (payload) => {
          if (modalCategory) {
            await updateMutation.mutateAsync({ id: modalCategory.id, payload });
          } else {
            await createMutation.mutateAsync(payload);
          }
        }}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
      />
    </div>
  );
};
