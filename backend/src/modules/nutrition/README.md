# Module Dinh dưỡng & Xếp Lịch Thực đơn Ngẫu nhiên (`backend/src/modules/nutrition`)

## 1. Mục đích nghiệp vụ
- Quản lý cơ chế **Thêm nhanh món ăn riêng của nhà trường** (`POST /api/nutrition/dishes/quick-school`) trực tiếp trong Studio Lập Thực đơn Tuần mà không cần thoát màn hình đang soạn.
- Điều phối thuật toán **Xếp lịch thực đơn tuần ngẫu nhiên 5 ngày** (`POST /api/nutrition/menus/auto-generate`) hỗ trợ 4 chế độ kết hợp giữa **Món riêng của trường** (`isSystemTemplate: false`) và **Kho chuẩn Bộ Y tế · Kindexa** (`isSystemTemplate: true`):
  1. `prioritize_school`: Ưu tiên món riêng của trường rải ngẫu nhiên các ngày trong tuần, tự bù Kho chuẩn cho các bữa còn thiếu.
  2. `blend_all`: Trộn ngẫu nhiên hài hòa cả món riêng của trường và món chuẩn.
  3. `school_only`: Chỉ xếp món riêng của trường (có tùy chọn tự bù bữa thiếu từ Kho chuẩn).
  4. `platform_only`: Chỉ dùng 220 món từ Kho chuẩn Bộ Y tế.
- Hỗ trợ ghim danh sách món riêng của trường (`pinnedDishIds`) bắt buộc xuất hiện trong lịch tuần.

## 2. Bảng dữ liệu (Mongoose Models)
- `Dish` (`zone5_nutrition/Dish.js`) — Cách ly nghiêm ngặt theo `{ tenantId }` đối với món riêng của trường.
- `IngredientMaster`, `Inventory` (`zone5_nutrition/`) — Đọc định lượng 100g & đối chiếu tồn kho FEFO.
- `Classroom`, `Student` (`zone3_school/`) — Tính sĩ số suất ăn & rà quét dị nguyên của học sinh.

## 3. Phân quyền
- `admin` (Quản trị trường), `chef` (Bếp trưởng), `principal` (Ban Giám hiệu), và `teacher` giữ chức vụ Tổng phụ trách toàn trường.
