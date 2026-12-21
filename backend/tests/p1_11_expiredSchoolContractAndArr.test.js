'use strict';

/**
 * @fileoverview [P1-11] Kiểm thử chính sách Hợp đồng Bản quyền Trường học:
 * - Chặn `licenseExpiresAt <= createdAt/startDate` (vd: ngày tham gia và ngày hết hạn đều là 11/12/2026).
 * - Phân tách trạng thái "Sắp hết hạn", "Quá hạn (Ân hạn)" (1..7 ngày) và "Quá hạn" (Chỉ xem > 7 ngày, như TRG-SAOMAI quá hạn 9 ngày).
 * - Tách doanh thu quá hạn (`overdueArr`) khỏi `contractedArr` (ARR đang hoạt động).
 */

const {
  validateLicenseExpiryAgainstStartDate,
  evaluateTenantLicenseState,
  isReadOnlyAllowedRequest
} = require('../src/services/tenantLicensePolicyService');
const { calculateSchoolSaasBilling, ALL_ENABLED_MODULES } = require('../src/services/superAdminControlService');

describe('[P1-11] Expired Contract States, Overdue ARR Separation, Date Validation & Read-Only Policy', () => {
  const refNow = new Date('2026-12-21T08:00:00Z');

  test('1. Chặn ngày hết hạn nhỏ hơn hoặc bằng ngày bắt đầu tham gia của trường', () => {
    const sameDay = validateLicenseExpiryAgainstStartDate('2026-12-11', new Date('2026-12-11T03:00:00Z'));
    expect(sameDay.isValid).toBe(false);

    const earlierDay = validateLicenseExpiryAgainstStartDate('2026-12-10', new Date('2026-12-11T03:00:00Z'));
    expect(earlierDay.isValid).toBe(false);

    const validNextYear = validateLicenseExpiryAgainstStartDate('2027-12-11', new Date('2026-12-11T03:00:00Z'));
    expect(validNextYear.isValid).toBe(true);
  });

  test('2. TRG-SAOMAI quá hạn 9 ngày (11/12 -> 21/12) chuyển sang expired_readonly, contractedArr = 0 và overdueArr tách riêng', () => {
    const expiredTenant = {
      code: 'TRG-SAOMAI',
      status: 'active',
      subscriptionPlan: 'professional',
      licenseExpiresAt: new Date('2026-12-11T00:00:00Z')
    };

    const state = evaluateTenantLicenseState(expiredTenant, refNow);
    expect(state.contractStatus).toBe('expired_readonly');
    expect(state.label).toBe('Quá hạn');
    expect(state.isExpired).toBe(true);
    expect(state.isReadOnly).toBe(true);
    expect(state.overdueDays).toBe(10);

    const billing = calculateSchoolSaasBilling(expiredTenant, 50, ALL_ENABLED_MODULES, {});
    expect(billing.netAnnualAmount).toBeGreaterThan(0);
    expect(billing.contractedArr).toBe(0);
    expect(billing.overdueArr).toBe(billing.netAnnualAmount);
  });

  test('3. Ân hạn 1..7 ngày cho phép ghi kèm trạng thái "Quá hạn (Ân hạn)", quá 7 ngày chặn ghi (chỉ cho GET / auth / export)', () => {
    const graceTenant = {
      code: 'TRG-GRACE',
      status: 'active',
      licenseExpiresAt: new Date('2026-12-18T00:00:00Z')
    };
    const graceState = evaluateTenantLicenseState(graceTenant, refNow);
    expect(graceState.contractStatus).toBe('expired_grace');
    expect(graceState.isInGracePeriod).toBe(true);
    expect(graceState.isReadOnly).toBe(false);

    const expiringTenant = {
      code: 'TRG-SOON',
      status: 'active',
      licenseExpiresAt: new Date('2026-12-30T00:00:00Z')
    };
    const soonState = evaluateTenantLicenseState(expiringTenant, refNow);
    expect(soonState.contractStatus).toBe('expiring_soon');
    expect(soonState.label).toBe('Sắp hết hạn');

    expect(isReadOnlyAllowedRequest({ method: 'GET', baseUrl: '/api/students', path: '/' })).toBe(true);
    expect(isReadOnlyAllowedRequest({ method: 'POST', baseUrl: '/api/auth', path: '/logout' })).toBe(true);
    expect(isReadOnlyAllowedRequest({ method: 'POST', baseUrl: '/api/students', path: '/' })).toBe(false);
  });
});
