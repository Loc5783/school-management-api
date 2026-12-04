'use strict';

/**
 * @fileoverview Đặc tả chi tiết API Phần 3 (Tags 11 → 14):
 * - 11. Bếp ăn, Thực đơn Mẫu Chuẩn Dinh dưỡng & An toàn Thực phẩm (Nutrition)
 * - 12. Mua sắm & Cơ sở vật chất (Procurement & Assets)
 * - 13. Thông báo, Tin nhắn, Sổ Chăm sóc Lớp & Phản hồi Phụ huynh (Communication)
 * - 14. Báo cáo Điều hành, Chỉ đạo Hiệu trưởng & Thống kê (Reports)
 */

const { jsonContent, idParam } = require('./swaggerPathsPart1');

const swaggerPathsPart3 = {
  // ============================================================================
  // 11. BẾP ĂN, THỰC ĐƠN MẪU CHUẨN DINH DƯỠNG & AN TOÀN THỰC PHẨM (NUTRITION)
  // ============================================================================
  '/api/nutrition/menu-templates': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, teacher] Danh sách Thực đơn Mẫu chuẩn dinh dưỡng (từ Admin Tổng ban hành) để trường chọn áp dụng nhanh',
      responses: {
        200: { description: 'Danh sách MenuTemplate kèm hàm lượng Kcal & tỷ lệ P–L–G', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_MenuTemplate' } } } }) }
      }
    }
  },
  '/api/nutrition/dishes': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, teacher] Danh sách Món ăn (Bao gồm Món mẫu chuẩn Hệ thống + Món riêng của Trường, có chỉ số Kcal/Đạm/Béo/Đường)',
      parameters: [
        { name: 'mealType', in: 'query', schema: { type: 'string', enum: ['breakfast', 'lunch', 'snack'] } },
        { name: 'search', in: 'query', schema: { type: 'string' } }
      ],
      responses: {
        200: { description: 'Danh sách món ăn bán trú', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_Dish' } } } }) }
      }
    },
    post: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, chef] Tạo mới Món ăn riêng của trường (Tự động tính năng lượng Kcal & chất dinh dưỡng từ định lượng nguyên liệu)',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_Dish' }) },
      responses: { 201: { description: 'Món ăn vừa tạo', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Dish' } } }) } }
    }
  },
  '/api/nutrition/dishes/{id}': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, teacher] Xem chi tiết công thức định lượng & hàm lượng dinh dưỡng của một Món ăn',
      parameters: [idParam('id', 'ID món ăn Dish')],
      responses: { 200: { description: 'Chi tiết món ăn', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Dish' } } }) } }
    },
    put: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, chef] Cập nhật công thức hoặc định lượng nguyên liệu của Món ăn thuộc trường',
      parameters: [idParam('id', 'ID món ăn Dish')],
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_Dish' }) },
      responses: { 200: { description: 'Đã cập nhật món ăn', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    },
    delete: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, chef] Xóa Món ăn riêng của trường (bảo vệ không xóa nếu đang gắn trong thực đơn tuần)',
      parameters: [idParam('id', 'ID món ăn Dish')],
      responses: { 200: { description: 'Đã xóa món ăn', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },
  '/api/nutrition/menus/auto-generate': {
    post: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, chef] Tự động xếp Thực đơn Tuần thông minh 5 ngày (2 chế độ: Theo tồn kho FEFO hoặc Tối ưu dinh dưỡng kèm dự trù mua thêm)',
      requestBody: {
        required: false,
        content: jsonContent({
          type: 'object',
          properties: {
            inventoryMode: { type: 'string', enum: ['use_inventory', 'ignore_inventory'] },
            strictStockOnly: { type: 'boolean' },
            targetAgeGroup: { type: 'string', enum: ['infant', 'nursery', 'preschool', 'all'] },
            dietaryRegime: { type: 'string', enum: ['balanced', 'height_immunity', 'underweight_boost', 'weight_control', 'gentle_digestion'] },
            season: { type: 'string', enum: ['all_year', 'spring_summer', 'autumn_winter'] },
            applyScope: { type: 'string', enum: ['school_wide', 'preschool_group', 'nursery_group', 'single'] }
          }
        })
      },
      responses: { 200: { description: 'Thực đơn 5 ngày hợp lý & bảng dự trù nguyên liệu thiếu', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/nutrition/menus/check-compatibility': {
    post: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, teacher] Kiểm tra tương kỵ thực phẩm, nguy cơ rối loạn tiêu hóa & an toàn lứa tuổi trên thực đơn',
      responses: { 200: { description: 'Báo cáo tương kỵ hardBlocks & cautions', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/nutrition/dishes/{id}/clone-to-school': {
    post: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, chef] Sao chép 1 chạm Món ăn mẫu của Hệ thống về danh mục riêng của Trường để tùy biến khẩu vị / định lượng',
      parameters: [idParam('id', 'ID món ăn mẫu Hệ thống')],
      responses: { 201: { description: 'Bản sao món ăn riêng cho trường', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Dish' } } }) } }
    }
  },
  '/api/nutrition/ingredients': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, accountant, teacher] Danh mục Nguyên liệu thực phẩm kèm dinh dưỡng trên 100g & nhóm gây dị ứng',
      responses: { 200: { description: 'Danh sách IngredientMaster', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_IngredientMaster' } } } }) } }
    },
    post: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, chef] Thêm Nguyên liệu thực phẩm mới vào danh mục của trường',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_IngredientMaster' }) },
      responses: { 201: { description: 'Nguyên liệu vừa tạo', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_IngredientMaster' } } }) } }
    }
  },
  '/api/nutrition/menus': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, teacher, parent] Xem Thực đơn tuần theo Nhóm tuổi / Lớp học kèm phân tích cân đối dinh dưỡng Kcal & P–L–G',
      parameters: [
        { name: 'weekStart', in: 'query', schema: { type: 'string', format: 'date' } },
        { name: 'ageGroup', in: 'query', schema: { type: 'string' } },
        { name: 'classroomId', in: 'query', schema: { type: 'string' } }
      ],
      responses: {
        200: { description: 'Danh sách thực đơn tuần', content: jsonContent({ type: 'object', properties: { success: { type: 'boolean' }, data: { type: 'array', items: { $ref: '#/components/schemas/DB_Menu' } } } }) }
      }
    },
    post: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, chef] Tạo Thực đơn tuần mới (Hỗ trợ khởi tạo từ Thực đơn Mẫu Hệ thống & tự động đối chiếu cảnh báo dị ứng học sinh)',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_Menu' }) },
      responses: { 201: { description: 'Thực đơn vừa tạo', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Menu' } } }) } }
    }
  },
  '/api/nutrition/menus/bulk-create': {
    post: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, chef] Áp dụng Thực đơn tuần đồng loạt cho nhiều lớp / khối tuổi cùng lúc',
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { templateId: { type: 'string' }, classroomIds: { type: 'array', items: { type: 'string' } }, weekStart: { type: 'string', format: 'date' } } }) },
      responses: { 201: { description: 'Danh sách thực đơn tuần vừa khởi tạo hàng loạt', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/nutrition/menus/{id}/approve': {
    post: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal] Ban Giám hiệu phê duyệt & công bố Thực đơn tuần tới Giáo viên và Phụ huynh',
      parameters: [idParam('id', 'ID thực đơn Menu')],
      responses: { 200: { description: 'Thực đơn đã được phê duyệt', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/nutrition/allergies-overview': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, teacher] Tổng hợp danh sách toàn bộ học sinh có cơ địa dị ứng thực phẩm theo từng lớp',
      responses: { 200: { description: 'Danh sách trẻ dị ứng cần chế biến suất ăn riêng', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/nutrition/servings/daily': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, teacher] Kế hoạch chia suất ăn trong ngày tự động tính từ sĩ số Có mặt + Đi muộn (theo múi giờ Việt Nam)',
      parameters: [{ name: 'date', in: 'query', schema: { type: 'string', example: '2026-12-04' } }],
      responses: { 200: { description: 'Số suất ăn theo từng lớp & danh sách học sinh dị ứng cần suất riêng', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/nutrition/servings/operations': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, teacher] Tiến độ vận hành suất ăn từng lớp trong ngày (Bếp nấu xong → Giao về lớp → Giáo viên xác nhận đủ suất)',
      parameters: [{ name: 'date', in: 'query', schema: { type: 'string', example: '2026-12-04' } }],
      responses: { 200: { description: 'Trạng thái giao nhận suất ăn theo lớp', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/nutrition/servings/operations/{classroomId}/received': {
    put: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[teacher] Giáo viên lớp xác nhận đã nhận đủ suất ăn thường & suất ăn riêng cho trẻ dị ứng',
      parameters: [idParam('classroomId', 'ID lớp học')],
      requestBody: { required: false, content: jsonContent({ type: 'object', properties: { date: { type: 'string', format: 'date' }, note: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã xác nhận lớp nhận suất ăn', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/nutrition/safety/day': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, teacher] Hồ sơ Kiểm thực 3 bước & An toàn vệ sinh thực phẩm trong ngày',
      parameters: [{ name: 'date', in: 'query', schema: { type: 'string', example: '2026-12-04' } }],
      responses: { 200: { description: 'Trạng thái kiểm thực 3 bước theo từng bữa ăn', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/nutrition/food-samples': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, teacher] Sổ theo dõi Lưu mẫu thức ăn 24 giờ',
      responses: {
        200: { description: 'Danh sách mẫu lưu thức ăn', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_FoodSample' } } } }) }
      }
    },
    post: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, chef] Ghi sổ niêm phong Mẫu lưu thức ăn mới (tự động tính mốc đủ 24 giờ hủy mẫu)',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_FoodSample' }) },
      responses: { 201: { description: 'Đã ghi sổ lưu mẫu thức ăn', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/nutrition/inventory': {
    get: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, principal, chef, accountant, teacher] Tồn kho thực phẩm nhà bếp theo lô & cảnh báo cận hạn sử dụng',
      responses: { 200: { description: 'Danh sách lô tồn kho thực phẩm', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_Inventory' } } } }) } }
    }
  },
  '/api/nutrition/inventory/import': {
    post: {
      tags: ['11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)'],
      summary: '[admin, chef, accountant] Nhập kho lô thực phẩm mới kèm nguồn gốc nhà cung cấp & hạn sử dụng',
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['ingredientId', 'quantity', 'unitPrice'], properties: { ingredientId: { type: 'string' }, supplierId: { type: 'string' }, quantity: { type: 'number', example: 25 }, unitPrice: { type: 'number', example: 85000 }, expiryDate: { type: 'string', format: 'date' } } }) },
      responses: { 201: { description: 'Đã nhập kho thực phẩm', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },

  // ============================================================================
  // 12. MUA SẮM & CƠ SỞ VẬT CHẤT (PROCUREMENT & ASSETS)
  // ============================================================================
  '/api/procurement/assets': {
    get: {
      tags: ['12. Mua sắm & Cơ sở vật chất (Procurement & Assets)'],
      summary: '[admin, principal, accountant, teacher] Danh sách Tài sản & Thiết bị nhà trường',
      responses: {
        200: { description: 'Danh mục tài sản kèm lịch sử bảo trì', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_Asset' } } } }) }
      }
    },
    post: {
      tags: ['12. Mua sắm & Cơ sở vật chất (Procurement & Assets)'],
      summary: '[admin, principal] Ghi nhận Tài sản mới vào danh mục quản lý',
      requestBody: {
        required: true,
        content: jsonContent({
          type: 'object',
          required: ['itemId', 'name', 'location', 'originalCost'],
          properties: {
            itemId: { type: 'string' },
            name: { type: 'string', example: 'Điều hòa Daikin Inverter 1.5HP' },
            category: { type: 'string', example: 'equipment' },
            location: { type: 'string', example: 'Lớp Nhà trẻ 6-12A' },
            originalCost: { type: 'number', example: 11500000 },
            serialNumber: { type: 'string', example: 'DK-2026-9981' }
          }
        })
      },
      responses: { 201: { description: 'Tài sản vừa lưu', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Asset' } } }) } }
    }
  },
  '/api/procurement/assets/{id}/maintenance': {
    post: {
      tags: ['12. Mua sắm & Cơ sở vật chất (Procurement & Assets)'],
      summary: '[admin, principal] Ghi nhận lịch sử bảo trì / sửa chữa thiết bị tài sản',
      parameters: [idParam('id', 'ID tài sản Asset')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['description'], properties: { description: { type: 'string', example: 'Vệ sinh bảo dưỡng định kỳ đầu học kỳ' }, cost: { type: 'number', example: 350000 } } }) },
      responses: { 200: { description: 'Đã ghi nhật ký bảo trì', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/procurement/requests': {
    get: {
      tags: ['12. Mua sắm & Cơ sở vật chất (Procurement & Assets)'],
      summary: 'Danh sách Đề xuất mua sắm thiết bị / học phẩm của các lớp & bộ phận',
      responses: {
        200: { description: 'Danh sách đề xuất mua sắm', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_ProcurementRequest' } } } }) }
      }
    },
    post: {
      tags: ['12. Mua sắm & Cơ sở vật chất (Procurement & Assets)'],
      summary: '[admin, principal, teacher, accountant, chef] Tạo Đề xuất mua sắm học cụ / vật tư mới',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_ProcurementRequest' }) },
      responses: { 201: { description: 'Đề xuất vừa tạo', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_ProcurementRequest' } } }) } }
    }
  },
  '/api/procurement/requests/{id}/approve': {
    put: {
      tags: ['12. Mua sắm & Cơ sở vật chất (Procurement & Assets)'],
      summary: '[admin, principal] Hiệu trưởng phê duyệt hoặc từ chối Đề xuất mua sắm',
      parameters: [idParam('id', 'ID đề xuất ProcurementRequest')],
      requestBody: { required: true, content: jsonContent({ type: 'object', properties: { status: { type: 'string', enum: ['approved', 'rejected'] }, note: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã cập nhật trạng thái duyệt đề xuất', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/procurement/orders': {
    get: {
      tags: ['12. Mua sắm & Cơ sở vật chất (Procurement & Assets)'],
      summary: '[admin, principal, accountant] Danh sách Đơn đặt hàng nhà cung cấp (PurchaseOrder)',
      responses: { 200: { description: 'Danh sách đơn đặt hàng', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_PurchaseOrder' } } } }) } }
    },
    post: {
      tags: ['12. Mua sắm & Cơ sở vật chất (Procurement & Assets)'],
      summary: '[admin, principal, accountant] Lập Đơn đặt hàng từ các đề xuất mua sắm đã duyệt',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_PurchaseOrder' }) },
      responses: { 201: { description: 'Đơn đặt hàng vừa tạo', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_PurchaseOrder' } } }) } }
    }
  },

  // ============================================================================
  // 13. THÔNG BÁO, TIN NHẮN, SỔ CHĂM SÓC LỚP & PHẢN HỒI PHỤ HUYNH (COMMUNICATION)
  // ============================================================================
  '/api/notifications': {
    get: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[Mọi vai trò] Danh sách Thông báo của người dùng đang đăng nhập',
      parameters: [
        { name: 'unread', in: 'query', schema: { type: 'boolean' } },
        { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 15 } }
      ],
      responses: {
        200: { description: 'Danh sách thông báo kèm số lượng chưa đọc', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_Notification' } }, unreadCount: { type: 'integer', example: 2 } } }) }
      }
    },
    post: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[admin, principal] Gửi thông báo chủ động tới Phụ huynh hoặc Nhân sự trong trường',
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['title', 'message'], properties: { title: { type: 'string' }, message: { type: 'string' }, targetRoles: { type: 'array', items: { type: 'string' } } } }) },
      responses: { 201: { description: 'Đã gửi thông báo', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/notifications/read-all': {
    patch: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[Mọi vai trò] Đánh dấu tất cả thông báo của tôi là đã đọc',
      responses: { 200: { description: 'Đã đánh dấu đã đọc toàn bộ', content: jsonContent({ $ref: '#/components/schemas/ApiMessageResponse' }) } }
    }
  },
  '/api/class-communication/care-reports': {
    get: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[admin, principal, teacher, parent] Xem Sổ chăm sóc lớp hàng ngày (Ăn uống, Ngủ trưa, Vệ sinh, Tâm trạng & Hoạt động trên lớp)',
      parameters: [
        { name: 'classroomId', in: 'query', schema: { type: 'string' } },
        { name: 'date', in: 'query', schema: { type: 'string', format: 'date', example: '2026-12-04' } }
      ],
      responses: {
        200: { description: 'Danh sách Sổ chăm sóc lớp ClassroomDailyCareReport', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_ClassroomDailyCareReport' } } } }) }
      }
    },
    put: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[admin, principal, teacher] Lưu / Cập nhật Sổ chăm sóc hàng ngày của lớp & gửi thông báo tới Phụ huynh',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_ClassroomDailyCareReport' }) },
      responses: { 200: { description: 'Đã lưu sổ chăm sóc lớp', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/class-communication/announcements': {
    get: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[admin, principal, teacher, parent] Danh sách Bản tin & Dặn dò cấp Lớp học gửi tới Phụ huynh',
      parameters: [{ name: 'classroomId', in: 'query', schema: { type: 'string' } }],
      responses: { 200: { description: 'Danh sách ClassroomAnnouncement', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_ClassroomAnnouncement' } } } }) } }
    },
    post: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[admin, principal, teacher] Giáo viên / Nhà trường đăng Bản tin thông báo mới cho Phụ huynh một hoặc nhiều lớp',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_ClassroomAnnouncement' }) },
      responses: { 201: { description: 'Đã đăng thông báo lớp', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/chat/contacts': {
    get: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[parent, teacher, admin, principal] Danh bạ liên lạc hợp lệ (Giáo viên chỉ thấy Phụ huynh lớp mình; Phụ huynh chỉ thấy Giáo viên lớp con)',
      responses: { 200: { description: 'Danh sách liên hệ nhắn tin 1-1', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/chat/conversations': {
    get: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[parent, teacher] Danh sách cuộc trò chuyện trực tiếp 1–1 giữa Phụ huynh & Giáo viên lớp con theo học',
      responses: {
        200: { description: 'Danh sách hội thoại', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_Conversation' } } } }) }
      }
    },
    post: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[parent, teacher] Mở hoặc lấy phòng trò chuyện 1–1 gắn với học sinh',
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['participantId'], properties: { participantId: { type: 'string' }, studentId: { type: 'string' } } }) },
      responses: { 200: { description: 'Phòng hội thoại Conversation', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Conversation' } } }) } }
    }
  },
  '/api/chat/conversations/{id}/messages': {
    get: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[parent, teacher] Lấy lịch sử tin nhắn trong một cuộc hội thoại (có phân trang)',
      parameters: [idParam('id', 'ID cuộc hội thoại Conversation')],
      responses: { 200: { description: 'Danh sách ChatMessage', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_ChatMessage' } } } }) } }
    },
    post: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[parent, teacher] Gửi tin nhắn mới trong cuộc trò chuyện',
      parameters: [idParam('id', 'ID cuộc hội thoại Conversation')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['content'], properties: { content: { type: 'string', example: 'Chào cô, hôm nay nhờ cô cho bé uống thêm nước ấm giúp gia đình ạ.' } } }) },
      responses: { 201: { description: 'Tin nhắn vừa gửi', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_ChatMessage' } } }) } }
    }
  },
  '/api/parent-feedback': {
    get: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[parent, admin, principal] Danh sách Ý kiến / Góp ý của Phụ huynh gửi Ban Giám hiệu',
      responses: {
        200: { description: 'Danh sách phản hồi phụ huynh', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_ParentFeedback' } } } }) }
      }
    },
    post: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[parent] Phụ huynh gửi Ý kiến góp ý / câu hỏi tới Ban Giám hiệu nhà trường',
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['title', 'content'], properties: { studentId: { type: 'string' }, category: { type: 'string', example: 'nutrition' }, title: { type: 'string' }, content: { type: 'string' } } }) },
      responses: { 201: { description: 'Đã gửi phản hồi', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/parent-feedback/{id}/respond': {
    patch: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[admin, principal] Ban Giám hiệu phản hồi chính thức ý kiến góp ý của Phụ huynh',
      parameters: [idParam('id', 'ID góp ý ParentFeedback')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['response'], properties: { response: { type: 'string', example: 'Cảm ơn quý phụ huynh, nhà trường đã tiếp nhận và điều chỉnh ngay trong tuần này.' } } }) },
      responses: { 200: { description: 'Đã gửi phản hồi cho Phụ huynh', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/student-profile-change-requests': {
    get: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[parent, admin, principal] Danh sách Yêu cầu Phụ huynh đề nghị cập nhật hồ sơ con / người đón ủy quyền chờ duyệt',
      responses: {
        200: { description: 'Danh sách yêu cầu cập nhật hồ sơ', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_StudentProfileChangeRequest' } } } }) }
      }
    },
    post: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[parent] Phụ huynh gửi Yêu cầu cập nhật thông tin y tế, địa chỉ hoặc người đón ủy quyền của con',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_StudentProfileChangeRequest' }) },
      responses: { 201: { description: 'Đã gửi yêu cầu cập nhật hồ sơ chờ duyệt', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/student-profile-change-requests/{id}/review': {
    patch: {
      tags: ['13. Thông báo, Tin nhắn & Phản hồi (Communication)'],
      summary: '[admin, principal] Duyệt hoặc từ chối Yêu cầu cập nhật hồ sơ học sinh (Khi duyệt sẽ tự động áp dụng vào bảng Student)',
      parameters: [idParam('id', 'ID yêu cầu StudentProfileChangeRequest')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['approved', 'rejected'] }, reviewNote: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã xử lý yêu cầu cập nhật hồ sơ', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },

  // ============================================================================
  // 14. BÁO CÁO ĐIỀU HÀNH, SỔ GIÁM ĐỐC & THỐNG KÊ ĐỊNH KỲ (REPORTS)
  // ============================================================================
  '/api/reports/dashboard': {
    get: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[admin, principal, teacher] Số liệu Tổng quan Dashboard (Sĩ số, Nhân sự, Lớp học, Doanh thu hôm nay, Biểu đồ Điểm danh & Cảnh báo vận hành)',
      parameters: [
        { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
        { name: 'limit', in: 'query', schema: { type: 'integer', default: 10 } }
      ],
      responses: {
        200: {
          description: 'Dữ liệu tổng quan toàn trường (hoặc phạm vi lớp của Giáo viên)',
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
                      totalStudents: { type: 'integer', example: 145 },
                      totalStaff: { type: 'integer', example: 24 },
                      totalClassrooms: { type: 'integer', example: 7 },
                      todayRevenue: { type: 'number', example: 122200000 }
                    }
                  },
                  attendanceSummary: {
                    type: 'object',
                    properties: {
                      total: { type: 'integer', example: 145 },
                      present: { type: 'integer', example: 132 },
                      late: { type: 'integer', example: 4 },
                      absent: { type: 'integer', example: 2 },
                      absent_permission: { type: 'integer', example: 7 }
                    }
                  },
                  recentAttendance: { type: 'array', items: { $ref: '#/components/schemas/DB_StudentAttendance' } }
                }
              }
            }
          })
        }
      }
    }
  },
  '/api/reports/executive-summary': {
    get: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[principal, admin] Bức tranh Điều hành Tổng thể dành cho Hiệu trưởng (Chuyên cần, Bán trú, Nhân sự, Thu chi & An toàn trường học)',
      responses: { 200: { description: 'Tổng hợp chỉ số điều hành cấp Hiệu trưởng', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/reports/class-quality': {
    get: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[principal, admin] Báo cáo chất lượng vận hành từng lớp (Tỷ lệ đi học, đủ giáo viên, sổ chăm sóc & phản hồi phụ huynh)',
      responses: { 200: { description: 'Chỉ số chất lượng theo từng lớp học', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/reports/principal-work': {
    get: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[principal, admin] Đếm số lượng đầu việc đang chờ Hiệu trưởng phê duyệt (Bảng lương, Đơn nghỉ, Hoàn phí, Chi vận hành, Hồ sơ, Phản hồi)',
      responses: {
        200: {
          description: 'Số lượng công việc chờ xử lý theo từng nhóm',
          content: jsonContent({
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              data: {
                type: 'object',
                properties: {
                  payroll: { type: 'integer', example: 2 },
                  leave: { type: 'integer', example: 1 },
                  refunds: { type: 'integer', example: 0 },
                  operatingExpenses: { type: 'integer', example: 1 },
                  profileChanges: { type: 'integer', example: 3 },
                  parentFeedback: { type: 'integer', example: 1 }
                }
              }
            }
          })
        }
      }
    }
  },
  '/api/reports/principal-tasks': {
    get: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[Mọi nhân sự] Danh sách Phiếu giao việc & chỉ đạo điều hành từ Ban Giám hiệu',
      responses: { 200: { description: 'Danh sách PrincipalTask', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_PrincipalTask' } } } }) } }
    },
    post: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[principal, admin] Hiệu trưởng giao việc mới cho bộ phận / nhân sự kèm hạn hoàn thành',
      requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/DB_PrincipalTask' }) },
      responses: { 201: { description: 'Đã tạo phiếu giao việc', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/reports/principal-tasks/{id}/status': {
    patch: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[Mọi nhân sự] Cập nhật tiến độ xử lý / báo cáo hoàn thành công việc được Hiệu trưởng giao',
      parameters: [idParam('id', 'ID công việc PrincipalTask')],
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] }, resultNote: { type: 'string' } } }) },
      responses: { 200: { description: 'Đã cập nhật tiến độ công việc', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/reports/class/{classroomId}': {
    get: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[admin, principal, teacher, accountant] Báo cáo chuyên cần chi tiết theo từng lớp học trong ngày',
      parameters: [
        idParam('classroomId', 'ID lớp học'),
        { name: 'date', in: 'query', schema: { type: 'string', format: 'date', example: '2026-12-04' } }
      ],
      responses: { 200: { description: 'Báo cáo điểm danh chi tiết của lớp', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/reports/finance': {
    get: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[admin, principal, accountant] Báo cáo tổng hợp thu học phí & tỷ lệ hoàn thành theo kỳ (`MM-YYYY`)',
      parameters: [{ name: 'period', in: 'query', schema: { type: 'string', example: '12-2026' } }],
      responses: { 200: { description: 'Tổng hợp thu & công nợ kỳ học phí', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) } }
    }
  },
  '/api/reports/accounting-summary': {
    get: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[admin, principal, accountant] Báo cáo Kế toán Tổng hợp Thu – Chi – Công nợ theo tháng',
      parameters: [{ name: 'month', in: 'query', required: true, schema: { type: 'string', example: '2026-12' } }],
      responses: {
        200: { description: 'Báo cáo tài chính kế toán chi tiết', content: jsonContent({ $ref: '#/components/schemas/ApiSuccessAny' }) }
      }
    }
  },
  '/api/reports': {
    get: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[admin, principal, accountant] Danh sách các Kỳ Báo cáo Định kỳ đã lưu trữ trong Kho báo cáo',
      responses: { 200: { description: 'Danh sách Report đã lưu', content: jsonContent({ type: 'object', properties: { data: { type: 'array', items: { $ref: '#/components/schemas/DB_Report' } } } }) } }
    },
    post: {
      tags: ['14. Báo cáo Điều hành & Thống kê (Reports)'],
      summary: '[admin, principal, accountant] Chụp & lưu một Kỳ Báo cáo Định kỳ mới vào Kho báo cáo nhà trường',
      requestBody: { required: true, content: jsonContent({ type: 'object', required: ['title', 'type'], properties: { title: { type: 'string', example: 'Báo cáo Chuyên cần & Tài chính Tuần 1 Tháng 12/2026' }, type: { type: 'string', enum: ['attendance', 'finance', 'student', 'class'] } } }) },
      responses: { 201: { description: 'Đã lưu kỳ báo cáo', content: jsonContent({ type: 'object', properties: { data: { $ref: '#/components/schemas/DB_Report' } } }) } }
    }
  }
};

module.exports = { swaggerPathsPart3 };

