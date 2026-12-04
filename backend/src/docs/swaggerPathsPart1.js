'use strict';

/**
 * @fileoverview Đặc tả chi tiết API Phần 1 (Tags 00 → 07):
 * - 00. Hệ thống & Sức khỏe máy chủ (Health & Database Dictionary)
 * - 01. Xác thực & Phiên đăng nhập (Auth)
 * - 02. Quản trị Tổng Đa Trường (SuperAdmin)
 * - 03. Trường, Phân hiệu & Tài khoản (Campuses & Accounts)
 * - 04. Lớp học (Classrooms)
 * - 05. Học sinh, Y tế & Nhập Excel (Students)
 * - 06. Điểm danh & Đơn xin nghỉ học (Attendance)
 * - 07. Đón trả trẻ 1 chạm & Trực cổng OTP (Pickups & Guard)
 */

const jsonContent = (schema, example) => ({
  'application/json': {
    schema,
    ...(example !== undefined ? { example } : {})
  }
});

const standardErrorResponses = {
  400: {
    description: 'Dữ liệu đầu vào hoặc định dạng ID không hợp lệ',
    content: jsonContent(
      { $ref: '#/components/schemas/ApiErrorResponse' },
      { success: false, message: 'Mã định danh dữ liệu không hợp lệ.' }
    )
  },
  401: {
    description: 'Chưa đăng nhập hoặc JWT Token đã hết hạn / bị thu hồi',
    content: jsonContent(
      { $ref: '#/components/schemas/ApiErrorResponse' },
      { success: false, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' }
    )
  },
  403: {
    description: 'Không đủ quyền vai trò (Role) hoặc khác ngữ cảnh Trường học (Multi-Tenant)',
    content: jsonContent(
      { $ref: '#/components/schemas/ApiErrorResponse' },
      { success: false, message: 'Bạn không có quyền thực hiện chức năng này.' }
    )
  },
  422: {
    description: 'Vi phạm quy tắc kiểm tra dữ liệu nghiệp vụ (Validation)',
    content: jsonContent(
      { $ref: '#/components/schemas/ApiErrorResponse' },
      { success: false, message: 'Dữ liệu nhập vào chưa hợp lệ hoặc thiếu trường bắt buộc.' }
    )
  }
};

const idParam = (name = 'id', description = 'MongoDB ObjectId (24 ký tự hex)') => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'string', pattern: '^[0-9a-fA-F]{24}$', example: '674580a1b2c3d4e5f6000101' }
});

