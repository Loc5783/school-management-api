'use strict';

/**
 * @fileoverview Đặc tả OpenAPI 3.0.3 đầy đủ cho phân hệ Bếp ăn bán trú, Thực đơn dinh dưỡng,
 * Món ăn riêng của trường, Quét dị ứng & Khay thay thế, Xuất kho FEFO, Lưu mẫu 24h (QĐ 1246/BYT) và Kiểm thực 3 bước.
 */

const {
  pathParam,
  queryParam,
  paginationQueryParams,
  op
} = require('./swaggerHelpers');

const TAG_NUTRITION = '11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)';

const idParam = pathParam('id', 'ObjectId của bản ghi');
const classroomIdParam = pathParam('classroomId', 'ObjectId của Lớp học');

const swaggerNutritionPaths = {
  // Món ăn riêng của trường & Cảnh báo dị ứng chuẩn hóa P0
  '/api/nutrition/dishes/quick-school': {
    post: op({
      tag: TAG_NUTRITION,
      summary: 'Tạo nhanh Món ăn riêng của Trường để kết hợp cùng Kho món chuẩn khi xếp thực đơn tự động',
      description: 'Món ăn tạo mới gắn `tenantId` của trường, khai báo rõ nhóm tuổi, thành phần dị ứng (`allergens`) và dưỡng chất Kcal/P-L-G để bộ xếp thực đơn ngẫu nhiên ưu tiên sử dụng.',
      bodySchema: {
        type: 'object',
        required: ['name', 'mealSlot'],
        properties: {
          name: { type: 'string', example: 'Canh cá rô đồng rau cải (Món riêng trường FPT)' },
          mealSlot: { type: 'string', example: 'lunch_soup' },
          ageGroup: { type: 'string', enum: ['toddler', 'preschool', 'all'], example: 'preschool' },
          calories: { type: 'number', example: 145 },
          allergens: { type: 'array', items: { type: 'string' }, example: ['Cá'] },
          replacementFor: { type: 'array', items: { type: 'string' }, example: [] }
        }
      },
      resStatus: 201
    })
  },
  '/api/nutrition/classrooms': {
    get: op({
      tag: TAG_NUTRITION,
      summary: 'Danh sách lớp học phục vụ Bếp bán trú (Loại lớp 0 học sinh khỏi mẫu số, báo rõ còn bao nhiêu trẻ chưa điểm danh)',
      params: [queryParam('date', 'Ngày phục vụ (YYYY-MM-DD)', 'string', '2026-12-23')]
    })
  },
  '/api/nutrition/classrooms/{id}/dietary-alerts': {
    get: op({
      tag: TAG_NUTRITION,
      summary: 'Danh sách cảnh báo Dị ứng thật, Bệnh lý & Chế độ ăn đặc biệt của 1 Lớp (Đã lọc sạch giá trị "Không" / "Ko" / "N/A")',
      params: [pathParam('id', 'ObjectId Lớp học')]
    })
  },

  // Quy trình Thực đơn tuần (Trình duyệt, Trả lại, Lưu trữ, Nhân bản & Quét dị ứng)
  '/api/nutrition/menus/{id}': {
    get: op({ tag: TAG_NUTRITION, summary: 'Xem chi tiết Thực đơn tuần kèm đánh giá lệch chuẩn Kcal / Đạm – Béo – Bột theo từng ngày', params: [idParam] }),
    put: op({ tag: TAG_NUTRITION, summary: 'Cập nhật các bữa ăn trong Thực đơn tuần (Chặn món sai nhóm tuổi hoặc chứa chất trẻ dị ứng trên khay thay thế)', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } })
  },
  '/api/nutrition/menus/{id}/submit': {
    post: op({ tag: TAG_NUTRITION, summary: 'Bếp trưởng trình Thực đơn tuần lên Ban Giám hiệu phê duyệt', params: [idParam], bodyRequired: false })
  },
  '/api/nutrition/menus/{id}/return': {
    post: op({
      tag: TAG_NUTRITION,
      summary: 'Ban Giám hiệu trả lại Thực đơn tuần để Bếp điều chỉnh (Kèm ghi chú lý do)',
      params: [idParam],
      bodySchema: { type: 'object', required: ['reason'], properties: { reason: { type: 'string', example: 'Thứ Tư tỷ lệ chất béo còn thấp, đề nghị bổ sung món phụ.' } } }
    })
  },
  '/api/nutrition/menus/{id}/archive': {
    post: op({ tag: TAG_NUTRITION, summary: 'Lưu trữ Thực đơn tuần cũ vào kho lịch sử', params: [idParam], bodyRequired: false })
  },
  '/api/nutrition/menus/clone': {
    post: op({
      tag: TAG_NUTRITION,
      summary: 'Nhân bản Thực đơn từ tuần mẫu sang tuần mới để chỉnh sửa nhanh',
      bodySchema: { type: 'object', required: ['sourceMenuId', 'targetWeekStart'], properties: { sourceMenuId: { type: 'string' }, targetWeekStart: { type: 'string', example: '2026-12-28' } } }
    })
  },
  '/api/nutrition/menus/check-allergies': {
    post: op({
      tag: TAG_NUTRITION,
      summary: 'Quét đối chiếu tự động Thực đơn với hồ sơ dị ứng thực tế của toàn bộ trẻ đang theo học & gợi ý Khay thay thế an toàn',
      bodySchema: { type: 'object', properties: { menuId: { type: 'string' }, dailyMeals: { type: 'array', items: { type: 'object' } } } }
    })
  },
  '/api/nutrition/normalize-real-data': {
    post: op({ tag: TAG_NUTRITION, summary: 'Chuẩn hóa dữ liệu dinh dưỡng & danh mục nguyên liệu thực tế của trường', bodyRequired: false })
  },
  '/api/nutrition/legal-standards': {
    get: op({ tag: TAG_NUTRITION, summary: 'Danh mục văn bản căn cứ pháp lý & khoảng khuyến nghị dinh dưỡng mầm non (Số lượng tính động từ dữ liệu thật)' })
  },
  '/api/nutrition/storage-regulations': {
    get: op({ tag: TAG_NUTRITION, summary: 'Quy chuẩn nhiệt độ & thời hạn bảo quản kho thực phẩm tươi sống / kho khô mầm non' })
  },
  '/api/nutrition/ingredients/{id}': {
    put: op({ tag: TAG_NUTRITION, summary: 'Cập nhật định mức dinh dưỡng & nhóm chất gây dị ứng của Nguyên liệu', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } }),
    delete: op({ tag: TAG_NUTRITION, summary: 'Xóa nguyên liệu chưa gắn vào công thức món ăn đang dùng', params: [idParam] })
  },

  // Kho thực phẩm Bếp ăn theo nguyên tắc FEFO (Hết hạn trước xuất trước)
  '/api/nutrition/inventory/export': {
    post: op({
      tag: TAG_NUTRITION,
      summary: 'Xuất kho thực phẩm nấu ăn trong ngày theo nguyên tắc FEFO (First-Expired, First-Out — ACID Transaction)',
      bodySchema: {
        type: 'object',
        required: ['items'],
        properties: {
          exportDate: { type: 'string', example: '2026-12-23' },
          items: { type: 'array', items: { type: 'object', properties: { ingredientId: { type: 'string' }, quantity: { type: 'number', example: 12.5 } } } }
        }
      }
    })
  },
  '/api/nutrition/inventory/dispose-expired': {
    post: op({ tag: TAG_NUTRITION, summary: 'Tiêu hủy toàn bộ lô thực phẩm quá hạn sử dụng kèm biên bản kiểm thực', bodySchema: { type: 'object', properties: { note: { type: 'string' } } }, bodyRequired: false })
  },
  '/api/nutrition/inventory/{id}/dispose': {
    post: op({ tag: TAG_NUTRITION, summary: 'Tiêu hủy 1 lô nguyên liệu hỏng / không đạt cảm quan', params: [idParam], bodySchema: { type: 'object', required: ['reason'], properties: { quantity: { type: 'number' }, reason: { type: 'string' } } } })
  },
  '/api/nutrition/inventory/{id}/return': {
    post: op({ tag: TAG_NUTRITION, summary: 'Hoàn trả nguyên liệu thừa chưa chế biến về kho trong ngày', params: [idParam], bodySchema: { type: 'object', required: ['quantity'], properties: { quantity: { type: 'number' }, note: { type: 'string' } } } })
  },
  '/api/nutrition/inventory/{id}/reconcile': {
    post: op({ tag: TAG_NUTRITION, summary: 'Kiểm kê đối chiếu tồn kho thực tế của lô thực phẩm', params: [idParam], bodySchema: { type: 'object', required: ['actualQuantity'], properties: { actualQuantity: { type: 'number' }, reason: { type: 'string' } } } })
  },
  '/api/nutrition/inventory/reconciliations': {
    get: op({ tag: TAG_NUTRITION, summary: 'Lịch sử các biên bản kiểm kê kho bếp', params: paginationQueryParams })
  },
  '/api/nutrition/inventory/alerts': {
    get: op({ tag: TAG_NUTRITION, summary: 'Cảnh báo lô thực phẩm sắp hết hạn hoặc chạm ngưỡng tồn tối thiểu' })
  },
  '/api/nutrition/inventory/report-shortage': {
    post: op({ tag: TAG_NUTRITION, summary: 'Bếp trưởng báo thiếu hụt nguyên liệu đột xuất lên Ban Giám hiệu & Kế toán', bodySchema: { type: 'object', additionalProperties: true } })
  },
  '/api/nutrition/inventory/transactions': {
    get: op({ tag: TAG_NUTRITION, summary: ' Thẻ kho — Nhật ký nhập, xuất FEFO, hoàn kho và tiêu hủy thực phẩm', params: paginationQueryParams })
  },

  // Nhà cung cấp thực phẩm, Kế hoạch đi chợ ngày, Thiết bị bếp & Tổ Bếp tự đồng bộ từ HR
  '/api/nutrition/suppliers': {
    get: op({ tag: TAG_NUTRITION, summary: 'Danh sách Nhà cung cấp thực phẩm kèm giấy chứng nhận VSATTP' }),
    post: op({ tag: TAG_NUTRITION, summary: 'Thêm Nhà cung cấp thực phẩm mới', bodySchema: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, phone: { type: 'string' }, foodSafetyCertNo: { type: 'string' } } }, resStatus: 201 })
  },
  '/api/nutrition/suppliers/{id}': {
    put: op({ tag: TAG_NUTRITION, summary: 'Cập nhật thông tin & hạn giấy phép VSATTP của Nhà cung cấp thực phẩm', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } }),
    delete: op({ tag: TAG_NUTRITION, summary: 'Ngừng sử dụng / Xóa Nhà cung cấp thực phẩm', params: [idParam] })
  },
  '/api/nutrition/procurement/daily-plan': {
    get: op({ tag: TAG_NUTRITION, summary: 'Dự trù định lượng thực phẩm cần nhập trong ngày theo sĩ số điểm danh & thực đơn', params: [queryParam('date', 'Ngày nấu (YYYY-MM-DD)', 'string', '2026-12-23')] })
  },
  '/api/nutrition/procurement/receive-batch': {
    post: op({ tag: TAG_NUTRITION, summary: 'Tiếp nhận lô thực phẩm tươi sống đầu giờ sáng (Kết hợp Bước 1 Kiểm thực 3 bước & nhập kho FEFO)', bodySchema: { type: 'object', additionalProperties: true }, resStatus: 201 })
  },
  '/api/nutrition/equipment': {
    get: op({ tag: TAG_NUTRITION, summary: 'Danh mục trang thiết bị nhà bếp (Tủ lưu mẫu 2–8°C, tủ sấy bát, bếp công nghiệp)' }),
    post: op({ tag: TAG_NUTRITION, summary: 'Thêm thiết bị nhà bếp mới', bodySchema: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, status: { type: 'string' } } }, resStatus: 201 })
  },
  '/api/nutrition/equipment/{id}': {
    put: op({ tag: TAG_NUTRITION, summary: 'Cập nhật tình trạng thiết bị bếp', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } }),
    delete: op({ tag: TAG_NUTRITION, summary: 'Xóa thiết bị bếp', params: [idParam] })
  },
  '/api/nutrition/equipment/{id}/maintenance': {
    post: op({ tag: TAG_NUTRITION, summary: 'Ghi nhật ký bảo dưỡng / kiểm tra nhiệt độ tủ lưu mẫu 2–8°C', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } })
  },
  '/api/nutrition/staff': {
    get: op({ tag: TAG_NUTRITION, summary: 'Danh sách thành viên Tổ Bếp (Tự động kết nối từ hồ sơ Nhân sự HR kèm hạn khám sức khỏe định kỳ)' }),
    post: op({ tag: TAG_NUTRITION, summary: 'Bổ sung thông tin chuyên môn VSATTP cho nhân sự Tổ Bếp', bodySchema: { type: 'object', additionalProperties: true }, resStatus: 201 })
  },
  '/api/nutrition/staff/sync-from-hr': {
    post: op({ tag: TAG_NUTRITION, summary: 'Đồng bộ tức thời danh sách nhân sự bộ phận Bếp từ phân hệ HR sang Tổ Bếp', bodyRequired: false })
  },
  '/api/nutrition/staff/{id}': {
    put: op({ tag: TAG_NUTRITION, summary: 'Cập nhật giấy khám sức khỏe & tập huấn VSATTP của nhân viên Bếp', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } }),
    delete: op({ tag: TAG_NUTRITION, summary: 'Gỡ hồ sơ phụ trợ Tổ Bếp', params: [idParam] })
  },

  // Lưu mẫu thức ăn 24h (QĐ 1246/BYT: >= 100g món đặc, >= 150ml món lỏng, bảo quản 2–8°C đủ 24h) & Kiểm thực 3 bước
  '/api/nutrition/food-samples/bulk-create': {
    post: op({
      tag: TAG_NUTRITION,
      summary: 'Khởi tạo hàng loạt hộp Lưu mẫu thức ăn 24h từ toàn bộ món trong Thực đơn ngày hôm nay (Chuẩn QĐ 1246/BYT: >=100g / >=150ml, 2–8°C)',
      bodySchema: { type: 'object', properties: { date: { type: 'string', example: '2026-12-23' }, temperatureC: { type: 'number', example: 4 } } }
    })
  },
  '/api/nutrition/food-samples/bulk-dispose': {
    post: op({ tag: TAG_NUTRITION, summary: 'Hủy đồng loạt các mẫu lưu thức ăn đã đủ 24 giờ an toàn không xảy ra sự cố ATTP', bodySchema: { type: 'object', properties: { sampleIds: { type: 'array', items: { type: 'string' } } } } })
  },
  '/api/nutrition/food-samples/{id}/dispose': {
    put: op({ tag: TAG_NUTRITION, summary: 'Xác nhận hủy mẫu lưu thức ăn sau khi đã lưu đủ 24 giờ (Chặn hủy sớm nếu chưa đủ 24h)', params: [idParam], bodySchema: { type: 'object', properties: { note: { type: 'string' } } }, bodyRequired: false })
  },
  '/api/nutrition/food-inspections': {
    get: op({ tag: TAG_NUTRITION, summary: 'Sổ Kiểm thực 3 bước theo Quyết định 1246/QĐ-BYT', params: [queryParam('date', 'Ngày kiểm thực (YYYY-MM-DD)')] }),
    post: op({ tag: TAG_NUTRITION, summary: 'Ghi biên bản Kiểm thực 3 bước (Trước chế biến · Trong chế biến · Trước khi cho trẻ ăn)', bodySchema: { type: 'object', additionalProperties: true }, resStatus: 201 })
  },
  '/api/nutrition/safety/{mealType}/steps/{step}': {
    put: op({
      tag: TAG_NUTRITION,
      summary: 'Cập nhật từng bước trong quy trình Kiểm thực 3 bước theo bữa ăn',
      params: [pathParam('mealType', 'Bữa ăn (`breakfast`, `lunch`, `snack`)', 'lunch'), pathParam('step', 'Bước kiểm thực (`1`, `2`, `3`)', '1')],
      bodySchema: { type: 'object', additionalProperties: true }
    })
  },

  // Báo cắt suất, Chia suất về lớp, Chốt sổ bếp cuối ngày & Tài chính bữa ăn
  '/api/nutrition/meal-cancellations': {
    get: op({ tag: TAG_NUTRITION, summary: 'Danh sách phiếu báo cắt suất ăn của học sinh xin nghỉ hợp lệ trước giờ chốt bếp' }),
    post: op({ tag: TAG_NUTRITION, summary: 'Gửi yêu cầu cắt suất ăn cho học sinh nghỉ có phép', bodySchema: { type: 'object', additionalProperties: true }, resStatus: 201 })
  },
  '/api/nutrition/meal-cancellations/{id}/review': {
    put: op({ tag: TAG_NUTRITION, summary: 'Bếp trưởng xác nhận / từ chối phiếu cắt suất ăn', params: [idParam], bodySchema: { type: 'object', properties: { decision: { type: 'string', enum: ['approved', 'rejected'] } } } })
  },
  '/api/nutrition/meal-cancellations/{id}': {
    delete: op({ tag: TAG_NUTRITION, summary: 'Thu hồi yêu cầu cắt suất ăn khi chưa chốt bếp', params: [idParam] })
  },
  '/api/nutrition/servings/operations/{classroomId}/report-morning': {
    post: op({ tag: TAG_NUTRITION, summary: 'Giáo viên lớp chốt Báo Bếp sĩ số ăn sáng/trưa và danh sách khay dị ứng của lớp', params: [classroomIdParam], bodyRequired: false })
  },
  '/api/nutrition/servings/operations/{classroomId}/cooked': {
    put: op({ tag: TAG_NUTRITION, summary: 'Bếp xác nhận đã chế biến xong đủ suất thường & khay thay thế dị ứng cho lớp', params: [classroomIdParam], bodyRequired: false })
  },
  '/api/nutrition/servings/operations/{classroomId}/delivered': {
    put: op({ tag: TAG_NUTRITION, summary: 'Xác nhận đã bàn giao xe chia suất ăn an toàn tới lớp học', params: [classroomIdParam], bodyRequired: false })
  },
  '/api/nutrition/servings/reconciliation': {
    get: op({ tag: TAG_NUTRITION, summary: 'Bảng đối soát suất ăn cuối ngày (Sĩ số điểm danh vs Suất đã báo vs Suất thực chia theo từng phân hiệu)', params: [queryParam('date', 'Ngày đối soát (YYYY-MM-DD)')] })
  },
  '/api/nutrition/servings/reconciliation/close': {
    post: op({
      tag: TAG_NUTRITION,
      summary: 'Chốt sổ suất ăn Bếp cuối ngày theo từng Phân hiệu (`KitchenDayClosing` — Khóa chỉnh sửa điểm danh ngày đó của phân hiệu)',
      bodySchema: { type: 'object', properties: { date: { type: 'string', example: '2026-12-23' }, note: { type: 'string' } } }
    })
  },
  '/api/nutrition/financials/daily': {
    get: op({ tag: TAG_NUTRITION, summary: 'Báo cáo chi phí nguyên liệu thực tế / đơn giá tiền ăn bình quân trên 1 trẻ trong ngày', params: [queryParam('date', 'Ngày báo cáo (YYYY-MM-DD)')] })
  },
  '/api/nutrition/requests': {
    get: op({ tag: TAG_NUTRITION, summary: 'Danh sách đề xuất mua sắm dụng cụ & vật tư nhà bếp' }),
    post: op({ tag: TAG_NUTRITION, summary: 'Tạo đề xuất mua sắm vật tư / dụng cụ nhà bếp mới', bodySchema: { type: 'object', additionalProperties: true }, resStatus: 201 })
  },
  '/api/nutrition/requests/{id}/approve': {
    put: op({ tag: TAG_NUTRITION, summary: 'Ban Giám hiệu / Kế toán phê duyệt đề xuất vật tư nhà bếp', params: [idParam], bodySchema: { type: 'object', additionalProperties: true } })
  }
};

module.exports = { swaggerNutritionPaths };
