# CẨM NANG HƯỚNG DẪN SỬ DỤNG CHI TIẾT TỪNG VAI TRÒ & GIẢI THÍCH TRƯỜNG THÔNG TIN
## Nền tảng Quản trị Trường Mầm non Đa Trường & Đa Phân hiệu Kindexa (Web & App)

> **Mẹo tra cứu trực tiếp trên Phần mềm**: Ở góc trên bên phải của **tất cả các màn hình**, hệ thống đã tích hợp sẵn nút **`? Hướng dẫn`**. Khi đang ở bất kỳ trang nào, bạn chỉ cần bấm vào nút này để mở ngay bảng hướng dẫn từng bước và giải thích ý nghĩa từng ô thông tin của đúng trang đó.

---

## Sơ đồ Phối hợp Nghiệp vụ Liên Phòng Ban trong 1 Trường Mầm non

```mermaid
flowchart LR
  SA["SuperAdmin Nền tảng"] -->|"1. Cấp phép Trường & TK Admin"| ADM["Admin Nhà trường"]
  ADM -->|"2. Tạo Lớp, Cài giờ & Cấp TK"| HR["Nhân sự (HR) & Tuyển sinh"]
  HR -->|"3. Xếp lớp HS, Khai báo Dị ứng"| GV["Giáo viên & Bảo mẫu"]
  GV -->|"4. Điểm danh sáng trước 08:00"| BEP["Bếp Bán trú 24h"]
  BEP -->|"5. Trình Thực đơn & Khay dị ứng"| HT["Hiệu trưởng"]
  GV -->|"6. Chuyên cần & Nghỉ có phép"| KT["Kế toán Học phí"]
  KT -->|"7. Trình Hoàn phí / Chi vận hành"| HT
  HR -->|"8. Trình Bảng lương tháng"| HT
  GV <-->|"9. Sổ chăm sóc, Đơn nghỉ, QR đón"| PH["Phụ huynh & Bảo vệ Cổng"]
```

---

## VAI TRÒ 1: SUPERADMIN NỀN TẢNG SAAS (`/multi-school`)
- **Tài khoản mẫu**: `admin` / `123456` *(Mã trường: để trống)*
- **Phạm vi quản lý**: Điều hành không giới hạn hàng trăm đến hàng nghìn trường mầm non độc lập trên toàn quốc.

### 1.1. Chức năng: Cấp phép Trường mới & Khởi tạo Tài khoản Admin Trường
**Cách thực hiện thêm mới:**
1. Tại thanh tiêu đề trên cùng của Trung tâm Đa Trường, bấm nút xanh **`+ Cấp phép trường`**.
2. Nhập thông tin định danh của trường học mới vào nhóm *Thông tin Đơn vị Trường học*.
3. Chọn **Gói bản quyền**, nhập **Hạn mức Học sinh / Nhân sự** và tích chọn các **Phân hệ mở (Add-on)**.
4. Nhập thông tin **Tài khoản Quản trị viên đầu tiên của Trường** rồi bấm **`Cấp phép & Khởi tạo Trường`**.

**Các trường thông tin cần nhập & Giải thích chi tiết:**
| Trường thông tin | Bắt buộc | Ví dụ chuẩn | Ý nghĩa & Tác động hệ thống |
| :--- | :---: | :--- | :--- |
| **Tên trường mầm non** | Có `*` | `Trường Mầm non Sao Mai` | Tên pháp lý hiển thị trên Sidebar, biên lai thu học phí, thông báo phụ huynh và các biểu mẫu in ấn của trường đó. |
| **Mã định danh trường (`code`)** | Có `*` | `SAOMAI` hoặc `ANHDUONG-SG` | Mã duy nhất trên toàn nền tảng (viết hoa, không dấu). Dùng để cách ly dữ liệu (`tenantId`), tạo đường dẫn Webhook chấm công riêng (`/api/attendance/webhook/SAOMAI`) và đăng nhập khi trùng username giữa 2 trường. |
| **Địa chỉ, SĐT & Người đại diện** | Tùy chọn | `ThS. Lê Thu Hà · 0903...` | Lưu thông tin liên hệ hợp đồng của đơn vị trường và hiển thị trên phần đầu báo cáo nhà trường. |
| **Gói bản quyền (`subscriptionPlan`)** | Có `*` | `Gói Toàn diện (Professional)` | Phân loại hợp đồng (`trial` dùng thử, `standard`, `pro`, `enterprise`) để tính doanh thu định kỳ năm (ARR) và cảnh báo gia hạn. |
| **Hạn mức Học sinh / Nhân sự tối đa** | Có `*` | `350 học sinh · 50 nhân sự` | Trần số lượng học sinh đang theo học và tài khoản nhân sự nội bộ mà trường được phép tạo. Khi chạm ngưỡng, hệ thống tự động cảnh báo nâng gói. |
| **Danh sách Phân hệ Mở (`enabledModules`)** | Có `*` | `Điểm danh, Bếp 24h, Học phí...` | Trường đăng ký gói nào thì bật phân hệ đó; giao diện của các vai trò bên trong trường sẽ tự động ẩn các phân hệ chưa mua để không gây rối. |
| **Username & Mật khẩu Admin Trường** | Có `*` | `admin_saomai` / `MatKhau@123` | Tài khoản Quản trị viên duy nhất quản lý nội bộ của đúng trường đó. **Lưu ý**: Admin trường chỉ quản lý duy nhất trường mình, không tạo thêm cơ sở con và không thấy trường khác. |

