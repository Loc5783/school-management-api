# TÀI LIỆU PHÂN TÍCH & THIẾT KẾ HỆ THỐNG (SRS & SDD)
## Phân hệ Bếp ăn Bán trú, Dinh dưỡng Chuẩn Pháp quy, Hồ sơ Dị ứng, Kho Lạnh/Khô, Lưu mẫu 24h & Chuỗi Cung ứng Đối tác (`Zone 5 — Nhánh KHOA`)

> **Dự án:** Nền tảng Quản lý Trường Mầm non Đa Trường & Đa Phân hiệu (`Hoa Nắng SaaS`)  
> **Mã tài liệu:** `SRS-SDD-ZONE5-KITCHEN-v3.0`  
> **Kiến trúc nền tảng:** `Node.js / Express 5` + `MongoDB 7 Replica Set (ACID Transactions)` + `React 19 / Vite SPA`  
> **Phạm vi liên thông:** `Zone 5 (Bếp & Dinh dưỡng)` ↔ `Zone 3 (Học sinh & Điểm danh)` ↔ `Zone 4 (Học phí & Kế toán)` ↔ `Zone 6 (Mua sắm & NCC)` ↔ `Zone 1 (Thông báo & Đa trường)`

---

## CHƯƠNG 1. TỔNG QUAN BÀI TOÁN, CĂN CỨ PHÁP LÝ & MA TRẬN PHÂN QUYỀN

### 1.1. Mục tiêu Nghiệp vụ Cốt lõi
Phân hệ **Bếp ăn Bán trú & Dinh dưỡng Mầm non** đóng vai trò là trung tâm điều phối hằng ngày giữa **Lớp học – Nhà bếp – Kho thực phẩm – Nhà cung cấp – Kế toán – Phụ huynh**, giải quyết trọn vẹn 9 bài toán thực tế trên sơ đồ thiết kế hệ thống:
1. **Chuẩn hóa hàm lượng dinh dưỡng từ tài liệu công bố**: Tích hợp sẵn bảng thành phần dinh dưỡng 100g của Viện Dinh dưỡng / Bộ Y tế và định mức năng lượng theo từng độ tuổi (`6–12 tháng`, `1–3 tuổi Nhà trẻ`, `3–6 tuổi Mẫu giáo`).
2. **Kho món chuẩn & Trường tự lập món riêng**: Cho phép sử dụng 220+ món chuẩn quốc gia hoặc tự lập món riêng của trường; hệ thống tự cộng Kcal, Đạm (P), Béo (L), Tinh bột (G), vi chất, tỷ lệ thải bỏ sơ chế (`refusePct`) và tự động gắn cờ dị nguyên.
3. **Lập thực đơn theo tuần linh hoạt**: Lập trước 1 tuần (tự động xếp thông minh theo tồn kho FEFO hoặc tối ưu dinh dưỡng), áp dụng **dùng chung toàn trường / theo khối** hoặc **tách nhánh riêng cho từng lớp**, có quy trình trình duyệt & công bố chặt chẽ.
4. **Liên thông trực tiếp với Hệ thống Điểm danh & Báo cắt suất**: Đồng bộ tức thời sĩ số đi học, đơn xin nghỉ phép, chốt báo bếp buổi sáng trước `08:30`, cảnh báo trẻ đi muộn bổ sung suất, và cho phép Cô giáo chủ nhiệm **báo cắt suất trước 1 ngày (khóa sổ `16:00`)** khi lớp liên hoan/dã ngoại kèm đối soát khấu trừ tiền ăn kỳ sau.
5. **Liên thông Hồ sơ Y tế – Dị ứng – Ăn kiêng của Học sinh**: Theo dõi 10 nhóm dị nguyên chuẩn, 8 chế độ ăn kiêng/bệnh lý (chay, không thịt lợn/bò/hải sản, thiếu men G6PD...), độ thô thức ăn (cháo xay, cơm nát) và chế độ tự mang cơm nhà (`bring_own_meal`). **Chỉ tách khay thay thế riêng vào đúng ngày/bữa thực đơn chạm món kích ứng**.
6. **Quản lý Đối tác Nhà cung cấp (NCC) & Pháp lý VSATTP**: Quản lý hồ sơ đối tác cung ứng thực phẩm, nhóm mặt hàng, đánh giá chất lượng và **kiểm soát hiệu lực Giấy chứng nhận cơ sở đủ điều kiện ATTP** (cảnh báo sắp hết hạn, chặn nhập hàng từ NCC hết hạn giấy phép).
7. **Mua nguyên liệu theo ngày & Trữ đông**: Tự động tính lượng thực phẩm cần mua từ `Thực đơn tuần × Số suất từng bữa – Tồn kho khả dụng`, tách thành **2 luồng điều phối**:
   - **Đồ tươi đi chợ theo ngày** (*thịt, cá, tôm, rau lá...*) → Nghiệm thu Bước 1 đưa thẳng vào **Bếp** chế biến trong ngày (phần dư hợp lệ chuyển cấp đông/mát).
   - **Đồ lạnh trữ đông & Đồ khô** (*thịt trữ đông, sữa, mì, gạo...*) → Nghiệm thu nhập vào **Kho Đồ lạnh / Đồ khô**.
8. **Quản lý Kho Đồ lạnh / Đồ khô theo Luật ATTP**: Tách biệt chế độ bảo quản Tươi sống (`0–4°C`, 1 ngày), Mát (`2–8°C`), Đông lạnh (`-18°C`) và Đồ khô (`90–180 ngày`); xuất kho tự động theo nguyên tắc **FEFO** (*First Expired, First Out*), hoàn kho nguyên liệu chưa sơ chế và lập biên bản tiêu hủy lô quá hạn.
9. **Quản lý Mẫu thử (Kiểm thực 3 bước & Lưu mẫu 24h)**: Chốt kiểm thực 3 bước trước khi chia ăn và niêm phong hộp mẫu lưu ≥ 24 giờ ở `2–8°C` theo Mẫu số 5 – Quyết định `1246/QĐ-BYT`, khép kín tới bước **Chốt sổ đối chiếu Bếp cuối ngày**.

### 1.2. Hệ thống Văn bản Pháp quy Áp dụng Trực tiếp trong Thuật toán
| Mã văn bản | Cơ quan ban hành | Quy tắc ràng buộc trực tiếp trong phần mềm |
| :--- | :--- | :--- |
| **01/VBHN-BGDĐT** *(13/04/2021)* | Bộ GD&ĐT | Định mức năng lượng tại trường đạt `50–55%` (chuẩn công lập Trưa + Xế) hoặc `70–80%` nhu cầu cả ngày (bán trú có ăn sáng); cân đối tỷ lệ năng lượng sinh ra từ `P : L : G`. |
| **TT 51/2020/TT-BGDĐT** | Bộ GD&ĐT | Thực đơn tuần phải đảm bảo đa dạng thực phẩm, không lặp món chính trong tuần, phù hợp độ tuổi Nhà trẻ / Mẫu giáo. |
| **Luật ATTP 55/2010/QH12 & NĐ 155/2018/NĐ-CP** | Quốc hội / Chính phủ | Nhà cung cấp thực phẩm bắt buộc có Giấy chứng nhận ATTP còn hiệu lực; tuyệt đối cấm sử dụng nguyên liệu quá hạn hoặc không rõ nguồn gốc (bắt buộc biệt trữ & lập biên bản tiêu hủy). |
| **QĐ 1246/QĐ-BYT** *(31/03/2017)* | Bộ Y tế | Bắt buộc thực hiện **Kiểm thực 3 bước** và **Lưu mẫu thức ăn ≥ 24 giờ** ở `2–8°C` (món đặc ≥ `100g`, món lỏng ≥ `150ml`, có mã niêm phong và người chứng kiến). |
| **Bảng TPTP Việt Nam (2017)** | Viện Dinh dưỡng – Bộ Y tế | Cơ sở tính toán tự động Kcal, Protein, Lipid, Glucid, Canxi, Sắt, Kẽm, Vitamin A/C/D, Natri và tỷ lệ thải bỏ (`refusePct`) trên mỗi `100g` thực phẩm ăn được. |

### 1.3. Danh mục Tác nhân (Actors) & Ma trận Phân quyền (RBAC)
| Tác nhân (`role`) | Vai trò thực tế | Quyền hạn trong Phân hệ Bếp & Liên thông |
| :--- | :--- | :--- |
| **Bếp trưởng / Phó bếp (`chef`)** | Điều hành Bếp bán trú | Tự lập món, lập/xếp tự động thực đơn tuần, quản lý Đối tác NCC, lập phiếu mua nguyên liệu ngày, nghiệm thu nhập/xuất kho FEFO, tiêu hủy lô hỏng, nấu & bàn giao suất ăn từng lớp, kiểm thực 3 bước, lưu mẫu 24h, duyệt ngoại lệ cắt suất muộn, chốt sổ Bếp cuối ngày. |
| **Hiệu trưởng / BGH (`principal`)** | Phê duyệt & Giám sát | Phê duyệt / trả sửa / lưu trữ thực đơn tuần (chung hoặc từng lớp), duyệt đề xuất mua sắm & phiếu cắt suất gửi muộn sau `16:00`, giám sát kho, sổ lưu mẫu 24h và báo cáo tài chính bữa ăn. |
| **Tổng phụ trách (`teacher` giữ chức vụ quản lý)** | Giám sát chuyên môn bán trú | Được ủy quyền phê duyệt / trả sửa thực đơn tuần và giám sát sổ an toàn thực phẩm toàn trường. |
| **Giáo viên chủ nhiệm (`teacher`)** | Quản lý lớp phụ trách | Cập nhật hồ sơ dị ứng/ăn kiêng/`bring_own_meal` học sinh lớp mình, điểm danh sáng, bấm **"Chốt sĩ số báo Bếp sáng nay"** (`08:30`), báo bổ sung trẻ đi muộn, **báo cắt suất trước 1 ngày** (`16:00`), xác nhận nhận đủ suất ăn Bếp giao xuống lớp. |
| **Kế toán (`accountant`)** | Kiểm soát chi phí & Học phí | Tiếp nhận chứng từ nhập kho / đơn mua nguyên liệu từ NCC để hạch toán chi phí thực phẩm; phát hành hóa đơn học phí tự động khấu trừ tiền ăn ngày nghỉ có phép & ngày cắt suất lớp (`refund_to_parent`), khóa kỳ kế toán tháng. |
| **Bảo vệ cổng (`guard`)** | Kiểm soát giao nhận cổng | Ghi nhận nhật ký xe/nhân viên Nhà cung cấp giao thực phẩm vào trường buổi sáng (`SupplierDelivery`). |
| **Phụ huynh (`parent`)** | Theo dõi bữa ăn của con | Xem thực đơn tuần đã công bố của lớp con, nhận thông báo & huy hiệu lịch cắt suất liên hoan/dã ngoại, gửi đơn xin nghỉ phép, đối chiếu khoản khấu trừ tiền ăn trên hóa đơn học phí. |
| **Quản trị trường (`admin`)** | Quản trị toàn trường (`tenantId`) | Toàn quyền cấu hình phân hệ, quản lý danh mục, phê duyệt và xử lý ngoại lệ trong phạm vi trường của mình. |

---

## CHƯƠNG 2. MÔ HÌNH KIẾN TRÚC HỆ THỐNG (SYSTEM ARCHITECTURE)

### 2.1. Sơ đồ Ngữ cảnh Hệ thống (System Context Diagram — C4 Level 1)

```mermaid
flowchart TB
    Chef["Bếp trưởng / Nhân viên Bếp"]
    Principal["Hiệu trưởng / Tổng phụ trách"]
    Teacher["Giáo viên Chủ nhiệm"]
    Accountant["Kế toán Trường"]
    Parent["Phụ huynh Học sinh"]
    SupplierExt["Đối tác Nhà cung cấp Thực phẩm"]
    FaceDevice["Thiết bị Điểm danh Khuôn mặt / Thẻ"]

    subgraph System["PHÂN HỆ BẾP BÁN TRÚ & DINH DƯỠNG MẦM NON (HOA NẮNG SAAS)"]
        KitchenCore["Trung tâm Điều phối Bếp ăn, Thực đơn,\nDị ứng, Kho Lạnh/Khô, Mẫu thử 24h & Mua sắm NCC"]
    end

    FaceDevice -->|"Đẩy sự kiện check-in học sinh"| KitchenCore
    Teacher -->|"Điểm danh, Chốt sĩ số 08:30,\nBáo cắt suất <16:00, Nhận suất ăn"| KitchenCore
    Chef -->|"Lập món & thực đơn tuần, Đặt hàng NCC,\nNhập/Xuất FEFO, Nấu-Giao, Lưu mẫu 24h"| KitchenCore
    Principal -->|"Duyệt thực đơn tuần, Duyệt cắt suất muộn,\nGiám sát ATTP & Ngân sách bếp"| KitchenCore
    KitchenCore -->|"Phiếu đặt hàng Đồ tươi / Đồ khô theo ngày"| SupplierExt
    SupplierExt -->|"Giao lô thực phẩm + Chứng nhận VSATTP"| KitchenCore
    KitchenCore -->|"Chứng từ nhập thực phẩm &\nSố ngày khấu trừ tiền ăn kỳ trước"| Accountant
    KitchenCore -->|"Thực đơn tuần công bố, Cảnh báo khay riêng,\nThông báo liên hoan & Khấu trừ học phí"| Parent
```

### 2.2. Sơ đồ Kiến trúc Phân tầng & Cách ly Đa trường (Layered Multi-Tenant Architecture)

```mermaid
flowchart LR
    subgraph FE["Tầng Giao diện (React 19 SPA)"]
        UI_Chef["ChefDashboard.jsx\n(Bếp hôm nay & Đi chợ ngày)"]
        UI_Nutri["NutritionManagement.jsx\n(Thực đơn, Món, Kho, Mẫu 24h, NCC)"]
        UI_Attend["AttendanceDetail.jsx +\nClassKitchenReportBar.jsx"]
        UI_Parent["ParentPortal.jsx\n(Thực đơn & Học phí của Bé)"]
        API_Client["api/nutrition.js\n(Axios JWT Interceptor)"]
    end

    subgraph MW["Tầng Vành đai & Bảo mật (Express 5)"]
        AuthMW["auth / schoolAuthMiddleware\n(Giải mã JWT, khóa cứng req.tenantId)"]
        RoleMW["roleCheck + Supervisor Check\n(Phân quyền chi tiết 9 vai trò)"]
        TenantSvc["tenantFilterService.js\n(Ép bộ lọc tenantId mọi truy vấn)"]
    end

    subgraph CTRL["Tầng Điều phối HTTP (Controllers)"]
        NC["nutritionController.js"]
        MCC["mealCancellationController.js"]
        MSC["mealServingController.js"]
        KSC["kitchenSafetyController.js"]
        KRC["kitchenReconciliationController.js"]
        FC["financeController.js"]
    end

    subgraph SVC["Tầng Nghiệp vụ Cốt lõi (Domain Services)"]
        NS["nutritionService.js\n(Chia suất, Đối chiếu Dị ứng, Tồn kho)"]
        MRS["mealReportingService.js\n(Khóa 08:30, Khóa 16:00, Hoàn phí)"]
        PNSS["pediatricNutritionScienceService.js\n(Kcal/100g, Tương kỵ, Xếp TĐ thông minh)"]
        FSRS["foodStorageRegulationService.js\n(Luật bảo quản Tươi/Lạnh/Khô & Tiêu hủy)"]
    end

    subgraph DB["Tầng CSDL MongoDB 7 (Replica Set ACID)"]
        Z3[("Zone 3: Classroom, Student,\nStudentAttendance, LeaveRequest")]
        Z5[("Zone 5: IngredientMaster, Dish, Menu,\nClassMealCancellation, MealServing,\nSupplier, Inventory, InventoryTx,\nFoodInspection, FoodSample, DayClosing")]
        Z4[("Zone 4: TuitionFee,\nPurchaseExpense, AccountingPeriod")]
        Z1[("Zone 1: Tenant, User, Notification")]
    end

    UI_Chef & UI_Nutri & UI_Attend & UI_Parent --> API_Client
    API_Client -->|"REST JSON"| AuthMW --> RoleMW --> TenantSvc
    TenantSvc --> NC & MCC & MSC & KSC & KRC & FC
    NC & MCC & MSC & KSC & KRC --> NS & MRS & PNSS & FSRS
    FC --> MRS
    NS & MRS & PNSS & FSRS --> Z3 & Z5 & Z4 & Z1
```

### 2.3. Sơ đồ Luồng Dữ liệu Nghiệp vụ Tổng thể (9 Khối Bảng trắng `KHOA`)

```mermaid
flowchart TD
    B1["1. Tài liệu DD Công bố\n(Bảng 100g Bộ Y tế & 01/VBHN)"] -->|"Định mức Kcal, P-L-G, Vi chất"| B2["2. Danh mục Món chuẩn &\nTrường Tự lập món"]
    B1 -->|"Khung kiểm tra lứa tuổi & tương kỵ"| B3["3. Lập Thực đơn Theo Tuần\n(Chung toàn trường / Tách lớp riêng)"]
    B2 -->|"Công thức gram/trẻ + Nhãn dị nguyên"| B3

    B4["4. Hệ thống Điểm danh & Báo cắt suất\n(Chốt sáng 08:30 · Đi muộn · Cắt suất <16:00)"] -->|"Sĩ số thực ăn từng bữa/lớp"| HUB["TRUNG TÂM BẾP BÁN TRÚ\n(Tính suất · Chế biến · Bàn giao · Chốt sổ)"]
    B5["5. Hồ sơ Học sinh Đặc biệt\n(Dị ứng · Ăn kiêng · Độ thô · Tự mang cơm)"] -->|"Tách Suất thường vs Khay thay thế"| HUB
    B3 -->|"Thực đơn ngày đã công bố"| HUB

    B3 -->|"Định lượng món x Dự kiến suất"| B6["6. Mua Nguyên liệu Theo Ngày / Trữ đông\n(Tự động trừ Tồn kho hiện có)"]
    B9["9. Quản lý Đối tác Nhà cung cấp\n(Kiểm soát hạn Giấy VSATTP & Nhóm hàng)"] -->|"Cung ứng lô thực phẩm đạt chuẩn"| B6
    B9 -->|"Truy xuất nguồn gốc lô"| B7["7. Quản lý Kho Đồ lạnh / Đồ khô\n(Tươi 0-4C · Đông -18C · Khô 180 ngày)"]

    B6 -->|"Nhánh Đồ tươi (thịt, cá, rau): Nấu ngay"| HUB
    B6 -->|"Nhánh Đồ trữ đông & Đồ khô (sữa, mì, gạo)"| B7
    B7 -->|"Xuất kho chế biến FEFO / Hoàn kho"| HUB

    HUB <-->|"Kiểm thực 3 bước & Niêm phong >=24h"| B8["8. Quản lý Mẫu thử\n(Sổ Mẫu số 5 - QĐ 1246/QĐ-BYT)"]
    B4 -->|"Tỷ trọng cắt suất hoàn phí (25%/50%/100%)"| FIN["Liên thông Kế toán Học phí\n(Khấu trừ kỳ sau, chống trừ trùng 1.0)"]
    B6 -->|"Chứng từ nghiệm thu thực phẩm"| FIN
```

