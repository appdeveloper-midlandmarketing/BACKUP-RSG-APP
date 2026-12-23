import { permissionsService } from './permissions.service';
import { prisma } from '../../config/prisma';

jest.mock('../../config/prisma', () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    shift: {
      findUnique: jest.fn(),
    },
    shiftAssignment: {
      findMany: jest.fn(),
    },
    notification: {
      createMany: jest.fn(),
    },
    $queryRawUnsafe: jest.fn(),
    $executeRawUnsafe: jest.fn(),
    $transaction: jest.fn(),
  },
}));

const mockPrisma = prisma as unknown as {
  user: { findUnique: jest.Mock; findMany: jest.Mock };
  shift: { findUnique: jest.Mock };
  shiftAssignment: { findMany: jest.Mock };
  notification: { createMany: jest.Mock };
  $queryRawUnsafe: jest.Mock;
  $executeRawUnsafe: jest.Mock;
  $transaction: jest.Mock;
};

describe('permissionsService - Same-branch overtime cover rules', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.notification.createMany.mockResolvedValue({ count: 0 });
    mockPrisma.$executeRawUnsafe.mockResolvedValue(1);
  });

  it('notifies only same-branch guards when creating a permission request', async () => {
    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      name: 'Requester Guard',
      branch_id: 'branch-a',
      branch: { id: 'branch-a', name: 'Branch A' },
    });
    mockPrisma.shiftAssignment.findMany.mockResolvedValueOnce([]);
    mockPrisma.user.findMany.mockResolvedValueOnce([
      {
        id: 'guard-same-branch',
        branch_id: 'branch-a',
        shift_assignments: [],
      },
    ]);
    // For getBranchManagersAndAdmins (not called when eligibleGuardIds > 0) and getById
    mockPrisma.$queryRawUnsafe
      .mockResolvedValueOnce([
        {
          id: 'perm-1',
          request_number: 'PRM-20261222-ABC123',
          user_id: 'user-1',
          branch_id: 'branch-a',
          shift_id: null,
          duration_type: 'hourly',
          permission_date: '2026-12-23',
          start_time: '10:00',
          end_time: '12:00',
          hours: 2,
          half_day_period: null,
          reason: 'Doctor visit',
          status: 'pending_guard',
          assigned_guard_id: null,
          assignment_source: null,
          assigned_by: null,
          assigned_at: null,
          admin_note: null,
          reviewed_by: null,
          reviewed_at: null,
          cancelled_at: null,
          request_id: null,
          created_at: new Date('2026-12-22T10:00:00Z'),
          updated_at: new Date('2026-12-22T10:00:00Z'),
          guard_name: 'Requester Guard',
        },
      ])
      .mockResolvedValueOnce([]);

    const created = await permissionsService.createPermissionRequest('user-1', {
      duration_type: 'hourly',
      permission_date: '2026-12-23',
      start_time: '10:00',
      end_time: '12:00',
      reason: 'Doctor visit',
    });

    expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'active',
          role: 'employee',
          id: { not: 'user-1' },
          branch_id: 'branch-a',
        }),
      })
    );
    expect(created.is_overtime).toBe(false);
    expect(created.overtime_hours).toBe(0);
  });

  it('rejects accepting a permission request as overtime from a different branch', async () => {
    mockPrisma.$queryRawUnsafe
      .mockResolvedValueOnce([
        {
          id: 'perm-1',
          request_number: 'PRM-1',
          user_id: 'user-1',
          branch_id: 'branch-a',
          shift_id: null,
          duration_type: 'hourly',
          permission_date: '2026-12-23',
          start_time: '10:00',
          end_time: '12:00',
          hours: 2,
          half_day_period: null,
          reason: 'Personal',
          status: 'pending_guard',
          assigned_guard_id: null,
          created_at: new Date('2026-12-22T10:00:00Z'),
          updated_at: new Date('2026-12-22T10:00:00Z'),
          guard_name: 'Requester Guard',
        },
      ])
      .mockResolvedValueOnce([{ id: 'resp-1', status: 'pending' }]);

    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'guard-other-branch',
      name: 'Other Branch Guard',
      branch_id: 'branch-b',
    });

    await expect(
      permissionsService.respondToPermission('perm-1', 'guard-other-branch', 'accept')
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
      statusCode: 403,
    });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('marks accepted same-branch permission cover as overtime', async () => {
    mockPrisma.$queryRawUnsafe
      .mockResolvedValueOnce([
        {
          id: 'perm-1',
          request_number: 'PRM-1',
          user_id: 'user-1',
          branch_id: 'branch-a',
          shift_id: null,
          duration_type: 'hourly',
          permission_date: '2026-12-23',
          start_time: '10:00',
          end_time: '12:00',
          hours: 2,
          half_day_period: null,
          reason: 'Personal',
          status: 'pending_guard',
          assigned_guard_id: null,
          created_at: new Date('2026-12-22T10:00:00Z'),
          updated_at: new Date('2026-12-22T10:00:00Z'),
          guard_name: 'Requester Guard',
        },
      ])
      .mockResolvedValueOnce([{ id: 'resp-1', status: 'pending' }])
      // getById after accept
      .mockResolvedValueOnce([
        {
          id: 'perm-1',
          request_number: 'PRM-1',
          user_id: 'user-1',
          branch_id: 'branch-a',
          shift_id: null,
          duration_type: 'hourly',
          permission_date: '2026-12-23',
          start_time: '10:00',
          end_time: '12:00',
          hours: 2,
          half_day_period: null,
          reason: 'Personal',
          status: 'assigned',
          assigned_guard_id: 'guard-same-branch',
          assignment_source: 'guard_accepted',
          created_at: new Date('2026-12-22T10:00:00Z'),
          updated_at: new Date('2026-12-22T10:05:00Z'),
          guard_name: 'Requester Guard',
        },
      ])
      .mockResolvedValueOnce([]);

    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'guard-same-branch',
      name: 'Same Branch Guard',
      branch_id: 'branch-a',
    });
    mockPrisma.user.findMany.mockResolvedValueOnce([]); // managers
    mockPrisma.$transaction.mockImplementationOnce(async (fn: any) =>
      fn({ $executeRawUnsafe: jest.fn().mockResolvedValue(1) })
    );

    const updated = await permissionsService.respondToPermission(
      'perm-1',
      'guard-same-branch',
      'accept'
    );

    expect(updated.status).toBe('assigned');
    expect(updated.assigned_guard_id).toBe('guard-same-branch');
    expect(updated.is_overtime).toBe(true);
    expect(updated.overtime_hours).toBe(2);
  });

  it('rejects adminAssignGuard when target guard is from a different branch', async () => {
    mockPrisma.$queryRawUnsafe.mockResolvedValueOnce([
      {
        id: 'perm-1',
        request_number: 'PRM-1',
        user_id: 'user-1',
        branch_id: 'branch-a',
        shift_id: null,
        duration_type: 'hourly',
        permission_date: '2026-12-23',
        start_time: '10:00',
        end_time: '12:00',
        hours: 2,
        half_day_period: null,
        reason: 'Personal',
        status: 'needs_admin',
        assigned_guard_id: null,
        created_at: new Date('2026-12-22T10:00:00Z'),
        updated_at: new Date('2026-12-22T10:00:00Z'),
        guard_name: 'Requester Guard',
      },
    ]);

    mockPrisma.user.findUnique.mockResolvedValueOnce({
      id: 'guard-other-branch',
      name: 'Other Branch Guard',
      status: 'active',
      branch_id: 'branch-b',
    });

    await expect(
      permissionsService.adminAssignGuard(
        'perm-1',
        { id: 'admin-1', name: 'Admin', role: 'admin', branch_id: null },
        { guard_id: 'guard-other-branch' }
      )
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
      statusCode: 403,
    });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns empty available guards for admin when permission has no branch', async () => {
    mockPrisma.$queryRawUnsafe
      .mockResolvedValueOnce([
        {
          id: 'perm-no-branch',
          request_number: 'PRM-2',
          user_id: 'user-1',
          branch_id: null,
          shift_id: null,
          duration_type: 'hourly',
          permission_date: '2026-12-23',
          start_time: '10:00',
          end_time: '12:00',
          hours: 2,
          half_day_period: null,
          reason: 'Personal',
          status: 'needs_admin',
          assigned_guard_id: null,
          created_at: new Date('2026-12-22T10:00:00Z'),
          updated_at: new Date('2026-12-22T10:00:00Z'),
          guard_name: 'Requester Guard',
        },
      ])
      .mockResolvedValueOnce([]);

    const guards = await permissionsService.getAvailableGuardsForAdmin('perm-no-branch', {
      role: 'admin',
      branch_id: null,
    });

    expect(guards).toEqual([]);
    expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
  });
});