---

## VAI TRÒ 2: QUẢN TRỊ VIÊN NHÀ TRƯỜNG (`admin`)
- **Tài khoản mẫu**: Mã trường `KINDEXA-A` *(hoặc `HOANANG-A` trên bản seed demo)* · TK `admin` · MK `123456`
- **Phạm vi quản lý**: Quản trị cấu hình hệ thống, khung lớp học, tài khoản nội bộ và thiết bị của duy nhất trường mình.

### 2.1. Chức năng: Cài đặt Vận hành Nhà trường (`/campuses`)
**Cách thực hiện:** Vào **`Hồ sơ Nhà trường & Gói Phần mềm`** -> bấm **`Chỉnh sửa cài đặt nhà trường`** -> Điền thông số -> bấm **`Lưu cài đặt`**.

| Trường thông tin | Bắt buộc | Ví dụ chuẩn | Ý nghĩa & Tác động hệ thống |
| :--- | :---: | :--- | :--- |
| **Giờ đón trẻ – Giờ trả trẻ** | Có `*` | `07:00 – 16:30` | Mốc giờ chuẩn để hệ thống tự động ghi nhận trẻ đi muộn buổi sáng hoặc nhắc nhở ca trực chiều. |
| **Giờ chốt suất ăn Bếp** | Có `*` | `08:00` | Mốc thời gian hệ thống khóa số liệu điểm danh sáng để báo tổng số suất nấu chính xác xuống màn hình Bếp trưởng. |
| **Địa chỉ & Hotline nhà trường** | Có `*` | `Số 68 Trần Thái Tông · 0243...` | Tự động in lên tiêu đề Phiếu thu học phí, Phiếu lương và Cổng thông tin Phụ huynh. |

### 2.2. Chức năng: Tạo Lớp học & Phân công Giáo viên – Bảo mẫu (`/classrooms`)
**Cách thêm lớp mới & gán giáo viên:**
1. Vào menu **`Quản lý Khung Lớp học`**, bấm nút xanh **`+ Tạo lớp mới`**.
2. Điền thông tin lớp rồi bấm **`Tạo lớp học`**.
3. Tại dòng lớp vừa tạo, bấm **`Gán giáo viên`** -> chọn **1 Giáo viên chủ nhiệm chính** và tích chọn các **Giáo viên phụ lớp / Bảo mẫu** -> bấm **`Lưu phân công`**.

