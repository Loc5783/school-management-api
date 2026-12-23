'use strict';

/**
 * @fileoverview Đặc tả OpenAPI 3.0.3 đầy đủ cho toàn bộ cổng Webhook Máy chấm công Hikvision ISAPI,
 * Điểm danh Học sinh bằng Thẻ từ RFID (`subEventType: 1`), Chấm công Khuôn mặt Nhân sự (`subEventType: 75`),
 * Luồng SSE Realtime, Xoay vòng Khóa bí mật Webhook và Nhật ký gói tin phần cứng.
 */

const {
  jsonContent,
  hikvisionWebhookContent,
  standardErrorResponses,
  pathParam,
  queryParam,
  paginationQueryParams,
  op
} = require('./swaggerHelpers');

const TAG_WEBHOOK = '15. Webhook Máy chấm công & Thẻ từ RFID Học sinh (Webhooks & RFID)';

const WEBHOOK_SECURITY_TOKEN_OR_HEADER = [
  { WebhookTokenHeader: [] },
  { DeviceApiKeyHeader: [] },
  { WebhookHmacSignature: [] },
  { BearerAuth: [] }
];

const HIKVISION_WEBHOOK_EXAMPLES = {
  studentRfidCardTap: {
    summary: '1. Học sinh quẹt Thẻ từ RFID tại cổng / đầu đọc Hikvision (subEventType = 1)',
    description:
      'Học sinh mầm non KHÔNG dùng khuôn mặt mà quẹt Thẻ từ RFID (`cardNo` hoặc `employeeNoString` khớp `Student.attendanceCardId` / `studentCode`). ' +
      'Lần quẹt 1 ghi nhận `CHECK_IN` (`present` trước 08:00, `late` sau 08:00) + đồng bộ `StudentGateEvent`. ' +
      'Quẹt lại dưới 5 phút bị bỏ qua (`COOLDOWN_IGNORED`). Quẹt lần 2 sau 5 phút chỉ ghi `CHECK_OUT` khi đã có `PickupRecord` xác nhận đón trẻ hợp lệ trong ngày.',
    value: {
      ipAddress: '192.168.1.65',
      dateTime: '2026-12-23T07:42:15+07:00',
      eventType: 'AccessControllerEvent',
      eventState: 'active',
      macAddress: 'bc:5e:33:11:22:33',
      AccessControllerEvent: {
        deviceName: 'Cổng Đón Trẻ Cơ sở chính',
        majorEventType: 5,
        subEventType: 1,
        cardNo: 'RFID-9F3A012B',
        employeeNoString: '26270001',
        name: 'Bé Nguyễn Minh Khôi',
        serialNo: 10842,
        currentVerifyMode: 'card'
      }
    }
  },
  staffBiometricFaceScan: {
    summary: '2. Nhân sự / Giáo viên chấm công Khuôn mặt trên máy Hikvision (subEventType = 75)',
    description:
      'Nhân sự chấm công bằng Khuôn mặt (`subEventType: 75` hoặc `77`) hoặc Vân tay (`38`/`39`). ' +
      'Hệ thống tự động đối chiếu `employeeNoString` với `Employee.employeeCode` / `AttendanceDevicePersonMapping`, tính công theo `StaffShift` (hỗ trợ cả ca trực đêm Bảo vệ) và cập nhật `MonthlyTimesheet`.',
    value: {
      ipAddress: '192.168.1.65',
      dateTime: '2026-12-23T07:15:04+07:00',
      eventType: 'AccessControllerEvent',
      eventState: 'active',
      AccessControllerEvent: {
        deviceName: 'Máy Chấm Công Sảnh Giáo Viên',
        majorEventType: 5,
        subEventType: 75,
        employeeNoString: 'GV001',
        name: 'Cô Hà Thu Huệ',
        serialNo: 10843,
        currentVerifyMode: 'face'
      }
    }
  }
};

/**
 * Sinh operation nhận gói tin POST từ đầu đọc Hikvision / bộ đẩy sự kiện phần cứng.
 *
 * @param {string} summary - Tiêu đề ngắn.
 * @param {string} description - Giải thích chi tiết cơ chế xác thực & xử lý.
 * @param {Array<Object>} [params] - Danh sách path/query params.
 * @param {boolean} [tokenInUrl=false] - Đường dẫn đã nhúng `{token}` trên URL hay chưa.
 * @returns {Object}
 */
