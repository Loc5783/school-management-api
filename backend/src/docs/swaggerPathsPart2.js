'use strict';

/**
 * @fileoverview Đặc tả chi tiết API Phần 2 (Tags 08 → 10):
 * - 08. Nhân sự, Phân công & Bảng lương (HR & Payroll)
 * - 09. Chấm công Nhân sự, Trạm Kiosk & Máy Khuôn mặt Hikvision ISAPI / Connector v2.3 (Timekeeping)
 * - 10. Tài chính, Học phí, Hoàn phí, Sổ quỹ & Khóa kỳ Kế toán (Finance)
 */

const { jsonContent, standardErrorResponses, idParam } = require('./swaggerPathsPart1');

const swaggerPathsPart2 = {
  // ============================================================================
  // 08. NHÂN SỰ, PHÂN CÔNG, NGHỈ PHÉP & BẢNG LƯƠNG (HR & PAYROLL)
  // ============================================================================
  '/api/hr/departments': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, accountant, hr] Danh sách Tổ chuyên môn / Bộ phận trong nhà trường',
      responses: {
        200: { description: 'Danh sách Department', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_Department' } } } }) }
      }
    },
    post: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin] Tạo mới Tổ chuyên môn / Bộ phận',
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['name'], properties: { code: { type: 'string', example: 'TO-MG' }, name: { type: 'string', example: 'Tổ Mẫu giáo' }, description: { type: 'string' } } }) },
      responses: { 201: { description: 'Đã tạo tổ bộ phận', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/departments/{id}': {
    put: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin] Cập nhật thông tin Tổ chuyên môn / Bộ phận',
      parameters: [idParam('id', 'ID Tổ bộ phận')],
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, isActive: { type: 'boolean' } } }) },
      responses: { 200: { description: 'Đã cập nhật tổ bộ phận', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/staff-accounts': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, hr] Đối chiếu danh sách Tài khoản nội bộ và Hồ sơ Nhân sự đã/chưa liên kết',
      responses: { 200: { description: 'Danh sách đối chiếu User ↔ Employee', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/staff-accounts/sync': {
    post: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, hr] Tự động đồng bộ & khởi tạo hồ sơ Employee cho các tài khoản nhân sự chưa có hồ sơ',
      responses: { 200: { description: 'Kết quả đồng bộ hồ sơ nhân sự', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/employees': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, accountant, hr] Danh sách Hồ sơ Nhân sự kèm thông tin Tài khoản liên kết & Cấu hình lương',
      parameters: [
        { name: 'status', in: 'query', description: 'active | on_leave | resigned', schema: { type: 'string' } },
        { name: 'payrollRole', in: 'query', description: 'principal | teacher | accountant | chef | guard | hr', schema: { type: 'string' } },
        { name: 'search', in: 'query', description: 'Tìm theo họ tên, mã NV, số điện thoại', schema: { type: 'string' } }
      ],
      responses: {
        200: {
          description: 'Danh sách nhân viên (mức lương chi tiết được kiểm soát theo quyền HR/Kế toán/Admin)',
          content: jsonContent({
            type: 'object',
            properties: {
              message: { type: 'string', example: 'Lấy danh sách nhân viên thành công' },
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_Employee' } }
            }
          })
        }
      }
    },
    post: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, hr] Tạo Hồ sơ Nhân sự (Hỗ trợ gộp 1 bước `createAccount: true` cấp luôn Tài khoản đăng nhập trong cùng Transaction)',
      description:
        '- Nếu `createAccount: true`, hệ thống tạo đồng thời `User` nội bộ (`status: "active"`) + `Employee` đã liên kết trong cùng 1 MongoDB Transaction.\n' +
        '- Ràng buộc phân quyền: Nhân sự (`hr`) không được phép tạo tài khoản vai trò `principal` hoặc `admin`.',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['fullName', 'phone'],
          properties: {
            createAccount: { type: 'boolean', default: true, example: true },
            accountUsername: { type: 'string', example: '0977888999' },
            accountPassword: { type: 'string', default: '123456', example: '123456' },
            accountRole: { type: 'string', enum: ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'], example: 'teacher' },
            userId: { type: 'string', description: 'Chỉ truyền khi gắn với User có sẵn (createAccount = false)', example: '' },
            employeeCode: { type: 'string', description: 'Để trống tự sinh mã số tăng dần', example: '' },
            fullName: { type: 'string', example: 'Nguyễn Thu Phương' },
            phone: { type: 'string', example: '0977888999' },
            email: { type: 'string', example: 'phuong.gv@hoanang.edu.vn' },
            position: { type: 'string', enum: ['principal', 'vice_principal', 'teacher', 'head_teacher', 'assistant_teacher', 'accountant', 'chef', 'hr', 'security'], example: 'teacher' },
            payrollRole: { type: 'string', enum: ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'], example: 'teacher' },
            contractType: { type: 'string', enum: ['probation', 'fixed_1_year', 'fixed_3_year', 'indefinite'], example: 'fixed_1_year' },
            startDate: { type: 'string', format: 'date', example: '2026-09-01' },
            salaryConfig: {
              type: 'object',
              properties: {
                baseSalary: { type: 'integer', example: 9500000 },
                standardWorkDays: { type: 'integer', example: 26 },
                lowMonthlySalaryConfirmed: { type: 'boolean', example: false }
              }
            }
          }
        })
      },
      responses: {
        201: {
          description: 'Hồ sơ nhân viên (và tài khoản nếu createAccount=true) vừa khởi tạo',
          content: jsonContent({
            type: 'object',
            properties: {
              message: { type: 'string', example: 'Tạo nhân viên thành công' },
              data: { $ref: '#/components/schemas/DB_Employee' }
            }
          })
        },
        409: { description: 'Trùng mã nhân viên hoặc trùng tên đăng nhập', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) },
        422: standardErrorResponses[422]
      }
    }
  },
  '/api/hr/employees/{id}': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, accountant, hr] Xem chi tiết hồ sơ nhân sự',
      parameters: [idParam('id', 'ID nhân sự (Employee)')],
      responses: { 200: { description: 'Chi tiết nhân viên', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Employee' } } }) } }
    },
    put: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, hr] Cập nhật hồ sơ, quyết định bổ nhiệm chức vụ, hợp đồng hoặc cấu hình lương nhân sự',
      parameters: [idParam('id', 'ID nhân sự (Employee)')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          properties: {
            fullName: { type: 'string' },
            phone: { type: 'string' },
            position: { type: 'string' },
            contractType: { type: 'string' },
            salaryConfig: { type: 'object', properties: { baseSalary: { type: 'integer', example: 10000000 }, standardWorkDays: { type: 'integer', example: 26 } } }
          }
        })
      },
      responses: { 200: { description: 'Đã cập nhật hồ sơ', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Employee' } } }) } }
    },
    delete: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, hr] Chuyển trạng thái nghỉ việc an toàn (giữ nguyên lịch sử công & bảng lương, ngắt đồng bộ máy chấm công)',
      parameters: [idParam('id', 'ID nhân sự (Employee)')],
      responses: { 200: { description: 'Đã cập nhật nghỉ việc an toàn', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },
  '/api/hr/employees/{id}/history': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, hr] Xem dòng thời gian bổ nhiệm, điều chỉnh lương và biến động hồ sơ của nhân viên',
      parameters: [idParam('id', 'ID nhân sự (Employee)')],
      responses: { 200: { description: 'Lịch sử biến động nhân sự', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/staffing': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, hr] Tổng quan phân công giáo viên đứng lớp, ca trực Bếp/Bảo vệ & phương án dạy thay hôm nay',
      parameters: [{ name: 'date', in: 'query', schema: { type: 'string', format: 'date' } }],
      responses: { 200: { description: 'Bức tranh phân công nhân sự toàn trường', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/staffing/timetable': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, hr] Lịch phân công tuần (Thứ 2 → Chủ nhật) kèm cảnh báo lớp thiếu định biên giáo viên',
      parameters: [{ name: 'startDate', in: 'query', schema: { type: 'string', format: 'date' } }],
      responses: { 200: { description: 'Thời khóa biểu phân công tuần', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/my-staffing': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[Tất cả nhân sự] Xem lịch đứng lớp, ca trực và lịch dạy thay cá nhân của chính mình',
      parameters: [{ name: 'date', in: 'query', schema: { type: 'string', format: 'date' } }],
      responses: { 200: { description: 'Lịch phân công cá nhân', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/staffing/classrooms/{id}': {
    put: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, hr] Phân công danh sách Giáo viên đứng lớp & Giáo viên chủ nhiệm cho một lớp học',
      parameters: [idParam('id', 'ID lớp học')],
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { homeroomTeacherId: { type: 'string' }, teacherIds: { type: 'array', items: { type: 'string' } } } }) },
      responses: { 200: { description: 'Đã cập nhật phân công lớp', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/staffing/shifts': {
    post: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, hr] Tạo Ca làm việc / Ca trực (Bếp, Bảo vệ, Hành chính) và gắn nhân sự phụ trách',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_StaffShift' }) },
      responses: { 201: { description: 'Đã tạo ca làm việc', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/staffing/replacements': {
    post: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, hr] Xếp giáo viên / nhân sự dạy thay hoặc trực thay khi có người nghỉ phép',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_StaffReplacement' }) },
      responses: { 201: { description: 'Đã phân công người dạy thay', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/leave-requests': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, hr] Danh sách toàn bộ Đơn xin nghỉ phép của nhân sự nhà trường',
      parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'approved', 'rejected', 'cancelled'] } }],
      responses: { 200: { description: 'Danh sách LeaveRequest', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_LeaveRequest' } } } }) } }
    },
    post: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[Tất cả nhân sự] Gửi Đơn xin nghỉ phép cá nhân lên Ban Giám hiệu phê duyệt',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['leaveType', 'startDate', 'endDate', 'reason'],
          properties: {
            leaveType: { type: 'string', enum: ['annual', 'sick', 'compensatory', 'personal', 'maternity', 'unpaid'], example: 'annual' },
            startDate: { type: 'string', format: 'date', example: '2026-12-08' },
            endDate: { type: 'string', format: 'date', example: '2026-12-08' },
            reason: { type: 'string', example: 'Xin nghỉ phép đi khám sức khỏe định kỳ, nhờ nhà trường bố trí giáo viên dạy thay.' }
          }
        })
      },
      responses: { 201: { description: 'Đã tạo đơn xin nghỉ phép', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/my-leave-requests': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[Tất cả nhân sự] Xem danh sách đơn xin nghỉ phép cá nhân đã gửi & trạng thái phê duyệt',
      responses: { 200: { description: 'Hồ sơ nhân sự kèm danh sách đơn nghỉ cá nhân', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/leave-requests/{id}/review': {
    patch: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal] Phê duyệt hoặc từ chối Đơn xin nghỉ phép của nhân sự (Tự động cập nhật ngày phép hưởng lương sang Bảng lương)',
      parameters: [idParam('id', 'ID đơn nghỉ LeaveRequest')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['status'],
          properties: {
            status: { type: 'string', enum: ['approved', 'rejected'], example: 'approved' },
            rejectionReason: { type: 'string', example: '' }
          }
        })
      },
      responses: { 200: { description: 'Đã xử lý đơn xin nghỉ phép', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/payroll/generate': {
    post: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, hr] Khởi tạo / Tính lại Bảng lương nháp tháng dựa trên ngày công thực tế & phép hưởng lương',
      description: 'Quy trình phê duyệt 3 bước: `draft` (HR lập nháp) → `reviewed` (Kế toán đối soát) → `confirmed` (Hiệu trưởng phê duyệt) → `paid` (Kế toán ghi chi).',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['month', 'year'],
          properties: {
            month: { type: 'integer', minimum: 1, maximum: 12, example: 12 },
            year: { type: 'integer', example: 2026 }
          }
        })
      },
      responses: {
        200: {
          description: 'Danh sách phiếu lương tháng vừa tính',
          content: jsonContent({
            type: 'object',
            properties: {
              message: { type: 'string' },
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_Payroll' } }
            }
          })
        }
      }
    }
  },
  '/api/hr/payroll': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, accountant, hr] Xem Bảng lương toàn trường theo tháng/năm',
      parameters: [
        { name: 'month', in: 'query', required: true, schema: { type: 'integer', example: 12 } },
        { name: 'year', in: 'query', required: true, schema: { type: 'integer', example: 2026 } }
      ],
      responses: {
        200: {
          description: 'Danh sách phiếu lương kèm tổng quỹ thực lĩnh',
          content: jsonContent({
            type: 'object',
            properties: {
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_Payroll' } },
              summary: {
                type: 'object',
                properties: {
                  totalEmployees: { type: 'integer', example: 24 },
                  totalNet: { type: 'number', example: 215000000 }
                }
              }
            }
          })
        }
      }
    }
  },
  '/api/hr/payroll/export': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, accountant, hr] Xuất Bảng lương tháng ra tập tin Excel (.xlsx)',
      parameters: [
        { name: 'month', in: 'query', required: true, schema: { type: 'integer', example: 12 } },
        { name: 'year', in: 'query', required: true, schema: { type: 'integer', example: 2026 } }
      ],
      responses: { 200: { description: 'Tập tin Excel bảng lương (.xlsx)', content: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { schema: { type: 'string', format: 'binary' } } } } }
    }
  },
  '/api/hr/payroll/{id}/status': {
    patch: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, accountant] Chuyển bước duyệt phiếu lương (`reviewed` → `confirmed` → `paid`)',
      parameters: [idParam('id', 'ID phiếu lương (Payroll)')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['status'],
          properties: {
            status: { type: 'string', enum: ['reviewed', 'confirmed', 'paid'], example: 'confirmed' },
            paymentMethod: { type: 'string', enum: ['bank_transfer', 'cash'], example: 'bank_transfer' },
            paidDate: { type: 'string', format: 'date', example: '2026-12-30' },
            paymentReference: { type: 'string', example: 'UNC-202612-001' }
          }
        })
      },
      responses: { 200: { description: 'Phiếu lương sau chuyển trạng thái', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Payroll' } } }) } }
    }
  },
  '/api/hr/payroll/{id}/adjustments': {
    patch: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, accountant] Cập nhật phụ cấp, thưởng hoặc khấu trừ trên phiếu lương nháp/đang đối soát',
      parameters: [idParam('id', 'ID phiếu lương (Payroll)')],
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { bonus: { type: 'number', example: 500000 }, allowance: { type: 'number', example: 300000 }, deduction: { type: 'number', example: 0 }, note: { type: 'string' } } }) },
      responses: { 200: { description: 'Phiếu lương sau điều chỉnh', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Payroll' } } }) } }
    }
  },
  '/api/hr/my-payroll': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[Tất cả nhân sự] Xem phiếu lương cá nhân của chính mình theo từng tháng',
      responses: {
        200: { description: 'Lịch sử phiếu lương cá nhân', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_Payroll' } } } }) }
      }
    }
  },
  '/api/hr/internal/announcements': {
    post: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, hr] Phát hành Thông báo nội bộ toàn trường hoặc theo bộ phận',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_InternalAnnouncement' }) },
      responses: { 201: { description: 'Đã đăng thông báo nội bộ', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/internal/my-announcements': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[Tất cả nhân sự] Xem Bảng tin nội bộ nhà trường dành cho nhân sự',
      responses: { 200: { description: 'Danh sách thông báo nội bộ', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/hr/audit': {
    get: {
      tags: ['08. Nhân sự, Phân công & Bảng lương (HR & Payroll)'],
      summary: '[admin, principal, hr, accountant] Nhật ký kiểm toán hoạt động nhà trường (Hồ sơ, Tài khoản, Lương, Chấm công, Xuất file)',
      parameters: [
        { name: 'module', in: 'query', schema: { type: 'string' } },
        { name: 'operation', in: 'query', schema: { type: 'string' } },
        { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 25 } }
      ],
      responses: { 200: { description: 'Danh sách nhật ký kiểm toán kèm phân trang', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },

  // ============================================================================
  // 09. CHẤM CÔNG NHÂN SỰ, KIOSK & MÁY HIKVISION ISAPI / CONNECTOR v2.3 (TIMEKEEPING)
  // ============================================================================
  '/api/timekeeping/check-in': {
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[Tất cả nhân sự] Nhân sự chấm công VÀO CA trực tiếp trên Web',
      requestBody: {
        required: false,
        content: jsonContent({
          type: 'object',
          properties: {
            note: { type: 'string', example: 'Chấm công vào ca trên Web' }
          }
        })
      },
      responses: {
        200: { description: 'Bản ghi chấm công vào ca trong ngày', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, message: { type: 'string' }, data: { $ref: '#/components/schemas/DB_AttendanceRecord' } } }) }
      }
    }
  },
  '/api/timekeeping/check-out': {
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[Tất cả nhân sự] Nhân sự chấm công RA CA & Chốt công cuối ngày trên Web (Liên thông với ca vào từ Hikvision / Kiosk)',
      requestBody: {
        required: false,
        content: jsonContent({
          type: 'object',
          properties: {
            note: { type: 'string', example: 'Chấm công ra ca trên Web' }
          }
        })
      },
      responses: {
        200: { description: 'Đã ghi nhận giờ ra ca và tự động tính lại số phút đi muộn / về sớm / đủ công', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, message: { type: 'string' }, data: { $ref: '#/components/schemas/DB_AttendanceRecord' } } }) }
      }
    }
  },
  '/api/timekeeping/kiosk/check-in': {
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[Tất cả nhân sự] Chấm công Vào ca hoặc Ra ca bằng Mã nhân viên tại Trạm Kiosk',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['employeeCode'],
          properties: {
            employeeCode: { type: 'string', example: 'NV-2026-001' },
            action: { type: 'string', enum: ['check-in', 'check-out'], default: 'check-in', example: 'check-in' }
          }
        })
      },
      responses: {
        200: { description: 'Kết quả ghi nhận sự kiện Kiosk & tổng hợp công tức thời', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) }
      }
    }
  },
  '/api/timekeeping/me': {
    get: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[Tất cả nhân sự] Xem lịch sử bảng công cá nhân, mã nhân sự và danh sách phiếu chấm công bù của chính mình',
      responses: {
        200: {
          description: 'Dữ liệu chấm công cá nhân (`employeeCode`, `records`, `corrections`)',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: {
                type: 'object',
                properties: {
                  employeeCode: { type: 'string', example: 'NV-2026-001' },
                  records: { type: 'array', items: { $ref: '#/components/schemas/DB_AttendanceRecord' } },
                  corrections: { type: 'array', items: { $ref: '#/components/schemas/DB_TimekeepingCorrectionRequest' } }
                }
              }
            }
          })
        }
      }
    }
  },
  '/api/timekeeping/daily': {
    get: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Bảng công toàn bộ nhân sự đang làm việc theo ngày (Hợp nhất Máy khuôn mặt Hikvision, Kiosk, Web & Đơn nghỉ phép)',
      parameters: [
        { name: 'date', in: 'query', description: 'YYYY-MM-DD (mặc định hôm nay theo múi giờ Việt Nam)', schema: { type: 'string', example: '2026-12-04' } }
      ],
      responses: {
        200: {
          description: 'Danh sách đầy đủ tất cả nhân sự active kèm trạng thái vào/ra ca và thống kê KPI (`summary`)',
          content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' })
        }
      }
    }
  },
  '/api/timekeeping/corrections': {
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, teacher, accountant, chef, hr] Gửi Đơn chấm công bù khi thiếu giờ vào hoặc giờ ra ca',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['workDate', 'adjustmentType', 'requestedTime', 'reason'],
          properties: {
            workDate: { type: 'string', format: 'date', example: '2026-12-03' },
            adjustmentType: { type: 'string', enum: ['MISSING_CHECK_IN', 'MISSING_CHECK_OUT'], example: 'MISSING_CHECK_IN' },
            requestedTime: { type: 'string', example: '07:45' },
            reason: { type: 'string', example: 'Đón trẻ ngoài sân trường lúc 7h40 nên quên bấm máy' }
          }
        })
      },
      responses: {
        201: { description: 'Đã tạo đơn chấm công bù chờ Ban Giám hiệu duyệt', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_TimekeepingCorrectionRequest' } } }) }
      }
    }
  },
  '/api/timekeeping/corrections/pending': {
    get: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Danh sách Đơn chấm công bù đang chờ phê duyệt',
      responses: { 200: { description: 'Danh sách đơn chờ duyệt', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_TimekeepingCorrectionRequest' } } } }) } }
    }
  },
  '/api/timekeeping/corrections/{id}/approve': {
    patch: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal] Phê duyệt Đơn chấm công bù & tự động tính lại bảng công ngày đó',
      parameters: [idParam('id', 'ID đơn chấm công bù')],
      responses: { 200: { description: 'Đã duyệt đơn và cập nhật công ngày', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/timekeeping/corrections/{id}/reject': {
    patch: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal] Từ chối Đơn chấm công bù (Bắt buộc ghi rõ lý do từ chối)',
      parameters: [idParam('id', 'ID đơn chấm công bù')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['rejectionReason'], properties: { rejectionReason: { type: 'string', example: 'Không khớp lịch phân công trực sáng' } } }) },
      responses: { 200: { description: 'Đã từ chối đơn chấm công bù', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/timekeeping/recalculate/{date}': {
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal] Tổng hợp & đối soát lại toàn bộ bảng công nhân sự của một ngày (`YYYY-MM-DD`)',
      parameters: [{ name: 'date', in: 'path', required: true, schema: { type: 'string', example: '2026-12-04' } }],
      responses: { 200: { description: 'Đã tính lại bảng công toàn trường', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/timekeeping/biometric-overview': {
    get: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Tổng quan danh sách Học sinh & Nhân sự trên Web kèm trạng thái ảnh khuôn mặt & đồng bộ máy chấm công',
      parameters: [{ name: 'campus', in: 'query', schema: { type: 'string' } }],
      responses: { 200: { description: 'Danh sách sinh trắc học toàn phân hiệu', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/timekeeping/biometric-faces/{subjectType}/{subjectId}': {
    put: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Tải lên / Cập nhật ảnh khuôn mặt chuẩn (<200KB JPEG) cho Học sinh hoặc Nhân sự',
      parameters: [
        { name: 'subjectType', in: 'path', required: true, schema: { type: 'string', enum: ['student', 'employee'] } },
        idParam('subjectId', 'ID của Student hoặc Employee')
      ],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['imageBase64'], properties: { imageBase64: { type: 'string', description: 'Data URL hoặc chuỗi Base64 ảnh JPEG khuôn mặt' } } }) },
      responses: { 200: { description: 'Đã lưu hồ sơ ảnh khuôn mặt', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    delete: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Xóa ảnh khuôn mặt sinh trắc học của Học sinh hoặc Nhân sự',
      parameters: [
        { name: 'subjectType', in: 'path', required: true, schema: { type: 'string', enum: ['student', 'employee'] } },
        idParam('subjectId', 'ID của Student hoặc Employee')
      ],
      responses: { 200: { description: 'Đã xóa ảnh khuôn mặt', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },
  '/api/timekeeping/devices': {
    get: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Danh sách máy chấm công khuôn mặt/vân tay Hikvision ISAPI của trường',
      responses: {
        200: { description: 'Danh sách thiết bị chấm công kèm dung lượng bộ nhớ 500 slot', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_TimekeepingDevice' } } } }) }
      }
    },
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin] Đăng ký mới một máy chấm công khuôn mặt Hikvision ISAPI (VD: DS-K1T320MX)',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['name', 'ipAddress', 'username', 'password'],
          properties: {
            name: { type: 'string', example: 'Máy chấm công Cổng chính' },
            deviceCode: { type: 'string', example: 'HIK-192-168-1-8' },
            campus: { type: 'string', example: 'Cơ sở chính' },
            location: { type: 'string', example: 'Sảnh đón trẻ' },
            ipAddress: { type: 'string', example: '192.168.1.8' },
            port: { type: 'integer', default: 80, example: 80 },
            username: { type: 'string', example: 'admin' },
            password: { type: 'string', example: 'Abc12345' }
          }
        })
      },
      responses: { 201: { description: 'Thiết bị vừa đăng ký', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_TimekeepingDevice' } } }) } }
    }
  },
  '/api/timekeeping/devices/{id}': {
    get: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Xem chi tiết cấu hình & danh sách hồ sơ đang lưu trong bộ nhớ máy chấm công',
      parameters: [idParam('id', 'ID máy chấm công TimekeepingDevice')],
      responses: { 200: { description: 'Chi tiết thiết bị & DeviceStoredPerson', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    patch: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin] Cập nhật IP, mật khẩu Digest Auth, phân hiệu hoặc chế độ đồng bộ của máy chấm công',
      parameters: [idParam('id', 'ID máy chấm công TimekeepingDevice')],
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { name: { type: 'string' }, ipAddress: { type: 'string' }, port: { type: 'integer' }, password: { type: 'string' }, campus: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã cập nhật thiết bị', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    delete: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin] Gỡ bỏ thiết bị máy chấm công khỏi danh sách quản lý của trường',
      parameters: [idParam('id', 'ID máy chấm công TimekeepingDevice')],
      responses: { 200: { description: 'Đã xóa thiết bị', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },
  '/api/timekeeping/devices/{id}/pull-users': {
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Kéo toàn bộ danh sách người dùng & ảnh khuôn mặt đang lưu trong máy Hikvision về Web',
      parameters: [idParam('id', 'ID máy chấm công TimekeepingDevice')],
      responses: { 200: { description: 'Đã đọc danh sách hồ sơ từ bộ nhớ máy', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/timekeeping/devices/{id}/push-sync': {
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Đồng bộ danh sách Học sinh & Nhân sự (kèm ảnh khuôn mặt) từ Web xuống máy Hikvision',
      parameters: [idParam('id', 'ID máy chấm công TimekeepingDevice')],
      responses: { 200: { description: 'Kết quả nạp hồ sơ & ảnh mặt xuống máy', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/timekeeping/devices/{id}/quick-bidirectional-sync': {
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Đồng bộ thông minh 2 chiều 1 chạm (Kéo ảnh/tên từ máy ↔ Nạp danh sách Web xuống máy)',
      parameters: [idParam('id', 'ID máy chấm công TimekeepingDevice')],
      responses: { 200: { description: 'Kết quả đồng bộ 2 chiều', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/timekeeping/devices/{id}/link-pulled-user': {
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Gắn liên kết 1 chạm một mã người dùng trên máy (`employeeNo`) vào Hồ sơ Học sinh hoặc Nhân sự trên Web',
      parameters: [idParam('id', 'ID máy chấm công TimekeepingDevice')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['devicePersonId', 'subjectType', 'subjectId'],
          properties: {
            devicePersonId: { type: 'string', example: '101' },
            subjectType: { type: 'string', enum: ['student', 'employee'], example: 'employee' },
            subjectId: { type: 'string', example: '674580a1b2c3d4e5f6000201' }
          }
        })
      },
      responses: { 200: { description: 'Đã liên kết mã trên máy vào hồ sơ Web & cập nhật lại các lượt quẹt trước đó', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/timekeeping/devices-unmapped': {
    get: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Danh sách các lượt quẹt khuôn mặt/thẻ chưa gắn hồ sơ Web để Admin liên kết 1 chạm',
      responses: { 200: { description: 'Danh sách mã chưa ánh xạ', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/timekeeping/connector-package': {
    get: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, hr] Tải bộ cài Cầu nối Nội bộ Hoa Nắng Local Connector (.zip) để kết nối máy Hikvision LAN tới Cloud HTTPS',
      responses: { 200: { description: 'Gói cài đặt Connector (.zip)', content: { 'application/zip': { schema: { type: 'string', format: 'binary' } } } } }
    }
  },
  '/api/timekeeping/live-events': {
    get: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[admin, principal, teacher, guard, hr] Danh sách các lượt nhận diện khuôn mặt / quẹt thẻ vừa diễn ra theo thời gian thực',
      responses: { 200: { description: 'Dòng sự kiện chấm công / điểm danh mới nhất', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/attendance/webhook/{schoolCode}': {
    post: {
      tags: ['09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)'],
      summary: '[Webhook Thiết bị] Nhận gói tin sự kiện khuôn mặt/thẻ đẩy trực tiếp từ máy Hikvision ISAPI theo Mã trường (Hỗ trợ cả `/api/webhooks/timekeeping/hikvision/{schoolCode}`)',
      description: 'Tự động khớp Serial hậu tố 9 ký tự của Hikvision DS-K1T320MX, tự động phân loại Học sinh (ghi điểm danh + báo suất ăn) hoặc Nhân sự (ghi giờ Vào ca / Ra ca).',
      security: [],
      parameters: [
        { name: 'schoolCode', in: 'path', required: true, schema: { type: 'string', example: 'HOANANG-A' } },
        { name: 'X-Webhook-Token', in: 'header', required: false, schema: { type: 'string' } }
      ],
      responses: {
        200: { description: 'Đã tiếp nhận và phân loại tự động (Học sinh điểm danh hoặc Nhân sự chấm công)', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) }
      }
    }
  },

  // ============================================================================
  // 10. TÀI CHÍNH, HỌC PHÍ, HOÀN PHÍ, SỔ QUỸ & KHÓA KỲ KẾ TOÁN (FINANCE)
  // ============================================================================
  '/api/finance/fee-schedules': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Danh sách Biểu mức thu học phí chuẩn theo nhóm tuổi / lớp',
      responses: { 200: { description: 'Danh sách FeeSchedule', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_FeeSchedule' } } } }) } }
    },
    put: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, accountant] Lưu / Cập nhật Biểu mức thu học phí mẫu cho kỳ học',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_FeeSchedule' }) },
      responses: { 200: { description: 'Đã lưu biểu phí', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/invoices': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Danh sách Hóa đơn Học phí theo kỳ thu (có phân trang)',
      parameters: [
        { name: 'period', in: 'query', description: 'Kỳ học phí MM-YYYY (VD: 12-2026)', schema: { type: 'string', example: '12-2026' } },
        { name: 'classroomId', in: 'query', schema: { type: 'string' } },
        { name: 'status', in: 'query', description: 'unpaid | partial | paid | cancelled', schema: { type: 'string' } },
        { name: 'search', in: 'query', schema: { type: 'string' } },
        { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } }
      ],
      responses: {
        200: {
          description: 'Danh sách hóa đơn học phí kèm phân trang',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_TuitionFee' } },
              pagination: { $ref: '#/components/schemas/PaginationMeta' }
            }
          })
        }
      }
    }
  },
  '/api/finance/tuition/student/{studentId}': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant, parent] Xem toàn bộ hóa đơn học phí & lịch sử đóng tiền của một học sinh',
      parameters: [idParam('studentId', 'ID học sinh')],
      responses: { 200: { description: 'Danh sách hóa đơn học phí của học sinh', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_TuitionFee' } } } }) } }
    }
  },
  '/api/finance/tuition/bulk/preview': {
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Xem trước & Đối soát ngày nghỉ có phép kỳ trước khi lập Hóa đơn Học phí đầu tháng',
      description:
        'Tự động truy vấn bảng `StudentAttendance` (`status: "absent_permission"`) trong kỳ đối chiếu (`creditPeriod`, mặc định tháng liền trước) ' +
        'để tính số tiền ăn trừ lùi cho từng học sinh (`absentDays * dailyMealCreditRate`) trước khi Kế toán xác nhận phát hành.',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['period', 'tuitionBase', 'dueDate'],
          properties: {
            classroomId: { type: 'string', example: '674580a1b2c3d4e5f6000101' },
            applyToAll: { type: 'boolean', default: false, example: false },
            period: { type: 'string', example: '12-2026' },
            tuitionBase: { type: 'number', example: 1500000 },
            mealFee: { type: 'number', example: 880000 },
            busFee: { type: 'number', example: 0 },
            discount: { type: 'number', example: 0 },
            dueDate: { type: 'string', format: 'date', example: '2026-12-10' },
            deductPriorMeal: { type: 'boolean', default: true, example: true },
            creditPeriod: { type: 'string', description: 'Tháng điểm danh đối chiếu (MM-YYYY)', example: '11-2026' },
            dailyMealCreditRate: { type: 'number', description: 'Đơn giá hoàn ăn / 1 ngày nghỉ có phép (bỏ trống tự chia mealFee / 22)', example: 40000 },
            additionalItems: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string', example: 'Đồng phục mùa đông' },
                  amount: { type: 'number', example: 150000 }
                }
              }
            }
          }
        })
      },
      responses: {
        200: {
          description: 'Bảng xem trước tổng tiền & chi tiết khấu trừ tiền ăn từng học sinh (`studentCredits`)',
          content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' })
        }
      }
    }
  },
  '/api/finance/tuition/bulk': {
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, accountant] Phát hành hàng loạt Hóa đơn Học phí đầu tháng (Hỗ trợ ghi đè mức trừ từng học sinh `studentCreditOverrides`)',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['period', 'tuitionBase', 'dueDate'],
          properties: {
            classroomId: { type: 'string', example: '674580a1b2c3d4e5f6000101' },
            applyToAll: { type: 'boolean', example: false },
            period: { type: 'string', example: '12-2026' },
            tuitionBase: { type: 'number', example: 1500000 },
            mealFee: { type: 'number', example: 880000 },
            dueDate: { type: 'string', format: 'date', example: '2026-12-10' },
            deductPriorMeal: { type: 'boolean', example: true },
            creditPeriod: { type: 'string', example: '11-2026' },
            dailyMealCreditRate: { type: 'number', example: 40000 },
            studentCreditOverrides: {
              type: 'object',
              description: 'Map `{ [studentId]: soTienTruTuyChinh }` nếu Kế toán sửa tay trên bảng xem trước',
              additionalProperties: { type: 'number' },
              example: { '674580a1b2c3d4e5f6000301': 150000 }
            }
          }
        })
      },
      responses: {
        201: {
          description: 'Danh sách hóa đơn TuitionFee vừa phát hành trong Transaction',
          content: jsonContent({
            type: 'object',
            properties: {
              message: { type: 'string' },
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_TuitionFee' } }
            }
          })
        },
        409: { description: 'Lớp đã có hóa đơn kỳ này (chống phát hành trùng)', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) }
      }
    }
  },
  '/api/finance/debts': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Báo cáo Công nợ Học phí chưa thu / thu một phần theo lớp & toàn trường',
      parameters: [{ name: 'period', in: 'query', schema: { type: 'string', example: '12-2026' } }, { name: 'classroomId', in: 'query', schema: { type: 'string' } }],
      responses: { 200: { description: 'Danh sách công nợ học phí', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/students': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Tra cứu danh sách học sinh đang theo học gọn nhẹ để lập phiếu thu lẻ giữa tháng',
      parameters: [
        { name: 'classroomId', in: 'query', schema: { type: 'string' } },
        { name: 'search', in: 'query', schema: { type: 'string' } }
      ],
      responses: { 200: { description: 'Danh sách học sinh đang theo học', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/tuition/notify-period': {
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Gửi Thông báo kỳ thu học phí mới (ngữ điệu lịch sự đầu kỳ, chống gửi trùng) tới Phụ huynh',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['period'],
          properties: {
            period: { type: 'string', example: '12-2026' },
            classroomId: { type: 'string' },
            forceResend: { type: 'boolean', default: false }
          }
        })
      },
      responses: { 200: { description: 'Kết quả gửi thông báo kỳ thu học phí', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/debts/remind': {
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Gửi thông báo nhắc đóng học phí / quá hạn tới ứng dụng của Phụ huynh',
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { invoiceIds: { type: 'array', items: { type: 'string' } }, period: { type: 'string', example: '12-2026' } } }) },
      responses: { 200: { description: 'Số lượng phụ huynh đã gửi thông báo nhắc học phí', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/payment': {
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, accountant] Ghi nhận Thu tiền Học phí & Cấp mã Biên lai (chống thu trùng bằng Idempotency-Key)',
      parameters: [
        { name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', example: 'pay-550e8400-e29b-41d4' } }
      ],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['invoiceId', 'amount', 'method'],
          properties: {
            invoiceId: { type: 'string', example: '674580a1b2c3d4e5f6000501' },
            amount: { type: 'number', example: 2410000 },
            method: { type: 'string', enum: ['cash', 'bank_transfer', 'ewallet'], example: 'bank_transfer' },
            txnRef: { type: 'string', description: 'Bắt buộc khi chuyển khoản / ví điện tử', example: 'FT26331998877' },
            note: { type: 'string', example: 'Mẹ chuyển khoản học phí tháng 12' }
          }
        })
      },
      responses: {
        201: {
          description: 'Phiếu thu Payment vừa ghi nhận (cập nhật nguyên tử paidAmount & status trên TuitionFee)',
          content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, message: { type: 'string' }, data: { $ref: '#/components/schemas/DB_Payment' } } })
        }
      }
    }
  },
  '/api/finance/receipt/{paymentId}': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant, parent] Xuất dữ liệu Biên lai thu học phí chi tiết để in phiếu / xem điện tử',
      parameters: [idParam('paymentId', 'ID giao dịch Payment')],
      responses: { 200: { description: 'Thông tin biên lai học phí', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/refund-requests': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Danh sách Đề nghị Hoàn tiền Học phí / Tiền ăn',
      responses: { 200: { description: 'Danh sách TuitionRefundRequest', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_TuitionRefundRequest' } } } }) } }
    },
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, accountant] Lập Đề nghị Hoàn tiền Học phí trình Hiệu trưởng phê duyệt',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_TuitionRefundRequest' }) },
      responses: { 201: { description: 'Đã tạo đề nghị hoàn phí', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/refund-requests/{id}/review': {
    patch: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal] Hiệu trưởng phê duyệt hoặc từ chối Đề nghị Hoàn tiền Học phí',
      parameters: [idParam('id', 'ID đề nghị hoàn phí')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['approved', 'rejected'] }, reviewNote: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã duyệt đề nghị hoàn phí', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/refund-requests/{id}/pay': {
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, accountant] Xác nhận thực chi tiền hoàn học phí & tự động ghi nhận vào Sổ quỹ',
      parameters: [idParam('id', 'ID đề nghị hoàn phí đã duyệt')],
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { method: { type: 'string', enum: ['cash', 'bank_transfer'] }, txnRef: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã chi hoàn phí thành công', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/operating-expense-requests': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Danh sách Phiếu đề nghị duyệt chi vận hành (Điện, nước, sự kiện, sửa chữa...)',
      responses: { 200: { description: 'Danh sách OperatingExpenseRequest', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_OperatingExpenseRequest' } } } }) } }
    },
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[accountant] Kế toán lập Phiếu đề nghị chi vận hành trình Hiệu trưởng duyệt',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_OperatingExpenseRequest' }) },
      responses: { 201: { description: 'Đã gửi đề nghị duyệt chi', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/operating-expense-requests/{id}/review': {
    patch: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal] Hiệu trưởng phê duyệt hoặc từ chối Phiếu đề nghị chi vận hành',
      parameters: [idParam('id', 'ID phiếu đề nghị chi')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['approved', 'rejected'] }, note: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã duyệt đề nghị chi vận hành', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/operating-expenses': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Danh sách Chứng từ Chi vận hành thực tế trong kỳ',
      parameters: [{ name: 'month', in: 'query', schema: { type: 'string', example: '2026-12' } }],
      responses: { 200: { description: 'Danh sách OperatingExpense', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_OperatingExpense' } } } }) } }
    },
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[accountant] Ghi sổ Chứng từ Chi vận hành đã được duyệt vào Sổ quỹ',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_OperatingExpense' }) },
      responses: { 201: { description: 'Đã ghi sổ chi vận hành', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/cashbook': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Sổ quỹ đối soát Tổng Thu – Tổng Chi (Học phí, Hoàn phí, Mua sắm, Chi vận hành, Lương)',
      parameters: [
        { name: 'month', in: 'query', description: 'YYYY-MM (VD: 2026-12)', schema: { type: 'string', example: '2026-12' } }
      ],
      responses: {
        200: { description: 'Tổng hợp dòng tiền thu/chi và biên bản đối soát tiền mặt', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) }
      }
    }
  },
  '/api/finance/cashbook/reconciliation': {
    put: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, accountant] Lưu Biên bản kiểm quỹ & đối soát tiền mặt cuối ngày',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_DailyCashReconciliation' }) },
      responses: { 200: { description: 'Đã lưu biên bản đối soát quỹ ngày', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/accounting-period/{month}/close': {
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal] Khóa sổ Kỳ kế toán tháng (chặn mọi thay đổi chứng từ lùi vào kỳ đã khóa)',
      parameters: [{ name: 'month', in: 'path', required: true, schema: { type: 'string', example: '2026-11' } }],
      requestBody: {
        required: true,
        content: jsonContent({ type: 'object', properties: { reason: { type: 'string', example: 'Chốt sổ quyết toán tháng 11/2026' } } })
      },
      responses: { 200: { description: 'Đã khóa sổ kỳ kế toán', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_AccountingPeriod' } } }) } }
    }
  },
  '/api/finance/accounting-period/{month}/reopen': {
    post: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal] Mở khóa lại Kỳ kế toán tháng (ghi nhận lý do kiểm toán bắt buộc)',
      parameters: [{ name: 'month', in: 'path', required: true, schema: { type: 'string', example: '2026-11' } }],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['reason'], properties: { reason: { type: 'string', example: 'Bổ sung chứng từ điều chỉnh cuối kỳ' } } }) },
      responses: { 200: { description: 'Đã mở lại kỳ kế toán', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/finance/export/accounting-report': {
    get: {
      tags: ['10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)'],
      summary: '[admin, principal, accountant] Xuất Báo cáo Quyết toán Kế toán & Sổ quỹ tháng ra Excel (.xlsx)',
      parameters: [{ name: 'month', in: 'query', required: true, schema: { type: 'string', example: '2026-12' } }],
      responses: { 200: { description: 'Tập tin Excel (.xlsx)', content: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { schema: { type: 'string', format: 'binary' } } } } }
    }
  }
};

module.exports = { swaggerPathsPart2 };