| Trường thông tin | Bắt buộc | Ví dụ chuẩn | Ý nghĩa & Tác động hệ thống |
| :--- | :---: | :--- | :--- |
| **Tên lớp (Mã lớp)** | Có `*` | `MGB3A`, `NT18A` | Tên viết tắt ngắn gọn, không trùng lặp trong cùng năm học, dùng xuyên suốt trên bảng điểm danh, thực đơn và hóa đơn. |
| **Tên đầy đủ** | Tùy chọn | `Mẫu giáo bé 3–4 tuổi Mầm Xanh A` | Tên hiển thị đầy đủ để phụ huynh dễ nhận biết nhóm lớp của con. |
| **Nhóm tuổi (`ageGroup`)** | Có `*` | `Nhà trẻ 18–24 tháng` / `3–4 tuổi` | Căn cứ áp dụng định mức dinh dưỡng Kcal/ngày và khung chương trình chăm sóc giáo dục theo độ tuổi. |
| **Sĩ số tối đa (`maxSize`)** | Có `*` | `25` *(từ 1 – 60 trẻ)* | Giới hạn số trẻ tối đa trong phòng học. Hệ thống chặn xếp lớp vượt sĩ số tối đa để đảm bảo an toàn chăm sóc trẻ. |
| **Năm học (`schoolYear`)** | Có `*` | `2026-2027` | Theo chuẩn `YYYY-YYYY` hai năm liên tiếp để theo dõi lịch sử chuyển lớp, lên lớp hàng năm. |
| **Giáo viên chủ nhiệm & Phụ lớp** | Tùy chọn | `CN: Cô Mai · Phụ: Cô Lan` | Mỗi cô chỉ chủ nhiệm chính 1 lớp đang hoạt động, nhưng Bảo mẫu/GV phụ có thể được gán hỗ trợ nhiều lớp cùng lúc. |

### 2.3. Chức năng: Cấp Tài khoản Nhân sự Nội bộ (`/accounts`)
**Cách thêm tài khoản:** Bấm **`+ Cấp tài khoản mới`** -> Chọn **Nhóm vai trò & Chức danh** -> Nhập **Họ tên, Username, SĐT, Mật khẩu (>= 8 ký tự)** -> Bấm **`Tạo tài khoản`**.
- **Giải thích quan trọng**: Khi tạo tài khoản tại đây, hệ thống **tự động đồng bộ sang Hồ sơ Nhân sự (HR)** để bộ phận Nhân sự không phải nhập lại thông tin cơ bản. Sau khi tạo xong, vào tab **`Phiếu bàn giao Tài khoản`** để in phiếu cấp phát cho nhân viên.

---

## VAI TRÒ 3: NHÂN SỰ (HR) & TIẾP NHẬN HỌC SINH (`hr`)
- **Tài khoản mẫu**: Mã trường `KINDEXA-A` *(hoặc `HOANANG-A` trên bản seed demo)* · TK `hr` · MK `123456`

### 3.1. Chức năng: Thêm mới Học sinh & Nhập Excel Hàng loạt (`/students/new`)
**Cách thực hiện:** Vào **`Học sinh`** -> bấm **`+ Thêm học sinh`** (hoặc bấm **`Nhập từ Excel`** để tải biểu mẫu chuẩn `.xlsx` và đẩy danh sách nhiều bé cùng lúc).

| Trường thông tin | Bắt buộc | Ví dụ chuẩn | Ý nghĩa & Tác động hệ thống |
| :--- | :---: | :--- | :--- |
| **Họ và tên học sinh** | Có `*` | `Trần Gia Hân` | Họ tên khai sinh đầy đủ của trẻ. |
| **Ngày sinh & Giới tính** | Có `*` | `05/03/2023 · Nữ` | Kiểm tra độ tuổi phù hợp với nhóm lớp và tính chỉ số phát triển thể chất của trẻ. |
| **Lớp theo học (`classroomId`)** | Có `*` | `MGB3A` | Gắn bé vào danh sách điểm danh của giáo viên lớp đó và áp dụng biểu phí của khối lớp tương ứng. |
| **Mã học sinh (`studentCode`)** | Tùy chọn | *(Để trống tự sinh)* | Nếu để trống, hệ thống tự sinh mã duy nhất theo năm nhập học; nếu nhập tay, hệ thống kiểm tra chống trùng. |
| **Dị ứng thực phẩm (`allergens`)** | Rất quan trọng | `Giáp xác (tôm, cua)`, `Sữa` | **Liên thông tự động sang Bếp & Hiệu trưởng**: Bất kỳ thực đơn tuần nào có món chứa thành phần này đều sẽ hiện cảnh báo đỏ tên bé và lớp để Bếp chuẩn bị suất ăn thay thế an toàn. |
| **Bệnh lý nền / Ghi chú sức khỏe** | Tùy chọn | `Tiền sử sốt cao co giật` | Hiển thị nổi bật trên hồ sơ lớp để Giáo viên chủ nhiệm và Y tế nhà trường lưu tâm đặc biệt. |
| **Họ tên & SĐT Phụ huynh 1** | Có `*` | `Trần Thị Ngọc · 0905123456` | **Tự động tạo & liên kết tài khoản Cổng Phụ huynh** theo SĐT. Nếu gia đình có 2–3 anh chị em ruột khai cùng SĐT Phụ huynh 1, hệ thống tự động gộp cả 2–3 bé vào chung 1 tài khoản cho bố/mẹ! |

