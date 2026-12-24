import { useState } from 'react';
import { PICKER_RELATION_OPTIONS } from '../../utils/preschoolOptions';
import {
  EMPTY_ADHOC_PICKER_DRAFT,
  VERIFICATION_METHOD_OPTIONS
} from './adHocPickerValidation';

const isValidVnPhoneDraft = (rawPhone = '') => {
  const compact = String(rawPhone || '').trim().replace(/[\s.()-]/g, '');
  if (!compact) return false;
  const normalized = compact.startsWith('+84')
    ? `0${compact.slice(3)}`
    : compact.startsWith('84') && (compact.length === 11 || compact.length === 12)
      ? `0${compact.slice(2)}`
      : compact;
  return /^0([35789]\d{8}|2\d{8,9})$/.test(normalized);
};

/**
 * Khối nhập & xác thực thông tin "Người đón khác" dùng chung cho màn hình Đón trả trẻ và Bảng điểm danh lớp — [P0-5, BUG-16].
 * Hỗ trợ kiểm tra trực tiếp ngay khi rời ô (onBlur) hoặc đang nhập để giáo viên nhận biết thiếu sót tức thì.
 */
export default function AdHocPickerFields({ value = EMPTY_ADHOC_PICKER_DRAFT, onChange, compact = false }) {
  const draft = { ...EMPTY_ADHOC_PICKER_DRAFT, ...(value || {}) };
  const [touched, setTouched] = useState({ fullName: false, phone: false, note: false });
  const update = (patch) => onChange?.({ ...draft, ...patch });

  const trimmedName = String(draft.fullName || '').trim();
  const trimmedPhone = String(draft.phone || '').trim();
  const trimmedNote = String(draft.parentVerificationNote || '').trim();

  const nameError =
    touched.fullName && trimmedName.length < 2
      ? 'Nhập họ tên người đón (tối thiểu 2 ký tự)'
      : '';
  const phoneError =
    (touched.phone || trimmedPhone.length >= 10) && !isValidVnPhoneDraft(trimmedPhone)
      ? 'Nhập số điện thoại Việt Nam hợp lệ (10 chữ số, VD: 0912345678)'
      : '';
  const noteError =
    touched.note && trimmedNote.length < 4
      ? 'Ghi rõ nội dung xác nhận với Phụ huynh (tối thiểu 4 ký tự)'
      : '';

  const buildInputStyle = (hasErr) => ({
    padding: compact ? '6px 8px' : '7px 9px',
    borderRadius: 7,
    border: `1px solid ${hasErr ? '#DC2626' : '#D9CEB4'}`,
    fontSize: compact ? 12 : 13,
    background: hasErr ? '#FEF2F2' : '#FFFDF9',
    width: '100%'
  });

  const errTextStyle = {
    display: 'block',
    marginTop: 2,
    fontSize: 11,
    fontWeight: 700,
    color: '#B91C1C'
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
        padding: compact ? '8px 9px' : '10px 11px',
        borderRadius: 9,
        background: '#FFFBEB',
        border: '1px solid #FCD34D'
      }}
    >
      <div className="adhoc-picker-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 6 }}>
        <div>
          <input
            placeholder="Họ tên người đón *"
            value={draft.fullName}
            onChange={(e) => update({ fullName: e.target.value })}
            onBlur={() => setTouched((prev) => ({ ...prev, fullName: true }))}
            aria-invalid={Boolean(nameError)}
            style={buildInputStyle(Boolean(nameError))}
          />
          {nameError && <small style={errTextStyle}>{nameError}</small>}
        </div>
        <div>
          <input
            type="tel"
            placeholder="SĐT người đón (10 số) *"
            value={draft.phone}
            onChange={(e) => update({ phone: e.target.value })}
            onBlur={() => setTouched((prev) => ({ ...prev, phone: true }))}
            aria-invalid={Boolean(phoneError)}
            style={buildInputStyle(Boolean(phoneError))}
          />
          {phoneError && <small style={errTextStyle}>{phoneError}</small>}
        </div>
      </div>

      <div className="adhoc-picker-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 6 }}>
        <select
          aria-label="Quan hệ với trẻ"
          value={draft.relationship || 'Người thân'}
          onChange={(e) => update({ relationship: e.target.value })}
          style={buildInputStyle(false)}
        >
          {PICKER_RELATION_OPTIONS.map((rel) => (
            <option key={rel} value={rel}>
              {rel}
            </option>
          ))}
        </select>

        <select
          aria-label="Hình thức xác thực với Phụ huynh"
          value={draft.parentVerificationMethod || 'phone_call'}
          onChange={(e) => update({ parentVerificationMethod: e.target.value })}
          style={buildInputStyle(false)}
        >
          {VERIFICATION_METHOD_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <input
          placeholder="Ghi chú xác thực PH * (VD: Đã gọi Mẹ bé xác nhận lúc 16:20)"
          value={draft.parentVerificationNote}
          onChange={(e) => update({ parentVerificationNote: e.target.value })}
          onBlur={() => setTouched((prev) => ({ ...prev, note: true }))}
          aria-invalid={Boolean(noteError)}
          style={buildInputStyle(Boolean(noteError))}
        />
        {noteError && <small style={errTextStyle}>{noteError}</small>}
      </div>

      <label
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 6,
          fontSize: compact ? 11.5 : 12.5,
          fontWeight: 700,
          color: '#92400E',
          cursor: 'pointer',
          lineHeight: 1.35
        }}
      >
        <input
          type="checkbox"
          checked={Boolean(draft.parentVerified)}
          onChange={(e) => update({ parentVerified: e.target.checked })}
          style={{ marginTop: 2 }}
        />
        <span>Tôi đã xác thực đồng ý trực tiếp từ Phụ huynh (lưu vào Nhật ký kiểm toán)</span>
      </label>
    </div>
  );
}
