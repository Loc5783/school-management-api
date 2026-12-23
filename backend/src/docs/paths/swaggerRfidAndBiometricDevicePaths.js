'use strict';

/**
 * @fileoverview Đặc tả OpenAPI 3.0.3 cho nghiệp vụ Gán & Điểm danh Thẻ từ RFID Học sinh,
 * Chấm công Khuôn mặt Nhân sự (nén ảnh <= 200KB), Quét mạng LAN đa dải và Cầu nối LAN Connector Hikvision.
 */

const {
  jsonContent,
  standardErrorResponses,
  pathParam,
  queryParam,
  op
} = require('./swaggerHelpers');
const { TAG_WEBHOOK } = require('./swaggerWebhookPaths');

const TAG_ATTENDANCE = '06. Điểm danh & Đơn xin nghỉ học (Attendance)';
const TAG_PICKUP_GUARD = '07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)';
const TAG_TIMEKEEPING = '09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)';

const deviceIdParam = pathParam('id', 'ObjectId của máy chấm công (`TimekeepingDevice._id`)');
const subjectTypeParam = pathParam('subjectType', 'Loại đối tượng sinh trắc học (`EMPLOYEE` cho Nhân sự; học sinh dùng thẻ từ RFID)', 'EMPLOYEE');
const subjectIdParam = pathParam('subjectId', 'ObjectId của Nhân sự (`Employee._id` / `User._id`)');

