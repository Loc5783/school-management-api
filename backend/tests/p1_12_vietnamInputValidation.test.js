'use strict';

/**
 * @fileoverview [P1-12] Kiểm thử bộ kiểm duyệt dữ liệu nhập tiếng Việt (SĐT 10 số, Họ tên >= 2 từ & chuẩn hóa CapsLock, Địa chỉ có nghĩa).
 */

const {
  validateVietnamesePersonName,
  validateVietnamesePhoneStrict,
  validateVietnameseAddress
} = require('../src/utils/vietnamInputValidators');

describe('[P1-12] Strict Vietnamese Phone, Person Name & Address Input Validation', () => {
  test('1. Chặn SĐT di động 11–12 chữ số, chấp nhận SĐT di động Việt Nam chuẩn 10 số & chuẩn hóa +84', () => {
    expect(validateVietnamesePhoneStrict('0912345678').valid).toBe(true);
    expect(validateVietnamesePhoneStrict('+84 912 345 678')).toEqual({
      valid: true,
      cleaned: '0912345678'
    });

    // Chặn 11-12 chữ số di động sai chuẩn
    expect(validateVietnamesePhoneStrict('09123456789').valid).toBe(false);
    expect(validateVietnamesePhoneStrict('084600261199').valid).toBe(false);
    expect(validateVietnamesePhoneStrict('0123456789').valid).toBe(false);

    // Trường học được phép dùng số cố định 02... khi bật allowLandlineOrHotline
    expect(validateVietnamesePhoneStrict('02437654321', { allowLandlineOrHotline: true }).valid).toBe(true);
    expect(validateVietnamesePhoneStrict('02437654321', { allowLandlineOrHotline: false }).valid).toBe(false);
  });

  test('2. Chặn tên 1 ký tự ("H"), tên vô nghĩa ("HIHI") và tự chuẩn hóa lỗi kẹt CapsLock ("ĐỘ Phùng" -> "Độ Phùng")', () => {
    expect(validateVietnamesePersonName('H').valid).toBe(false);
    expect(validateVietnamesePersonName('HIHI').valid).toBe(false);
    expect(validateVietnamesePersonName('Nguyễn HIHI').valid).toBe(false);

    const capsFixed = validateVietnamesePersonName('ĐỘ Phùng');
    expect(capsFixed.valid).toBe(true);
    expect(capsFixed.hadScreamingWord).toBe(true);
    expect(capsFixed.normalized).toBe('Độ Phùng');

    const cleanName = validateVietnamesePersonName('Nguyễn Thị Phương Thảo');
    expect(cleanName.valid).toBe(true);
    expect(cleanName.hadScreamingWord).toBe(false);
    expect(cleanName.normalized).toBe('Nguyễn Thị Phương Thảo');
  });

  test('3. Chặn địa chỉ quá ngắn hoặc vô nghĩa ("adada", "Nhìn đâ"), chấp nhận địa chỉ thực tế', () => {
    expect(validateVietnameseAddress('adada').valid).toBe(false);
    expect(validateVietnameseAddress('Nhìn đâ').valid).toBe(false);
    expect(validateVietnameseAddress('aaaa bbbb cccc').valid).toBe(false);

    const validAddr = validateVietnameseAddress('Số 18 Phạm Hùng, Nam Từ Liêm, Hà Nội');
    expect(validAddr.valid).toBe(true);
    expect(validAddr.cleaned).toBe('Số 18 Phạm Hùng, Nam Từ Liêm, Hà Nội');
  });
});