---

## CHƯƠNG 3. MÔ HÌNH USE CASE TỔNG QUÁT & PHÂN RÃ USE CASE

### 3.1. Sơ đồ Use Case Tổng quát Phân hệ Bếp ăn & Dinh dưỡng

```mermaid
flowchart LR
    Chef(["Bếp trưởng / Phó bếp"])
    Prin(["Hiệu trưởng / Tổng phụ trách"])
    Teach(["Giáo viên Chủ nhiệm"])
    Acc(["Kế toán"])
    Par(["Phụ huynh"])

    subgraph Boundary["PHÂN HỆ BẾP ĂN BÁN TRÚ & DINH DƯỠNG (ZONE 5)"]
        UC01(["UC-01: Quản lý Nguyên liệu & Chuẩn DD công bố"])
        UC02(["UC-02: Tự lập Món ăn & Nhân bản món chuẩn"])
        UC03(["UC-03: Lập Thực đơn tuần Chung / Riêng từng lớp"])
        UC04(["UC-04: Phê duyệt / Trả sửa & Công bố Thực đơn"])
        UC05(["UC-05: Quản lý Hồ sơ Dị ứng - Ăn kiêng & Tách khay"])
        UC06(["UC-06: Chốt sĩ số Báo Bếp sáng 08:30 & Báo đi muộn"])
        UC07(["UC-07: Báo cắt suất trước 1 ngày (16:00) & Duyệt muộn"])
        UC08(["UC-08: Quản lý Đối tác Nhà cung cấp & Giấy VSATTP"])
        UC09(["UC-09: Dự trù & Mua nguyên liệu ngày (Đồ tươi / Trữ đông)"])
        UC10(["UC-10: Nhập / Xuất kho Đồ lạnh - Đồ khô theo FEFO"])
        UC11(["UC-11: Kiểm kê kho & Lập biên bản tiêu hủy ATTP"])
        UC12(["UC-12: Kiểm thực 3 bước & Lưu mẫu thức ăn 24h"])
        UC13(["UC-13: Nấu - Giao - Nhận suất ăn & Chốt sổ cuối ngày"])
    end

    Chef --> UC01 & UC02 & UC03 & UC08 & UC09 & UC10 & UC11 & UC12 & UC13
    Chef -->|"Duyệt cắt suất muộn"| UC07
    Prin --> UC04 & UC07 & UC11
    Teach --> UC05 & UC06 & UC07
    Teach -->|"Xác nhận lớp nhận suất"| UC13
    Acc -->|"Đối soát chi phí & hoàn tiền ăn"| UC07 & UC09
    Par -->|"Xem thực đơn, lịch cắt suất"| UC04 & UC07
```

### 3.2. Phân rã Use Case theo 6 Gói Nghiệp vụ (Use Case Decomposition)

#### Gói 1 & Gói 2: Chuẩn Dinh dưỡng, Tự lập Món ăn & Thực đơn Tuần (`UC-01` → `UC-04`)
```mermaid
flowchart LR
    Chef(["Bếp trưởng"])
    Prin(["Hiệu trưởng / TPT"])

    UC01(["UC-01: Quản lý Nguyên liệu & Chuẩn DD"])
    UC01_1(["UC-01.1: Tra cứu 8 văn bản pháp quy & Bảng 100g"])
    UC01_2(["UC-01.2: Khai báo nguyên liệu riêng & phân loại bảo quản"])

    UC02(["UC-02: Tự lập Món ăn"])
    UC02_1(["UC-02.1: Nhân bản món từ Kho chuẩn Quốc gia"])
    UC02_2(["UC-02.2: Tự động tính Kcal, P-L-G, thải bỏ & dị nguyên"])
    UC02_3(["UC-02.3: Kiểm tra độ thô & quy tắc tương kỵ thực phẩm"])

    UC03(["UC-03: Lập Thực đơn Tuần"])
    UC03_1(["UC-03.1: Xếp tự động 5 ngày theo Tồn kho FEFO / Tối ưu DD"])
    UC03_2(["UC-03.2: Áp dụng Chung toàn trường / Khối lớp"])
    UC03_3(["UC-03.3: Tách nhánh Thực đơn riêng cho 1 lớp"])
    UC03_4(["UC-03.4: Gán món thay thế khay riêng cho trẻ dị ứng"])

    UC04(["UC-04: Phê duyệt & Công bố Thực đơn"])
    UC04_1(["UC-04.1: Trình duyệt kiểm tra đủ 5 ngày Thứ 2 - Thứ 6"])
    UC04_2(["UC-04.2: Phê duyệt đồng loạt & Bắn thông báo Bếp-GV-PH"])
    UC04_3(["UC-04.3: Trả về yêu cầu chỉnh sửa kèm lý do"])

    Chef --> UC01 & UC02 & UC03
    Prin --> UC04
    UC01 --> UC01_1 & UC01_2
    UC02 --> UC02_1
    UC02 -.->|"include"| UC02_2 & UC02_3
    UC03 --> UC03_1 & UC03_2
    UC03 -.->|"extend"| UC03_3
    UC03 -.->|"include"| UC03_4
    UC04 --> UC04_1 & UC04_2 & UC04_3
```

#### Gói 3: Hồ sơ Dị ứng, Báo Bếp Sáng, Cắt Suất Trước 1 Ngày & Giao Nhận (`UC-05` → `UC-07`, `UC-13`)
```mermaid
flowchart LR
    Teach(["Giáo viên CN"])
    Chef(["Bếp trưởng"])
    Prin(["Hiệu trưởng"])
    Acc(["Kế toán"])

    UC05(["UC-05: Hồ sơ Dị ứng - Ăn kiêng & Tách khay"])
    UC05_1(["UC-05.1: Khai báo Dị nguyên, Ăn kiêng, Độ thô, Tự mang cơm"])
    UC05_2(["UC-05.2: Đối chiếu thực đơn ngày để tách Suất thường + Khay riêng"])

    UC06(["UC-06: Chốt sĩ số Báo Bếp sáng (08:30)"])
    UC06_1(["UC-06.1: Đồng bộ Điểm danh sáng + Đơn xin nghỉ phép"])
    UC06_2(["UC-06.2: Tự động khóa tạm lúc 08:30 nếu lớp chưa bấm chốt"])
    UC06_3(["UC-06.3: Phát hiện & báo bổ sung +N trẻ đi muộn sau giờ chốt"])

    UC07(["UC-07: Báo cắt suất trước 1 ngày (16:00)"])
    UC07_1(["UC-07.1: Cắt theo bữa (Sáng/Trưa/Xế/Cả ngày) cho Cả lớp hoặc Từng bé"])
    UC07_2(["UC-07.2: Phê duyệt ngoại lệ phiếu gửi muộn sau 16:00"])
    UC07_3(["UC-07.3: Khấu trừ tiền ăn kỳ sau (chặn trần 1.0 ngày chống trừ trùng)"])

    UC13(["UC-13: Giao nhận suất ăn & Chốt sổ cuối ngày"])
    UC13_1(["UC-13.1: Bếp ghi nhận Số suất nấu -> Số suất giao lớp"])
    UC13_2(["UC-13.2: Giáo viên lớp xác nhận đã nhận đủ suất"])
    UC13_3(["UC-13.3: Bếp trưởng chốt sổ đối chiếu cuối ngày"])

    Teach --> UC05 & UC06 & UC07 & UC13_2
    Chef --> UC05_2 & UC07_2 & UC13_1 & UC13_3
    Prin --> UC07_2
    Acc --> UC07_3
    UC05 --> UC05_1
    UC05 -.->|"include"| UC05_2
    UC06 -.->|"include"| UC06_1
    UC06 -.->|"extend"| UC06_2 & UC06_3
    UC07 --> UC07_1
    UC07 -.->|"extend"| UC07_2
    UC07 -.->|"include"| UC07_3
    UC13 --> UC13_1 & UC13_2 & UC13_3
```

#### Gói 4, Gói 5 & Gói 6: Đối tác NCC, Mua Nguyên liệu Ngày, Kho Lạnh/Khô & Mẫu thử 24h (`UC-08` → `UC-12`)
```mermaid
flowchart LR
    Chef(["Bếp trưởng"])
    Prin(["Hiệu trưởng"])
    Acc(["Kế toán"])

    UC08(["UC-08: Quản lý Đối tác Nhà cung cấp"])
    UC08_1(["UC-08.1: Hồ sơ pháp lý, nhóm hàng & đánh giá tín nhiệm NCC"])
    UC08_2(["UC-08.2: Kiểm tra hạn Giấy chứng nhận VSATTP (chặn NCC hết hạn)"])

    UC09(["UC-09: Mua nguyên liệu theo ngày & Trữ đông"])
    UC09_1(["UC-09.1: Tính nhu cầu = Thực đơn x Suất từng bữa - Tồn kho"])
    UC09_2(["UC-09.2: Tách phiếu Đồ tươi nấu ngay vs Đồ trữ đông / Đồ khô"])
    UC09_3(["UC-09.3: Nghiệm thu nhận hàng 1 chạm vào Bếp hoặc Kho"])

    UC10(["UC-10: Quản lý Kho Đồ lạnh / Đồ khô"])
    UC10_1(["UC-10.1: Áp hạn lưu trữ tự động theo nhóm Tươi / Mát / Đông / Khô"])
    UC10_2(["UC-10.2: Xuất kho chế biến tự động theo lô cận hạn trước (FEFO)"])
    UC10_3(["UC-10.3: Hoàn trả nguyên liệu chưa qua sơ chế về đúng lô gốc"])

    UC11(["UC-11: Kiểm kê & Tiêu hủy thực phẩm"])
    UC11_1(["UC-11.1: Kiểm kê chênh lệch tồn kho thực tế"])
    UC11_2(["UC-11.2: Lập biên bản tiêu hủy lô quá hạn có người chứng kiến"])

    UC12(["UC-12: Kiểm thực 3 bước & Lưu mẫu 24h"])
    UC12_1(["UC-12.1: Kiểm thực Bước 1 (Nguyên liệu) -> Bước 2 (Chế biến) -> Bước 3 (Chia ăn)"])
    UC12_2(["UC-12.2: Niêm phong hộp mẫu 2-8C (>=100g đặc / >=150ml lỏng)"])
    UC12_3(["UC-12.3: Hủy mẫu an toàn sau >=24h hoặc gửi xét nghiệm sự cố"])

    Chef --> UC08 & UC09 & UC10 & UC11 & UC12
    Prin --> UC09 & UC11
    Acc --> UC09_3
    UC08 --> UC08_1
    UC08 -.->|"include"| UC08_2
    UC09 -.->|"include"| UC09_1 & UC09_2 & UC08_2
    UC09 --> UC09_3
    UC10 --> UC10_1 & UC10_2 & UC10_3
    UC11 --> UC11_1 & UC11_2
    UC12 --> UC12_1 & UC12_2 & UC12_3
```

---

## CHƯƠNG 4. ĐẶC TẢ CHI TIẾT CHỨC NĂNG THEO CHUẨN FORM-BASE (13 USE CASES)

### 4.1. Đặc tả `UC-01`: Quản lý Nguyên liệu gốc & Tài liệu Dinh dưỡng Công bố
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-01` — Quản lý Nguyên liệu gốc & Tra cứu Tài liệu Dinh dưỡng Công bố |
| **Tác nhân (Actors)** | **Chính:** Bếp trưởng (`chef`), Quản trị trường (`admin`). **Phụ:** Hiệu trưởng (`principal`), Giáo viên (`teacher`), Phụ huynh (`parent` — chỉ tra cứu căn cứ pháp lý). |
| **Mô tả** | Cung cấp thư viện nguyên liệu chuẩn 100g theo Bảng TPTP Việt Nam (Bộ Y tế) và cho phép trường khai báo nguyên liệu riêng kèm quy chuẩn bảo quản Đồ tươi / Đồ mát / Trữ đông / Đồ khô. |
| **Tiền điều kiện** | Người dùng đã đăng nhập hợp lệ; hệ thống đã tự động nạp (`seed`) kho nguyên liệu chuẩn quốc gia (`isSystemStandard = true`, `tenantId = null`). |
| **Hậu điều kiện** | Nguyên liệu mới được lưu cách ly theo `tenantId` của trường, tự động gắn chính sách bảo quản (`storageType`, `maxStorageDays`, `recommendedTemp`) để phục vụ tính Kcal món ăn và nhập kho. |
| **Đặc tả Form Đầu vào** | • `name` *(String, bắt buộc, 2–120 ký tự)*: Tên nguyên liệu (VD: *Thịt thăn lợn sạch*, *Sữa tươi thanh trùng*).<br/>• `unit` *(Enum, bắt buộc)*: `kg`, `g`, `l`, `ml`, `piece`, `box`, `can`, `pack`, `bottle`.<br/>• `caloriesPer100g`, `proteinPer100g`, `fatPer100g`, `carbsPer100g` *(Number ≥ 0)*: Thành phần dinh dưỡng trên 100g ăn được.<br/>• `refusePct` *(Number, `0–90%`, mặc định `0`)*: Tỷ lệ thải bỏ khi sơ chế (vỏ, xương, gốc già).<br/>• `allergens` *(Array Enum)*: Danh sách dị nguyên có trong nguyên liệu (`milk`, `egg`, `crustacean`, `fish`, `peanut`, `soy`, `gluten`, `sesame`, `tree_nut`, `mollusc`).<br/>• `storageType` *(Enum)*: `fresh` (Đồ tươi trong ngày), `chilled` (Đồ mát `0–8°C`), `frozen` (Trữ đông `-18°C`), `dry` (Đồ khô).<br/>• `minStockAlert` *(Number ≥ 0)*: Ngưỡng tồn kho tối thiểu cảnh báo mua thêm.<br/>• `standardPrice` *(Number ≥ 0, VND)*: Đơn giá tham chiếu dự trù đi chợ. |
| **Luồng sự kiện chính** | 1. Bếp trưởng mở màn hình **Kho / Danh mục Món ăn** → chọn **Quản lý Nguyên liệu**.<br/>2. Hệ thống hiển thị danh sách nguyên liệu chuẩn Bộ Y tế (`★`) và nguyên liệu riêng của trường.<br/>3. Bếp trưởng nhập thông tin trên Form Thêm nguyên liệu; hệ thống tự động suy luận gợi ý `storageType` và `maxStorageDays` từ tên nguyên liệu.<br/>4. Bếp trưởng bấm **Lưu** → Hệ thống kiểm tra trùng mã/tên trong phạm vi `tenantId` và lưu bản ghi `IngredientMaster`. |
| **Luồng rẽ nhánh** | • **4a. Tra cứu 8 Văn bản Pháp quy**: Người dùng bấm nút **"⚖️ Căn cứ Pháp lý"** → Hệ thống mở hộp thoại đối chiếu định mức Kcal, tỷ lệ P-L-G theo độ tuổi và quy định lưu mẫu QĐ 1246/QĐ-BYT. |
| **Luồng ngoại lệ** | • **E1 (`403`)**: Trường cố tình sửa/xóa nguyên liệu thuộc Kho chuẩn Quốc gia (`isSystemStandard = true`) → Hệ thống từ chối để bảo vệ dữ liệu gốc.<br/>• **E2 (`409`)**: Nguyên liệu đang được gắn trong công thức món ăn hoặc còn lô tồn kho `quantity > 0` khi bấm Xóa → Chuyển sang trạng thái ngừng sử dụng (`inactive`) thay vì xóa cứng. |
| **Quy tắc nghiệp vụ** | • Khối lượng mua chợ thực tế cho 100g ăn được: `grossGram = netGram / (1 - refusePct / 100)`. |
| **API & Phân quyền** | `GET /api/nutrition/legal-standards`, `GET|POST|PUT|DELETE /api/nutrition/ingredients` (`admin`, `chef` ghi; các vai trò nội bộ đọc). |

---

### 4.2. Đặc tả `UC-02`: Tự lập Món ăn riêng của Trường & Nhân bản Món chuẩn
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-02` — Tự lập Món ăn riêng của Trường & Nhân bản từ Kho Món chuẩn |
| **Tác nhân (Actors)** | **Chính:** Bếp trưởng (`chef`), Quản trị trường (`admin`). |
| **Mô tả** | Cho phép Bếp tự xây dựng công thức món ăn riêng (hoặc nhân bản 1 chạm từ 220+ món chuẩn Hoa Nắng để gia giảm định lượng riêng), tự động cộng dinh dưỡng và phát hiện dị nguyên từ thành phần nguyên liệu. |
| **Tiền điều kiện** | Đã có danh mục `IngredientMaster` hoạt động. |
| **Hậu điều kiện** | Bản ghi `Dish` được tạo/cập nhật trong phạm vi trường (`tenantId`, `isSystemTemplate = false`), sẵn sàng đưa vào Thực đơn tuần và tính dự trù nguyên liệu đi chợ. |
| **Đặc tả Form Đầu vào** | • `name` *(String, bắt buộc)*: Tên món ăn (VD: *Cháo cá hồi bí đỏ*, *Thịt gà kho nấm hương*).<br/>• `category` *(Enum, bắt buộc)*: `main_course` (Món mặn chính), `stir_fry` (Rau/xào), `soup` (Canh/súp), `snack` (Bữa phụ), `dessert` (Tráng miệng), `beverage` (Đồ uống/sữa), `side_dish`.<br/>• `ageGroup` *(Array Enum)*: `6-12m`, `1-2`, `2-3`, `3-4`, `4-5`, `5-6`, `all`.<br/>• `servingTextureLevel` *(Enum)*: `regular` (Cơm thường), `soft_rice` (Cơm nát/mềm), `porridge_pureed` (Cháo/xay nhuyễn).<br/>• `nutritionSourceMode` *(Enum)*: `auto_from_ingredients` (Tự cộng từ nguyên liệu 100g — mặc định) hoặc `manual` (Nhập tay Kcal, P, L, G).<br/>• `ingredients[]` *(Danh sách dòng định lượng cho **1 suất trẻ**)*: `{ ingredientId, quantity (> 0), unit }`.<br/>• `allergens[]` *(Array Enum)*: Tự động hợp nhất từ `ingredients` + các dị nguyên Bếp tích chọn bổ sung.<br/>• `isAllergyAlternative` *(Boolean)*: Đánh dấu món an toàn dùng làm khay thay thế dị ứng. |
| **Luồng sự kiện chính** | 1. Bếp trưởng mở Tab **Danh mục Món ăn** → bấm **Thêm món riêng của trường** (hoặc bấm **Nhân bản & Tùy chỉnh** trên một món chuẩn `★`).<br/>2. Chọn từng nguyên liệu và nhập lượng dùng cho **1 trẻ** (VD: Gạo tẻ `35g`, Cá hồi phi lê `30g`, Bí đỏ `25g`, Dầu ô-liu `5ml`).<br/>3. Ngay khi nhập, giao diện tính tức thời tổng `servingSizeGram`, `calories`, `protein`, `fat`, `carbs`, vi chất và tự động bật sáng thẻ dị nguyên tương ứng (VD: `Cá`).<br/>4. Bấm **Lưu món ăn** → Server tính toán đối chứng lại từ DB `IngredientMaster` (chống sai lệch dữ liệu từ trình duyệt) và lưu `Dish`. |
| **Luồng ngoại lệ** | • **E1 (`422`)**: Chọn trùng 1 nguyên liệu 2 dòng trong cùng món ăn hoặc số lượng `≤ 0` → Báo lỗi tiếng Việt rõ ràng ngay trên dòng nguyên liệu.<br/>• **E2 (`403`)**: Sửa trực tiếp món chuẩn hệ thống (`isSystemTemplate = true`) → Hệ thống hướng dẫn dùng chức năng Nhân bản sang món riêng của trường. |
| **Quy tắc nghiệp vụ** | • Hàm lượng dinh dưỡng của món luôn lưu theo **đơn vị 1 khẩu phần của 1 học sinh**, giúp nhân chính xác với số suất biến động hằng ngày của từng lớp. |
| **API & Phân quyền** | `GET /api/nutrition/dishes`, `POST /api/nutrition/dishes`, `POST /api/nutrition/dishes/:id/clone-to-school`, `PUT|DELETE /api/nutrition/dishes/:id` (`admin`, `chef`). |

