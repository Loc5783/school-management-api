# Phân hệ Nhân sự & Chấm công (`backend/src/modules/hr`)

## 1. Mục đích nghiệp vụ
Quản lý quy chuẩn tách biệt giữa **Tài khoản Quản trị Vận hành Trường (`admin`)** và **Tài khoản Nhân sự hưởng lương & chấm công** (`principal`, `teacher`, `accountant`, `chef`, `guard`, `hr`).

## 2. Quy tắc cốt lõi
- Tài khoản `admin` chỉ phục vụ cấu hình & quản trị vận hành nhà trường; tuyệt đối không gắn vào bảng `Employee`, không chấm công, không xếp ca và không tính vào `Payroll`.
- Người vận hành nếu kiêm nhiệm công tác chuyên môn tại trường sẽ được cấp một tài khoản nhân sự cá nhân riêng biệt.

## 3. Bảng dữ liệu liên quan
- `User` (`zone1_system`)
- `Employee`, `AttendanceRecord`, `StaffShift`, `Payroll` (`zone2_hr`)
