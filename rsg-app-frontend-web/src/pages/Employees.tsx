import React, { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Search,
  UserCheck,
  UserX,
  Shield,
  Edit2,
  Eye,
  AlertTriangle,
  Building2,
  Calendar,
  Clock,
  Briefcase,
  User,
  FileText,
  Mail,
  Phone,
  MapPin,
  ExternalLink,
  KeyRound,
  CheckCircle2,
  Download,
  Upload,
  FileSpreadsheet,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Table } from '../components/common/Table';
import type { Column } from '../components/common/Table';
import { Modal } from '../components/common/Modal';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { PhotoUploadBox } from '../components/common/PhotoUploadBox';
import { DocumentUploadBox, type EmployeeDocumentItem } from '../components/common/DocumentUploadBox';
import { getExpiryInfo } from '../utils/date';

export const Employees: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  // Modals state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editEmployee, setEditEmployee] = useState<any | null>(null);
  const [viewEmployee, setViewEmployee] = useState<any | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // ─── Excel Export & Bulk Import State ────────────────────────────────────────
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [selectedExcelFile, setSelectedExcelFile] = useState<File | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importReport, setImportReport] = useState<{
    totalRows: number;
    importedCount: number;
    failedCount: number;
    created: Array<{
      row: number;
      id: string;
      name: string;
      email: string;
      username: string | null;
      role: string;
      status: string;
    }>;
    errors: Array<{
      row: number;
      name?: string;
      email?: string;
      errors: string[];
    }>;
  } | null>(null);
  const excelFileInputRef = useRef<HTMLInputElement | null>(null);

  // ─── Create Form State ───────────────────────────────────────────────────────
  // 1. Personal Details
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [password, setPassword] = useState('');
  const [address, setAddress] = useState('');
  const [documents, setDocuments] = useState<EmployeeDocumentItem[]>([]);

  // 2. General Information
  const [username, setUsername] = useState('');
  const [position, setPosition] = useState('');

  // 3. Operational Details
  const [payRate, setPayRate] = useState('15.50');
  const [weeklyWorkingHours, setWeeklyWorkingHours] = useState('40');
  const [breakMinutes, setBreakMinutes] = useState('30');
  const [joiningDate, setJoiningDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [brpExpiryDate, setBrpExpiryDate] = useState('');
  const [licenceExpiryDate, setLicenceExpiryDate] = useState('');
  const [licenceNumber, setLicenceNumber] = useState('');
  const [managerialAccess, setManagerialAccess] = useState(false);
  const [restrictEarlyStart, setRestrictEarlyStart] = useState(true);
  const [autoCheckout, setAutoCheckout] = useState(true);

  // ─── Edit Form State ─────────────────────────────────────────────────────────
  const [editData, setEditData] = useState<any>({});
  const [editPassword, setEditPassword] = useState('');
  const [editDocuments, setEditDocuments] = useState<EmployeeDocumentItem[]>([]);
  const [editError, setEditError] = useState<string | null>(null);

  // ─── Queries ────────────────────────────────────────────────────────────────
  const { data: clientsData } = useQuery({
    queryKey: ['clientsListAll'],
    queryFn: () => api.getClients({ limit: 100 }),
  });
  const allClients = clientsData?.items ?? [];

  // Branches list for filtering and branch dropdowns
  const { data: allBranchesData } = useQuery({
    queryKey: ['allBranchesList'],
    queryFn: () => api.getBranches({ limit: 100 }),
  });
  const allBranches = allBranchesData?.items ?? [];

  // Query employees
  const { data, isLoading, error: queryError } = useQuery({
    queryKey: ['employees', page, search, branchFilter, clientFilter, statusFilter],
    queryFn: () =>
      api.getEmployees({
        page,
        limit: 10,
        search,
        branch_id: branchFilter || undefined,
        status: statusFilter || undefined,
      }),
  });
  const employees = data?.items ?? [];
  const pagination = data?.pagination;

  // ─── Mutations ──────────────────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: (newEmp: any) => api.createEmployee(newEmp),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      setCreateModalOpen(false);
      resetCreateForm();
    },
    onError: (err: any) => setFormError(err.message || 'Failed to create employee'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.updateEmployee(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      setEditEmployee(null);
      setEditError(null);
    },
    onError: (err: any) => setEditError(err.message || 'Failed to update employee'),
  });

  const suspendMutation = useMutation({
    mutationFn: (id: string) => api.updateEmployeeStatus(id, 'suspended'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['employees'] }),
  });

  const activateMutation = useMutation({
    mutationFn: (id: string) => api.updateEmployeeStatus(id, 'active'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['employees'] }),
  });

  // ─── Dedicated Password Reset State ─────────────────────────────────────────
  const [resetModalEmployee, setResetModalEmployee] = useState<any | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  const resetPasswordMutation = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      api.resetEmployeePassword(id, password),
    onSuccess: (res: any) => {
      setResetSuccess(
        res?.data?.message ||
        res?.message ||
        'Password reset successfully. The officer can now log in with the new password.'
      );
      setResetError(null);
      setNewPassword('');
      setConfirmPassword('');
      queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err: any) => {
      setResetError(err?.message || 'Failed to reset password. Please check your inputs.');
      setResetSuccess(null);
    },
  });

  const openResetModal = (emp: any) => {
    setResetModalEmployee(emp);
    setNewPassword('');
    setConfirmPassword('');
    setResetError(null);
    setResetSuccess(null);
  };

  const handleResetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetSuccess(null);

    if (!newPassword || newPassword.trim().length < 8) {
      setResetError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('Passwords do not match. Please verify and type it again.');
      return;
    }
    if (!resetModalEmployee?.id) {
      setResetError('No employee selected for password reset.');
      return;
    }

    resetPasswordMutation.mutate({
      id: resetModalEmployee.id,
      password: newPassword.trim(),
    });
  };

  const managerialMutation = useMutation({
    mutationFn: ({ id, access }: { id: string; access: boolean }) =>
      api.setManagerialAccess(id, access),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['employees'] }),
  });

  // ─── Excel Export / Template / Bulk Import Handlers ──────────────────────────
  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const handleExportExcel = async () => {
    setExportError(null);
    setIsExporting(true);
    try {
      const blob = await api.exportEmployeesExcel({
        search: search || undefined,
        branch_id: branchFilter || undefined,
        client_id: clientFilter || undefined,
        status: statusFilter || undefined,
      });
      const today = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(blob, `employees-${today}.xlsx`);
    } catch (err: any) {
      setExportError(err?.message || 'Failed to export employee spreadsheet.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadTemplate = async () => {
    setImportError(null);
    setIsDownloadingTemplate(true);
    try {
      const blob = await api.downloadEmployeeTemplate();
      triggerBlobDownload(blob, 'employees-import-template.xlsx');
    } catch (err: any) {
      setImportError(err?.message || 'Failed to download Excel template.');
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const importEmployeesMutation = useMutation({
    mutationFn: (file: File) => api.importEmployeesExcel(file),
    onSuccess: (report) => {
      setImportReport(report);
      setImportError(null);
      setSelectedExcelFile(null);
      if (excelFileInputRef.current) {
        excelFileInputRef.current.value = '';
      }
      if (report.importedCount > 0) {
        queryClient.invalidateQueries({ queryKey: ['employees'] });
      }
    },
    onError: (err: any) => {
      setImportError(err?.message || 'Failed to import employees from Excel.');
    },
  });

  const handleSelectExcelFile = (file: File | null) => {
    setImportError(null);
    setImportReport(null);
    if (!file) {
      setSelectedExcelFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
      setImportError('Please select a valid Excel file (.xlsx or .xls).');
      setSelectedExcelFile(null);
      return;
    }
    setSelectedExcelFile(file);
  };

  const closeImportModal = () => {
    setImportModalOpen(false);
    setSelectedExcelFile(null);
    setImportReport(null);
    setImportError(null);
    setIsDraggingFile(false);
    if (excelFileInputRef.current) {
      excelFileInputRef.current.value = '';
    }
  };

  const resetCreateForm = () => {
    setPhotoUrl(null);
    setName('');
    setEmail('');
    setPhone('');
    setDateOfBirth('');
    setPassword('');
    setAddress('');
    setDocuments([]);
    setUsername('');
    setPosition('');
    setPayRate('15.50');
    setWeeklyWorkingHours('40');
    setBreakMinutes('30');
    setJoiningDate(new Date().toISOString().split('T')[0]);
    setBrpExpiryDate('');
    setLicenceExpiryDate('');
    setLicenceNumber('');
    setManagerialAccess(false);
    setRestrictEarlyStart(true);
    setAutoCheckout(true);
    setFormError(null);
  };

  // ─── Validation ─────────────────────────────────────────────────────────────
  const getCreateFormValidationError = (): string | null => {
    if (!name.trim() || name.trim().length < 4) {
      return 'Full Name is required (minimum 4 characters).';
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return 'A valid Email Address is required.';
    }
    if (!phone.trim() || phone.trim().length < 5) {
      return 'Phone Number is required (minimum 5 digits).';
    }
    if (!dateOfBirth.trim()) {
      return 'Date of Birth is required.';
    }
    if (!password.trim() || password.trim().length < 8) {
      return 'Password is required (minimum 8 characters).';
    }
    if (!address.trim()) {
      return 'Residential Address is required.';
    }
    if (!username.trim() || username.trim().length < 3) {
      return 'Username is required (minimum 3 characters).';
    }
    if (!position.trim()) {
      return 'Position / Designation is required.';
    }
    const payRateNum = Number(payRate);
    if (!payRate || isNaN(payRateNum) || payRateNum <= 0) {
      return 'Pay Rate must be a valid positive number.';
    }
    const weeklyHoursNum = Number(weeklyWorkingHours);
    if (!weeklyWorkingHours || isNaN(weeklyHoursNum) || weeklyHoursNum <= 0) {
      return 'Weekly Working Hours must be a valid positive number.';
    }
    if (breakMinutes !== '') {
      const breakNum = Number(breakMinutes);
      if (isNaN(breakNum) || breakNum < 0 || breakNum > 480) {
        return 'Break Time must be between 0 and 480 minutes.';
      }
    }
    if (!joiningDate.trim()) {
      return 'Joining Date is required.';
    }
    if (!licenceNumber.trim()) {
      return 'Licence Number is required.';
    }
    if (!licenceExpiryDate.trim()) {
      return 'Licence Expiry Date is required.';
    }
    return null;
  };

  const isCreateFormValid = !getCreateFormValidationError();

  const getEditFormValidationError = (): string | null => {
    if (!editData.name?.trim() || editData.name.trim().length < 4) {
      return 'Full Name is required (minimum 4 characters).';
    }
    if (!editData.email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editData.email.trim())) {
      return 'A valid Email Address is required.';
    }
    if (!editData.phone?.trim() || editData.phone.trim().length < 5) {
      return 'Phone Number is required (minimum 5 digits).';
    }
    if (!editData.date_of_birth?.trim()) {
      return 'Date of Birth is required.';
    }
    if (editPassword && editPassword.trim().length < 8) {
      return 'New password must be at least 8 characters if provided.';
    }
    if (!editData.address?.trim()) {
      return 'Residential Address is required.';
    }
    if (!editData.username?.trim() || editData.username.trim().length < 3) {
      return 'Username is required (minimum 3 characters).';
    }
    if (!editData.position?.trim()) {
      return 'Position / Designation is required.';
    }
    const payRateNum = Number(editData.pay_rate);
    if (isNaN(payRateNum) || payRateNum <= 0) {
      return 'Pay Rate must be a valid positive number.';
    }
    const weeklyHoursNum = Number(editData.weekly_working_hours);
    if (isNaN(weeklyHoursNum) || weeklyHoursNum <= 0) {
      return 'Weekly Working Hours must be a valid positive number.';
    }
    if (editData.break_minutes !== '' && editData.break_minutes !== undefined && editData.break_minutes !== null) {
      const breakNum = Number(editData.break_minutes);
      if (isNaN(breakNum) || breakNum < 0 || breakNum > 480) {
        return 'Break Time must be between 0 and 480 minutes.';
      }
    }
    if (!editData.joining_date?.trim()) {
      return 'Joining Date is required.';
    }
    if (!editData.licence_number?.trim()) {
      return 'Licence Number is required.';
    }
    if (!editData.licence_expiry_date?.trim()) {
      return 'Licence Expiry Date is required.';
    }
    return null;
  };

  const isEditFormValid = !getEditFormValidationError();

  // ─── Handlers ───────────────────────────────────────────────────────────────
  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = getCreateFormValidationError();
    if (validationError) {
      setFormError(validationError);
      return;
    }
    setFormError(null);

    createMutation.mutate({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      date_of_birth: dateOfBirth,
      password: password.trim(),
      address: address.trim(),
      photo_url: photoUrl || null,
      profile_image: photoUrl || null,
      documents,
      username: username.trim(),
      position: position.trim(),
      pay_rate: Number(payRate),
      hourly_rate: Number(payRate),
      weekly_working_hours: Number(weeklyWorkingHours),
      weekly_hours: Number(weeklyWorkingHours),
      break_minutes: breakMinutes !== '' ? Number(breakMinutes) : null,
      joining_date: joiningDate,
      brp_expiry_date: brpExpiryDate ? brpExpiryDate : null,
      licence_expiry_date: licenceExpiryDate,
      licence_number: licenceNumber.trim(),
      managerial_access: managerialAccess,
      restrict_early_start: restrictEarlyStart,
      auto_checkout: autoCheckout,
    });
  };

  const openEditModal = (row: any) => {
    setEditEmployee(row);
    setEditData({
      ...row,
      pay_rate: row.pay_rate ?? (row.hourly_rate ? Number(row.hourly_rate) : ''),
      weekly_working_hours: row.weekly_working_hours ?? row.weekly_hours ?? '',
      break_minutes: row.break_minutes ?? '',
      photo_url: row.profile_image || row.photo_url || '',
      client_id: row.client_id || row.client?.id || '',
      branch_id: row.branch_id || row.branch?.id || '',
    });
    setEditDocuments(row.documents || []);
    setEditPassword('');
    setEditError(null);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEmployee) return;
    const validationError = getEditFormValidationError();
    if (validationError) {
      setEditError(validationError);
      return;
    }
    setEditError(null);

    const payload: any = {
      name: editData.name?.trim(),
      email: editData.email?.trim(),
      phone: editData.phone?.trim(),
      date_of_birth: editData.date_of_birth,
      address: editData.address?.trim(),
      photo_url: editData.photo_url,
      profile_image: editData.photo_url,
      username: editData.username?.trim(),
      position: editData.position?.trim(),
      pay_rate: Number(editData.pay_rate),
      hourly_rate: Number(editData.pay_rate),
      weekly_working_hours: Number(editData.weekly_working_hours),
      weekly_hours: Number(editData.weekly_working_hours),
      break_minutes:
        editData.break_minutes !== '' && editData.break_minutes !== undefined && editData.break_minutes !== null
          ? Number(editData.break_minutes)
          : null,
      joining_date: editData.joining_date,
      brp_expiry_date: editData.brp_expiry_date || null,
      licence_expiry_date: editData.licence_expiry_date,
      licence_number: editData.licence_number?.trim(),
      documents: editDocuments,
      restrict_early_start: Boolean(editData.restrict_early_start),
      auto_checkout: Boolean(editData.auto_checkout),
    };

    if (editPassword && editPassword.trim().length >= 8) {
      payload.password = editPassword.trim();
    }

    updateMutation.mutate({ id: editEmployee.id, data: payload });
  };

  // ─── Table Columns ──────────────────────────────────────────────────────────
  const columns: Column<any>[] = [
    {
      key: 'profile',
      header: 'Officer Profile',
      render: (row) => {
        const photo = row.profile_image || row.photo_url;
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {/* Round Avatar / Profile Picture */}
            <div style={{ position: 'relative', width: '44px', height: '44px', flexShrink: 0 }}>
              {photo ? (
                <img
                  src={photo}
                  alt={row.name}
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '50%',
                    objectFit: 'cover',
                    border: '2px solid var(--color-primary)',
                  }}
                  onError={(e) => {
                    (e.currentTarget as HTMLElement).style.display = 'none';
                  }}
                />
              ) : (
                <div
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '50%',
                    backgroundColor: 'rgba(235, 5, 5, 0.15)',
                    border: '1px solid var(--color-border)',
                    color: 'var(--color-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '16px',
                  }}
                >
                  {row.name?.charAt(0) || <User size={20} />}
                </div>
              )}
            </div>

            <div>
              <div
                onClick={() => navigate(`/employees/${row.id}`)}
                style={{
                  fontWeight: 700,
                  color: 'var(--color-text)',
                  cursor: 'pointer',
                  fontSize: '14px',
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.color = 'var(--color-primary)';
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.color = 'var(--color-text)';
                }}
              >
                {row.name}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                @{row.username || 'guard'} • {row.email}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}>{row.phone}</div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'position',
      header: 'Position & Role',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--color-text)', fontSize: '13px' }}>
            {row.position || 'Security Officer'}
          </div>
          <div style={{ marginTop: '4px' }}>
            {row.managerial_access || row.role === 'manager' ? (
              <span className="badge badge-info" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}>
                <Shield size={11} /> Manager
              </span>
            ) : (
              <span className="badge badge-neutral" style={{ fontSize: '11px' }}>Guard</span>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'company_branch',
      header: 'Company & Branch',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600, color: 'var(--color-primary)', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Building2 size={13} />
            <span>{row.client?.name || 'Region Security Guarding'}</span>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
            {row.branch?.name || <span style={{ color: 'var(--color-text-dim)' }}>Unassigned</span>}
          </div>
        </div>
      ),
    },
    {
      key: 'rates',
      header: 'Rate & Hours',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 700, color: 'var(--color-text)' }}>
            £{Number(row.pay_rate ?? row.hourly_rate ?? 0).toFixed(2)}/hr
          </div>
          <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
            {row.weekly_working_hours ?? row.weekly_hours ?? 40} hrs/week
          </div>
        </div>
      ),
    },
    {
      key: 'expiries',
      header: 'Licence & BRP Expiry',
      render: (row) => {
        const licenceExp = getExpiryInfo(row.licence_expiry_date);
        const brpExp = getExpiryInfo(row.brp_expiry_date);

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            {/* Licence Expiry */}
            <div style={{ fontSize: '12px' }}>
              <span style={{ color: 'var(--color-text-dim)', fontSize: '11px' }}>Lic: </span>
              {licenceExp.isRed ? (
                <span
                  style={{
                    color: 'var(--color-danger)',
                    backgroundColor: 'var(--color-danger-bg)',
                    border: '1px solid var(--color-danger)',
                    padding: '1px 6px',
                    borderRadius: '4px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                  }}
                >
                  <AlertTriangle size={11} /> {licenceExp.text}
                </span>
              ) : (
                <span style={{ color: 'var(--color-text)' }}>{licenceExp.text}</span>
              )}
            </div>

            {/* BRP Expiry (if present) */}
            {row.brp_expiry_date && (
              <div style={{ fontSize: '12px' }}>
                <span style={{ color: 'var(--color-text-dim)', fontSize: '11px' }}>BRP: </span>
                {brpExp.isRed ? (
                  <span
                    style={{
                      color: 'var(--color-danger)',
                      backgroundColor: 'var(--color-danger-bg)',
                      border: '1px solid var(--color-danger)',
                      padding: '1px 6px',
                      borderRadius: '4px',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                    }}
                  >
                    <AlertTriangle size={11} /> {brpExp.text}
                  </span>
                ) : (
                  <span style={{ color: 'var(--color-text)' }}>{brpExp.text}</span>
                )}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <span className={`badge ${row.status === 'active' ? 'badge-success' : 'badge-danger'}`}>
          {row.status}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate(`/employees/${row.id}`)}
            title="View Full Profile"
          >
            <Eye size={14} />
          </Button>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => openEditModal(row)}
            leftIcon={<Edit2 size={13} />}
          >
            Edit
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => openResetModal(row)}
            leftIcon={<KeyRound size={13} />}
            title="Reset Password"
          >
            Reset Password
          </Button>

          {row.status === 'active' ? (
            <Button
              size="sm"
              variant="outline"
              style={{ color: 'var(--color-danger)', borderColor: 'rgba(239, 68, 68, 0.4)' }}
              onClick={() => suspendMutation.mutate(row.id)}
              leftIcon={<UserX size={13} />}
            >
              Suspend
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              style={{ color: 'var(--color-success)', borderColor: 'rgba(16, 185, 129, 0.4)' }}
              onClick={() => activateMutation.mutate(row.id)}
              leftIcon={<UserCheck size={13} />}
            >
              Activate
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <ErrorBanner message={exportError || (queryError ? (queryError as any).message : null)} />

      {/* Page Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
        }}
      >
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: 800, margin: '0 0 4px 0', color: 'var(--color-text)' }}>
            Workforce & Security Personnel
          </h1>
          <p style={{ color: 'var(--color-text-muted)', margin: 0, fontSize: '14px' }}>
            Manage officers, credentials, SIA licences, BRP expiries, and assigned branches.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <Button
            variant="secondary"
            leftIcon={<Download size={16} />}
            isLoading={isExporting}
            onClick={handleExportExcel}
            title="Download employee data as Excel (.xlsx) matching active filters"
          >
            Export Excel
          </Button>

          <Button
            variant="secondary"
            leftIcon={<FileSpreadsheet size={16} />}
            onClick={() => {
              setImportError(null);
              setImportReport(null);
              setSelectedExcelFile(null);
              setImportModalOpen(true);
            }}
            title="Bulk upload and add employees from an Excel (.xlsx) spreadsheet"
          >
            Import Excel
          </Button>

          <Button
            variant="primary"
            leftIcon={<Plus size={16} />}
            onClick={() => {
              resetCreateForm();
              setCreateModalOpen(true);
            }}
          >
            Add Employee
          </Button>
        </div>
      </div>

      {/* Filter / Search Bar */}
      <Card>
        <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
          <div style={{ flex: 2, minWidth: '220px' }}>
            <Input
              placeholder="Search by name, email, username, position, or SIA number..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              leftIcon={<Search size={16} />}
            />
          </div>

          <div style={{ flex: 1, minWidth: '180px' }}>
            <select
              value={branchFilter}
              onChange={(e) => {
                setBranchFilter(e.target.value);
                setPage(1);
              }}
              style={{
                width: '100%',
                height: '40px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                padding: '0 12px',
                fontSize: '14px',
              }}
            >
              <option value="">All Branches</option>
              {allBranches.map((b: any) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ flex: 1, minWidth: '150px' }}>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              style={{
                width: '100%',
                height: '40px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                padding: '0 12px',
                fontSize: '14px',
              }}
            >
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Employees Table */}
      <Table
        columns={columns}
        data={employees}
        keyExtractor={(item) => item.id}
        isLoading={isLoading}
        emptyMessage="No security personnel found matching the specified filters."
        pagination={
          pagination
            ? {
                currentPage: pagination.page,
                totalPages: pagination.totalPages,
                onPageChange: (p) => setPage(p),
              }
            : undefined
        }
      />

      {/* ────────────────────────────────────────────────────────────────────────── */}
      {/* Add Employee Modal (3 Structured Sections)                                 */}
      {/* ────────────────────────────────────────────────────────────────────────── */}
      <Modal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Add New Security Officer"
        maxWidth="780px"
      >
        <form onSubmit={handleCreateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {formError && (
            <div
              style={{
                padding: '10px 14px',
                backgroundColor: 'var(--color-danger-bg)',
                border: '1px solid var(--color-danger)',
                color: 'var(--color-danger)',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
              }}
            >
              {formError}
            </div>
          )}

          {/* Section 1: Personal Details */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h3
              style={{
                fontSize: '14px',
                fontWeight: 700,
                color: 'var(--color-primary)',
                borderBottom: '1px solid var(--color-border)',
                paddingBottom: '6px',
                margin: 0,
                textTransform: 'uppercase',
                letterSpacing: '0.5px',
              }}
            >
              1. Personal Details
            </h3>

            {/* Profile Image Upload Box (Round preview, JPG or PNG up to 2 MB) */}
            <PhotoUploadBox
              label="Profile Picture (Round Preview, JPG or PNG up to 2 MB) (Optional)"
              photoUrl={photoUrl}
              onPhotoChange={(url) => setPhotoUrl(url)}
              uploadFn={api.uploadEmployeePhoto}
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <Input
                label="Full Name (min 4 characters) *"
                placeholder="e.g. Johnathan Smith"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <Input
                label="Email Address *"
                type="email"
                placeholder="guard@region.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <Input
                label="Phone Number *"
                placeholder="+44 7700 900123"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
              <Input
                label="Date of Birth *"
                type="date"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
                required
              />
            </div>

            <Input
              label="Password (min 8 characters) *"
              type="password"
              placeholder="Secure password for mobile & portal login"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            <Input
              label="Residential Address *"
              placeholder="e.g. 12 High Street, Birmingham, B1 1AA"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              required
            />

            {/* Employee Documents Upload (upload many files, show list with remove button) */}
            <DocumentUploadBox
              label="Employee Documents (Upload many files, PDF/JPG/PNG up to 5 MB each)"
              documents={documents}
              onChange={(docs) => setDocuments(docs)}
            />
          </div>

          {/* Section 2: General Information */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h3
              style={{
                fontSize: '14px',
                fontWeight: 700,
                color: 'var(--color-primary)',
                borderBottom: '1px solid var(--color-border)',
                paddingBottom: '6px',
                margin: 0,
                textTransform: 'uppercase',
                letterSpacing: '0.5px',
              }}
            >
              2. General Information
            </h3>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <Input
                label="Username (Unique, min 3 chars) *"
                placeholder="e.g. jsmith26"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              <Input
                label="Position / Designation *"
                placeholder="e.g. Security Guard / Patrol Officer"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                required
              />
            </div>
          </div>

          {/* Section 3: Operational Details */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <h3
              style={{
                fontSize: '14px',
                fontWeight: 700,
                color: 'var(--color-primary)',
                borderBottom: '1px solid var(--color-border)',
                paddingBottom: '6px',
                margin: 0,
                textTransform: 'uppercase',
                letterSpacing: '0.5px',
              }}
            >
              3. Operational Details
            </h3>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <Input
                label="Pay Rate (£/hr) *"
                type="number"
                step="0.25"
                min="1"
                placeholder="15.50"
                value={payRate}
                onChange={(e) => setPayRate(e.target.value)}
                required
              />
              <Input
                label="Weekly Working Hours *"
                type="number"
                step="1"
                min="1"
                placeholder="40"
                value={weeklyWorkingHours}
                onChange={(e) => setWeeklyWorkingHours(e.target.value)}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <Input
                label="Break Time (mins)"
                type="number"
                step="1"
                min="0"
                max="480"
                placeholder="30"
                value={breakMinutes}
                onChange={(e) => setBreakMinutes(e.target.value)}
              />
              <Input
                label="Joining Date *"
                type="date"
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <Input
                label="Licence Number *"
                placeholder="e.g. 1000123456789012"
                value={licenceNumber}
                onChange={(e) => setLicenceNumber(e.target.value)}
                required
              />
              <div />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <Input
                  label="Licence Expiry Date *"
                  type="date"
                  value={licenceExpiryDate}
                  onChange={(e) => setLicenceExpiryDate(e.target.value)}
                  required
                />
                {licenceExpiryDate && getExpiryInfo(licenceExpiryDate).isRed && (
                  <div style={{ fontSize: '11px', color: 'var(--color-danger)', fontWeight: 600, marginTop: '4px' }}>
                    <AlertTriangle size={11} style={{ display: 'inline', marginRight: '3px' }} />
                    {getExpiryInfo(licenceExpiryDate).text}
                  </div>
                )}
              </div>

              <div>
                <Input
                  label="BRP Expiry Date (Optional)"
                  type="date"
                  value={brpExpiryDate}
                  onChange={(e) => setBrpExpiryDate(e.target.value)}
                />
                {brpExpiryDate && getExpiryInfo(brpExpiryDate).isRed && (
                  <div style={{ fontSize: '11px', color: 'var(--color-danger)', fontWeight: 600, marginTop: '4px' }}>
                    <AlertTriangle size={11} style={{ display: 'inline', marginRight: '3px' }} />
                    {getExpiryInfo(brpExpiryDate).text}
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
              <input
                type="checkbox"
                id="mgrAccess"
                checked={managerialAccess}
                onChange={(e) => setManagerialAccess(e.target.checked)}
                style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
              />
              <label htmlFor="mgrAccess" style={{ fontSize: '13px', color: 'var(--color-text)' }}>
                Grant Managerial Access (Can access web portal & administrative routes)
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
              <input
                type="checkbox"
                id="restrictEarlyStartCreate"
                checked={restrictEarlyStart}
                onChange={(e) => setRestrictEarlyStart(e.target.checked)}
                style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
              />
              <label htmlFor="restrictEarlyStartCreate" style={{ fontSize: '13px', color: 'var(--color-text)' }}>
                Restrict Early Check-In (Block check-in before scheduled shift start time)
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
              <input
                type="checkbox"
                id="autoCheckoutCreate"
                checked={autoCheckout}
                onChange={(e) => setAutoCheckout(e.target.checked)}
                style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
              />
              <label htmlFor="autoCheckoutCreate" style={{ fontSize: '13px', color: 'var(--color-text)' }}>
                Auto Check-Out (Automatically clock out when shift ends unless overtime is enabled)
              </label>
            </div>
          </div>

          {/* Form Error Banner at bottom if scrolled */}
          {formError && (
            <div
              style={{
                padding: '10px 14px',
                backgroundColor: 'var(--color-danger-bg)',
                border: '1px solid var(--color-danger)',
                color: 'var(--color-danger)',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
              }}
            >
              {formError}
            </div>
          )}

          {/* Form Actions */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
            <Button type="button" variant="secondary" onClick={() => setCreateModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={createMutation.isPending}
              isLoading={createMutation.isPending}
            >
              Enrol Officer
            </Button>
          </div>
        </form>
      </Modal>

      {/* ────────────────────────────────────────────────────────────────────────── */}
      {/* Edit Employee Modal (Same 3 Structured Sections)                           */}
      {/* ────────────────────────────────────────────────────────────────────────── */}
      <Modal
        isOpen={!!editEmployee}
        onClose={() => setEditEmployee(null)}
        title={`Edit Officer: ${editEmployee?.name}`}
        maxWidth="780px"
      >
        {editEmployee && (
          <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {editError && (
              <div
                style={{
                  padding: '10px 14px',
                  backgroundColor: 'var(--color-danger-bg)',
                  border: '1px solid var(--color-danger)',
                  color: 'var(--color-danger)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '13px',
                }}
              >
                {editError}
              </div>
            )}

            {/* Section 1: Personal Details */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <h3
                style={{
                  fontSize: '14px',
                  fontWeight: 700,
                  color: 'var(--color-primary)',
                  borderBottom: '1px solid var(--color-border)',
                  paddingBottom: '6px',
                  margin: 0,
                  textTransform: 'uppercase',
                  letterSpacing: '0.5px',
                }}
              >
                1. Personal Details
              </h3>

              <PhotoUploadBox
                label="Profile Picture (Round Preview, JPG or PNG up to 2 MB) *"
                photoUrl={editData.photo_url}
                onPhotoChange={(url) => setEditData({ ...editData, photo_url: url || '' })}
                uploadFn={api.uploadEmployeePhoto}
              />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <Input
                  label="Full Name (min 4 characters) *"
                  value={editData.name || ''}
                  onChange={(e) => setEditData({ ...editData, name: e.target.value })}
                  required
                />
                <Input
                  label="Email Address *"
                  type="email"
                  value={editData.email || ''}
                  onChange={(e) => setEditData({ ...editData, email: e.target.value })}
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <Input
                  label="Phone Number *"
                  value={editData.phone || ''}
                  onChange={(e) => setEditData({ ...editData, phone: e.target.value })}
                  required
                />
                <Input
                  label="Date of Birth *"
                  type="date"
                  value={editData.date_of_birth || ''}
                  onChange={(e) => setEditData({ ...editData, date_of_birth: e.target.value })}
                  required
                />
              </div>

              <Input
                label="Password (Leave blank to keep current password)"
                type="password"
                placeholder="Min 8 characters if changing"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
              />

              <Input
                label="Residential Address *"
                placeholder="e.g. 12 High Street, Birmingham"
                value={editData.address || ''}
                onChange={(e) => setEditData({ ...editData, address: e.target.value })}
                required
              />

              <DocumentUploadBox
                label="Employee Documents (Upload many files, PDF/JPG/PNG up to 5 MB each)"
                documents={editDocuments}
                onChange={(docs) => setEditDocuments(docs)}
              />
            </div>

            {/* Section 2: General Information */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <h3
                style={{
                  fontSize: '14px',
                  fontWeight: 700,
                  color: 'var(--color-primary)',
                  borderBottom: '1px solid var(--color-border)',
                  paddingBottom: '6px',
                  margin: 0,
                  textTransform: 'uppercase',
                  letterSpacing: '0.5px',
                }}
              >
                2. General Information
              </h3>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <Input
                  label="Username (Unique, min 3 chars) *"
                  value={editData.username || ''}
                  onChange={(e) => setEditData({ ...editData, username: e.target.value })}
                  required
                />
                <Input
                  label="Position / Designation *"
                  placeholder="e.g. Senior Patrol Officer"
                  value={editData.position || ''}
                  onChange={(e) => setEditData({ ...editData, position: e.target.value })}
                  required
                />
              </div>
            </div>

            {/* Section 3: Operational Details */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <h3
                style={{
                  fontSize: '14px',
                  fontWeight: 700,
                  color: 'var(--color-primary)',
                  borderBottom: '1px solid var(--color-border)',
                  paddingBottom: '6px',
                  margin: 0,
                  textTransform: 'uppercase',
                  letterSpacing: '0.5px',
                }}
              >
                3. Operational Details
              </h3>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <Input
                  label="Pay Rate (£/hr) *"
                  type="number"
                  step="0.25"
                  min="1"
                  value={editData.pay_rate ?? ''}
                  onChange={(e) => setEditData({ ...editData, pay_rate: e.target.value })}
                  required
                />
                <Input
                  label="Weekly Working Hours *"
                  type="number"
                  step="1"
                  min="1"
                  value={editData.weekly_working_hours ?? ''}
                  onChange={(e) => setEditData({ ...editData, weekly_working_hours: e.target.value })}
                  required
                />
              </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <Input
                  label="Break Time (mins)"
                  type="number"
                  step="1"
                  min="0"
                  max="480"
                  placeholder="30"
                  value={editData.break_minutes ?? ''}
                  onChange={(e) => setEditData({ ...editData, break_minutes: e.target.value })}
                />
                <Input
                  label="Joining Date *"
                  type="date"
                  value={editData.joining_date || ''}
                  onChange={(e) => setEditData({ ...editData, joining_date: e.target.value })}
                  required
                />
              </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <Input
                  label="Licence Number *"
                  placeholder="e.g. 1000123456789012"
                  value={editData.licence_number || ''}
                  onChange={(e) => setEditData({ ...editData, licence_number: e.target.value })}
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <Input
                    label="Licence Expiry Date *"
                    type="date"
                    value={editData.licence_expiry_date || ''}
                    onChange={(e) => setEditData({ ...editData, licence_expiry_date: e.target.value })}
                    required
                  />
                  {editData.licence_expiry_date && getExpiryInfo(editData.licence_expiry_date).isRed && (
                    <div style={{ fontSize: '11px', color: 'var(--color-danger)', fontWeight: 600, marginTop: '4px' }}>
                      <AlertTriangle size={11} style={{ display: 'inline', marginRight: '3px' }} />
                      {getExpiryInfo(editData.licence_expiry_date).text}
                    </div>
                  )}
                </div>

                <div>
                  <Input
                    label="BRP Expiry Date (Optional)"
                    type="date"
                    value={editData.brp_expiry_date || ''}
                    onChange={(e) => setEditData({ ...editData, brp_expiry_date: e.target.value })}
                  />
                  {editData.brp_expiry_date && getExpiryInfo(editData.brp_expiry_date).isRed && (
                    <div style={{ fontSize: '11px', color: 'var(--color-danger)', fontWeight: 600, marginTop: '4px' }}>
                      <AlertTriangle size={11} style={{ display: 'inline', marginRight: '3px' }} />
                      {getExpiryInfo(editData.brp_expiry_date).text}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '10px' }}>
                <input
                  type="checkbox"
                  id="restrictEarlyStartEdit"
                  checked={Boolean(editData.restrict_early_start)}
                  onChange={(e) => setEditData({ ...editData, restrict_early_start: e.target.checked })}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
                />
                <label htmlFor="restrictEarlyStartEdit" style={{ fontSize: '13px', color: 'var(--color-text)' }}>
                  Restrict Early Check-In (Block check-in before scheduled shift start time)
                </label>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px' }}>
                <input
                  type="checkbox"
                  id="autoCheckoutEdit"
                  checked={Boolean(editData.auto_checkout)}
                  onChange={(e) => setEditData({ ...editData, auto_checkout: e.target.checked })}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
                />
                <label htmlFor="autoCheckoutEdit" style={{ fontSize: '13px', color: 'var(--color-text)' }}>
                  Auto Check-Out (Automatically clock out when shift ends unless overtime is enabled)
                </label>
              </div>
            </div>

            {/* Edit Error Banner at bottom if scrolled */}
            {editError && (
              <div
                style={{
                  padding: '10px 14px',
                  backgroundColor: 'var(--color-danger-bg)',
                  border: '1px solid var(--color-danger)',
                  color: 'var(--color-danger)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '13px',
                }}
              >
                {editError}
              </div>
            )}

            {/* Modal Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
              <Button type="button" variant="secondary" onClick={() => setEditEmployee(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={updateMutation.isPending}
                isLoading={updateMutation.isPending}
              >
                Save Changes
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* ─── Dedicated Password Reset Modal ───────────────────────────────────── */}
      <Modal
        isOpen={!!resetModalEmployee}
        onClose={() => {
          setResetModalEmployee(null);
          setResetError(null);
          setResetSuccess(null);
        }}
        title={`Reset Password: ${resetModalEmployee?.name || 'Officer'}`}
        maxWidth="500px"
      >
        {resetModalEmployee && (
          <form onSubmit={handleResetSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Officer Details Info Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
              }}
            >
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(235, 5, 5, 0.15)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-primary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: '15px',
                  flexShrink: 0,
                }}
              >
                {resetModalEmployee.name?.charAt(0) || <User size={18} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: 'var(--color-text)', fontSize: '14px' }}>
                  {resetModalEmployee.name}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                  {resetModalEmployee.email} • @{resetModalEmployee.username || 'guard'}
                </div>
              </div>
              <div>
                <span
                  className={`badge ${resetModalEmployee.status === 'active' ? 'badge-success' : 'badge-danger'}`}
                  style={{ textTransform: 'uppercase', fontSize: '11px', fontWeight: 700 }}
                >
                  {resetModalEmployee.status}
                </span>
              </div>
            </div>

            {/* Requirement 5: Warning if suspended or inactive */}
            {resetModalEmployee.status !== 'active' && (
              <div
                style={{
                  padding: '12px 14px',
                  backgroundColor: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid var(--color-danger)',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                }}
              >
                <AlertTriangle size={18} color="var(--color-danger)" style={{ flexShrink: 0, marginTop: '2px' }} />
                <div style={{ fontSize: '12px', color: '#ff9999', lineHeight: '18px' }}>
                  <strong style={{ color: 'var(--color-danger)', display: 'block', marginBottom: '2px' }}>
                    Officer is currently {resetModalEmployee.status.toUpperCase()}
                  </strong>
                  This employee cannot log in to the mobile app while suspended. After resetting their password, you must activate their account before they can sign in.
                </div>
              </div>
            )}

            {/* Success Message Banner */}
            {resetSuccess && (
              <div
                style={{
                  padding: '12px 14px',
                  backgroundColor: 'rgba(16, 185, 129, 0.15)',
                  border: '1px solid var(--color-success)',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  color: 'var(--color-success)',
                  fontSize: '13px',
                  fontWeight: 600,
                }}
              >
                <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
                <span>{resetSuccess}</span>
              </div>
            )}

            {/* Error Message Banner */}
            {resetError && (
              <div
                style={{
                  padding: '12px 14px',
                  backgroundColor: 'var(--color-danger-bg)',
                  border: '1px solid var(--color-danger)',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  color: 'var(--color-danger)',
                  fontSize: '13px',
                }}
              >
                <AlertTriangle size={18} style={{ flexShrink: 0 }} />
                <span>{resetError}</span>
              </div>
            )}

            {/* Password Inputs */}
            <Input
              label="New Password (min 8 characters) *"
              type="password"
              placeholder="Enter at least 8 characters"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setResetError(null);
              }}
              required
              helperText="Must be at least 8 characters long."
            />

            <Input
              label="Confirm New Password *"
              type="password"
              placeholder="Re-type new password to confirm"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setResetError(null);
              }}
              required
              helperText="Must match new password exactly."
            />

            {/* Modal Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setResetModalEmployee(null);
                  setResetError(null);
                  setResetSuccess(null);
                }}
              >
                Close
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={resetPasswordMutation.isPending || !newPassword || !confirmPassword}
                isLoading={resetPasswordMutation.isPending}
                leftIcon={<KeyRound size={14} />}
              >
                Set New Password
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* ────────────────────────────────────────────────────────────────────────── */}
      {/* Bulk Import Employees from Excel Modal                                     */}
      {/* ────────────────────────────────────────────────────────────────────────── */}
      <Modal
        isOpen={importModalOpen}
        onClose={closeImportModal}
        title="Bulk Upload Employees from Excel (.xlsx)"
        maxWidth="660px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Step 1: Download Template */}
          <div
            style={{
              padding: '16px',
              backgroundColor: 'var(--color-bg-darker)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: 1, minWidth: '220px' }}>
              <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--color-text)' }}>
                1. Download Employee Template
              </div>
              <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '3px' }}>
                Includes sample rows and an Instructions sheet listing your active Clients &amp; Branches.
              </div>
            </div>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Download size={14} />}
              isLoading={isDownloadingTemplate}
              onClick={handleDownloadTemplate}
            >
              Template (.xlsx)
            </Button>
          </div>

          {/* Step 2: Upload Filled Spreadsheet */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingFile(false);
              const dropped = e.dataTransfer.files?.[0] || null;
              handleSelectExcelFile(dropped);
            }}
            style={{
              border: `2px dashed ${isDraggingFile ? 'var(--color-primary)' : 'var(--color-border)'}`,
              borderRadius: 'var(--radius-lg)',
              padding: '28px 16px',
              textAlign: 'center',
              backgroundColor: isDraggingFile ? 'var(--color-primary-muted)' : 'var(--color-bg-darker)',
              transition: 'border-color 0.15s ease, background-color 0.15s ease',
            }}
          >
            <Upload size={32} style={{ color: 'var(--color-primary)', margin: '0 auto 10px auto' }} />
            <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--color-text)', marginBottom: '4px' }}>
              2. Upload your Excel spreadsheet (.xlsx or .xls)
            </div>
            <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginBottom: '12px' }}>
              Drag &amp; drop a file here or click to browse (max 10 MB, up to 500 rows)
            </div>

            <input
              ref={excelFileInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => handleSelectExcelFile(e.target.files?.[0] || null)}
              style={{ display: 'none' }}
            />

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => excelFileInputRef.current?.click()}
            >
              Choose File
            </Button>

            {selectedExcelFile && (
              <div
                style={{
                  marginTop: '14px',
                  padding: '8px 12px',
                  backgroundColor: 'var(--color-surface)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '13px',
                  color: 'var(--color-text)',
                }}
              >
                <FileSpreadsheet size={15} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                <span style={{ fontWeight: 600 }}>{selectedExcelFile.name}</span>
                <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                  ({(selectedExcelFile.size / 1024).toFixed(1)} KB)
                </span>
                <button
                  type="button"
                  aria-label="Remove selected file"
                  onClick={() => {
                    setSelectedExcelFile(null);
                    if (excelFileInputRef.current) {
                      excelFileInputRef.current.value = '';
                    }
                  }}
                  style={{
                    color: 'var(--color-text-muted)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '2px',
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </div>

          {/* Required Columns Hint */}
          <div
            style={{
              padding: '10px 12px',
              backgroundColor: 'var(--color-surface)',
              border: '1px solid var(--color-border)',
              borderRadius: 'var(--radius-md)',
              fontSize: '12px',
              color: 'var(--color-text-muted)',
              lineHeight: 1.5,
            }}
          >
            <strong style={{ color: 'var(--color-text)' }}>Required columns:</strong>{' '}
            <code>name</code>, <code>email</code>, <code>phone</code>, <code>password</code> (min 8 chars),{' '}
            <code>pay_rate</code>. Valid rows are created immediately; any invalid or duplicate rows are skipped and listed below.
          </div>

          {/* Upload Error */}
          {importError && (
            <div
              style={{
                padding: '12px 14px',
                backgroundColor: 'var(--color-danger-bg)',
                border: '1px solid var(--color-danger)',
                color: 'var(--color-danger)',
                borderRadius: 'var(--radius-md)',
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>{importError}</span>
            </div>
          )}

          {/* Import Result Report */}
          {importReport && (
            <div
              style={{
                padding: '16px',
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '14px', color: 'var(--color-text)' }}>
                  <CheckCircle2
                    size={18}
                    style={{ color: importReport.importedCount > 0 ? 'var(--color-success)' : 'var(--color-warning)' }}
                  />
                  <span>Import Summary</span>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <span className="badge badge-neutral">Total: {importReport.totalRows}</span>
                  <span className="badge badge-success">Added: {importReport.importedCount}</span>
                  {importReport.failedCount > 0 && (
                    <span className="badge badge-danger">Failed: {importReport.failedCount}</span>
                  )}
                </div>
              </div>

              {importReport.importedCount > 0 && (
                <div
                  style={{
                    padding: '10px 12px',
                    backgroundColor: 'var(--color-success-bg)',
                    border: '1px solid var(--color-success)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--color-success)',
                    fontSize: '13px',
                    fontWeight: 600,
                  }}
                >
                  Successfully added {importReport.importedCount} new employee
                  {importReport.importedCount === 1 ? '' : 's'}. The employee list has been refreshed.
                </div>
              )}

              {importReport.errors.length > 0 && (
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--color-danger)', marginBottom: '6px' }}>
                    Skipped Rows ({importReport.errors.length}):
                  </div>
                  <div
                    style={{
                      maxHeight: '200px',
                      overflowY: 'auto',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      paddingRight: '4px',
                    }}
                  >
                    {importReport.errors.map((err, idx) => (
                      <div
                        key={`${err.row}-${idx}`}
                        style={{
                          padding: '8px 10px',
                          backgroundColor: 'var(--color-danger-bg)',
                          border: '1px solid var(--color-danger)',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '12px',
                          color: 'var(--color-text)',
                        }}
                      >
                        <div style={{ fontWeight: 700, color: 'var(--color-danger)' }}>
                          Row {err.row}
                          {err.name || err.email ? ` — ${[err.name, err.email].filter(Boolean).join(' • ')}` : ''}
                        </div>
                        <div style={{ color: 'var(--color-text-muted)', marginTop: '2px' }}>
                          {err.errors.join('; ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer Actions */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
            <Button type="button" variant="secondary" onClick={closeImportModal}>
              Close
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!selectedExcelFile || importEmployeesMutation.isPending}
              isLoading={importEmployeesMutation.isPending}
              leftIcon={<Upload size={14} />}
              onClick={() => selectedExcelFile && importEmployeesMutation.mutate(selectedExcelFile)}
            >
              Upload &amp; Import
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