---

### 4.3. Đặc tả `UC-03`: Lập Thực đơn Tuần (Xếp Tự động, Dùng Chung & Tách Riêng Lớp)
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-03` — Lập Thực đơn Tuần (Xếp Tự động Thông minh, Dùng Chung Toàn Trường & Tách Nhánh Lớp Riêng) |
| **Tác nhân (Actors)** | **Chính:** Bếp trưởng / Phó bếp (`chef`), Quản trị trường (`admin`). |
| **Mô tả** | Xây dựng thực đơn 5 ngày (`Thứ Hai → Thứ Sáu`) trước 1 tuần. Hỗ trợ áp dụng chung toàn trường / theo khối (Nhà trẻ vs Mẫu giáo) có kèm phương án khay ăn riêng cho trẻ dị ứng, hoặc tách nhánh thực đơn riêng cho 1 lớp cụ thể. |
| **Tiền điều kiện** | Trường có ít nhất 1 lớp học `active` và danh mục món ăn `active`. |
| **Hậu điều kiện** | Tạo/cập nhật các bản ghi `Menu` ở trạng thái `draft` (hoặc `pending_approval` nếu chọn gửi duyệt ngay):<br/>• Nếu lập **Thực đơn Chung**: Gán cùng `sharedGroupKey = "SHARED:<schoolYear>:W<week>:<scope>"`.<br/>• Nếu **Tách riêng 1 lớp**: Gán `menuScope = 'single_class'`, `sharedGroupKey = null` để độc lập hoàn toàn với các lớp còn lại. |
| **Đặc tả Form Đầu vào** | • `startDate` *(YYYY-MM-DD, bắt buộc là ngày Thứ Hai)*: Tuần áp dụng.<br/>• `mealScheduleMode` *(Enum)*: `full_boarding_breakfast` (Bán trú cả ngày gồm Sáng + Phụ sáng + Trưa + Xế) hoặc `standard_moet` (Chuẩn công lập Bộ GD&ĐT gồm Trưa + Xế).<br/>• `menuScope` *(Enum)*: `school_wide` (Chung toàn trường), `preschool_group` (Khối Mẫu giáo), `nursery_group` (Khối Nhà trẻ), `single_class` (Tách riêng 1 lớp).<br/>• `campus` *(String, tùy chọn)*: Lọc áp dụng theo Phân hiệu.<br/>• `days[5]` *(Thứ Hai → Thứ Sáu)*: Danh sách `dishId` cho `breakfast`, `morningSnack`, `lunch.{mainDishes, stirFryDishes, soupDishes, desserts}`, `afternoonSnack`.<br/>• `allergySubstitutions[]`: `{ allergen, replacementDishId, replacementDishName }` — Món thay thế khay riêng cho nhóm dị nguyên phát hiện trong trường. |
| **Luồng sự kiện chính** | 1. Bếp trưởng mở **Lập thực đơn tuần mới** → Chọn Tuần tới, Khung bữa và Phạm vi lớp.<br/>2. Chọn 1 trong 3 cách khởi tạo: **(a)** Bấm **🎲 Xếp tự động 5 ngày** (chọn *Ưu tiên Tồn kho FEFO* hoặc *Tối ưu Dinh dưỡng*); **(b)** Áp dụng 1 trong 12 Bộ mẫu chuẩn; **(c)** Tự chọn món từng bữa.<br/>3. Hệ thống kiểm tra tức thời: Biểu đồ cân đối Kcal & P-L-G, cảnh báo cặp thực phẩm tương kỵ / nguy cơ hóc nghẹn theo tuổi, và liệt kê toàn bộ trẻ dị ứng trong phạm vi lớp để Bếp chọn **Món thay thế khay riêng**.<br/>4. Bếp trưởng bấm **Lưu bản nháp** (cho phép lưu cả khi mới lên 1–2 ngày) hoặc **Lưu & Gửi trình duyệt ngay**. |
| **Luồng rẽ nhánh** | • **4a. Tách sửa riêng 1 lớp từ Thực đơn Chung**: Bếp chuyển chế độ xem sang **"Tra cứu riêng từng lớp"**, chọn Lớp Mầm 1 và sửa món → Hệ thống gửi `detachFromSharedGroup = true`, gỡ `sharedGroupKey = null` cho riêng Lớp Mầm 1 mà giữ nguyên bản chung của tất cả lớp khác. |
| **Luồng ngoại lệ** | • **E1 (`422 FOOD_INCOMPATIBILITY_CONFLICT`)**: Có cặp món kỵ nhau mức chặn cứng hoặc món nguy cơ hóc nghẹn ở lớp Nhũ nhi/Nhà trẻ → Chặn lưu và chỉ rõ ngày/món cần đổi.<br/>• **E2 (`409`)**: Thực đơn tuần của lớp đã ở trạng thái `published` (bất biến) → Không ghi đè; phải lưu trữ bản cũ nếu muốn lập lại. |
| **Quy tắc nghiệp vụ** | • Món nước/mềm đầu bữa trưa (*Bột, Cháo, Súp, Bún, Phở, Miến, Hủ tiếu, Bánh canh*) không bắt buộc phải kèm thêm món canh phụ khi kiểm tra hoàn tất ngày ăn. |
| **API & Phân quyền** | `POST /api/nutrition/menus/auto-generate`, `POST /api/nutrition/menus/bulk-create`, `PUT /api/nutrition/menus/:id` (`admin`, `chef`). |

---

### 4.4. Đặc tả `UC-04`: Phê duyệt, Trả sửa & Công bố Thực đơn Tuần
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-04` — Trình duyệt, Phê duyệt / Trả sửa & Công bố Thực đơn Tuần |
| **Tác nhân (Actors)** | **Trình duyệt:** `chef`, `admin`. **Phê duyệt / Trả sửa / Lưu trữ:** `principal`, `supervisor_teacher` (Tổng phụ trách), `admin`. **Nhận công bố:** `chef`, `teacher`, `parent`. |
| **Mô tả** | Kiểm soát chất lượng thực đơn trước khi áp dụng nấu thực tế và thông báo tự động xuống Bếp, Giáo viên chủ nhiệm từng lớp (kèm danh sách nhắc chia khay dị ứng) và Cổng Phụ huynh. |
| **Tiền điều kiện** | Thực đơn đang ở trạng thái `draft` (khi trình duyệt) hoặc `pending_approval` (khi phê duyệt / trả sửa). |
| **Hậu điều kiện** | Thực đơn chuyển sang `published` (bất biến), ghi vết `auditTrail` và phát thông báo đa kênh (`Notification`) tới Bếp, GV chủ nhiệm và Phụ huynh các lớp áp dụng. |
| **Đặc tả Form Đầu vào** | • `syncSharedGroup` *(Boolean)*: Duyệt đồng loạt toàn bộ các lớp cùng `sharedGroupKey` chỉ bằng 1 thao tác.<br/>• `note` / `reason` *(String, bắt buộc khi Trả sửa, tối đa 500 ký tự)*: Ghi chú phê duyệt hoặc lý do yêu cầu Bếp chỉnh sửa lại. |
| **Luồng sự kiện chính** | 1. Bếp trưởng hoàn thiện đủ 5 ngày (Thứ Hai – Thứ Sáu) → Bấm **Gửi trình duyệt** (`draft → pending_approval`). Hệ thống bắn thông báo cho Hiệu trưởng & Tổng phụ trách.<br/>2. Hiệu trưởng mở `/nutrition?tab=menus`, xem khẩu phần 5 ngày, biểu đồ P-L-G và bảng Khay ăn riêng dị ứng.<br/>3. Hiệu trưởng bấm **Phê duyệt & Công bố** (hoặc **Phê duyệt đồng loạt N lớp**).<br/>4. Hệ thống quét lại hồ sơ dị ứng mới nhất của học sinh, chuyển trạng thái `published` và gửi thông báo tự động (lớp nào có trẻ trùng món dị ứng sẽ nhận tiêu đề cảnh báo `⚠ LƯU Ý KHI CHIA SUẤT ĂN`). |
| **Luồng rẽ nhánh** | • **3a. Trả về chỉnh sửa**: Hiệu trưởng bấm **Trả chỉnh sửa**, nhập lý do → Thực đơn quay về `draft`, Bếp trưởng nhận thông báo kèm lý do để sửa và trình lại. |
| **Luồng ngoại lệ** | • **E1 (`422`)**: Thực đơn chưa đủ bữa bắt buộc từ Thứ Hai đến Thứ Sáu hoặc còn xung đột dị ứng chưa có phương án khay thay thế → Chặn trình duyệt/công bố.<br/>• **E2 (`403`)**: Người lập thực đơn tự bấm phê duyệt thực đơn do chính mình tạo (trừ vai trò `admin` quản trị) → Chặn vi phạm nguyên tắc phân tách nhiệm vụ (SoD). |
| **API & Phân quyền** | `POST /api/nutrition/menus/:id/submit`, `POST /api/nutrition/menus/:id/approve`, `POST /api/nutrition/menus/:id/return`, `POST /api/nutrition/menus/:id/archive`. |

---

### 4.5. Đặc tả `UC-05`: Hồ sơ Dị ứng – Ăn kiêng Học sinh & Thuật toán Tách Khay Thay thế
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-05` — Quản lý Hồ sơ Dị ứng / Ăn kiêng / Tự mang cơm & Tự động Tách Khay Thay thế theo Bữa |
| **Tác nhân (Actors)** | **Cập nhật hồ sơ:** `teacher`, `admin`, `principal`, `parent` (qua yêu cầu cập nhật). **Sử dụng kết quả chia khay:** `chef`, `teacher`. |
| **Mô tả** | Lưu trữ chi tiết cơ địa dị ứng, chế độ ăn kiêng tôn giáo/bệnh lý, độ thô thức ăn và hình thức ăn bán trú của từng trẻ; tự động tách số suất Bếp mỗi lớp thành **Suất thường + Khay thay thế riêng + Suất loại trừ**. |
| **Tiền điều kiện** | Học sinh có trạng thái `enrolled` trong lớp học đang hoạt động. |
| **Hậu điều kiện** | Hồ sơ ăn uống của học sinh được chuẩn hóa và phản ánh tức thời lên kế hoạch chia suất hằng ngày (`calculateDailyServingPlan`) của Bếp và thanh Báo Bếp của Giáo viên. |
| **Đặc tả Form Đầu vào** | • `mealProvisionMode` *(Enum)*: `school_kitchen` (*Ăn suất Bếp nhà trường — mặc định*) hoặc `bring_own_meal` (*Bé tự mang đồ ăn gia đình — tự động cắt suất Bếp*).<br/>• `allergies[]`: `{ allergen (10 mã chuẩn hoặc 'other'), severity ('mild'|'moderate'|'severe'|'anaphylaxis'), note }`.<br/>• `dietaryRestrictions[]` *(Multi-Enum)*: `vegetarian`, `vegetarian_lunar`, `no_pork`, `no_beef`, `no_seafood`, `no_allium`, `low_sugar_no_spicy`, `g6pd_deficiency`.<br/>• `foodTexture` *(Enum)*: `regular` (Cơm thường), `soft_rice` (Cơm nát/hầm mềm), `porridge_pureed` (Cháo/đồ xay nhuyễn).<br/>• `dietaryNote` *(String, ≤ 500 ký tự)*: Hướng dẫn riêng cho Bếp & Cô chia ăn. |
| **Luồng sự kiện chính** | 1. Giáo viên / Admin cập nhật mục **Dị ứng, Chế độ ăn & Suất Bếp** trên hồ sơ học sinh (`StudentForm.jsx`).<br/>2. Khi Bếp hoặc Giáo viên mở kế hoạch suất ăn ngày `D`, hệ thống đối chiếu danh sách trẻ **đang có mặt (`present` / `late`)** với thực đơn `published` của từng bữa ngày `D`:<br/>   • Nếu trẻ thuộc diện `bring_own_meal` → Đưa vào nhóm **Loại trừ suất Bếp** (ghi chú nhắc Cô hâm nóng hộp cơm gia đình).<br/>   • Nếu trẻ có dị ứng/ăn kiêng/độ thô **nhưng thực đơn ngày `D` KHÔNG chạm món kích ứng** → Trẻ ăn **Suất thường** như cả lớp.<br/>   • Nếu thực đơn bữa đó **CÓ món chạm dị nguyên / quy tắc kiêng / độ thô** → Tự động tách trẻ sang **1 Khay thay thế riêng**, chỉ rõ tên bé, tên lớp, món cần loại bỏ và món thay thế. |
| **Quy tắc nghiệp vụ** | • **Bất biến chia suất bắt buộc**: Với mọi lớp và mọi bữa ăn, `standardServingsCount + allergyTraysCount === recommendedServings` (tổng suất Bếp nấu cho lớp).<br/>• Hỗ trợ tự động nhận diện cả dữ liệu lịch sử nhập tự do trong ghi chú (VD: *"kiêng thịt bò"*, *"ăn cháo xay"*, *"G6PD"*) để không bỏ sót cảnh báo an toàn tính mạng trẻ. |
| **API & Phân quyền** | `PUT /api/students/:id`, `GET /api/nutrition/allergies-overview`, `GET /api/nutrition/classrooms/:id/dietary-alerts`, `GET /api/nutrition/servings/daily`. |

---

### 4.6. Đặc tả `UC-06`: Điểm danh Sáng Liên thông Báo Bếp (`08:30`) & Bổ sung Trẻ Đi muộn
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-06` — Chốt Sĩ số Báo Bếp Buổi sáng (`08:30`) & Cảnh báo Cộng suất Trẻ đi muộn |
| **Tác nhân (Actors)** | **Chính:** Giáo viên chủ nhiệm (`teacher`), Ban Giám hiệu (`principal`, `admin`). **Nhận số liệu:** Bếp trưởng (`chef`). |
| **Mô tả** | Kết nối trực tiếp bảng Điểm danh lớp với Bếp bán trú để Bếp biết chính xác từng lớp hôm nay nấu bao nhiêu suất thường, bao nhiêu khay riêng và phát hiện ngay trẻ đến lớp muộn sau giờ chốt. |
| **Tiền điều kiện** | Ngày thực hiện là ngày học hiện tại (`dateKey === today`); lớp chưa được Bếp giao suất (`deliveredAt == null`) và ngày Bếp chưa khóa sổ (`KitchenDayClosing` chưa tồn tại). |
| **Hậu điều kiện** | Bản ghi `MealServing` của lớp lưu dấu mốc `teacherReportedAt`, số suất thường, số khay dị ứng, số suất loại trừ và bắn thông báo chuông xuống Bếp trưởng. |
| **Đặc tả Form Đầu vào** | • `classroomId` *(ObjectId trên URL)*: Lớp học chốt báo Bếp.<br/>• `date` *(YYYY-MM-DD)*: Ngày hiện tại.<br/>• `note` *(String, tùy chọn, ≤ 500 ký tự)*: Ghi chú nhanh gửi Bếp trưởng. |
| **Luồng sự kiện chính** | 1. Buổi sáng (`07:00 – 08:30`), Giáo viên điểm danh trẻ đến lớp trên bảng Kanban 3 cột (`AttendanceDetail.jsx`). Thanh `ClassKitchenReportBar` nhảy số trực tiếp theo từng cú chạm điểm danh.<br/>2. Điểm danh xong, Giáo viên bấm nút **"📤 Chốt sĩ số báo Bếp sáng nay"**.<br/>3. Hệ thống lưu mốc chốt vào `MealServing` (`action: 'teacher_reported'`) và báo chuông cho Bếp trưởng: *"Lớp Mầm 1 đã chốt X suất thường + Y khay dị ứng"*. |
| **Luồng rẽ nhánh** | • **2a. Qua `08:30` mà Cô chưa bấm chốt**: Hệ thống tự chuyển trạng thái lớp sang `auto_locked_0830` để Bếp chủ động lấy theo số trẻ đã điểm danh có mặt hiện tại.<br/>• **3a. Có trẻ đến muộn sau khi Cô đã bấm chốt**: Khi trẻ được tích `late` / `present` có `checkInTime > teacherReportedAt`, hệ thống tự bật huy hiệu cam **`🔔 +N bé đi muộn bổ sung`** kèm tên bé trên cả màn hình Cô giáo và Bảng Bếp; Cô bấm 1 chạm để cập nhật lại mốc chốt mới. |
| **Luồng ngoại lệ** | • **E1 (`403`)**: Giáo viên chốt hộ lớp mình không phụ trách.<br/>• **E2 (`409`)**: Bấm chốt cho ngày quá khứ/tương lai, hoặc sau khi Bếp đã bàn giao suất ăn xuống lớp / đã khóa sổ Bếp cuối ngày. |
| **API & Phân quyền** | `POST /api/nutrition/servings/operations/:classroomId/report-morning` (`teacher`, `principal`, `admin`). |

