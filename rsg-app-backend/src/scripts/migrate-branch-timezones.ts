process.env.TZ = 'UTC';

import fs from 'fs';
import path from 'path';
import { prisma, ensureUtcDbSession } from '../config/prisma';
import { recordAuditLog } from '../utils/audit';
import {
  detectTimeZoneFromCoordinates,
  getTimeZoneShortLabel,
  hasValidCoordinates,
  isValidIanaTimeZone,
} from '../utils/timezone';

interface ChangedBranch {
  id: string;
  name: string;
  oldZone: string;
  newZone: string;
  newLabel: string;
  lat: number;
  lng: number;
  isDeleted: boolean;
}

interface NeedsReviewBranch {
  id: string;
  name: string;
  currentZone: string;
  lat: number | null;
  lng: number | null;
  reason: string;
  isDeleted: boolean;
}

interface UnchangedBranch {
  id: string;
  name: string;
  zone: string;
  label: string;
  lat: number;
  lng: number;
  isDeleted: boolean;
}

async function main() {
  await ensureUtcDbSession();

  const branches = await prisma.branch.findMany({
    orderBy: [{ deleted_at: 'asc' }, { name: 'asc' }],
    select: {
      id: true,
      name: true,
      lat: true,
      lng: true,
      timezone: true,
      deleted_at: true,
    },
  });

  const changed: ChangedBranch[] = [];
  const needsReview: NeedsReviewBranch[] = [];
  const unchanged: UnchangedBranch[] = [];

  for (const branch of branches) {
    const lat = branch.lat !== null && branch.lat !== undefined ? Number(branch.lat) : NaN;
    const lng = branch.lng !== null && branch.lng !== undefined ? Number(branch.lng) : NaN;
    const currentZone = (branch.timezone || '').trim();
    const isDeleted = Boolean(branch.deleted_at);

    if (!hasValidCoordinates(lat, lng)) {
      needsReview.push({
        id: branch.id,
        name: branch.name,
        currentZone: currentZone || '(none)',
        lat: Number.isFinite(lat) ? lat : null,
        lng: Number.isFinite(lng) ? lng : null,
        reason: 'Missing or invalid coordinates (including 0,0)',
        isDeleted,
      });
      continue;
    }

    const detected = detectTimeZoneFromCoordinates(lat, lng);
    if (!detected) {
      needsReview.push({
        id: branch.id,
        name: branch.name,
        currentZone: currentZone || '(none)',
        lat,
        lng,
        reason: 'Could not detect an IANA time zone from coordinates',
        isDeleted,
      });
      continue;
    }

    const hasNoValidZone = !currentZone || !isValidIanaTimeZone(currentZone);
    const isOldLondonDefaultWithDifferentCoords =
      currentZone === 'Europe/London' && detected !== 'Europe/London';

    if (hasNoValidZone || isOldLondonDefaultWithDifferentCoords) {
      // Update ONLY branch.timezone — never touch shift start_time or end_time
      await prisma.branch.update({
        where: { id: branch.id },
        data: { timezone: detected },
      });

      const newLabel = getTimeZoneShortLabel(detected);
      changed.push({
        id: branch.id,
        name: branch.name,
        oldZone: currentZone || '(none)',
        newZone: detected,
        newLabel,
        lat,
        lng,
        isDeleted,
      });

      await recordAuditLog({
        userId: null,
        action: 'BRANCH_TIMEZONE_MIGRATED',
        entity: 'branches',
        entityId: branch.id,
        details: {
          branch_name: branch.name,
          old_timezone: currentZone || null,
          new_timezone: detected,
          new_timezone_label: newLabel,
          lat,
          lng,
          shifts_touched: false,
        },
      });
    } else {
      unchanged.push({
        id: branch.id,
        name: branch.name,
        zone: currentZone,
        label: getTimeZoneShortLabel(currentZone),
        lat,
        lng,
        isDeleted,
      });
    }
  }

  await recordAuditLog({
    userId: null,
    action: 'BRANCH_TIMEZONE_MIGRATION_COMPLETED',
    entity: 'branches',
    entityId: null,
    details: {
      total_branches: branches.length,
      changed_count: changed.length,
      needs_review_count: needsReview.length,
      unchanged_count: unchanged.length,
      changed: changed.map((c) => ({
        id: c.id,
        name: c.name,
        old_timezone: c.oldZone,
        new_timezone: c.newZone,
      })),
      needs_review: needsReview.map((r) => ({
        id: r.id,
        name: r.name,
        current_timezone: r.currentZone,
        reason: r.reason,
      })),
    },
  });

  const nowIso = new Date().toISOString();
  const lines: string[] = [
    '# Branch Time Zone Migration Report',
    '',
    `- **Run timestamp (UTC):** ${nowIso}`,
    `- **Total branches inspected:** ${branches.length}`,
    `- **Updated automatically:** ${changed.length}`,
    `- **Needs review (kept existing value):** ${needsReview.length}`,
    `- **Unchanged (already matched or custom non-default zone):** ${unchanged.length}`,
    '- **Shift times modified:** None (shift `start_time` / `end_time` stay local wall-clock `HH:mm` in the branch time zone).',
    '',
    '## Changed Branches',
    '',
  ];

  if (changed.length === 0) {
    lines.push('_No branches required automatic time zone updates._', '');
  } else {
    lines.push('| Branch Name | Old Zone | New Zone | Label | Coordinates | Status |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const c of changed) {
      lines.push(
        `| ${c.name.replace(/\|/g, '\\|')} | \`${c.oldZone}\` | \`${c.newZone}\` | ${c.newLabel} | ${c.lat.toFixed(4)}, ${c.lng.toFixed(4)} | ${c.isDeleted ? 'Archived' : 'Active'} |`
      );
    }
    lines.push('');
  }

  lines.push('## Needs Review', '');
  if (needsReview.length === 0) {
    lines.push('_None — all branches have valid coordinates._', '');
  } else {
    lines.push('| Branch Name | Current Zone | Coordinates | Reason | Status |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const r of needsReview) {
      const coords =
        r.lat !== null && r.lng !== null ? `${r.lat.toFixed(4)}, ${r.lng.toFixed(4)}` : '—';
      lines.push(
        `| ${r.name.replace(/\|/g, '\\|')} | \`${r.currentZone}\` | ${coords} | ${r.reason} | ${r.isDeleted ? 'Archived' : 'Active'} |`
      );
    }
    lines.push('');
  }

  lines.push('## Unchanged Branches', '');
  if (unchanged.length === 0) {
    lines.push('_None._', '');
  } else {
    lines.push('| Branch Name | Time Zone | Label | Coordinates | Status |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const u of unchanged) {
      lines.push(
        `| ${u.name.replace(/\|/g, '\\|')} | \`${u.zone}\` | ${u.label} | ${u.lat.toFixed(4)}, ${u.lng.toFixed(4)} | ${u.isDeleted ? 'Archived' : 'Active'} |`
      );
    }
    lines.push('');
  }

  const reportPath = path.resolve(__dirname, '../../../docs/TIMEZONE_MIGRATION.md');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, lines.join('\n'), 'utf8');

  // eslint-disable-next-line no-console
  console.log(`✅ Branch timezone migration complete. Report written to: ${reportPath}`);
  // eslint-disable-next-line no-console
  console.log(
    JSON.stringify(
      {
        total: branches.length,
        changed,
        needsReview,
        unchangedCount: unchanged.length,
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error('❌ Branch timezone migration failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
