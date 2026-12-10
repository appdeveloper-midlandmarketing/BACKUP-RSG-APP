jest.mock('../plugins/payroll/payroll.db', () => ({
  initPayrollDb: jest.fn().mockResolvedValue(undefined),
}));

import {
  IMPORT_REASON,
  buildOldPayRatesPreview,
  applyOldPayRatesImport,
} from '../scripts/import-old-pay-rates';

describe('import-old-pay-rates script (unit)', () => {
  it('previews only non-admin employees with old hourly_rate > 0 and no existing rate card', async () => {
    const mockPrisma: any = {
      user: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'emp-1',
            name: 'Guard Legacy',
            email: 'legacy@region.com',
            role: 'employee',
            status: 'active',
            hourly_rate: '15.75',
            joining_date: '2026-03-01',
          },
          {
            id: 'emp-2',
            name: 'Guard Already Has Card',
            email: 'hascard@region.com',
            role: 'employee',
            status: 'active',
            hourly_rate: '18.00',
            joining_date: '2026-01-15',
          },
          {
            id: 'emp-3',
            name: 'Guard No Rate',
            email: 'norate@region.com',
            role: 'employee',
            status: 'active',
            hourly_rate: null,
            joining_date: '2026-04-01',
          },
        ]),
      },
      $queryRawUnsafe: jest
        .fn()
        .mockResolvedValueOnce([{ Tables_in_db: 'payroll_employee_rates' }])
        .mockResolvedValueOnce([{ user_id: 'emp-2' }]),
    };

    const preview = await buildOldPayRatesPreview(mockPrisma);

    expect(preview.totalEmployeesChecked).toBe(3);
    expect(preview.alreadyHasRateCardCount).toBe(1);
    expect(preview.noOldPayRateCount).toBe(1);
    expect(preview.candidates).toHaveLength(1);
    expect(preview.candidates[0]).toMatchObject({
      user_id: 'emp-1',
      old_hourly_rate_gbp: 15.75,
      hourly_rate_pence: 1575,
      effective_from: '2026-03-01',
      reason: IMPORT_REASON,
      request_id: 'import-old-pay-rate-emp-1',
    });
  });

  it('inserts rate cards with reason "Imported from old employee form", logs audit, and skips existing', async () => {
    const mockPrisma: any = {
      $queryRawUnsafe: jest
        .fn()
        .mockResolvedValueOnce([]) // emp-1 has no rate card
        .mockResolvedValueOnce([{ id: 'existing-card' }]), // emp-2 already has one
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      auditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
      },
    };

    const result = await applyOldPayRatesImport(mockPrisma, [
      {
        user_id: 'emp-1',
        name: 'Guard Legacy',
        email: 'legacy@region.com',
        role: 'employee',
        status: 'active',
        old_hourly_rate_gbp: 15.75,
        hourly_rate_pence: 1575,
        effective_from: '2026-03-01',
        reason: IMPORT_REASON,
        request_id: 'import-old-pay-rate-emp-1',
      },
      {
        user_id: 'emp-2',
        name: 'Guard Already Has Card',
        email: 'hascard@region.com',
        role: 'employee',
        status: 'active',
        old_hourly_rate_gbp: 18.0,
        hourly_rate_pence: 1800,
        effective_from: '2026-01-15',
        reason: IMPORT_REASON,
        request_id: 'import-old-pay-rate-emp-2',
      },
    ]);

    expect(result).toEqual({ importedCount: 1, skippedCount: 1 });
    expect(mockPrisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
    const insertArgs = mockPrisma.$executeRawUnsafe.mock.calls[0];
    expect(insertArgs[2]).toBe('emp-1');
    expect(insertArgs[3]).toBe(1575);
    expect(insertArgs[4]).toBe('2026-03-01');
    expect(insertArgs[5]).toBe('Imported from old employee form');
    expect(insertArgs[6]).toBe('import-old-pay-rate-emp-1');
    expect(mockPrisma.auditLog.create).toHaveBeenCalledTimes(1);
  });
});
