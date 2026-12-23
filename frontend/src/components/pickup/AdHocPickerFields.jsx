import { PICKER_RELATION_OPTIONS } from '../../utils/preschoolOptions';
import {
  EMPTY_ADHOC_PICKER_DRAFT,
  VERIFICATION_METHOD_OPTIONS
} from './adHocPickerValidation';

/**
 * Khối nhập & xác thực thông tin "Người đón khác" dùng chung cho màn hình Đón trả trẻ và Bảng điểm danh lớp — [P0-5].
 */
export default function AdHocPickerFields({ value = EMPTY_ADHOC_PICKER_DRAFT, onChange, compact = false }) {
  const draft = { ...EMPTY_ADHOC_PICKER_DRAFT, ...(value || {}) };
  const update = (patch) => onChange?.({ ...draft, ...patch });

  const inputStyle = {
    padding: compact ? '6px 8px' : '7px 9px',
    borderRadius: 7,
    border: '1px solid #D9CEB4',
    fontSize: compact ? 12 : 13,
    background: '#FFFDF9',
    width: '100%'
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
        <input
          placeholder="Họ tên người đón *"
          value={draft.fullName}
          onChange={(e) => update({ fullName: e.target.value })}
          style={inputStyle}
        />
        <input
          type="tel"
          placeholder="SĐT người đón (10 số) *"
          value={draft.phone}
          onChange={(e) => update({ phone: e.target.value })}
          style={inputStyle}
        />
      </div>

      <div className="adhoc-picker-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 6 }}>
        <select
          aria-label="Quan hệ với trẻ"
          value={draft.relationship || 'Người thân'}
          onChange={(e) => update({ relationship: e.target.value })}
          style={inputStyle}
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
          style={inputStyle}
        >
          {VERIFICATION_METHOD_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <input
        placeholder="Ghi chú xác thực PH * (VD: Đã gọi Mẹ bé xác nhận lúc 16:20)"
        value={draft.parentVerificationNote}
        onChange={(e) => update({ parentVerificationNote: e.target.value })}
        style={inputStyle}
      />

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
