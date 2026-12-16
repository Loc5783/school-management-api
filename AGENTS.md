# Quy chuẩn Phát triển Dự án Kindexa (`AGENTS.md`)

Mọi thay đổi, bổ sung tính năng, sửa lỗi và tái cấu trúc trong dự án **Kindexa (`school-management-api`)** bắt buộc phải tuân thủ nghiêm ngặt **6 nguyên tắc cốt lõi** dưới đây để đảm bảo hệ thống sạch, đóng gói linh hoạt theo module và dễ dàng bàn giao cho lập trình viên kế thừa.

---

## 1. Định hướng Kiến trúc: 100% SaaS Đa Trường & Pluggable Modular Monolith

### 1.1. Chốt 100% SaaS Multi-Tenant & Multi-Campus (Loại bỏ dần Legacy Đơn trường)
- Hệ thống vận hành thống nhất trên kiến trúc **SaaS Đa Trường & Đa Phân hiệu** (`backend/src/saas/assembleSaasApp.js`).
- **Ngừng mở rộng luồng Đơn trường cũ**: Các file `backend/app.js` và `backend/src/routes/*` thuộc chế độ đơn trường cũ (`USE_LEGACY_APP`) được đánh dấu **Deprecated**. Tuyệt đối không viết tính năng mới chỉ chạy ở chế độ đơn trường; khi chuyển dần các bộ test Jest cũ sang SaaS App tới đâu sẽ dọn bỏ route đơn trường bị nhân đôi tới đó.
- **Đóng gói Pluggable theo Gói bản quyền (`enabledModules`)**: Mỗi phân hệ nghiệp vụ phải khai báo `moduleKey` rõ ràng, gắn middleware kiểm tra quyền mở gói (`tenantFeatureGate`) ở Backend và cờ ẩn/hiện menu tương ứng ở Frontend để có thể bật/tắt độc lập theo gói cước từng trường mua.

### 1.2. Tổ chức Mã nguồn theo Module Nghiệp vụ (Feature/Domain Modules)
Thay vì đổ dồn toàn bộ file vào một thư mục phẳng, mọi phân hệ viết mới hoặc tách lại từ code cũ **bắt buộc tổ chức theo cấu trúc Module khép kín** (chiến lược chuyển đổi cuốn chiếu an toàn):

#### Cấu trúc chuẩn một Module Backend (`backend/src/modules/<module-name>/`)
```text
backend/src/modules/<module-name>/
├── index.js               # CỔNG GIAO TIẾP DUY NHẤT (Public Facade): xuất routes, public services & moduleKey
├── README.md              # Tài liệu bàn giao ngắn: mục đích, bảng DB sở hữu, vai trò được phép & luồng chính
├── <module>.routes.js     # Chỉ khai báo endpoint, gắn auth / role / tenantFeatureGate / rate-limit
├── <module>.controller.js # Tối đa 150 dòng: kiểm tra request, gọi service, trả HTTP response chuẩn
├── <module>.validator.js  # Kiểm duyệt & chuẩn hóa dữ liệu đầu vào (params, query, body)
├── <module>.constants.js  # Hằng số trạng thái, mã lỗi, giới hạn nghiệp vụ riêng của module
└── services/              # Tách nhỏ các service chuyên biệt (<= 350 dòng/file), điều phối ACID Transaction
```
*(Lưu ý: Tầng Mongoose Schema tiếp tục đặt đúng 7 phân vùng chuẩn `backend/src/models/zone1_system` .. `zone7_reporting` để bảo toàn cơ chế đăng ký Model và đồng bộ Multi-Tenant Index toàn hệ thống; mỗi module ghi rõ các bảng mình chịu trách nhiệm chính trong `README.md` của module đó).*

