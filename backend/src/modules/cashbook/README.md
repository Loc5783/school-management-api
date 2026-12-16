# Phân hệ Sổ quỹ & Đối soát Thu – Chi Ngày (`modules/cashbook`)

Đây là **Module Khuôn Mẫu Chuẩn (Golden Reference Module)** của dự án Kindexa, tuân thủ đầy đủ quy chuẩn Kiến trúc Pluggable Modular Monolith tại [AGENTS.md](../../../../AGENTS.md).

## 1. Mục đích Nghiệp vụ
- Tập hợp dòng tiền thực thu/thực chi nội bộ theo từng ngày làm việc từ 5 nguồn chứng từ: Thu học phí, Hoàn học phí, Chi mua sắm PO, Chi vận hành và Chi lương nhân sự.
- Cảnh báo các giao dịch thiếu chứng từ gốc hoặc chưa rõ phương thức thanh toán.
- Cho phép Kế toán / Quản trị viên tại **Cơ sở chính** nhập số đối chiếu thực tế từ sổ quỹ tiền mặt & sao kê ngân hàng, khóa kỳ kế toán đang mở và lưu vết lịch sử chỉnh sửa bất biến (`history` + `revision` chống ghi đè đồng thời).

## 2. Quyền Sở hữu Bảng Cơ sở Dữ liệu
- **Bảng chịu trách nhiệm ghi chính**: `DailyCashReconciliation` (`src/models/zone4_finance/DailyCashReconciliation.js`).
- **Các bảng chỉ đọc để tổng hợp dòng tiền**: `Payment`, `InvoiceAdjustment`, `TuitionFee`, `PurchaseExpense`, `OperatingExpense` (`zone4_finance`), `Payroll`, `Employee` (`zone2_hr`), `Classroom` (`zone3_school`), `ProcurementRequest`, `PurchaseOrder` (`zone6_procurement`), `User` (`zone1_system`).

## 3. Phân quyền & Gói Bản quyền
- **Mã gói bản quyền (`licenseModuleKey`)**: `finance`.
- **Xem sổ đối soát (`GET /api/finance/cashbook`)**: `admin`, `principal`, `accountant` (lọc tự động theo phạm vi phân hiệu nếu là tài khoản phân hiệu; chặn Phó Hiệu trưởng chuyên môn theo `rejectVicePrincipalFinance`).
- **Lưu đối soát ngày (`PUT /api/finance/cashbook/reconciliation`)**: `admin`, `accountant` thuộc **Cơ sở chính** (chặn `403 CAMPUS_RECONCILIATION_FORBIDDEN` đối với tài khoản bị khóa trong phân hiệu lẻ, và chặn nếu kỳ kế toán `YYYY-MM` đã khóa sổ).
