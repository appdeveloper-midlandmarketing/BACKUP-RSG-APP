import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { api } from '../../../api/client';
import { Button } from '../../../components/common/Button';
import { leaveApi } from '../api';
import type {
  LeaveType,
  LeaveBalance,
  LeaveRequest,
  LeaveCalendarEntry,
  ShiftReplacementInput,
} from '../types';
import { RequestsTab } from '../components/RequestsTab';
import { CalendarTab } from '../components/CalendarTab';
import { BalancesTab } from '../components/BalancesTab';
import { SettingsTab } from '../components/SettingsTab';
import {
  CalendarOff,
  Calendar,
  FileText,
  Users,
  Settings,
  Plus,
  RefreshCw,
} from 'lucide-react';

export const LeavePage: React.FC = () => {
  const { user } = useAuth();
  const isManager = user?.role === 'admin' || user?.role === 'manager';

  // Navigation tab
  const [activeTab, setActiveTab] = useState<'requests' | 'calendar' | 'balances' | 'settings'>('requests');

  // Shared metadata
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [guards, setGuards] = useState<{ id: string; name: string; email: string; branch_id?: string | null }[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);

  // Requests state
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestsTotal, setRequestsTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [startDateFilter, setStartDateFilter] = useState('');
  const [endDateFilter, setEndDateFilter] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // Calendar state
  const [calendarEntries, setCalendarEntries] = useState<LeaveCalendarEntry[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarYear, setCalendarYear] = useState<number>(new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState<number>(new Date().getMonth() + 1);

  // Balances state
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [balancesLoading, setBalancesLoading] = useState(false);
  const [balancesYear, setBalancesYear] = useState<number>(new Date().getFullYear());
  const [balancesSearch, setBalancesSearch] = useState('');

  // Settings state
  const [settingsLoading, setSettingsLoading] = useState(false);

  // Load branches & guards
  useEffect(() => {
    const fetchMetadata = async () => {
      try {
        const bRes = await api.getBranches();
        if (bRes && Array.isArray(bRes)) {
          setBranches(bRes);
          if (user?.branch_id) {
            setSelectedBranchId(user.branch_id);
          }
        }
      } catch (err) {
        console.error('Failed to load branches', err);
      }

      try {
        // Fetch active employees/guards via /employees endpoint
        const empRes: any = await api.getEmployees({ limit: 200, status: 'active' });
        const list =
          empRes?.items ||
          empRes?.employees ||
          empRes?.users ||
          empRes?.data ||
          (Array.isArray(empRes) ? empRes : []);
        setGuards(list);
      } catch (err) {
        console.error('Failed to load guards', err);
      }
    };
    fetchMetadata();
  }, [user]);

  // Load leave types
  const loadLeaveTypes = useCallback(async () => {
    try {
      const types = await leaveApi.getSettingsTypes();
      setLeaveTypes(types);
    } catch (err) {
      console.error('Failed to load leave types', err);
    }
  }, []);

  useEffect(() => {
    loadLeaveTypes();
  }, [loadLeaveTypes]);

  // Load requests
  const loadRequests = useCallback(async () => {
    setRequestsLoading(true);
    try {
      const res = await leaveApi.getRequests({
        branch_id: selectedBranchId || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        type: typeFilter !== 'all' ? typeFilter : undefined,
        start_date: startDateFilter || undefined,
        end_date: endDateFilter || undefined,
        page: 1,
        limit: 100,
      });
      setRequests(res.requests || []);
      setRequestsTotal(res.total || 0);
    } catch (err) {
      console.error('Failed to load leave requests', err);
    } finally {
      setRequestsLoading(false);
    }
  }, [selectedBranchId, statusFilter, typeFilter, startDateFilter, endDateFilter]);

  // Load calendar
  const loadCalendar = useCallback(async () => {
    setCalendarLoading(true);
    try {
      const entries = await leaveApi.getCalendar({
        branch_id: selectedBranchId || undefined,
        year: calendarYear,
        month: calendarMonth,
      });
      setCalendarEntries(entries || []);
    } catch (err) {
      console.error('Failed to load leave calendar', err);
    } finally {
      setCalendarLoading(false);
    }
  }, [selectedBranchId, calendarYear, calendarMonth]);

  // Load balances
  const loadBalances = useCallback(async () => {
    setBalancesLoading(true);
    try {
      const res = await leaveApi.getBalances({
        branch_id: selectedBranchId || undefined,
        year: balancesYear,
        search: balancesSearch.trim() || undefined,
      });
      setBalances(res || []);
    } catch (err) {
      console.error('Failed to load balances', err);
    } finally {
      setBalancesLoading(false);
    }
  }, [selectedBranchId, balancesYear, balancesSearch]);

  // Trigger load when tab or core filters change
  useEffect(() => {
    if (activeTab === 'requests') {
      loadRequests();
    } else if (activeTab === 'calendar') {
      loadCalendar();
    } else if (activeTab === 'balances') {
      loadBalances();
    } else if (activeTab === 'settings') {
      loadLeaveTypes();
    }
  }, [activeTab, loadRequests, loadCalendar, loadBalances, loadLeaveTypes]);

  // Actions
  const handleApprove = async (id: string, note?: string, replacements?: ShiftReplacementInput[]) => {
    await leaveApi.approveRequest(id, note, replacements);
  };

  const handleReject = async (id: string, note: string) => {
    await leaveApi.rejectRequest(id, note);
  };

  const handleCancel = async (id: string, reason?: string) => {
    await leaveApi.cancelRequest(id, reason);
  };

  const handleCreateManagerLeave = async (fd: FormData) => {
    await leaveApi.createManagerLeave(fd);
  };

  const handleUpdateBalance = async (balanceId: string, entitlementDays: number) => {
    await leaveApi.updateBalance(balanceId, entitlementDays);
  };

  const handleCreateType = async (data: Partial<LeaveType>) => {
    await leaveApi.createType(data);
  };

  const handleUpdateType = async (id: string, data: Partial<LeaveType>) => {
    await leaveApi.updateType(id, data);
  };

  return (
    <div style={{ padding: '24px', maxWidth: '1400px', margin: '0 auto', color: 'var(--color-text)' }}>
      {/* Page Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '16px',
          marginBottom: '24px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div
            style={{
              width: '46px',
              height: '46px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'rgba(235, 5, 5, 0.12)',
              border: '1px solid var(--color-primary-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-primary)',
            }}
          >
            <CalendarOff size={24} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, letterSpacing: '-0.3px' }}>
              Leave Management
            </h1>
            <p style={{ margin: '3px 0 0', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Manage guard leave applications, shift rota clash detection, balances, and calendar coverage.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (activeTab === 'requests') loadRequests();
              else if (activeTab === 'calendar') loadCalendar();
              else if (activeTab === 'balances') loadBalances();
              else loadLeaveTypes();
            }}
          >
            <RefreshCw size={14} style={{ marginRight: '6px' }} />
            Refresh
          </Button>
          <Button variant="primary" size="sm" onClick={() => setIsAddModalOpen(true)}>
            <Plus size={16} style={{ marginRight: '6px' }} />
            Add Leave for Guard
          </Button>
        </div>
      </div>

      {/* Tabs Navigation Bar */}
      <div
        style={{
          display: 'flex',
          gap: '4px',
          borderBottom: '1px solid var(--color-border)',
          marginBottom: '20px',
        }}
      >
        <button
          onClick={() => setActiveTab('requests')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            border: 'none',
            background: 'none',
            cursor: 'pointer',
            fontSize: '14px',
            fontWeight: 600,
            color: activeTab === 'requests' ? 'var(--color-primary-hover)' : 'var(--color-text-muted)',
            borderBottom: activeTab === 'requests' ? '2px solid var(--color-primary)' : '2px solid transparent',
            marginBottom: '-1px',
            transition: 'all 0.15s ease',
          }}
        >
          <FileText size={16} />
          <span>Requests</span>
          {requestsTotal > 0 && (
            <span
              style={{
                fontSize: '11px',
                padding: '1px 6px',
                borderRadius: '10px',
                backgroundColor: 'rgba(235, 5, 5, 0.2)',
                color: 'var(--color-primary-hover)',
              }}
            >
              {requestsTotal}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('calendar')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            border: 'none',
            background: 'none',
            cursor: 'pointer',
            fontSize: '14px',
            fontWeight: 600,
            color: activeTab === 'calendar' ? 'var(--color-primary-hover)' : 'var(--color-text-muted)',
            borderBottom: activeTab === 'calendar' ? '2px solid var(--color-primary)' : '2px solid transparent',
            marginBottom: '-1px',
            transition: 'all 0.15s ease',
          }}
        >
          <Calendar size={16} />
          <span>Calendar</span>
        </button>

        <button
          onClick={() => setActiveTab('balances')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            border: 'none',
            background: 'none',
            cursor: 'pointer',
            fontSize: '14px',
            fontWeight: 600,
            color: activeTab === 'balances' ? 'var(--color-primary-hover)' : 'var(--color-text-muted)',
            borderBottom: activeTab === 'balances' ? '2px solid var(--color-primary)' : '2px solid transparent',
            marginBottom: '-1px',
            transition: 'all 0.15s ease',
          }}
        >
          <Users size={16} />
          <span>Balances</span>
        </button>

        <button
          onClick={() => setActiveTab('settings')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            border: 'none',
            background: 'none',
            cursor: 'pointer',
            fontSize: '14px',
            fontWeight: 600,
            color: activeTab === 'settings' ? 'var(--color-primary-hover)' : 'var(--color-text-muted)',
            borderBottom: activeTab === 'settings' ? '2px solid var(--color-primary)' : '2px solid transparent',
            marginBottom: '-1px',
            transition: 'all 0.15s ease',
          }}
        >
          <Settings size={16} />
          <span>Settings</span>
        </button>
      </div>

      {/* Tab Panels */}
      {activeTab === 'requests' && (
        <RequestsTab
          requests={requests}
          loading={requestsLoading}
          total={requestsTotal}
          leaveTypes={leaveTypes}
          branches={branches}
          guards={guards}
          selectedBranchId={selectedBranchId}
          onBranchChange={setSelectedBranchId}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          typeFilter={typeFilter}
          onTypeFilterChange={setTypeFilter}
          startDateFilter={startDateFilter}
          onStartDateFilterChange={setStartDateFilter}
          endDateFilter={endDateFilter}
          onEndDateFilterChange={setEndDateFilter}
          searchFilter={searchFilter}
          onSearchFilterChange={setSearchFilter}
          onRefresh={loadRequests}
          onApprove={handleApprove}
          onReject={handleReject}
          onCancel={handleCancel}
          onCreateManagerLeave={handleCreateManagerLeave}
          onOpenAddModal={() => setIsAddModalOpen(true)}
          isAddModalOpen={isAddModalOpen}
          onCloseAddModal={() => setIsAddModalOpen(false)}
        />
      )}

      {activeTab === 'calendar' && (
        <CalendarTab
          branches={branches}
          selectedBranchId={selectedBranchId}
          onBranchChange={setSelectedBranchId}
          entries={calendarEntries}
          loading={calendarLoading}
          year={calendarYear}
          month={calendarMonth}
          onPrevMonth={() => {
            if (calendarMonth === 1) {
              setCalendarMonth(12);
              setCalendarYear(calendarYear - 1);
            } else {
              setCalendarMonth(calendarMonth - 1);
            }
          }}
          onNextMonth={() => {
            if (calendarMonth === 12) {
              setCalendarMonth(1);
              setCalendarYear(calendarYear + 1);
            } else {
              setCalendarMonth(calendarMonth + 1);
            }
          }}
          onToday={() => {
            const now = new Date();
            setCalendarYear(now.getFullYear());
            setCalendarMonth(now.getMonth() + 1);
          }}
        />
      )}

      {activeTab === 'balances' && (
        <BalancesTab
          balances={balances}
          loading={balancesLoading}
          branches={branches}
          selectedBranchId={selectedBranchId}
          onBranchChange={setSelectedBranchId}
          year={balancesYear}
          onYearChange={setBalancesYear}
          search={balancesSearch}
          onSearchChange={setBalancesSearch}
          onUpdateBalance={handleUpdateBalance}
          onRefresh={loadBalances}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsTab
          leaveTypes={leaveTypes}
          loading={settingsLoading}
          onCreateType={handleCreateType}
          onUpdateType={handleUpdateType}
          onRefresh={loadLeaveTypes}
        />
      )}
    </div>
  );
};
export default LeavePage;