#### Cấu trúc chuẩn một Module Frontend (`frontend/src/modules/<module-name>/`)
```text
frontend/src/modules/<module-name>/
├── index.js               # Xuất Page routes, metadata menu & cờ requiredModule theo gói cước
├── api/                   # Hàm gọi HTTP qua axiosConfig.js (tuyệt đối không gọi axios/fetch trực tiếp trong JSX)
├── pages/                 # Component cấp trang: chỉ điều phối bố cục, tab & phân quyền hiển thị
├── components/            # Tách nhỏ Table, Form, Modal, FilterBar độc lập, nhận dữ liệu tường minh qua props
├── hooks/                 # Custom hooks (use...) quản lý state, gọi API, phân trang & xử lý trạng thái tải
├── utils/                 # Hàm định dạng hiển thị, tính toán nhẹ phía client
└── styles/                # File CSS riêng của module (cấm nhồi thêm style mới vào frontend/src/index.css)
```

### 1.3. Ranh giới Giao tiếp Liên Module & Quy tắc Cuốn chiếu (Boy Scout Rule)
- **Cấm xâm phạm nội bộ Module khác**: Module A **tuyệt đối không** `require`/`import` trực tiếp file bên trong `services/`, `controllers/` hay `components/` nội bộ của Module B. Mọi giao tiếp chéo giữa hai phân hệ bắt buộc đi qua file `index.js` (Public Facade) của module đích hoặc tầng tiện ích chung `src/utils/` / `src/middlewares/`.
- **Quy tắc Cuốn chiếu khi chạm vào "God-file" cũ**: Khi sửa lỗi hoặc bổ sung tính năng trên các file lớn hiện hữu (ví dụ `nutritionController.js`, `hrController.js`, `NutritionManagement.jsx`, `FinanceManagement.jsx`...), **cấm viết nối thêm hàng trăm dòng vào file cũ**. Bắt buộc tách phần nghiệp vụ/giao diện vừa chạm ra service, hook hoặc sub-component độc lập theo chuẩn module mới.

---

## 2. Kỷ luật Kích thước File & Phân tầng Trách nhiệm (Chống "God-file")

Để lập trình viên kế thừa đọc hiểu ngay trong vài phút và hạn chế tối đa xung đột khi làm việc nhóm trên Git:

- **Trần kích thước cứng cho mọi file viết mới hoặc tách lại**:
  - **File mã nguồn bất kỳ (`.js`, `.jsx`, `.css`)**: Tối đa **`350 dòng`** (kể cả chú thích). Khi vượt ngưỡng phải chủ động tách thành sub-service, helper, custom hook hoặc component con.
  - **Controller (`*Controller.js`)**: Tối đa **`150 dòng`**. Controller chỉ làm đúng 3 bước: (1) Nhận & validate input, (2) Gọi tầng `Service` truyền tường minh ngữ cảnh `{ tenantId, campusId, user }`, (3) Trả kết quả HTTP nhất quán. Tuyệt đối không viết công thức nghiệp vụ hay truy vấn DB nhiều bước trong Controller.
  - **Hàm đơn lẻ (`function`)**: Không quá **`50–60 dòng`**; mỗi hàm chỉ đảm nhận **1 trách nhiệm duy nhất (SRP)**.
  - **React Component (`.jsx`)**: Tách riêng logic tải dữ liệu sang `hooks/`, tách từng hộp thoại (`Modal`), bảng (`Table`) và bộ lọc (`FilterBar`) ra file riêng thay vì gộp nhiều màn hình con vào một trang.

---

## 3. Bảo mật & Cách ly Dữ liệu SaaS Multi-Tenant / Multi-Campus

- **Bắt buộc lọc theo `tenantId` từ ngữ cảnh xác thực**:
  - Mọi truy vấn đọc/ghi (`find`, `findOne`, `create`, `update*`, `delete*`, `countDocuments`, `aggregate`) trên dữ liệu nghiệp vụ của trường **bắt buộc phải gắn `tenantId`** trích xuất từ JWT / middleware xác thực (`req.user` / `req.tenant`).
  - **Tuyệt đối không** tin tưởng `tenantId` gửi thô từ `req.body`, `req.query` hay `req.params` nếu chưa qua bước đối chiếu quyền của `superadmin` hoặc middleware ngữ cảnh trường.