---

### 4.7. Đặc tả `UC-07`: Báo Cắt Suất Trước 1 Ngày (`16:00`), Duyệt Ngoại lệ & Hoàn Tiền ăn
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-07` — Cô giáo Báo Cắt Suất Trước 1 Ngày (`16:00`), Duyệt Ngoại lệ & Đối soát Tiền ăn Kỳ sau |
| **Tác nhân (Actors)** | **Tạo / Hủy phiếu:** `teacher`, `principal`, `chef`, `admin`. **Duyệt ngoại lệ muộn (>16:00):** `principal`, `chef`, `admin`. **Đối soát học phí:** `accountant`. |
| **Mô tả** | Cho phép Cô giáo chủ nhiệm báo cắt một số bữa hoặc cả ngày ăn cho cả lớp / nhóm học sinh vào những dịp Liên hoan lớp, Sinh nhật tháng, Dã ngoại để Bếp không nấu thừa thực phẩm và Kế toán đối soát tiền ăn minh bạch. |
| **Tiền điều kiện** | Lớp học đang hoạt động; `targetDateKey` chưa khóa kỳ kế toán (`AccountingPeriod` `open`) và không phải là ngày trong quá khứ. |
| **Hậu điều kiện** | Phiếu `ClassMealCancellation` khi `approved` sẽ tự động trừ số suất bữa tương ứng khỏi kế hoạch nấu & dự trù đi chợ của Bếp, gắn nhãn `🎉 Cắt suất Bếp` lên Thực đơn Phụ huynh, và tích lũy hệ số hoàn tiền ăn cho kỳ thu học phí kế tiếp (nếu chọn `refund_to_parent`). |
| **Đặc tả Form Đầu vào** | • `classroomId` *(ObjectId, bắt buộc)*: Lớp báo cắt suất.<br/>• `targetDateKey` *(YYYY-MM-DD, bắt buộc)*: Ngày diễn ra (Giáo viên bắt buộc chọn `≥ ngày mai`; BGH/Bếp được xử lý khẩn trong ngày nếu chưa giao suất).<br/>• `cancelledMeals[]` *(Multi-Enum, ≥ 1 bữa)*: `breakfast` (25%), `morningSnack` (0%), `lunch` (50%), `afternoonSnack` (25%).<br/>• `scope` *(Enum)*: `entire_class` (Cả lớp) hoặc `selected_students` (Chọn từng học sinh cụ thể).<br/>• `studentIds[]` *(Array ObjectId)*: Bắt buộc khi `scope = 'selected_students'`.<br/>• `eventType` *(Enum)*: `class_party`, `birthday_event`, `field_trip`, `school_event`, `other`.<br/>• `title` *(String, bắt buộc, ≤ 160 ký tự)*: Tiêu đề hiển thị cho Bếp & Phụ huynh.<br/>• `billingPolicy` *(Enum)*: `convert_to_party_fund` (*Đổi định mức tiền ăn sang quỹ liên hoan lớp — hoàn 0đ*) hoặc `refund_to_parent` (*Khấu trừ tiền ăn cho Phụ huynh vào kỳ thu sau*). |
| **Luồng sự kiện chính** | 1. Cô giáo bấm **"🎉 Báo cắt suất ngày tới (Liên hoan)"**, chọn ngày, bữa cắt, phạm vi (Cả lớp / Từng bé) và phương án đối soát tiền ăn.<br/>2. Hệ thống kiểm tra mốc khóa sổ **`16:00` (GMT+7) ngày hôm trước** (`targetDateKey - 1`):<br/>   • **Gửi trước `16:00` hôm trước**: Phiếu đạt trạng thái `approved` ngay lập tức → Gửi thông báo xuống Bếp trưởng, Kế toán (nếu hoàn phí) và Phụ huynh các bé liên quan.<br/>   • **Gửi sau `16:00` hôm trước**: Phiếu chuyển sang `pending_approval` → Bắn thông báo cho Hiệu trưởng (`/nutrition?tab=menus`) và Bếp trưởng (`/kitchen`) kiểm tra đơn hàng tươi sống để bấm **Duyệt cắt suất** hoặc **Từ chối**.<br/>3. Đầu tháng kế tiếp, khi Kế toán phát hành Hóa đơn học phí có bật khấu trừ tiền ăn kỳ trước (`deductPriorMeal = true`), hệ thống tự cộng tổng ngày ăn hoàn phí của từng trẻ và trừ thẳng vào hóa đơn kèm dòng diễn giải chi tiết. |
| **Luồng ngoại lệ** | • **E1 (`409`)**: Trùng phiếu cắt suất cùng bữa đang có hiệu lực của lớp/học sinh trong ngày đó.<br/>• **E2 (`422`)**: Giáo viên tự hủy phiếu `approved` khi đã qua `16:00` ngày hôm trước → Phải nhờ Bếp trưởng/BGH hủy để tránh Bếp đã nhập thực phẩm.<br/>• **E3 (`409`)**: Bấm phê duyệt `approved` cho một phiếu `pending_approval` đã trôi qua ngày áp dụng, hoặc hủy phiếu thuộc kỳ kế toán đã khóa sổ. |
| **Quy tắc nghiệp vụ** | • **Công thức tỷ trọng hoàn tiền ăn**: `weight = min(1.0, sum(breakfast: 0.25, lunch: 0.50, afternoonSnack: 0.25))` khi `billingPolicy = 'refund_to_parent'`, ngược lại `weight = 0`.<br/>• **Chống khấu trừ trùng tuyệt đối**: Nếu trong cùng ngày `D`, học sinh vừa nghỉ có phép (`absent_permission = 1.0`) vừa nằm trong lớp cắt suất hoàn phí (`0.5` hoặc `1.0`), tổng trọng số hoàn của bé trong ngày `D` bị chặn trần `min(1.0, prev + weight) = 1.0` ngày ăn (không bao giờ trừ lố thành `1.5` hay `2.0` ngày). Học sinh `bring_own_meal` không tính hoàn tiền suất bếp. |
| **API & Phân quyền** | `GET|POST /api/nutrition/meal-cancellations`, `PUT /api/nutrition/meal-cancellations/:id/review`, `DELETE /api/nutrition/meal-cancellations/:id`. |

---

### 4.8. Đặc tả `UC-08`: Quản lý Đối tác Nhà cung cấp Thực phẩm & Pháp lý VSATTP
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-08` — Quản lý Đối tác Nhà cung cấp Thực phẩm & Kiểm soát Hạn Giấy Chứng nhận VSATTP |
| **Tác nhân (Actors)** | **Chính:** Bếp trưởng (`chef`), Quản trị trường (`admin`). **Giám sát:** Hiệu trưởng (`principal`), Kế toán (`accountant`). |
| **Mô tả** | Quản lý hồ sơ đối tác cung ứng thực phẩm cho Bếp bán trú, phân nhóm mặt hàng thế mạnh và giám sát chặt chẽ thời hạn Giấy chứng nhận cơ sở đủ điều kiện ATTP để đảm bảo truy xuất nguồn gốc Bước 1. |
| **Tiền điều kiện** | Người dùng thuộc vai trò quản lý Bếp / Trường / Kế toán. |
| **Hậu điều kiện** | Hồ sơ `Supplier` được lưu cách ly theo `tenantId`, gắn trạng thái tuân thủ VSATTP để cho phép hoặc chặn khi lập đơn mua nguyên liệu và nhập kho. |
| **Đặc tả Form Đầu vào** | • `code` *(String, bắt buộc, viết hoa, duy nhất trong trường)*: Mã đối tác (VD: `NCC-ANVIET`).<br/>• `name` *(String, bắt buộc)*: Tên pháp nhân / hộ kinh doanh cung ứng.<br/>• `contactPerson`, `phone` *(bắt buộc)*, `email`, `address`, `taxCode`: Thông tin liên hệ đặt hàng & xuất hóa đơn.<br/>• `categories[]` *(Multi-Enum)*: `meat` (Thịt tươi/trữ đông), `seafood` (Thủy hải sản), `vegetable` (Rau củ), `fruit` (Trái cây), `dry_grain` (Gạo/mì/đồ khô), `dairy` (Sữa/chế phẩm sữa), `spice` (Gia vị), `equipment`.<br/>• `foodSafetyCert`: `{ certNumber (Số GCN ATTP/VietGAP), issuingAuthority (Cơ quan cấp), issuedDate, expiryDate (Ngày hết hạn), isValid }`.<br/>• `rating` *(Number `1–5`)* & `status` *(Enum: `active`, `suspended`, `inactive`)*. |
| **Luồng sự kiện chính** | 1. Bếp trưởng mở Tab **Đối tác Nhà cung cấp** trên phân hệ Dinh dưỡng.<br/>2. Hệ thống hiển thị danh sách NCC cùng thẻ trạng thái Giấy chứng nhận VSATTP: **Hợp lệ (Xanh)** · **Sắp hết hạn ≤ 30 ngày (Vàng)** · **Đã hết hạn / Đình chỉ (Đỏ)**.<br/>3. Bếp trưởng thêm mới hoặc cập nhật thông tin NCC và hạn Giấy chứng nhận VSATTP.<br/>4. Hệ thống lưu bản ghi `Supplier` và kích hoạt cảnh báo nếu giấy phép sắp/đã hết hạn. |
| **Luồng ngoại lệ** | • **E1 (`409`)**: Trùng mã `code` Nhà cung cấp trong cùng trường.<br/>• **E2 (Bảo toàn chứng từ khi Xóa)**: Khi bấm xóa một NCC đã từng có lô nhập kho `Inventory`, đơn đặt hàng `PurchaseOrder` hoặc phiếu giao nhận cổng `SupplierDelivery`, hệ thống **không xóa cứng** mà tự động chuyển sang `status = 'inactive'` (*Ngừng hợp tác*) để giữ nguyên lịch sử truy xuất nguồn gốc VSATTP. |
| **Quy tắc nghiệp vụ** | • Chỉ những Nhà cung cấp có `status = 'active'` và Giấy chứng nhận VSATTP chưa quá hạn (`!expiryDate || expiryDate >= today`) mới được phép chọn khi đặt mua thực phẩm mới hoặc nhập kho lô thực phẩm tươi/khô. |
| **API & Phân quyền** | `GET /api/nutrition/suppliers`, `POST|PUT|DELETE /api/nutrition/suppliers/:id` (`admin`, `chef` ghi; `principal`, `accountant` đọc). |

---

### 4.9. Đặc tả `UC-09`: Mua Nguyên liệu Theo Ngày & Trữ đông (Đồ tươi vs Đồ khô)
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-09` — Dự trù & Mua Nguyên liệu Theo Ngày / Trữ đông (Bóc tách Đồ tươi vào Bếp vs Đồ lạnh/Đồ khô vào Kho) |
| **Tác nhân (Actors)** | **Lập đơn & Nghiệm thu:** Bếp trưởng (`chef`), Quản trị trường (`admin`). **Phê duyệt ngân sách / Hạch toán:** Hiệu trưởng (`principal`), Kế toán (`accountant`). |
| **Mô tả** | Tự động tính toán nhu cầu nguyên liệu thực tế từ Thực đơn tuần đã công bố nhân với số suất từng bữa, đối trừ lượng tồn kho khả dụng còn hạn, sau đó tách thành **Phiếu đi chợ Đồ tươi trong ngày** và **Phiếu đặt mua Đồ trữ đông / Đồ khô** gắn với từng Đối tác NCC. |
| **Tiền điều kiện** | Đã có Thực đơn `published` cho ngày cần dự trù và danh sách `Supplier` hợp lệ. |
| **Hậu điều kiện** | Tạo phiếu đặt mua nguyên liệu (`KitchenRequest` / `PurchaseOrder`); khi nghiệm thu nhận hàng buổi sáng, tự động sinh lô `Inventory` + giao dịch `InventoryTransaction` (nhập thẳng vào ca Bếp với Đồ tươi nấu ngay hoặc lưu vào Kho Lạnh/Khô xuất FEFO) và chuyển chứng từ chi phí sang Kế toán. |
| **Đặc tả Form Đầu vào** | • `serviceDate` *(YYYY-MM-DD)*: Ngày phục vụ (thường lập vào chiều hôm trước cho ngày mai, hoặc đối chiếu sáng hôm nay).<br/>• `procurementChannel` *(Tự động phân nhóm theo `storageType` của nguyên liệu)*:<br/>   1. **Nhóm Đồ tươi trong ngày (`fresh`)**: *Thịt tươi, cá, tôm, đậu phụ, bún/phở tươi, rau ăn lá* → Mua theo ngày.<br/>   2. **Nhóm Trữ đông & Đồ khô (`frozen` / `chilled` / `dry`)**: *Thịt/cá cấp đông, sữa hộp, mì, gạo, gia vị, củ quả* → Mua nhập Kho Lạnh / Kho Khô.<br/>• `orderLines[]`: `{ ingredientId, requiredQty, inStockQty, orderQty, unit, unitPrice, supplierId, destination ('direct_kitchen_use' | 'warehouse_storage') }`. |
| **Luồng sự kiện chính** | 1. Chiều hôm trước (sau `16:00` khi đã khóa sổ báo cắt suất & đơn xin nghỉ phép), Bếp trưởng mở bảng **Dự trù & Mua nguyên liệu ngày mai**.<br/>2. Hệ thống tự tính cho từng bữa (`Sáng`, `Phụ sáng`, `Trưa`, `Xế`): `Lượng cần = Định lượng 1 trẻ (đã bù thải bỏ) × Số suất dự kiến của riêng bữa đó`, đối trừ `Tồn kho còn hạn >= ngày nấu`, hiển thị cột **Lượng thiếu cần mua**.<br/>3. Hệ thống tách sẵn 2 bảng: **🥩🥬 Đồ tươi đi chợ ngày** và **🧊🌾 Đồ trữ đông & Đồ khô**, tự gợi ý Đối tác NCC mặc định theo nhóm hàng.<br/>4. Bếp trưởng kiểm tra/chỉnh số lượng làm tròn (VD: đặt chẵn thùng sữa / bao gạo trữ kho), xuất phiếu đặt hàng gửi NCC.<br/>5. Sáng hôm sau khi NCC giao hàng tới: Bếp trưởng kiểm tra cảm quan Bước 1 và bấm **Nghiệm thu nhận hàng**:<br/>   • Dòng `destination = 'direct_kitchen_use'` (Đồ tươi dùng hết trong ngày): Hệ thống ghi nhận lô nhập kèm xuất thẳng vào ca chế biến ngày hôm đó.<br/>   • Dòng `destination = 'warehouse_storage'` (Đồ trữ đông / Đồ khô hoặc phần Đồ tươi dư chuyển cấp đông): Hệ thống nhập vào **Kho Đồ lạnh / Đồ khô** với hạn bảo quản chuẩn pháp lý. |
| **Luồng ngoại lệ** | • **E1 (`422`)**: Chọn Nhà cung cấp đã hết hạn Giấy chứng nhận VSATTP hoặc đang bị `suspended` → Chặn nghiệm thu để đảm bảo an toàn thực phẩm.<br/>• **E2**: Hàng giao thực tế kém chất lượng khi kiểm thực Bước 1 → Bếp bấm **Từ chối nhận lô**, ghi biên bản trả lại NCC và trừ điểm đánh giá `rating` của NCC. |
| **API & Phân quyền** | `GET /api/nutrition/servings/daily`, `POST /api/nutrition/requests`, `PUT /api/nutrition/requests/:id/approve`, `POST /api/nutrition/inventory/import`. |

---

### 4.10. Đặc tả `UC-10`: Quản lý Kho Đồ lạnh / Đồ khô & Xuất kho Chế biến FEFO
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-10` — Quản lý Kho Đồ lạnh / Đồ khô, Nhập lô theo Hạn Luật định, Xuất Chế biến FEFO & Hoàn kho |
| **Tác nhân (Actors)** | **Chính:** Bếp trưởng (`chef`), Quản trị trường (`admin`). **Phối hợp nhập kho:** Kế toán (`accountant`). |
| **Mô tả** | Quản lý vòng đời từng lô thực phẩm trong Kho Lạnh (tủ mát `0–4°C`, tủ đông `-18°C`) và Kho Khô (kệ cách sàn ≥ 15cm); tự động trừ kho từ lô sắp hết hạn trước (**FEFO**) khi xuất nấu và cho phép hoàn kho nguyên liệu chưa sơ chế. |
| **Tiền điều kiện** | Nguyên liệu và Nhà cung cấp đã khai báo hợp lệ. |
| **Hậu điều kiện** | Cập nhật số lượng tồn của các lô `Inventory` trong một giao dịch nguyên tử (`MongoDB Transaction`), ghi sổ cái `InventoryTransaction` kèm `lotAllocations[]` để truy xuất ngược từng gram nguyên liệu thuộc lô nào, của NCC nào. |
| **Đặc tả Form Đầu vào** | • **Form Nhập kho (`import`)**: `ingredientId`, `supplierId`, `quantity (> 0)`, `costPerUnit`, `batchNumber`, `storageMode` (`standard` hoặc `frozen_override` khi chuyển thịt/cá tươi sang trữ đông `-18°C`), `expiryDate`, `storageLocation`.<br/>• **Form Xuất kho (`export`)**: `ingredientId`, `quantity (> 0)`, `mealType` (`breakfast`|`morningSnack`|`lunch`|`afternoonSnack`), `reason`.<br/>• **Form Hoàn kho (`return`)**: `sourceExportTransactionId`, `inventoryId` (lô gốc), `quantity`, `rawAndSafe = true` (xác nhận nguyên liệu chưa qua sơ chế/rã đông). |
| **Luồng sự kiện chính** | 1. **Khi Nhập kho**: Hệ thống tự áp khung thời hạn bảo quản tối đa theo luật ATTP (Thịt/cá tươi `1 ngày`; Rau lá `2 ngày`; Củ quả `7 ngày`; Trứng `10 ngày`; Thịt/cá trữ đông `-18°C` tối đa `30–90 ngày`; Gạo/đồ khô `90–180 ngày`). Nếu nhập hạn vượt khung chuẩn, hệ thống tự cắt hoặc cảnh báo.<br/>2. **Khi Xuất kho nấu ăn**: Bếp trưởng chỉ cần chọn nguyên liệu và tổng lượng cần xuất → Thuật toán **FEFO** tự động lấy các lô `available` / `near_expiry` có `expiryDate >= hôm nay`, sắp xếp `expiryDate ASC` và trừ dần từng lô cho đến khi đủ số lượng.<br/>3. **Khi Hoàn trả đồ dư chưa sơ chế**: Cuối ca nấu, nếu còn hộp sữa nguyên / gạo / củ quả chưa sơ chế, Bếp bấm **Hoàn trả kho** từ đúng phiếu xuất trong ngày → Cộng trả lại vào đúng lô `Inventory` gốc (giữ nguyên hạn dùng cũ, không kéo dài hạn). |
| **Luồng ngoại lệ** | • **E1 (`422`)**: Xuất vượt tổng lượng tồn khả dụng còn hạn (dù trong kho vẫn còn lô nhưng lô đó đã `expired` quá hạn!) → Hệ thống chặn xuất lô quá hạn và báo thiếu tồn khả dụng.<br/>• **E2 (`409`)**: Hoàn trả số lượng lớn hơn số đã xuất của lô gốc hoặc chưa tích cam kết `rawAndSafe = true` → Từ chối hoàn kho. |
| **API & Phân quyền** | `GET /api/nutrition/inventory`, `GET /api/nutrition/inventory/alerts`, `POST /api/nutrition/inventory/import`, `POST /api/nutrition/inventory/export`, `POST /api/nutrition/inventory/:id/return`. |