const buildWebhookPostOp = (summary, description, params = [], tokenInUrl = false) => ({
  tags: [TAG_WEBHOOK],
  summary,
  description,
  security: tokenInUrl ? [] : WEBHOOK_SECURITY_TOKEN_OR_HEADER,
  ...(params.length ? { parameters: params } : {}),
  requestBody: {
    required: true,
    content: hikvisionWebhookContent(
      { $ref: '#/components/schemas/HikvisionWebhookEventPayload' },
      HIKVISION_WEBHOOK_EXAMPLES
    )
  },
  responses: {
    200: {
      description:
        'Đã xác thực & xử lý gói tin thành công (hoặc ghi nhận an toàn lỗi nội bộ với HTTP 200 để máy chấm công Hikvision không bị kẹt hàng đợi retry).',
      content: jsonContent({ $ref: '#/components/schemas/WebhookIngestResponse' })
    },
    401: standardErrorResponses[401],
    403: standardErrorResponses[403]
  }
});

/**
 * Sinh operation GET kiểm tra thông mạch (Health Ping) cho đầu đọc Hikvision.
 *
 * @param {string} summary - Tiêu đề endpoint ping.
 * @param {Array<Object>} [params] - Path params tùy chọn.
 * @returns {Object}
 */
const buildWebhookPingOp = (summary, params = []) => ({
  tags: [TAG_WEBHOOK],
  summary,
  description:
    'Endpoint kiểm tra thông mạch HTTP Listening từ máy chấm công hoặc kỹ thuật viên mạng (không yêu cầu khóa bí mật vì không nhận dữ liệu ghi).',
  security: [],
  ...(params.length ? { parameters: params } : {}),
  responses: {
    200: {
      description: 'Cổng Webhook đang trực tuyến sẵn sàng nhận sự kiện',
      content: jsonContent({
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          status: { type: 'string', example: 'READY' },
          schoolCode: { type: 'string', nullable: true, example: 'FPT' },
          timezone: { type: 'string', example: 'Asia/Ho_Chi_Minh' },
          message: { type: 'string', example: 'Cổng Webhook chấm công & điểm danh thẻ từ Kindexa đang hoạt động.' }
        }
      })
    }
  }
});

const schoolCodeParam = pathParam('schoolCode', 'Mã định danh trường học (VD: `FPT`, `HOANANG-A`)', 'FPT');
const urlTokenParam = pathParam(
  'token',
  'Khóa bí mật `Tenant.webhookSecret` của trường (xem hoặc xoay vòng tại `POST /api/timekeeping/devices/webhook-secret/rotate`)',
  '9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a109876543210'
);

