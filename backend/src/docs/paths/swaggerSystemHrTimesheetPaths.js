'use strict';

/**
 * @fileoverview Đặc tả OpenAPI 3.0.3 cho Tài khoản Hệ thống trường, Nhân sự (HR),
 * Cảnh báo Giáo viên nghỉ & Phân công đứng lớp (`teacher-continuity`), Bảng chấm công tháng (`timesheet`)
 * tách bạch hoàn toàn giữa HR (xem công) và Kế toán (thiết lập mức lương & tính lương).
 */

const {
  pathParam,
  queryParam,
  paginationQueryParams,
  op
} = require('./swaggerHelpers');

const TAG_SYSTEM = '03. Trường, Phân hiệu & Tài khoản (System)';
const TAG_HR = '08. Nhân sự, Phân công & Bảng lương (HR & Payroll)';
const TAG_TIMEKEEPING = '09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)';

const idParam = pathParam('id', 'ObjectId của bản ghi');

const swaggerSystemHrTimesheetPaths = {
  // 03. Quản lý Tài khoản Trường & Kiểm tra Trùng toàn cục
  '/api/system/accounts/check-availability': {
    get: op({
      tag: TAG_SYSTEM,
      summary: 'Kiểm tra tức thời Tên tài khoản, Email, SĐT nhân sự có bị trùng trên toàn hệ thống hay chưa khi Admin trường / HR tạo sửa',
      params: [
        queryParam('username', 'Tên tài khoản cần kiểm tra'),
        queryParam('email', 'Địa chỉ Email cần kiểm tra'),
        queryParam('phone', 'Số điện thoại nhân viên cần kiểm tra'),
        queryParam('excludeUserId', 'ObjectId tài khoản hiện tại khi cập nhật')
      ]
    })
  },
  '/api/system/accounts/handover-slips/{id}/delivered': {
    patch: op({
      tag: TAG_SYSTEM,
      summary: 'Đánh dấu đã bàn giao Phiếu mật khẩu tạm lần đầu cho Nhân sự / Phụ huynh',
      params: [idParam]
    })
  },
  '/api/system/accounts/{id}/impact': {
    get: op({
      tag: TAG_SYSTEM,
      summary: 'Kiểm tra ảnh hưởng nghiệp vụ (lớp chủ nhiệm, ca trực, hồ sơ liên kết) trước khi khóa hoặc thu hồi tài khoản',
      params: [idParam]
    })
  },
  '/api/system/accounts/{id}/access': {
    patch: op({
      tag: TAG_SYSTEM,
      summary: 'Đổi Tên tài khoản, đặt lại Mật khẩu hoặc khóa/mở quyền truy cập (Dành cho Admin trường & HR hỗ trợ khi người dùng quên)',
      params: [idParam],
      bodySchema: {
        type: 'object',
        properties: {
          username: { type: 'string', example: 'gv.lananh' },
          newPassword: { type: 'string', format: 'password', minLength: 10 },
          mustChangePassword: { type: 'boolean', default: true },
          status: { type: 'string', enum: ['active', 'inactive', 'locked'] }
        }
      }
    })
  },

  // Module Cảnh báo Giáo viên Nghỉ việc / Nghỉ phép & Bảo toàn Đội ngũ Lớp học (Teacher Continuity)
  '/api/teacher-continuity/overview': {
    get: op({
      tag: TAG_HR,
      summary: 'Tổng quan cảnh báo các lớp có Giáo viên chủ nhiệm / Giáo viên phụ nghỉ phép hoặc nghỉ việc cần bố trí người thay',
      description: 'Cảnh báo tức thời cho Ban Giám hiệu, HR và Tổng phụ trách những lớp đang thiếu giáo viên đứng lớp hôm nay.',
      params: [queryParam('date', 'Ngày kiểm tra (YYYY-MM-DD)', 'string', '2026-12-23')]
    })
  },
  '/api/teacher-continuity/reconcile': {
    post: op({
      tag: TAG_HR,
      summary: 'Đối soát & tự động dọn tham chiếu giáo viên đã nghỉ việc trên các lớp, phát cảnh báo lớp khuyết GV cho HR & Ban Giám hiệu',
      bodyRequired: false
    })
  },

  // Module Bảng chấm công Tháng & Thiết lập Lương Kế toán (Timesheet Module)
  '/api/timekeeping/timesheet/monthly': {
    get: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Bảng chấm công tổng hợp theo tháng của toàn bộ Nhân sự trường (HR xem ngày/giờ công; loại trừ tài khoản Admin vận hành)',
      description:
        '**Phân tách quyền hạn chuẩn**: HR và Ban Giám hiệu xem đầy đủ giờ vào/ra, công đi làm, đi muộn, nghỉ phép của nhân viên nhưng **không hiển thị mức lương**. Tài khoản `admin` vận hành trường không xuất hiện trong bảng chấm công.',
      params: [
        queryParam('month', 'Tháng (1–12)', 'integer', 12),
        queryParam('year', 'Năm (VD: 2026)', 'integer', 2026),
        queryParam('department', 'Lọc theo bộ phận'),
        queryParam('search', 'Tìm theo tên hoặc mã nhân sự')
      ]
    })
  },
  '/api/timekeeping/timesheet/me': {
    get: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Xem Bảng chấm công cá nhân của chính tôi theo tháng (Dành cho mọi Giáo viên, Nhân viên, Bếp, Bảo vệ, HR, Kế toán)',
      params: [
        queryParam('month', 'Tháng (1–12)', 'integer', 12),
        queryParam('year', 'Năm', 'integer', 2026)
      ]
    })
  },
  '/api/timekeeping/payroll-salary-configs': {
    get: op({
      tag: TAG_HR,
      summary: '[CHỈ KẾ TOÁN / ADMIN / HIỆU TRƯỞNG] Xem danh sách cấu hình mức lương cơ bản & phụ cấp nhân sự (Báo rõ số nhân sự chưa thiết lập lương)',
      description: 'Bị chặn cứng ở tầng API đối với vai trò `hr` — chỉ Kế toán và Ban Giám hiệu có quyền truy cập dữ liệu tiền lương.'
    })
  },
  '/api/timekeeping/payroll-salary-configs/{employeeId}': {
    patch: op({
      tag: TAG_HR,
      summary: '[CHỈ KẾ TOÁN / ADMIN] Thiết lập hoặc cập nhật mức lương cơ bản, lương ngày công & phụ cấp cho 1 Nhân sự',
      params: [pathParam('employeeId', 'ObjectId hồ sơ Nhân sự (`Employee._id`)')],
      bodySchema: {
        type: 'object',
        properties: {
          baseSalary: { type: 'number', example: 8500000 },
          allowance: { type: 'number', example: 1200000 },
          standardWorkDays: { type: 'number', example: 26 }
        }
      }
    })
  },

  // Đơn điều chỉnh công / Bù công & Ghi đè công thủ công
  '/api/timekeeping/manual-override': {
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Ghi đè / Bổ sung công thủ công có kiểm toán lý do (Dành cho HR / Ban Giám hiệu khi mất điện hoặc quên quét mặt)',
      bodySchema: {
        type: 'object',
        required: ['userId', 'workDate', 'reason'],
        properties: {
          userId: { type: 'string' },
          workDate: { type: 'string', example: '2026-12-23' },
          checkInAt: { type: 'string', format: 'date-time' },
          checkOutAt: { type: 'string', format: 'date-time' },
          reason: { type: 'string', example: 'Bổ sung giờ vào ca do cúp điện sảnh sáng 23/12.' }
        }
      }
    })
  },
  '/api/timekeeping/adjustments': {
    get: op({ tag: TAG_TIMEKEEPING, summary: 'Danh sách đơn xin điều chỉnh / bù công của nhân sự', params: paginationQueryParams }),
    post: op({
      tag: TAG_TIMEKEEPING,
      summary: 'Tạo đơn xin điều chỉnh giờ chấm công / giải trình quên chấm công',
      bodySchema: {
        type: 'object',
        required: ['workDate', 'reason'],
        properties: {
          workDate: { type: 'string', example: '2026-12-22' },
          requestedCheckIn: { type: 'string', example: '07:25' },
          requestedCheckOut: { type: 'string', example: '17:05' },
          reason: { type: 'string', example: 'Đưa trẻ lớp LP1A vào phòng y tế đầu giờ sáng.' }
        }
      }
    })
  },
  '/api/timekeeping/adjustments/{id}': {
    get: op({ tag: TAG_TIMEKEEPING, summary: 'Xem chi tiết đơn điều chỉnh công', params: [idParam] }),
    patch: op({ tag: TAG_TIMEKEEPING, summary: 'Cập nhật nội dung đơn điều chỉnh công khi đang ở trạng thái nháp/chờ duyệt', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } })
  },
  '/api/timekeeping/adjustments/{id}/submit': {
    post: op({ tag: TAG_TIMEKEEPING, summary: 'Gửi đơn điều chỉnh công lên HR / Ban Giám hiệu phê duyệt', params: [idParam], bodyRequired: false })
  },
  '/api/timekeeping/adjustments/{id}/cancel': {
    post: op({ tag: TAG_TIMEKEEPING, summary: 'Hủy đơn xin điều chỉnh công đang chờ duyệt', params: [idParam], bodyRequired: false })
  },
  '/api/timekeeping/my-corrections': {
    get: op({ tag: TAG_TIMEKEEPING, summary: 'Danh sách lịch sử đơn xin bù công của cá nhân đang đăng nhập' })
  },
  '/api/timekeeping/corrections/mine': {
    get: op({ tag: TAG_TIMEKEEPING, summary: 'Bí danh tra cứu đơn bù công cá nhân (/api/timekeeping/corrections/mine)' })
  },

  // 08. Các API Nhân sự, Đa phương tiện hồ sơ, Phân công đội ngũ lớp & Nhật ký Kiểm toán HR
  '/api/hr/sensitive-access-log': {
    post: op({
      tag: TAG_HR,
      summary: 'Ghi nhật ký kiểm toán khi người có thẩm quyền bấm mở xem SĐT đầy đủ / CCCD trên dòng hồ sơ nhân sự',
      bodySchema: {
        type: 'object',
        required: ['employeeId', 'field'],
        properties: {
          employeeId: { type: 'string' },
          field: { type: 'string', example: 'phone' }
        }
      }
    })
  },
  '/api/hr/employees/merge-duplicates': {
    post: op({
      tag: TAG_HR,
      summary: 'Hợp nhất hồ sơ nhân sự bị tạo trùng trong cùng trường (Bảo toàn lịch sử chấm công & phân công)',
      bodySchema: {
        type: 'object',
        required: ['primaryEmployeeId', 'duplicateEmployeeId'],
        properties: {
          primaryEmployeeId: { type: 'string' },
          duplicateEmployeeId: { type: 'string' }
        }
      }
    })
  },
  '/api/hr/employees/{id}/media': {
    post: op({
      tag: TAG_HR,
      summary: 'Đính kèm ảnh thẻ / bằng cấp / chứng chỉ hành nghề vào hồ sơ Nhân sự',
      params: [idParam],
      bodySchema: { type: 'object', properties: { title: { type: 'string' }, category: { type: 'string' }, fileDataUrl: { type: 'string' } } }
    })
  },
  '/api/hr/employees/{id}/media/{mediaId}/file': {
    get: op({
      tag: TAG_HR,
      summary: 'Tải hoặc xem trực tiếp tệp đính kèm của hồ sơ Nhân sự (đã xác thực quyền cùng trường)',
      params: [idParam, pathParam('mediaId', 'ID tệp đính kèm trong hồ sơ')]
    })
  },
  '/api/hr/employees/{id}/media/{mediaId}': {
    delete: op({
      tag: TAG_HR,
      summary: 'Xóa tệp đính kèm khỏi hồ sơ Nhân sự',
      params: [idParam, pathParam('mediaId', 'ID tệp đính kèm')]
    })
  },
  '/api/hr/staffing/classrooms/{id}': {
    post: op({
      tag: TAG_HR,
      summary: 'Phân công đội ngũ đứng lớp cho 1 Lớp học (Phân biệt rõ 1 Giáo viên Chủ nhiệm & danh sách Giáo viên Phụ lớp / Bảo mẫu)',
      params: [pathParam('id', 'ObjectId Lớp học (`Classroom._id`)')],
      bodySchema: {
        type: 'object',
        properties: {
          homeroomTeacherId: { type: 'string', nullable: true },
          assistantTeacherIds: { type: 'array', items: { type: 'string' } }
        }
      }
    })
  },
  '/api/hr/classrooms/{id}/assign-staff': {
    post: op({ tag: TAG_HR, summary: 'Gán giáo viên chủ nhiệm & giáo viên phụ cho lớp học (POST)', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } }),
    put: op({ tag: TAG_HR, summary: 'Cập nhật toàn bộ đội ngũ giáo viên chủ nhiệm & giáo viên phụ cho lớp học (PUT)', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } })
  },
  '/api/hr/staffing/shifts/{id}': {
    delete: op({ tag: TAG_HR, summary: 'Xóa ca trực phân công của nhân sự', params: [idParam] })
  },
  '/api/hr/staffing/replacements/{id}': {
    delete: op({ tag: TAG_HR, summary: 'Hủy phân công dạy thay / trực thay', params: [idParam] })
  },
  '/api/hr/leave-requests/overview': {
    get: op({
      tag: TAG_HR,
      summary: 'Tổng quan đơn xin nghỉ phép nhân sự & số lớp bị thiếu giáo viên trong ngày kiểm tra',
      params: [queryParam('year', 'Năm theo dõi', 'integer', 2026), queryParam('date', 'Ngày kiểm tra thiếu GV (YYYY-MM-DD)', 'string', '2026-12-23')]
    })
  },
  '/api/hr/payroll/{id}/reopen': {
    patch: op({
      tag: TAG_HR,
      summary: '[KẾ TOÁN / HIỆU TRƯỞNG] Mở khóa lại bảng lương chưa chi trả khi cần điều chỉnh công số (kèm lý do kiểm toán)',
      params: [idParam],
      bodySchema: { type: 'object', required: ['reason'], properties: { reason: { type: 'string' } } }
    })
  },
  '/api/hr/internal': {
    get: op({ tag: TAG_HR, summary: 'Bảng tin & tài liệu nội bộ nhân sự trong trường' })
  },
  '/api/hr/internal/announcements/{id}/receipts': {
    get: op({ tag: TAG_HR, summary: 'Danh sách nhân sự đã đọc / xác nhận thông báo nội bộ trường', params: [idParam] })
  },
  '/api/hr/internal/timesheets': {
    post: op({ tag: TAG_HR, summary: 'Phát hành phiếu đối chiếu ngày công tháng để nhân viên xác nhận trước khi Kế toán chốt lương', bodySchema: { type: 'object', additionalProperties: true } })
  },
  '/api/hr/internal/my-timesheets': {
    get: op({ tag: TAG_HR, summary: 'Nhân sự xem phiếu xác nhận công tháng của cá nhân mình' })
  },
  '/api/hr/internal/timesheets/{id}/respond': {
    patch: op({
      tag: TAG_HR,
      summary: 'Nhân sự bấm Xác nhận đúng ngày công hoặc Gửi phản hồi thắc mắc công tháng',
      params: [idParam],
      bodySchema: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['confirmed', 'disputed'] }, note: { type: 'string' } } }
    })
  },
  '/api/hr/audit/options': {
    get: op({ tag: TAG_HR, summary: 'Tải danh sách gợi ý tìm kiếm người thao tác & nhóm hành động cho bộ lọc Nhật ký HR' })
  },
  '/api/hr/audit/{source}/{id}': {
    get: op({
      tag: TAG_HR,
      summary: 'Xem chi tiết trước/sau (`before` / `after`) của 1 bản ghi Nhật ký Kiểm toán Nhân sự',
      params: [pathParam('source', 'Nguồn nhật ký', 'audit'), idParam]
    })
  },
  '/api/timekeeping/live-stream-ticket': {
    post: op({
      tag: TAG_HR,
      summary: 'Cấp vé kết nối SSE ngắn hạn (60 giây) để không lộ JWT phiên chính trên query URL EventSource'
    })
  }
};

module.exports = { swaggerSystemHrTimesheetPaths };