### 3.2. Chức năng: Thêm Hồ sơ Nhân sự & Lập Bảng lương (`/hr`, `/payroll`)
**Cách thực hiện:** Vào **`Nhân sự`** -> bấm **`+ Thêm nhân sự`** -> Nhập thông tin cá nhân, chức danh, mức lương -> bấm **`Lưu hồ sơ`**. Cuối tháng vào **`Lương & Chi trả`** -> chọn tháng -> bấm **`Tổng hợp bảng lương`** -> Trình Hiệu trưởng duyệt.

| Trường thông tin | Bắt buộc | Ví dụ chuẩn | Ý nghĩa & Tác động hệ thống |
| :--- | :---: | :--- | :--- |
| **Phòng ban & Vị trí công việc** | Có `*` | `Khối Mẫu giáo · Giáo viên CN` | Phân nhóm bảng công, ca trực chuẩn và định mức phụ cấp chuyên môn. |
| **Lương cơ bản & Đơn vị tính** | Có `*` | `9.500.000 đ / Tháng (26 công)` | Căn cứ tính lương thực lĩnh theo ngày công chấm công thực tế và ngày phép có hưởng lương. |
| **Phụ cấp & Khấu trừ BHXH** | Tùy chọn | `Đứng lớp: 1.200.000 đ` | Cộng/trừ tự động vào từng phiếu lương hằng tháng của giáo viên. |
| **CCCD, Mã số thuế, Ngân hàng** | Tùy chọn | `VCB · 001100...` | Phục vụ quyết toán thuế, bảo hiểm và xuất bảng thanh toán lương qua ngân hàng. |

---

## VAI TRÒ 4: GIÁO VIÊN CHỦ NHIỆM & BẢO MẪU (`teacher`)
- **Tài khoản mẫu**: GV Chủ nhiệm `teacher` / `123456` · Bảo mẫu (phụ trách 2 lớp) `giaovienphu` / `123456` *(Mã trường: `KINDEXA-A` / demo: `HOANANG-A`)*

### 4.1. Chức năng: Điểm danh Đón trẻ & Trả trẻ (`/attendance`)
1. Chọn lớp phụ trách -> Mặc định hiển thị danh sách trẻ trong lớp.
2. Chọn trạng thái từng bé: **`Có mặt`**, **`Đi muộn`**, **`Có phép`**, hoặc **`Vắng mặt`**, nhập ghi chú sức khỏe/người đưa đón (nếu có) -> bấm **`Lưu điểm danh`**.
- **Giải thích nghiệp vụ**:
  - Tổng số trẻ **`Có mặt` + `Đi muộn`** được chuyển thẳng sang màn hình **`Bếp hôm nay`** làm số suất nấu thực tế trong ngày.
  - Số ngày **`Có phép`** (có đơn xin nghỉ hợp lệ) được chuyển tự động sang phân hệ **`Tài chính`** để khấu trừ/hoàn tiền ăn cho phụ huynh vào kỳ thu tháng kế tiếp.

### 4.2. Chức năng: Sổ Chăm sóc Lớp & Gửi Thông báo Đa lớp (`/daily-care`)
1. **Tab 1 – Ghi Sổ Chăm Sóc Hằng Ngày**:
   - Chọn thẻ lớp ở khung trên cùng (chấm xanh báo hiệu lớp đã có cô lưu sổ trong ngày; bấm vào sẽ tự nạp lại nội dung để hai cô cùng bổ sung mà không bị ghi đè mất bài của nhau).
   - Nhập hoặc bấm chọn câu mẫu nhanh cho 4 mục: **1. Hoạt động học tập**, **2. Ăn uống**, **3. Giấc ngủ**, **4. Sức khỏe**.
   - Nếu cần nhắn riêng cho phụ huynh của 1 vài bé, bấm chọn tên bé ở phần **Lưu ý riêng** (chỉ phụ huynh bé đó nhìn thấy) -> bấm **`Lưu sổ chăm sóc`**.