const swaggerWebhookPaths = {
  // 1. Cổng chính khuyến nghị cho máy Hikvision (HTTP Listening URL có nhúng token + schoolCode)
  '/api/attendance/webhook/token/{token}/{schoolCode}': {
    post: buildWebhookPostOp(
      '[KHUYẾN NGHỊ] Nhận sự kiện Hikvision ISAPI qua URL nhúng Khóa bí mật (Thẻ từ RFID Học sinh & Khuôn mặt Nhân sự)',
      'Đường dẫn chuẩn để dán trực tiếp vào mục **Network → Advanced → Alarm Server / HTTP Listening** trên đầu đọc Hikvision (vì giao diện firmware Hikvision không hỗ trợ nhập custom HTTP Header).\n\n' +
        '- **Xác thực Fail-Closed**: Đối chiếu `{token}` khớp `Tenant.webhookSecret` của trường `{schoolCode}` bằng `crypto.timingSafeEqual`.\n' +
        '- **Phân luồng tự động**: Nếu mã `cardNo` / `employeeNoString` khớp `Student.attendanceCardId` hoặc `Student.studentCode` → Điểm danh / Đón trả Học sinh; nếu khớp `Employee.employeeCode` → Chấm công Nhân sự.',
      [urlTokenParam, schoolCodeParam],
      true
    )
  },
  '/api/attendance/webhook/{schoolCode}': {
    get: buildWebhookPingOp('Kiểm tra thông mạch cổng Webhook theo Mã trường', [schoolCodeParam]),
    post: buildWebhookPostOp(
      'Nhận sự kiện Webhook theo Mã trường (Xác thực qua Header X-Webhook-Token / X-Device-Api-Key / HMAC)',
      'Dành cho LAN Connector, phần mềm cầu nối hoặc thiết bị hỗ trợ gắn HTTP Header `X-Webhook-Token`, `X-Device-Api-Key` hoặc chữ ký `X-Webhook-Signature: sha256=<hmac>`.',
      [schoolCodeParam],
      false
    )
  },
  '/api/attendance/webhook': {
    get: buildWebhookPingOp('Kiểm tra thông mạch cổng Webhook gốc (/api/attendance/webhook)'),
    post: buildWebhookPostOp(
      'Nhận sự kiện Webhook qua Device API Key (Tự động suy luận trường từ khóa thiết bị đã đăng ký)',
      'Thiết bị gửi `X-Device-Api-Key: dev_...` (hoặc `Authorization: Bearer dev_...`); hệ thống tự động tra `TimekeepingDevice.apiKeyHash` và cô lập dữ liệu đúng `tenantId`.',
      [],
      false
    )
  },
  '/api/attendance/webhook/logs': {
    get: op({
      tag: TAG_WEBHOOK,
      summary: 'Tra cứu nhật ký gói tin thô Webhook đã đẩy về trường (Phục vụ đối soát & gỡ lỗi phần cứng)',
      description: 'Chỉ dành cho `admin`, `principal`, `hr` của trường đang đăng nhập. Lọc theo ngày, mã thiết bị và trạng thái ánh xạ.',
      params: [
        ...paginationQueryParams,
        queryParam('processingStatus', 'Lọc trạng thái xử lý (`PROCESSED`, `UNMAPPED`, `NOISE_SKIPPED`, `ERROR`)', 'string', 'PROCESSED'),
        queryParam('deviceCode', 'Lọc theo mã máy chấm công', 'string', 'HIK-CONG-01')
      ]
    })
  },
  '/api/attendance/webhook/logs/{id}': {
    get: op({
      tag: TAG_WEBHOOK,
      summary: 'Xem chi tiết Payload gốc & kết quả phân tích của 1 gói tin Webhook',
      params: [pathParam('id', 'ID bản ghi nhật ký Webhook (`TimekeepingWebhookLog._id`)')]
    })
  },

  // 2. Nhánh tương thích /api/timekeeping/webhook* & /api/timekeeping/device-events
  '/api/timekeeping/webhook': {
    get: buildWebhookPingOp('Kiểm tra thông mạch cổng /api/timekeeping/webhook'),
    post: buildWebhookPostOp(
      'Nhận sự kiện chấm công / thẻ từ qua cổng /api/timekeeping/webhook (Xác thực Device API Key)',
      'Bí danh tương thích ngược với `/api/attendance/webhook`, dùng chung bộ lọc bảo mật `webhookTestAuth` và xử lý cả Học sinh & Nhân sự.'
    )
  },
  '/api/timekeeping/webhook/{schoolCode}': {
    get: buildWebhookPingOp('Kiểm tra thông mạch cổng /api/timekeeping/webhook/{schoolCode}', [schoolCodeParam]),
    post: buildWebhookPostOp(
      'Nhận sự kiện chấm công / thẻ từ theo Mã trường (/api/timekeeping/webhook/{schoolCode})',
      'Yêu cầu Header `X-Webhook-Token`, `X-Device-Api-Key` hoặc chữ ký HMAC hợp lệ.',
      [schoolCodeParam]
    )
  },
  '/api/timekeeping/webhook/token/{token}/{schoolCode}': {
    post: buildWebhookPostOp(
      'Nhận sự kiện Hikvision qua URL nhúng Khóa bí mật (/api/timekeeping/webhook/token/{token}/{schoolCode})',
      'Tương đương 100% với `POST /api/attendance/webhook/token/{token}/{schoolCode}`.',
      [urlTokenParam, schoolCodeParam],
      true
    )
  },
  '/api/timekeeping/device-events': {
    post: {
      tags: [TAG_WEBHOOK],
      summary: 'Đẩy sự kiện chuẩn hóa JSON từ Thiết bị / Trạm Kiosk Phần cứng (Xác thực X-Device-Api-Key)',
      description:
        'API chuẩn REST JSON cho thiết bị hoặc trạm đọc thẻ từ/khuôn mặt đẩy sự kiện đã chuẩn hóa (`externalEventId`, `externalPersonId`, `occurredAt`, `source: CARD | FACE | DEVICE`). Tự động chống trùng lặp (Idempotent) theo `deviceId + externalEventId`.',
      security: [{ DeviceApiKeyHeader: [] }, { BearerAuth: [] }],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['externalEventId', 'externalPersonId', 'occurredAt'],
          properties: {
            deviceId: { type: 'string', description: 'Mã thiết bị đăng ký trong trường', example: 'HIK-CONG-01' },
            externalEventId: { type: 'string', description: 'Mã sự kiện duy nhất trên đầu đọc để chống ghi trùng', example: 'HIK-HIK-CONG-01-10842' },
            externalPersonId: { type: 'string', description: 'Mã thẻ từ RFID Học sinh (`RFID-9F3A012B`), mã HS (`26270001`) hoặc mã Nhân sự (`GV001`)', example: 'RFID-9F3A012B' },
            occurredAt: { type: 'string', format: 'date-time', example: '2026-12-23T07:42:15+07:00' },
            eventType: { type: 'string', enum: ['PUNCH', 'CHECK_IN', 'CHECK_OUT'], default: 'PUNCH', example: 'PUNCH' },
            source: { type: 'string', enum: ['CARD', 'FACE', 'DEVICE'], default: 'CARD', example: 'CARD' },
            rawPayload: { type: 'object', additionalProperties: true, example: { cardNo: 'RFID-9F3A012B' } }
          }
        })
      },
      responses: {
        200: { description: 'Sự kiện trùng lặp đã được ghi nhận trước đó (Idempotent)', content: jsonContent({ $ref: '#/components/schemas/WebhookIngestResponse' }) },
        201: { description: 'Đã ghi nhận sự kiện chấm công / điểm danh mới', content: jsonContent({ $ref: '#/components/schemas/WebhookIngestResponse' }) },
        401: standardErrorResponses[401],
        403: standardErrorResponses[403]
      }
    }
  },

  // 3. Nhánh đường dẫn chuyên biệt /api/webhooks/timekeeping/* (tương thích firmware & reverse-proxy)
  '/api/webhooks/timekeeping': {
    get: buildWebhookPingOp('Kiểm tra trạng thái nhánh /api/webhooks/timekeeping'),
    post: buildWebhookPostOp('Nhận gói tin Webhook tại /api/webhooks/timekeeping (Xác thực Header / Device API Key)', 'Hỗ trợ cả JSON & Multipart ISAPI.')
  },
  '/api/webhooks/timekeeping/ping': {
    get: buildWebhookPingOp('Health-check nhẹ /api/webhooks/timekeeping/ping cho công cụ giám sát mạng')
  },
  '/api/webhooks/timekeeping/hikvision': {
    get: buildWebhookPingOp('Kiểm tra thông mạch đường dẫn Hikvision mặc định'),
    post: buildWebhookPostOp('Nhận sự kiện Hikvision ISAPI (Xác thực qua Device API Key)', 'Tự động tra trường từ `X-Device-Api-Key`.')
  },
  '/api/webhooks/timekeeping/hikvision/{schoolCode}': {
    get: buildWebhookPingOp('Kiểm tra thông mạch đường dẫn Hikvision theo Mã trường', [schoolCodeParam]),
    post: buildWebhookPostOp('Nhận sự kiện Hikvision ISAPI theo Mã trường (Xác thực Header Token / HMAC)', 'Yêu cầu `X-Webhook-Token` hoặc `X-Device-Api-Key`.', [schoolCodeParam])
  },
  '/api/webhooks/timekeeping/token/{token}/hikvision': {
    post: buildWebhookPostOp('Nhận sự kiện Hikvision qua URL Token (kèm X-School-Code hoặc Device Key)', 'Xác thực `{token}` trên URL.', [urlTokenParam], true)
  },
  '/api/webhooks/timekeeping/token/{token}/hikvision/{schoolCode}': {
    post: buildWebhookPostOp(
      'Nhận sự kiện Hikvision ISAPI qua URL Token & Mã trường (/api/webhooks/timekeeping/token/{token}/hikvision/{schoolCode})',
      'Bí danh đầy đủ cho firmware Hikvision cấu hình theo mẫu `/api/webhooks/timekeeping/token/<SECRET>/hikvision/<SCHOOL_CODE>`.',
      [urlTokenParam, schoolCodeParam],
      true
    )
  },
  '/api/webhooks/timekeeping/{schoolCode}': {
    get: buildWebhookPingOp('Kiểm tra thông mạch /api/webhooks/timekeeping/{schoolCode}', [schoolCodeParam]),
    post: buildWebhookPostOp('Nhận sự kiện Webhook theo Mã trường tại /api/webhooks/timekeeping/{schoolCode}', 'Yêu cầu Header xác thực hợp lệ.', [schoolCodeParam])
  },
  '/api/webhooks/timekeeping/logs': {
    get: op({
      tag: TAG_WEBHOOK,
      summary: 'Danh sách nhật ký gói tin Webhook (nhánh /api/webhooks/timekeeping/logs)',
      params: paginationQueryParams
    })
  },
  '/api/webhooks/timekeeping/logs/{id}': {
    get: op({
      tag: TAG_WEBHOOK,
      summary: 'Chi tiết gói tin Webhook theo ID (nhánh /api/webhooks/timekeeping/logs/{id})',
      params: [pathParam('id', 'ID bản ghi nhật ký Webhook')]
    })
  },

  // 4. Quản trị Khóa bí mật Webhook, Bắn thử gói tin Giả lập & Luồng SSE Trực tiếp
  '/api/timekeeping/devices/webhook-secret/rotate': {
    post: op({
      tag: TAG_WEBHOOK,
      summary: 'Xoay vòng (Tạo mới) Khóa bí mật Webhook (`Tenant.webhookSecret`) toàn trường',
      description: 'Chỉ `admin` hoặc `principal` thuộc Cơ sở chính được phép xoay vòng khóa khi nghi ngờ lộ URL. Ghi vết vào `AuditLog` và trả về `fullWebhookUrl` mới.',
      resDesc: 'Đã sinh khóa bí mật Webhook mới (48 ký tự hex)'
    })
  },
  '/api/timekeeping/devices/simulate-webhook': {
    post: op({
      tag: TAG_WEBHOOK,
      summary: 'Giả lập bắn gói tin quẹt Thẻ từ Học sinh / Khuôn mặt Nhân sự trên giao diện Quản trị Thiết bị',
      description: 'Cho phép Admin trường kiểm thử trọn vẹn luồng nhận diện & điểm danh ngay trên Web mà chưa cần đứng trước đầu đọc vật lý.',
      bodySchema: {
        type: 'object',
        required: ['externalPersonId'],
        properties: {
          externalPersonId: { type: 'string', description: 'Mã thẻ từ RFID (`RFID-9F3A012B`), mã Học sinh (`26270001`) hoặc mã Nhân sự (`GV001`)', example: 'RFID-9F3A012B' },
          personName: { type: 'string', example: 'Bé Nguyễn Minh Khôi' },
          verifyMode: { type: 'string', enum: ['card', 'face', 'fp'], default: 'card', example: 'card' },
          deviceCode: { type: 'string', example: 'SIMULATOR-SCHOOL-UI' },
          occurredAt: { type: 'string', format: 'date-time', example: '2026-12-23T07:45:00+07:00' }
        }
      }
    })
  },
  '/api/timekeeping/live-stream': {
    get: {
      tags: [TAG_WEBHOOK],
      summary: 'Luồng Server-Sent Events (SSE) đẩy thông báo thời gian thực khi có quẹt Thẻ từ / Khuôn mặt mới',
      description: 'Kết nối `text/event-stream` giữ sống để giao diện Điểm danh lớp, Trực cổng Bảo vệ và Quản trị Máy chấm công tự động cập nhật tức thì khi có sự kiện Webhook.',
      parameters: [queryParam('token', 'JWT Access Token (dùng khi `EventSource` trình duyệt không gắn được custom header)', 'string')],
      responses: {
        200: {
          description: 'Luồng sự kiện SSE thời gian thực (`text/event-stream`)',
          content: { 'text/event-stream': { schema: { type: 'string', example: 'event: attendance_punch\ndata: {"subjectType":"STUDENT","attendanceAction":"CHECK_IN"}\n\n' } } }
        },
        401: standardErrorResponses[401]
      }
    }
  }
};

module.exports = {
  TAG_WEBHOOK,
  swaggerWebhookPaths
};