const swaggerPathsPart1 = {
  // ============================================================================
  // 00. HỆ THỐNG & TỪ ĐIỂN DATABASE
  // ============================================================================
  '/api/health': {
    get: {
      tags: ['00. Hệ thống & Từ điển Database'],
      summary: 'Kiểm tra trạng thái hoạt động của máy chủ (Health Check)',
      security: [],
      responses: {
        200: {
          description: 'Máy chủ đang hoạt động bình thường',
          content: jsonContent(
            {
              type: 'object',
              properties: {
                status: { type: 'string', example: 'OK' },
                mode: { type: 'string', example: 'saas_phase1a' },
                message: { type: 'string', example: 'SaaS Control Plane 1A Active' }
              }
            }
          )
        }
      }
    }
  },
  '/api/docs/database': {
    get: {
      tags: ['00. Hệ thống & Từ điển Database'],
      summary: 'Tra cứu toàn bộ Từ điển Cơ sở dữ liệu 7 Phân vùng (Collections, Khóa ngoại & Indexes)',
      description:
        'Trả về cấu trúc tổng thể toàn bộ các bảng MongoDB theo 7 phân vùng kiến trúc (`zone1_system` → `zone7_reporting`), ' +
        'danh sách khóa ngoại (`ref`) giữa các bảng và các chỉ mục (`unique` / `tenantId`) để lập trình viên nắm bắt nhanh toàn bộ DB.',
      security: [],
      responses: {
        200: {
          description: 'Danh sách phân vùng và bảng dữ liệu',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              totalZones: { type: 'integer', example: 7 },
              totalCollections: { type: 'integer', example: 74 },
              zones: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    zoneFolder: { type: 'string', example: 'zone3_school' },
                    zoneTitle: { type: 'string', example: 'Zone 3 — Học sinh, Lớp học, Điểm danh & Đón trả (School Core)' },
                    zoneSummary: { type: 'string' },
                    collectionCount: { type: 'integer', example: 12 },
                    collections: { type: 'array', items: { type: 'object' } }
                  }
                }
              }
            }
          })
        }
      }
    }
  },

  // ============================================================================
  // 01. XÁC THỰC & PHIÊN ĐĂNG NHẬP (SCHOOL AUTH)
  // ============================================================================
  '/api/auth/login': {
    post: {
      tags: ['01. Xác thực & Phiên đăng nhập (Auth)'],
      summary: 'Đăng nhập hợp nhất 1 luồng (Để trống schoolCode = Admin Tổng Đa Trường; Có schoolCode = Tài khoản Trường)',
      description:
        '- **Admin Tổng Đa Trường (`PlatformAdmin`)**: Để trống `schoolCode` (`""` hoặc lược bỏ) + `username` (mặc định tự tạo khi DB trống: `admin` / `123456`) → trả về `isSuperAdmin: true`, vào giao diện `/multi-school` để tạo trường mới và cấp tài khoản riêng cho từng trường.\n' +
        '- **Nhân sự từng trường**: Nhập `schoolCode` (VD: `HOANANG-A`) + `username` + `password` của trường đó.\n' +
        '- **Phụ huynh học sinh**: Tài khoản tự động tạo khi thêm học sinh/nhập Excel với `schoolCode` + `username = Số điện thoại` (VD: `0912345678`) và `password` mặc định lần đầu là `123456`.\n' +
        '- Sao chép trường `token` trả về rồi bấm nút **Authorize** màu xanh lá để gọi thử mọi API bên dưới.',
      security: [],
      requestBody: {
        required: true,
        content: jsonContent(
          {
            type: 'object',
            required: ['username', 'password'],
            properties: {
              schoolCode: {
                type: 'string',
                description: 'Để trống ("") nếu đăng nhập Admin Tổng Đa Trường; nhập mã trường (VD: HOANANG-A) nếu đăng nhập tài khoản trường',
                example: ''
              },
              username: { type: 'string', description: 'Tài khoản Admin Tổng (admin), tài khoản trường hoặc SĐT Phụ huynh', example: 'admin' },
              password: { type: 'string', format: 'password', example: '123456' }
            }
          }
        )
      },
      responses: {
        200: {
          description: 'Đăng nhập thành công, trả về JWT Bearer Token kèm thông tin User & Trường (Tenant)',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              message: { type: 'string', example: 'Đăng nhập thành công' },
              token: { type: 'string', description: 'JWT Bearer Token gắn vào header Authorization', example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' },
              user: { $ref: '#/components/schemas/DB_User' },
              tenant: {
                type: 'object',
                properties: {
                  _id: { type: 'string', example: '674580a1b2c3d4e5f6000001' },
                  code: { type: 'string', example: 'HOANANG-A' },
                  name: { type: 'string', example: 'Trường Mầm non Hoa Nắng - Cơ sở A' },
                  status: { type: 'string', example: 'active' }
                }
              }
            }
          })
        },
        401: standardErrorResponses[401]
      }
    }
  },
  '/api/auth/me': {
    get: {
      tags: ['01. Xác thực & Phiên đăng nhập (Auth)'],
      summary: 'Lấy hồ sơ người dùng hiện tại, danh sách quyền hạn và thông tin trường đang đăng nhập',
      responses: {
        200: {
          description: 'Thông tin phiên đăng nhập hiện tại',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: { $ref: '#/components/schemas/DB_User' },
              tenant: { $ref: '#/components/schemas/DB_Tenant' }
            }
          })
        },
        401: standardErrorResponses[401]
      }
    }
  },
  '/api/auth/me/profile': {
    get: {
      tags: ['01. Xác thực & Phiên đăng nhập (Auth)'],
      summary: 'Xem chi tiết hồ sơ cá nhân, liên hệ khẩn cấp và thông tin công tác của người đang đăng nhập',
      responses: {
        200: { description: 'Hồ sơ cá nhân chi tiết', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) },
        401: standardErrorResponses[401]
      }
    },
    put: {
      tags: ['01. Xác thực & Phiên đăng nhập (Auth)'],
      summary: 'Cập nhật thông tin cá nhân, số điện thoại, địa chỉ & người liên hệ khẩn cấp',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          properties: {
            fullName: { type: 'string', example: 'Nguyễn Lan Anh' },
            phone: { type: 'string', example: '0901234567' },
            email: { type: 'string', example: 'lananh@hoanang.edu.vn' },
            address: { type: 'string', example: 'Cầu Giấy, Hà Nội' },
            emergencyContactName: { type: 'string', example: 'Trần Văn Nam' },
            emergencyContactPhone: { type: 'string', example: '0912345678' }
          }
        })
      },
      responses: {
        200: { description: 'Đã cập nhật hồ sơ cá nhân', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) }
      }
    }
  },
  '/api/auth/me/password': {
    post: {
      tags: ['01. Xác thực & Phiên đăng nhập (Auth)'],
      summary: 'Đổi mật khẩu cá nhân của tài khoản đang đăng nhập',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['currentPassword', 'newPassword'],
          properties: {
            currentPassword: { type: 'string', example: '123456' },
            newPassword: { type: 'string', minLength: 6, example: 'MatKhauMoi@2026' }
          }
        })
      },
      responses: {
        200: {
          description: 'Đổi mật khẩu thành công (tăng authVersion để vô hiệu các phiên cũ)',
          content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' })
        },
        400: standardErrorResponses[400],
        401: standardErrorResponses[401]
      }
    }
  },
  '/api/auth/logout': {
    post: {
      tags: ['01. Xác thực & Phiên đăng nhập (Auth)'],
      summary: 'Đăng xuất và thu hồi phiên JWT hiện tại (lưu vào bảng RevokedSession)',
      responses: {
        200: {
          description: 'Đã đăng xuất an toàn',
          content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' })
        }
      }
    }
  },

  // ============================================================================
  // 02. QUẢN TRỊ TỔNG ĐA TRƯỜNG & THƯ VIỆN DINH DƯỠNG CHUẨN (SUPERADMIN)
  // ============================================================================
  '/api/multi-school/public-meta': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: 'Lấy cấu hình nhận diện công khai của nền tảng phục vụ màn hình Đăng nhập',
      security: [],
      responses: {
        200: { description: 'Thông tin nền tảng công khai', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) }
      }
    }
  },
  '/api/multi-school/login': {
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: 'Đăng nhập trực tiếp cổng Quản trị Tổng Đa Trường (Mặc định khởi tạo: admin / 123456)',
      security: [],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['username', 'password'],
          properties: {
            username: { type: 'string', example: 'admin' },
            password: { type: 'string', example: '123456' }
          }
        })
      },
      responses: {
        200: {
          description: 'Trả về PlatformAdmin JWT Token (dùng cho các API /api/multi-school/*)',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              isSuperAdmin: { type: 'boolean', example: true },
              token: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' },
              user: { $ref: '#/components/schemas/DB_PlatformAdmin' }
            }
          })
        },
        401: standardErrorResponses[401]
      }
    }
  },
  '/api/multi-school/me': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Lấy thông tin phiên đăng nhập hiện tại của Quản trị Tổng Đa Trường',
      responses: {
        200: { description: 'Thông tin PlatformAdmin', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { $ref: '#/components/schemas/DB_PlatformAdmin' } } }) }
      }
    }
  },
  '/api/multi-school/me/password': {
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Đổi mật khẩu và/hoặc tên đăng nhập của tài khoản Admin Tổng Đa Trường',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['currentPassword', 'newPassword'],
          properties: {
            newUsername: { type: 'string', example: 'admin' },
            currentPassword: { type: 'string', example: '123456' },
            newPassword: { type: 'string', minLength: 6, example: 'AdminTong@2026' }
          }
        })
      },
      responses: {
        200: {
          description: 'Cập nhật mật khẩu Admin Tổng thành công, trả về JWT Token mới',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              message: { type: 'string' },
              token: { type: 'string' },
              user: { $ref: '#/components/schemas/DB_PlatformAdmin' }
            }
          })
        },
        401: standardErrorResponses[401],
        422: standardErrorResponses[422]
      }
    }
  },
  '/api/multi-school/schools': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Xem tổng quan toàn bộ chuỗi trường, số phân hiệu, lớp học, học sinh, nhân sự & Account Admin riêng',
      responses: {
        200: {
          description: 'Tổng hợp toàn hệ thống đa trường',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: {
                type: 'object',
                properties: {
                  summary: {
                    type: 'object',
                    properties: {
                      totalSchools: { type: 'integer', example: 3 },
                      activeSchools: { type: 'integer', example: 3 },
                      totalCampuses: { type: 'integer', example: 6 },
                      totalClassrooms: { type: 'integer', example: 18 },
                      totalStudents: { type: 'integer', example: 420 },
                      totalStaff: { type: 'integer', example: 65 }
                    }
                  },
                  schools: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        _id: { type: 'string' },
                        code: { type: 'string', example: 'HOANANG-A' },
                        name: { type: 'string', example: 'Trường Mầm non Hoa Nắng - Cơ sở A' },
                        status: { type: 'string', enum: ['active', 'suspended', 'terminated'] },
                        campusCount: { type: 'integer', example: 2 },
                        classCount: { type: 'integer', example: 7 },
                        studentCount: { type: 'integer', example: 145 },
                        staffCount: { type: 'integer', example: 24 },
                        primaryAdmin: {
                          type: 'object',
                          properties: {
                            _id: { type: 'string' },
                            username: { type: 'string', example: 'admin_csa' },
                            fullName: { type: 'string', example: 'Quản trị Cơ sở A' },
                            status: { type: 'string', example: 'active' }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          })
        }
      }
    },
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Tạo Trường học mới kèm 1 Tài khoản Admin riêng & Danh sách Phân hiệu ban đầu trong 1 Transaction',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['code', 'name', 'adminUsername', 'adminPassword'],
          properties: {
            code: { type: 'string', example: 'HOANANG-B', description: 'Mã trường viết hoa duy nhất (3–20 ký tự)' },
            name: { type: 'string', example: 'Trường Mầm non Hoa Nắng - Cơ sở B' },
            organizationCode: { type: 'string', example: 'HOA-NANG-GROUP' },
            contactEmail: { type: 'string', example: 'csb@hoanang.edu.vn' },
            adminUsername: { type: 'string', example: 'admin_csb' },
            adminPassword: { type: 'string', example: '123456' },
            adminFullName: { type: 'string', example: 'Quản trị viên Cơ sở B' },
            initialCampuses: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  code: { type: 'string', example: 'CS-CHINH' },
                  name: { type: 'string', example: 'Cơ sở chính' }
                }
              }
            }
          }
        })
      },
      responses: {
        201: {
          description: 'Đã tạo Trường + Account Admin riêng thành công',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              message: { type: 'string' },
              data: {
                type: 'object',
                properties: {
                  school: { $ref: '#/components/schemas/DB_Tenant' },
                  adminAccount: { type: 'object', properties: { _id: { type: 'string' }, username: { type: 'string' }, fullName: { type: 'string' } } }
                }
              }
            }
          })
        },
        409: { description: 'Trùng mã trường', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) },
        422: standardErrorResponses[422]
      }
    }
  },
  '/api/multi-school/schools/{id}': {
    put: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Cập nhật thông tin trường, tạm khóa/mở trường hoặc đổi Tên đăng nhập / Mật khẩu Admin riêng của trường',
      parameters: [idParam('id', 'ID của Trường (Tenant)')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          properties: {
            name: { type: 'string', example: 'Trường Mầm non Hoa Nắng - Cơ sở B' },
            status: { type: 'string', enum: ['active', 'suspended', 'terminated'], example: 'active' },
            adminUsername: { type: 'string', example: 'admin_csb' },
            newAdminPassword: { type: 'string', description: 'Để trống nếu không đổi mật khẩu', example: '' }
          }
        })
      },
      responses: {
        200: { description: 'Cập nhật thành công', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) }
      }
    }
  },
  '/api/multi-school/schools/{id}/enter': {
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Chuyển ngữ cảnh vào điều hành trực tiếp một trường cụ thể (Cấp phiên School JWT 4 giờ)',
      parameters: [idParam('id', 'ID của Trường (Tenant) muốn vào điều hành')],
      responses: {
        200: {
          description: 'Trả về token phiên điều hành của trường được chọn',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              token: { type: 'string' },
              tenant: { $ref: '#/components/schemas/DB_Tenant' },
              user: { $ref: '#/components/schemas/DB_User' }
            }
          })
        }
      }
    }
  },
  '/api/multi-school/schools/lookup': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Tìm kiếm nhanh danh sách trường theo mã hoặc tên',
      parameters: [{ name: 'q', in: 'query', schema: { type: 'string', example: 'HOANANG' } }],
      responses: { 200: { description: 'Danh sách trường khớp từ khóa', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/growth-report': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Báo cáo tăng trưởng nền tảng SaaS theo chuỗi thời gian (Số trường, Tài khoản, Học sinh, ARR Gói Nền & Add-on)',
      parameters: [{ name: 'months', in: 'query', schema: { type: 'integer', default: 6, example: 12 } }],
      responses: { 200: { description: 'Chuỗi dữ liệu tăng trưởng và cơ cấu ARR', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/schools/{id}/report': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Xem báo cáo vận hành & doanh thu bản quyền chi tiết của một trường',
      parameters: [idParam('id', 'ID của Trường (Tenant)')],
      responses: { 200: { description: 'Báo cáo chi tiết trường', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/schools/{id}/accounts': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Danh sách tài khoản người dùng của một trường cụ thể',
      parameters: [idParam('id', 'ID của Trường (Tenant)')],
      responses: { 200: { description: 'Danh sách tài khoản của trường', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Cấp mới tài khoản quản trị / nhân sự cho một trường',
      parameters: [idParam('id', 'ID của Trường (Tenant)')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['username', 'password', 'role', 'fullName'], properties: { username: { type: 'string' }, password: { type: 'string' }, role: { type: 'string', example: 'admin' }, fullName: { type: 'string' } } }) },
      responses: { 201: { description: 'Đã tạo tài khoản cho trường', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/schools/{id}/accounts/{accountId}': {
    patch: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Cập nhật trạng thái hoặc đặt lại mật khẩu tài khoản thuộc trường',
      parameters: [idParam('id', 'ID của Trường (Tenant)'), idParam('accountId', 'ID tài khoản User')],
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { status: { type: 'string', enum: ['active', 'suspended'] }, newPassword: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã cập nhật tài khoản', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/schools/{id}/test-webhook': {
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Gửi gói tin kiểm tra luồng nhận Webhook máy chấm công của trường',
      parameters: [idParam('id', 'ID của Trường (Tenant)')],
      responses: { 200: { description: 'Kết quả kiểm tra kết nối Webhook', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/settings': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Xem cấu hình hệ thống, bảng giá Gói Nền / Add-on chuẩn và chính sách bảo mật',
      responses: { 200: { description: 'Cấu hình toàn hệ thống', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { $ref: '#/components/schemas/DB_SystemSetting' } } }) } }
    },
    put: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Cập nhật cấu hình hệ thống & đơn giá Gói Nền / các Gói Add-on chuẩn',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_SystemSetting' }) },
      responses: { 200: { description: 'Đã lưu cấu hình hệ thống', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/audit-logs': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Nhật ký kiểm toán các thao tác cấp Quản trị Tổng Đa Trường',
      parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 25 } }],
      responses: { 200: { description: 'Danh sách PlatformAuditLog', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_PlatformAuditLog' } }, pagination: { $ref: '#/components/schemas/PaginationMeta' } } }) } }
    }
  },
  '/api/multi-school/school-logs': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Tra cứu nhật ký hoạt động vận hành liên trường',
      parameters: [{ name: 'tenantId', in: 'query', schema: { type: 'string' } }, { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }],
      responses: { 200: { description: 'Nhật ký hoạt động các trường', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/notifications/dispatch': {
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Phát thông báo điều hành từ Hệ thống Tổng xuống các trường / nhóm vai trò',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['title', 'message'],
          properties: {
            title: { type: 'string', example: 'Thông báo bảo trì định kỳ hệ thống' },
            message: { type: 'string', example: 'Hệ thống cập nhật kho thực đơn dinh dưỡng mới lúc 22:00.' },
            tenantIds: { type: 'array', items: { type: 'string' }, description: 'Mảng ID trường nhận (bỏ trống = gửi toàn bộ trường đang hoạt động)' },
            roles: { type: 'array', items: { type: 'string' }, example: ['admin', 'principal', 'chef'] }
          }
        })
      },
      responses: { 201: { description: 'Đã phát thông báo liên trường', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/nutrition/library': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Tổng quan Thư viện Dinh dưỡng Chuẩn Hệ thống (Nguyên liệu gốc, Món ăn mẫu & Thực đơn mẫu tuần)',
      responses: { 200: { description: 'Thống kê & dữ liệu thư viện dinh dưỡng dùng chung cho các trường chọn nhanh', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/nutrition/reseed': {
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Khởi tạo / Đồng bộ lại bộ Nguyên liệu, Món ăn & Thực đơn mẫu chuẩn dinh dưỡng mầm non Việt Nam',
      responses: { 200: { description: 'Đã đồng bộ dữ liệu mẫu chuẩn', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/nutrition/ingredients': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Danh sách Nguyên liệu chuẩn hệ thống kèm hàm lượng Kcal, Protein, Lipid, Glucid / 100g',
      responses: { 200: { description: 'Danh sách IngredientMaster chuẩn hệ thống', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_IngredientMaster' } } } }) } }
    },
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Thêm mới Nguyên liệu chuẩn vào thư viện toàn hệ thống',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_IngredientMaster' }) },
      responses: { 201: { description: 'Nguyên liệu mẫu vừa tạo', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_IngredientMaster' } } }) } }
    }
  },
  '/api/multi-school/nutrition/ingredients/{id}': {
    put: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Cập nhật hàm lượng dinh dưỡng / dị ứng của Nguyên liệu chuẩn hệ thống',
      parameters: [idParam('id', 'ID nguyên liệu mẫu')],
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_IngredientMaster' }) },
      responses: { 200: { description: 'Đã cập nhật nguyên liệu mẫu', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    delete: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Xóa Nguyên liệu mẫu khỏi thư viện hệ thống',
      parameters: [idParam('id', 'ID nguyên liệu mẫu')],
      responses: { 200: { description: 'Đã xóa nguyên liệu mẫu', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },
  '/api/multi-school/nutrition/dishes': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Danh sách Món ăn mẫu chuẩn hệ thống (Tự tính Kcal, P-L-G theo định lượng từng nhóm tuổi)',
      responses: { 200: { description: 'Danh sách Dish mẫu toàn hệ thống', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_Dish' } } } }) } }
    },
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Tạo Món ăn mẫu chuẩn hệ thống để các trường chọn sẵn vào thực đơn',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_Dish' }) },
      responses: { 201: { description: 'Món ăn mẫu vừa tạo', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Dish' } } }) } }
    }
  },
  '/api/multi-school/nutrition/dishes/{id}': {
    put: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Cập nhật công thức nguyên liệu & dinh dưỡng của Món ăn mẫu hệ thống',
      parameters: [idParam('id', 'ID món ăn mẫu')],
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_Dish' }) },
      responses: { 200: { description: 'Đã cập nhật món ăn mẫu', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    delete: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Xóa Món ăn mẫu khỏi thư viện hệ thống',
      parameters: [idParam('id', 'ID món ăn mẫu')],
      responses: { 200: { description: 'Đã xóa món ăn mẫu', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },
  '/api/multi-school/nutrition/menu-templates': {
    get: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Danh sách Thực đơn Mẫu Tuần chuẩn dinh dưỡng để các trường áp dụng 1 chạm',
      responses: { 200: { description: 'Danh sách MenuTemplate chuẩn hệ thống', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_MenuTemplate' } } } }) } }
    },
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Ban hành Thực đơn Mẫu Tuần mới kèm chỉ số Kcal & cân đối P–L–G',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_MenuTemplate' }) },
      responses: { 201: { description: 'Thực đơn mẫu vừa ban hành', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_MenuTemplate' } } }) } }
    }
  },
  '/api/multi-school/nutrition/menu-templates/auto-generate': {
    post: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Tự động xếp Thực đơn Mẫu Tuần thông minh theo Độ tuổi & Chế độ dinh dưỡng khoa học (sạch 100% tương kỵ thực phẩm)',
      requestBody: {
        required: false,
        content: jsonContent({
          type: 'object',
          properties: {
            targetAgeGroup: { type: 'string', enum: ['infant', 'nursery', 'preschool', 'all'] },
            dietaryRegime: { type: 'string', enum: ['balanced', 'height_immunity', 'underweight_boost', 'weight_control', 'gentle_digestion'] },
            season: { type: 'string', enum: ['all_year', 'spring_summer', 'autumn_winter'] }
          }
        })
      },
      responses: { 200: { description: 'Phương án thực đơn 5 ngày tối ưu', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/multi-school/nutrition/menu-templates/{id}': {
    put: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Cập nhật Thực đơn Mẫu Tuần chuẩn hệ thống',
      parameters: [idParam('id', 'ID thực đơn mẫu')],
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_MenuTemplate' }) },
      responses: { 200: { description: 'Đã cập nhật thực đơn mẫu', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    delete: {
      tags: ['02. Quản trị Tổng Đa Trường (SuperAdmin)'],
      summary: '[SuperAdmin] Xóa Thực đơn Mẫu Tuần khỏi thư viện hệ thống',
      parameters: [idParam('id', 'ID thực đơn mẫu')],
      responses: { 200: { description: 'Đã xóa thực đơn mẫu', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },

  // ============================================================================
  // 03. TRƯỜNG, PHÂN HIỆU / CƠ SỞ & TÀI KHOẢN (SYSTEM)
  // ============================================================================
  '/api/system/campuses': {
    get: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, principal] Xem thông tin trường hiện tại và danh sách toàn bộ Phân hiệu kèm số lớp & sĩ số học sinh',
      responses: {
        200: {
          description: 'Thông tin trường và danh sách phân hiệu',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: {
                type: 'object',
                properties: {
                  school: {
                    type: 'object',
                    properties: {
                      _id: { type: 'string' },
                      code: { type: 'string', example: 'HOANANG-A' },
                      name: { type: 'string', example: 'Trường Mầm non Hoa Nắng' },
                      organizationCode: { type: 'string', example: 'HOA-NANG-GROUP' },
                      contactEmail: { type: 'string', example: 'lienhe@hoanang.edu.vn' }
                    }
                  },
                  campuses: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        code: { type: 'string', example: 'PH-2' },
                        name: { type: 'string', example: 'Phân hiệu 2 - Mỹ Đình' },
                        address: { type: 'string', example: 'Số 18 Hàm Nghi, Nam Từ Liêm' },
                        phone: { type: 'string', example: '02438889999' },
                        managerName: { type: 'string', example: 'Cô Nguyễn Thu Hà' },
                        isActive: { type: 'boolean', example: true },
                        classCount: { type: 'integer', example: 4 },
                        studentCount: { type: 'integer', example: 86 }
                      }
                    }
                  }
                }
              }
            }
          })
        }
      }
    },
    post: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin] Thêm mới một Phân hiệu / Cơ sở trực thuộc trường',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['name'],
          properties: {
            code: { type: 'string', description: 'Tùy chọn (để trống hệ thống tự sinh mã in hoa)', example: 'PH-2' },
            name: { type: 'string', example: 'Phân hiệu 2 - Mỹ Đình' },
            address: { type: 'string', example: 'Số 18 Hàm Nghi, Nam Từ Liêm' },
            phone: { type: 'string', example: '02438889999' },
            managerName: { type: 'string', example: 'Cô Nguyễn Thu Hà' }
          }
        })
      },
      responses: {
        201: { description: 'Đã tạo phân hiệu mới', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) },
        409: { description: 'Trùng tên hoặc mã phân hiệu', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) }
      }
    }
  },
  '/api/system/campuses/{campusCode}': {
    put: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin] Cập nhật Phân hiệu (tự động đổi tên phân hiệu đồng bộ sang các Lớp học trực thuộc)',
      parameters: [{ name: 'campusCode', in: 'path', required: true, schema: { type: 'string', example: 'PH-2' } }],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string', example: 'Phân hiệu 2 - Mỹ Đình Mới' },
            address: { type: 'string' },
            phone: { type: 'string' },
            managerName: { type: 'string' },
            isActive: { type: 'boolean', example: true }
          }
        })
      },
      responses: { 200: { description: 'Đã cập nhật phân hiệu', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    delete: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin] Xóa Phân hiệu (chỉ cho phép khi không còn lớp học đang hoạt động tại phân hiệu đó)',
      parameters: [{ name: 'campusCode', in: 'path', required: true, schema: { type: 'string', example: 'PH-2' } }],
      responses: {
        200: { description: 'Đã xóa phân hiệu', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) },
        409: { description: 'Phân hiệu đang còn lớp học hoạt động', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) }
      }
    }
  },
  '/api/system/accounts': {
    get: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, hr] Danh sách tài khoản nhân sự nội bộ trong trường',
      responses: {
        200: {
          description: 'Danh sách tài khoản nội bộ (không bao gồm passwordHash)',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_User' } }
            }
          })
        }
      }
    },
    post: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, hr] Tạo tài khoản nhân sự nội bộ riêng lẻ',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['username', 'password', 'role', 'fullName'],
          properties: {
            username: { type: 'string', example: 'gv.lananh' },
            password: { type: 'string', example: '123456' },
            role: { type: 'string', enum: ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'], example: 'teacher' },
            fullName: { type: 'string', example: 'Nguyễn Lan Anh' },
            phone: { type: 'string', example: '0901234567' },
            email: { type: 'string', example: 'lananh@hoanang.edu.vn' }
          }
        })
      },
      responses: { 201: { description: 'Đã tạo tài khoản', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/system/school-info': {
    put: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin] Cập nhật thông tin hồ sơ nhà trường, liên hệ & cấu hình vận hành chung của trường',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          properties: {
            name: { type: 'string', example: 'Trường Mầm non Hoa Nắng - Cơ sở A' },
            contactEmail: { type: 'string', example: 'lienhe@hoanang.edu.vn' },
            contactPhone: { type: 'string', example: '02438889999' },
            address: { type: 'string', example: 'Cầu Giấy, Hà Nội' }
          }
        })
      },
      responses: { 200: { description: 'Đã cập nhật thông tin trường', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/system/accounts/{id}': {
    patch: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, hr] Cập nhật thông tin, trạng thái khóa/mở hoặc đặt lại mật khẩu tài khoản nhân sự nội bộ',
      parameters: [idParam('id', 'ID tài khoản User')],
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { fullName: { type: 'string' }, phone: { type: 'string' }, status: { type: 'string', enum: ['active', 'suspended'] }, newPassword: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã cập nhật tài khoản', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    delete: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, hr] Ngừng kích hoạt an toàn tài khoản nhân sự nội bộ',
      parameters: [idParam('id', 'ID tài khoản User')],
      responses: { 200: { description: 'Đã ngừng kích hoạt tài khoản', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },
  '/api/system/accounts/{id}/role': {
    patch: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, hr] Chuyển đổi vai trò phân quyền của tài khoản nhân sự nội bộ',
      parameters: [idParam('id', 'ID tài khoản User')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['role'], properties: { role: { type: 'string', enum: ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'] } } }) },
      responses: { 200: { description: 'Đã đổi vai trò tài khoản', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/system/accounts/handover-slips': {
    get: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, hr] Danh sách Phiếu bàn giao tài khoản đăng nhập cho Nhân sự & Phụ huynh',
      parameters: [{ name: 'role', in: 'query', schema: { type: 'string' } }, { name: 'delivered', in: 'query', schema: { type: 'boolean' } }],
      responses: { 200: { description: 'Danh sách phiếu bàn giao tài khoản', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/system/accounts/handover-slips/delivered': {
    patch: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, hr] Đánh dấu hàng loạt phiếu bàn giao tài khoản đã trao tận tay người nhận',
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { userIds: { type: 'array', items: { type: 'string' } } } }) },
      responses: { 200: { description: 'Đã xác nhận bàn giao', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/system/accounts/handover-slips/{id}/reissue-password': {
    post: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, hr] Cấp lại mật khẩu khởi tạo mới để in lại Phiếu bàn giao tài khoản',
      parameters: [idParam('id', 'ID tài khoản User')],
      responses: { 200: { description: 'Đã cấp lại mật khẩu bàn giao', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/system/parents': {
    get: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin] Danh sách toàn bộ tài khoản Phụ huynh và các con đã liên kết trong trường',
      responses: {
        200: {
          description: 'Danh sách tài khoản phụ huynh',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_User' } }
            }
          })
        }
      }
    },
    post: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin] Tạo thủ công tài khoản Phụ huynh và gắn danh sách con theo học',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['username', 'fullName'],
          properties: {
            username: { type: 'string', example: '0912345678' },
            password: { type: 'string', example: '123456' },
            fullName: { type: 'string', example: 'Nguyễn Văn Hùng' },
            phone: { type: 'string', example: '0912345678' },
            studentIds: { type: 'array', items: { type: 'string' } }
          }
        })
      },
      responses: { 201: { description: 'Tài khoản phụ huynh vừa tạo', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/system/parents/auto-sync-preview': {
    get: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, principal] Xem trước danh sách tự động tạo & gộp tài khoản Phụ huynh (anh/chị/em trùng SĐT)',
      responses: { 200: { description: 'Kết quả đối soát SĐT phụ huynh trên toàn bộ học sinh đang học', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/system/parents/auto-sync': {
    post: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin, principal] Thực thi tự động khởi tạo & gộp chung con cho các tài khoản Phụ huynh theo SĐT',
      responses: { 200: { description: 'Thống kê số tài khoản phụ huynh mới tạo và số con đã gộp', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/system/parents/{id}/students': {
    patch: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin] Cập nhật danh sách học sinh (con) liên kết với một tài khoản Phụ huynh',
      parameters: [idParam('id', 'ID tài khoản Phụ huynh')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['studentIds'], properties: { studentIds: { type: 'array', items: { type: 'string' } } } }) },
      responses: { 200: { description: 'Đã cập nhật liên kết con', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/system/parents/{id}/status': {
    patch: {
      tags: ['03. Trường, Phân hiệu & Tài khoản (System)'],
      summary: '[admin] Kích hoạt hoặc tạm khóa tài khoản Phụ huynh',
      parameters: [idParam('id', 'ID tài khoản Phụ huynh')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['active', 'suspended'] } } }) },
      responses: { 200: { description: 'Đã cập nhật trạng thái', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },

  // ============================================================================
  // 04. LỚP HỌC (CLASSROOMS — TỪ 6 THÁNG TUỔI ĐẾN 6 TUỔI)
  // ============================================================================
  '/api/classrooms': {
    get: {
      tags: ['04. Lớp học (Classrooms)'],
      summary: '[admin, principal, teacher, hr] Danh sách Lớp học (tự lọc theo lớp phụ trách nếu là Giáo viên)',
      parameters: [
        { name: 'campus', in: 'query', description: 'Lọc theo tên Phân hiệu (VD: Cơ sở chính, Phân hiệu 2)', schema: { type: 'string' } },
        { name: 'schoolYear', in: 'query', description: 'Lọc theo năm học YYYY-YYYY (VD: 2026-2027)', schema: { type: 'string' } },
        { name: 'includeArchived', in: 'query', description: 'true để lấy cả lớp đã lưu trữ', schema: { type: 'boolean' } }
      ],
      responses: {
        200: {
          description: 'Mảng các đối tượng Classroom kèm sĩ số hiện tại (statistics.currentStudents)',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              message: { type: 'string' },
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_Classroom' } }
            }
          })
        }
      }
    },
    post: {
      tags: ['04. Lớp học (Classrooms)'],
      summary: '[admin, principal] Tạo Lớp học mới (hỗ trợ nhóm tuổi Dưới 3 tuổi: 6-12m, 1-2, 2-3 và Mẫu giáo: 3-4, 4-5, 5-6)',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['name', 'ageGroup', 'maxSize', 'schoolYear'],
          properties: {
            name: { type: 'string', example: 'NT 6-12A' },
            fullName: { type: 'string', example: 'Nhà trẻ 6–12 tháng lớp A' },
            campus: { type: 'string', default: 'Cơ sở chính', example: 'Cơ sở chính' },
            ageGroup: { type: 'string', enum: ['6-12m', '1-2', '2-3', '3-4', '4-5', '5-6'], example: '6-12m' },
            maxSize: { type: 'integer', minimum: 1, maximum: 60, example: 20 },
            schoolYear: { type: 'string', pattern: '^\\d{4}-\\d{4}$', example: '2026-2027' },
            subject: { type: 'string', example: '' }
          }
        })
      },
      responses: {
        201: {
          description: 'Tạo lớp học thành công',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              message: { type: 'string', example: 'Tạo lớp học thành công' },
              data: { $ref: '#/components/schemas/DB_Classroom' }
            }
          })
        },
        409: { description: 'Trùng tên lớp trong cùng phân hiệu & năm học', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) },
        422: standardErrorResponses[422]
      }
    }
  },
  '/api/classrooms/teacher-candidates': {
    get: {
      tags: ['04. Lớp học (Classrooms)'],
      summary: '[admin, principal, hr] Danh sách giáo viên đủ điều kiện phân công làm Giáo viên chủ nhiệm',
      responses: { 200: { description: 'Danh sách ứng viên GVCN', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/classrooms/{id}': {
    get: {
      tags: ['04. Lớp học (Classrooms)'],
      summary: '[admin, principal, teacher, hr] Xem chi tiết một Lớp học',
      parameters: [idParam('id', 'ID lớp học')],
      responses: {
        200: {
          description: 'Chi tiết lớp học',
          content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { $ref: '#/components/schemas/DB_Classroom' } } })
        }
      }
    },
    put: {
      tags: ['04. Lớp học (Classrooms)'],
      summary: '[admin, principal] Cập nhật Lớp học (tự động đồng bộ tên lớp mới sang Student & StudentAttendance)',
      parameters: [idParam('id', 'ID lớp học')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          properties: {
            name: { type: 'string', example: 'MGL 5-6A' },
            fullName: { type: 'string', example: 'Mẫu giáo lớn 5–6 tuổi A' },
            campus: { type: 'string', example: 'Cơ sở chính' },
            ageGroup: { type: 'string', enum: ['6-12m', '1-2', '2-3', '3-4', '4-5', '5-6'] },
            maxSize: { type: 'integer', example: 25 },
            schoolYear: { type: 'string', example: '2026-2027' }
          }
        })
      },
      responses: { 200: { description: 'Đã cập nhật lớp học', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    delete: {
      tags: ['04. Lớp học (Classrooms)'],
      summary: '[admin] Lưu trữ (Archive) Lớp học khi không còn học sinh đang theo học',
      parameters: [idParam('id', 'ID lớp học')],
      responses: { 200: { description: 'Đã chuyển lớp sang trạng thái archived', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/classrooms/{id}/homeroom-teacher': {
    put: {
      tags: ['04. Lớp học (Classrooms)'],
      summary: '[admin, hr] Phân công hoặc gỡ Giáo viên chủ nhiệm của lớp (mỗi GV chỉ chủ nhiệm 1 lớp active / năm học)',
      parameters: [idParam('id', 'ID lớp học')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          properties: {
            teacherId: { type: 'string', nullable: true, description: 'User._id của giáo viên (gửi null để gỡ phân công)', example: '674580a1b2c3d4e5f6000202' }
          }
        })
      },
      responses: { 200: { description: 'Đã phân công GVCN', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },

  // ============================================================================
  // 05. HỌC SINH, Y TẾ & NHẬP EXCEL (STUDENTS)
  // ============================================================================
  '/api/students': {
    get: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher, hr, parent] Danh sách Học sinh có phân trang (tự lọc theo quyền vai trò)',
      description:
        '- **Admin / Hiệu trưởng / HR**: Xem học sinh toàn trường.\n' +
        '- **Giáo viên**: Chỉ trả về học sinh các lớp được phân công.\n' +
        '- **Phụ huynh**: Chỉ trả về đúng các con đã liên kết trong `parentInfo.studentIds`.',
      parameters: [
        { name: 'classroomId', in: 'query', description: 'Lọc theo ID lớp học', schema: { type: 'string' } },
        { name: 'status', in: 'query', description: 'enrolled | temporarily_absent | withdrawn | graduated | all', schema: { type: 'string', default: 'enrolled' } },
        { name: 'search', in: 'query', description: 'Tìm theo tên, mã HS, mã định danh, SĐT phụ huynh', schema: { type: 'string' } },
        { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } }
      ],
      responses: {
        200: {
          description: 'Danh sách học sinh kèm thông tin phân trang',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_Student' } },
              pagination: { $ref: '#/components/schemas/PaginationMeta' }
            }
          })
        }
      }
    },
    post: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher] Tiếp nhận Học sinh mới (Tự tạo TK Phụ huynh 1+2 theo SĐT & tự điền danh sách đón trẻ)',
      description:
        '**Tự động hóa nghiệp vụ khi lưu:**\n' +
        '1. Nếu để trống `studentCode`, hệ thống tự sinh mã số tăng dần duy nhất trong trường.\n' +
        '2. Tự động tạo/gắn tài khoản Phụ huynh (`role: "parent"`, `username = SĐT`, mật khẩu mặc định lần đầu `123456`) cho cả Phụ huynh 1 và Phụ huynh 2; nếu anh/chị/em ruột trùng SĐT sẽ tự gom chung vào 1 tài khoản.\n' +
        '3. Tự động điền Bố/Mẹ vào `authorizedPickers` để buổi chiều cô giáo trả trẻ 1 chạm được ngay.',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['fullName', 'birthDate', 'gender', 'classroomId'],
          properties: {
            studentCode: { type: 'string', description: 'Để trống tự sinh mã số', example: '' },
            identityCode: { type: 'string', description: 'Mã định danh cá nhân (12 số)', example: '001221004567' },
            healthInsuranceCode: { type: 'string', description: 'Mã thẻ BHYT', example: 'TE1012600099887' },
            bloodType: { type: 'string', enum: ['', 'A', 'B', 'AB', 'O', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'], example: 'O+' },
            fullName: { type: 'string', example: 'Nguyễn Bảo Ngọc' },
            birthDate: { type: 'string', format: 'date', example: '2022-05-15' },
            gender: { type: 'string', enum: ['male', 'female'], example: 'female' },
            classroomId: { type: 'string', example: '674580a1b2c3d4e5f6000101' },
            address: { type: 'string', example: 'Cầu Giấy, Hà Nội' },
            parents: {
              type: 'array',
              items: {
                type: 'object',
                required: ['fullName', 'phone'],
                properties: {
                  fullName: { type: 'string', example: 'Nguyễn Văn Hùng' },
                  phone: { type: 'string', example: '0912345678' },
                  email: { type: 'string', example: 'hung@gmail.com' },
                  relationship: { type: 'string', enum: ['father', 'mother', 'guardian'], example: 'father' },
                  isPrimary: { type: 'boolean', example: true }
                }
              }
            }
          }
        })
      },
      responses: {
        201: {
          description: 'Hồ sơ học sinh vừa tạo',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              message: { type: 'string', example: 'Thêm học sinh thành công' },
              data: { $ref: '#/components/schemas/DB_Student' }
            }
          })
        },
        422: standardErrorResponses[422]
      }
    }
  },
  '/api/students/{id}': {
    get: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher, hr, parent] Xem chi tiết toàn bộ hồ sơ, y tế, tiêm chủng và tăng trưởng của Học sinh',
      parameters: [idParam('id', 'ID học sinh')],
      responses: {
        200: {
          description: 'Chi tiết hồ sơ học sinh (các trường được lọc phù hợp theo vai trò người xem)',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: { $ref: '#/components/schemas/DB_Student' }
            }
          })
        }
      }
    },
    put: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher, parent] Cập nhật thông tin hồ sơ Học sinh',
      parameters: [idParam('id', 'ID học sinh')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          properties: {
            fullName: { type: 'string' },
            identityCode: { type: 'string' },
            healthInsuranceCode: { type: 'string' },
            bloodType: { type: 'string' },
            address: { type: 'string' },
            notes: { type: 'string' },
            parents: { type: 'array', items: { type: 'object' } }
          }
        })
      },
      responses: { 200: { description: 'Hồ sơ sau khi cập nhật', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { $ref: '#/components/schemas/DB_Student' } } }) } }
    },
    delete: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal] Đánh dấu thôi học / Xóa mềm an toàn (giữ lịch sử điểm danh & học phí, tự ngắt đồng bộ máy chấm công)',
      parameters: [idParam('id', 'ID học sinh')],
      responses: { 200: { description: 'Đã chuyển trạng thái thôi học an toàn', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },
  '/api/students/{id}/status': {
    patch: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal] Chuyển trạng thái theo học của học sinh (enrolled | temporarily_absent | withdrawn | graduated)',
      parameters: [idParam('id', 'ID học sinh')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['enrolled', 'temporarily_absent', 'withdrawn', 'graduated'], example: 'temporarily_absent' }, note: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã cập nhật trạng thái học sinh', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/students/{id}/daily-reports': {
    get: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher, parent] Xem lịch sử nhận xét Sổ chăm sóc hàng ngày (Ăn, Ngủ, Sức khỏe) của học sinh',
      parameters: [idParam('id', 'ID học sinh')],
      responses: { 200: { description: 'Danh sách nhận xét chăm sóc theo ngày', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    put: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher] Ghi nhận nhận xét ăn, ngủ, vệ sinh & sức khỏe cá nhân trong ngày cho học sinh',
      parameters: [idParam('id', 'ID học sinh')],
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { date: { type: 'string', format: 'date' }, mealNote: { type: 'string' }, sleepNote: { type: 'string' }, healthNote: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã lưu sổ chăm sóc cá nhân', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/students/{id}/growth-records/{recordId}': {
    delete: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher] Xóa một bản ghi Cân nặng & Chiều cao bị nhập nhầm',
      parameters: [idParam('id', 'ID học sinh'), idParam('recordId', 'ID bản ghi tăng trưởng')],
      responses: { 200: { description: 'Đã xóa bản ghi tăng trưởng', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/students/{id}/vaccinations/{vaxId}': {
    delete: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher] Xóa một mũi tiêm chủng trong sổ tiêm của học sinh',
      parameters: [idParam('id', 'ID học sinh'), idParam('vaxId', 'ID mũi tiêm')],
      responses: { 200: { description: 'Đã xóa mũi tiêm', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/students/{id}/transfer-history': {
    get: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, hr, principal, teacher, parent] Xem toàn bộ lịch sử chuyển lớp của học sinh',
      parameters: [idParam('id', 'ID học sinh')],
      responses: { 200: { description: 'Danh sách StudentTransferHistory', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_StudentTransferHistory' } } } }) } }
    }
  },
  '/api/students/{id}/growth-records': {
    post: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher] Ghi nhận / Cập nhật chỉ số Cân nặng & Chiều cao theo tháng (tự động tính BMI)',
      parameters: [idParam('id', 'ID học sinh')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['month', 'weightKg', 'heightCm'],
          properties: {
            month: { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', example: '2026-11' },
            weightKg: { type: 'number', example: 14.8 },
            heightCm: { type: 'number', example: 96.5 },
            nutritionStatus: { type: 'string', example: 'Bình thường' },
            note: { type: 'string', example: 'Bé ăn ngủ tốt, tăng 0.5kg so với tháng 10' }
          }
        })
      },
      responses: {
        200: { description: 'Trả về hồ sơ học sinh kèm mảng growthRecords mới nhất', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { $ref: '#/components/schemas/DB_Student' } } }) }
      }
    }
  },
  '/api/students/{id}/vaccinations': {
    post: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher] Thêm mũi Tiêm chủng vào Sổ tiêm chủng của học sinh',
      parameters: [idParam('id', 'ID học sinh')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['vaccineName'],
          properties: {
            vaccineName: { type: 'string', example: 'Sởi - Quai bị - Rubella (MMR)' },
            doseNumber: { type: 'integer', example: 2 },
            vaccinatedDate: { type: 'string', format: 'date', example: '2026-09-15' },
            status: { type: 'string', enum: ['completed', 'scheduled', 'missed'], example: 'completed' },
            facility: { type: 'string', example: 'VNVC Cầu Giấy' },
            note: { type: 'string', example: 'Không sốt sau tiêm' }
          }
        })
      },
      responses: { 201: { description: 'Đã thêm mũi tiêm chủng', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { $ref: '#/components/schemas/DB_Student' } } }) } }
    }
  },
  '/api/students/{id}/transfer': {
    post: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, hr, principal] Chuyển lớp cho học sinh trong cùng trường (cập nhật sĩ số cả 2 lớp trong Transaction)',
      parameters: [idParam('id', 'ID học sinh')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['toClassroomId'],
          properties: {
            toClassroomId: { type: 'string', example: '674580a1b2c3d4e5f6000102' },
            effectiveDate: { type: 'string', format: 'date', example: '2026-11-27' },
            reason: { type: 'string', example: 'Chuyển lên lớp theo độ tuổi' }
          }
        })
      },
      responses: { 200: { description: 'Đã chuyển lớp thành công', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/students/excel/template': {
    get: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher] Tải file Excel mẫu chuẩn 24 cột (.xlsx) có sẵn dropdown Lớp của trường, 2 Phụ huynh, BHYT & Nhóm máu',
      responses: {
        200: {
          description: 'Luồng nhị phân tập tin Excel (.xlsx)',
          content: {
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
              schema: { type: 'string', format: 'binary' }
            }
          }
        }
      }
    }
  },
  '/api/students/excel/preview': {
    post: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher] Tải lên & kiểm tra trước file Excel học sinh (Hỗ trợ đẩy tổng toàn trường `__ALL__` hoặc đẩy riêng 1 lớp)',
      description:
        '- Gửi `classroomId = "__ALL__"` (dành cho Admin/Hiệu trưởng) để tự động phân bổ vào nhiều lớp theo cột `Lớp` trong Excel.\n' +
        '- Gửi `classroomId = "<ObjectId>"` (dành cho GVCN hoặc đẩy 1 lớp cụ thể).\n' +
        '- Tự động khôi phục số `0` đầu SĐT nếu cột Excel định dạng Number (`912345678` → `0912345678`) và kiểm tra trùng mã Nhân sự / Học sinh.',
      requestBody: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: {
              type: 'object',
              required: ['classroomId', 'file'],
              properties: {
                classroomId: { type: 'string', description: '`__ALL__` (nhiều lớp) hoặc ObjectId của 1 lớp', example: '__ALL__' },
                file: { type: 'string', format: 'binary', description: 'Tập tin Excel (.xlsx, tối đa 5MB)' }
              }
            }
          }
        }
      },
      responses: {
        200: {
          description: 'Kết quả phân tích từng dòng, cảnh báo sĩ số và cờ `canImport`',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: {
                type: 'object',
                properties: {
                  totalRows: { type: 'integer', example: 25 },
                  totalValid: { type: 'integer', example: 25 },
                  totalErrors: { type: 'integer', example: 0 },
                  canImport: { type: 'boolean', example: true },
                  capacityExceeded: { type: 'boolean', example: false },
                  rows: { type: 'array', items: { type: 'object' } }
                }
              }
            }
          })
        }
      }
    }
  },
  '/api/students/excel/confirm': {
    post: {
      tags: ['05. Học sinh, Y tế & Nhập Excel (Students)'],
      summary: '[admin, principal, teacher] Xác nhận lưu nguyên khối danh sách học sinh từ Excel + Tự động cấp hàng loạt tài khoản Phụ huynh',
      parameters: [
        { name: 'Idempotency-Key', in: 'header', required: true, description: 'Khóa chống gửi trùng lô nhập', schema: { type: 'string', example: 'import-all-1732680000' } }
      ],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['classroomId', 'students'],
          properties: {
            classroomId: { type: 'string', example: '__ALL__' },
            students: { type: 'array', description: 'Mảng rows hợp lệ nhận từ bước /excel/preview', items: { type: 'object' } }
          }
        })
      },
      responses: {
        201: {
          description: 'Đã lưu toàn bộ học sinh và trả kèm thống kê cấp tài khoản Phụ huynh (`parentSyncStats`)',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              message: { type: 'string', example: 'Đã nhập thành công 25 học sinh.' },
              parentSyncStats: {
                type: 'object',
                properties: {
                  createdCount: { type: 'integer', description: 'Số tài khoản Phụ huynh mới tạo (mật khẩu 123456)', example: 38 },
                  linkedCount: { type: 'integer', description: 'Số tài khoản Phụ huynh gom chung anh/chị/em cùng SĐT', example: 4 }
                }
              },
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_Student' } }
            }
          })
        }
      }
    }
  },

  // ============================================================================
  // 06. ĐIỂM DANH HỌC SINH & ĐƠN XIN NGHỈ HỌC (ATTENDANCE)
  // ============================================================================
  '/api/attendance': {
    post: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[teacher, admin, principal] Ghi nhận điểm danh lẻ cho một học sinh trong ngày',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['studentId', 'classroomId', 'status'],
          properties: {
            studentId: { type: 'string', example: '674580a1b2c3d4e5f6000301' },
            classroomId: { type: 'string', example: '674580a1b2c3d4e5f6000101' },
            attendDate: { type: 'string', format: 'date', example: '2026-12-04' },
            status: { type: 'string', enum: ['present', 'late', 'absent', 'absent_permission'], example: 'present' },
            note: { type: 'string', example: '' }
          }
        })
      },
      responses: { 201: { description: 'Bản ghi điểm danh vừa lưu', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/attendance/check-in': {
    post: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[teacher, admin, principal, guard, hr] Điểm danh học sinh tự động bằng Thẻ từ RFID / Mã QR / Mã số học sinh tại Kiosk',
      description: 'Tự động khớp mã thẻ hoặc mã học sinh theo trường, ghi nhận giờ đến lớp, cập nhật suất ăn Bếp bán trú và gửi thông báo cho Phụ huynh.',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['identifier'],
          properties: {
            identifier: { type: 'string', description: 'Mã thẻ RFID/NFC hoặc Mã học sinh (studentCode)', example: '26270001' },
            method: { type: 'string', enum: ['card', 'qr', 'face'], default: 'card', example: 'card' }
          }
        })
      },
      responses: { 200: { description: 'Đã điểm danh học sinh đến lớp', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/attendance/class/{classroomId}': {
    get: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[teacher, admin, principal] Lấy bảng điểm danh của cả lớp trong ngày (YYYY-MM-DD)',
      parameters: [
        idParam('classroomId', 'ID lớp học'),
        { name: 'date', in: 'query', description: 'Ngày điểm danh YYYY-MM-DD (mặc định hôm nay theo múi giờ Việt Nam)', schema: { type: 'string', example: '2026-11-27' } }
      ],
      responses: {
        200: {
          description: 'Danh sách bản ghi điểm danh của lớp trong ngày',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: { type: 'array', items: { $ref: '#/components/schemas/DB_StudentAttendance' } }
            }
          })
        }
      }
    }
  },
  '/api/attendance/bulk': {
    post: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[teacher, admin] Lưu điểm danh hàng loạt cho cả lớp (present, late, absent, absent_permission)',
      description: 'Lưu ý: Các ngày ghi nhận `absent_permission` (Nghỉ có phép) sẽ được phân hệ Tài chính tự động thống kê để khấu trừ tiền ăn vào kỳ thu học phí tháng kế tiếp.',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['classroomId', 'records'],
          properties: {
            classroomId: { type: 'string', example: '674580a1b2c3d4e5f6000101' },
            attendDate: { type: 'string', format: 'date', example: '2026-11-27' },
            records: {
              type: 'array',
              items: {
                type: 'object',
                required: ['studentId', 'status'],
                properties: {
                  studentId: { type: 'string', example: '674580a1b2c3d4e5f6000301' },
                  status: { type: 'string', enum: ['present', 'late', 'absent', 'absent_permission'], example: 'present' },
                  note: { type: 'string', example: '' }
                }
              }
            }
          }
        })
      },
      responses: {
        201: { description: 'Đã lưu điểm danh lớp', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) }
      }
    }
  },
  '/api/attendance/{id}': {
    put: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[teacher, admin] Cập nhật trạng thái hoặc ghi chú một bản ghi điểm danh đã tạo',
      parameters: [idParam('id', 'ID bản ghi StudentAttendance')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['present', 'late', 'absent', 'absent_permission'], example: 'late' },
            note: { type: 'string', example: 'Mẹ báo kẹt xe đến lúc 8h35' }
          }
        })
      },
      responses: { 200: { description: 'Bản ghi sau cập nhật', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { $ref: '#/components/schemas/DB_StudentAttendance' } } }) } }
    },
    delete: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[admin] Xóa bản ghi điểm danh tạo nhầm',
      parameters: [idParam('id', 'ID bản ghi StudentAttendance')],
      responses: { 200: { description: 'Đã xóa bản ghi điểm danh', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },
  '/api/attendance/student/{studentId}': {
    get: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[parent, teacher, admin, principal] Xem lịch sử điểm danh theo tháng của một học sinh',
      parameters: [
        idParam('studentId', 'ID học sinh'),
        { name: 'startDate', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'endDate', in: 'query', schema: { type: 'string', format: 'date' } }
      ],
      responses: { 200: { description: 'Danh sách StudentAttendance của học sinh', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_StudentAttendance' } } } }) } }
    }
  },
  '/api/attendance/reports/daily-overview': {
    get: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[teacher, admin, principal] Tổng hợp tiến độ Bảng điểm danh 3 cột (Chưa điểm danh · Đi học · Nghỉ học) và báo suất bếp của tất cả lớp trong ngày',
      parameters: [
        { name: 'date', in: 'query', description: 'Ngày điểm danh YYYY-MM-DD (mặc định hôm nay)', schema: { type: 'string', format: 'date' } }
      ],
      responses: {
        200: {
          description: 'Tổng hợp tiến độ điểm danh theo từng lớp và toàn trường',
          content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' })
        }
      }
    }
  },
  '/api/attendance/reports/absence': {
    get: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[teacher, admin, principal] Báo cáo thống kê học sinh vắng mặt, đi muộn & nghỉ có phép theo ngày / khoảng ngày',
      parameters: [
        { name: 'date', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'classroomId', in: 'query', schema: { type: 'string' } }
      ],
      responses: { 200: { description: 'Báo cáo vắng mặt & chuyên cần', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/attendance/leave-requests': {
    get: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[parent, teacher, admin, principal] Danh sách Đơn xin nghỉ học của học sinh',
      responses: {
        200: { description: 'Danh sách đơn xin nghỉ học', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_StudentLeaveRequest' } } } }) }
      }
    },
    post: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[parent] Phụ huynh gửi Đơn xin nghỉ phép cho con',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['studentId', 'startDate', 'endDate', 'reason'],
          properties: {
            studentId: { type: 'string', example: '674580a1b2c3d4e5f6000301' },
            startDate: { type: 'string', format: 'date', example: '2026-11-28' },
            endDate: { type: 'string', format: 'date', example: '2026-11-28' },
            reason: { type: 'string', example: 'Bé đi khám răng định kỳ' }
          }
        })
      },
      responses: { 201: { description: 'Đã tạo đơn xin nghỉ phép', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/attendance/leave-requests/{id}/review': {
    patch: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[admin, principal] Phê duyệt hoặc từ chối Đơn xin nghỉ học của học sinh (Tự động đồng bộ trạng thái `absent_permission` sang bảng điểm danh các ngày nghỉ)',
      parameters: [idParam('id', 'ID đơn xin nghỉ StudentLeaveRequest')],
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['status'],
          properties: {
            status: { type: 'string', enum: ['approved', 'rejected'], example: 'approved' },
            reviewNote: { type: 'string', example: 'Nhà trường đã ghi nhận và báo bếp cắt suất ăn ngày bé nghỉ.' }
          }
        })
      },
      responses: { 200: { description: 'Đã duyệt đơn và đồng bộ sổ điểm danh', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/attendance/leave-requests/{id}/cancel': {
    patch: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[parent] Phụ huynh chủ động hủy Đơn xin nghỉ học đang ở trạng thái chờ duyệt',
      parameters: [idParam('id', 'ID đơn xin nghỉ StudentLeaveRequest')],
      responses: { 200: { description: 'Đã hủy đơn xin nghỉ học', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/attendance/webhook/logs': {
    get: {
      tags: ['06. Điểm danh & Đơn xin nghỉ học (Attendance)'],
      summary: '[admin, principal, hr] Nhật ký các gói tin sự kiện khuôn mặt/thẻ nhận từ máy chấm công Hikvision',
      parameters: [{ name: 'page', in: 'query', schema: { type: 'integer', default: 1 } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 30 } }],
      responses: { 200: { description: 'Danh sách TimekeepingWebhookLog', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },

  // ============================================================================
  // 07. ĐÓN TRẢ TRẺ 1 CHẠM TẠI LỚP & TRỰC CỔNG OTP (PICKUPS & GUARD)
  // ============================================================================
  '/api/pickups/classrooms': {
    get: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[teacher, guard, admin, principal] Danh sách các lớp hoạt động được phép thao tác trả trẻ',
      responses: {
        200: {
          description: 'Danh sách lớp trả trẻ',
          content: jsonContent({ type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_Classroom' } } } })
        }
      }
    }
  },
  '/api/pickups/class-roster/{classroomId}': {
    get: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[teacher, guard, admin, principal] Lấy danh sách Trả trẻ tại lớp kèm trạng thái điểm danh sáng & danh sách Bố/Mẹ/Ủy quyền',
      parameters: [
        idParam('classroomId', 'ID lớp học'),
        { name: 'pickupDate', in: 'query', schema: { type: 'string', example: '2026-11-27' } }
      ],
      responses: {
        200: {
          description: 'Danh sách học sinh của lớp kèm gợi ý người đón 1 chạm (`pickerOptions`) và trạng thái đã đón (`departed`)',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: {
                type: 'object',
                properties: {
                  classroom: { type: 'object', properties: { _id: { type: 'string' }, name: { type: 'string' } } },
                  pickupDate: { type: 'string', example: '2026-11-27' },
                  summary: {
                    type: 'object',
                    properties: {
                      totalStudents: { type: 'integer', example: 22 },
                      presentCount: { type: 'integer', example: 20 },
                      departedCount: { type: 'integer', example: 5 },
                      waitingCount: { type: 'integer', example: 15 }
                    }
                  },
                  roster: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        studentId: { type: 'string' },
                        studentCode: { type: 'string', example: '15' },
                        fullName: { type: 'string', example: 'Nguyễn Bảo Ngọc' },
                        attendanceStatus: { type: 'string', enum: ['present', 'late', 'absent', 'absent_permission', 'unmarked'] },
                        isPresentToday: { type: 'boolean', example: true },
                        departed: { type: 'boolean', example: false },
                        confirmedPickupId: { type: 'string', nullable: true },
                        pickerOptions: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              key: { type: 'string' },
                              pickerId: { type: 'string' },
                              fullName: { type: 'string', example: 'Lê Thị Mai' },
                              phone: { type: 'string', example: '0944555666' },
                              relationship: { type: 'string', example: 'Mẹ' }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          })
        }
      }
    }
  },
  '/api/pickups/direct-handover': {
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[teacher, guard, admin, principal] Xác nhận Trả trẻ 1 chạm trực tiếp tại lớp (không cần Phụ huynh đặt lịch trước)',
      description:
        'Thực thi nguyên tử trong 1 MongoDB Transaction:\n' +
        '1. Tạo/xác nhận `PickupRecord` (`status: "confirmed"`).\n' +
        '2. Ghi sự kiện rời cổng `StudentGateEvent` (`direction: "departure"`).\n' +
        '3. Cập nhật `checkOutTime` & `pickerName` trên `StudentAttendance` hôm nay.\n' +
        '4. Gửi thông báo (`Notification`) tới tất cả tài khoản Phụ huynh đã liên kết với bé.',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['studentId'],
          properties: {
            studentId: { type: 'string', example: '674580a1b2c3d4e5f6000301' },
            pickupDate: { type: 'string', format: 'date', example: '2026-11-27' },
            pickerKey: { type: 'string', description: 'Key từ pickerOptions trong class-roster' },
            pickerId: { type: 'string', description: 'ObjectId của authorizedPicker (nếu có)' },
            pickerFullName: { type: 'string', example: 'Lê Thị Mai' },
            pickerPhone: { type: 'string', example: '0944555666' },
            pickerRelationship: { type: 'string', example: 'Mẹ' },
            note: { type: 'string', example: 'Mẹ đón trực tiếp tại cửa lớp' }
          }
        })
      },
      responses: {
        201: {
          description: 'Đã bàn giao trẻ thành công',
          content: jsonContent({ type: 'object', properties: { success: { type: 'boolean', example: true }, message: { type: 'string' }, data: { $ref: '#/components/schemas/DB_PickupRecord' } } })
        },
        409: { description: 'Học sinh đã được bàn giao trong ngày hôm nay', content: jsonContent({ $ref: '#/components/schemas/ApiErrorResponse' }) }
      }
    }
  },
  '/api/pickups/{id}/undo-handover': {
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[teacher, guard, admin, principal] Hoàn tác trả trẻ nhầm trong ngày hôm nay (để chọn lại đúng bé / đúng người đón)',
      parameters: [idParam('id', 'ID của PickupRecord vừa xác nhận')],
      requestBody: {
        required: false,
        content: jsonContent({
          type: 'object',
          properties: {
            reason: { type: 'string', example: 'Cô giáo bấm nhầm dòng học sinh' }
          }
        })
      },
      responses: {
        200: { description: 'Đã hoàn tác trạng thái đón về Chờ đón', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) }
      }
    }
  },
  '/api/pickups': {
    get: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[parent, teacher, guard, admin, principal] Nhật ký bàn giao & lịch hẹn đón trẻ theo ngày',
      parameters: [
        { name: 'pickupDate', in: 'query', schema: { type: 'string', example: '2026-11-27' } },
        { name: 'classroomId', in: 'query', schema: { type: 'string' } },
        { name: 'studentId', in: 'query', schema: { type: 'string' } }
      ],
      responses: {
        200: { description: 'Danh sách bản ghi PickupRecord', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_PickupRecord' } } } }) }
      }
    },
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[parent] Phụ huynh báo trước người đón & sinh mã vé QR bàn giao trong ngày',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['studentId', 'pickerId'],
          properties: {
            studentId: { type: 'string' },
            pickerId: { type: 'string' },
            pickupDate: { type: 'string', example: '2026-11-27' },
            expectedPickupTime: { type: 'string', example: '17:00' },
            note: { type: 'string', example: 'Hôm nay Ông ngoại đón bé sớm' }
          }
        })
      },
      responses: { 201: { description: 'Đã tạo lịch hẹn đón kèm mã QR', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/pickup-otp': {
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin] Gửi mã OTP 6 số tới Phụ huynh khi có người lạ / người đón thay 1 lần tại cổng trường',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['studentId', 'fullName', 'phone'],
          properties: {
            studentId: { type: 'string' },
            fullName: { type: 'string', example: 'Phạm Văn Chú' },
            phone: { type: 'string', example: '0988112233' },
            relationship: { type: 'string', example: 'Chú ruột' },
            identityCardLast4: { type: 'string', example: '6789' },
            vehiclePlate: { type: 'string', example: '29A-123.45' }
          }
        })
      },
      responses: { 201: { description: 'Đã phát hành OTP 10 phút tới thông báo của Phụ huynh', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/pickup-otp/{id}/verify': {
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, teacher, admin, principal] Xác thực mã OTP 6 số từ Phụ huynh để hoàn tất bàn giao người đón thay 1 lần',
      parameters: [idParam('id', 'ID phiên PickupOtpChallenge')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['otpCode'], properties: { otpCode: { type: 'string', example: '482915' } } }) },
      responses: { 200: { description: 'Xác thực OTP hợp lệ và xác nhận đón trẻ thành công', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/pickups/{id}/confirm': {
    patch: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[teacher, guard, admin, principal] Xác nhận bàn giao theo lịch hẹn đón / vé QR Phụ huynh đã đăng ký trước',
      parameters: [idParam('id', 'ID bản ghi PickupRecord')],
      responses: { 200: { description: 'Đã xác nhận bàn giao trẻ', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/pickups/{id}/cancel': {
    patch: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[parent, admin] Hủy lịch hẹn đón trẻ chưa thực hiện',
      parameters: [idParam('id', 'ID bản ghi PickupRecord')],
      responses: { 200: { description: 'Đã hủy lịch hẹn đón', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/qr/resolve': {
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Quét & giải mã vé QR đón trẻ của Phụ huynh tại cổng bảo vệ',
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['qrPayload'], properties: { qrPayload: { type: 'string', description: 'Chuỗi mã hóa từ thẻ QR đón trẻ trên ứng dụng Phụ huynh' } } }) },
      responses: { 200: { description: 'Thông tin học sinh, lớp học, người đón hợp lệ và trạng thái điểm danh hôm nay', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/dashboard': {
    get: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Tổng quan Bàn trực Bảo vệ cổng trường (Lượt ra vào, Khách thăm, Giao hàng, Sự cố & Trạng thái khẩn cấp)',
      responses: { 200: { description: 'Số liệu trực cổng thời gian thực', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/gate-events': {
    get: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Nhật ký sự kiện học sinh vào / rời cổng trường trong ngày',
      responses: { 200: { description: 'Danh sách StudentGateEvent', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_StudentGateEvent' } } } }) } }
    },
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Ghi nhận sự kiện học sinh qua cổng trường',
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['studentId', 'direction'], properties: { studentId: { type: 'string' }, direction: { type: 'string', enum: ['arrival', 'departure'] }, note: { type: 'string' } } }) },
      responses: { 201: { description: 'Đã ghi nhận sự kiện cổng', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/visitors': {
    get: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Sổ theo dõi khách đến liên hệ công tác tại trường',
      responses: { 200: { description: 'Danh sách SchoolVisitor', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_SchoolVisitor' } } } }) } }
    },
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Đăng ký khách vào trường làm việc',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_SchoolVisitor' }) },
      responses: { 201: { description: 'Đã ghi sổ khách đến', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/visitors/{id}/check-out': {
    patch: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Xác nhận khách rời khỏi cổng trường',
      parameters: [idParam('id', 'ID lượt khách SchoolVisitor')],
      responses: { 200: { description: 'Đã chốt giờ khách ra cổng', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/incidents': {
    get: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Danh sách Biên bản sự cố an ninh / an toàn cổng trường',
      responses: { 200: { description: 'Danh sách SecurityIncident', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_SecurityIncident' } } } }) } }
    },
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Lập biên bản sự cố an ninh mới & báo ngay cho Ban Giám hiệu',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_SecurityIncident' }) },
      responses: { 201: { description: 'Đã lập biên bản sự cố', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/handovers': {
    get: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Sổ bàn giao ca trực Bảo vệ',
      responses: { 200: { description: 'Danh sách GuardShiftHandover', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_GuardShiftHandover' } } } }) } }
    },
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Tạo biên bản bàn giao ca trực cho ca kế tiếp',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_GuardShiftHandover' }) },
      responses: { 201: { description: 'Đã tạo biên bản bàn giao ca', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/deliveries': {
    get: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Nhật ký xe giao thực phẩm bếp & vật tư nhà cung cấp qua cổng',
      responses: { 200: { description: 'Danh sách SupplierDelivery', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_SupplierDelivery' } } } }) } }
    },
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Ghi nhận lượt giao nhận hàng hóa nhà cung cấp tại cổng',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_SupplierDelivery' }) },
      responses: { 201: { description: 'Đã ghi nhận giao hàng', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/guard/emergency-mode': {
    get: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal, teacher] Kiểm tra trạng thái Cảnh báo Khẩn cấp hiện hành của trường',
      responses: { 200: { description: 'Trạng thái khẩn cấp hiện tại', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    post: {
      tags: ['07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)'],
      summary: '[guard, admin, principal] Kích hoạt chế độ Cảnh báo Khẩn cấp toàn trường (khóa cổng / sơ tán)',
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['type', 'reason'], properties: { type: { type: 'string', example: 'lockdown' }, reason: { type: 'string', example: 'Kiểm soát an ninh khẩn cấp cổng chính' } } }) },
      responses: { 201: { description: 'Đã kích hoạt chế độ khẩn cấp', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  }
};

module.exports = {
  jsonContent,
  standardErrorResponses,
  idParam,
  swaggerPathsPart1
};