const swaggerRfidAndBiometricDevicePaths = {
  // 1. Gán / Đổi / Gỡ Thẻ từ RFID Học sinh & Điểm danh Thẻ từ đa kênh
  '/api/timekeeping/student-cards/{studentId}': {
    put: {
      tags: [TAG_WEBHOOK, TAG_ATTENDANCE],
      summary: 'Gán, đổi hoặc gỡ Mã Thẻ từ RFID (`attendanceCardId`) cho Học sinh mầm non',
      description:
        '**Chính sách bảo vệ dữ liệu trẻ em của Kindexa**: Học sinh mầm non **KHÔNG** sử dụng nhận diện khuôn mặt mà sử dụng **Thẻ từ RFID / Mifare (`attendanceCardId`)** để quẹt tại đầu đọc cổng trường, máy Hikvision hoặc trạm Kiosk USB HID.\n\n' +
        '- Tự động lọc ký tự điều khiển từ đầu đọc thẻ USB, chuyển in hoa chuẩn (`/^[A-Z0-9_:-]{2,40}$/`).\n' +
        '- Kiểm tra chống trùng thẻ trong toàn trường (`tenantId`): trả `409 DUPLICATE_STUDENT_CARD` kèm tên học sinh đang giữ thẻ nếu bị trùng.\n' +
        '- Truyền `attendanceCardId: ""` (chuỗi rỗng) để gỡ thẻ cũ khỏi hồ sơ học sinh khi báo mất thẻ.',
      parameters: [pathParam('studentId', 'ObjectId hồ sơ Học sinh (`Student._id`)')],
      requestBody: {
        required: true,
        content: jsonContent({ $ref: '#/components/schemas/StudentRfidCardAssignRequest' })
      },
      responses: {
        200: {
          description: 'Đã cập nhật hoặc gỡ mã thẻ từ RFID cho học sinh',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              message: { type: 'string', example: 'Đã gán thẻ từ "RFID-9F3A012B" cho học sinh Nguyễn Minh Khôi!' },
              data: {
                type: 'object',
                properties: {
                  studentId: { type: 'string', example: '674580a1b2c3d4e5f6000088' },
                  studentCode: { type: 'string', example: '26270001' },
                  fullName: { type: 'string', example: 'Nguyễn Minh Khôi' },
                  className: { type: 'string', example: 'LP1A' },
                  attendanceCardId: { type: 'string', example: 'RFID-9F3A012B' }
                }
              }
            }
          })
        },
        400: standardErrorResponses[400],
        403: standardErrorResponses[403],
        404: standardErrorResponses[404],
        409: standardErrorResponses[409],
        422: standardErrorResponses[422]
      }
    }
  },

  '/api/attendance/check-in': {
    post: {
      tags: [TAG_ATTENDANCE, TAG_WEBHOOK],
      summary: 'Điểm danh Học sinh tức thời bằng Đầu đọc Thẻ từ RFID USB / Trạm Kiosk (`method: "card"`)',
      description:
        'Dùng cho máy tính bảng / PC đặt tại sảnh lớp hoặc cổng trường gắn đầu đọc thẻ từ RFID USB HID.\n\n' +
        '- Tra cứu học sinh đang theo học (`status: "enrolled"`) theo `Student.attendanceCardId` hoặc `Student.studentCode` trong phạm vi `tenantId`.\n' +
        '- Tự động tính `present` hoặc `late` theo mốc `standardCheckInTime + lateGraceMinutes` của trường (mặc định `08:00` GMT+7).\n' +
        '- Tự động gửi thông báo đến ứng dụng Phụ huynh và bắn cảnh báo đồng bộ suất ăn sang Bếp (`chef`) nếu lớp đã Báo Bếp buổi sáng.\n' +
        '- Chặn ghi đè (`409`) nếu Kỳ kế toán tháng đã khóa hoặc Sổ suất ăn Bếp của phân hiệu đã chốt cuối ngày.',
      requestBody: {
        required: true,
        content: jsonContent({ $ref: '#/components/schemas/StudentRfidKioskCheckInRequest' })
      },
      responses: {
        200: {
          description: 'Đã ghi nhận điểm danh thẻ từ thành công (hoặc báo `alreadyCheckedIn: true` nếu bé đã quẹt trước đó trong ngày)',
          content: jsonContent({
            type: 'object',
            properties: {
              message: { type: 'string', example: 'Điểm danh tự động thành công' },
              alreadyCheckedIn: { type: 'boolean', example: false },
              data: { $ref: '#/components/schemas/DB_StudentAttendance' }
            }
          })
        },
        400: standardErrorResponses[400],
        403: standardErrorResponses[403],
        404: standardErrorResponses[404],
        409: standardErrorResponses[409]
      }
    }
  },

  '/api/guard/qr/resolve': {
    post: op({
      tag: TAG_PICKUP_GUARD,
      summary: 'Tra cứu nhanh Học sinh & Danh sách Người đón hợp lệ tại Cổng Bảo vệ bằng Mã Thẻ từ RFID hoặc Mã Học sinh',
      description:
        'Bảo vệ quẹt Thẻ từ RFID của học sinh (`attendanceCardId` / `studentCode`) trên đầu đọc tại cổng trường để hiển thị ngay hồ sơ bé, lớp học, trạng thái điểm danh sáng và danh sách người thân được phép đón (SĐT đã che bảo mật 4 số cuối).',
      bodySchema: {
        type: 'object',
        required: ['code'],
        properties: {
          code: { type: 'string', description: 'Mã thẻ từ RFID (`RFID-9F3A012B`) hoặc Mã học sinh (`26270001`)', example: 'RFID-9F3A012B' }
        }
      }
    })
  },

  // 2. Ảnh Khuôn mặt Sinh trắc học Nhân sự (Nén <= 200KB chuẩn Hikvision ISAPI)
  '/api/timekeeping/biometric-faces/{subjectType}/{subjectId}': {
    put: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Tải lên / Chụp Camera Ảnh khuôn mặt chấm công Nhân sự (chuẩn nén <= 200KB cho đầu đọc Hikvision)',
      description:
        'Lưu ảnh chân dung chấm công của Nhân sự (`subjectType = EMPLOYEE`, tỉ lệ 3:4, dung lượng `<= 200KB` JPEG Base64 để tương thích 100% bộ nhớ FDLib trên thiết bị Hikvision DS-K1T320/341/343). Không áp dụng chụp khuôn mặt cho Học sinh.',
      params: [subjectTypeParam, subjectIdParam],
      bodySchema: {
        type: 'object',
        required: ['imageBase64'],
        properties: {
          imageBase64: { type: 'string', description: 'Chuỗi Data URL JPEG (`data:image/jpeg;base64,...`) đã nén <= 200KB', example: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD...' },
          source: { type: 'string', enum: ['UPLOAD', 'CAMERA', 'DEVICE_PULL'], default: 'CAMERA', example: 'CAMERA' }
        }
      }
    }),
    delete: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Xóa ảnh khuôn mặt chấm công của Nhân sự khỏi hệ thống',
      params: [subjectTypeParam, subjectIdParam]
    })
  },
  '/api/timekeeping/biometric-faces/{subjectType}/{subjectId}/push': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Đẩy tức thời hồ sơ & ảnh khuôn mặt (<= 200KB) của 1 Nhân sự xuống toàn bộ máy chấm công Hikvision thuộc Phân hiệu',
      params: [subjectTypeParam, subjectIdParam],
      bodySchema: {
        type: 'object',
        properties: {
          deviceId: { type: 'string', description: 'Tùy chọn chỉ đẩy xuống 1 máy cụ thể; bỏ trống để đẩy xuống mọi máy của phân hiệu' }
        }
      },
      bodyRequired: false
    })
  },

  // 3. Quét LAN Đa dải, Đồng bộ 2 chiều Hikvision ISAPI & Cầu nối LAN Connector
  '/api/timekeeping/devices/discover-lan': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Quét tự động máy chấm công Hikvision trong mạng LAN (Hỗ trợ chỉ định dải mạng khác Subnet / VLAN)',
      description: 'Dò cổng ISAPI (80/443/8000) trong dải mạng nội bộ hoặc dải `subnetPrefix` tùy chọn (VD `192.168.10`) khi máy chủ và máy chấm công nằm khác VLAN.',
      bodySchema: {
        type: 'object',
        properties: {
          subnetPrefix: { type: 'string', description: '3 octet đầu của dải mạng cần quét (VD: `192.168.1` hoặc `10.0.20`)', example: '192.168.1' },
          probeUsername: { type: 'string', example: 'admin' },
          probePassword: { type: 'string', format: 'password', example: 'Hik@2026' }
        }
      },
      bodyRequired: false
    })
  },
  '/api/timekeeping/connector-grant': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Cấp vé xác thực ngắn hạn (Connector Grant Token) cho phần mềm Kindexa LAN Connector kết nối từ Cloud xuống mạng LAN trường',
      bodyRequired: false
    })
  },
  '/api/timekeeping/devices/connector-enrich-scan': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Làm giàu thông tin danh sách máy Hikvision do Kindexa LAN Connector quét được từ mạng nội bộ',
      bodySchema: { type: 'object', properties: { devices: { type: 'array', items: { type: 'object' } } } }
    })
  },
  '/api/timekeeping/devices/sync-all': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Đồng bộ thông minh (Delta Push) danh sách Nhân sự, Ảnh khuôn mặt & Mã Thẻ từ Học sinh xuống toàn bộ máy Hikvision',
      bodySchema: {
        type: 'object',
        properties: {
          campus: { type: 'string', example: 'Cơ sở chính' },
          fastDelta: { type: 'boolean', default: true },
          forceFullSync: { type: 'boolean', default: false }
        }
      },
      bodyRequired: false
    })
  },
  '/api/timekeeping/devices/pull-all': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Kéo nhanh hồ sơ người dùng, ảnh khuôn mặt & lịch sử quẹt thẻ/mặt từ tất cả máy Hikvision về phần mềm',
      bodySchema: {
        type: 'object',
        properties: {
          overwriteExistingFaces: { type: 'boolean', default: false },
          includeEvents: { type: 'boolean', default: true }
        }
      },
      bodyRequired: false
    })
  },
  '/api/timekeeping/devices/quick-bidirectional-sync': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Đồng bộ 2 chiều chỉ với 1 chạm (Vừa kéo lượt chấm công/điểm danh offline về Web, vừa đẩy hồ sơ mới xuống máy)',
      bodyRequired: false
    })
  },
  '/api/timekeeping/devices/{id}/test-connection': {
    post: op({ tag: TAG_TIMEKEEPING, summary: 'Kiểm tra kết nối Digest Auth ISAPI & thông tin Firmware của máy chấm công', params: [deviceIdParam], bodyRequired: false })
  },
  '/api/timekeeping/devices/{id}/check-capacity': {
    post: op({ tag: TAG_TIMEKEEPING, summary: 'Kiểm tra dung lượng bộ nhớ (số slot User, Khuôn mặt, Thẻ từ tối đa & đã dùng) trên máy Hikvision', params: [deviceIdParam], bodyRequired: false })
  },
  '/api/timekeeping/devices/{id}/import-to-web': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Nhập danh sách người dùng đã lưu sẵn trong máy chấm công Hikvision vào danh sách Nhân sự trên Web',
      params: [deviceIdParam],
      bodySchema: {
        type: 'object',
        properties: {
          externalPersonIds: { type: 'array', items: { type: 'string' } },
          importAll: { type: 'boolean', default: false },
          overwriteFace: { type: 'boolean', default: true }
        }
      }
    })
  },
  '/api/timekeeping/devices/{id}/prune-inactive': {
    post: op({ tag: TAG_TIMEKEEPING, summary: 'Dọn dẹp hồ sơ nhân sự đã nghỉ việc / học sinh đã thôi học khỏi bộ nhớ 500-slot của máy chấm công', params: [deviceIdParam], bodyRequired: false })
  },
  '/api/timekeeping/devices/{id}/unlock-door': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Mở khóa chốt cửa từ xa qua giao thức Hikvision ISAPI (`doorNo: 1..8`)',
      params: [deviceIdParam],
      bodySchema: { type: 'object', properties: { doorNo: { type: 'integer', minimum: 1, maximum: 8, example: 1 } } },
      bodyRequired: false
    })
  },
  '/api/timekeeping/devices/{id}/configure-webhook': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Tự động nạp URL HTTP Listening Webhook của trường xuống máy chấm công Hikvision qua ISAPI',
      params: [deviceIdParam],
      bodyRequired: false
    })
  },
  '/api/timekeeping/devices/{id}/unlock-serial': {
    post: op({ tag: TAG_TIMEKEEPING, summary: 'Gỡ khóa Serial thiết bị khi điều chuyển phần cứng sang phân hiệu/trường khác (Dành cho Kỹ thuật viên)', params: [deviceIdParam], bodyRequired: false })
  },
  '/api/timekeeping/devices/{id}/sync': {
    post: op({ tag: TAG_TIMEKEEPING, summary: 'Chạy đồng bộ 2 chiều cho riêng 1 máy chấm công cụ thể', params: [deviceIdParam], bodyRequired: false })
  },
  '/api/timekeeping/devices/{id}/connector-prepare': {
    post: op({ tag: TAG_TIMEKEEPING, summary: 'Chuẩn bị gói dữ liệu đồng bộ cho Kindexa LAN Connector thực thi dưới mạng nội bộ', params: [deviceIdParam], bodyRequired: false })
  },
  '/api/timekeeping/devices/{id}/connector-ingest-pull': {
    post: op({ tag: TAG_TIMEKEEPING, summary: 'Nhận kết quả kéo hồ sơ & sự kiện chấm công từ Kindexa LAN Connector đẩy lên Cloud', params: [deviceIdParam], bodySchema: { type: 'object', additionalProperties: true } })
  },
  '/api/timekeeping/devices/{id}/connector-complete-push': {
    post: op({ tag: TAG_TIMEKEEPING, summary: 'Xác nhận hoàn tất tiến trình đẩy hồ sơ/khuôn mặt/thẻ từ từ Kindexa LAN Connector', params: [deviceIdParam], bodySchema: { type: 'object', additionalProperties: true } })
  },
  '/api/timekeeping/devices/{id}/person-mappings': {
    get: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Danh sách bảng ánh xạ ID trên máy chấm công (`externalPersonId`) với Nhân sự / Học sinh trên Web',
      params: [deviceIdParam, queryParam('subjectType', 'Lọc theo `EMPLOYEE` hoặc `STUDENT`')]
    }),
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Tạo/Cập nhật ánh xạ ID trên máy chấm công với Học sinh hoặc Nhân sự (Tự động hồi tố các sự kiện UNMAPPED cũ)',
      params: [deviceIdParam],
      bodySchema: {
        type: 'object',
        required: ['externalPersonId', 'subjectType', 'subjectId'],
        properties: {
          externalPersonId: { type: 'string', description: 'Mã thẻ hoặc ID người dùng trên đầu đọc', example: 'RFID-9F3A012B' },
          subjectType: { type: 'string', enum: ['STUDENT', 'EMPLOYEE'], example: 'STUDENT' },
          subjectId: { type: 'string', example: '674580a1b2c3d4e5f6000088' },
          metadata: { type: 'object', properties: { displayName: { type: 'string' }, note: { type: 'string' } } }
        }
      }
    })
  },
  '/api/timekeeping/devices/{id}/person-mappings/{mappingId}': {
    delete: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Xóa bản ghi ánh xạ định danh trên máy chấm công',
      params: [deviceIdParam, pathParam('mappingId', 'ObjectId của bản ghi ánh xạ (`AttendanceDevicePersonMapping._id`)')]
    })
  },
  '/api/timekeeping/devices/{id}/sync-logs': {
    get: op({ tag: TAG_TIMEKEEPING, summary: 'Xem 50 nhật ký đồng bộ gần nhất của thiết bị (`DeviceSyncLog`)', params: [deviceIdParam] })
  }
};

module.exports = { swaggerRfidAndBiometricDevicePaths };
