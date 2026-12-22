import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowUpRight,
  Briefcase,
  Building2,
  Calendar,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  FolderKanban,
  Globe,
  Info,
  LayoutGrid,
  Mail,
  MapPin,
  MessageSquareText,
  PencilLine,
  Phone,
  Receipt,
  RefreshCw,
  ShieldCheck,
  User,
} from 'lucide-react';
import { ApiClientError, clientApi } from '../api/client';
import type { ClientProfileResponse, ClientProfileStatus } from '../types';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { NewRequestModal } from './dashboard/NewRequestModal';
import './profile/profile.css';

// ─── Safe Formatting Helpers ─────────────────────────────────────────────────

function cleanText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function getInitials(name: string | null | undefined): string {
  const cleaned = cleanText(name);
  if (!cleaned) return 'RS';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function parsePlainDate(value: unknown): Date | null {
  const raw = cleanText(value);
  if (!raw) return null;
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function formatClientSince(value: unknown, style: 'short' | 'long' = 'short'): string | null {
  const date = parsePlainDate(value);
  if (!date) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: style === 'long' ? 'numeric' : undefined,
      month: style === 'long' ? 'long' : 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  } catch {
    return null;
  }
}

function formatTenureLabel(value: unknown): string | null {
  const start = parsePlainDate(value);
  if (!start) return null;
  const now = new Date();
  const months =
    (now.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (now.getUTCMonth() - start.getUTCMonth());
  if (months < 0) return null;
  if (months < 1) return 'New partner';
  if (months < 12) return `${months} mo`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (rem === 0) return `${years} ${years === 1 ? 'yr' : 'yrs'}`;
  return `${years}y ${rem}m`;
}

function formatUpdatedAt(value: unknown): string | null {
  const raw = cleanText(value);
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return null;
  }
}

function getSafeHttpUrl(value: unknown): string | null {
  const raw = cleanText(value);
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function formatWebsiteDisplay(value: string): string {
  return value.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

function getSafePhotoUrl(value: unknown): string | null {
  const raw = cleanText(value);
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) {
    return getSafeHttpUrl(raw);
  }
  if (
    raw.startsWith('//') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ||
    raw.includes('..') ||
    raw.includes('\\')
  ) {
    return null;
  }
  return raw.startsWith('/') ? raw : `/${raw}`;
}

function getSafeTelHref(value: string): string | null {
  const stripped = value.replace(/[^\d+*#,;()-]/g, '');
  return stripped.length > 0 ? `tel:${stripped}` : null;
}

function getSafeMailtoHref(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || !trimmed.includes('@') || /[\r\n]/.test(trimmed)) return null;
  return `mailto:${encodeURIComponent(trimmed).replace(/%40/g, '@')}`;
}

function formatStatusLabel(status: ClientProfileStatus | string | null | undefined): string | null {
  const raw = cleanText(status);
  if (!raw) return null;
  const upper = raw.toUpperCase();
  if (upper === 'ACTIVE') return 'Active';
  if (upper === 'INACTIVE') return 'Inactive';
  if (upper === 'ARCHIVED') return 'Archived';
  return null;
}

function isStatusActive(status: ClientProfileStatus | string | null | undefined): boolean {
  return cleanText(status)?.toUpperCase() === 'ACTIVE';
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

// ─── Reusable Subcomponents ──────────────────────────────────────────────────

const SafeAvatar: React.FC<{
  photoUrl: string | null;
  name: string | null;
  variant: 'hero' | 'contact';
  alt: string;
}> = ({ photoUrl, name, variant, alt }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [photoUrl]);

  const safeSrc = getSafePhotoUrl(photoUrl);
  const initials = getInitials(name);

  if (variant === 'hero') {
    return (
      <div className="cp-prof-avatar-shell">
        {safeSrc && !failed ? (
          <img
            src={safeSrc}
            alt={alt}
            className="cp-prof-avatar-img"
            onError={() => setFailed(true)}
          />
        ) : (
          <div className="cp-prof-avatar-fallback" aria-label={alt} role="img">
            {initials}
          </div>
        )}
      </div>
    );
  }

  if (safeSrc && !failed) {
    return (
      <img
        src={safeSrc}
        alt={alt}
        className="cp-prof-avatar-sm"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div className="cp-prof-avatar-sm-fallback" aria-label={alt} role="img">
      {initials}
    </div>
  );
};

const CopyButton: React.FC<{
  text: string;
  ariaLabel: string;
  label?: string;
}> = ({ text, ariaLabel, label }) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = useCallback(async () => {
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, 1800);
  }, [text]);

  return (
    <span className="cp-prof-copy-wrap">
      <button
        type="button"
        className={`cp-prof-copy-btn${copied ? ' is-copied' : ''}`}
        onClick={handleCopy}
        aria-label={copied ? 'Copied' : ariaLabel}
        title={label ? undefined : copied ? 'Copied' : ariaLabel}
      >
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        {label && <span>{copied ? 'Copied' : label}</span>}
      </button>
      {copied && (
        <span role="status" aria-live="polite" className="cp-prof-tooltip">
          Copied
        </span>
      )}
    </span>
  );
};

const StatusChip: React.FC<{ status: ClientProfileStatus | string | null | undefined }> = ({
  status,
}) => {
  const label = formatStatusLabel(status);
  if (!label) return <span className="cp-prof-value cp-prof-value-empty">-</span>;
  const active = isStatusActive(status);
  return (
    <span className={`cp-prof-chip ${active ? 'cp-prof-chip-active' : 'cp-prof-chip-muted'}`}>
      <span className="cp-prof-status-dot" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};

const ProfileSkeleton: React.FC = () => (
  <div className="cp-prof-container" aria-busy="true" aria-label="Loading company profile">
    <section className="cp-prof-card cp-prof-hero">
      <div className="cp-prof-hero-banner" />
      <div className="cp-prof-hero-body">
        <div className="cp-prof-hero-top">
          <div className="cp-prof-hero-identity">
            <div
              className="cp-prof-skel"
              style={{ width: '84px', height: '84px', borderRadius: '9999px', flexShrink: 0 }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', flex: 1, minWidth: 0 }}>
              <div className="cp-prof-skel" style={{ width: 'min(300px, 70%)', height: '28px' }} />
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <div className="cp-prof-skel" style={{ width: '110px', height: '18px' }} />
                <div className="cp-prof-skel" style={{ width: '140px', height: '18px' }} />
                <div className="cp-prof-skel" style={{ width: '150px', height: '18px' }} />
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <div className="cp-prof-skel" style={{ width: '96px', height: '38px' }} />
            <div className="cp-prof-skel" style={{ width: '140px', height: '38px' }} />
          </div>
        </div>
        <div className="cp-prof-kpi-grid">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="cp-prof-skel" style={{ height: '72px', borderRadius: '14px' }} />
          ))}
        </div>
      </div>
    </section>

    <div className="cp-prof-skel" style={{ width: '340px', maxWidth: '100%', height: '48px', borderRadius: '14px' }} />

    <div className="cp-prof-grid">
      {[0, 1].map((idx) => (
        <section key={idx} className="cp-prof-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="cp-prof-skel" style={{ width: '170px', height: '24px' }} />
            <div className="cp-prof-skel" style={{ width: '126px', height: '34px' }} />
          </div>
          <div className="cp-prof-fields">
            <div className="cp-prof-skel" style={{ height: '44px' }} />
            <div className="cp-prof-skel" style={{ height: '44px' }} />
            <div className="cp-prof-skel" style={{ height: '44px' }} />
          </div>
        </section>
      ))}
      <section className="cp-prof-card cp-prof-card-wide">
        <div className="cp-prof-skel" style={{ width: '190px', height: '24px' }} />
        <div className="cp-prof-billing-layout">
          <div className="cp-prof-skel" style={{ height: '160px', borderRadius: '16px' }} />
          <div className="cp-prof-skel" style={{ height: '160px', borderRadius: '16px' }} />
        </div>
      </section>
    </div>
  </div>
);

type ProfileTabKey = 'all' | 'company' | 'billing';
type ChangeSectionKey = 'company' | 'contact' | 'billing';

const CHANGE_SECTION_CONFIG: Record<ChangeSectionKey, { title: string; message: string }> = {
  company: {
    title: 'Update Company Details',
    message: 'Please update our company details: ',
  },
  contact: {
    title: 'Update Primary Contact Details',
    message: 'Please update our primary contact person details: ',
  },
  billing: {
    title: 'Update Billing Details',
    message: 'Please update our billing details: ',
  },
};

// ─── Main Profile Content ────────────────────────────────────────────────────

const ProfileContent: React.FC = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<ProfileTabKey>('all');
  const [changeSection, setChangeSection] = useState<ChangeSectionKey | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const codeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (codeTimerRef.current !== null) window.clearTimeout(codeTimerRef.current);
    };
  }, []);

  const {
    data: profile,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<ClientProfileResponse, Error>({
    queryKey: ['client-profile'],
    queryFn: () => clientApi.getProfile(),
    staleTime: 60 * 1000,
  });

  const handleCopyCode = useCallback(async (code: string) => {
    const ok = await copyTextToClipboard(code);
    if (!ok) return;
    setCodeCopied(true);
    if (codeTimerRef.current !== null) window.clearTimeout(codeTimerRef.current);
    codeTimerRef.current = window.setTimeout(() => {
      setCodeCopied(false);
      codeTimerRef.current = null;
    }, 1800);
  }, []);

  if (isLoading) {
    return (
      <div className="cp-prof-root">
        <ProfileSkeleton />
      </div>
    );
  }

  if (isError || !profile) {
    const apiErr = error instanceof ApiClientError ? error : null;
    const isNotFound = apiErr?.status === 404;
    const message = isNotFound
      ? 'Profile is not available right now.'
      : apiErr?.message || error?.message || 'Unable to load your company profile.';

    return (
      <div className="cp-prof-root">
        <div className="cp-prof-container">
          <section className="cp-prof-card cp-prof-error-card cp-prof-enter" role="alert">
            <div className="cp-prof-error-icon">
              <AlertCircle size={26} aria-hidden="true" />
            </div>
            <h1 className="cp-prof-error-title">
              {isNotFound ? 'Profile unavailable' : 'Could not load Company Profile'}
            </h1>
            <p className="cp-prof-error-msg">{message}</p>
            <button
              type="button"
              className="cp-prof-primary-btn"
              onClick={() => refetch()}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </section>
        </div>
      </div>
    );
  }

  const company = profile.company || {};
  const contact = profile.contact || {};
  const billing = profile.billing || {};
  const summary = profile.summary || {};

  const activeBranches = Number.isFinite(Number(summary.activeBranches))
    ? Number(summary.activeBranches)
    : 0;
  const totalBranches = Number.isFinite(Number(summary.totalBranches))
    ? Number(summary.totalBranches)
    : activeBranches;
  const activeProjects = Number.isFinite(Number(summary.activeProjects))
    ? Number(summary.activeProjects)
    : 0;
  const openRequests = Number.isFinite(Number(summary.openRequests))
    ? Number(summary.openRequests)
    : 0;

  const companyName = cleanText(company.name);
  const companyCode = cleanText(company.code);
  const companyIndustry = cleanText(company.industry);
  const rawWebsite = cleanText(company.website);
  const safeWebsiteUrl = getSafeHttpUrl(rawWebsite);
  const clientSinceShort = formatClientSince(company.clientSince, 'short');
  const clientSinceLong = formatClientSince(company.clientSince, 'long');
  const tenure = formatTenureLabel(company.clientSince);
  const updatedLabel = formatUpdatedAt(company.updatedAt);

  const contactName = cleanText(contact.name);
  const contactEmail = cleanText(contact.email);
  const contactPhone = cleanText(contact.phone);
  const contactMailto = contactEmail ? getSafeMailtoHref(contactEmail) : null;
  const contactTel = contactPhone ? getSafeTelHref(contactPhone) : null;

  const billingStreet = cleanText(billing.address);
  const billingCity = cleanText(billing.city);
  const billingState = cleanText(billing.state);
  const billingCountry = cleanText(billing.country);
  const billingZip = cleanText(billing.zip);
  const billingPhone = cleanText(billing.phone);
  const billingEmail = cleanText(billing.email);
  const billingMailto = billingEmail ? getSafeMailtoHref(billingEmail) : null;
  const billingTel = billingPhone ? getSafeTelHref(billingPhone) : null;

  const cityStateLine = [billingCity, billingState].filter(Boolean).join(', ');
  const zipCountryLine = [billingZip, billingCountry].filter(Boolean).join(' ');
  const addressLines = [billingStreet, cityStateLine, zipCountryLine].filter(Boolean) as string[];
  const fullAddressText = addressLines.join('\n');

  const sameAsPrimaryEmail =
    Boolean(contactEmail && billingEmail) &&
    contactEmail!.toLowerCase() === billingEmail!.toLowerCase();
  const sameAsPrimaryPhone =
    Boolean(contactPhone && billingPhone) &&
    contactPhone!.replace(/\s+/g, '') === billingPhone!.replace(/\s+/g, '');
  const billingMatchesPrimary = sameAsPrimaryEmail && sameAsPrimaryPhone;

  const showCompanyAndContact = activeTab === 'all' || activeTab === 'company';
  const showBilling = activeTab === 'all' || activeTab === 'billing';
  const statusLabel = formatStatusLabel(contact.status);
  const activeModalConfig = changeSection ? CHANGE_SECTION_CONFIG[changeSection] : null;

  return (
    <div className="cp-prof-root">
      <div className="cp-prof-container">
        {/* ── Hero Identity Card ──────────────────────────────────────── */}
        <section
          className="cp-prof-card cp-prof-hero cp-prof-enter"
          style={{ '--stagger': 0 } as React.CSSProperties}
          aria-label="Company profile overview"
        >
          <div className="cp-prof-hero-banner" aria-hidden="true" />
          <div className="cp-prof-hero-body">
            <div className="cp-prof-hero-top">
              <div className="cp-prof-hero-identity">
                <SafeAvatar
                  photoUrl={contact.photoUrl ?? null}
                  name={companyName || contactName}
                  variant="hero"
                  alt={companyName ? `${companyName} logo` : 'Company logo'}
                />

                <div className="cp-prof-hero-title-group">
                  <div className="cp-prof-title-row">
                    <h1 className="cp-prof-title">{companyName || 'Company Profile'}</h1>
                    {companyCode && (
                      <span className="cp-prof-copy-wrap">
                        <button
                          type="button"
                          className={`cp-prof-chip cp-prof-chip-code${codeCopied ? ' is-copied' : ''}`}
                          onClick={() => handleCopyCode(companyCode)}
                          aria-label={`Copy client code ${companyCode}`}
                          title="Click to copy client code"
                        >
                          <span>{companyCode}</span>
                          {codeCopied ? (
                            <Check size={12} aria-hidden="true" />
                          ) : (
                            <Copy size={12} aria-hidden="true" />
                          )}
                        </button>
                        {codeCopied && (
                          <span role="status" aria-live="polite" className="cp-prof-tooltip">
                            Copied
                          </span>
                        )}
                      </span>
                    )}
                    {statusLabel && <StatusChip status={contact.status} />}
                  </div>

                  <div className="cp-prof-meta-row">
                    {companyIndustry && (
                      <span className="cp-prof-meta-item">
                        <Briefcase size={14} aria-hidden="true" />
                        <span>{companyIndustry}</span>
                      </span>
                    )}
                    <span className="cp-prof-meta-item">
                      <Calendar size={14} aria-hidden="true" />
                      <span>{clientSinceShort ? `Client since ${clientSinceShort}` : 'Client since -'}</span>
                      {tenure && <span className="cp-prof-tenure">{tenure}</span>}
                    </span>
                    {rawWebsite && (
                      <span className="cp-prof-meta-item">
                        <Globe size={14} aria-hidden="true" />
                        {safeWebsiteUrl ? (
                          <a
                            href={safeWebsiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="cp-prof-link"
                          >
                            <span>{formatWebsiteDisplay(rawWebsite)}</span>
                            <ExternalLink size={12} aria-hidden="true" />
                          </a>
                        ) : (
                          <span>{rawWebsite}</span>
                        )}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="cp-prof-hero-actions">
                <button
                  type="button"
                  className="cp-prof-secondary-btn"
                  onClick={() => refetch()}
                  disabled={isFetching}
                  aria-label="Refresh profile"
                >
                  <RefreshCw size={15} className={isFetching ? 'cp-prof-spin' : undefined} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  className="cp-prof-primary-btn"
                  onClick={() => setChangeSection(activeTab === 'billing' ? 'billing' : 'company')}
                >
                  <PencilLine size={15} aria-hidden="true" />
                  <span>Request update</span>
                </button>
              </div>
            </div>

            {/* Quick-Glance KPI Strip */}
            <div className="cp-prof-kpi-grid">
              <Link to="/branches" className="cp-prof-kpi">
                <span className="cp-prof-kpi-icon" aria-hidden="true">
                  <Building2 size={18} />
                </span>
                <span className="cp-prof-kpi-body">
                  <span className="cp-prof-kpi-label">Active Sites</span>
                  <span className="cp-prof-kpi-value">{activeBranches}</span>
                  <span className="cp-prof-kpi-sub">
                    {totalBranches > activeBranches
                      ? `of ${totalBranches} total branches`
                      : 'All sites active'}
                  </span>
                </span>
                <ArrowUpRight size={16} className="cp-prof-kpi-arrow" aria-hidden="true" />
              </Link>

              <div className="cp-prof-kpi">
                <span className="cp-prof-kpi-icon is-info" aria-hidden="true">
                  <FolderKanban size={18} />
                </span>
                <span className="cp-prof-kpi-body">
                  <span className="cp-prof-kpi-label">Active Projects</span>
                  <span className="cp-prof-kpi-value">{activeProjects}</span>
                  <span className="cp-prof-kpi-sub">
                    {activeProjects === 1 ? '1 active contract' : `${activeProjects} active contracts`}
                  </span>
                </span>
              </div>

              <Link to="/requests" className="cp-prof-kpi">
                <span className="cp-prof-kpi-icon is-warning" aria-hidden="true">
                  <MessageSquareText size={18} />
                </span>
                <span className="cp-prof-kpi-body">
                  <span className="cp-prof-kpi-label">Open Requests</span>
                  <span className="cp-prof-kpi-value">{openRequests}</span>
                  <span className="cp-prof-kpi-sub">
                    {openRequests === 0 ? 'No pending requests' : 'Awaiting or in progress'}
                  </span>
                </span>
                <ArrowUpRight size={16} className="cp-prof-kpi-arrow" aria-hidden="true" />
              </Link>

              <div className="cp-prof-kpi">
                <span
                  className={`cp-prof-kpi-icon ${isStatusActive(contact.status) ? 'is-success' : ''}`}
                  aria-hidden="true"
                >
                  <ShieldCheck size={18} />
                </span>
                <span className="cp-prof-kpi-body">
                  <span className="cp-prof-kpi-label">Account Status</span>
                  <span className="cp-prof-kpi-value" style={{ fontSize: '18px' }}>
                    {statusLabel || '-'}
                  </span>
                  <span className="cp-prof-kpi-sub">Verified client account</span>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* ── View Switcher Tabs ──────────────────────────────────────── */}
        <div
          className="cp-prof-tabs cp-prof-enter"
          style={{ '--stagger': 1 } as React.CSSProperties}
          role="tablist"
          aria-label="Profile sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'all'}
            className={`cp-prof-tab${activeTab === 'all' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('all')}
          >
            <LayoutGrid size={15} aria-hidden="true" />
            <span>Overview</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'company'}
            className={`cp-prof-tab${activeTab === 'company' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('company')}
          >
            <Building2 size={15} aria-hidden="true" />
            <span>Company &amp; Contact</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'billing'}
            className={`cp-prof-tab${activeTab === 'billing' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('billing')}
          >
            <Receipt size={15} aria-hidden="true" />
            <span>Billing Details</span>
          </button>
        </div>

        {/* ── Detail Cards Grid ───────────────────────────────────────── */}
        <div className="cp-prof-grid">
          {showCompanyAndContact && (
            <>
              {/* 1. Company Details */}
              <section
                className="cp-prof-card cp-prof-enter"
                style={{ '--stagger': 2 } as React.CSSProperties}
                aria-labelledby="profile-company-heading"
              >
                <div className="cp-prof-card-head">
                  <div className="cp-prof-card-title-wrap">
                    <span className="cp-prof-card-icon" aria-hidden="true">
                      <Building2 size={18} />
                    </span>
                    <div>
                      <h2 id="profile-company-heading" className="cp-prof-card-title">
                        Company Details
                      </h2>
                      <p className="cp-prof-card-sub">Registered organisation identity and partnership info</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cp-prof-change-btn"
                    onClick={() => setChangeSection('company')}
                  >
                    <PencilLine size={14} aria-hidden="true" />
                    <span>Request a change</span>
                  </button>
                </div>

                <div className="cp-prof-fields-grid">
                  <div className="cp-prof-field cp-prof-field-full">
                    <span className="cp-prof-label">Company name</span>
                    <div className="cp-prof-value-row">
                      <span className={`cp-prof-value${companyName ? '' : ' cp-prof-value-empty'}`}>
                        {companyName || '-'}
                      </span>
                      {companyName && (
                        <CopyButton text={companyName} ariaLabel="Copy company name" />
                      )}
                    </div>
                  </div>

                  <div className="cp-prof-field">
                    <span className="cp-prof-label">Client code</span>
                    <div className="cp-prof-value-row">
                      <span
                        className={`cp-prof-value${companyCode ? ' cp-prof-mono' : ' cp-prof-value-empty'}`}
                      >
                        {companyCode || '-'}
                      </span>
                      {companyCode && (
                        <CopyButton text={companyCode} ariaLabel="Copy client code" />
                      )}
                    </div>
                  </div>

                  <div className="cp-prof-field">
                    <span className="cp-prof-label">Industry</span>
                    <div className="cp-prof-value-row">
                      <span className={`cp-prof-value${companyIndustry ? '' : ' cp-prof-value-empty'}`}>
                        {companyIndustry || '-'}
                      </span>
                    </div>
                  </div>

                  <div className="cp-prof-field cp-prof-field-full">
                    <span className="cp-prof-label">Website</span>
                    <div className="cp-prof-value-row">
                      {safeWebsiteUrl && rawWebsite ? (
                        <a
                          href={safeWebsiteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="cp-prof-value cp-prof-link"
                        >
                          <Globe size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
                          <span>{rawWebsite}</span>
                          <ExternalLink size={12} aria-hidden="true" style={{ flexShrink: 0 }} />
                        </a>
                      ) : (
                        <span className={`cp-prof-value${rawWebsite ? '' : ' cp-prof-value-empty'}`}>
                          {rawWebsite || '-'}
                        </span>
                      )}
                      {rawWebsite && (
                        <CopyButton text={rawWebsite} ariaLabel="Copy website URL" />
                      )}
                    </div>
                  </div>

                  <div className="cp-prof-field cp-prof-field-full">
                    <span className="cp-prof-label">Client since</span>
                    <div className="cp-prof-value-row">
                      <span className={`cp-prof-value${clientSinceLong ? '' : ' cp-prof-value-empty'}`}>
                        {clientSinceLong || '-'}
                        {tenure && clientSinceLong && (
                          <span className="cp-prof-value-sub">({tenure})</span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* 2. Primary Contact Person */}
              <section
                className="cp-prof-card cp-prof-enter"
                style={{ '--stagger': 3 } as React.CSSProperties}
                aria-labelledby="profile-contact-heading"
              >
                <div className="cp-prof-card-head">
                  <div className="cp-prof-card-title-wrap">
                    <span className="cp-prof-card-icon" aria-hidden="true">
                      <User size={18} />
                    </span>
                    <div>
                      <h2 id="profile-contact-heading" className="cp-prof-card-title">
                        Primary Contact
                      </h2>
                      <p className="cp-prof-card-sub">Authorised point of contact for your account</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cp-prof-change-btn"
                    onClick={() => setChangeSection('contact')}
                  >
                    <PencilLine size={14} aria-hidden="true" />
                    <span>Request a change</span>
                  </button>
                </div>

                <div className="cp-prof-contact-banner">
                  <div className="cp-prof-contact-id">
                    <SafeAvatar
                      photoUrl={contact.photoUrl ?? null}
                      name={contactName || companyName}
                      variant="contact"
                      alt={contactName ? `${contactName} photo` : 'Primary contact photo'}
                    />
                    <div style={{ minWidth: 0 }}>
                      <p className="cp-prof-contact-name">{contactName || '-'}</p>
                      <p className="cp-prof-contact-role">Authorised Account Representative</p>
                    </div>
                  </div>

                  <div className="cp-prof-quick-actions">
                    {contactMailto && (
                      <a href={contactMailto} className="cp-prof-quick-btn">
                        <Mail size={13} aria-hidden="true" />
                        <span>Email</span>
                      </a>
                    )}
                    {contactTel && (
                      <a href={contactTel} className="cp-prof-quick-btn">
                        <Phone size={13} aria-hidden="true" />
                        <span>Call</span>
                      </a>
                    )}
                  </div>
                </div>

                <div className="cp-prof-fields">
                  <div className="cp-prof-field">
                    <span className="cp-prof-label">Email address</span>
                    <div className="cp-prof-value-row">
                      {contactEmail && contactMailto ? (
                        <a href={contactMailto} className="cp-prof-value cp-prof-link">
                          <Mail size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
                          <span>{contactEmail}</span>
                        </a>
                      ) : (
                        <span className={`cp-prof-value${contactEmail ? '' : ' cp-prof-value-empty'}`}>
                          {contactEmail || '-'}
                        </span>
                      )}
                      {contactEmail && (
                        <CopyButton text={contactEmail} ariaLabel="Copy contact email" />
                      )}
                    </div>
                  </div>

                  <div className="cp-prof-field">
                    <span className="cp-prof-label">Phone number</span>
                    <div className="cp-prof-value-row">
                      {contactPhone && contactTel ? (
                        <a href={contactTel} className="cp-prof-value cp-prof-link">
                          <Phone size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
                          <span>{contactPhone}</span>
                        </a>
                      ) : (
                        <span className={`cp-prof-value${contactPhone ? '' : ' cp-prof-value-empty'}`}>
                          {contactPhone || '-'}
                        </span>
                      )}
                      {contactPhone && (
                        <CopyButton text={contactPhone} ariaLabel="Copy contact phone" />
                      )}
                    </div>
                  </div>

                  <div className="cp-prof-field">
                    <span className="cp-prof-label">Account status</span>
                    <div className="cp-prof-value-row">
                      <StatusChip status={contact.status} />
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}

          {/* 3. Dedicated Billing Details Card */}
          {showBilling && (
            <section
              className="cp-prof-card cp-prof-card-wide cp-prof-enter"
              style={{ '--stagger': 4 } as React.CSSProperties}
              aria-labelledby="profile-billing-heading"
            >
              <div className="cp-prof-card-head">
                <div className="cp-prof-card-title-wrap">
                  <span className="cp-prof-card-icon" aria-hidden="true">
                    <Receipt size={18} />
                  </span>
                  <div>
                    <h2 id="profile-billing-heading" className="cp-prof-card-title">
                      Billing Details
                    </h2>
                    <p className="cp-prof-card-sub">
                      Registered invoicing address and dedicated accounts payable contact
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="cp-prof-change-btn"
                  onClick={() => setChangeSection('billing')}
                >
                  <PencilLine size={14} aria-hidden="true" />
                  <span>Request billing update</span>
                </button>
              </div>

              <div className="cp-prof-billing-layout">
                {/* Registered Billing Address Card */}
                <div className="cp-prof-billing-address-card">
                  <div className="cp-prof-billing-card-top">
                    <span className="cp-prof-billing-card-title">
                      <MapPin size={14} aria-hidden="true" />
                      <span>Registered Billing Address</span>
                    </span>
                    {fullAddressText && (
                      <CopyButton
                        text={fullAddressText}
                        ariaLabel="Copy full billing address"
                        label="Copy address"
                      />
                    )}
                  </div>

                  <div className="cp-prof-billing-lines">
                    {addressLines.length > 0 ? (
                      addressLines.map((line, index) => (
                        <span key={`${index}-${line}`}>{line}</span>
                      ))
                    ) : (
                      <span className="cp-prof-value-empty">No billing address on file</span>
                    )}
                  </div>

                  <div className="cp-prof-billing-parts">
                    <div className="cp-prof-billing-part">
                      <span className="cp-prof-billing-part-label">Street Address</span>
                      <span className={`cp-prof-billing-part-value${billingStreet ? '' : ' cp-prof-value-empty'}`}>
                        {billingStreet || '-'}
                      </span>
                    </div>
                    <div className="cp-prof-billing-part">
                      <span className="cp-prof-billing-part-label">City</span>
                      <span className={`cp-prof-billing-part-value${billingCity ? '' : ' cp-prof-value-empty'}`}>
                        {billingCity || '-'}
                      </span>
                    </div>
                    <div className="cp-prof-billing-part">
                      <span className="cp-prof-billing-part-label">State / County</span>
                      <span className={`cp-prof-billing-part-value${billingState ? '' : ' cp-prof-value-empty'}`}>
                        {billingState || '-'}
                      </span>
                    </div>
                    <div className="cp-prof-billing-part">
                      <span className="cp-prof-billing-part-label">ZIP / Postcode</span>
                      <span className={`cp-prof-billing-part-value${billingZip ? ' cp-prof-mono' : ' cp-prof-value-empty'}`}>
                        {billingZip || '-'}
                      </span>
                    </div>
                    <div className="cp-prof-billing-part">
                      <span className="cp-prof-billing-part-label">Country</span>
                      <span className={`cp-prof-billing-part-value${billingCountry ? '' : ' cp-prof-value-empty'}`}>
                        {billingCountry || '-'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Accounts Payable Contact Panel */}
                <div className="cp-prof-billing-contact-panel">
                  <div className="cp-prof-billing-contact-head">
                    <span className="cp-prof-billing-card-title">
                      <CreditCard size={14} aria-hidden="true" />
                      <span>Accounts Payable Contact</span>
                    </span>
                    {(billingEmail || billingPhone) && (
                      <span className="cp-prof-chip cp-prof-chip-soft">
                        {billingMatchesPrimary ? 'Same as primary contact' : 'Dedicated billing contact'}
                      </span>
                    )}
                  </div>

                  <div className="cp-prof-field">
                    <span className="cp-prof-label">Billing email</span>
                    <div className="cp-prof-value-row">
                      {billingEmail && billingMailto ? (
                        <a href={billingMailto} className="cp-prof-value cp-prof-link">
                          <Mail size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
                          <span>{billingEmail}</span>
                        </a>
                      ) : (
                        <span className={`cp-prof-value${billingEmail ? '' : ' cp-prof-value-empty'}`}>
                          {billingEmail || '-'}
                        </span>
                      )}
                      {billingEmail && (
                        <CopyButton text={billingEmail} ariaLabel="Copy billing email" />
                      )}
                    </div>
                  </div>

                  <div className="cp-prof-field">
                    <span className="cp-prof-label">Billing phone</span>
                    <div className="cp-prof-value-row">
                      {billingPhone && billingTel ? (
                        <a href={billingTel} className="cp-prof-value cp-prof-link">
                          <Phone size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
                          <span>{billingPhone}</span>
                        </a>
                      ) : (
                        <span className={`cp-prof-value${billingPhone ? '' : ' cp-prof-value-empty'}`}>
                          {billingPhone || '-'}
                        </span>
                      )}
                      {billingPhone && (
                        <CopyButton text={billingPhone} ariaLabel="Copy billing phone" />
                      )}
                    </div>
                  </div>

                  {(billingMailto || billingTel) && (
                    <div className="cp-prof-quick-actions" style={{ marginTop: '4px' }}>
                      {billingMailto && (
                        <a href={billingMailto} className="cp-prof-quick-btn">
                          <Mail size={13} aria-hidden="true" />
                          <span>Email accounts</span>
                        </a>
                      )}
                      {billingTel && (
                        <a href={billingTel} className="cp-prof-quick-btn">
                          <Phone size={13} aria-hidden="true" />
                          <span>Call accounts</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>

        {/* ── Bottom Info Banner ──────────────────────────────────────── */}
        <div
          className="cp-prof-info-banner cp-prof-enter"
          style={{ '--stagger': 5 } as React.CSSProperties}
          role="note"
        >
          <div className="cp-prof-info-left">
            <Info size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span>
              Your company and billing details are managed securely by your RSG account team. Use
              <strong> Request a change </strong>
              to submit updates.
            </span>
          </div>
          <div className="cp-prof-info-right">
            {updatedLabel && <span>Last updated {updatedLabel}</span>}
            <Link to="/requests" className="cp-prof-quick-btn">
              <MessageSquareText size={13} aria-hidden="true" />
              <span>Requests &amp; Support</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Reusable Request Modal prefilled as Action Request */}
      <NewRequestModal
        isOpen={changeSection !== null}
        onClose={() => setChangeSection(null)}
        branches={[]}
        incidents={[]}
        defaultType="action_request"
        defaultTitle={activeModalConfig?.title || ''}
        defaultMessage={activeModalConfig?.message || ''}
        modalTitle="Request Profile Update"
        showSuccessState
        onViewRequests={() => navigate('/requests')}
        onSubmitted={() => {
          refetch();
        }}
      />
    </div>
  );
};

export const Profile: React.FC = () => {
  const navigate = useNavigate();

  return (
    <ErrorBoundary
      scope="page"
      resetKey="profile"
      onNavigateDashboard={() => navigate('/dashboard')}
    >
      <ProfileContent />
    </ErrorBoundary>
  );
};

export default Profile;
