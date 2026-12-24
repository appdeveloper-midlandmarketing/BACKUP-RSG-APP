import { Request } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import {
  detectTimeZoneFromCoordinates,
  enrichBranchWithTimeZone,
  getTimeZoneShortLabel,
  isValidIanaTimeZone,
} from '../../utils/timezone';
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
   * Detect an IANA time zone offline from geographic coordinates.
   */
  detectTimezone(lat: number, lng: number) {
    const timeZone = detectTimeZoneFromCoordinates(lat, lng);
    if (!timeZone) {
      throw new AppError(
        'TIMEZONE_DETECTION_FAILED',
        'Could not detect a time zone from these coordinates. Please select a time zone manually.',
        400
      );
    }
    return {
      timeZone,
      timezone: timeZone,
      timeZoneLabel: getTimeZoneShortLabel(timeZone),
      source: 'map_pin' as const,
    };
  }

  /**
   * Create a new branch with geolocation and geofence radius.
   * Associates with client_id (defaults to default client if not specified).
   * Detects IANA timezone from coordinates if not explicitly supplied.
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

    const explicitTz = input.timeZone ?? input.timezone;
    const resolvedTimezone =
      explicitTz && isValidIanaTimeZone(explicitTz)
        ? explicitTz.trim()
        : detectTimeZoneFromCoordinates(input.lat, input.lng);

    if (!resolvedTimezone) {
      throw new AppError(
        'TIMEZONE_REQUIRED',
        'A branch cannot be saved without a valid IANA time zone. Set a map pin or choose a time zone.',
        400
      );
    }

    const branch = await prisma.branch.create({
      data: {
        client_id: clientId,
        name: input.name,
        address: input.address || null,
        lat: new Prisma.Decimal(input.lat),
        lng: new Prisma.Decimal(input.lng),
        radius_m: input.radius_m,
        timezone: resolvedTimezone,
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
        timezone: branch.timezone,
        is_active: branch.is_active,
      },
      req,
    });

    return enrichBranchWithTimeZone(branch);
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
      items: items.map((b) => enrichBranchWithTimeZone(b)),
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

    return enrichBranchWithTimeZone(branch);
  }

  /**
   * Update branch metadata (address, lat/lng coordinates, radius_m, name, client_id, timezone).
   * Auto-detects timezone when coordinates change and no explicit timezone override is passed.
   * Requires confirmation when changing the timezone of a branch that has shifts, and writes to audit log.
   */
  async updateBranch(
    id: string,
    input: UpdateBranchInput,
    managerId: string,
    req?: Request
  ) {
    const existing = await this.getBranchById(id);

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

    const prevLat = Number(existing.lat);
    const prevLng = Number(existing.lng);
    const nextLat = input.lat !== undefined ? input.lat : prevLat;
    const nextLng = input.lng !== undefined ? input.lng : prevLng;
    const coordsChanged =
      (input.lat !== undefined && Math.abs(input.lat - prevLat) > 1e-6) ||
      (input.lng !== undefined && Math.abs(input.lng - prevLng) > 1e-6);

    const explicitTz = input.timeZone ?? input.timezone;
    let nextTimezone = existing.timezone;

    if (explicitTz !== undefined) {
      if (!isValidIanaTimeZone(explicitTz)) {
        throw new AppError('INVALID_TIMEZONE', 'Invalid IANA time zone provided', 400);
      }
      nextTimezone = explicitTz.trim();
    } else if (coordsChanged) {
      const detected = detectTimeZoneFromCoordinates(nextLat, nextLng);
      if (detected) {
        nextTimezone = detected;
      }
    }

    if (!nextTimezone || !isValidIanaTimeZone(nextTimezone)) {
      throw new AppError(
        'TIMEZONE_REQUIRED',
        'A branch cannot be saved without a valid IANA time zone.',
        400
      );
    }

    const timezoneChanged = nextTimezone !== existing.timezone;
    let affectedShiftsCount = 0;

    if (timezoneChanged) {
      affectedShiftsCount = await prisma.shift.count({
        where: { branch_id: id, deleted_at: null },
      });

      if (affectedShiftsCount > 0 && !input.confirm_timezone_change) {
        throw new AppError(
          'TIMEZONE_CHANGE_CONFIRMATION_REQUIRED',
          `This changes when ${affectedShiftsCount} shifts start in real time`,
          409
        );
      }

      updateData.timezone = nextTimezone;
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
        _count: {
          select: {
            users: true,
            shifts: true,
            patrol_qrs: true,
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
        ...(timezoneChanged
          ? {
              old_timezone: existing.timezone,
              new_timezone: nextTimezone,
              affected_shifts_count: affectedShiftsCount,
            }
          : {}),
      },
      req,
    });

    if (timezoneChanged) {
      await recordAuditLog({
        userId: managerId,
        action: 'BRANCH_TIMEZONE_CHANGED',
        entity: 'branches',
        entityId: id,
        details: {
          branch_name: updated.name,
          old_timezone: existing.timezone,
          new_timezone: nextTimezone,
          affected_shifts_count: affectedShiftsCount,
          confirmed: Boolean(input.confirm_timezone_change),
        },
        req,
      });
    }

    return enrichBranchWithTimeZone(updated);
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

    return enrichBranchWithTimeZone(updated);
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
      branch: enrichBranchWithTimeZone(updated),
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
      branch: enrichBranchWithTimeZone(restored),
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

    const formattedItems = items.map((b) =>
      enrichBranchWithTimeZone({
        id: b.id,
        name: b.name,
        address: b.address,
        lat: Number(b.lat),
        lng: Number(b.lng),
        radius_m: b.radius_m,
        timezone: b.timezone,
        client_id: b.client_id,
        client_name: b.client?.name || '—',
        client_code: b.client?.code || '—',
        deleted_at: b.deleted_at,
        deleted_by_name: (b.deleted_by && userMap.get(b.deleted_by)) || 'Administrator',
        delete_reason: b.delete_reason || '—',
        created_at: b.created_at,
        is_deleted: true,
      })
    );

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
