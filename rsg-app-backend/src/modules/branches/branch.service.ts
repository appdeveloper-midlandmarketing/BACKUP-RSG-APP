import { Request } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import {
  CreateBranchInput,
  UpdateBranchInput,
  ListBranchesQuery,
  DeleteBranchInput,
  BranchHistoryQuery,
} from './branch.validation';

const DEFAULT_CLIENT_ID = '00000000-0000-0000-0000-000000000001';

export class BranchService {
  /**
   * Create a new branch with geolocation and geofence radius.
   * Associates with client_id (defaults to default client if not specified).
   * Logs BRANCH_CREATED in audit_logs.
   */
  async createBranch(input: CreateBranchInput, managerId: string, req?: Request) {
    let clientId = input.client_id;

    if (!clientId) {
      const firstClient = await prisma.client.findFirst({
        orderBy: { created_at: 'asc' },
      });
      if (firstClient) {
        clientId = firstClient.id;
      }
    }

    if (!clientId) {
      throw new AppError('CLIENT_NOT_FOUND', 'Client not found. Please create a client first.', 404);
    }

    // Verify client exists
    const client = await prisma.client.findUnique({
      where: { id: clientId },
    });

    if (!client) {
      throw new AppError('CLIENT_NOT_FOUND', 'Client not found', 404);
    }

    if (input.address && input.address.length > 1000) {
      throw new AppError('ADDRESS_TOO_LONG', 'Address is too long (maximum 1000 characters)', 400);
    }

    const branch = await prisma.branch.create({
      data: {
        client_id: clientId,
        name: input.name,
        address: input.address || null,
        lat: new Prisma.Decimal(input.lat),
        lng: new Prisma.Decimal(input.lng),
        radius_m: input.radius_m,
        is_active: input.is_active,
      },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    });

    await recordAuditLog({
      userId: managerId,
      action: 'BRANCH_CREATED',
      entity: 'branches',
      entityId: branch.id,
      details: {
        client_id: branch.client_id,
        name: branch.name,
        address: branch.address,
        lat: Number(branch.lat),
        lng: Number(branch.lng),
        radius_m: branch.radius_m,
        is_active: branch.is_active,
      },
      req,
    });

    return branch;
  }

  /**
   * List branches with search, active filter, client filter, and pagination.
   */
  async listBranches(query: ListBranchesQuery) {
    const { page, limit, search, client_id, is_active } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.BranchWhereInput = {
      deleted_at: null,
    };

    if (is_active !== undefined) {
      where.is_active = is_active;
    }

    if (client_id) {
      where.client_id = client_id;
    }

    if (search) {
      where.OR = [
        { name: { contains: search } },
        { address: { contains: search } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.branch.count({ where }),
      prisma.branch.findMany({
        where,
        skip,
        take: limit,
        orderBy: { created_at: 'desc' },
        include: {
          client: {
            select: {
              id: true,
              name: true,
              code: true,
            },
          },
          _count: {
            select: {
              users: true,
              shifts: true,
              patrol_qrs: true,
            },
          },
        },
      }),
    ]);

    return {
      items,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Get single branch by ID with related resource counts and client info.
   */
  async getBranchById(id: string) {
    const branch = await prisma.branch.findUnique({
      where: { id },
      include: {
        client: {
          select: {
            id: true,
            name: true,
            code: true,
            contact_name: true,
            contact_email: true,
            contact_phone: true,
          },
        },
        _count: {
          select: {
            users: true,
            shifts: true,
            patrol_qrs: true,
            alerts: true,
          },
        },
      },
    });

    if (!branch) {
      throw new AppError('BRANCH_NOT_FOUND', `Branch with ID '${id}' was not found`, 404);
    }

    return branch;
  }

  /**
   * Update branch metadata (address, lat/lng coordinates, radius_m, name, client_id).
   * Logs BRANCH_UPDATED in audit_logs.
   */
  async updateBranch(
    id: string,
    input: UpdateBranchInput,
    managerId: string,
    req?: Request
  ) {
    await this.getBranchById(id);

    const updateData: Prisma.BranchUpdateInput = {};

    if (input.client_id !== undefined) {
      const client = await prisma.client.findUnique({
        where: { id: input.client_id },
      });
      if (!client) {
        throw new AppError('CLIENT_NOT_FOUND', 'Client not found', 404);
      }
      updateData.client = { connect: { id: input.client_id } };
    }

    if (input.address && input.address.length > 1000) {
      throw new AppError('ADDRESS_TOO_LONG', 'Address is too long (maximum 1000 characters)', 400);
    }

    if (input.name !== undefined) updateData.name = input.name;
    if (input.address !== undefined) updateData.address = input.address;
    if (input.lat !== undefined) updateData.lat = new Prisma.Decimal(input.lat);
    if (input.lng !== undefined) updateData.lng = new Prisma.Decimal(input.lng);
    if (input.radius_m !== undefined) updateData.radius_m = input.radius_m;
    if (input.is_active !== undefined) updateData.is_active = input.is_active;

    const updated = await prisma.branch.update({
      where: { id },
      data: updateData,
      include: {
        client: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    });

    await recordAuditLog({
      userId: managerId,
      action: 'BRANCH_UPDATED',
      entity: 'branches',
      entityId: id,
      details: {
        updatedFields: input,
      },
      req,
    });

    return updated;
  }

  /**
   * Disable or re-enable a branch.
   * Logs BRANCH_DISABLED / BRANCH_ENABLED in audit_logs.
   */
  async setBranchStatus(
    id: string,
    isActive: boolean,
    managerId: string,
    req?: Request
  ) {
    await this.getBranchById(id);

    const updated = await prisma.branch.update({
      where: { id },
      data: { is_active: isActive },
    });

    const action = isActive ? 'BRANCH_ENABLED' : 'BRANCH_DISABLED';

    await recordAuditLog({
      userId: managerId,
      action,
      entity: 'branches',
      entityId: id,
      details: { is_active: isActive },
      req,
    });

    return updated;
  }

  /**
   * Soft-delete a branch.
   * Does NOT remove from database; sets deleted_at, deleted_by, and delete_reason.
   * Logs BRANCH_DELETED in audit_logs.
   */
  async deleteBranch(id: string, input: DeleteBranchInput, managerId: string, req?: Request) {
    const branch = await prisma.branch.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, name: true, code: true } },
      },
    });

