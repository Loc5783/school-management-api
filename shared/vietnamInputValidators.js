/* eslint-disable no-undef */
(function initVietnamInputValidators(root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.VietnamInputValidators = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function buildValidators() {
  'use strict';

  /**
   * @fileoverview [P1-12] Bộ chuẩn hóa & kiểm duyệt dữ liệu nhập tiếng Việt dùng chung cho Backend, Frontend & Nhập Excel:
   * 1. Số điện thoại Việt Nam: Di động chuẩn 10 số (`03/05/07/08/09`), tùy chọn cố định `02...` (10-11 số) hoặc tổng đài `1800/1900` cho trường học. Chặn triệt để SĐT di động 11-12 số sai chuẩn.
   * 2. Họ và tên người: Bắt buộc tối thiểu 2 từ (>= 4 ký tự chữ cái), chặn ký tự đơn ("H"), từ vô nghĩa ("HIHI", "TEST", "ADADA") và tự động chuẩn hóa lỗi kẹt CapsLock đầu từ ("ĐỘ Phùng" -> "Độ Phùng").
   * 3. Địa chỉ liên hệ: Khi có nhập phải >= 10 ký tự, tối thiểu 2 từ có nghĩa, chặn chuỗi gõ bừa ("adada", "Nhìn đâ", "asdfgh").
   */

  const GIBBERISH_NAME_TOKENS = new Set([
    'hihi', 'haha', 'hehe', 'hoho', 'huhu', 'test', 'testing',
    'adada', 'asdf', 'qwerty', 'abcd', 'abc', 'xyz', 'none', 'null', 'undefined'
  ]);

  const ALLOWED_UPPER_ABBREVIATIONS = new Set([
    'PH', 'GV', 'HS', 'NV', 'HT', 'KT', 'BV', 'BGH', 'CS', 'TP', 'GS', 'TS', 'THS', 'BS'
  ]);

  const GIBBERISH_ADDRESS_PATTERNS = [
    /^([a-zA-ZÀ-ỹ]{1,3})\1{1,}[a-zA-ZÀ-ỹ]*$/i,
    /^(asdf|qwer|zxcv|hjkl|adada|nhin\s*da|abc|xyz|test)/i
  ];

  const stripBasicAccents = (s = '') =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLowerCase();

  /**
   * Kiểm tra một từ có bị viết IN HOA nhiều ký tự do kẹt phím Shift/CapsLock không (VD: "ĐỘ" trong "ĐỘ Phùng").
   * Bỏ qua từ viết tắt chuẩn (`PH`, `GV`, `BGH`...) hoặc phần chú thích trong ngoặc đơn.
   * @param {string} rawName
   * @returns {boolean}
   */
  function hasScreamingPersonNameWord(rawName = '') {
    const withoutParens = String(rawName || '').replace(/\([^)]*\)/g, ' ').trim().replace(/\s+/g, ' ');
    if (!withoutParens) return false;
    const words = withoutParens.split(' ');
    return words.some((word) => {
      const letters = (word.match(/\p{L}/gu) || []).join('');
      if (letters.length < 2) return false;
      if (ALLOWED_UPPER_ABBREVIATIONS.has(letters)) return false;
      return letters === letters.toLocaleUpperCase('vi-VN') && letters !== letters.toLocaleLowerCase('vi-VN');
    });
  }

  /**
   * Chuẩn hóa viết hoa chữ cái đầu từng từ cho Họ tên tiếng Việt (biến "ĐỘ Phùng" -> "Độ Phùng", "nguyễn văn a" -> "Nguyễn Văn A").
   * @param {string} rawName
   * @returns {string}
   */
  function normalizeVietnamesePersonName(rawName = '') {
    const cleaned = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!cleaned) return '';
    let insideParens = false;
    return cleaned
      .split(' ')
      .map((token) => {
        if (!token) return '';
        if (token.startsWith('(')) insideParens = true;
        if (insideParens) {
          if (token.endsWith(')')) insideParens = false;
          return token;
        }
        const lettersOnly = (token.match(/\p{L}/gu) || []).join('');
        if (ALLOWED_UPPER_ABBREVIATIONS.has(lettersOnly)) return token;
        const chars = Array.from(token);
        const firstLetterIdx = chars.findIndex((ch) => /\p{L}/u.test(ch));
        if (firstLetterIdx === -1) return token;
        const lower = chars.map((ch) => ch.toLocaleLowerCase('vi-VN'));
        lower[firstLetterIdx] = lower[firstLetterIdx].toLocaleUpperCase('vi-VN');
        return lower.join('');
      })
      .join(' ');
  }

  /**
   * Kiểm duyệt Họ và tên người Việt Nam (Học sinh, Phụ huynh, Nhân sự, Người đại diện, Admin trường).
   * @param {string} rawName
   * @param {{ required?: boolean, fieldLabel?: string }} [options]
   * @returns {{ valid: boolean, normalized: string, hadScreamingWord: boolean, message?: string }}
   */
  function validateVietnamesePersonName(rawName = '', options = {}) {
    const { required = true, fieldLabel = 'Họ và tên' } = options;
    const trimmed = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!trimmed) {
      return required
        ? { valid: false, normalized: '', hadScreamingWord: false, message: `${fieldLabel} không được để trống` }
        : { valid: true, normalized: '', hadScreamingWord: false };
    }
    if (trimmed.length > 120) {
      return {
        valid: false,
        normalized: trimmed,
        hadScreamingWord: false,
        message: `${fieldLabel} vượt quá độ dài tối đa 120 ký tự`
      };
    }
    if (/[=+<>{}[\]\\^~|@#$%*;]/.test(trimmed)) {
      return {
        valid: false,
        normalized: trimmed,
        hadScreamingWord: false,
        message: `${fieldLabel} chứa ký tự đặc biệt không hợp lệ`
      };
    }

    const words = trimmed.split(' ').filter(Boolean);
    const letterCount = (trimmed.match(/\p{L}/gu) || []).length;
    if (trimmed.length < 4 || words.length < 2 || letterCount < 3) {
      return {
        valid: false,
        normalized: trimmed,
        hadScreamingWord: false,
        message: `${fieldLabel} phải gồm tối thiểu 2 từ (Họ và Tên, ít nhất 4 ký tự, VD: "Nguyễn Minh An")`
      };
    }

    for (const w of words) {
      const bare = stripBasicAccents(w).replace(/[^a-z0-9]/g, '');
      if (!bare) continue;
      if (GIBBERISH_NAME_TOKENS.has(bare) || /^([a-z])\1{2,}$/.test(bare)) {
        return {
          valid: false,
          normalized: trimmed,
          hadScreamingWord: false,
          message: `${fieldLabel} có chứa từ không hợp lệ hoặc gõ thử nghiệm ("${w}")`
        };
      }
    }

    const hadScreamingWord = hasScreamingPersonNameWord(trimmed);
    const normalized = normalizeVietnamesePersonName(trimmed);
    return { valid: true, normalized, hadScreamingWord };
  }

  /**
   * Kiểm duyệt Số điện thoại Việt Nam chuẩn 10 số di động (03/05/07/08/09) — chặn SĐT di động 11-12 số.
   * @param {string} rawPhone
   * @param {{ required?: boolean, allowLandlineOrHotline?: boolean, fieldLabel?: string }} [options]
   * @returns {{ valid: boolean, cleaned: string, message?: string }}
   */
  function validateVietnamesePhoneStrict(rawPhone = '', options = {}) {
    const {
      required = false,
      allowLandlineOrHotline = false,
      fieldLabel = 'Số điện thoại'
    } = options;
    const trimmed = String(rawPhone || '').trim();
    if (!trimmed) {
      return required
        ? { valid: false, cleaned: '', message: `Vui lòng nhập ${fieldLabel}` }
        : { valid: true, cleaned: '' };
    }

    let compact = trimmed.replace(/[\s.\-()]/g, '');
    if (compact.startsWith('+84')) {
      compact = `0${compact.slice(3)}`;
    } else if (/^84[235789]\d{8,9}$/.test(compact)) {
      compact = `0${compact.slice(2)}`;
    }

    if (!/^\d+$/.test(compact)) {
      return {
        valid: false,
        cleaned: trimmed,
        message: `${fieldLabel} chỉ được chứa chữ số hợp lệ (VD: 0912345678)`
      };
    }

    const isMobile10 = /^0[35789]\d{8}$/.test(compact);
    if (isMobile10) {
      return { valid: true, cleaned: compact };
    }

    if (allowLandlineOrHotline) {
      const isLandline = /^02\d{8,9}$/.test(compact);
      const isHotline = /^(1800|1900)\d{4,6}$/.test(compact);
      if (isLandline || isHotline) {
        return { valid: true, cleaned: compact };
      }
    }

    return {
      valid: false,
      cleaned: trimmed,
      message: allowLandlineOrHotline
        ? `${fieldLabel} không hợp lệ (nhập SĐT di động Việt Nam đủ 10 số đầu 03/05/07/08/09, máy bàn 02... hoặc tổng đài 1800/1900)`
        : `${fieldLabel} không hợp lệ (SĐT di động Việt Nam phải gồm đúng 10 chữ số, bắt đầu bằng 03, 05, 07, 08 hoặc 09)`
    };
  }

  /**
   * Kiểm duyệt Địa chỉ liên hệ có nghĩa (chặn chuỗi quá ngắn hoặc vô nghĩa như "adada", "Nhìn đâ").
   * @param {string} rawAddress
   * @param {{ required?: boolean, fieldLabel?: string, maxLength?: number }} [options]
   * @returns {{ valid: boolean, cleaned: string, message?: string }}
   */
  function validateVietnameseAddress(rawAddress = '', options = {}) {
    const {
      required = false,
      fieldLabel = 'Địa chỉ',
      maxLength = 500
    } = options;
    const trimmed = String(rawAddress || '').trim().replace(/\s+/g, ' ');
    if (!trimmed) {
      return required
        ? { valid: false, cleaned: '', message: `Vui lòng nhập ${fieldLabel}` }
        : { valid: true, cleaned: '' };
    }
    if (trimmed.length > maxLength) {
      return {
        valid: false,
        cleaned: trimmed,
        message: `${fieldLabel} vượt quá ${maxLength} ký tự`
      };
    }

    const words = trimmed.split(/[\s,/;-]+/).filter(Boolean);
    const letterCount = (trimmed.match(/\p{L}/gu) || []).length;
    const asciiNorm = stripBasicAccents(trimmed);

    if (trimmed.length < 10 || words.length < 2 || letterCount < 5) {
      return {
        valid: false,
        cleaned: trimmed,
        message: `${fieldLabel} quá ngắn hoặc chưa rõ ràng (cần tối thiểu 10 ký tự gồm số nhà/đường/phường/quận/tỉnh)`
      };
    }

    if (
      GIBBERISH_ADDRESS_PATTERNS.some((re) => re.test(asciiNorm)) ||
      words.every((w) => /^([a-zA-Z])\1{2,}$/.test(stripBasicAccents(w)))
    ) {
      return {
        valid: false,
        cleaned: trimmed,
        message: `${fieldLabel} có nội dung không hợp lệ ("${trimmed}"), vui lòng nhập địa chỉ thực tế`
      };
    }

    return { valid: true, cleaned: trimmed };
  }

  return {
    hasScreamingPersonNameWord,
    normalizeVietnamesePersonName,
    validateVietnamesePersonName,
    validateVietnamesePhoneStrict,
    validateVietnameseAddress
  };
});
