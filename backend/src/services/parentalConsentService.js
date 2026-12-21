'use strict';

/**
 * @fileoverview Dịch vụ Chuẩn hóa & Lưu trữ Bằng chứng Đồng thuận Xử lý Dữ liệu Trẻ em (`parentalConsentService.js`) — [P0-7].
 *
 * Nguyên tắc pháp lý (Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 & Nghị định 356/2025/NĐ-CP):
 * 1. Nhập danh sách từ Excel mặc định là `consented: false` ("Chưa thu bằng chứng"), trừ khi từng dòng
 *    cung cấp tường minh thời điểm ký / hình thức đồng thuận của Cha/Mẹ/Người giám hộ.
 *    TUYỆT ĐỐI không tự gán tên Hiệu trưởng / Người nhập file làm người đồng ý.
 * 2. Tách biệt minh bạch 2 chủ thể:
 *    - Chủ thể đồng ý hợp pháp: `guardianName` + `guardianRelationship` (Cha / Mẹ / Người giám hộ)
 *    - Nhân sự nhà trường nhập hồ sơ lên hệ thống: `recordedByUserId` + `recordedByName`
 *    kèm `consentMethod`, `consentedAt` và `evidenceFileUrl`.
 */

const VALID_CONSENT_METHODS = new Set([
  'paper_enrollment_form',
  'parent_portal_online',
  'electronic_signature',
  'school_verified_form',
  'excel_signed_evidence'
]);

const VALID_GUARDIAN_RELATIONS = new Set(['father', 'mother', 'guardian']);

const actorDisplayName = (actorUser) =>
  String(actorUser?.profile?.fullName || actorUser?.username || '').trim();

const buildUnconsentedRecord = () => ({
  consented: false,
  guardianName: '',
  guardianRelationship: '',
  consentMethod: '',
  consentedAt: null,
  evidenceFileUrl: '',
  recordedByUserId: null,
  recordedByName: '',
  consentedByUserId: null,
  consentedByName: '',
  policyVersion: 'LUAT91-2025-ND356-2025'
});

/**
 * Chuẩn hóa dữ liệu đồng thuận khi tạo mới / cập nhật hồ sơ học sinh.
 *
 * @param {unknown} rawConsent
 * @param {object} actorUser
 * @param {object|null} [existingConsent]
 * @param {Array<object>} [parents]
 * @returns {object|undefined}
 */
const normalizeParentalConsentInput = (rawConsent, actorUser, existingConsent = null, parents = []) => {
  if (rawConsent === undefined) return existingConsent || undefined;

  const isObj = Boolean(rawConsent && typeof rawConsent === 'object');
  const consented =
    rawConsent === true ||
    rawConsent === 'true' ||
    (isObj && rawConsent.consented === true);

  if (!consented) {
    return buildUnconsentedRecord();
  }

  const primaryParent = Array.isArray(parents) && parents.length > 0 ? parents[0] : null;
  const isParentActor = actorUser?.role === 'parent';

  const rawGuardianName = isObj ? String(rawConsent.guardianName || '').trim() : '';
  const resolvedGuardianName =
    rawGuardianName ||
    (isParentActor ? actorDisplayName(actorUser) : '') ||
    String(primaryParent?.fullName || '').trim() ||
    existingConsent?.guardianName ||
    '';

  const rawRel = isObj ? String(rawConsent.guardianRelationship || '').trim() : '';
  const fallbackRel = String(primaryParent?.relationship || existingConsent?.guardianRelationship || 'guardian').trim();
  const resolvedRelationship = VALID_GUARDIAN_RELATIONS.has(rawRel)
    ? rawRel
    : (VALID_GUARDIAN_RELATIONS.has(fallbackRel) ? fallbackRel : 'guardian');

  const rawMethod = isObj ? String(rawConsent.consentMethod || '').trim() : '';
  const defaultMethod = isParentActor ? 'parent_portal_online' : 'paper_enrollment_form';
  const resolvedMethod = VALID_CONSENT_METHODS.has(rawMethod)
    ? rawMethod
    : (VALID_CONSENT_METHODS.has(existingConsent?.consentMethod) ? existingConsent.consentMethod : defaultMethod);

  let resolvedConsentedAt = existingConsent?.consented ? existingConsent.consentedAt : null;
  if (isObj && rawConsent.consentedAt) {
    const parsed = new Date(rawConsent.consentedAt);
    if (!Number.isNaN(parsed.getTime())) {
      resolvedConsentedAt = parsed;
    }
  }
  if (!resolvedConsentedAt) {
    resolvedConsentedAt = new Date();
  }

  const evidenceFileUrl = isObj
    ? String(rawConsent.evidenceFileUrl ?? existingConsent?.evidenceFileUrl ?? '').trim().slice(0, 1000)
    : String(existingConsent?.evidenceFileUrl || '').trim().slice(0, 1000);

  const recordedByUserId = existingConsent?.recordedByUserId || actorUser?._id || null;
  const recordedByName = existingConsent?.recordedByName || actorDisplayName(actorUser);

  return {
    consented: true,
    guardianName: resolvedGuardianName.slice(0, 120),
    guardianRelationship: resolvedRelationship,
    consentMethod: resolvedMethod,
    consentedAt: resolvedConsentedAt,
    evidenceFileUrl,
    recordedByUserId,
    recordedByName: recordedByName.slice(0, 120),
    // Tương thích đọc với cột cũ: ghi tên Cha/Mẹ đồng ý thay vì tên Hiệu trưởng nhập hộ
    consentedByUserId: isParentActor ? actorUser?._id || null : null,
    consentedByName: resolvedGuardianName.slice(0, 120),
    policyVersion:
      (isObj && String(rawConsent.policyVersion || '').trim()) ||
      existingConsent?.policyVersion ||
      'LUAT91-2025-ND356-2025'
  };
};

/**
 * Xây dựng trạng thái đồng thuận cho 1 dòng nhập từ Excel:
 * Mặc định `consented: false` ("Chưa thu bằng chứng"), trừ khi bản ghi dòng đó có thông tin ngày ký & hình thức hợp lệ.
 *
 * @param {object} rowData
 * @param {object} actorUser
 */
const buildExcelRowParentalConsent = (rowData = {}, actorUser = null) => {
  const rowConsent = rowData?.parentalConsent;
  const hasExplicitRowEvidence = Boolean(
    rowConsent &&
      typeof rowConsent === 'object' &&
      rowConsent.consented === true &&
      (rowConsent.consentedAt || rowConsent.evidenceFileUrl || rowConsent.guardianName)
  );

  if (!hasExplicitRowEvidence) {
    return buildUnconsentedRecord();
  }

  return normalizeParentalConsentInput(
    {
      ...rowConsent,
      consentMethod: rowConsent.consentMethod || 'excel_signed_evidence'
    },
    actorUser,
    null,
    rowData.parents || []
  );
};

module.exports = {
  VALID_CONSENT_METHODS,
  buildUnconsentedRecord,
  normalizeParentalConsentInput,
  buildExcelRowParentalConsent
};
