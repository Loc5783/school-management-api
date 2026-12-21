'use strict';

/**
 * @fileoverview [P1-10] Kiểm thử bộ định dạng thời gian chuẩn `Asia/Ho_Chi_Minh` (UTC+7),
 * đảm bảo ngay cả khi thiết bị chạy ở múi giờ `UTC`, giờ hiển thị vẫn giữ nguyên giờ Việt Nam (không bị lệch 7 tiếng).
 */

const {
  VIETNAM_TIMEZONE,
  formatVietnamDate,
  formatVietnamClock,
  formatVietnamDateTime,
  formatVietnamShortDateTime
} = require('../src/utils/vietnamTimeFormatter');

describe('[P1-10] Device-Timezone-Independent Asia/Ho_Chi_Minh Formatting', () => {
  const prevTz = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = 'UTC';
  });

  afterAll(() => {
    process.env.TZ = prevTz;
  });

  test('1. Thời điểm 08:58:00Z (tức 15:58 giờ Việt Nam) luôn hiển thị 15:58 dù trình duyệt/hệ điều hành đặt UTC', () => {
    expect(VIETNAM_TIMEZONE).toBe('Asia/Ho_Chi_Minh');
    const utcIso = '2026-12-21T08:58:00.000Z';

    expect(formatVietnamClock(utcIso)).toBe('15:58');
    expect(formatVietnamDateTime(utcIso)).toBe('15:58 21/12/2026');
    expect(formatVietnamShortDateTime(utcIso)).toBe('15:58 21/12');
    expect(formatVietnamDate(utcIso)).toBe('21/12/2026');
  });

  test('2. Thời điểm sang ngày mới ở Việt Nam (17:30:00Z ngày 20/12 = 00:30 ngày 21/12 giờ VN) không bị tụt về ngày 20/12', () => {
    const crossMidnightIso = '2026-12-20T17:30:00.000Z';
    expect(formatVietnamClock(crossMidnightIso)).toBe('00:30');
    expect(formatVietnamDate(crossMidnightIso)).toBe('21/12/2026');
    expect(formatVietnamDateTime(crossMidnightIso)).toBe('00:30 21/12/2026');
  });
});
