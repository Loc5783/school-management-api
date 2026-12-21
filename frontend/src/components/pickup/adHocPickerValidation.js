export const EMPTY_ADHOC_PICKER_DRAFT = Object.freeze({
  fullName: '',
  phone: '',
  relationship: 'Người thân',
  parentVerified: false,
  parentVerificationMethod: 'phone_call',
  parentVerificationNote: ''
});

export const VERIFICATION_METHOD_OPTIONS = [
  { value: 'phone_call', label: 'Đã gọi điện thoại trực tiếp Phụ huynh' },
  { value: 'message_confirm', label: 'Phụ huynh xác nhận qua tin nhắn lớp' },
  { value: 'in_person', label: 'Phụ huynh đi cùng bàn giao tại lớp' }
];

/**
 * Kiểm tra nhanh dữ liệu "Nhập người đón khác" phía client (khớp 100% với `validateAdHocPickerInput` trên API) — [P0-5].
 * @param {object} draft
 * @returns {string} Chuỗi lỗi tiếng Việt hoặc `''` nếu hợp lệ
 */
export const validateAdHocPickerDraft = (draft = {}) => {
  const fullName = String(draft.fullName || '').trim();
  if (fullName.length < 2) {
    return 'Vui lòng nhập đầy đủ họ tên người đón khác (tối thiểu 2 ký tự).';
  }
  const compactPhone = String(draft.phone || '').trim().replace(/[\s.()-]/g, '');
  const normalizedPhone = compactPhone.startsWith('+84')
    ? `0${compactPhone.slice(3)}`
    : compactPhone.startsWith('84') && (compactPhone.length === 11 || compactPhone.length === 12)
      ? `0${compactPhone.slice(2)}`
      : compactPhone;
  if (!/^0([35789]\d{8}|2\d{8,9})$/.test(normalizedPhone)) {
    return 'Người đón khác bắt buộc có số điện thoại Việt Nam hợp lệ (10 chữ số, ví dụ 0912345678).';
  }
  if (!draft.parentVerified) {
    return 'Vui lòng tích xác nhận đã liên hệ xác thực với Phụ huynh trước khi trả trẻ.';
  }
  if (String(draft.parentVerificationNote || '').trim().length < 4) {
    return 'Vui lòng ghi ngắn gọn nội dung xác thực với Phụ huynh (ví dụ: Đã gọi Mẹ bé xác nhận).';
  }
  return '';
};
