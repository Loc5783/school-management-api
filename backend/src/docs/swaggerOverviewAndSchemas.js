'use strict';

/**
 * @fileoverview Danh mục 16 Nhóm Phân hệ API (Tags), Security Schemes (JWT + Webhook Token + Device API Key + HMAC),
 * Component Schemas dùng chung (Hikvision Webhook, Thẻ từ RFID Học sinh, SuperAdmin Purge)
 * và Cẩm nang Tích hợp HTML hiển thị ngay đầu trang Swagger UI Kindexa v3.1.
 */

const { TAG_WEBHOOK } = require('./paths/swaggerWebhookPaths');

const OPENAPI_TAGS = [
  { name: '00. Hệ thống & Từ điển Database', description: 'Kiểm tra trạng thái máy chủ, tải OpenAPI JSON & tra cứu cấu trúc 7 phân vùng Database' },
  { name: '01. Xác thực & Phiên đăng nhập (Auth)', description: 'Đăng nhập hợp nhất 1 bước (không cần mã trường), quên mật khẩu, 2FA/MFA & mật khẩu >= 10 ký tự' },
  { name: '02. Quản trị Tổng Đa Trường (SuperAdmin)', description: 'Điều hành chuỗi trường, Phân hiệu, Tách trùng TK, Dọn dữ liệu / Xóa trắng / Xóa trường & Nhật ký Kiểm toán IP' },
  { name: '03. Trường, Phân hiệu & Tài khoản (System)', description: 'Quản lý Phân hiệu, Tài khoản nội bộ, Kiểm tra trùng toàn hệ thống, Phiếu bàn giao & Đổi TK/MK hỗ trợ' },
  { name: '04. Lớp học (Classrooms)', description: 'Quản lý lớp Nhà trẻ & Mẫu giáo, phân hiệu và đội ngũ Giáo viên Chủ nhiệm / Giáo viên Phụ lớp' },
  { name: '05. Học sinh, Y tế & Nhập Excel (Students)', description: 'Hồ sơ học sinh, chuẩn hóa Dị ứng/Bệnh lý dùng chung, sổ tiêm chủng, chuyển lớp & nhập Excel' },
  { name: '06. Điểm danh & Đơn xin nghỉ học (Attendance)', description: 'Điểm danh lớp 3 cột, Trạm đọc Thẻ từ RFID Học sinh, báo cáo vắng mặt & duyệt/hủy đơn xin nghỉ học' },
  { name: '07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)', description: 'Trả trẻ an toàn (chặn trả khi chưa điểm danh), OTP người đón khác, quẹt thẻ RFID cổng & nghiệp vụ Bảo vệ' },
  { name: '08. Nhân sự, Phân công & Bảng lương (HR & Payroll)', description: 'Hồ sơ nhân sự, cảnh báo GV nghỉ, phân công lớp, đơn nghỉ phép, thiết lập lương Kế toán & bảng lương' },
  { name: '09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)', description: 'Bảng công tháng (HR xem công, cá nhân xem công của tôi), đơn bù công, ảnh mặt <= 200KB & đồng bộ Hikvision' },
  { name: '10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)', description: 'Biểu phí, phiếu học phí trừ tiền ăn nghỉ phép, thu/hoàn phí, sổ quỹ, xuất/nhập Excel & khóa kỳ kế toán' },
  { name: '11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)', description: 'Món ăn riêng của trường, thực đơn Kcal/P-L-G, khay thay thế dị ứng, kho FEFO, lưu mẫu 24h & kiểm thực 3 bước' },
  { name: '12. Mua sắm & Cơ sở vật chất (Procurement & Assets)', description: 'Danh mục tài sản (/facilities), thanh lý, nhật ký bảo trì, đề xuất mua sắm & đơn đặt hàng nhà cung cấp' },
  { name: '13. Thông báo, Tin nhắn & Phản hồi (Communication)', description: 'Thông báo realtime, Sổ chăm sóc lớp, chat 1–1 Giáo viên – Phụ huynh, góp ý & duyệt sửa hồ sơ' },
  { name: '14. Báo cáo Điều hành & Thống kê (Reports)', description: 'Dashboard tổng quan 9 vai trò, Trung tâm chỉ huy Hiệu trưởng, phiếu giao việc & kho báo cáo định kỳ' },
  { name: TAG_WEBHOOK, description: 'Cổng nhận sự kiện phần cứng Hikvision ISAPI, quẹt Thẻ từ RFID Học sinh, Khuôn mặt Nhân sự, Khóa bí mật Webhook & SSE Realtime' }
];

