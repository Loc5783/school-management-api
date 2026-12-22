/**
 * @fileoverview Custom Hook kiểm tra trực tuyến tính duy nhất toàn hệ thống của `username` và `SĐT nhân sự`
 * trên biểu mẫu Nhân sự (`useStaffIdentityAvailability` — tách gọn <= 120 dòng theo `AGENTS.md`).
 */

import { useEffect, useRef, useState } from 'react';
import { checkAccountAvailability } from '../api/systemUsers';

/**
 * Kiểm tra thời gian thực (debounce 320ms) trạng thái trùng `username` (khi tạo mới) và `phone` nhân sự.
 *
 * @param {Object} params
 * @param {Object|null} params.editingEmployee - Hồ sơ nhân sự đang sửa (nếu có)
 * @param {string} params.accountMode - Chế độ tài khoản (`create_new` | `link_existing` | `none`)
 * @param {string} params.accountUsername - Tên đăng nhập đang nhập
 * @param {string} params.phone - Số điện thoại nhân sự đang nhập
 * @param {string} params.userId - ID tài khoản liên kết hiện tại (nếu có)
 * @returns {{ usernameCheck: Object, phoneCheck: Object }}
 */
export default function useStaffIdentityAvailability({
  editingEmployee,
  accountMode,
  accountUsername,
  phone,
  userId
}) {
  const [usernameCheck, setUsernameCheck] = useState({
    checking: false,
    checked: false,
    available: true,
    message: '',
    suggestedUsername: ''
  });
  const [phoneCheck, setPhoneCheck] = useState({
    checking: false,
    checked: false,
    available: true,
    message: ''
  });
  const usernameReqRef = useRef(0);
  const phoneReqRef = useRef(0);

  useEffect(() => {
    const reqId = ++usernameReqRef.current;
    const rawUsername = String(accountUsername || '').trim();
    if (editingEmployee || accountMode !== 'create_new' || rawUsername.length < 3) {
      const clearTimer = window.setTimeout(() => {
        setUsernameCheck({ checking: false, checked: false, available: true, message: '', suggestedUsername: '' });
      }, 0);
      return () => window.clearTimeout(clearTimer);
    }

    const timer = window.setTimeout(async () => {
      setUsernameCheck((prev) => ({ ...prev, checking: true }));
      try {
        const res = await checkAccountAvailability({ username: rawUsername });
        if (reqId !== usernameReqRef.current) return;
        const u = res.data?.data?.username || {};
        setUsernameCheck({
          checking: false,
          checked: Boolean(u.checked),
          available: u.available !== false,
          message: u.message || '',
          suggestedUsername: u.suggestedUsername || ''
        });
      } catch {
        if (reqId !== usernameReqRef.current) return;
        setUsernameCheck({ checking: false, checked: false, available: true, message: '', suggestedUsername: '' });
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [editingEmployee, accountMode, accountUsername]);

  useEffect(() => {
    const reqId = ++phoneReqRef.current;
    const rawPhone = String(phone || '').trim();
    if (rawPhone.replace(/\D/g, '').length < 9) {
      const clearT = window.setTimeout(() => {
        setPhoneCheck({ checking: false, checked: false, available: true, message: '' });
      }, 0);
      return () => window.clearTimeout(clearT);
    }

    const timer = window.setTimeout(async () => {
      setPhoneCheck((prev) => ({ ...prev, checking: true }));
      try {
        const res = await checkAccountAvailability({
          phone: rawPhone,
          ...(userId ? { excludeId: userId } : {}),
          ...(editingEmployee?._id ? { excludeEmployeeId: editingEmployee._id } : {})
        });
        if (reqId !== phoneReqRef.current) return;
        const p = res.data?.data?.phone || {};
        setPhoneCheck({
          checking: false,
          checked: Boolean(p.checked),
          available: p.available !== false,
          message: p.message || ''
        });
      } catch {
        if (reqId !== phoneReqRef.current) return;
        setPhoneCheck({ checking: false, checked: false, available: true, message: '' });
      }
    }, 320);

    return () => window.clearTimeout(timer);
  }, [phone, userId, editingEmployee?._id]);

  return { usernameCheck, phoneCheck };
}