    if (!branch) {
      throw new AppError('BRANCH_NOT_FOUND', `Branch with ID '${id}' was not found`, 404);
    }

    if (branch.deleted_at) {
      throw new AppError('BRANCH_ALREADY_DELETED', 'Branch is already in Branch History', 400);
    }

    const manager = await prisma.user.findUnique({
      where: { id: managerId },
      select: { name: true },
    });

    const updated = await prisma.branch.update({
      where: { id },
      data: {
        deleted_at: new Date(),
        deleted_by: managerId,
        delete_reason: input.reason || null,
        is_active: false,
      },
      include: {
        client: { select: { id: true, name: true, code: true } },
      },
    });

    await recordAuditLog({
      userId: managerId,
      action: 'BRANCH_DELETED',
      entity: 'branches',
      entityId: branch.id,
      details: {
        branch_id: branch.id,
        branch_name: branch.name,
        client_id: branch.client_id,
        client_name: branch.client?.name,
        address: branch.address,
        lat: Number(branch.lat),
        lng: Number(branch.lng),
        reason: input.reason || null,
        performed_by_name: manager?.name || 'Administrator',
      },
      req,
    });

    return {
      message: `Branch '${branch.name}' has been moved to Branch History`,
      branch: updated,
    };
  }

  /**
   * Restore a soft-deleted branch from Branch History back to active.
   */
  async restoreBranch(id: string, managerId: string, req?: Request) {
    const branch = await prisma.branch.findUnique({
      where: { id },
      include: {
        client: { select: { id: true, name: true, code: true } },
      },
    });

    if (!branch) {
      throw new AppError('BRANCH_NOT_FOUND', `Branch with ID '${id}' was not found`, 404);
    }

    if (!branch.deleted_at) {
      throw new AppError('BRANCH_NOT_DELETED', 'Branch is not deleted', 400);
    }

    const manager = await prisma.user.findUnique({
      where: { id: managerId },
      select: { name: true },
    });

    const restored = await prisma.branch.update({
      where: { id },
      data: {
        deleted_at: null,
        deleted_by: null,
        delete_reason: null,
        is_active: true,
      },
      include: {
        client: { select: { id: true, name: true, code: true } },
      },
    });

    await recordAuditLog({
      userId: managerId,
      action: 'BRANCH_RESTORED',
      entity: 'branches',
      entityId: branch.id,
      details: {
        branch_id: branch.id,
        branch_name: branch.name,
        client_id: branch.client_id,
        client_name: branch.client?.name,
        performed_by_name: manager?.name || 'Administrator',
      },
      req,
    });

    return {
      message: `Branch '${restored.name}' restored successfully from Branch History`,
      branch: restored,
    };
  }

  /**
   * Retrieve branch history (deleted branches archived for a client or overall).
   */
  async getBranchHistory(query: BranchHistoryQuery) {
    const { page, limit, client_id, search } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.BranchWhereInput = {
      deleted_at: { not: null },
    };

    if (client_id) {
      where.client_id = client_id;
    }

    if (search) {
      where.OR = [
        { name: { contains: search } },
        { address: { contains: search } },
        { delete_reason: { contains: search } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.branch.count({ where }),
      prisma.branch.findMany({
        where,
        skip,
        take: limit,
        orderBy: { deleted_at: 'desc' },
        include: {
          client: {
            select: { id: true, name: true, code: true },
          },
        },
      }),
    ]);

    // Fetch user names for deleted_by IDs
    const userIds = Array.from(new Set(items.map((b) => b.deleted_by).filter(Boolean))) as string[];
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true, email: true },
    });
    const userMap = new Map<string, string>();
    users.forEach((u) => userMap.set(u.id, u.name || u.email));

    const formattedItems = items.map((b) => ({
      id: b.id,
      name: b.name,
      address: b.address,
      lat: Number(b.lat),
      lng: Number(b.lng),
      radius_m: b.radius_m,
      client_id: b.client_id,
      client_name: b.client?.name || '—',
      client_code: b.client?.code || '—',
      deleted_at: b.deleted_at,
      deleted_by_name: (b.deleted_by && userMap.get(b.deleted_by)) || 'Administrator',
      delete_reason: b.delete_reason || '—',
      created_at: b.created_at,
      is_deleted: true,
    }));

    return {
      items: formattedItems,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }
}

export const branchService = new BranchService();