2. **Tab 2 – Gửi Thông Báo Chung Cho Phụ Huynh**:
   - Tích chọn 1 lớp hoặc bấm **`Chọn tất cả`** (với cô phụ trách nhiều lớp) -> Nhập **Tiêu đề** và **Nội dung** (hoặc chọn mẫu nhanh như *Giữ ấm giao mùa*, *Nhắc lịch tiêm chủng*) -> bấm **`Gửi thông báo`**.

---

## VAI TRÒ 5: BẾP TRƯỞNG & DINH DƯỠNG BÁN TRÚ (`chef`)
- **Tài khoản mẫu**: Mã trường `KINDEXA-A` *(hoặc `HOANANG-A` trên bản seed demo)* · TK `chef` · MK `123456`

### 5.1. Chức năng: Thêm Món ăn & Lập Thực đơn Tuần (`/nutrition`)
1. **Thêm món mới**: Mở tab **`Danh mục Món ăn`** -> bấm **`+ Thêm món ăn`** -> Nhập **Tên món**, **Loại bữa** (Sáng / Trưa – Món mặn, Xào, Canh, Tráng miệng / Xế), **Năng lượng Kcal** và tích chọn **Chất gây dị ứng có trong món** -> Lưu.
2. **Lập thực đơn trước 1 tuần**: Mở tab **`Thực đơn Tuần`** -> Chọn tuần tới -> Chọn món cho từng thứ trong tuần (có thể tích áp dụng đồng loạt cho nhiều lớp) -> Nhập phương án **Món thay thế cho trẻ dị ứng** (nếu hệ thống cảnh báo trùng dị ứng) -> Bấm **`Gửi trình duyệt`**.

### 5.2. Chức năng: Nhập Kho Thực phẩm theo Lô FEFO & Lưu mẫu 24h (`/nutrition?tab=inventory`)
| Thao tác | Các trường cần nhập | Giải thích ý nghĩa & Quy tắc kiểm soát |
| :--- | :--- | :--- |
| **Nhập kho (`+ Nhập kho`)** | Nguyên liệu, Số lượng, Đơn vị (`kg`, `lít`, `hộp`...), Đơn giá nhập, Nhà cung cấp, Vị trí kho (`Tủ mát`/`Kho khô`), **Hạn sử dụng** | Hệ thống tự sinh Mã lô (`LOT-...`) và quản lý theo nguyên tắc **FEFO (Hết hạn trước xuất trước)**. Lô còn `<= 3 ngày` tự động bật cảnh báo vàng lên đầu bảng cho Bếp trưởng và Hiệu trưởng. |
| **Lưu mẫu 24h (`+ Ghi nhận mẫu lưu 24h`)** | Ngày lưu, Bữa ăn, Tên món ăn, **Khối lượng mẫu** (`g`/`ml`), **Nhiệt độ bảo quản** (`2–8°C`), Người lấy mẫu | Chuẩn **Quyết định 1246/QĐ-BYT** của Bộ Y tế: món đặc bắt buộc `>= 100g`, món lỏng `>= 150ml`, bảo quản tủ mát riêng `2–8°C` đủ tối thiểu **24 giờ** mới mở khóa nút **`Hủy mẫu an toàn`**. |

---

## VAI TRÒ 6: KẾ TOÁN HỌC PHÍ & SỔ QUỸ (`accountant`)
- **Tài khoản mẫu**: Mã trường `KINDEXA-A` *(hoặc `HOANANG-A` trên bản seed demo)* · TK `accountant` · MK `123456`

### 6.1. Chức năng: Biểu phí, Phát hành Hóa đơn, Thu tiền & Chi vận hành (`/finance`)
1. **Khai báo Biểu phí mẫu**: Tab **`Biểu phí mẫu`** -> Nhập **Tên khoản thu**, **Số tiền**, **Khối lớp áp dụng** (VD: Học phí tháng `3.200.000 đ`, Tiền ăn bán trú `50.000 đ/ngày`).
2. **Phát hành Hóa đơn đầu tháng**: Tab **`Lập học phí đầu tháng`** -> Chọn **Kỳ thu (`MM-YYYY`)** và **Lớp** -> Bấm **`Xem trước bảng tính`** (hệ thống tự động tính số ngày nghỉ có phép tháng trước để trừ tiền ăn) -> Bấm **`Phát hành hóa đơn`**.
3. **Thu tiền & Xuất biên lai**: Bấm nút **`Thu tiền`** cạnh tên học sinh -> Nhập **Số tiền nộp**, **Hình thức (`Chuyển khoản` / `Tiền mặt`)**, **Mã giao dịch / Số chứng từ** -> Bấm **`Xác nhận thu`**.
4. **Chi vận hành & Khóa sổ kỳ kế toán**:
   - Tại **`Chi vận hành`**, bấm **`+ Tạo đề nghị chi`** (nhập Nội dung chi, Số tiền, Hạng mục, Chứng từ đính kèm) để trình Hiệu trưởng duyệt trước khi chi.
   - Cuối tháng tại **`Đối soát thu – chi`**, kiểm tra chênh lệch = `0 đ` rồi bấm **`Khóa kỳ kế toán`** để niêm phong chứng từ tháng.