---

### 4.11. Đặc tả `UC-11`: Kiểm kê Tồn kho & Biên bản Tiêu hủy Thực phẩm Quá hạn
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-11` — Kiểm kê Tồn kho Thực tế & Lập Biên bản Tiêu hủy Thực phẩm Quá hạn / Hư hỏng |
| **Tác nhân (Actors)** | **Thực hiện:** Bếp trưởng (`chef`), Quản trị trường (`admin`). **Chứng kiến / Giám sát:** Hiệu trưởng (`principal`), Y tế trường, Kế toán (`accountant`). |
| **Mô tả** | Đối chiếu số lượng thực đếm trong kho với sổ phần mềm và xử lý biệt trữ, lập biên bản tiêu hủy bắt buộc đối với các lô thực phẩm quá hạn dùng hoặc biến chất cảm quan theo Luật ATTP. |
| **Tiền điều kiện** | Lô hàng tồn tại trong `Inventory` và chưa bị hủy trước đó (`status != 'disposed'`). |
| **Hậu điều kiện** | Khi tiêu hủy: `lot.quantity = 0`, `lot.status = 'disposed'`, ghi nhận giao dịch `type = 'spoilage'`, lưu người chứng kiến, phương thức tiêu hủy và cho phép in **Biên bản tiêu hủy thực phẩm** có chữ ký 3 bên (Trưởng bếp – Người chứng kiến/Y tế – Hiệu trưởng). |
| **Đặc tả Form Đầu vào** | • **Form Tiêu hủy**: `disposalReasonCode` (`expired_by_law`, `sensory_spoilage`, `damaged_packaging`, `temperature_incident`), `disposalMethod` (Phương thức tiêu hủy vệ sinh), `disposalWitnessName` *(Bắt buộc — Người chứng kiến độc lập)*, `notes`.<br/>• **Form Kiểm kê**: `actualQuantity (≥ 0)`, `notes` *(Bắt buộc nếu lệch tồn sổ sách)*. |
| **Luồng sự kiện chính** | 1. Hệ thống quét tự động 4 mức cảnh báo kho (`Dồi dào`, `Đủ dùng`, `Cận hạn / Sắp hết`, `Cạn kho / Đã quá hạn bắt buộc hủy`).<br/>2. Với lô quá hạn, Bếp trưởng bấm **Lập biên bản tiêu hủy** (hoặc **Tiêu hủy đồng loạt lô quá hạn**), nhập tên người chứng kiến và phương thức hủy.<br/>3. Hệ thống khóa lô thành `disposed`, sinh chứng từ hao hụt/tiêu hủy và mở cửa sổ in Biên bản tiêu hủy chuẩn hồ sơ thanh tra. |
| **API & Phân quyền** | `POST /api/nutrition/inventory/:id/dispose`, `POST /api/nutrition/inventory/dispose-expired`, `POST /api/nutrition/inventory/:id/reconcile`, `GET /api/nutrition/inventory/reconciliations`. |

---

### 4.12. Đặc tả `UC-12`: Kiểm thực 3 Bước & Sổ Lưu mẫu Thức ăn 24h (QĐ 1246/QĐ-BYT)
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-12` — Kiểm thực 3 Bước & Quản lý Sổ Lưu mẫu Thức ăn 24 giờ (Mẫu số 5 – QĐ 1246/QĐ-BYT) |
| **Tác nhân (Actors)** | **Thực hiện:** Bếp trưởng (`chef`), Quản trị trường (`admin`). **Giám sát:** Hiệu trưởng (`principal`), Tổng phụ trách (`supervisor_teacher`). |
| **Mô tả** | Thực hiện tuần tự 3 bước kiểm tra an toàn thực phẩm cho từng bữa ăn trong ngày và niêm phong hộp mẫu lưu tại tủ mát chuyên dụng `2–8°C` đủ tối thiểu 24 giờ trước khi hủy mẫu. |
| **Tiền điều kiện** | Ngày hiện tại có thực đơn `published` và bữa ăn đó có số suất phục vụ `> 0` (các bữa đã báo cắt suất 100% toàn trường tự động được miễn lưu mẫu). |
| **Hậu điều kiện** | Bữa ăn chỉ đạt trạng thái `stage = 'ready'` (cho phép phục vụ & chốt sổ cuối ngày) khi đã vượt qua cả 3 bước kiểm thực VÀ 100% món trong bữa đã có hộp mẫu lưu `status = 'stored'`. |
| **Đặc tả Form Đầu vào** | • **Form Lưu mẫu 24h (`FoodSample`)**: `mealType`, `dishName`, `sampleWeightGram` *(Đặc ≥ `100g`, Lỏng ≥ `150ml`)*, `sampleUnit` (`g` \| `ml`), `storageTemperature` *(`2–8°C`)*, `storageFridge` (Tên tủ lưu mẫu), `sealCode` (Mã tem niêm phong), `witnessName` (Y tế / BGH chứng kiến), `isSterileContainer = true`, `sensoryEvaluation` (`color`, `smell`, `taste`).<br/>• **Form Kiểm thực 3 bước (`FoodInspection`)**:<br/>   - Bước 1 (Nguyên liệu): `sourceVerified`, `packagingPassed`, `sensoryPassed`.<br/>   - Bước 2 (Chế biến): `kitchenHygiene`, `equipmentHygiene`, `staffHygiene`, `rawCookedSeparated`, `cookingVerified`.<br/>   - Bước 3 (Trước khi ăn): `sensoryPassed`, `utensilsHygiene`.<br/>• **Form Hủy mẫu / Sự cố**: `status` (`disposed_normal` \| `investigating` \| `sent_to_lab`), `disposeWitnessName`, `disposalMethod`. |
| **Luồng sự kiện chính** | 1. Đầu ca nấu từng bữa, Bếp trưởng tích xác nhận **Bước 1** (kiểm tra nguồn gốc lô hàng NCC) → chuyển sang **Bước 2** trong lúc nấu.<br/>2. Ngay sau khi nấu chín và trước khi chia về các lớp, Bếp trưởng bấm **Niêm phong Lưu mẫu đồng loạt các món trong bữa** (hệ thống tự nhận diện món canh/súp/cháo/sữa áp chuẩn `150ml`, món đặc áp chuẩn `100g`, gán `minDisposeAt = storedAt + 24h`).<br/>3. Bếp trưởng bấm hoàn tất **Bước 3** → Hệ thống kiểm tra tự động xem còn món nào trong thực đơn bữa đó chưa lưu mẫu hoặc còn xung đột dị ứng chưa xử lý không; nếu đủ 100% thì chuyển bữa sang `ready`.<br/>4. Sau đủ `≥ 24 giờ` không có sự cố tiêu hóa, Bếp bấm **Hủy mẫu an toàn** để ghi ngày giờ hủy & người hủy vào Sổ Mẫu số 5. |
| **Luồng ngoại lệ** | • **E1 (`400`)**: Khối lượng mẫu `< 100g` (đặc) hoặc `< 150ml` (lỏng), nhiệt độ tủ ngoài ngưỡng `2–8°C`, hoặc hộp chưa tiệt trùng → Chặn lưu mẫu theo QĐ 1246/QĐ-BYT.<br/>• **E2 (`409`)**: Bấm Bước 2 khi chưa xong Bước 1, hoặc bấm Bước 3 khi còn thiếu món chưa lưu mẫu 24h.<br/>• **E3 (`409`)**: Bấm hủy mẫu bình thường (`disposed_normal`) khi chưa đủ **24 giờ** kể từ `storedAt` → Chặn cứng! (Ngoại lệ duy nhất: Khi nghi ngờ ngộ độc thực phẩm được phép chuyển ngay sang `investigating` / `sent_to_lab` để bàn giao cơ quan y tế). |
| **API & Phân quyền** | `GET /api/nutrition/safety/day`, `PUT /api/nutrition/safety/:mealType/steps/:step`, `GET|POST /api/nutrition/food-samples`, `POST /api/nutrition/food-samples/bulk-create`, `PUT /api/nutrition/food-samples/:id/dispose`, `POST /api/nutrition/food-samples/bulk-dispose`. |

---

### 4.13. Đặc tả `UC-13`: Nấu – Bàn giao – Lớp Nhận Suất & Chốt Sổ Đối chiếu Cuối Ngày
| Hạng mục | Nội dung Đặc tả Chi tiết |
| :--- | :--- |
| **Mã & Tên Use Case** | `UC-13` — Ghi nhận Nấu, Bàn giao Suất ăn xuống Lớp, Giáo viên Xác nhận Nhận & Chốt Sổ Bếp Cuối Ngày |
| **Tác nhân (Actors)** | **Nấu – Giao – Chốt sổ:** Bếp trưởng (`chef`). **Xác nhận nhận suất tại lớp:** Giáo viên chủ nhiệm (`teacher`). **Giám sát:** `principal`, `admin`. |
| **Mô tả** | Khép kín chuỗi trách nhiệm bàn giao khẩu phần giữa Nhà bếp và từng Lớp học trong ngày, kết thúc bằng Biên bản chốt sổ đối chiếu cuối ngày (`KitchenDayClosing`) khóa bất biến toàn bộ dữ liệu ngày đó. |
| **Tiền điều kiện** | Lớp đã có thực đơn `published` an toàn dị ứng cho ngày hiện tại; ngày Bếp chưa chốt sổ. |
| **Hậu điều kiện** | Mọi lớp có suất ăn đều hoàn tất đủ 3 mốc `cooked → delivered → received`; bản ghi `KitchenDayClosing` được tạo, khóa vĩnh viễn không cho sửa đổi ngược số suất hay phiếu cắt suất của ngày đó. |
| **Đặc tả Form Đầu vào** | • **Ghi nấu / Giao / Nhận (`MealServing`)**: `date`, `count` *(Số nguyên ≥ 0)*, `note` *(Bắt buộc nếu số suất lệch so với kế hoạch/bước trước)*.<br/>• **Chốt sổ cuối ngày (`KitchenDayClosing`)**: `date`, `leftoverCookedCount` (Số suất dư còn lại), `disposedCookedCount` (Số suất dư đã hủy), `note` *(Bắt buộc nếu có chênh lệch hoặc có suất hủy)*. |
| **Luồng sự kiện chính** | 1. Trên bảng **Nấu và giao suất ăn theo lớp**, Bếp trưởng xem số suất từng lớp (`Suất thường + Khay thay thế dị ứng`, cảnh báo `+N trẻ đi muộn` nếu có) → Bấm **Ghi nhận đã nấu** (`cookedCount`).<br/>2. Khi chia xe đẩy thức ăn về các lớp, Bếp trưởng bấm **Xác nhận giao xuống lớp** (`deliveredCount ≤ cookedCount`).<br/>3. Giáo viên chủ nhiệm kiểm đếm suất thường và khay tên riêng của bé dị ứng tại lớp → Bấm **✓ Xác nhận lớp đã nhận đủ suất** (`receivedCount ≤ deliveredCount`).<br/>4. Cuối buổi chiều, Bếp trưởng mở **Đối chiếu & Chốt sổ Bếp cuối ngày**: Hệ thống kiểm tra tự động 5 điều kiện tiên quyết (không còn trẻ chưa điểm danh, mọi lớp đã nấu–giao–nhận xong, mọi bữa đã hoàn tất kiểm thực 3 bước & lưu mẫu 24h, cân bằng `leftover + disposed === cooked - delivered`) → Tạo `KitchenDayClosing` khóa sổ ngày. |
| **Luồng ngoại lệ** | • **E1 (`409`)**: Giao suất khi chưa ghi nấu; giao nhiều hơn số đã nấu; lớp nhận nhiều hơn số Bếp giao; hoặc lệch số suất nhưng bỏ trống ô lý do `note`.<br/>• **E2 (`409`)**: Bấm chốt sổ cuối ngày khi còn bất kỳ `blocker` nào (VD: còn lớp chưa bấm nhận suất hoặc bữa xế chưa lưu mẫu 24h) → Hệ thống liệt kê rõ từng mục còn thiếu để hoàn tất trước khi chốt. |
| **API & Phân quyền** | `GET /api/nutrition/servings/operations`, `PUT /api/nutrition/servings/operations/:classroomId/cooked|delivered|received`, `GET /api/nutrition/servings/reconciliation`, `POST /api/nutrition/servings/reconciliation/close`. |


---

## CHƯƠNG 5. HỆ THỐNG SƠ ĐỒ LUỒNG HOẠT ĐỘNG & TUẦN TỰ (ACTIVITY & SEQUENCE DIAGRAMS)

### 5.1. Sơ đồ Hoạt động (Activity Diagram 1): Thuật toán Đối chiếu Dị ứng & Chia Suất Theo Bữa
```mermaid
flowchart TD
    Start(["Bắt đầu: Bếp / GV truy vấn Kế hoạch Suất ăn ngày D"]) --> LoadData["Truy vấn song song 1 lượt (Promise.all):\nClassroom + Student + Attendance + LeaveRequest +\nClassMealCancellation + Published Menu + Dish"]
    LoadData --> FilterPresent["Lọc danh sách Trẻ đi học thực tế\n(status IN ['present', 'late'])"]
    FilterPresent --> LoopStudent{"Xét từng Học sinh\nđang có mặt"}

    LoopStudent --> CheckBringOwn{"mealProvisionMode ==\n'bring_own_meal'?"}
    CheckBringOwn -->|"Có"| ExcludeOwn["Đưa vào nhóm Tự mang cơm nhà\n(Loại trừ khỏi suất Bếp nấu)"]
    CheckBringOwn -->|"Không"| CheckCancel{"Bữa ăn đang xét bị cắt\nbởi Phiếu Liên hoan/Dã ngoại\nđã approved?"}

    CheckCancel -->|"Bị cắt"| ExcludeEvent["Đưa vào nhóm Cắt suất sự kiện\n(Loại trừ khỏi suất Bếp của bữa đó)"]
    CheckCancel -->|"Không bị cắt"| CheckDiet{"Trẻ có khai báo Dị ứng /\nĂn kiêng / Độ thô đặc biệt?"}

    CheckDiet -->|"Không"| AddStandard1["Cộng +1 Suất thường\n(standardServingsCount)"]
    CheckDiet -->|"Có"| MatchMenu{"Món ăn của bữa đó\ncó chạm Dị nguyên / Thịt kiêng /\nSai độ thô của bé?"}

    MatchMenu -->|"KHÔNG chạm món"| AddStandard2["Trẻ vẫn ăn an toàn:\nCộng +1 Suất thường"]
    MatchMenu -->|"CÓ chạm món"| AddAllergyTray["Tách +1 Khay thay thế riêng\n(Gắn tên Bé + Lớp + Món bỏ + Món thay)"]

    ExcludeOwn & ExcludeEvent & AddStandard1 & AddStandard2 & AddAllergyTray --> NextStu{"Còn học sinh?"}
    NextStu -->|"Còn"| LoopStudent
    NextStu -->|"Hết"| VerifyInvariant["Khóa bất biến toán học từng lớp & từng bữa:\nrecommendedServings = standardServingsCount + allergyTraysCount"]
    VerifyInvariant --> End(["Trả kết quả Bảng Chia Suất & Cảnh báo Đi muộn"])
```

### 5.2. Sơ đồ Hoạt động (Activity Diagram 2): Dự trù & Mua Nguyên liệu Ngày (Tách Đồ tươi vs Đồ lạnh/Khô)
```mermaid
flowchart TD
    Start(["Bắt đầu: Sau 16:00 chiều hôm trước\nLập kế hoạch nguyên liệu cho ngày D+1"]) --> CalcMeals["Tính số suất dự kiến từng bữa (Sáng, Phụ, Trưa, Xế)\n= Sĩ số lớp - Đơn nghỉ phép đã duyệt - Tự mang cơm - Phiếu cắt suất bữa đó"]
    CalcMeals --> CalcGross["Nhân định lượng món từng bữa:\nGrossNeeded = NetGramPerChild / (1 - refusePct/100) * MealServings"]
    CalcGross --> DeductStock["Đối trừ Tồn kho khả dụng còn hạn (expiryDate >= D+1)\nShortage = max(0, GrossNeeded - AvailableStock)"]
    DeductStock --> HasShortage{"Shortage > 0?"}

    HasShortage -->|"Không (Đủ kho)"| ReadyFEFO["Sáng ngày D+1:\nXuất kho tự động theo FEFO vào Bếp"]
    HasShortage -->|"Có thiếu"| SplitType{"Phân loại theo\nstorageType nguyên liệu"}

    SplitType -->|"fresh (Thịt, cá, tôm, rau lá)"| FreshOrder[" Đưa vào Phiếu Đi chợ Đồ tươi theo ngày\n(Chọn NCC Đồ tươi còn hạn Giấy VSATTP)"]
    SplitType -->|"chilled / frozen / dry\n(Trữ đông, sữa, mì, gạo)"| ColdDryOrder["Đưa vào Phiếu Đặt mua Trữ đông & Đồ khô\n(Chọn NCC Đồ khô/Đông lạnh còn hạn Giấy VSATTP)"]

    FreshOrder & ColdDryOrder --> Step1Inspect{"Sáng giao hàng:\nKiểm thực Bước 1\n& Hạn Giấy VSATTP?"}
    Step1Inspect -->|"Không đạt"| RejectBatch["Từ chối nhận lô, lập biên bản trả NCC\n& cảnh báo đổi NCC dự phòng"]
    Step1Inspect -->|"Đạt chuẩn"| RouteDest{"Luồng điều phối\nsau nghiệm thu"}

    RouteDest -->|"Đồ tươi dùng hết trong ngày"| DirectKitchen["Ghi nhận Nhập & Xuất thẳng vào ca Bếp nấu ngày D+1\n(Nếu có phần dư sạch -> Chuyển nhập Tủ mát/Trữ đông)"]
    RouteDest -->|"Đồ trữ đông / Đồ khô"| ImportWarehouse["Tạo Lô Inventory mới trong Kho Đồ lạnh / Đồ khô\n(Tự gán mustDisposeDate theo Luật ATTP)"]

    DirectKitchen & ImportWarehouse --> SyncAcc["Đồng bộ Chứng từ Chi phí Thực phẩm sang Kế toán"]
    ImportWarehouse --> ReadyFEFO
    ReadyFEFO & SyncAcc --> End(["Hoàn tất cung ứng nguyên liệu vào Bếp"])
```