const OPENAPI_SECURITY_SCHEMES = {
  BearerAuth: {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'JWT Access Token nhận từ `POST /api/auth/login` (đăng nhập 1 bước cho mọi vai trò) hoặc `POST /api/multi-school/login`.'
  },
  WebhookTokenHeader: {
    type: 'apiKey',
    in: 'header',
    name: 'X-Webhook-Token',
    description: 'Khóa bí mật `Tenant.webhookSecret` của trường (khi gọi Webhook không nhúng `{token}` trên URL).'
  },
  DeviceApiKeyHeader: {
    type: 'apiKey',
    in: 'header',
    name: 'X-Device-Api-Key',
    description: 'Khóa riêng của từng đầu đọc `TimekeepingDevice` (`dev_...`), tự động định danh trường & phân hiệu.'
  },
  WebhookHmacSignature: {
    type: 'apiKey',
    in: 'header',
    name: 'X-Webhook-Signature',
    description: 'Chữ ký `sha256=<hex_hmac_sha256>` ký trên raw body bằng `Tenant.webhookSecret`.'
  }
};

const OPENAPI_SHARED_SCHEMAS = {
  ApiErrorResponse: {
    title: 'Chuẩn Phản hồi Lỗi (Error Envelope)',
    type: 'object',
    required: ['success', 'message'],
    properties: {
      success: { type: 'boolean', example: false },
      code: { type: 'string', example: 'VALIDATION_ERROR' },
      message: { type: 'string', description: 'Thông báo lỗi tiếng Việt rõ nghĩa', example: 'Dữ liệu nhập vào chưa hợp lệ.' }
    }
  },
  ApiMessageResponse: {
    title: 'Chuẩn Phản hồi Thông báo Thành công',
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      message: { type: 'string', example: 'Thao tác thành công' }
    }
  },
  ApiSuccessAny: {
    title: 'Chuẩn Phản hồi Thành công Chung (Data Envelope)',
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      message: { type: 'string', example: 'Thành công' },
      data: { type: 'object', additionalProperties: true }
    }
  },
  PaginationMeta: {
    title: 'Thông tin Phân trang Chuẩn (Pagination)',
    type: 'object',
    properties: {
      page: { type: 'integer', example: 1 },
      limit: { type: 'integer', example: 20 },
      total: { type: 'integer', example: 145 },
      totalPages: { type: 'integer', example: 8 }
    }
  },
  HikvisionWebhookEventPayload: {
    title: 'Gói tin Sự kiện Máy chấm công & Đầu đọc Thẻ từ Hikvision ISAPI',
    type: 'object',
    properties: {
      ipAddress: { type: 'string', example: '192.168.1.65' },
      dateTime: { type: 'string', format: 'date-time', description: 'Thời điểm quẹt theo múi giờ thiết bị (khuyến nghị UTC+7)', example: '2026-12-23T07:42:15+07:00' },
      eventType: { type: 'string', example: 'AccessControllerEvent' },
      eventState: { type: 'string', example: 'active' },
      macAddress: { type: 'string', example: 'bc:5e:33:11:22:33' },
      AccessControllerEvent: {
        type: 'object',
        required: ['majorEventType', 'subEventType'],
        properties: {
          deviceName: { type: 'string', example: 'Cổng Đón Trẻ Cơ sở chính' },
          majorEventType: { type: 'integer', description: '5 = Sự kiện kiểm soát vào/ra hợp lệ trên Hikvision', example: 5 },
          subEventType: {
            type: 'integer',
            description: '1 = Quẹt Thẻ từ RFID (Học sinh mầm non); 75 = Khuôn mặt (Nhân sự); 77 = Thẻ + Khuôn mặt; 38/39 = Vân tay; 104 = Mã PIN',
            example: 1
          },
          cardNo: { type: 'string', description: 'Mã thẻ từ RFID Mifare/EM (khớp `Student.attendanceCardId`)', example: 'RFID-9F3A012B' },
          employeeNoString: { type: 'string', description: 'Mã định danh trên đầu đọc (Mã học sinh `26270001` hoặc Mã nhân sự `GV001`)', example: '26270001' },
          name: { type: 'string', example: 'Bé Nguyễn Minh Khôi' },
          serialNo: { type: 'integer', description: 'Số thứ tự sự kiện tự tăng trên phần cứng (dùng chống ghi trùng Idempotency)', example: 10842 },
          currentVerifyMode: { type: 'string', example: 'card' }
        }
      }
    }
  },
  WebhookIngestResponse: {
    title: 'Kết quả Xử lý Sự kiện Webhook Chấm công / Thẻ từ RFID',
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      message: { type: 'string', example: 'Đã ghi nhận điểm danh thẻ từ học sinh thành công' },
      duplicate: { type: 'boolean', description: 'true nếu gói tin serialNo này đã xử lý trước đó', example: false },
      skippedNoise: { type: 'boolean', description: 'true nếu là gói tin heartbeat / đóng mở rơ-le cửa không phải quẹt thẻ/mặt', example: false },
      subjectType: { type: 'string', enum: ['STUDENT', 'EMPLOYEE', 'UNKNOWN'], example: 'STUDENT' },
      attendanceAction: {
        type: 'string',
        enum: ['CHECK_IN', 'CHECK_OUT', 'COOLDOWN_IGNORED', 'DUPLICATE_WITHOUT_PICKUP_IGNORED', 'PERIOD_LOCKED_IGNORED', 'KITCHEN_CLOSED_IGNORED', 'UNMAPPED'],
        description:
          'CHECK_IN = Điểm danh đến; COOLDOWN_IGNORED = Quẹt đúp trong 5 phút đầu; DUPLICATE_WITHOUT_PICKUP_IGNORED = Trẻ quẹt lại nhưng chưa có biên bản bàn giao người đón (bảo vệ an toàn trẻ); CHECK_OUT = Đã bàn giao người đón & ghi giờ về; UNMAPPED = Mã thẻ/ID lạ chờ gán trên Web.',
        example: 'CHECK_IN'
      }
    }
  },
  StudentRfidCardAssignRequest: {
    title: 'Yêu cầu Gán / Gỡ Mã Thẻ từ RFID Học sinh',
    type: 'object',
    required: ['attendanceCardId'],
    properties: {
      attendanceCardId: {
        type: 'string',
        description: 'Mã thẻ từ RFID (2–40 ký tự chữ/số/gạch ngang, tự động in hoa; truyền chuỗi rỗng `""` để gỡ thẻ khỏi học sinh)',
        example: 'RFID-9F3A012B'
      }
    }
  },
  StudentRfidKioskCheckInRequest: {
    title: 'Yêu cầu Điểm danh Học sinh qua Đầu đọc Thẻ từ RFID / Trạm Kiosk',
    type: 'object',
    required: ['identifier'],
    properties: {
      identifier: { type: 'string', description: 'Mã thẻ từ RFID (`Student.attendanceCardId`) hoặc Mã học sinh (`Student.studentCode`)', example: 'RFID-9F3A012B' },
      method: { type: 'string', enum: ['card', 'qr', 'face'], default: 'card', description: 'Khuyến nghị `card` (Thẻ từ RFID) cho học sinh mầm non', example: 'card' }
    }
  },
  SuperAdminSchoolPurgeRequest: {
    title: 'Yêu cầu Dọn dữ liệu / Xóa trắng / Xóa vĩnh viễn Trường (SuperAdmin)',
    type: 'object',
    required: ['schoolIds', 'mode', 'confirmText', 'superAdminPassword', 'reason'],
    properties: {
      schoolIds: { type: 'array', items: { type: 'string' }, example: ['674580a1b2c3d4e5f6000001'] },
      mode: {
        type: 'string',
        enum: ['CLEAN_TRANSACTIONS', 'WIPE_BLANK', 'DELETE_SCHOOL'],
        example: 'CLEAN_TRANSACTIONS'
      },
      confirmText: { type: 'string', description: 'Mã trường xác nhận (khi chọn 1 trường) hoặc `XOA TRANG` khi dọn/xóa trắng hàng loạt', example: 'TRG-DEMO-01' },
      superAdminPassword: { type: 'string', format: 'password', description: 'Mật khẩu chính chủ SuperAdmin đang đăng nhập' },
      reason: { type: 'string', minLength: 5, description: 'Lý do bắt buộc lưu vào Nhật ký Kiểm toán kèm IP & Thời gian GMT+7', example: 'Dọn dữ liệu chạy thử nghiệm trước khi bàn giao vận hành chính thức.' }
    }
  }
};

