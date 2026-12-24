'use strict';

/**
 * @fileoverview Đặc tả OpenAPI 3.0.3 cho Đăng nhập hợp nhất 1 bước (không cần nhập Mã trường),
 * Chính sách mật khẩu >= 10 ký tự, Quên mật khẩu, Bảo mật 2 lớp (2FA/MFA) và toàn bộ API SuperAdmin
 * (bao gồm Dọn dữ liệu / Xóa trắng trường về 0 / Xóa vĩnh viễn Trường kèm Nhật ký Kiểm toán IP, Tách trùng TK toàn hệ thống).
 */

const { jsonContent, standardErrorResponses, pathParam, queryParam, paginationQueryParams, op } = require('./swaggerHelpers');

const TAG_SYSTEM_DB = '00. Hệ thống & Từ điển Database';
const TAG_AUTH = '01. Xác thực & Phiên đăng nhập (Auth)';
const TAG_SUPERADMIN = '02. Quản trị Tổng Đa Trường (SuperAdmin)';

const schoolIdParam = pathParam('id', 'ObjectId của Trường học (`Tenant._id`)');
const campusIdParam = pathParam('campusId', 'Mã hoặc ID của Phân hiệu trong trường', 'CS-02');

const swaggerAuthAndSuperAdminPaths = {
  // 00. Tải đặc tả OpenAPI JSON trực tiếp
  '/api-docs.json': { get: op({ tag: TAG_SYSTEM_DB, summary: 'Tải tệp đặc tả OpenAPI 3.0.3 định dạng JSON chuẩn (Import vào Postman / Apidog / Insomnia)', security: [] }) },
  '/api/openapi.json': { get: op({ tag: TAG_SYSTEM_DB, summary: 'Bí danh tải đặc tả OpenAPI 3.0.3 JSON tại /api/openapi.json', security: [] }) },

  // 01. Xác thực hợp nhất 1 bước, Quên mật khẩu & 2FA
  '/api/auth/login': {
    post: {
      tags: [TAG_AUTH],
      summary: 'Đăng nhập hợp nhất 1 bước (Tự động nhận diện Trường & Vai trò — KHÔNG cần nhập Mã trường)',
      description:
        'Cổng đăng nhập duy nhất của Kindexa v3.1 cho mọi đối tượng (dựa trên tính duy nhất toàn hệ thống của `username`, `email` và `SĐT nhân sự`):\n\n' +
        '- **Admin Tổng Đa Trường (`PlatformAdmin`)**: Nhập `username` hoặc `email` quản trị nền tảng → nếu bật 2FA trả về `mfaRequired: true` + `mfaChallengeToken`; hoàn tất xác thực trả `isSuperAdmin: true`.\n' +
        '- **Quản trị trường, Hiệu trưởng, HR, Kế toán, Bếp trưởng, Giáo viên, Bảo vệ**: Chỉ cần nhập `username` hoặc `email` + `password` (không cần `schoolCode`). Nếu là lần đăng nhập đầu bằng mật khẩu tạm trên Phiếu bàn giao, cờ `user.mustChangePassword = true` yêu cầu đổi mật khẩu cá nhân (tối thiểu 10 ký tự).\n' +
        '- **Phụ huynh học sinh**: Nhập `username`, `Số điện thoại` hoặc `Email` + `password` (trường hợp 1 SĐT có con ở nhiều trường khác nhau có thể truyền tùy chọn `schoolCode` để chọn trường đích).',
      security: [],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['username', 'password'],
          properties: {
            username: { type: 'string', description: 'Tên đăng nhập, Email hoặc Số điện thoại Phụ huynh (duy nhất toàn hệ thống cho nhân sự)', example: 'admin_fpt' },
            password: { type: 'string', format: 'password', description: 'Mật khẩu (tối thiểu 10 ký tự theo chính sách bảo mật mới)', example: 'Kindexa@2026!' },
            schoolCode: { type: 'string', description: 'Tùy chọn (không bắt buộc — chỉ dùng khi Phụ huynh có cùng SĐT theo học tại 2 trường khác nhau)', example: '' }
          }
        })
      },
      responses: {
        200: {
          description: 'Đăng nhập thành công (hoặc yêu cầu bước 2FA `mfaRequired: true`)',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              message: { type: 'string', example: 'Đăng nhập thành công' },
              token: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' },
              mfaRequired: { type: 'boolean', example: false },
              mfaChallengeToken: { type: 'string', nullable: true, example: null },
              user: { $ref: '#/components/schemas/DB_User' },
              tenant: { $ref: '#/components/schemas/DB_Tenant' }
            }
          })
        },
        401: standardErrorResponses[401],
        429: { description: 'Tạm khóa chống dò mật khẩu sau nhiều lần đăng nhập sai liên tiếp', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) }
      }
    }
  },
  '/api/auth/me/password': {
    post: op({
      tag: TAG_AUTH,
      summary: 'Đổi mật khẩu cá nhân (Chính sách mật khẩu mạnh >= 10 ký tự, chặn mật khẩu phổ biến & trùng tên tài khoản)',
      description: 'Tự động xóa cờ `mustChangePassword` ở lần đăng nhập đầu tiên và tăng `authVersion` để thu hồi các phiên đăng nhập cũ.',
      bodySchema: {
        type: 'object',
        required: ['currentPassword', 'newPassword'],
        properties: {
          currentPassword: { type: 'string', format: 'password', example: 'TamThoi@9821' },
          newPassword: { type: 'string', format: 'password', minLength: 10, example: 'MatKhauCaNhan@2026!' }
        }
      }
    })
  },
  '/api/auth/forgot-password': {
    post: op({
      tag: TAG_AUTH,
      summary: 'Yêu cầu khôi phục mật khẩu qua Email (Chống dò quét sự tồn tại của tài khoản — Anti-Enumeration)',
      description: 'Luôn trả về thông báo đồng nhất `200 OK` bất kể tài khoản/email có tồn tại hay không; nếu khớp email đã xác thực sẽ gửi mã/liên kết đặt lại mật khẩu có thời hạn.',
      security: [],
      bodySchema: {
        type: 'object',
        required: ['identifier'],
        properties: {
          identifier: { type: 'string', description: 'Tên tài khoản hoặc địa chỉ Email đã đăng ký', example: 'lananh@hoanang.edu.vn' }
        }
      }
    })
  },
  '/api/auth/reset-password': {
    post: op({
      tag: TAG_AUTH,
      summary: 'Đặt lại mật khẩu mới bằng Mã xác nhận / Token khôi phục (Yêu cầu >= 10 ký tự)',
      security: [],
      bodySchema: {
        type: 'object',
        required: ['token', 'newPassword'],
        properties: {
          token: { type: 'string', description: 'Token hoặc mã OTP khôi phục nhận qua Email' },
          newPassword: { type: 'string', format: 'password', minLength: 10, example: 'MatKhauMoiAnToan@2026' }
        }
      }
    })
  },
  '/api/auth/mfa/send-email': {
    post: op({
      tag: TAG_AUTH,
      summary: 'Gửi mã OTP 6 chữ số qua Email cho bước xác thực 2 lớp (2FA) của tài khoản trường',
      security: [],
      bodySchema: { type: 'object', required: ['mfaChallengeToken'], properties: { mfaChallengeToken: { type: 'string' } } }
    })
  },
  '/api/auth/verify-mfa': {
    post: op({
      tag: TAG_AUTH,
      summary: 'Xác minh mã 2FA (Ứng dụng Authenticator TOTP hoặc Email OTP) để hoàn tất nhận JWT',
      security: [],
      bodySchema: {
        type: 'object',
        required: ['mfaChallengeToken', 'otpCode'],
        properties: {
          mfaChallengeToken: { type: 'string' },
          otpCode: { type: 'string', example: '482910' }
        }
      }
    })
  },
  '/api/auth/me/2fa/toggle': {
    post: op({
      tag: TAG_AUTH,
      summary: 'Bật / Tắt xác thực 2 bước (2FA qua Email OTP) cho tài khoản cá nhân trong trường',
      bodySchema: {
        type: 'object',
        required: ['enabled', 'currentPassword'],
        properties: {
          enabled: { type: 'boolean', example: true },
          currentPassword: { type: 'string', format: 'password' }
        }
      }
    })
  },
  '/api/auth/register': {
    post: op({
      tag: TAG_AUTH,
      summary: '[ĐÃ ĐÓNG BẢO MẬT] Cổng tự đăng ký công khai đã khóa — Tài khoản do Nhà trường / SuperAdmin cấp tập trung',
      deprecated: true,
      security: [],
      bodyRequired: false
    })
  },
  '/api/auth/registration-classrooms': {
    get: op({
      tag: TAG_AUTH,
      summary: '[ĐÃ ĐÓNG BẢO MẬT] Danh sách lớp đăng ký công khai đã ngừng sử dụng',
      deprecated: true,
      security: []
    })
  },

  // Platform Control Plane v1
  '/api/v1/platform/auth/login': {
    post: op({
      tag: TAG_SUPERADMIN,
      summary: 'Đăng nhập Control Plane v1 dành riêng cho PlatformAdmin',
      security: [],
      bodySchema: { type: 'object', required: ['username', 'password'], properties: { username: { type: 'string' }, password: { type: 'string' } } }
    })
  },
  '/api/v1/platform/auth/verify-mfa': {
    post: op({
      tag: TAG_SUPERADMIN,
      summary: 'Xác thực mã 2FA cho PlatformAdmin trên nhánh Control Plane v1',
      security: [],
      bodySchema: { type: 'object', required: ['mfaChallengeToken', 'otpCode'], properties: { mfaChallengeToken: { type: 'string' }, otpCode: { type: 'string' } } }
    })
  },
  '/api/v1/platform/auth/me': {
    get: op({ tag: TAG_SUPERADMIN, summary: 'Lấy thông tin phiên PlatformAdmin hiện tại (Control Plane v1)' })
  },
  '/api/v1/platform/tenants': {
    get: op({ tag: TAG_SUPERADMIN, summary: 'Danh sách Tenant trên Control Plane v1', params: paginationQueryParams }),
    post: op({ tag: TAG_SUPERADMIN, summary: 'Khởi tạo Tenant mới qua Control Plane v1', bodySchema: { type: 'object', required: ['code', 'name'], properties: { code: { type: 'string' }, name: { type: 'string' } } } })
  },
  '/api/v1/platform/tenants/{id}/status': {
    patch: op({ tag: TAG_SUPERADMIN, summary: 'Đổi trạng thái hoạt động của Tenant trên Control Plane v1', params: [schoolIdParam], bodySchema: { type: 'object', properties: { status: { type: 'string', enum: ['active', 'suspended'] } } } })
  },

  // 02. SuperAdmin (/api/multi-school/*): 2FA, Chống trùng TK toàn cục, Phân hiệu, Dọn dữ liệu / Xóa trắng / Xóa trường & Audit IP
  '/api/multi-school/mfa/send-email': {
    post: op({ tag: TAG_SUPERADMIN, summary: 'Gửi mã OTP Email cho bước đăng nhập 2FA của SuperAdmin', security: [], bodySchema: { type: 'object', required: ['mfaChallengeToken'], properties: { mfaChallengeToken: { type: 'string' } } } })
  },
  '/api/multi-school/verify-mfa': {
    post: op({ tag: TAG_SUPERADMIN, summary: 'Xác thực mã 2FA (TOTP / Email OTP) bắt buộc của SuperAdmin', security: [], bodySchema: { type: 'object', required: ['mfaChallengeToken', 'otpCode'], properties: { mfaChallengeToken: { type: 'string' }, otpCode: { type: 'string' } } } })
  },
  '/api/multi-school/me/profile': {
    put: op({ tag: TAG_SUPERADMIN, summary: 'Cập nhật họ tên, email và thông tin liên hệ của tài khoản SuperAdmin hiện tại', bodySchema: { type: 'object', properties: { fullName: { type: 'string' }, email: { type: 'string' } } } })
  },
  '/api/multi-school/me/2fa/setup': { post: op({ tag: TAG_SUPERADMIN, summary: 'Khởi tạo khóa bí mật & mã TOTP Authenticator cho SuperAdmin', bodyRequired: false }) },
  '/api/multi-school/me/2fa/enable': { post: op({ tag: TAG_SUPERADMIN, summary: 'Kích hoạt chính thức 2FA TOTP sau khi nhập mã xác nhận 6 số', bodySchema: { type: 'object', required: ['otpCode'], properties: { otpCode: { type: 'string' } } } }) },
  '/api/multi-school/me/2fa/email/setup': { post: op({ tag: TAG_SUPERADMIN, summary: 'Gửi mã thử nghiệm để thiết lập kênh 2FA qua Email cho SuperAdmin', bodyRequired: false }) },
  '/api/multi-school/me/2fa/email/enable': { post: op({ tag: TAG_SUPERADMIN, summary: 'Kích hoạt kênh 2FA qua Email cho SuperAdmin', bodySchema: { type: 'object', required: ['otpCode'], properties: { otpCode: { type: 'string' } } } }) },
  '/api/multi-school/me/2fa/method': { patch: op({ tag: TAG_SUPERADMIN, summary: 'Chuyển đổi phương thức 2FA ưu tiên (`totp` hoặc `email`) của SuperAdmin', bodySchema: { type: 'object', properties: { method: { type: 'string', enum: ['totp', 'email'] } } } }) },
  '/api/multi-school/me/2fa/disable': { post: op({ tag: TAG_SUPERADMIN, summary: 'Tắt 2FA (nếu chính sách nền tảng cho phép) kèm xác thực mật khẩu hiện tại', bodySchema: { type: 'object', required: ['password'], properties: { password: { type: 'string' } } } }) },

  '/api/multi-school/accounts/check-availability': {
    get: op({
      tag: TAG_SUPERADMIN,
      summary: 'Kiểm tra tức thời Tên đăng nhập, Email, SĐT nhân viên đã tồn tại trên toàn hệ thống hay chưa',
      params: [
        queryParam('username', 'Tên tài khoản cần kiểm tra toàn cục'),
        queryParam('email', 'Email cần kiểm tra toàn cục'),
        queryParam('phone', 'Số điện thoại nhân viên cần kiểm tra toàn cục'),
        queryParam('excludeUserId', 'Bỏ qua chính User đang sửa')
      ]
    })
  },
  '/api/multi-school/accounts/duplicates': {
    get: op({ tag: TAG_SUPERADMIN, summary: 'Rà quét danh sách các tài khoản cũ bị trùng Username / Email / SĐT nhân viên giữa các trường' })
  },
  '/api/multi-school/accounts/duplicates/separate': {
    post: op({
      tag: TAG_SUPERADMIN,
      summary: 'Tách tự động hoặc đổi định danh các tài khoản bị trùng chéo giữa các trường để đảm bảo đăng nhập 1 bước duy nhất',
      bodySchema: { type: 'object', properties: { dryRun: { type: 'boolean', default: false } } },
      bodyRequired: false
    })
  },

  // Quản lý Phân hiệu của từng Trường từ góc nhìn SuperAdmin
  '/api/multi-school/schools/{id}/campuses': {
    get: op({ tag: TAG_SUPERADMIN, summary: 'Xem danh sách Phân hiệu (Cơ sở) và hạn mức gói Add-on Phân hiệu của 1 Trường', params: [schoolIdParam] }),
    post: op({
      tag: TAG_SUPERADMIN,
      summary: 'Mở thêm Phân hiệu mới cho Trường học (Kiểm tra theo hạn mức gói Add-on Phân hiệu)',
      params: [schoolIdParam],
      bodySchema: { type: 'object', required: ['name'], properties: { code: { type: 'string', example: 'CS-02' }, name: { type: 'string', example: 'Cơ sở 2 - Mỹ Đình' }, address: { type: 'string' }, phone: { type: 'string' } } }
    })
  },
  '/api/multi-school/schools/{id}/campuses/{campusId}': {
    put: op({ tag: TAG_SUPERADMIN, summary: 'Cập nhật thông tin Phân hiệu của Trường', params: [schoolIdParam, campusIdParam], bodySchema: { type: 'object', properties: { name: { type: 'string' }, address: { type: 'string' }, phone: { type: 'string' } } } }),
    delete: op({ tag: TAG_SUPERADMIN, summary: 'Xóa Phân hiệu chưa phát sinh dữ liệu ràng buộc', params: [schoolIdParam, campusIdParam] })
  },
  '/api/multi-school/schools/{id}/campuses/{campusId}/lock': {
    patch: op({ tag: TAG_SUPERADMIN, summary: 'Khóa / Mở khóa hoạt động của 1 Phân hiệu trong Trường', params: [schoolIdParam, campusIdParam], bodySchema: { type: 'object', properties: { isLocked: { type: 'boolean' }, reason: { type: 'string' } } } })
  },
  '/api/multi-school/schools/{id}/status': {
    patch: op({ tag: TAG_SUPERADMIN, summary: 'Tạm ngưng / Kích hoạt lại trạng thái hoạt động của Trường học', params: [schoolIdParam], bodySchema: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['active', 'suspended'] }, reason: { type: 'string' } } } })
  },

  // Dọn dữ liệu phát sinh / Xóa trắng trường về số 0 / Xóa vĩnh viễn Trường kèm Nhật ký IP
  '/api/multi-school/schools/{id}/purge-preview': {
    get: op({
      tag: TAG_SUPERADMIN,
      summary: 'Xem trước số lượng bản ghi bị ảnh hưởng trên 79 bảng trước khi Dọn dữ liệu / Xóa trắng / Xóa trường',
      params: [schoolIdParam]
    })
  },
  '/api/multi-school/schools/purge-preview': {
    post: op({
      tag: TAG_SUPERADMIN,
      summary: 'Xem trước tổng hợp tác động dữ liệu cho 1 hoặc nhiều trường được chọn cùng lúc',
      bodySchema: {
        type: 'object',
        required: ['schoolIds'],
        properties: {
          schoolIds: { type: 'array', items: { type: 'string' }, example: ['674580a1b2c3d4e5f6000001'] },
          mode: { type: 'string', enum: ['CLEAN_TRANSACTIONS', 'WIPE_BLANK', 'DELETE_SCHOOL'], example: 'CLEAN_TRANSACTIONS' }
        }
      }
    })
  },
  '/api/multi-school/schools/purge': {
    post: op({
      tag: TAG_SUPERADMIN,
      summary: 'Thực thi Dọn dữ liệu phát sinh / Xóa trắng về 0 / Xóa vĩnh viễn Trường (Yêu cầu xác nhận mã, mật khẩu SuperAdmin & ghi Log IP)',
      description:
        'Hỗ trợ 3 chế độ an toàn:\n' +
        '1. `CLEAN_TRANSACTIONS`: Xóa giao dịch phát sinh (điểm danh, phiếu thu, chấm công, thực đơn, lưu mẫu...), giữ nguyên Học sinh, Lớp, Nhân sự & Tài khoản (ghi log `CLEAN_SCHOOL_TRANSACTIONS`).\n' +
        '2. `WIPE_BLANK`: Reset trường về số 0, chỉ giữ lại vỏ Trường, Phân hiệu, Gói bản quyền và Tài khoản Admin trường gốc (ghi log `WIPE_SCHOOL_BLANK`).\n' +
        '3. `DELETE_SCHOOL`: Xóa vĩnh viễn 100% dữ liệu trên 79 bảng cùng hồ sơ Trường; lưu vết bất biến `DELETE_SCHOOL_PERMANENTLY` vào `PlatformAuditLog` kèm **Ai thực hiện, Lý do, Thời gian GMT+7, Địa chỉ IP & User-Agent**.',
      bodySchema: { $ref: '#/components/schemas/SuperAdminSchoolPurgeRequest' }
    })
  },
  '/api/multi-school/schools/{id}': {
    delete: op({
      tag: TAG_SUPERADMIN,
      summary: 'Xóa vĩnh viễn 1 Trường học theo ID (Bắt buộc kèm lý do, mã xác nhận & mật khẩu SuperAdmin, ghi Nhật ký Kiểm toán IP)',
      params: [schoolIdParam],
      bodySchema: {
        type: 'object',
        required: ['confirmText', 'superAdminPassword', 'reason'],
        properties: {
          confirmText: { type: 'string', description: 'Gõ chính xác Mã trường (VD: `TRG-DEMO-01`)', example: 'TRG-DEMO-01' },
          superAdminPassword: { type: 'string', format: 'password', description: 'Mật khẩu chính chủ SuperAdmin hiện tại' },
          reason: { type: 'string', minLength: 5, example: 'Xóa trường thử nghiệm sau khi nghiệm thu UAT theo biên bản bàn giao.' }
        }
      }
    })
  },
  '/api/multi-school/audit-logs': {
    get: op({
      tag: TAG_SUPERADMIN,
      summary: 'Tra cứu Nhật ký Kiểm toán Hệ thống SuperAdmin (Ghi đầy đủ Người thao tác, Hành động, Lý do, Thời gian GMT+7 & Địa chỉ IP)',
      params: [
        ...paginationQueryParams,
        queryParam('action', 'Lọc theo mã hành động (VD: `CLEAN_SCHOOL_TRANSACTIONS`, `WIPE_SCHOOL_BLANK`, `DELETE_SCHOOL_PERMANENTLY`)'),
        queryParam('search', 'Tìm theo tên người thực hiện, mã trường, lý do hoặc Địa chỉ IP (`ipAddress`)')
      ]
    })
  },
  '/api/multi-school/settings/test-email': {
    post: op({
      tag: TAG_SUPERADMIN,
      summary: 'Gửi email kiểm thử cấu hình máy chủ SMTP hệ thống (SPF / DKIM / OTP & Thông báo)',
      bodySchema: { type: 'object', required: ['toEmail'], properties: { toEmail: { type: 'string', example: 'admin@chaosin3d.io.vn' } } }
    })
  },
  '/api/multi-school/nutrition/menu-templates/{id}/status': {
    patch: op({
      tag: TAG_SUPERADMIN,
      summary: 'Ngừng áp dụng hoặc Áp dụng lại Bộ Thực đơn Tuần Mẫu trong danh sách gợi ý của các trường (NUT-07)',
      params: [pathParam('id', 'ObjectId Bộ Thực đơn Tuần Mẫu (`MenuTemplate._id`)')],
      bodySchema: { type: 'object', properties: { status: { type: 'string', enum: ['active', 'inactive'], example: 'inactive' } } }
    })
  }
};

module.exports = { swaggerAuthAndSuperAdminPaths };