---

### 5.3. Sequence Diagram 1: Lập Thực đơn Tuần Chung → Tách Nhánh Lớp Riêng → Phê duyệt & Công bố
```mermaid
sequenceDiagram
    autonumber
    actor Chef as Bếp trưởng (chef)
    actor Prin as Hiệu trưởng / TPT
    participant FE as NutritionManagement & BuilderModal
    participant BE as nutritionController
    participant SVC as nutritionService & ScienceEngine
    participant DB as MongoDB (Menu, Student, Notification)

    Chef->>FE: Mở Lập Thực đơn Tuần tới (Phạm vi: Chung Toàn trường)
    FE->>BE: POST /api/nutrition/menus/auto-generate { inventoryMode, mealScheduleMode }
    BE->>SVC: Xoay vòng đạm 5 ngày + Chặn tương kỵ + Đối chiếu tồn kho
    SVC-->>BE: Thực đơn 5 ngày + Gợi ý món thay thế dị ứng
    BE-->>FE: 200 OK (Bảng 5 ngày + Biểu đồ Kcal/P-L-G)

    Chef->>FE: Bấm Lưu bản nháp Thực đơn Chung
    FE->>BE: POST /api/nutrition/menus/bulk-create { applyToAll: true, allergySubstitutions }
    BE->>SVC: checkAllergyAndDiseaseConflicts(allClassIds, days) (1 truy vấn gộp)
    BE->>DB: Upsert Menu các lớp cùng sharedGroupKey = "SHARED:2026-2027:W50:school_wide"
    DB-->>FE: 201 Created (Trạng thái: draft)

    opt Tách nhánh thực đơn riêng cho 1 lớp đặc thù (VD: Lớp Nhà trẻ Mầm 1)
        Chef->>FE: Chuyển sang "Tra cứu riêng từng lớp" -> Chọn Lớp Mầm 1 -> Sửa món
        FE->>BE: PUT /api/nutrition/menus/:id { days, syncSharedGroup: false, detachFromSharedGroup: true }
        BE->>DB: Cập nhật riêng Lớp Mầm 1 (sharedGroupKey = null, menuScope = "single_class")
        DB-->>FE: 200 OK (Các lớp còn lại giữ nguyên Thực đơn Chung)
    end

    Chef->>FE: Bấm "Gửi trình duyệt"
    FE->>BE: POST /api/nutrition/menus/:id/submit { syncSharedGroup: true }
    BE->>BE: validatePublishReadiness (Kiểm tra đủ 5 ngày Thứ 2 - Thứ 6)
    BE->>DB: Chuyển status = "pending_approval" + Tạo Notification gửi Hiệu trưởng & TPT
    DB-->>FE: 200 OK

    Prin->>FE: Mở /nutrition?tab=menus -> Xem khẩu phần & Khay dị ứng -> Bấm "Phê duyệt & Công bố"
    FE->>BE: POST /api/nutrition/menus/:id/approve { syncSharedGroup: true }
    BE->>BE: Kiểm tra phân tách nhiệm vụ (Người lập != Người duyệt)
    BE->>SVC: Quét lại hồ sơ dị ứng học sinh mới nhất trước giờ công bố
    BE->>DB: Cập nhật status = "published" (bất biến) + Ghi auditTrail
    BE->>DB: Phát Notification đồng loạt tới Bếp, GV chủ nhiệm (kèm nhắc khay riêng) & Phụ huynh
    DB-->>FE: 200 OK (Đã công bố toàn trường)
```

### 5.4. Sequence Diagram 2: Báo Cắt Suất Trước 1 Ngày (`16:00`) & Đối soát Khấu trừ Học phí Kỳ sau
```mermaid
sequenceDiagram
    autonumber
    actor GV as Giáo viên Chủ nhiệm
    actor Approver as Hiệu trưởng / Bếp trưởng
    actor Acc as Kế toán Trường
    participant FE as ClassMealCancellationModal
    participant BE as mealCancellationController
    participant MRS as mealReportingService
    participant FIN as financeController
    participant DB as MongoDB (Zone 3, Zone 4, Zone 5)

    GV->>FE: Chọn ngày D, bữa cắt (VD: Bữa trưa 50%), Cả lớp/Từng bé, Chính sách hoàn phí
    FE->>BE: POST /api/nutrition/meal-cancellations { classroomId, targetDateKey: D, cancelledMeals, billingPolicy }
    BE->>MRS: createClassMealCancellation(payload, actorUser, tenantFilter)
    MRS->>MRS: Kiểm tra D > hôm nay, Kỳ kế toán mở, Không trùng phiếu cắt cùng bữa
    MRS->>MRS: evaluateCancellationCutoff(D, nowVietnam) (Mốc 16:00 ngày D-1)

    alt Gửi TRƯỚC 16:00 ngày hôm trước (Đúng hạn)
        MRS->>DB: Lưu ClassMealCancellation (status = "approved", mealCreditWeight = 0.5)
        MRS->>DB: Gửi Notification cho Bếp trưởng, Kế toán & Phụ huynh lớp
        DB-->>FE: 201 Created ("Đã có hiệu lực ngay với Bếp!")
    else Gửi SAU 16:00 ngày hôm trước (Quá giờ khóa sổ)
        MRS->>DB: Lưu ClassMealCancellation (status = "pending_approval", isLateAfterCutoff = true)
        MRS->>DB: Gửi Notification duyệt ngoại lệ tới Hiệu trưởng (/nutrition) & Bếp trưởng (/kitchen)
        DB-->>FE: 201 Created ("Chờ BGH / Bếp trưởng duyệt ngoại lệ")

        Approver->>BE: PUT /api/nutrition/meal-cancellations/:id/review { status: "approved" }
        BE->>MRS: Kiểm tra chưa qua ngày D, chưa khóa sổ Bếp & chưa giao suất
        MRS->>DB: Cập nhật status = "approved" + Báo Bếp giảm suất & Báo Phụ huynh
    end

    Note over Acc,DB: Sang đầu tháng kế tiếp — Kế toán phát hành Hóa đơn Học phí kỳ mới
    Acc->>FIN: POST /api/finance/tuition (hoặc generate-bulk) { period: "MM-YYYY", deductPriorMeal: true }
    FIN->>DB: Gom ngày nghỉ có phép (absent_permission = 1.0) + Phiếu cắt suất approved (refund_to_parent)
    FIN->>FIN: Loại trừ học sinh bring_own_meal & Chặn trần mỗi ngày <= 1.0 ngày ăn/bé (chống trừ trùng)
    FIN->>DB: Tạo TuitionFee đã trừ tiền ăn kỳ trước + Ghi chú diễn giải minh bạch gửi Phụ huynh
```

### 5.5. Sequence Diagram 3: Vận hành Trong Ngày — Điểm danh → Chốt Báo Bếp `08:30` → Nấu → Giao → Nhận → Chốt Sổ
```mermaid
sequenceDiagram
    autonumber
    actor GV as Giáo viên Chủ nhiệm
    actor Chef as Bếp trưởng
    participant AttendUI as AttendanceDetail & ReportBar
    participant ChefUI as ChefDashboard & ServingOps
    participant BE as Backend Controllers & Services
    participant DB as MongoDB (Attendance, MealServing, DayClosing)

    GV->>AttendUI: Điểm danh học sinh đến lớp buổi sáng (07:00 - 08:25)
    AttendUI->>BE: POST /api/attendance/bulk + GET /api/nutrition/servings/daily
    BE-->>AttendUI: Hiển thị: Bếp nấu N suất = X suất thường + Y khay dị ứng (đã trừ Z cắt suất/mang cơm)

    GV->>AttendUI: Bấm "Chốt sĩ số báo Bếp sáng nay"
    AttendUI->>BE: POST /api/nutrition/servings/operations/:classroomId/report-morning
    BE->>DB: Upsert MealServing (teacherReportedAt, reportedStandardCount, reportedAllergyTrayCount)
    BE->>DB: Bắn chuông Notification tới Bếp trưởng
    DB-->>AttendUI: 200 OK ("Đã chốt Bếp")

    opt Phát sinh trẻ đến lớp muộn lúc 08:45 (sau khi Cô đã chốt Bếp)
        GV->>AttendUI: Tích điểm danh trẻ đi muộn (status = "late", checkInTime > teacherReportedAt)
        ChefUI->>BE: GET /api/nutrition/servings/daily
        BE-->>ChefUI: Cảnh báo cam nổi bật: "+1 bé đi muộn bổ sung sau khi chốt (Tên bé)"
        GV->>AttendUI: Bấm "Báo bổ sung +1 bé đi muộn" -> Cập nhật lại mốc chốt MealServing
    end

    Chef->>ChefUI: Chế biến xong (Suất thường + Khay tên riêng dị ứng) -> Ghi nhận Đã nấu
    ChefUI->>BE: PUT /api/nutrition/servings/operations/:classroomId/cooked { count, note }
    BE->>DB: Kiểm tra thực đơn published an toàn -> Lưu cookedCount, plannedAtCook

    Chef->>ChefUI: Đẩy xe ăn về lớp -> Xác nhận Giao xuống lớp
    ChefUI->>BE: PUT /api/nutrition/servings/operations/:classroomId/delivered { count }
    BE->>DB: Lưu deliveredCount, deliveredAt (Từ thời điểm này khóa sửa chốt sáng & cắt suất!)

    GV->>ChefUI: Kiểm đếm khay ăn tại lớp -> Bấm "Xác nhận lớp đã nhận đủ suất"
    ChefUI->>BE: PUT /api/nutrition/servings/operations/:classroomId/received { count }
    BE->>DB: Lưu receivedCount, receivedAt

    Chef->>ChefUI: 16:30 Chốt sổ đối chiếu Bếp cuối ngày
    ChefUI->>BE: POST /api/nutrition/servings/reconciliation/close { date, leftoverCookedCount, disposedCookedCount }
    BE->>DB: Kiểm tra đủ Điểm danh + Giao nhận + Kiểm thực 3 bước + Lưu mẫu 24h -> Tạo KitchenDayClosing
    DB-->>ChefUI: 201 Created (Khóa bất biến sổ Bếp ngày hôm nay)
```

### 5.6. Sequence Diagram 4: Quản lý Đối tác NCC, Đặt Mua Nguyên liệu Ngày & Nghiệm thu Kho Lạnh/Khô FEFO
```mermaid
sequenceDiagram
    autonumber
    actor Chef as Bếp trưởng
    actor Acc as Kế toán
    participant UI as NutritionManagement / ChefDashboard
    participant BE as nutritionController
    participant FSRS as foodStorageRegulationService
    participant DB as MongoDB (Supplier, KitchenRequest, Inventory, InventoryTx)

    Chef->>UI: Khai báo Đối tác NCC + Số GCN VSATTP & Ngày hết hạn
    UI->>BE: POST /api/nutrition/suppliers { code, name, categories, foodSafetyCert }
    BE->>DB: Lưu Supplier (compound unique { tenantId, code })

    Chef->>UI: Mở Dự trù nguyên liệu ngày mai -> Tách 2 phiếu: Đồ tươi vs Trữ đông/Đồ khô
    UI->>BE: POST /api/nutrition/requests { requestType: "ingredient_purchase", items[{ supplierId }] }
    BE->>DB: Kiểm tra supplierId thuộc trường & Lưu phiếu đặt hàng

    Note over Chef,DB: Sáng hôm sau — Nhà cung cấp giao thực phẩm tới Bếp (Kiểm thực Bước 1)
    Chef->>UI: Chọn Đối tác NCC & Nghiệm thu nhập lô thực phẩm
    UI->>BE: POST /api/nutrition/inventory/import { ingredientId, supplierId, quantity, storageMode, expiryDate }
    BE->>DB: Kiểm tra Supplier đang active & Giấy chứng nhận VSATTP chưa hết hạn
    BE->>FSRS: resolveIngredientStoragePolicy(ingredient, storageMode)
    FSRS-->>BE: Áp storageType (fresh/chilled/frozen/dry), maxStorageDays & mustDisposeDate theo Luật ATTP
    BE->>DB: Transaction ACID: Tạo lô Inventory + Ghi InventoryTransaction(type="import")
    BE->>DB: Gửi thông báo chứng từ nhập thực phẩm cho Kế toán (/accounting/expenses)
    DB-->>UI: 201 Created

    Chef->>UI: Xuất kho nguyên liệu ra nấu bữa trưa
    UI->>BE: POST /api/nutrition/inventory/export { ingredientId, quantity, mealType: "lunch" }
    BE->>DB: Transaction ACID: Tìm các lô còn hạn (expiryDate >= today) sắp xếp expiryDate ASC (FEFO)
    BE->>DB: Trừ tuần tự từng lô + Ghi lotAllocations[] vào InventoryTransaction(type="export")
    DB-->>UI: 200 OK (Truy xuất chính xác từng lô & từng NCC đã dùng cho bữa ăn)
```

### 5.7. Sequence Diagram 5: Kiểm thực 3 Bước & Niêm phong Lưu mẫu Thức ăn 24h (QĐ 1246/QĐ-BYT)
```mermaid
sequenceDiagram
    autonumber
    actor Chef as Bếp trưởng
    participant UI as KitchenSafetyPanel & SampleRegistry
    participant KSC as kitchenSafetyController
    participant NC as nutritionController
    participant DB as MongoDB (FoodInspection, FoodSample)

    Chef->>UI: Xác nhận Bước 1 (Kiểm tra nguyên liệu tươi/kho đầu vào)
    UI->>KSC: PUT /api/nutrition/safety/lunch/steps/1 { checks: { sourceVerified, packagingPassed, sensoryPassed } }
    KSC->>DB: Tạo FoodInspection (stage = "raw_checked")

    Chef->>UI: Xác nhận Bước 2 (Vệ sinh chế biến, tách sống - chín)
    UI->>KSC: PUT /api/nutrition/safety/lunch/steps/2 { checks: { ... } }
    KSC->>DB: Cập nhật FoodInspection (stage = "processing_checked")

    Chef->>UI: Bấm "Niêm phong Lưu mẫu đồng loạt các món Bữa trưa" (Tủ 4 độ C)
    UI->>NC: POST /api/nutrition/food-samples/bulk-create { mealType: "lunch", storageTemperature: 4, witnessName }
    NC->>NC: Kiểm tra đặc >= 100g, lỏng >= 150ml, nhiệt độ 2-8C, hộp tiệt trùng
    NC->>DB: Insert FoodSample (status = "stored", minDisposeAt = storedAt + 24h)
    DB-->>UI: 201 Created (Cấp mã mẫu MAU-... & mã tem niêm phong NP-...)

    Chef->>UI: Xác nhận Bước 3 (Trước khi chia ăn về các lớp)
    UI->>KSC: PUT /api/nutrition/safety/lunch/steps/3 { checks: { sensoryPassed, utensilsHygiene } }
    KSC->>DB: Đối chiếu 100% món trong bữa (trừ bữa cắt 100%) đã có FoodSample stored & 0 xung đột dị ứng
    KSC->>DB: Chuyển FoodInspection (stage = "ready")
    DB-->>UI: 200 OK (Cho phép phục vụ & đủ điều kiện chốt sổ cuối ngày)

    Note over Chef,DB: Sau đủ >= 24 giờ kể từ storedAt
    Chef->>UI: Bấm "Hủy mẫu an toàn sau 24h"
    UI->>NC: PUT /api/nutrition/food-samples/:id/dispose { status: "disposed_normal", disposeWitnessName }
    NC->>NC: Kiểm tra now - storedAt >= 24h (Chặn 409 nếu chưa đủ 24h!)
    NC->>DB: Cập nhật status = "disposed_normal", disposedAt, disposedByName -> Ghi Sổ Mẫu số 5
```

---

## CHƯƠNG 6. HỆ THỐNG SƠ ĐỒ TRẠNG THÁI VÒNG ĐỜI (STATE MACHINE DIAGRAMS)

### 6.1. State Diagram 1: Vòng đời Thực đơn Tuần (`Menu`)
```mermaid
stateDiagram-v2
    [*] --> Draft : Bếp lập mới / Sao chép / Xếp tự động
    state "Bản nháp (draft)" as Draft
    state "Chờ BGH duyệt (pending_approval)" as Pending
    state "Đã công bố - Bất biến (published)" as Published
    state "Đã lưu trữ (archived)" as Archived

    Draft --> Draft : Sửa món / Tách riêng 1 lớp (sharedGroupKey = null)
    Draft --> Pending : Gửi trình duyệt (Đủ 5 ngày T2-T6 & đã xử lý khay dị ứng)
    Pending --> Draft : Hiệu trưởng / TPT trả về chỉnh sửa (kèm lý do)
    Pending --> Published : Hiệu trưởng / TPT phê duyệt (Người duyệt != Người lập)
    Published --> Archived : Đưa vào lưu trữ (khi cần thu hồi / kết thúc kỳ)
    Draft --> Archived : Lưu trữ bản nháp không dùng
    Archived --> [*]
```