---

## VAI TRÒ 7: HIỆU TRƯỞNG / BAN GIÁM HIỆU (`principal`)
- **Tài khoản mẫu**: Mã trường `KINDEXA-A` *(hoặc `HOANANG-A` trên bản seed demo)* · TK `principal` · MK `123456`
- **Các thao tác trọng tâm**:
  1. **Hàng đợi Phê duyệt chốt cuối (`/principal`)**: Ngay đầu trang hiển thị rõ số lượng hồ sơ chờ Hiệu trưởng ký duyệt gồm: **Bảng lương tháng**, **Hoàn trả học phí**, **Đề nghị chi vận hành** và **Đơn nghỉ phép nhân sự**. Bấm **`Mở duyệt ngay →`**, kiểm tra chi tiết số liệu, nhập ghi chú duyệt (hoặc lý do trả lại) và xác nhận.
  2. **Phê duyệt & Công bố Thực đơn Tuần (`/nutrition`)**: Kiểm tra cân đối Kcal và **Danh sách khay ăn riêng cho trẻ dị ứng** rồi bấm **`Phê duyệt & Công bố`** để phát thông báo tự động tới Bếp, Giáo viên và Phụ huynh.

---

## VAI TRÒ 8 & 9: PHỤ HUYNH (`parent`) & BẢO VỆ CỔNG TRƯỜNG (`guard`)
- **Tài khoản mẫu**: Phụ huynh (có 2 bé ở 2 lớp) `parent` / `123456` · Bảo vệ `guard` / `123456` *(Mã trường: `KINDEXA-A` / demo: `HOANANG-A`)*

### 8.1. Thao tác dành cho Phụ huynh (`/parent-dashboard`, `/pickups`)
1. **Chuyển đổi xem thông tin nhiều con**: Bấm trực tiếp vào thẻ tên từng bé ở đầu màn hình (VD: *Trần Gia Hân – Lớp MGB3A* hoặc *Trần Minh Khôi – Lớp MGN4A*).
2. **Đăng ký Người được phép đón trẻ & Lấy Mã QR (`/pickups`)**:
   - Điền **Họ tên người đón** (Ông, Bà, Cô, Chú...), **Mối quan hệ**, **Số điện thoại**, **Loại xe & Biển số xe** -> Bấm **`Thêm người đón`**.
   - Hệ thống sinh **Mã QR định danh bảo mật** cho từng người đón để xuất trình tại cổng trường.
3. **Gửi Đơn xin nghỉ phép online (`/parent-portal?tab=leave`)**:
   - Chọn **Từ ngày – Đến ngày** và nhập **Lý do xin nghỉ** -> Bấm **`Gửi đơn xin nghỉ`** để cô giáo chủ nhiệm nắm lịch và tự động bảo lưu tiền ăn.

### 8.2. Thao tác dành cho Bảo vệ & Trả trẻ tại cổng (`/guard`, `/pickups`)
- Khi người nhà đến đón trẻ: Mở danh sách đón trả trẻ -> Đối chiếu **Người đón hợp lệ / Mã QR / Biển số xe**, tích xác nhận **`Đã kiểm tra giấy tờ / nhận diện đúng người đón`** -> Bấm **`Xác nhận bàn giao`**.
- **Trường hợp người thân đón đột xuất chưa đăng ký trước**: Bấm **`Ủy quyền đón bằng OTP`** -> Nhập Họ tên, SĐT, 4 số cuối CCCD người đón -> Hệ thống gửi mã OTP xác nhận tới SĐT bố/mẹ -> Nhập đúng mã OTP bố/mẹ cung cấp mới hoàn tất bàn giao trẻ an toàn.

