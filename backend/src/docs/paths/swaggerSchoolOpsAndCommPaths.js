'use strict';

/**
 * @fileoverview Đặc tả OpenAPI 3.0.3 cho các API bổ sung thuộc Lớp học, Học sinh,
 * Đón trả trẻ 1 chạm (chặn trả trẻ chưa điểm danh, OTP người đón khác), Trực cổng Bảo vệ,
 * Mua sắm & Cơ sở vật chất (`/facilities`), Tin nhắn – Thông báo và Báo cáo Hiệu trưởng.
 */

const {
  pathParam,
  queryParam,
  paginationQueryParams,
  op
} = require('./swaggerHelpers');

const TAG_CLASSROOM = '04. Lớp học (Classrooms)';
const TAG_STUDENT = '05. Học sinh, Y tế & Nhập Excel (Students)';
const TAG_PICKUP_GUARD = '07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)';
const TAG_PROCUREMENT = '12. Mua sắm & Cơ sở vật chất (Procurement & Assets)';
const TAG_COMM = '13. Thông báo, Tin nhắn & Phản hồi (Communication)';
const TAG_REPORTS = '14. Báo cáo Điều hành & Thống kê (Reports)';

const idParam = pathParam('id', 'ObjectId của bản ghi');

const swaggerSchoolOpsAndCommPaths = {
  // 04 & 05. Lớp học & Biểu mẫu Excel Học sinh
  '/api/classrooms/{id}/homeroom-teacher': {
    patch: op({
      tag: TAG_CLASSROOM,
      summary: 'Chỉ định hoặc thay đổi nhanh Giáo viên Chủ nhiệm chính của Lớp học (Ghi nhật ký rõ lớp nào, đổi từ ai sang ai)',
      params: [idParam],
      bodySchema: { type: 'object', properties: { homeroomTeacherId: { type: 'string', nullable: true } } }
    })
  },
  '/api/students/import-template': {
    get: op({
      tag: TAG_STUDENT,
      summary: 'Tải biểu mẫu Excel chuẩn (.xlsx) nhập danh sách Học sinh, Y tế, Dị ứng & Mã Thẻ từ RFID',
      excelDesc: 'Biểu mẫu Excel nhập hồ sơ học sinh chuẩn Kindexa'
    })
  },

  // 07. Đón trả trẻ an toàn (P0-5: Chờ đón chỉ tính trẻ đã có mặt; chặn trả trẻ khi chưa điểm danh; OTP người đón khác)
  '/api/pickups/today': {
    get: op({
      tag: TAG_PICKUP_GUARD,
      summary: 'Bảng điều hành Đón trả trẻ hôm nay (Số "Chờ đón" chỉ tính trẻ đã có mặt & chưa về; khóa trả trẻ với bé chưa điểm danh sáng)',
      params: [queryParam('classroomId', 'Lọc theo lớp học'), queryParam('date', 'Ngày (YYYY-MM-DD)', 'string', '2026-12-23')]
    })
  },
  '/api/pickups/records': {
    get: op({
      tag: TAG_PICKUP_GUARD,
      summary: 'Lịch sử biên bản bàn giao trả trẻ (Ai đón, quan hệ, SĐT, phương thức xác thực & giáo viên bàn giao)',
      params: [...paginationQueryParams, queryParam('date', 'Ngày đón trả (YYYY-MM-DD)')]
    })
  },
  '/api/pickups/students-search': {
    get: op({
      tag: TAG_PICKUP_GUARD,
      summary: 'Tìm nhanh học sinh tại bàn trực đón trả theo Họ tên, Mã học sinh hoặc Mã Thẻ từ RFID (`attendanceCardId`)',
      params: [queryParam('q', 'Từ khóa tên, mã HS hoặc mã thẻ từ RFID', 'string', 'RFID-9F3A012B')]
    })
  },
  '/api/pickups/pickup-otp': {
    post: op({
      tag: TAG_PICKUP_GUARD,
      summary: 'Khởi tạo mã xác thực OTP gửi tới Phụ huynh khi có "Người đón khác" chưa nằm trong danh sách đăng ký sẵn',
      description: 'Bắt buộc ghi nhận đầy đủ Họ tên người đón, Số điện thoại Việt Nam hợp lệ, mối quan hệ và xác thực với Phụ huynh trước khi cho phép bàn giao trẻ.',
      bodySchema: {
        type: 'object',
        required: ['studentId', 'pickerName', 'pickerPhone', 'relationship'],
        properties: {
          studentId: { type: 'string' },
          pickerName: { type: 'string', example: 'Nguyễn Văn Bác' },
          pickerPhone: { type: 'string', example: '0912345678' },
          relationship: { type: 'string', example: 'Bác ruột' }
        }
      },
      resStatus: 201
    })
  },
  '/api/pickups/pickup-otp/{id}/verify': {
    post: op({
      tag: TAG_PICKUP_GUARD,
      summary: 'Xác minh mã OTP Phụ huynh cung cấp để hoàn tất bàn giao trẻ cho Người đón khác & ghi Nhật ký an toàn',
      params: [pathParam('id', 'ObjectId yêu cầu thách thức OTP (`PickupOtpChallenge._id`)')],
      bodySchema: { type: 'object', required: ['otpCode'], properties: { otpCode: { type: 'string', example: '638291' } } }
    })
  },

  // 07B. Nghiệp vụ Trực cổng Bảo vệ (Guard Operations)
  '/api/guard/status': {
    get: op({ tag: TAG_PICKUP_GUARD, summary: 'Trạng thái ca trực cổng hiện tại, chế độ khẩn cấp & số lượng khách đang ở trong trường' })
  },
  '/api/guard/students': {
    get: op({
      tag: TAG_PICKUP_GUARD,
      summary: 'Tra cứu học sinh tại Cổng Bảo vệ theo Tên, Mã HS hoặc quẹt Mã Thẻ từ RFID (`attendanceCardId`)',
      params: [queryParam('q', 'Tên bé, mã học sinh hoặc mã thẻ từ RFID'), queryParam('page', 'Trang', 'integer', 1)]
    })
  },
  '/api/guard/incidents/{id}': {
    patch: op({
      tag: TAG_PICKUP_GUARD,
      summary: 'Cập nhật tiến độ xử lý hoặc đóng biên bản Sự cố an ninh cổng trường',
      params: [idParam],
      bodySchema: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['in_progress', 'handed_over', 'closed'] }, resolutionNote: { type: 'string' } } }
    })
  },
  '/api/guard/incidents/{id}/acknowledge': {
    patch: op({ tag: TAG_PICKUP_GUARD, summary: 'Ban Giám hiệu xác nhận đã tiếp nhận cảnh báo Sự cố nghiêm trọng / khẩn cấp từ Cổng Bảo vệ', params: [idParam] })
  },
  '/api/guard/incidents/{id}/management-instruction': {
    patch: op({
      tag: TAG_PICKUP_GUARD,
      summary: 'Ban Giám hiệu gửi chỉ đạo xử lý trực tiếp vào hồ sơ Sự cố an ninh',
      params: [idParam],
      bodySchema: { type: 'object', required: ['note'], properties: { note: { type: 'string', example: 'Phối hợp y tế trường kiểm tra ngay và báo phụ huynh.' } } }
    })
  },
  '/api/guard/receivers': {
    get: op({ tag: TAG_PICKUP_GUARD, summary: 'Danh sách nhân viên Bảo vệ / Quản lý hợp lệ cùng Phân hiệu để nhận bàn giao ca trực cổng' })
  },
  '/api/guard/handovers/{id}/accept': {
    patch: op({ tag: TAG_PICKUP_GUARD, summary: 'Người nhận ca ký xác nhận tiếp nhận Bàn giao ca trực cổng', params: [idParam] })
  },
  '/api/guard/deliveries/expected-orders': {
    get: op({ tag: TAG_PICKUP_GUARD, summary: 'Danh sách đơn giao hàng vật tư / thực phẩm dự kiến đến cổng trường hôm nay để Bảo vệ đối chiếu' })
  },
  '/api/guard/deliveries/{id}/check-out': {
    patch: op({ tag: TAG_PICKUP_GUARD, summary: 'Ghi nhận xe giao hàng nhà cung cấp đã rời khỏi cổng trường', params: [idParam] })
  },
  '/api/guard/emergency-mode/{id}/resolve': {
    patch: op({
      tag: TAG_PICKUP_GUARD,
      summary: 'Giải tỏa Chế độ Khẩn cấp cổng trường sau khi tình huống an toàn & ghi biên bản kết thúc',
      params: [idParam],
      bodySchema: { type: 'object', properties: { resolutionNote: { type: 'string' } } }
    })
  },
  '/api/guard/reports': {
    get: op({ tag: TAG_PICKUP_GUARD, summary: 'Báo cáo tổng hợp lưu lượng học sinh qua cổng, khách ra vào, giao hàng & sự cố an ninh', params: [queryParam('date', 'Ngày báo cáo (YYYY-MM-DD)')] })
  },

  // 12. Mua sắm & Cơ sở vật chất (Giao diện Web sử dụng route /facilities tránh xung đột thư mục tĩnh /assets)
  '/api/procurement/items': {
    get: op({ tag: TAG_PROCUREMENT, summary: 'Danh mục mặt hàng vật tư, học cụ & trang thiết bị mầm non', params: paginationQueryParams }),
    post: op({ tag: TAG_PROCUREMENT, summary: 'Thêm mặt hàng vật tư chuẩn vào danh mục mua sắm của trường', bodySchema: { type: 'object', required: ['name', 'unit'], properties: { name: { type: 'string' }, unit: { type: 'string' }, estimatedPrice: { type: 'number' } } }, resStatus: 201 })
  },
  '/api/procurement/items/{id}': {
    put: op({ tag: TAG_PROCUREMENT, summary: 'Cập nhật thông tin mặt hàng vật tư', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } }),
    delete: op({ tag: TAG_PROCUREMENT, summary: 'Xóa mặt hàng vật tư khỏi danh mục', params: [idParam] })
  },
  '/api/procurement/suppliers': {
    get: op({ tag: TAG_PROCUREMENT, summary: 'Danh sách Nhà cung cấp thiết bị, đồ chơi & học cụ mầm non' })
  },
  '/api/procurement/orders/{id}/status': {
    put: op({ tag: TAG_PROCUREMENT, summary: 'Cập nhật trạng thái Đơn đặt hàng mua sắm (`ordered`, `received`, `cancelled`)', params: [idParam], bodySchema: { type: 'object', required: ['status'], properties: { status: { type: 'string' } } } })
  },
  '/api/procurement/orders/{id}/details': {
    put: op({ tag: TAG_PROCUREMENT, summary: 'Cập nhật chi tiết số lượng thực nhận & đơn giá hóa đơn của Đơn đặt hàng', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } })
  },
  '/api/procurement/assets/{id}': {
    put: op({ tag: TAG_PROCUREMENT, summary: 'Cập nhật thông tin Tài sản / Cơ sở vật chất trường học', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } }),
    delete: op({ tag: TAG_PROCUREMENT, summary: 'Xóa bản ghi tài sản nhập nhầm chưa phát sinh khấu hao/bảo trì', params: [idParam] })
  },
  '/api/procurement/assets/{id}/liquidate': {
    post: op({
      tag: TAG_PROCUREMENT,
      summary: 'Thanh lý Tài sản / Cơ sở vật chất hư hỏng kèm biên bản & lý do thanh lý',
      params: [idParam],
      bodySchema: { type: 'object', required: ['reason'], properties: { reason: { type: 'string' }, liquidationValue: { type: 'number', example: 0 } } }
    })
  },

  // 13. Thông báo, Chat 1-1 Giáo viên – Phụ huynh, Góp ý & Duyệt sửa hồ sơ trẻ
  '/api/notifications/{id}/read': {
    patch: op({ tag: TAG_COMM, summary: 'Đánh dấu đã đọc 1 thông báo (Alias PATCH chuẩn REST)', params: [idParam] })
  },
  '/api/chat/unread': {
    get: op({ tag: TAG_COMM, summary: 'Đếm tổng số hội thoại / tin nhắn chưa đọc để hiển thị huy hiệu trên thanh điều hướng' })
  },
  '/api/chat/conversations/{id}': {
    get: op({ tag: TAG_COMM, summary: 'Xem thông tin chi tiết cuộc hội thoại 1–1 giữa Giáo viên và Phụ huynh', params: [idParam] })
  },
  '/api/chat/conversations/{id}/messages/{messageId}': {
    patch: op({
      tag: TAG_COMM,
      summary: 'Chỉnh sửa nội dung tin nhắn vừa gửi của chính người dùng',
      params: [idParam, pathParam('messageId', 'ObjectId tin nhắn')],
      bodySchema: { type: 'object', required: ['content'], properties: { content: { type: 'string' } } }
    }),
    delete: op({
      tag: TAG_COMM,
      summary: 'Thu hồi tin nhắn trong cuộc hội thoại',
      params: [idParam, pathParam('messageId', 'ObjectId tin nhắn')]
    })
  },
  '/api/chat/conversations/{id}/read': {
    patch: op({ tag: TAG_COMM, summary: 'Đánh dấu đã đọc toàn bộ tin nhắn trong cuộc hội thoại', params: [idParam] })
  },
  '/api/chat/conversations/{id}/archive': {
    patch: op({ tag: TAG_COMM, summary: 'Lưu trữ gọn cuộc hội thoại cũ', params: [idParam] })
  },
  '/api/class-communication/classroom-targets': {
    get: op({ tag: TAG_COMM, summary: 'Danh sách các lớp học trong phạm vi quyền của người dùng để gửi Thông báo lớp / Sổ chăm sóc' })
  },
  '/api/parent-feedback/{id}/respond': {
    put: op({
      tag: TAG_COMM,
      summary: 'Nhà trường phản hồi chính thức ý kiến đóng góp của Phụ huynh (PUT)',
      params: [idParam],
      bodySchema: { type: 'object', required: ['response'], properties: { response: { type: 'string' }, status: { type: 'string', example: 'resolved' } } }
    })
  },
  '/api/student-profile-change-requests/{id}/review': {
    put: op({
      tag: TAG_COMM,
      summary: 'Phê duyệt hoặc từ chối yêu cầu Phụ huynh xin cập nhật thông tin hồ sơ / người đón của trẻ (PUT)',
      params: [idParam],
      bodySchema: { type: 'object', required: ['decision'], properties: { decision: { type: 'string', enum: ['approved', 'rejected'] }, reviewNote: { type: 'string' } } }
    })
  },

  // 14. Báo cáo Điều hành & Trung tâm Chỉ huy Hiệu trưởng
  '/api/reports/publish/{id}': {
    put: op({ tag: TAG_REPORTS, summary: 'Phát hành / Công bố báo cáo định kỳ đã lập cho Ban Giám hiệu', params: [idParam], bodyRequired: false })
  },
  '/api/reports/{id}': {
    get: op({ tag: TAG_REPORTS, summary: 'Xem chi tiết số liệu của 1 báo cáo lưu trữ theo ID', params: [idParam] })
  },
  '/api/reports/principal-decisions': {
    get: op({ tag: TAG_REPORTS, summary: 'Danh sách các đầu việc chờ Hiệu trưởng / Phó phụ trách phê duyệt (Thực đơn, Nghỉ phép, Mua sắm, Sửa hồ sơ)' })
  },
  '/api/reports/principal-alerts': {
    get: op({ tag: TAG_REPORTS, summary: 'Cảnh báo vận hành trọng yếu toàn trường cho Hiệu trưởng (Lớp thiếu GV, Trẻ chưa điểm danh, Lưu mẫu 24h, Công nợ)' })
  },
  '/api/reports/principal-tasks/staff': {
    get: op({ tag: TAG_REPORTS, summary: 'Danh sách nhân sự thuộc phạm vi phân hiệu để Hiệu trưởng giao phiếu việc điều hành' })
  }
};

module.exports = { swaggerSchoolOpsAndCommPaths };