### 6.2. State Diagram 2: Vòng đời Phiếu Báo Cắt Suất Lớp (`ClassMealCancellation`)
```mermaid
stateDiagram-v2
    [*] --> CheckCutoff : Cô giáo / BGH gửi phiếu (Ngày áp dụng >= Hôm nay)
    state "Kiểm tra mốc khóa sổ 16:00 hôm trước" as CheckCutoff
    state "Đã hiệu lực (approved)" as Approved
    state "Chờ duyệt ngoại lệ >16:00 (pending_approval)" as PendingLate
    state "Từ chối do Bếp đã chốt đồ tươi (rejected)" as Rejected
    state "Đã hủy phiếu - Khôi phục suất Bếp (cancelled)" as Cancelled
    state "Đã khóa đối soát (Sau giao suất / Khóa sổ Bếp / Khóa kỳ KT)" as LockedFinal

    CheckCutoff --> Approved : Trước 16:00 hôm trước HOẶC BGH/Bếp tạo trực tiếp
    CheckCutoff --> PendingLate : GV gửi sau 16:00 hôm trước (trước ngày diễn ra)

    PendingLate --> Approved : BGH / Bếp trưởng duyệt (Trước khi giao suất & chưa qua ngày)
    PendingLate --> Rejected : BGH / Bếp trưởng từ chối (Hoặc phiếu đã quá ngày)
    PendingLate --> Cancelled : GV / BGH chủ động rút phiếu

    Approved --> Cancelled : GV hủy trước 16:00 hôm trước HOẶC BGH/Bếp hủy trước giờ giao suất
    Approved --> LockedFinal : Bếp đã giao suất (deliveredAt) / Chốt sổ ngày / Khóa kỳ Kế toán
    Rejected --> [*]
    Cancelled --> [*]
    LockedFinal --> [*]
```

### 6.3. State Diagram 3: Vòng đời Giao nhận Suất ăn & Khóa sổ Bếp Ngày (`MealServing` & `KitchenDayClosing`)
```mermaid
stateDiagram-v2
    [*] --> AwaitingConfirm : Đầu ngày học (06:30 sáng)
    state "Đang điểm danh sáng (awaiting_teacher_confirm)" as AwaitingConfirm
    state "Cô CN đã chốt báo Bếp (teacher_confirmed)" as TeacherConfirmed
    state "Tự động khóa tạm 08:30 (auto_locked_0830)" as AutoLocked
    state "Phát sinh +N trẻ đi muộn sau chốt" as LateAlert
    state "Bếp đã ghi nấu (cookedCount != null)" as Cooked
    state "Bếp đã bàn giao xuống lớp (deliveredAt != null)" as Delivered
    state "GV lớp đã xác nhận nhận đủ (receivedAt != null)" as Received
    state "Đã chốt sổ Bếp cuối ngày (KitchenDayClosing)" as DayClosed

    AwaitingConfirm --> TeacherConfirmed : Cô bấm "Chốt sĩ số báo Bếp sáng nay"
    AwaitingConfirm --> AutoLocked : Qua 08:30 sáng mà lớp chưa bấm chốt
    AutoLocked --> TeacherConfirmed : Cô bấm xác nhận chính thức bổ sung

    TeacherConfirmed --> LateAlert : Trẻ check-in muộn (checkInTime > teacherReportedAt)
    LateAlert --> TeacherConfirmed : Cô bấm "Báo bổ sung +N bé đi muộn"

    TeacherConfirmed --> Cooked : Bếp ghi nhận Số suất thực nấu
    AutoLocked --> Cooked : Bếp ghi nhận Số suất thực nấu
    Cooked --> Cooked : Bếp điều chỉnh số nấu (khi chưa giao lớp)
    Cooked --> Delivered : Bếp xác nhận giao suất xuống lớp (Khóa sửa báo sáng!)
    Delivered --> Received : Giáo viên lớp xác nhận đã nhận suất
    Received --> DayClosed : Bếp trưởng chốt đối chiếu cuối ngày (100% lớp & mẫu 24h đạt)
    DayClosed --> [*]
```

### 6.4. State Diagram 4: Vòng đời Đơn Mua Nguyên liệu Theo Ngày / Trữ đông (`KitchenRequest` / `PurchaseOrder`)
```mermaid
stateDiagram-v2
    [*] --> Planned : Tự động tính thiếu hụt từ Thực đơn x Suất từng bữa - Tồn kho
    state "Dự trù nhu cầu (Đồ tươi vs Trữ đông/Đồ khô)" as Planned
    state "Chờ duyệt mua sắm (pending)" as PendingPO
    state "Đã đặt hàng NCC hợp lệ VSATTP (approved / ordered)" as Ordered
    state "Kiểm thực Bước 1 tại Bếp sáng hôm sau" as Step1Check
    state "Đưa thẳng vào ca nấu Bếp trong ngày" as DirectCook
    state "Nhập vào Kho Đồ lạnh / Đồ khô (FEFO)" as StoredWarehouse
    state "Từ chối nhận lô - Trả lại NCC (rejected)" as RejectedLot

    Planned --> PendingPO : Bếp trưởng chốt số lượng & gán Đối tác NCC
    PendingPO --> Ordered : BGH / Kế toán duyệt đơn (Hoặc Bếp đặt theo hạn mức ngày)
    Ordered --> Step1Check : NCC giao thực phẩm đến trường
    Step1Check --> RejectedLot : Không đạt cảm quan / Bao bì hỏng / Quá hạn VSATTP
    Step1Check --> DirectCook : Đạt chuẩn + Nhóm Đồ tươi nấu hết trong ngày
    Step1Check --> StoredWarehouse : Đạt chuẩn + Nhóm Trữ đông / Đồ khô (hoặc phần tươi cấp đông)
    DirectCook --> [*]
    StoredWarehouse --> [*]
    RejectedLot --> [*]
```

### 6.5. State Diagram 5: Vòng đời Lô Tồn kho Đồ Tươi – Lạnh – Khô (`Inventory`)
```mermaid
stateDiagram-v2
    [*] --> Available : Nghiệm thu nhập kho (Áp mustDisposeDate theo Luật ATTP)
    state "Đang khả dụng (available)" as Available
    state "Cận hạn dùng <= 3 ngày (near_expiry)" as NearExpiry
    state "Đã hết sạch do xuất nấu FEFO (depleted)" as Depleted
    state "Quá hạn bảo quản - Biệt trữ cấm xuất (expired)" as Expired
    state "Đã lập biên bản tiêu hủy ATTP (disposed)" as Disposed

    Available --> NearExpiry : Còn <= 3 ngày trước expiryDate / mustDisposeDate
    Available --> Depleted : Xuất kho FEFO về 0
    NearExpiry --> Depleted : Ưu tiên xuất trước theo FEFO về 0
    Depleted --> Available : Hoàn trả nguyên liệu chưa sơ chế trong ngày về lô gốc

    Available --> Expired : Quá ngày expiryDate / mustDisposeDate (00:00 sáng)
    NearExpiry --> Expired : Quá ngày expiryDate / mustDisposeDate
    Available --> Disposed : Phát hiện hư hỏng cảm quan -> Lập biên bản tiêu hủy sớm
    NearExpiry --> Disposed : Hư hỏng cảm quan -> Lập biên bản tiêu hủy
    Expired --> Disposed : Bắt buộc lập Biên bản tiêu hủy có người chứng kiến
    Disposed --> [*]
```

### 6.6. State Diagram 6: Vòng đời Kiểm thực 3 Bước & Hộp Mẫu Lưu 24h (`FoodInspection` & `FoodSample`)
```mermaid
stateDiagram-v2
    state "Luồng Kiểm thực 3 Bước (FoodInspection)" as InspFlow {
        state "Bước 1 - Đạt nguyên liệu (raw_checked)" as RawChecked
        state "Bước 2 - Đạt chế biến (processing_checked)" as ProcessingChecked
        state "Bước 3 - Sẵn sàng chia ăn (ready)" as Ready
        state "Tạm dừng xử lý (held)" as Held

        [*] --> RawChecked : Đạt nguồn gốc, bao bì & cảm quan
        RawChecked --> ProcessingChecked : Đạt vệ sinh bếp & tách sống-chín
        ProcessingChecked --> Ready : Đạt cảm quan món chín & đủ 100% mẫu 24h
        RawChecked --> Held : Phát hiện mục không đạt
        ProcessingChecked --> Held : Phát hiện mục không đạt
        Held --> ProcessingChecked : Đã khắc phục kèm giải trình
    }

    state "Luồng Hộp Mẫu Lưu 24h (FoodSample - QĐ 1246/QĐ-BYT)" as SampleFlow {
        state "Đang niêm phong tủ 2-8C (stored)" as Stored
        state "Đã hủy mẫu an toàn >=24h (disposed_normal)" as DisposedNormal
        state "Niêm phong điều tra sự cố (investigating)" as Investigating
        state "Đã gửi kiểm nghiệm Y tế (sent_to_lab)" as SentToLab

        [*] --> Stored : Lưu đặc >=100g, lỏng >=150ml
        Stored --> DisposedNormal : Đủ >= 24 giờ & không có sự cố
        Stored --> Investigating : Nghi ngờ sự cố ATTP
        Investigating --> SentToLab : Bàn giao cơ quan Y tế xét nghiệm
        Investigating --> DisposedNormal : Kết luận an toàn & đủ >= 24 giờ
    }
```

---

## CHƯƠNG 7. THIẾT KẾ CƠ SỞ DỮ LIỆU CHI TIẾT (ERD, CLASS DIAGRAM & DATA DICTIONARY)

### 7.1. Sơ đồ Quan hệ Thực thể Chi tiết (Detailed Entity-Relationship Diagram — `erDiagram`)

```mermaid
erDiagram
    TENANT ||--o{ CLASSROOM : "sở hữu"
    TENANT ||--o{ SUPPLIER : "quản lý đối tác NCC"
    TENANT ||--o{ INGREDIENT_MASTER : "danh mục nguyên liệu"
    TENANT ||--o{ DISH : "danh mục món ăn"

    CLASSROOM ||--o{ STUDENT : "xếp lớp"
    CLASSROOM ||--o{ MENU : "áp dụng thực đơn tuần"
    CLASSROOM ||--o{ CLASS_MEAL_CANCELLATION : "báo cắt suất trước 1 ngày"
    CLASSROOM ||--o{ MEAL_SERVING : "giao nhận suất ăn ngày"

    STUDENT ||--o{ STUDENT_ATTENDANCE : "điểm danh sáng / đi muộn"
    STUDENT ||--o{ STUDENT_LEAVE_REQUEST : "đơn xin nghỉ phép"
    STUDENT ||--o{ TUITION_FEE : "khấu trừ tiền ăn kỳ sau"

    INGREDIENT_MASTER ||--o{ INVENTORY : "quản lý theo lô hạn dùng"
    SUPPLIER ||--o{ INVENTORY : "cung ứng lô thực phẩm"
    SUPPLIER ||--o{ KITCHEN_REQUEST : "nhận đơn đặt nguyên liệu"
    INVENTORY ||--o{ INVENTORY_TRANSACTION : "xuất FEFO / hoàn / hủy"

    DISH }o--o{ INGREDIENT_MASTER : "công thức gram/trẻ"
    MENU }o--o{ DISH : "khẩu phần 5 ngày & món thay thế"

    TENANT ||--o{ FOOD_INSPECTION : "kiểm thực 3 bước"
    TENANT ||--o{ FOOD_SAMPLE : "lưu mẫu 24h QĐ 1246"
    TENANT ||--o{ KITCHEN_DAY_CLOSING : "khóa sổ bếp cuối ngày"

    STUDENT {
        ObjectId _id PK
        ObjectId tenantId FK
        ObjectId classroomId FK
        String fullName
        String mealProvisionMode "school_kitchen | bring_own_meal"
        Array allergies "allergen, severity, note"
        Array dietaryRestrictions "vegetarian, no_pork, g6pd..."
        String foodTexture "regular | soft_rice | porridge_pureed"
    }

    MENU {
        ObjectId _id PK
        ObjectId tenantId FK
        ObjectId classroomId FK
        Number weekNumber
        String menuScope "school_wide | nursery | preschool | single_class"
        String sharedGroupKey "null nếu tách lớp riêng"
        String mealScheduleMode "full_boarding_breakfast | standard_moet"
        Array days "5 ngày x 4 bữa"
        Array allergySubstitutions "Món thay thế khay riêng"
        String status "draft | pending_approval | published | archived"
    }

    CLASS_MEAL_CANCELLATION {
        ObjectId _id PK
        ObjectId tenantId FK
        String cancellationCode UK
        ObjectId classroomId FK
        String targetDateKey "YYYY-MM-DD"
        Array cancelledMeals "breakfast, morningSnack, lunch, afternoonSnack"
        String scope "entire_class | selected_students"
        Array studentIds
        String billingPolicy "convert_to_party_fund | refund_to_parent"
        Number mealCreditWeight "0 -> 1.0"
        String status "approved | pending_approval | rejected | cancelled"
    }

    MEAL_SERVING {
        ObjectId _id PK
        ObjectId tenantId FK
        String dateKey "YYYY-MM-DD"
        ObjectId classroomId FK
        Date teacherReportedAt "Mốc cô chốt báo Bếp sáng"
        Number reportedStandardCount
        Number reportedAllergyTrayCount
        Number cookedCount
        Number deliveredCount
        Number receivedCount
    }

    SUPPLIER {
        ObjectId _id PK
        ObjectId tenantId FK
        String code UK
        String name
        String phone
        Array categories "meat, seafood, vegetable, dairy, dry_grain..."
        Object foodSafetyCert "certNumber, expiryDate, isValid"
        Number rating "1..5"
        String status "active | suspended | inactive"
    }

    INVENTORY {
        ObjectId _id PK
        ObjectId tenantId FK
        ObjectId ingredientId FK
        ObjectId supplierId FK
        String batchNumber
        Number quantity
        String storageType "fresh | chilled | frozen | dry"
        Date expiryDate
        Date mustDisposeDate
        String status "available | near_expiry | expired | depleted | disposed"
    }

    FOOD_SAMPLE {
        ObjectId _id PK
        ObjectId tenantId FK
        String sampleCode UK
        Date mealDate
        String mealType
        String dishName
        Number sampleWeightGram ">=100g hoặc >=150ml"
        Number storageTemperature "2..8 độ C"
        Date storedAt
        Date minDisposeAt "storedAt + 24h"
        String sealCode
        String status "stored | disposed_normal | investigating | sent_to_lab"
    }
```

### 7.2. Sơ đồ Lớp Miền Nghiệp vụ (Domain Class Diagram — `classDiagram`)

```mermaid
classDiagram
    class NutritionService {
        +extractStudentDietaryProfile(student) DietaryProfile
        +checkAllergyAndDiseaseConflicts(classIds, days, tenantId, subs) Warning[]
        +evaluateDayStudentMealConflicts(students, dayObj, subs, dishMap) Map
        +calculateDailyServingPlan(date, classIds, tenantId, options) ServingPlan
        +calculateDailyMealReport(date, tenantId) FinancialMealReport
        +getInventoryAlerts(tenantId) StockAlertSummary
    }

    class MealReportingService {
        +computeMealCreditWeight(cancelledMeals, billingPolicy) Number
        +evaluateCancellationCutoff(targetDateKey, nowDate) CutoffResult
        +createClassMealCancellation(params) ClassMealCancellation
        +reviewClassMealCancellation(params) ClassMealCancellation
        +cancelClassMealCancellation(params) ClassMealCancellation
        +confirmClassroomMorningMealReport(params) MealServing
    }

    class PediatricNutritionScienceService {
        +enrichDishScientificProfile(dish) EnrichedDish
        +evaluateWeekMenuCompatibility(days, dishLookup, ageGroup) CompatibilityReport
        +generateSmartWeeklyMenu(config) GeneratedMenuPlan
    }

    class FoodStorageRegulationService {
        +resolveIngredientStoragePolicy(ingredient, storageMode) StoragePolicy
        +evaluateLotShelfLifeCompliance(lot, nowDate) LotCompliance
    }

    class FinanceMealCreditEngine {
        +computePriorMonthMealCredits(studentIds, period, baseMealFee, rate, tenantFilter) CreditMap
        +applyStudentMealCreditToInput(input, note, creditInfo, prevPeriod) InvoicePayload
    }

    NutritionService --> MealReportingService : "sử dụng mốc 08:30 & giờ VN"
    NutritionService --> PediatricNutritionScienceService : "làm giàu cờ dinh dưỡng & dị nguyên"
    NutritionService --> FoodStorageRegulationService : "đánh giá hạn dùng 4 mức"
    FinanceMealCreditEngine --> MealReportingService : "đối chiếu tỷ trọng hoàn phí bữa cắt"
```

---

### 7.3. Đặc tả Từ điển Dữ liệu (Data Dictionary) các Bảng Cốt lõi

#### Bảng 1: `Student` *(Nhóm trường Y tế – Dị ứng – Chế độ ăn tại `zone3_school/Student.js`)*
| Tên trường | Kiểu dữ liệu | Bắt buộc / Mặc định | Ràng buộc & Ý nghĩa Nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `tenantId` | `ObjectId (Tenant)` | Có (SaaS) | Khóa cách ly trường học đa cơ sở. |
| `classroomId` | `ObjectId (Classroom)` | Có | Lớp hiện tại trẻ đang theo học. |
| `mealProvisionMode` | `String (Enum)` | `'school_kitchen'` | `'school_kitchen'` (Ăn suất Bếp trường) \| `'bring_own_meal'` (Tự mang cơm gia đình — loại trừ khỏi suất Bếp & hoàn phí cắt suất). |
| `allergies` | `Array<SubDoc>` | `[]` | Mỗi phần tử gồm `{ allergen: String, severity: 'mild'\|'moderate'\|'severe'\|'anaphylaxis', note: String }`. |
| `dietaryRestrictions` | `Array<String>` | `[]` | Enum: `vegetarian`, `vegetarian_lunar`, `no_pork`, `no_beef`, `no_seafood`, `no_allium`, `low_sugar_no_spicy`, `g6pd_deficiency`. |
| `foodTexture` | `String (Enum)` | `'regular'` | `'regular'` (Cơm thường) \| `'soft_rice'` (Cơm nát/mềm) \| `'porridge_pureed'` (Cháo/xay nhuyễn). |
| `dietaryNote` | `String` | `''` (≤ 500 ký tự) | Hướng dẫn chế biến/chia ăn cá nhân hóa cho trẻ. |

