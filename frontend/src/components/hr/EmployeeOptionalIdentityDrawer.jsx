/**
 * @fileoverview Ngăn mở rộng 1 chạm chứa các trường hành chính bổ sung (Ngày sinh, Giới tính, Email, CCCD, BHXH, MST, Địa chỉ)
 * bên trong Tab 1 của Modal Nhân sự — giúp màn hình Tạo mới nhân sự gọn gàng không phát sinh thanh cuộn dài.
 */

import { useState } from 'react';
import DatePickerInput from '../ui/DatePickerInput';
import {
  ETHNICITY_OPTIONS,
  ID_CARD_ISSUE_PLACE_OPTIONS
} from '../../utils/preschoolOptions';

/**
 * Hiển thị nút đóng/mở và nhóm trường pháp lý/cá nhân bổ sung không bắt buộc.
 *
 * @param {Object} props - Thuộc tính component.
 * @param {Object|null} props.editingEmployee - Hồ sơ nhân sự đang sửa (nếu có).
 * @param {Object} props.form - State biểu mẫu nhân sự.
 * @param {Function} props.setForm - Hàm cập nhật state biểu mẫu.
 */
export default function EmployeeOptionalIdentityDrawer({ editingEmployee, form, setForm }) {
  const hasExistingOptionalData = Boolean(
    editingEmployee &&
      (form.birthDate ||
        form.idCard ||
        form.email ||
        form.socialInsuranceNumber ||
        form.taxCode ||
        form.address ||
        form.hometown)
  );
  const [showOptionalDetails, setShowOptionalDetails] = useState(hasExistingOptionalData);

  const filledOptionalCount = [
    form.birthDate,
    form.gender,
    form.email,
    form.idCard,
    form.socialInsuranceNumber,
    form.taxCode,
    form.address
  ].filter((v) => String(v || '').trim()).length;

  return (
    <>
      <button
        type="button"
        data-no-progress="true"
        className="hr-optional-drawer-toggle"
        onClick={() => setShowOptionalDetails((prev) => !prev)}
      >
        <span>
          {showOptionalDetails ? '▾ Thu gọn' : '▸ Bổ sung'} Ngày sinh, Giới tính, Email, CCCD, BHXH &amp; Địa chỉ{' '}
          <span style={{ fontWeight: 500, color: '#64748b' }}>
            {filledOptionalCount > 0 ? `(Đã điền ${filledOptionalCount} mục)` : '(Không bắt buộc — có thể nhập sau)'}
          </span>
        </span>
        <span style={{ fontSize: 12, color: '#1F7337' }}>{showOptionalDetails ? 'Ẩn' : 'Mở'}</span>
      </button>

      {showOptionalDetails && (
        <>
          <label>
            Ngày tháng năm sinh
            <DatePickerInput
              value={form.birthDate}
              onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
            />
          </label>
          <label>
            Giới tính
            <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option value="">-- Chọn giới tính --</option>
              <option value="female">Nữ</option>
              <option value="male">Nam</option>
              <option value="other">Khác</option>
            </select>
          </label>
          <label>
            Email liên hệ
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="email@truong.edu.vn"
            />
          </label>
          <label>
            Số CCCD / CMND (9 hoặc 12 số)
            <input
              maxLength={12}
              inputMode="numeric"
              value={form.idCard}
              onChange={(e) => setForm({ ...form, idCard: e.target.value.replace(/\s+/g, '') })}
              placeholder="9 hoặc 12 chữ số"
            />
          </label>
          <label>
            Ngày cấp CCCD
            <DatePickerInput
              value={form.idCardIssueDate}
              onChange={(e) => setForm({ ...form, idCardIssueDate: e.target.value })}
            />
          </label>
          <label>
            Nơi cấp CCCD
            <select
              value={form.idCardIssuePlace}
              onChange={(e) => setForm({ ...form, idCardIssuePlace: e.target.value })}
            >
              {ID_CARD_ISSUE_PLACE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Mã số BHXH
            <input
              value={form.socialInsuranceNumber}
              onChange={(e) => setForm({ ...form, socialInsuranceNumber: e.target.value })}
              placeholder="Mã số bảo hiểm xã hội"
            />
          </label>
          <label>
            Mã số thuế TNCN
            <input
              value={form.taxCode}
              onChange={(e) => setForm({ ...form, taxCode: e.target.value })}
              placeholder="Mã số thuế cá nhân"
            />
          </label>
          <label>
            Dân tộc
            <select
              value={form.ethnicity || 'Kinh'}
              onChange={(e) => setForm({ ...form, ethnicity: e.target.value })}
            >
              {ETHNICITY_OPTIONS.map((eth) => (
                <option key={eth} value={eth}>
                  {eth}
                </option>
              ))}
            </select>
          </label>
          <label>
            Quê quán / Thường trú
            <input
              value={form.hometown}
              onChange={(e) => setForm({ ...form, hometown: e.target.value })}
              placeholder="Tỉnh / Thành phố quê quán"
            />
          </label>
          <label className="form-wide">
            Địa chỉ nơi ở hiện tại
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Số nhà, đường/phố, phường/xã, quận/huyện"
            />
          </label>
        </>
      )}
    </>
  );
}
