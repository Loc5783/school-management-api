/**
 * @fileoverview Tiện ích chuẩn hóa mã tự động và giá trị mặc định ổn định khi mở phân hiệu hoặc cấp phép trường mới.
 */

export const DEFAULT_CAMPUS_STABLE_CONFIG = Object.freeze({
  maxClassrooms: 20,
  maxStudents: 0,
  maxStaff: 0,
  openTime: '07:00',
  closeTime: '16:30'
});

export const QUICK_SCHOOL_PACKAGE_PRESETS = Object.freeze([
  {
    id: 'full',
    title: 'Gói Toàn diện',
    badge: 'Khuyên dùng · 16/16 tính năng',
    desc: 'Mở đủ Lớp học, Điểm danh, Bếp ăn 24h, Học phí, Nhân sự & Chấm công',
    subscriptionPlan: 'professional',
    maxCampuses: 3,
    maxStudents: 800,
    maxStaff: 200,
    mode: 'all'
  },
  {
    id: 'standard',
    title: 'Tiêu chuẩn + Bán trú',
    badge: '10/16 tính năng',
    desc: 'Lớp học, Điểm danh, Bếp ăn, Đón trả an toàn & Thông báo phụ huynh',
    subscriptionPlan: 'standard',
    maxCampuses: 2,
    maxStudents: 400,
    maxStaff: 100,
    mode: 'basic'
  },
  {
    id: 'core',
    title: 'Gói Nền Cốt lõi',
    badge: '7/16 tính năng',
    desc: 'Quản lý Lớp, Học sinh, Điểm danh cơ bản & Báo cáo nhà trường',
    subscriptionPlan: 'standard',
    maxCampuses: 1,
    maxStudents: 250,
    maxStaff: 60,
    mode: 'core'
  },
  {
    id: 'trial',
    title: 'Dùng thử 30 ngày',
    badge: '0 đ · Mở đủ 16/16',
    desc: 'Trải nghiệm trọn bộ tính năng miễn phí trong 30 ngày đầu',
    subscriptionPlan: 'trial',
    maxCampuses: 2,
    maxStudents: 200,
    maxStaff: 50,
    mode: 'all',
    trialDays: 30
  }
]);

/**
 * Gợi ý mã phân hiệu ngắn gọn, không dấu từ tên phân hiệu để người dùng không cần tự gõ.
 *
 * @param {string} rawName - Tên phân hiệu (VD: "Cơ sở 2 - Mỹ Đình")
 * @returns {string} Mã phân hiệu in hoa hợp lệ (VD: "CS-2-MY-DINH")
 */
export function suggestCampusCodeFromName(rawName = '') {
  const normalized = String(rawName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .replace(/\bco\s+so\b/gi, 'CS')
    .replace(/\bphan\s+hieu\b/gi, 'PH')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18)
    .replace(/^-+|-+$/g, '');

  if (normalized.length >= 2) return normalized;
  return 'PH-MOI';
}

/**
 * Tính ngày hết hạn định dạng YYYY-MM-DD cộng thêm số ngày kể từ hôm nay.
 *
 * @param {number} days - Số ngày cộng thêm
 * @returns {string} Chuỗi ngày YYYY-MM-DD
 */
export function computeFutureDaysIso(days = 30) {
  const d = new Date();
  d.setDate(d.getDate() + Number(days || 30));
  return d.toISOString().slice(0, 10);
}

/**
 * Suy luận gói Preset đang khớp với cấu hình `createForm` hiện tại để khi chuyển qua lại
 * giữa Form Nhanh <-> Form Nâng Cao 3 Tab không bị nhảy nhầm nhãn gói hoặc mất tùy chỉnh riêng.
 *
 * @param {Object} createForm - Dữ liệu form khởi tạo trường hiện tại.
 * @param {Object} moduleSets - Tập khóa phân hệ chuẩn (`allModuleKeys`, `basicModuleKeys`, `coreModuleKeys`).
 * @returns {string} ID của preset khớp (`'full' | 'standard' | 'core' | 'trial'`) hoặc `'custom'`.
 */
export function resolveActiveQuickPresetId(
  createForm = {},
  { allModuleKeys = [], basicModuleKeys = [], coreModuleKeys = [] } = {}
) {
  const hasCustomPricing =
    Boolean(createForm.useCustomBasePrice) ||
    Number(createForm.discountPercent || 0) > 0 ||
    Object.keys(createForm.addonOverrides || {}).length > 0;
  if (hasCustomPricing) return 'custom';

  const currentSet = new Set(createForm.enabledModules || []);
  const sameSet = (targetArr = []) =>
    targetArr.length > 0 &&
    currentSet.size === targetArr.length &&
    targetArr.every((k) => currentSet.has(k));

  if (createForm.subscriptionPlan === 'trial' && sameSet(allModuleKeys)) {
    return 'trial';
  }
  if (
    createForm.subscriptionPlan === 'professional' &&
    sameSet(allModuleKeys) &&
    Number(createForm.maxCampuses) === 3 &&
    Number(createForm.maxStudents) === 800
  ) {
    return 'full';
  }
  if (
    createForm.subscriptionPlan === 'standard' &&
    sameSet(basicModuleKeys) &&
    Number(createForm.maxCampuses) === 2 &&
    Number(createForm.maxStudents) === 400
  ) {
    return 'standard';
  }
  if (
    createForm.subscriptionPlan === 'standard' &&
    sameSet(coreModuleKeys) &&
    Number(createForm.maxCampuses) === 1 &&
    Number(createForm.maxStudents) === 250
  ) {
    return 'core';
  }
  return 'custom';
}
