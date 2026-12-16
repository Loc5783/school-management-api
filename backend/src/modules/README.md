# Danh mục Phân hệ Nghiệp vụ Chuẩn (`backend/src/modules/`)

Thư mục này chứa các **Feature/Domain Modules** được xây dựng mới hoặc tách cuốn chiếu từ kiến trúc phân tầng cũ theo đúng quy chuẩn tại [AGENTS.md](../../../AGENTS.md).

## Quy tắc Bắt buộc Khi Tạo Hoặc Tách Module Mới

1. **Cổng giao tiếp duy nhất (`index.js`)**:
   - Mọi module bên ngoài chỉ được `require('../modules/<module-name>')` (tức `index.js`), **cấm** trỏ sâu vào `services/` hay `*.controller.js` nội bộ của module khác.
2. **Trần kích thước file**:
   - Tệp bất kỳ: **`<= 350 dòng`**.
   - Controller (`<module>.controller.js`): **`<= 150 dòng`** (chỉ nhận/kiểm duyệt request, gọi `services/` kèm ngữ cảnh `{ tenantId, campusId, user }` và trả HTTP response chuẩn).
3. **Tài liệu bàn giao (`README.md`)**:
   - Mỗi module phải có `README.md` ngắn ghi rõ: mục đích nghiệp vụ, bảng Mongoose chịu trách nhiệm chính (trong `src/models/zone1..zone7`), các vai trò được phép truy cập và gói bản quyền (`licenseModuleKey`).

## Các Module Đã Chuẩn hóa
- `cashbook/` (**Module Khuôn Mẫu Chuẩn — Sổ quỹ & Đối soát thu chi ngày**, thuộc gói bản quyền `finance`).
