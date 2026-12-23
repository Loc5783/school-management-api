'use strict';

/**
 * @fileoverview Đặc tả OpenAPI 3.0.3 cho các API bổ sung của phân hệ Tài chính, Học phí, Sổ quỹ,
 * Điều chỉnh phiếu thu, Chi vận hành trực tiếp và Xuất / Nhập Excel Kế toán.
 */

const {
  pathParam,
  queryParam,
  paginationQueryParams,
  op
} = require('./swaggerHelpers');

const TAG_FINANCE = '10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)';

const idParam = pathParam('id', 'ObjectId chứng từ / biểu phí / phiếu học phí');

const swaggerFinancePaths = {
  '/api/finance/classrooms': {
    get: op({
      tag: TAG_FINANCE,
      summary: 'Danh sách lớp học kèm tiến độ phát hành phiếu học phí (Cảnh báo rõ số học sinh chưa có phiếu thu trong tháng)',
      params: [queryParam('period', 'Kỳ thu học phí (MM-YYYY)', 'string', '12-2026')]
    })
  },
  '/api/finance/procurement-overview': {
    get: op({ tag: TAG_FINANCE, summary: 'Tổng quan các đơn mua sắm vật tư / thực phẩm chờ Kế toán đối soát & thanh toán' })
  },
  '/api/finance/fee-schedules/{id}': {
    delete: op({ tag: TAG_FINANCE, summary: 'Xóa biểu phí định mức chưa phát sinh phiếu thu ràng buộc', params: [idParam] })
  },
  '/api/finance/tuition': {
    post: op({
      tag: TAG_FINANCE,
      summary: 'Tạo lẻ phiếu thu học phí cho 1 học sinh (Tự động đối soát trừ tiền ăn ngày nghỉ có phép kỳ trước)',
      bodySchema: {
        type: 'object',
        required: ['studentId', 'period'],
        properties: {
          studentId: { type: 'string' },
          period: { type: 'string', example: '12-2026' },
          tuitionAmount: { type: 'number', example: 1500000 },
          mealAmount: { type: 'number', example: 600000 },
          deductExcusedMealDays: { type: 'boolean', default: true }
        }
      },
      resStatus: 201
    })
  },
  '/api/finance/tuition/bulk-additional-item': {
    post: op({
      tag: TAG_FINANCE,
      summary: 'Bổ sung hàng loạt khoản thu phụ thu / ngoại khóa / đồng phục vào các phiếu học phí đang mở của lớp hoặc toàn trường',
      bodySchema: {
        type: 'object',
        required: ['period', 'itemName', 'amount'],
        properties: {
          period: { type: 'string', example: '12-2026' },
          classroomId: { type: 'string', nullable: true },
          itemName: { type: 'string', example: 'Dã ngoại nông trại giáo dục tháng 12' },
          amount: { type: 'number', example: 150000 }
        }
      }
    })
  },
  '/api/finance/tuition/class/{classroomId}': {
    get: op({
      tag: TAG_FINANCE,
      summary: 'Danh sách phiếu học phí & tình trạng công nợ của toàn bộ học sinh trong 1 lớp theo kỳ',
      params: [pathParam('classroomId', 'ObjectId Lớp học'), queryParam('period', 'Kỳ học phí (MM-YYYY)', 'string', '12-2026')]
    })
  },
  '/api/finance/tuition/cancel/{id}': {
    put: op({
      tag: TAG_FINANCE,
      summary: 'Hủy phiếu học phí chưa phát sinh giao dịch thu tiền (Bảo vệ chứng từ không xóa cứng, bắt buộc nhập lý do)',
      params: [idParam],
      bodySchema: { type: 'object', required: ['reason'], properties: { reason: { type: 'string', example: 'Phát hành nhầm biểu phí bán trú.' } } }
    })
  },
  '/api/finance/tuition/{id}/adjustments': {
    get: op({ tag: TAG_FINANCE, summary: 'Lịch sử điều chỉnh cộng/trừ trên 1 phiếu học phí', params: [idParam] }),
    post: op({
      tag: TAG_FINANCE,
      summary: 'Ghi nhận bút toán điều chỉnh miễn giảm / truy thu trên phiếu học phí (Chạy trong ACID Transaction)',
      params: [idParam],
      bodySchema: {
        type: 'object',
        required: ['amount', 'reason'],
        properties: {
          amount: { type: 'number', description: 'Số tiền điều chỉnh (âm để giảm trừ, dương để cộng thêm)', example: -100000 },
          reason: { type: 'string', example: 'Miễn giảm anh chị em ruột học cùng trường.' }
        }
      }
    })
  },
  '/api/finance/payment/invoice/{invoiceId}': {
    get: op({
      tag: TAG_FINANCE,
      summary: 'Danh sách lịch sử các lần thanh toán / biên lai thu tiền của 1 phiếu học phí',
      params: [pathParam('invoiceId', 'ObjectId Phiếu học phí (`TuitionFee._id`)')]
    })
  },
  '/api/finance/expense-orders': {
    get: op({ tag: TAG_FINANCE, summary: 'Danh sách lệnh chi mua sắm vật tư & thực phẩm', params: paginationQueryParams })
  },
  '/api/finance/expenses': {
    get: op({ tag: TAG_FINANCE, summary: 'Danh sách phiếu chi tổng hợp trong kỳ', params: paginationQueryParams }),
    post: op({
      tag: TAG_FINANCE,
      summary: 'Lập phiếu chi mới & tự động ghi sổ quỹ (ACID Transaction, chặn nếu kỳ kế toán đã khóa)',
      bodySchema: {
        type: 'object',
        required: ['title', 'amount', 'category'],
        properties: {
          title: { type: 'string', example: 'Thanh toán tiền điện nước tháng 12/2026' },
          amount: { type: 'number', example: 4500000 },
          category: { type: 'string', example: 'utilities' },
          paymentMethod: { type: 'string', enum: ['cash', 'bank_transfer'], example: 'bank_transfer' }
        }
      },
      resStatus: 201
    })
  },
  '/api/finance/operating-expenses/direct': {
    post: op({
      tag: TAG_FINANCE,
      summary: 'Ghi nhận trực tiếp khoản chi vận hành trường học (điện, nước, sửa chữa nhỏ, vệ sinh) vào Sổ thu – chi',
      bodySchema: {
        type: 'object',
        required: ['title', 'amount'],
        properties: {
          title: { type: 'string', example: 'Bảo dưỡng máy lọc nước các lớp tầng 2' },
          amount: { type: 'number', example: 1250000 },
          expenseDate: { type: 'string', example: '2026-12-23' },
          note: { type: 'string' }
        }
      },
      resStatus: 201
    })
  },
  '/api/finance/accounting-period/{month}': {
    get: op({
      tag: TAG_FINANCE,
      summary: 'Kiểm tra trạng thái mở / đã khóa sổ của 1 Kỳ kế toán tháng (`YYYY-MM`)',
      params: [pathParam('month', 'Kỳ kế toán theo định dạng `YYYY-MM`', '2026-12')]
    })
  },

  // Xuất báo cáo Excel Kế toán (.xlsx)
  '/api/finance/export/fee-schedules': {
    get: op({ tag: TAG_FINANCE, summary: 'Xuất tệp Excel (.xlsx) danh mục Biểu phí của trường', excelDesc: 'Tệp Excel danh mục biểu phí' })
  },
  '/api/finance/export/invoices': {
    get: op({
      tag: TAG_FINANCE,
      summary: 'Xuất tệp Excel (.xlsx) danh sách Phiếu thu học phí theo kỳ & lớp',
      params: [queryParam('period', 'Kỳ thu (MM-YYYY)', 'string', '12-2026'), queryParam('classroomId', 'Lọc theo lớp')],
      excelDesc: 'Tệp Excel danh sách phiếu học phí'
    })
  },
  '/api/finance/export/debts': {
    get: op({
      tag: TAG_FINANCE,
      summary: 'Xuất tệp Excel (.xlsx) báo cáo Công nợ học phí chưa thu',
      params: [queryParam('period', 'Kỳ thu (MM-YYYY)', 'string', '12-2026')],
      excelDesc: 'Tệp Excel công nợ học phí'
    })
  },
  '/api/finance/export/payments': {
    get: op({ tag: TAG_FINANCE, summary: 'Xuất tệp Excel (.xlsx) nhật ký Biên lai thu tiền học phí', excelDesc: 'Tệp Excel lịch sử thu tiền' })
  },
  '/api/finance/export/expenses': {
    get: op({ tag: TAG_FINANCE, summary: 'Xuất tệp Excel (.xlsx) sổ chi mua sắm', excelDesc: 'Tệp Excel phiếu chi mua sắm' })
  },
  '/api/finance/export/operating-expenses': {
    get: op({ tag: TAG_FINANCE, summary: 'Xuất tệp Excel (.xlsx) chi phí vận hành trường học', excelDesc: 'Tệp Excel chi phí vận hành' })
  },
  '/api/finance/export/cashbook': {
    get: op({
      tag: TAG_FINANCE,
      summary: 'Xuất tệp Excel (.xlsx) Sổ quỹ Thu – Chi & Tồn quỹ đối soát cuối kỳ',
      params: [queryParam('month', 'Kỳ tháng (YYYY-MM)', 'string', '2026-12')],
      excelDesc: 'Tệp Excel Sổ quỹ thu chi'
    })
  },

  // Nhập dữ liệu Excel Kế toán (Mẫu chuẩn -> Xem trước kiểm lỗi -> Xác nhận ghi ACID)
  '/api/finance/import/fee-schedules/template': {
    get: op({ tag: TAG_FINANCE, summary: 'Tải biểu mẫu Excel chuẩn (.xlsx) để nhập danh mục Biểu phí', excelDesc: 'Biểu mẫu Excel nhập biểu phí' })
  },
  '/api/finance/import/fee-schedules/preview': {
    post: op({
      tag: TAG_FINANCE,
      summary: 'Tải lên & kiểm tra trước dữ liệu Excel Biểu phí (Phát hiện dòng lỗi trước khi ghi DB)',
      customContent: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } }
    })
  },
  '/api/finance/import/fee-schedules/confirm': {
    post: op({
      tag: TAG_FINANCE,
      summary: 'Xác nhận lưu hàng loạt Biểu phí hợp lệ từ bước xem trước Excel (ACID Transaction)',
      bodySchema: { type: 'object', required: ['rows'], properties: { rows: { type: 'array', items: { type: 'object' } } } }
    })
  },
  '/api/finance/import/invoices/template': {
    get: op({ tag: TAG_FINANCE, summary: 'Tải biểu mẫu Excel chuẩn (.xlsx) để nhập Phiếu học phí đầu kỳ', excelDesc: 'Biểu mẫu Excel nhập phiếu học phí' })
  },
  '/api/finance/import/invoices/preview': {
    post: op({
      tag: TAG_FINANCE,
      summary: 'Tải lên & kiểm tra trước tệp Excel Phiếu học phí (Đối chiếu mã học sinh & số tiền)',
      customContent: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } }
    })
  },
  '/api/finance/import/invoices/confirm': {
    post: op({
      tag: TAG_FINANCE,
      summary: 'Xác nhận phát hành hàng loạt Phiếu học phí từ dữ liệu Excel đã kiểm duyệt (ACID Transaction)',
      bodySchema: { type: 'object', required: ['rows'], properties: { rows: { type: 'array', items: { type: 'object' } } } }
    })
  }
};

module.exports = { swaggerFinancePaths };
