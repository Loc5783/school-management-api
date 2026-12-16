# Module Bảng Chấm Công Tháng & Định mức Lương Kế toán (`backend/src/modules/timesheet`)

## 1. Mục đích nghiệp vụ
- **Tách bạch quyền hạn HR & Kế toán**:
  - **HR (`hr`)**: Xem và quản lý **Bảng chấm công tháng** (`/timesheet/monthly`) gồm giờ vào, giờ ra, giờ hành chính (trừ nghỉ trưa), đi muộn/về sớm, công nửa ngày (`0.5`) / cả ngày (`1.0`) và nghỉ phép; tuyệt đối **không** xem được bảng tính lương.
  - **Kế toán (`accountant`)**: Đối chiếu Bảng chấm công tháng, thiết lập **Định mức lương & phụ cấp hợp đồng** (`/payroll-salary-configs`), tính bảng lương và chi trả.
  - **Nhân sự toàn trường**: Xem trực tiếp **Bảng chấm công tháng của tôi** (`/timesheet/me`) chi tiết từng ngày.

## 2. Bảng dữ liệu sử dụng
- `Employee`, `AttendanceRecord`, `RawAttendanceEvent`, `StaffShift`, `LeaveRequest` (`zone2_hr`)
- `User`, `AuditLog` (`zone1_system`)