#### Bảng 2: `IngredientMaster` & `Dish` *(`zone5_nutrition`)*
| Bảng | Trường trọng tâm | Kiểu dữ liệu | Quy tắc & Ý nghĩa |
| :--- | :--- | :--- | :--- |
| **`IngredientMaster`** | `isSystemStandard` | `Boolean` | `true` với nguyên liệu chuẩn 100g Bộ Y tế (`tenantId = null`); `false` với nguyên liệu riêng của trường. |
| | `caloriesPer100g`, `proteinPer100g`, `fatPer100g`, `carbsPer100g` | `Number (≥ 0)` | Dữ liệu gốc tính trên `100g` phần ăn được. |
| | `refusePct` | `Number (0..90)` | `%` thải bỏ khi sơ chế để quy đổi ra trọng lượng thực mua đi chợ (`grossPurchaseGram`). |
| | `storageType` | `String (Enum)` | `'fresh'` \| `'chilled'` \| `'frozen'` \| `'dry'`. |
| **`Dish`** | `isSystemTemplate`, `sourceTemplateId` | `Boolean`, `ObjectId` | Phân biệt món chuẩn Quốc gia và món trường nhân bản / tự lập. |
| | `category` | `String (Enum)` | `main_course`, `stir_fry`, `soup`, `snack`, `dessert`, `beverage`, `side_dish`. |
| | `ingredients[]` | `Array<SubDoc>` | `{ ingredientId, ingredientName, quantity, unit, refusePct, grossQuantityGram, calories, protein, fat, carbs }`. |
| | `allergens[]`, `dietaryFlags[]` | `Array<String>` | Danh sách mã dị nguyên & cờ thực phẩm (`contains_pork`, `contains_beef`, `contains_shellfish`, `contains_fava_bean`...) phục vụ máy quét xung đột. |

#### Bảng 3: `Menu` *(Thực đơn Tuần Chung / Theo Lớp — `zone5_nutrition/Menu.js`)*
| Tên trường | Kiểu dữ liệu | Bắt buộc / Mặc định | Ràng buộc & Ý nghĩa Nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `tenantId`, `classroomId` | `ObjectId` | Có | Mỗi lớp có 1 bản ghi thực đơn/tuần (để lưu riêng `allergyWarnings` của đúng học sinh lớp đó). |
| `schoolYear`, `weekNumber` | `String`, `Number (1..54)` | Có | Năm học & số tuần ISO; ràng buộc không trùng thực đơn active cùng tuần của 1 lớp. |
| `startDate`, `endDate` | `Date` | Có | Ngày Thứ Hai bắt đầu và Thứ Sáu kết thúc tuần thực đơn. |
| `menuScope` | `String (Enum)` | `'school_wide'` | `'school_wide'` \| `'preschool_group'` \| `'nursery_group'` \| `'single_class'`. |
| `sharedGroupKey` | `String \| null` | `null` | Khóa gom nhóm đồng bộ Thực đơn Chung; bằng `null` khi lớp được tách thực đơn riêng. |
| `mealScheduleMode` | `String (Enum)` | `'full_boarding_breakfast'` | `'full_boarding_breakfast'` (4 bữa) \| `'standard_moet'` (Chuẩn công lập Trưa + Xế). |
| `days[]` | `Array<DayMealSchema>` | 5 ngày | Khẩu phần Thứ Hai → Thứ Sáu kèm tổng Kcal, P, L, G và 8 vi chất từng ngày. |
| `allergySubstitutions[]` | `Array<SubDoc>` | `[]` | `{ allergen, dishId, dishName, replacementDishId, replacementDishName }`. |
| `allergyWarnings[]` | `Array<SubDoc>` | `[]` | Cảnh báo chi tiết từng trẻ dị ứng/ăn kiêng trong lớp kèm `resolved: Boolean`. |
| `status` | `String (Enum)` | `'draft'` | `'draft'` \| `'pending_approval'` \| `'published'` \| `'archived'`. |

#### Bảng 4: `ClassMealCancellation` *(Phiếu Báo Cắt Suất Trước 1 Ngày — `zone5_nutrition/ClassMealCancellation.js`)*
| Tên trường | Kiểu dữ liệu | Bắt buộc / Mặc định | Ràng buộc & Ý nghĩa Nghiệp vụ |
| :--- | :--- | :--- | :--- |
| `tenantId` | `ObjectId` | Có (SaaS) | Cách ly dữ liệu đa trường. |
| `cancellationCode` | `String` | Có (Unique/Tenant) | Mã phiếu tự sinh `CS-YYYYMMDD-XXXXX`. |
| `classroomId`, `className` | `ObjectId`, `String` | Có | Lớp áp dụng cắt suất. |
| `targetDateKey` | `String (YYYY-MM-DD)` | Có (Indexed) | Ngày diễn ra liên hoan / ngoại khóa / cắt suất. |
| `cancelledMeals` | `Array<String>` | ≥ 1 phần tử | Tập con của `['breakfast', 'morningSnack', 'lunch', 'afternoonSnack']`. |
| `scope`, `studentIds` | `String`, `Array<ObjectId>` | `'entire_class'` | Cắt toàn bộ lớp hoặc chỉ danh sách học sinh được chọn. |
| `eventType`, `title`, `reason` | `String` | Có | Loại sự kiện & tiêu đề hiển thị trên Bảng Bếp và Cổng Phụ huynh. |
| `billingPolicy` | `String (Enum)` | `'convert_to_party_fund'` | `'convert_to_party_fund'` (0 hoàn phí) \| `'refund_to_parent'` (Khấu trừ học phí kỳ sau). |
| `mealCreditWeight` | `Number (0..1)` | `0` | Hệ số ngày ăn hoàn trả (`Sáng 0.25 + Trưa 0.50 + Xế 0.25`, tối đa `1.0`). |
| `isLateAfterCutoff` | `Boolean` | `false` | `true` nếu gửi sau `16:00` GMT+7 ngày `targetDateKey - 1`. |
| `status` | `String (Enum)` | `'approved'` | `'approved'` \| `'pending_approval'` \| `'rejected'` \| `'cancelled'`. |

#### Bảng 5: `MealServing` & `KitchenDayClosing` *(Sổ Giao nhận Suất & Khóa sổ Bếp — `zone5_nutrition`)*
| Bảng | Trường trọng tâm | Kiểu dữ liệu | Quy tắc & Ý nghĩa |
| :--- | :--- | :--- | :--- |
| **`MealServing`** | `dateKey`, `classroomId` | `String`, `ObjectId` | Unique theo `{ tenantId, dateKey, classroomId }`. |
| | `teacherReportedAt`, `teacherReportedBy` | `Date`, `ObjectId` | Thời điểm & Giáo viên bấm chốt sĩ số báo Bếp buổi sáng. |
| | `reportedStandardCount`, `reportedAllergyTrayCount`, `reportedExcludedCount` | `Number` | Snapshot số suất thường, khay dị ứng và suất cắt tại thời điểm chốt sáng (dùng để tính `+N trẻ đi muộn` phát sinh sau đó). |
| | `plannedAtCook`, `cookedCount`, `deliveredCount`, `receivedCount` | `Number \| null` | Số liệu đối chiếu 3 bước `Nấu → Giao → Lớp nhận` (`null` khi chưa ghi nhận bước đó). |
| **`KitchenDayClosing`** | `dateKey`, `rows[]`, `stockMovements[]` | `String`, `Array` | Snapshot bất biến khóa sổ toàn bộ suất ăn & xuất nhập kho của Bếp cuối ngày. |
| | `leftoverCookedCount`, `disposedCookedCount` | `Number (≥ 0)` | Bắt buộc cân bằng `leftover + disposed === totalCooked - totalDelivered`. |

#### Bảng 6: `Supplier`, `Inventory`, `InventoryTransaction`, `FoodInspection` & `FoodSample` *(`zone5_nutrition`)*
| Bảng | Trường trọng tâm | Kiểu dữ liệu | Quy tắc & Ý nghĩa |
| :--- | :--- | :--- | :--- |
| **`Supplier`** | `code`, `name`, `phone`, `taxCode`, `categories[]` | `String`, `Array` | Hồ sơ đối tác cung ứng theo nhóm thực phẩm; unique `{ tenantId, code }`. |
| | `foodSafetyCert` | `SubDoc` | `{ certNumber, issuedDate, expiryDate, issuingAuthority, isValid }` — Kiểm soát pháp lý VSATTP. |
| **`Inventory`** | `ingredientId`, `supplierId`, `batchNumber` | `ObjectId`, `String` | Truy xuất lô hàng tới đúng nguyên liệu & Nhà cung cấp. |
| | `storageType`, `maxStorageDays`, `expiryDate`, `mustDisposeDate` | `String`, `Number`, `Date` | Phân kho Tươi / Mát / Đông lạnh / Khô và hạn bắt buộc tiêu hủy theo Luật ATTP. |
| | `disposedAt`, `disposalReasonCode`, `disposalMethod`, `disposalWitnessName` | `Date`, `String` | Thông tin Biên bản tiêu hủy thực phẩm quá hạn/hư hỏng. |
| **`InventoryTransaction`** | `type`, `quantity`, `mealType`, `lotAllocations[]`, `sourceExportTransactionId` | `String`, `Number`, `Array`, `ObjectId` | Sổ cái biến động kho (`import`, `export` theo FEFO, `return` hoàn kho, `spoilage` tiêu hủy, `adjustment` kiểm kê). |
| **`FoodInspection`** | `mealDateKey`, `mealType`, `step1Check`, `step2Check`, `step3Check`, `stage` | `String`, `SubDoc` | Sổ kiểm thực 3 bước từng bữa (`raw_checked → processing_checked → ready \| held`). |
| **`FoodSample`** | `sampleCode`, `sealCode`, `sampleWeightGram`, `sampleUnit`, `storageTemperature`, `storedAt`, `minDisposeAt`, `witnessName`, `status` | `String`, `Number`, `Date` | Sổ Mẫu số 5 – QĐ 1246/QĐ-BYT (`2–8°C`, `≥100g` / `≥150ml`, khóa hủy trước `24h`). |

---

### 7.4. Chiến lược Chỉ mục Đa Trường (Multi-Tenant Compound Indexes) & Toàn vẹn Giao dịch
1. **Cách ly Tuyệt đối Đa trường (`SaaS Multi-Tenant Isolation`)**:
   - Mọi truy vấn đọc/ghi bắt buộc đưa `tenantId` lên đầu bộ lọc và khớp thứ tự với Compound Index:
     - `menus`: `{ tenantId: 1, classroomId: 1, schoolYear: 1, weekNumber: 1 }`, `{ tenantId: 1, sharedGroupKey: 1, status: 1 }`
     - `classmealcancellations`: `{ tenantId: 1, cancellationCode: 1 }` *(unique)*, `{ tenantId: 1, classroomId: 1, targetDateKey: 1, status: 1 }`
     - `mealservings`: `{ tenantId: 1, dateKey: 1, classroomId: 1 }` *(unique)*
     - `kitchendayclosings`: `{ tenantId: 1, dateKey: 1 }` *(unique)*
     - `suppliers`: `{ tenantId: 1, code: 1 }` *(unique)*, `{ tenantId: 1, status: 1 }`
     - `inventories`: `{ tenantId: 1, ingredientId: 1, status: 1, expiryDate: 1 }` *(tối ưu trực tiếp cho truy vấn quét FEFO `O(log N)`)*
     - `foodsamples`: `{ tenantId: 1, sampleCode: 1 }` *(unique)*, `{ tenantId: 1, status: 1, storedAt: 1 }`
2. **An toàn Giao dịch Nguyên tử (`ACID Transactions`)**:
   - Các thao tác ghi đa bảng gồm **Nhập kho**, **Xuất kho FEFO nhiều lô**, **Hoàn trả kho**, **Tiêu hủy lô quá hạn**, **Kiểm kê điều chỉnh tồn** và **Phát hành học phí khấu trừ tiền ăn** đều chạy bên trong `MongoDB Session / withTransaction` và đóng `session.endSession()` trong khối `finally`.

---

## CHƯƠNG 8. HỢP ĐỒNG API (RESTFUL ENDPOINTS) & ĐẶC TẢ PHI CHỨC NĂNG

### 8.1. Tổng hợp Danh mục API Phân hệ Bếp & Liên thông (`/api/nutrition/*` & `/api/finance/*`)
| Nhóm Nghiệp vụ | Phương thức & Đường dẫn Endpoint | Vai trò Được phép | Chức năng xử lý |
| :--- | :--- | :--- | :--- |
| **Chuẩn DD & Món ăn** | `GET /api/nutrition/legal-standards` | Nội bộ & `parent` | Lấy 8 văn bản pháp quy & khung định mức Kcal, P-L-G theo tuổi. |
| | `GET\|POST\|PUT\|DELETE /api/nutrition/ingredients` | Đọc: Nội bộ · Ghi: `admin, chef` | Quản lý nguyên liệu chuẩn 100g & nguyên liệu riêng của trường. |
| | `GET\|POST\|PUT\|DELETE /api/nutrition/dishes` | Đọc: Nội bộ · Ghi: `admin, chef` | Quản lý danh mục món ăn & nhân bản món chuẩn (`/:id/clone-to-school`). |
| **Thực đơn Tuần** | `POST /api/nutrition/menus/auto-generate` | `admin, chef` | Xếp thực đơn tuần thông minh 5 ngày (theo tồn kho FEFO hoặc tối ưu DD). |
| | `GET\|POST /api/nutrition/menus` & `/menus/bulk-create` | Đọc: Nội bộ, `parent` · Ghi: `admin, chef` | Lập thực đơn tuần chung toàn trường / theo khối / riêng từng lớp. |
| | `PUT /api/nutrition/menus/:id` | `admin, chef` | Cập nhật thực đơn nháp hoặc tách nhánh lớp riêng (`detachFromSharedGroup`). |
| | `POST /api/nutrition/menus/:id/submit\|approve\|return\|archive` | Trình: `admin, chef` · Duyệt: `admin, principal, supervisor` | Vòng đời trình duyệt, phê duyệt công bố, trả sửa và lưu trữ. |
| **Dị ứng, Báo Bếp & Cắt Suất** | `GET /api/nutrition/allergies-overview` & `/classrooms/:id/dietary-alerts` | `admin, principal, chef, teacher` | Tổng hợp trẻ dị ứng, ăn kiêng, độ thô, tự mang cơm theo trường/lớp. |
| | `GET /api/nutrition/servings/daily` | `admin, principal, chef, teacher` | Kế hoạch chia suất hằng ngày (Suất thường + Khay riêng + Dự trù). |
| | `POST /api/nutrition/servings/operations/:classroomId/report-morning` | `admin, principal, teacher` | Cô chủ nhiệm bấm chốt sĩ số báo Bếp sáng (`08:30`) & báo bổ sung đi muộn. |
| | `GET\|POST\|DELETE /api/nutrition/meal-cancellations` | Tạo/Hủy: `admin, principal, chef, teacher` | Báo cắt suất trước 1 ngày (`16:00`) cho Cả lớp hoặc Từng bé. |
| | `PUT /api/nutrition/meal-cancellations/:id/review` | `admin, principal, chef` | Phê duyệt hoặc Từ chối phiếu báo cắt suất gửi muộn sau `16:00`. |
| **Đối tác NCC & Mua Nguyên liệu** | `GET\|POST\|PUT\|DELETE /api/nutrition/suppliers` | Đọc: `+principal, accountant` · Ghi: `admin, chef` | Quản lý Đối tác Nhà cung cấp thực phẩm & hạn Giấy chứng nhận VSATTP. |
| | `GET\|POST /api/nutrition/requests` & `PUT /requests/:id/approve` | Lập: `admin, chef` · Duyệt: `admin, principal, accountant` | Phiếu đặt mua nguyên liệu ngày / trữ đông & đề xuất vật tư nhà bếp. |
| **Kho Lạnh/Khô & Tiêu hủy** | `GET /api/nutrition/inventory` & `/inventory/alerts` | Nội bộ trường | Danh sách lô tồn kho Tươi/Lạnh/Khô & cảnh báo 4 mức. |
| | `POST /api/nutrition/inventory/import\|export` | Nhập: `+accountant` · Xuất: `admin, chef` | Nghiệm thu nhập lô theo hạn luật định & xuất kho chế biến tự động FEFO. |
| | `POST /api/nutrition/inventory/:id/return\|reconcile\|dispose` | `admin, chef` (`+principal` kiểm kê) | Hoàn kho đồ chưa sơ chế, kiểm kê thực tế & lập biên bản tiêu hủy ATTP. |
| **Mẫu thử 24h & Chốt sổ** | `GET /api/nutrition/safety/day` & `PUT /safety/:mealType/steps/:step` | Đọc: Giám sát · Ghi: `chef` | Kiểm thực 3 bước tuần tự cho từng bữa ăn trong ngày. |
| | `GET\|POST /api/nutrition/food-samples` & `/bulk-create` & `/bulk-dispose` | Đọc: Giám sát · Ghi: `admin, chef` | Sổ lưu mẫu thức ăn 24h & hủy mẫu an toàn theo Mẫu số 5 – QĐ 1246/QĐ-BYT. |
| | `PUT /api/nutrition/servings/operations/:classroomId/cooked\|delivered\|received` | Nấu/Giao: `chef` · Nhận: `teacher` | Sổ giao nhận suất ăn 3 bước giữa Bếp và từng Lớp học. |
| | `GET\|POST /api/nutrition/servings/reconciliation(/close)` | `admin, principal, chef` (Chốt: `chef`) | Đối chiếu chênh lệch suất – kho – mẫu lưu & Khóa sổ Bếp cuối ngày. |
| **Liên thông Học phí** | `POST /api/finance/tuition` & `/tuition/generate-bulk` | `admin, accountant` | Phát hành học phí kỳ mới tự động khấu trừ tiền ăn nghỉ phép & cắt suất lớp. |

### 8.2. Yêu cầu Phi chức năng (Non-Functional Requirements)
1. **Hiệu năng & Chống truy vấn lặp `N+1`**:
   - Toàn bộ hàm tính kế hoạch suất ăn toàn trường (`calculateDailyServingPlan`) và quét xung đột dị ứng thực đơn tuần (`checkAllergyAndDiseaseConflicts`) gom truy vấn bằng `Promise.all` + `$in` + `.lean()` + `.select()` với số vòng I/O cố định `O(1)` (không tăng số câu query khi trường mở rộng từ 5 lớp lên 50 lớp).
2. **Độ tin cậy Thời gian Thực & Múi giờ chuẩn**:
   - Mọi mốc khóa sổ nghiệp vụ (`08:30` chốt báo Bếp sáng, `16:00` khóa cắt suất hôm trước, `24 giờ` lưu mẫu thức ăn, `00:00` chuyển trạng thái lô quá hạn) đều chuẩn hóa theo múi giờ trường học Việt Nam `Asia/Ho_Chi_Minh` (`GMT+7`), không phụ thuộc múi giờ UTC của máy chủ Cloud/Docker.
3. **An toàn Dữ liệu & Khả năng Kiểm toán (Auditability)**:
   - Thực đơn đã `published`, biên bản tiêu hủy `disposed` và ngày Bếp đã `KitchenDayClosing` là các bản ghi bất biến; mọi thao tác duyệt thực đơn, giao nhận suất, kiểm thực 3 bước và điều chỉnh kho đều lưu lịch sử người thực hiện & dấu thời gian phục vụ thanh tra liên ngành Giáo dục – Y tế.