- **Cách ly Phân hiệu (`campusId`)**:
  - Với các tài khoản nhân sự/quản lý bị giới hạn theo phân hiệu, bắt buộc áp dụng bộ lọc phạm vi phân hiệu (`campusScopeService`) đồng nhất trên cả danh sách, chi tiết, thống kê và thao tác ghi/xóa.
- **Chỉ mục Duy nhất Kép (`Compound Unique Indexes`)**:
  - Mọi trường định danh duy nhất trong phạm vi trường học (mã lớp, mã học sinh, mã nhân sự, số hóa đơn, kỳ kế toán, mã vật tư...) bắt buộc khai báo compound index `{ tenantId: 1, <field>: 1 }` để hai trường khác nhau không bao giờ xung đột `E11000`.

---

## 4. Tối ưu hóa Hiệu năng & Toàn vẹn Giao dịch (Optimization & Scalability)

- **Tối ưu truy vấn MongoDB / Mongoose**:
  - **Triệt tiêu lỗi `N+1` query**: Cấm gọi truy vấn DB bên trong vòng lặp `for` / `.map()`; bắt buộc gom truy vấn bằng `$in`, `bulkWrite`, `aggregate` hoặc chạy song song các truy vấn độc lập bằng `Promise.all`.
  - Sử dụng `.lean()` cho toàn bộ truy vấn chỉ đọc (`GET`, báo cáo, tra cứu) để giảm tải bộ nhớ.
  - Sử dụng `.select()` chỉ lấy đúng trường cần dùng; **tuyệt đối không** trả về các trường nhạy cảm (`passwordHash`, `twoFactorSecret`, token nội bộ).
  - **Phân trang bắt buộc**: Mọi API danh sách có dữ liệu tăng trưởng theo thời gian (học sinh, điểm danh, chấm công, hóa đơn, sổ quỹ, nhật ký, kho...) bắt buộc hỗ trợ `page`, `limit` và ép trần `limit` tối đa (ví dụ `MAX_LIMIT = 100`).
  - Sắp xếp thứ tự điều kiện lọc bám sát Index, luôn đặt `tenantId` đứng đầu.
- **An toàn Giao dịch ACID (`MongoDB Transaction`)**:
  - Với mọi nghiệp vụ ghi liên hoàn nhiều bảng (thu/hoàn học phí, khóa kỳ kế toán, duyệt bảng lương, xuất/nhập kho thực phẩm, cấp tài khoản kèm hồ sơ HR, nhập Excel hàng loạt), bắt buộc dùng `mongoose.startSession()` / `withTransaction` (hoặc `safeTransaction`) và luôn đóng `session.endSession()` trong khối `finally`.
- **Tối ưu Trải nghiệm & Hiệu năng Frontend**:
  - Giữ state gần nơi sử dụng nhất; tránh tạo lại object/callback không cần thiết gây re-render dây chuyền trên bảng lớn.
  - Mọi màn hình và nút thao tác bắt buộc xử lý đủ 4 trạng thái: `loading`, `empty`, `error` và khóa nút khi `submitting` để chống bấm đúp gửi trùng giao dịch.

---

## 5. Chuẩn Code Sạch & Đồng nhất Ngôn ngữ (Clean JavaScript)

- **Ngôn ngữ thống nhất**:
  - Giữ **JavaScript** đồng nhất trên toàn dự án (**CommonJS `'use strict'`** tại Backend; **ES Modules + React JSX** tại Frontend). Không tự ý pha trộn file TypeScript rời rạc khi chưa có kế hoạch chuyển đổi toàn cục.
- **Quy ước đặt tên tường minh**:
  - `camelCase` cho biến, hàm, thuộc tính JSON, custom hooks (`useTuitionInvoices`);
  - `PascalCase` cho React Component (`WeeklyMenuTable.jsx`) và Mongoose Model (`TuitionFee.js`);
  - `UPPER_SNAKE_CASE` cho hằng số cấu hình, hạn mức, mã trạng thái (`MAX_PAGE_SIZE`, `MENU_STATUS`).
  - Tên hàm bắt đầu bằng động từ rõ hành động (`calculateMonthlyTuition`, `verifyCampusAccess`); biến boolean có tiền tố rõ nghĩa (`isActive`, `canApprove`, `hasAllergyConflict`).