/**
 * Sinh khối HTML tổng quan & 3 cẩm nang thu gọn `<details>` ngay đầu trang Swagger UI.
 *
 * @param {Array<Object>} databaseDictionary - Từ điển 7 phân vùng DB từ `introspectAllDatabaseModels()`.
 * @param {number} totalOperations - Tổng số API endpoints đã đặc tả.
 * @returns {string}
 */
const buildDeveloperOverviewMarkdown = (databaseDictionary, totalOperations) => {
  const totalCollections = databaseDictionary.reduce((sum, z) => sum + z.collectionCount, 0);
  const zoneRows = databaseDictionary
    .map((z) => {
      const sampleModels = z.collections.slice(0, 6).map((c) => `<code>${c.modelName}</code>`).join(', ');
      const extra = z.collectionCount > 6 ? ` <em>(+${z.collectionCount - 6} bảng khác)</em>` : '';
      return `<tr><td><strong>${z.zoneTitle}</strong></td><td style="text-align:center"><span class="hn-zone-count">${z.collectionCount} bảng</span></td><td>${sampleModels}${extra}</td></tr>`;
    })
    .join('');

  return [
    '<div class="hn-overview-subtitle">Tài liệu kỹ thuật chính thức dành cho lập trình viên <strong>Backend, Frontend, Mobile &amp; Kỹ thuật Phần cứng</strong> tích hợp nền tảng SaaS <strong>Quản lý Trường Mầm non Đa Trường &amp; Đa Phân hiệu (Kindexa v3.1)</strong>.</div>',
    '<div class="hn-stat-strip">',
    `  <div class="hn-stat-chip"><span class="hn-stat-num">${OPENAPI_TAGS.length}</span> <span class="hn-stat-lbl">Phân hệ API Nghiệp vụ</span></div>`,
    `  <div class="hn-stat-chip"><span class="hn-stat-num">${totalOperations}</span> <span class="hn-stat-lbl">API Endpoints Đặc tả</span></div>`,
    `  <div class="hn-stat-chip"><span class="hn-stat-num">${totalCollections}</span> <span class="hn-stat-lbl">Bảng MongoDB (Schemas)</span></div>`,
    '  <div class="hn-stat-chip"><span class="hn-stat-num">7</span> <span class="hn-stat-lbl">Phân vùng Kiến trúc (Zones)</span></div>',
    '</div>',
    '<div class="hn-quick-links">',
    '  <a class="hn-quick-btn hn-quick-btn-primary" href="/api-docs.json" target="_blank" rel="noreferrer">⬇ Tải OpenAPI JSON (Postman / Apidog)</a>',
    '  <a class="hn-quick-btn" href="/api/docs/database" target="_blank" rel="noreferrer">🗄 Xem Từ điển Database JSON (7 Zones)</a>',
    '  <a class="hn-quick-btn" href="/api/health" target="_blank" rel="noreferrer">💚 Kiểm tra /api/health</a>',
    '</div>',
    '<details class="hn-guide-card">',
    '  <summary>🔐 1. Hướng dẫn Đăng nhập Hợp nhất 1 Bước (Không cần Mã trường) &amp; Gắn JWT gọi thử API</summary>',
    '  <div class="hn-guide-body">',
    '    <ol>',
    '      <li><strong>Đăng nhập 1 bước duy nhất:</strong> Gọi <code>POST /api/auth/login</code> chỉ với <code>{ "username": "&lt;ten-tk-hoac-email-hoac-sdt-ph&gt;", "password": "&lt;mat-khau-tu-10-ky-tu&gt;" }</code>. Tên đăng nhập, Email &amp; SĐT nhân sự đã được kiểm soát duy nhất toàn hệ thống nên hệ thống tự động nhận diện đúng Trường &amp; Vai trò mà không cần nhập <code>schoolCode</code>.</li>',
    '      <li><strong>Xác thực 2 lớp (2FA):</strong> Nếu tài khoản bật 2FA (bắt buộc với SuperAdmin), phản hồi trả <code>mfaRequired: true</code> kèm <code>mfaChallengeToken</code> → gọi tiếp <code>POST /api/auth/verify-mfa</code> (hoặc <code>/api/multi-school/verify-mfa</code>) để nhận JWT.</li>',
    '      <li>Sao chép <code>token</code> → bấm nút <strong>Authorize</strong> màu xanh lá bên dưới → dán vào ô <code>BearerAuth</code>.</li>',
    '    </ol>',
    '    <div class="hn-response-hint"><strong>Múi giờ &amp; Chuẩn phản hồi:</strong> Toàn bộ giờ điểm danh, chấm công, lưu mẫu 24h và nhật ký kiểm toán thống nhất theo <code>Asia/Ho_Chi_Minh</code> (UTC+7), định dạng hiển thị <code>DD/MM/YYYY</code>.</div>',
    '  </div>',
    '</details>',
    '<details class="hn-guide-card">',
    '  <summary>📡 2. Hướng dẫn Tích hợp Webhook Máy chấm công Hikvision &amp; Điểm danh Học sinh bằng Thẻ từ RFID</summary>',
    '  <div class="hn-guide-body">',
    '    <ul>',
    '      <li><strong>Tách biệt phương thức Học sinh vs Nhân sự:</strong> Học sinh mầm non <strong>chỉ sử dụng Thẻ từ RFID</strong> (gán mã thẻ qua <code>PUT /api/timekeeping/student-cards/{studentId}</code>, sự kiện Hikvision <code>majorEventType: 5, subEventType: 1</code>, trường <code>cardNo</code> / <code>employeeNoString</code>) — tuyệt đối không thu thập khuôn mặt trẻ. Nhân sự chấm công bằng <strong>Khuôn mặt / Vân tay</strong> (<code>subEventType: 75, 77, 38, 39</code>, ảnh nén <code>&lt;= 200KB</code> qua <code>PUT /api/timekeeping/biometric-faces/EMPLOYEE/{id}</code>); tài khoản <code>admin</code> vận hành trường không tham gia chấm công tính lương.</li>',
    '      <li><strong>Cấu hình URL Webhook trên đầu đọc Hikvision:</strong> Dán đường dẫn <code>POST /api/attendance/webhook/token/{webhookSecret}/{schoolCode}</code> vào mục <em>Alarm Server / HTTP Listening</em> (hỗ trợ cả gói <code>multipart/form-data</code> chứa <code>event_log</code> lẫn <code>application/json</code>). Nếu kết nối từ Kindexa LAN Connector hoặc Kiosk có thể xác thực qua Header <code>X-Webhook-Token</code>, <code>X-Device-Api-Key</code> hoặc chữ ký <code>X-Webhook-Signature</code>.</li>',
    '      <li><strong>Quy tắc An toàn Điểm danh &amp; Đón trả Thẻ từ Học sinh:</strong> Quẹt lần 1 = Điểm danh đến (<code>CHECK_IN</code>, sau <code>08:00</code> tính đi muộn) + tự ghi <code>StudentGateEvent</code> cổng trường. Quẹt lặp dưới 5 phút = Bỏ qua chống quẹt đúp (<code>COOLDOWN_IGNORED</code>). Quẹt lần 2 sau 5 phút <strong>chỉ ghi nhận Giờ về (<code>CHECK_OUT</code>) khi trong ngày đã có biên bản xác nhận người đón hợp lệ (<code>PickupRecord</code> confirmed)</strong>; nếu chưa bàn giao đón trả thì chỉ ghi log (<code>DUPLICATE_WITHOUT_PICKUP_IGNORED</code>) để không bao giờ báo nhầm cho phụ huynh là bé đã rời trường.</li>',
    '      <li><strong>Điểm danh Thẻ từ qua Đầu đọc USB HID (không cần máy Hikvision):</strong> Trạm Kiosk lớp gọi <code>POST /api/attendance/check-in</code> với <code>{ "identifier": "RFID-9F3A012B", "method": "card" }</code>; Cổng Bảo vệ gọi <code>POST /api/guard/qr/resolve</code> để tra cứu bé &amp; danh sách người đón.</li>',
    '    </ul>',
    '  </div>',
    '</details>',
    '<details class="hn-guide-card">',
    `  <summary>🗄️ 3. Sơ đồ 7 Phân vùng Cơ sở dữ liệu MongoDB (${totalCollections} Collections &amp; Cách ly Multi-Tenant / Multi-Campus)</summary>`,
    '  <div class="hn-guide-body">',
    '    <table class="hn-zone-table">',
    '      <thead><tr><th>Phân vùng kiến trúc (Zone)</th><th style="width:110px;text-align:center">Số bảng</th><th>Các bảng tiêu biểu</th></tr></thead>',
    `      <tbody>${zoneRows}</tbody>`,
    '    </table>',
    '    <div class="hn-tenant-alert"><strong>Cách ly dữ liệu SaaS:</strong> Mọi truy vấn nghiệp vụ đều ép buộc lọc theo <code>tenantId</code> từ JWT đã xác thực và phạm vi Phân hiệu (<code>campusScopeService</code>). Toàn bộ schema thực tế nằm ở mục <strong>Schemas (DB_*)</strong> cuối trang.</div>',
    '  </div>',
    '</details>'
  ].join('\n');
};

module.exports = {
  OPENAPI_TAGS,
  OPENAPI_SECURITY_SCHEMES,
  OPENAPI_SHARED_SCHEMAS,
  buildDeveloperOverviewMarkdown
};
