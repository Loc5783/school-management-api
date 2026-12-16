# Nền tảng Quản trị Trường Mầm non Đa Trường & Đa Phân hiệu Kindexa (`school-management-api`)

Nền tảng quản trị toàn diện dành cho **Chuỗi Trường Mầm non & Cơ sở Giáo dục Mầm non (nhận trẻ từ 6 tháng đến 6 tuổi)** theo kiến trúc **SaaS Multi-Tenant & Unified Full-Stack** — hợp nhất cả Giao diện Web **React 19 (Vite)** lẫn API **Node.js / Express 5** và tài liệu **Swagger OpenAPI 3.0.3** trên một cổng duy nhất **`5001`**, lưu trữ trên **MongoDB Replica Set** (hỗ trợ ACID Transaction đa bảng).

---

## Mục lục
1. [Hướng dẫn Cài đặt & Khởi chạy](#1-hướng-dẫn-cài-đặt--khởi-chạy)
2. [Hướng dẫn Đăng nhập & Quy trình Sử dụng theo Vai trò](#2-hướng-dẫn-đăng-nhập--quy-trình-sử-dụng-theo-vai-trò)
3. [Cấu trúc Thư mục & Kiến trúc Phân tầng Dự án](#3-cấu-trúc-thư-mục--kiến-trúc-phân-tầng-dự-án)
4. [Danh mục Các Module Nghiệp vụ Đã Phát triển](#4-danh-mục-các-module-nghiệp-vụ-đã-phát-triển)
5. [Kiến trúc Cơ sở Dữ liệu 7 Phân vùng (103 Bảng) & An toàn Thêm – Sửa – Xóa](#5-kiến-trúc-cơ-sở-dữ-liệu-7-phân-vùng-103-bảng--an-toàn-thêm--sửa--xóa)
6. [Kiểm thử Tự động & Tài liệu Kỹ thuật Chi tiết](#6-kiểm-thử-tự-động--tài-liệu-kỹ-thuật-chi-tiết)

---

## 1. Hướng dẫn Cài đặt & Khởi chạy

### Cách 1: Chạy bằng Docker Compose (Khuyến nghị Production)
```bash
docker compose up -d --build
```
- **Giao diện Web hợp nhất**: `http://localhost:5001`
- **Tài liệu API & Từ điển Database (Swagger UI)**: `http://localhost:5001/api-docs`

### Cách 2: Chạy trực tiếp bằng Node.js tại máy trạm
Yêu cầu: **Node.js 20+** và **MongoDB 7.0+ (Replica Set)**.

```bash
# 1. Cài đặt thư viện cho cả Backend và Frontend
npm run install:all

# 2. Đóng gói Frontend Production và khởi chạy hợp nhất trên cổng 5001
npm run start:prod
```

### Cách 3: Chế độ Phát triển (Hot-Reload tách cổng)
```bash
# Terminal 1 — Chạy Backend API (cổng 5001)
npm run dev:backend

# Terminal 2 — Chạy Frontend Vite (cổng 5173, tự động proxy /api sang 5001)
npm run dev:frontend
```

*(Tùy chọn tạo dữ liệu mẫu đầy đủ để trải nghiệm nhanh: `npm run seed:demo`)*

---

## 2. Hướng dẫn Đăng nhập & Quy trình Sử dụng theo Vai trò

Hệ thống sử dụng **1 màn hình Đăng nhập hợp nhất duy nhất (`/login`)** cho toàn bộ **9 vai trò**:

| Đối tượng sử dụng | Ô Mã trường (`School Code`) | Tài khoản đăng nhập | Mật khẩu mặc định | Trang điều hành chính |
| :--- | :--- | :--- | :--- | :--- |
| **Admin Tổng Đa Trường (`superadmin`)** | *(Để trống)* | `admin` | `123456` | `/multi-school` — Tạo trường mới, chia hạn mức, cấp Admin riêng cho từng trường & bấm *"Vào quản lý trường"* 1 chạm |
| **Quản trị Trường (`admin`)** | Mã trường *(VD: `HOANANG-A`)* | Do Admin Tổng cấp | Theo phiếu cấp | `/campuses`, `/classrooms`, `/students`, `/accounts`, `/audit-logs`, `/timekeeping-devices`, `/assets` |
| **Hiệu trưởng / Tổng phụ trách (`principal`)** | Mã trường *(VD: `HOANANG-A`)* | Do Admin trường cấp | Theo phiếu bàn giao | `/principal`, `/nutrition` *(Duyệt thực đơn tuần, Lưu mẫu 24h, Giám sát kho)*, `/finance`, `/payroll`, `/reports` |
| **Giáo viên lớp (`teacher`)** | Mã trường *(VD: `HOANANG-A`)* | Do Admin/HR cấp | Theo phiếu bàn giao | `/dashboard`, `/attendance`, `/daily-care`, `/pickups`, `/nutrition` *(Xem thực đơn & dị ứng lớp)*, `/messages` |
| **Trưởng / Phó bếp (`chef`)** | Mã trường *(VD: `HOANANG-A`)* | Do Admin/HR cấp | Theo phiếu bàn giao | `/kitchen`, `/nutrition` *(Lập thực đơn chung 1 tuần trước, Khay thay thế dị ứng, Lưu mẫu 24h QĐ 1246/BYT, Kho FEFO)* |
| **Kế toán (`accountant`)** | Mã trường *(VD: `HOANANG-A`)* | Do Admin/HR cấp | Theo phiếu bàn giao | `/accounting`, `/finance`, `/accounting/cashbook`, `/accounting/operating-expenses`, `/payroll` |
| **Nhân sự (`hr`)** | Mã trường *(VD: `HOANANG-A`)* | Do Admin trường cấp | Theo phiếu bàn giao | `/hr`, `/accounts`, `/timekeeping`, `/payroll` |
| **Bảo vệ cổng (`guard`)** | Mã trường *(VD: `HOANANG-A`)* | Do Admin/HR cấp | Theo phiếu bàn giao | `/guard` *(Quét QR/OTP đón trẻ, Khách ra vào, Nhận hàng bếp/vật tư, Bàn giao ca)* |
| **Phụ huynh (`parent`)** | Mã trường *(VD: `HOANANG-A`)* | **SĐT hoặc Email PH 1** | `123456` *(tự động cấp)* | `/parent-portal` *(Điểm danh trực tiếp, Thực đơn & ăn ngủ, Đơn xin nghỉ, Mã QR đón trẻ, Học phí)* |

### Quy trình vận hành chuẩn khi triển khai một trường mới
1. **Bước 1 — Khởi tạo Trường & Phân hiệu**: Đăng nhập `admin` (để trống Mã trường) tại `/multi-school` → Tạo trường mới (ví dụ `HOANANG-A`) → Cấp tài khoản Admin trường → Vào `/campuses` thiết lập các Cơ sở / Phân hiệu và `/classrooms` tạo danh sách lớp học.
2. **Bước 2 — Cấp Tài khoản Nhân sự & In Phiếu bàn giao**: Vào `/accounts` tạo tài khoản Hiệu trưởng, Giáo viên, Trưởng/Phó bếp, Kế toán, HR, Bảo vệ → Chuyển sang tab **"Phiếu bàn giao Tài khoản"**, lọc theo khoảng ngày cấp (`Từ ngày` – `Đến ngày`) để in phiếu hoặc sao chép thông tin gửi Zalo/Email cho đúng đợt nhân sự mới mà không lẫn tài khoản cũ.
3. **Bước 3 — Tiếp nhận Học sinh & Tự động Cấp/Gộp Tài khoản Phụ huynh**:
   - Thêm từng học sinh hoặc bấm **"Nhập từ Excel"** tại `/students` (tự động sinh mã số học sinh dạng số chuẩn `YYZZxxxx`, ví dụ năm học `2026-2027` → `26270001`, tương thích trực tiếp với máy chấm công **Hikvision** và không trùng mã nhân sự).
   - Ngay sau khi lưu/nhập học sinh, hệ thống **tự động kích hoạt tài khoản Phụ huynh** (bỏ bước chờ duyệt thủ công): ưu tiên **Phụ huynh 1** làm tài khoản chính bằng **Số điện thoại hoặc Email**, mật khẩu mặc định `123456`. Nếu gia đình có bé thứ 2, thứ 3 trùng SĐT/Email với phụ huynh đã có tài khoản, hệ thống **tự động gộp thêm con vào tài khoản đó**.
4. **Bước 4 — Vận hành Hàng ngày**:
   - **Bếp ăn (`/nutrition`)**: Trưởng/Phó bếp lập trước thực đơn tuần **dùng chung toàn trường** (tự động áp dụng xuống các lớp), cấu hình **Khay thay thế dị ứng** cho trẻ bị dị ứng hải sản/sữa/đậu phộng... và gửi trình duyệt → Hiệu trưởng/Tổng phụ trách phê duyệt đồng loạt → Hàng ngày niêm phong **Lưu mẫu thức ăn 24h (QĐ 1246/QĐ-BYT)** và theo dõi **Cảnh báo kho 4 mức** (*Dồi dào / Đủ dùng / Sắp hết / Cạn kho – Cận hạn*), bấm 1 chạm báo động cho BGH & Kế toán khi thực phẩm sắp hết.
   - **Lớp học & Cổng trường**: Giáo viên điểm danh hoặc đồng bộ tự động từ máy nhận diện khuôn mặt Hikvision, ghi sổ chăm sóc ăn – ngủ – vệ sinh và trả trẻ an toàn qua QR/OTP.
   - **Tài chính & Kế toán**: Phát hành hóa đơn tháng (tự động khấu trừ tiền ăn ngày nghỉ có phép tháng trước), thu học phí, duyệt hoàn phí/chi vận hành, đối soát sổ quỹ ngày và khóa sổ kỳ kế toán.

---

## 3. Cấu trúc Thư mục & Kiến trúc Phân tầng Dự án

Dự án tuân thủ nghiêm ngặt kiến trúc phân tầng tại [AGENTS.md](AGENTS.md):

```text
school-management-api/
├── README.md                              # Hướng dẫn sử dụng, cấu trúc dự án & danh mục module
├── AGENTS.md                              # Quy chuẩn kiến trúc, tối ưu truy vấn & Clean Code bắt buộc
├── DOCKER.md                              # Hướng dẫn vận hành Docker & Sao lưu/Khôi phục MongoDB
├── Dockerfile & docker-compose.yml        # Đóng gói Unified Full-Stack (1 container phục vụ cổng 5001)
├── docs/
│   ├── HUONG_DAN_SU_DUNG_CHI_TIET.md          # Cẩm nang hướng dẫn sử dụng chi tiết cho 9 vai trò
│   ├── PHAN_TICH_THIET_KE_HE_THONG.md         # Phân tích nghiệp vụ, sơ đồ kiến trúc, ERD 7 phân vùng & bảo mật
│   └── PHAN_TICH_THIET_KE_PHAN_HE_BEP_DINH_DUONG.md # Đặc tả chuyên sâu phân hệ Bếp ăn bán trú & Dinh dưỡng
├── backend/
│   ├── server.js                          # Entrypoint khởi động HTTP Server, Index Sync & Cron nền
│   ├── app.js                             # Express App chế độ đơn trường (tương thích kiểm thử/legacy)
│   ├── docs/SWAGGER_DATABASE_GUIDE.md     # Hướng dẫn tra cứu Swagger OpenAPI & API Từ điển CSDL
│   ├── src/
│   │   ├── config/                        # Kết nối MongoDB, nạp biến môi trường (.env) & hằng số
│   │   ├── constants/                     # Chuẩn hóa danh mục mầm non (nhóm tuổi, phòng ban, dị nguyên...)
│   │   ├── docs/                          # Tự động sinh đặc tả OpenAPI 3.0.3 & quét Schema Mongoose
│   │   ├── middlewares/                   # Xác thực JWT, kiểm tra vai trò, khóa kỳ kế toán, chống Bot/NoSQLi
│   │   ├── routes/                        # Khai báo định tuyến HTTP chuẩn theo từng phân hệ
│   │   ├── saas/                          # Tầng SaaS Đa Trường (assembleSaasApp, tenantFilter, moduleGate)
│   │   ├── controllers/                   # Kiểm duyệt request đầu vào, gọi tầng services & trả HTTP chuẩn
│   │   ├── services/                      # Nghiệp vụ cốt lõi, tính toán chuyên môn, Cascade & ACID Transaction
│   │   ├── models/                        # 103 Mongoose Schemas chia thành 7 phân vùng dữ liệu:
│   │   │   ├── zone1_system/              # Hệ thống, Đa trường, Tài khoản, Phân quyền, Thông báo, Nhật ký
│   │   │   ├── zone2_hr/                  # Nhân sự, Phòng ban, Ca trực, Máy chấm công Hikvision, Lương
│   │   │   ├── zone3_school/              # Lớp học, Học sinh, Điểm danh, Đón trả trẻ, Cổng bảo vệ, Phản hồi
│   │   │   ├── zone4_finance/             # Biểu phí, Hóa đơn học phí, Thu tiền, Hoàn phí, Sổ quỹ, Kỳ kế toán
│   │   │   ├── zone5_nutrition/           # Món ăn, Thực đơn tuần, Kho FEFO, Lưu mẫu 24h, Kiểm thực 3 bước
│   │   │   ├── zone6_procurement/         # Danh mục vật tư, Đề xuất mua sắm, Đơn đặt hàng (PO), Tài sản
│   │   │   └── zone7_reporting/           # Báo cáo tổng hợp & Lưu trữ báo cáo định kỳ
│   │   ├── scripts/                       # Script khởi tạo dữ liệu mẫu, đồng bộ index & kiểm tra vận hành
│   │   └── utils/                         # Tiện ích thuần túy (safeTransaction, dateHelpers, mã hóa phiếu...)
│   └── tests/                             # 14 bộ kiểm thử tích hợp tự động (Jest + Supertest + Replica Set)
└── frontend/
    └── src/
        ├── App.jsx                        # Định tuyến SPA & Bảo vệ Route theo 9 vai trò người dùng
        ├── api/                           # Các module gọi API tập trung qua axiosConfig.js
        ├── pages/                         # Các màn hình cấp trang (Dashboard, Nutrition, Students, Finance...)
        ├── components/                    # Thành phần UI dùng chung (AppShell gọn 64px, Modal khóa nền, Panel)
        ├── utils/                         # Hàm định dạng ngày giờ, tiền tệ VND, lưu trữ phiên đăng nhập
        └── styles/ & index.css            # Hệ thống Design Tokens, thẻ Card đồng bộ & giao diện rõ nét dễ đọc
```

---

## 4. Danh mục Các Module Nghiệp vụ Đã Phát triển

Toàn bộ các module cốt lõi của trường mầm non đã được phát triển hoàn chỉnh cả **Backend API (SaaS Multi-Tenant)** lẫn **Frontend UI**:

| STT | Phân hệ / Module | Trạng thái | Các tính năng chi tiết đã hoàn thiện |
| :---: | :--- | :---: | :--- |
| **1** | **Quản trị Đa Trường & Đa Phân hiệu (`SaaS Multi-School`)** | ✅ Hoàn thành | • Khởi tạo tự động Admin Tổng (`admin`/`123456`), quản lý danh sách trường (`Tenant`), hạn mức học sinh/nhân sự, gói cước bản quyền.<br>• Chuyển ngữ cảnh điều hành trực tiếp vào bất kỳ trường nào trong 1 chạm.<br>• Quản lý đa Phân hiệu / Cơ sở (`Campuses`) bên trong từng trường kèm kiểm tra ràng buộc lớp học, nhân sự và thiết bị trước khi xóa. |
| **2** | **Tài khoản, Phân quyền 9 Vai trò & Phiếu bàn giao** | ✅ Hoàn thành | • Cấp phát tài khoản nhân sự gắn liền hồ sơ HR trong 1 giao dịch nguyên tử.<br>• Tab **Phiếu bàn giao Tài khoản & Mật khẩu** có mã QR đăng nhập nhanh, bộ lọc khoảng ngày cấp (`Từ ngày – Đến ngày`), đánh dấu đã bàn giao và cấp lại mật khẩu.<br>• **Nhật ký Hoạt động Phân hiệu (`/audit-logs`)** dịch tự động toàn bộ thao tác kỹ thuật sang **ngôn ngữ tự nhiên tiếng Việt** dễ hiểu cho BGH, kèm bộ lọc trực quan và modal khóa tương tác nền. |
| **3** | **Khung Lớp học, Hồ sơ Học sinh & Tài khoản Phụ huynh** | ✅ Hoàn thành | • Quản lý lớp theo 6 độ tuổi mầm non (`6-12m` đến `5-6`), phân công GVCN & GV phụ trách, chuyển lớp có `Idempotency-Key` chống gửi đúp.<br>• Hồ sơ học sinh đầy đủ sức khỏe, dị ứng, tiêm chủng, chiều cao – cân nặng, người được đón.<br>• **Nhập Excel 24 cột** (chống Zip-Bomb/Formula Injection), chuẩn mã số định danh `YYZZxxxx` tương thích máy chấm công Hikvision.<br>• **Tự động cấp & gộp tài khoản Phụ huynh** (1 phụ huynh nhiều con ở trường, đăng nhập bằng cả SĐT hoặc Email, mật khẩu khởi tạo `123456`). |
| **4** | **Điểm danh, Máy chấm công Hikvision & Cổng Bảo vệ** | ✅ Hoàn thành | • Giao diện Giáo viên chữ rõ nét, nút phân màu trực quan cho người lớn tuổi/cận thị: Điểm danh đến/muộn/nghỉ phép, Sổ chăm sóc ăn – ngủ – vệ sinh hàng ngày.<br>• Tích hợp **Hikvision ISAPI & Webhook thời gian thực**: tự động nhận diện khuôn mặt/thẻ cho cả Học sinh & Nhân sự, ghép tên 1 chạm cho mã mới.<br>• Đón trả trẻ 1 chạm tại lớp (có hoàn tác trả nhầm trong ngày), quét QR/OTP tại cổng Bảo vệ, sổ khách ra vào, nhận hàng nhà cung cấp và trực khẩn cấp. |
| **5** | **Nhân sự (HR), Ca trực, Chứng chỉ & Bảng lương** | ✅ Hoàn thành | • Quản lý Phòng ban, Hồ sơ nhân sự, Bằng cấp & Chứng chỉ hành nghề mầm non/VSATTP (cảnh báo sắp hết hạn theo từng trường).<br>• Phân ca trực (`StaffShift`), bố trí dạy thay (`StaffReplacement`), chấm công tự động từ sự kiện máy, duyệt đơn nghỉ phép & đơn tăng ca (`OvertimeRequest`).<br>• Tính bảng lương tháng tự động (lương cơ bản, phụ cấp ăn trưa theo công thực tế, giờ tăng ca đã duyệt, khấu trừ nghỉ không lương) và xuất Excel. |
| **6** | **Bếp ăn Bán trú, Lưu mẫu 24h & Kho Thực phẩm 4 Mức** | ✅ Hoàn thành | • **Thực đơn tuần dùng chung toàn trường** (Trưởng/Phó bếp lập trước 1 tuần → Hiệu trưởng/Tổng phụ trách phê duyệt 1 chạm & công bố tự động cho Bếp, Giáo viên, Phụ huynh).<br>• **Cơ chế xử lý Dị ứng tự động**: Quét chéo thực đơn với hồ sơ dị ứng từng học sinh theo lớp, thiết lập **Khay thay thế dị ứng** an toàn trước khi duyệt.<br>• **Sổ Lưu mẫu thức ăn 24h chuẩn QĐ 1246/QĐ-BYT** (kiểm soát khối lượng `>= 100g` / `>= 150ml`, nhiệt độ `2–8°C`, mã niêm phong, người chứng kiến, khóa hủy trước đủ 24h) & Kiểm thực 3 bước.<br>• **Kho thực phẩm FEFO & Cảnh báo 4 mức** (*Dồi dào / Đủ dùng / Sắp hết / Cạn kho – Quá hạn*), nút báo động 1 chạm tạo phiếu đề xuất mua khẩn gửi BGH & Kế toán. |
| **7** | **Tài chính, Học phí, Sổ quỹ & Khóa kỳ Kế toán** | ✅ Hoàn thành | • Thiết lập biểu phí theo kỳ/lớp, phát hành hóa đơn hàng loạt tự động đối trừ tiền ăn ngày nghỉ có phép tháng trước.<br>• Thu học phí đa phương thức (Tiền mặt, Chuyển khoản, Ví điện tử), in biên lai, điều chỉnh hóa đơn và quy trình duyệt Hoàn học phí.<br>• Duyệt Chi vận hành, Chi đơn mua sắm, Đối soát sổ quỹ tiền mặt cuối ngày, Xuất/Nhập Excel tài chính và **Khóa/Mở kỳ kế toán (`AccountingPeriod`)**. |
| **8** | **Mua sắm – Tài sản, Cổng Phụ huynh & Báo cáo Điều hành** | ✅ Hoàn thành | • Quản lý Danh mục vật tư (`ItemMaster`), Đề xuất mua sắm duyệt 2 cấp, Đơn đặt hàng (`PurchaseOrder`), Tài sản cố định (`Asset`), Bảo trì & Thanh lý tài sản.<br>• **Cổng Phụ huynh (`/parent-portal`)**, Nhắn tin lớp học, Đánh giá giáo viên định kỳ, Yêu cầu cập nhật hồ sơ trẻ và Kho Báo cáo tổng hợp toàn trường cho Hiệu trưởng. |

---

## 5. Kiến trúc Cơ sở Dữ liệu 7 Phân vùng (103 Bảng) & An toàn Thêm – Sửa – Xóa

Toàn bộ **103 Mongoose Models** trong `backend/src/models/` được kiểm soát chặt chẽ về khóa ngoại (`ref` / `refPath`), cách ly đa trường (`tenantId`) và tính toàn vẹn dữ liệu khi **Thêm – Sửa – Xóa**:

1. **Cách ly Đa trường Tuyệt đối (`Multi-Tenant Compound Unique Indexes`)**:
   - Mọi bảng nghiệp vụ của trường từ `zone1_system` đến `zone7_reporting` đều gắn `tenantId` và sử dụng chỉ mục duy nhất kép `{ tenantId: 1, <field>: 1 }` (đồng bộ qua `multiTenantIndexService.js`). Hai trường khác nhau có thể dùng cùng mã lớp, số phiếu thu, kỳ kế toán hay mã vật tư mà không bao giờ xung đột `E11000`.
2. **Đồng bộ Lan truyền khi Sửa (`Cascade Updates`)**:
   - **Đổi tên Lớp học (`Classroom.name`)**: Tự động cập nhật `className` trên hồ sơ `Student`, `StudentAttendance`, hóa đơn `TuitionFee` đang mở, `FeeSchedule`, `Menu`, lịch đón `PickupRecord` và các đơn từ chờ duyệt (`schoolEntityCascadeService.js`).
   - **Đổi tên Học sinh / Chuyển lớp / Sửa Phụ huynh**: Lan truyền tên/lớp mới sang các phiếu đang mở; cập nhật chính xác sĩ số tổng và sĩ số nam/nữ (`statistics.male` / `female`); khi đổi hoặc xóa SĐT/Email phụ huynh trên hồ sơ bé sẽ **tự động gỡ quyền truy cập con khỏi tài khoản phụ huynh cũ** và tăng `authVersion` để thu hồi phiên cũ ngay lập tức.
   - **Đổi tên Phòng ban / Nhân sự / Nguyên liệu / Nhà cung cấp**: Tự động đồng bộ tên hiển thị sang `Employee.departmentName`, `Classroom.teachers`, công thức `Dish.ingredients`, lô tồn kho `Inventory` khả dụng và đơn hàng `PurchaseOrder` đang đặt.
3. **Chốt chặn Bảo vệ Lịch sử khi Xóa / Hủy (`Safe Delete & Lifecycle Cleanup`)**:
   - **Không xóa mất gốc chứng từ**: Xóa Lớp học chuyển sang `archived` (chặn `409` nếu còn học sinh đang học, tạm nghỉ hoặc chờ nhập học); xóa Học sinh chuyển sang thôi học (`withdrawn`) đồng thời tắt ánh xạ máy chấm công Hikvision & đóng các lịch đón/đơn nghỉ chờ; xóa Món ăn (`Dish`), Nguyên liệu (`IngredientMaster`) hoặc Vật tư (`ItemMaster`) đã phát sinh dữ liệu thực đơn/kho/tài sản sẽ tự động chuyển sang **ngừng sử dụng (`inactive`)** thay vì xóa cứng.
   - **Khóa chặt chứng từ Tài chính & Tài sản**: Chặn hủy hóa đơn `TuitionFee` (`409`) nếu đã có bất kỳ phiếu thu `Payment` (`invoiceId`), yêu cầu hoàn phí `TuitionRefundRequest` hay điều chỉnh `InvoiceAdjustment`; chặn đổi đơn vị tính nguyên liệu (`kg` ↔ `g`) khi đã có lô tồn kho; chặn xóa vĩnh viễn `Asset` đã gắn PO, có lịch sử bảo trì hoặc đã thanh lý; thu hồi tài khoản nhân sự tự động giải phóng GVCN lớp học và ca trực tương lai (`staffLifecycleSyncService.js`).

---

## 6. Kiểm thử Tự động & Tài liệu Kỹ thuật Chi tiết

### Chạy kiểm thử chất lượng trước khi triển khai
```bash
# Chạy toàn bộ 14 bộ kiểm thử tích hợp Backend (Replica Set + Multi-Tenant 7 phân vùng)
npm test

# Kiểm tra chuẩn mã nguồn (ESLint) và đóng gói Frontend Production
npm --prefix frontend run lint
npm --prefix frontend run build
```

### Danh mục tài liệu chuyên sâu trong kho mã nguồn
- 📖 **[Cẩm nang Hướng dẫn Sử dụng Chi tiết 9 Vai trò](docs/HUONG_DAN_SU_DUNG_CHI_TIET.md)**: Quy trình thao tác từng bước và giải thích ý nghĩa từng trường dữ liệu trên giao diện Kindexa.
- 📐 **[Tài liệu Phân tích & Thiết kế Hệ thống](docs/PHAN_TICH_THIET_KE_HE_THONG.md)**: Sơ đồ kiến trúc hợp nhất, luồng đăng nhập, ma trận phân quyền 9 vai trò, sơ đồ ERD 7 phân vùng và 6 lớp bảo mật chống Bot quét.
- 📘 **[Hướng dẫn Swagger OpenAPI & Từ điển Database](backend/docs/SWAGGER_DATABASE_GUIDE.md)**: Tra cứu API trực quan tại `/api-docs` và từ điển dữ liệu trực tuyến `/api/docs/database`.
- 🐳 **[Hướng dẫn Triển khai Docker & Sao lưu Dữ liệu](DOCKER.md)**: Thiết lập `.env`, vận hành container và quy trình backup/restore MongoDB Replica Set.
- 📏 **[Quy chuẩn Phát triển Dự án (Coding Rules)](AGENTS.md)**: Quy tắc kiến trúc phân tầng, tối ưu truy vấn chống `N+1`, giao dịch MongoDB Transaction và chuẩn ghi chú bàn giao.
