/**
 * @fileoverview Custom Hook quản lý bền vững bản nháp Khởi tạo Trường mới (`useCreateSchoolDraft`)
 * cho cả Form Nhanh 1 bước và Form Nâng Cao 3 Tab của SuperAdmin (khắc phục dứt điểm CRT-02).
 *
 * Cơ chế bảo vệ dữ liệu người dùng:
 * 1. Đồng bộ xuyên suốt 1 nguồn dữ liệu duy nhất khi chuyển đổi qua lại Form Nhanh <-> Form Nâng Cao 3 Tab.
 * 2. Khi người dùng lỡ bấm ra ngoài lớp phủ Modal, nhấn `Escape` hoặc nút `×` rồi mở lại "+ Khởi tạo trường mới",
 *    giữ nguyên 100% thông tin đã nhập, gói Add-on, chiết khấu, chế độ (Nhanh/Nâng cao) và Tab đang đứng.
 * 3. Lưu tự động vào `sessionStorage` của phiên làm việc để chuyển mục trên Sidebar cũng không mất bản nháp;
 *    chỉ xóa trắng khi Tạo trường thành công hoặc khi người dùng chủ động bấm "Làm mới form".
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { checkSuperAdminAccountAvailability } from '../api/multiSchoolQuickApi';

const CREATE_SCHOOL_DRAFT_STORAGE_KEY = 'kindexa_sa_create_school_draft_v1';

/**
 * Kiểm tra xem bản nháp khởi tạo trường đã có thông tin người dùng nhập/tùy chỉnh hay chưa.
 *
 * @param {Object} form - State `createForm`.
 * @param {number} totalModulesCount - Tổng số phân hệ mặc định.
 * @returns {boolean}
 */
export function hasUnsavedCreateSchoolDraft(form = {}, totalModulesCount = 0) {
  if (!form || typeof form !== 'object') return false;
  if (String(form.name || '').trim()) return true;
  if (String(form.code || '').trim()) return true;
  if (String(form.representativeName || '').trim()) return true;
  if (String(form.contactPhone || '').trim()) return true;
  if (String(form.contactEmail || '').trim()) return true;
  if (String(form.address || '').trim()) return true;
  if (String(form.adminFullName || '').trim()) return true;
  if (String(form.adminPhone || '').trim()) return true;
  if (String(form.billingNote || '').trim()) return true;
  if (form.adminUsernameTouched && String(form.adminUsername || '').trim() !== 'admin') return true;
  if (Boolean(form.useCustomBasePrice) || Number(form.discountPercent || 0) > 0) return true;
  if (Object.keys(form.addonOverrides || {}).length > 0) return true;
  if (form.subscriptionPlan && form.subscriptionPlan !== 'professional') return true;
  if (String(form.licenseExpiresAt || '').trim()) return true;
  if (
    totalModulesCount > 0 &&
    Array.isArray(form.enabledModules) &&
    form.enabledModules.length > 0 &&
    form.enabledModules.length !== totalModulesCount
  ) {
    return true;
  }
  return false;
}

/**
 * Đọc bản nháp Khởi tạo Trường học từ `sessionStorage` nếu có.
 *
 * @param {Function} buildFallbackForm - Hàm sinh `createForm` mặc định.
 * @returns {{ form: Object, advancedMode: boolean, modalTab: string }}
 */
function readPersistedDraft(buildFallbackForm) {
  const fallbackForm = buildFallbackForm();
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) {
      return { form: fallbackForm, advancedMode: false, modalTab: 'info' };
    }
    const raw = window.sessionStorage.getItem(CREATE_SCHOOL_DRAFT_STORAGE_KEY);
    if (!raw) {
      return { form: fallbackForm, advancedMode: false, modalTab: 'info' };
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.form !== 'object') {
      return { form: fallbackForm, advancedMode: false, modalTab: 'info' };
    }
    const mergedForm = {
      ...fallbackForm,
      ...parsed.form,
      adminPassword: parsed.form.adminPassword || fallbackForm.adminPassword,
      enabledModules:
        Array.isArray(parsed.form.enabledModules) && parsed.form.enabledModules.length > 0
          ? parsed.form.enabledModules
          : fallbackForm.enabledModules
    };
    const validTab = ['info', 'permissions', 'admin'].includes(parsed.modalTab)
      ? parsed.modalTab
      : 'info';
    return {
      form: mergedForm,
      advancedMode: Boolean(parsed.advancedMode),
      modalTab: validTab
    };
  } catch {
    return { form: fallbackForm, advancedMode: false, modalTab: 'info' };
  }
}

