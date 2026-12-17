# Module Cảnh báo Giáo viên Nghỉ làm & Đảm bảo Liên tục Dữ liệu Lớp học (`teacher-continuity`)

## 1. Mục đích nghiệp vụ
- **Cảnh báo tức thời đa cấp khi Giáo viên nghỉ làm**: Khi giáo viên nộp đơn nghỉ phép, được duyệt nghỉ phép, chuyển sang Tạm nghỉ (`on_leave`), Nghỉ việc (`resigned`), đổi chức vụ rời lớp, lập lịch bàn giao nghỉ việc hoặc bị tạm ngưng / thu hồi tài khoản, hệ thống tự động xác định các lớp bị ảnh hưởng và gửi thông báo tới:
  1. **Nhân sự (`hr`)**: Kiểm tra định mức và phân công giáo viên dạy thay / bổ sung;
  2. **Tổng phụ trách / Tổ trưởng chuyên môn (`general_supervisor`, `youth_leader`, `head_teacher`)**: Điều phối chuyên môn, hỗ trợ điểm danh và nề nếp;
  3. **Ban Giám hiệu (`principal`, `vice_principal`)**: Giám sát tình trạng nhân sự đứng lớp theo phân hiệu;
  4. **Giáo viên phụ lớp / Giáo viên cùng lớp còn lại**: Chủ động tiếp quản Điểm danh, Báo suất ăn Bếp, Đón trả trẻ & Sổ chăm sóc.
- **Xử lý an toàn khi thiếu / đứt gãy dữ liệu Giáo viên**:
  - Chẩn đoán 5 mức thiếu hụt: Lớp có học sinh nhưng trống hoàn toàn giáo viên (`unassigned_critical`), Khuyết GV Chủ nhiệm nhưng có GV phụ tiếp quản (`missing_homeroom_covered`), GV nghỉ trong ngày (`homeroom_absent_today` / `support_absent_today`), và Tham chiếu mồ côi (`orphan_reference`).
  - Hỗ trợ giao dịch ACID (`POST /api/teacher-continuity/reconcile`) để dọn sạch tham chiếu giáo viên cũ đã nghỉ việc/khóa tài khoản, đồng bộ lại sĩ số thực tế và đôn 1 chạm Giáo viên phụ lớp đủ điều kiện lên làm GV Chủ nhiệm.

## 2. Bảng CSDL liên quan
- `Classroom` (`zone3_school`), `Student` (`zone3_school`)
- `Employee`, `LeaveRequest`, `StaffReplacement` (`zone2_hr`)
- `User`, `Notification`, `AuditLog` (`zone1_system`)

## 3. Vai trò được phép truy cập
- Xem chẩn đoán (`GET /api/teacher-continuity/overview`): `admin`, `principal`, `hr`, `teacher` (Tổng phụ trách xem toàn trường/phân hiệu; Giáo viên đứng lớp chỉ xem lớp mình phụ trách).
- Xử lý dữ liệu thiếu & đôn tiếp quản (`POST /api/teacher-continuity/reconcile`): `admin`, `principal`, `hr`, và `teacher` giữ chức danh Tổng phụ trách / Tổ trưởng chuyên môn.