- **Guard Clauses & Không dùng Magic Values**:
  - Kiểm tra điều kiện lỗi và trả về sớm (**Early Return**) ngay đầu hàm, không lồng `if/else` quá 3 tầng.
  - Đưa toàn bộ số/chuỗi cố định (ngưỡng lưu mẫu `100g`/`150ml`, nhiệt độ `2–8°C`, mã vai trò, trạng thái phiếu...) vào file `constants`.
- **Xử lý lỗi chuẩn mực**:
  - Cấm để khối `catch` rỗng nuốt lỗi âm thầm.
  - Trả đúng mã HTTP (`400`/`422` dữ liệu không hợp lệ, `401` chưa đăng nhập, `403` sai quyền/sai trường, `404` không tồn tại, `409` xung đột trạng thái/chứng từ đã khóa, `500` lỗi hệ thống) kèm thông báo tiếng Việt rõ nghĩa, không làm lộ stack trace hay chuỗi kết nối hạ tầng.
  - Dọn sạch biến thừa, import thừa và `console.log` debug tạm thời trước khi kết thúc công việc.

---

## 6. Chuẩn Tài liệu, Ghi chú & Quy trình Git cho Người Kế thừa

Mọi đoạn mã viết ra phải giúp thành viên mới hoặc AI Agent tiếp theo nắm bắt được ngay mà không cần đoán mò:

- **Ghi chú Tiếng Việt tập trung vào "Tại sao (Why)" & Nghiệp vụ đặc thù**:
  - Giải thích rõ quy tắc nghiệp vụ mầm non (công thức trừ tiền ăn ngày nghỉ có phép, quét dị ứng thực phẩm & khay thay thế, quy định lưu mẫu 24h QĐ 1246/BYT, nguyên tắc xuất kho FEFO, khóa kỳ kế toán, bảo vệ chứng từ không xóa cứng) và các trường hợp biên (*edge cases*). Không viết comment lặp lại cú pháp hiển nhiên.
- **Bắt buộc JSDoc Tiếng Việt ở đầu file & các hàm quan trọng**:
  - Mọi file mới và mọi hàm xuất ra từ `index.js`, `services/`, `middlewares/`, `utils/`, `hooks/` bắt buộc có khối JSDoc mô tả rõ:
    - Mục đích nghiệp vụ của file / hàm;
    - `@param` (đặc biệt ghi rõ cấu trúc `{ tenantId, campusId, user, session }`);
    - `@returns` (kiểu/cấu trúc dữ liệu trả về) và các lỗi nghiệp vụ (`403`, `409`, `422`) có thể ném ra.
- **Đánh số bước & Nhãn bảo trì chuẩn**:
  - Với luồng xử lý nhiều bước, đánh dấu rõ `// Bước 1: ...`, `// Bước 2: ...`.
  - Dùng nhãn `// NOTE:` cho ràng buộc kiến trúc/nghiệp vụ tuyệt đối không được tự ý bỏ qua, và `// TODO:` cho điểm chờ mở rộng kèm điều kiện thực hiện rõ ràng.
- **Quy chuẩn Nhánh Git, Commit & Kiểm tra trước Bàn giao**:
  - Nhánh phát triển tích hợp hiện tại: kết nối và đồng bộ trên nhánh `Khoa` (`origin/Khoa`) của kho mã nguồn dự án (hoặc tách nhánh con `feat/<module>-<mo-ta>`, `fix/<module>-<mo-ta>` từ `Khoa` khi làm tính năng lớn).
  - Thông điệp Commit tuân thủ chuẩn Conventional Commits gắn tên module: `feat(nutrition): ...`, `fix(finance): ...`, `refactor(hr): ...`, `docs(rules): ...`.
  - Trước khi hoàn tất bàn giao bất kỳ thay đổi nào, bắt buộc chạy kiểm tra chất lượng liên quan (`npm --prefix frontend run lint`, `npm --prefix frontend run build`, và bộ Jest test của phân hệ vừa sửa tại `backend/tests/`).