/**
 * Hook quản lý toàn bộ trạng thái bản nháp Khởi tạo Trường học mới & kiểm tra trùng Username Admin toàn hệ thống.
 *
 * @param {Object} params
 * @param {Function} params.makeEmptyCreateForm - Hàm khởi tạo form rỗng chuẩn.
 * @param {Object} params.preschoolStandards - Hạn mức mặc định của hệ thống.
 * @param {string[]} params.allModuleKeys - Danh sách mã toàn bộ phân hệ.
 * @param {boolean} params.isModalOpen - Cờ hộp thoại tạo trường đang mở hay đóng.
 * @returns {Object}
 */
export function useCreateSchoolDraft({
  makeEmptyCreateForm,
  preschoolStandards,
  allModuleKeys = [],
  isModalOpen = false
}) {
  const buildEmpty = useCallback(
    () => makeEmptyCreateForm(preschoolStandards || {}, allModuleKeys),
    [makeEmptyCreateForm, preschoolStandards, allModuleKeys]
  );

  const [initialBoot] = useState(() => readPersistedDraft(buildEmpty));
  const [createForm, setCreateForm] = useState(initialBoot.form);
  const [createAdvancedMode, setCreateAdvancedMode] = useState(initialBoot.advancedMode);
  const [createModalTab, setCreateModalTab] = useState(initialBoot.modalTab);
  const [userCheck, setUserCheck] = useState({
    checking: false,
    checked: false,
    available: true,
    message: '',
    suggestedUsername: ''
  });

  const isCreateDraftDirty = useMemo(
    () => hasUnsavedCreateSchoolDraft(createForm, allModuleKeys.length),
    [createForm, allModuleKeys.length]
  );

  // Tự động lưu bản nháp vào sessionStorage để đóng tạm / click ra ngoài / chuyển tab không bao giờ mất dữ liệu
  useEffect(() => {
    try {
      if (typeof window === 'undefined' || !window.sessionStorage) return;
      if (!isCreateDraftDirty && !createAdvancedMode) {
        window.sessionStorage.removeItem(CREATE_SCHOOL_DRAFT_STORAGE_KEY);
        return;
      }
      window.sessionStorage.setItem(
        CREATE_SCHOOL_DRAFT_STORAGE_KEY,
        JSON.stringify({
          form: createForm,
          advancedMode: createAdvancedMode,
          modalTab: createModalTab,
          updatedAt: Date.now()
        })
      );
    } catch {
      // Bỏ qua nếu trình duyệt khóa sessionStorage
    }
  }, [createForm, createAdvancedMode, createModalTab, isCreateDraftDirty]);

  // Kiểm tra tức thời tính duy nhất toàn hệ thống của adminUsername ở CẢ Form Nhanh lẫn Form Nâng Cao 3 Tab
  const currentAdminUser = String(createForm.adminUsername || '').trim();
  const isUsernameTouched = Boolean(createForm.adminUsernameTouched);

  useEffect(() => {
    if (!isModalOpen || !currentAdminUser || currentAdminUser.length < 3) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setUserCheck((p) => ({ ...p, checking: true }));
      checkSuperAdminAccountAvailability({ username: currentAdminUser })
        .then((res) => {
          if (cancelled) return;
          const u = res.data?.data?.username || {};
          if (!isUsernameTouched && u.checked && !u.available && u.suggestedUsername) {
            setCreateForm((prev) => ({ ...prev, adminUsername: u.suggestedUsername }));
            setUserCheck({
              checking: false,
              checked: true,
              available: true,
              message: 'Tên tài khoản hợp lệ, duy nhất trên toàn hệ thống',
              suggestedUsername: ''
            });
            return;
          }
          setUserCheck({
            checking: false,
            checked: Boolean(u.checked),
            available: u.available !== false,
            message: u.message || '',
            suggestedUsername: u.suggestedUsername || ''
          });
        })
        .catch(() => {
          if (!cancelled) setUserCheck((p) => ({ ...p, checking: false }));
        });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isModalOpen, currentAdminUser, isUsernameTouched]);

  const resetCreateDraft = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.removeItem(CREATE_SCHOOL_DRAFT_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
    setCreateForm(buildEmpty());
    setCreateAdvancedMode(false);
    setCreateModalTab('info');
    setUserCheck({
      checking: false,
      checked: false,
      available: true,
      message: '',
      suggestedUsername: ''
    });
  }, [buildEmpty]);

  return {
    createForm,
    setCreateForm,
    createAdvancedMode,
    setCreateAdvancedMode,
    createModalTab,
    setCreateModalTab,
    isCreateDraftDirty,
    resetCreateDraft,
    userCheck
  };
}
