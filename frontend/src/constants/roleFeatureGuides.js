/**
 * Cẩm nang Hướng dẫn Sử dụng Chi tiết Từng Chức năng & Giải thích Trường Thông tin theo Vai trò.
 * Phục vụ đồng thời cho:
 *  1. Hộp thoại Trợ lý Hướng dẫn trực tiếp ngay trên thanh Topbar của từng trang (`RoleFeatureGuideModal`).
 *  2. Đồng bộ chuẩn thuật ngữ nghiệp vụ mầm non xuyên suốt hệ thống Hoa Nắng School – Mầm Non.
 */

export const ROLE_GUIDE_META = Object.freeze({
  superadmin: {
    key: 'superadmin',
    label: 'SuperAdmin Nền tảng SaaS',
    summary: 'Quản trị không giới hạn hàng nghìn trường mầm non độc lập, cấp phép gói phần mềm, tài khoản Admin đầu tiên của từng trường và theo dõi tăng trưởng doanh thu.',
  },
  admin: {
    key: 'admin',
    label: 'Quản trị viên Nhà trường',
    summary: 'Quản lý cấu hình vận hành của duy nhất trường mình, thiết lập danh sách lớp học, phân công giáo viên – bảo mẫu, cấp tài khoản nội bộ và kết nối máy chấm công.',
  },
  principal: {
    key: 'principal',
    label: 'Hiệu trưởng / Ban Giám hiệu',
    summary: 'Giám sát toàn diện sĩ số, thu chi học phí, quỹ lương và thực hiện phê duyệt chốt cuối cho Thực đơn tuần, Bảng lương tháng, Đề nghị chi vận hành & Hoàn phí.',
  },
  hr: {
    key: 'hr',
    label: 'Nhân sự (HR) & Tuyển sinh',
    summary: 'Quản lý hồ sơ cán bộ giáo viên, phân ca làm việc, chấm công – nghỉ phép, lập bảng lương tháng và tiếp nhận hồ sơ học sinh nhập học.',
  },
  teacher: {
    key: 'teacher',
    label: 'Giáo viên Chủ nhiệm & Bảo mẫu',
    summary: 'Điểm danh đón – trả trẻ hằng ngày, ghi Sổ chăm sóc lớp, gửi thông báo cho phụ huynh, theo dõi thực đơn – khay ăn dị ứng và trao đổi tin nhắn 1-1.',
  },
  chef: {
    key: 'chef',
    label: 'Bếp trưởng & Dinh dưỡng Bán trú',
    summary: 'Nhận quân số suất nấu tự động từ điểm danh sáng, xây dựng thực đơn trước 1 tuần, quản lý nhập – xuất kho thực phẩm theo lô hạn dùng (FEFO) và sổ lưu mẫu 24h.',
  },
  accountant: {
    key: 'accountant',
    label: 'Kế toán Học phí & Sổ quỹ',
    summary: 'Thiết lập biểu phí, phát hành hóa đơn học phí đầu tháng, thu tiền – gạch nợ, xử lý hoàn trả tiền ăn nghỉ có phép, ghi nhận chi vận hành và khóa kỳ sổ quỹ.',
  },
  guard: {
    key: 'guard',
    label: 'Bảo vệ & An ninh Cổng trường',
    summary: 'Đối chiếu danh sách người đón ủy quyền / CCCD và xác thực OTP an toàn tại cổng, ghi sổ khách đến liên hệ công tác, kiểm soát giao nhận thực phẩm bếp và báo cáo sự cố.',
  },
  parent: {
    key: 'parent',
    label: 'Phụ huynh Học sinh',
    summary: 'Theo dõi nhiều con trên cùng một tài khoản: xem điểm danh hằng ngày, nhật ký ăn ngủ, thực đơn tuần, đóng học phí, gửi đơn xin nghỉ phép và đăng ký người đón ủy quyền.',
  },
});

export const FEATURE_GUIDES = [
  // =========================================================================
  // 1. SUPERADMIN NỀN TẢNG SAAS
  // =========================================================================
  {
    id: 'superadmin-schools',
    roles: ['superadmin'],
    routePrefixes: ['/multi-school'],
    title: 'Cấp phép Trường mới & Quản lý Hàng nghìn Trường độc lập',
    purpose:
      'Khởi tạo không gian dữ liệu cách ly riêng (1 Tenant = 1 Trường học độc lập), cấp tài khoản Quản trị viên đầu tiên cho trường và cấu hình gói bản quyền / Add-on.',
    howToAddTitle: 'Cách thêm (cấp phép) một trường mầm non mới',
    steps: [
      'Trên góc phải thanh tiêu đề Trung tâm Đa Trường, bấm nút xanh "+ Cấp phép trường".',
      'Điền thông tin định danh nhà trường (Tên trường, Mã định danh trường viết hoa không dấu, Địa chỉ, Người đại diện).',
      'Thiết lập Gói cước (Dùng thử / Tiêu chuẩn / Toàn diện / Mở rộng), hạn mức số học sinh tối đa và tích chọn các phân hệ Add-on trường đăng ký sử dụng.',
      'Nhập thông tin Tài khoản Quản trị viên Nhà trường (Username, Mật khẩu khởi tạo, Họ tên, Email/SĐT) rồi bấm "Tạo trường & Bàn giao Tài khoản Admin".',
    ],
    fields: [
      {
        name: 'Tên trường mầm non',
        required: true,
        example: 'Trường Mầm non Hoa Hồng Hải Phòng',
        meaning: 'Tên chính thức hiển thị trên Sidebar, phiếu thu học phí, thông báo phụ huynh và báo cáo của trường đó.',
      },
      {
        name: 'Mã định danh trường (School Code)',
        required: true,
        example: 'HOAHONG-HP',
        meaning: 'Mã duy nhất toàn nền tảng (chữ in hoa, số và dấu gạch ngang). Dùng để định tuyến Webhook máy chấm công (/api/attendance/webhook/token/<khóa bí mật>/<MÃ>) và phân biệt khi trùng tên đăng nhập giữa hai trường.',
      },
      {
        name: 'Gói bản quyền & Hạn mức Học sinh / Nhân sự',
        required: true,
        example: 'Gói Toàn diện · Tối đa 350 HS · 50 Nhân sự',
        meaning: 'Giới hạn số lượng hồ sơ học sinh đang theo học và số tài khoản nhân sự tối đa trường được phép tạo theo hợp đồng SaaS.',
      },
      {
        name: 'Danh sách Phân hệ Mở (Enabled Modules)',
        required: true,
        example: 'Điểm danh, Bếp ăn 24h, Học phí, Sổ chăm sóc, Đón trả QR...',
        meaning: 'Bật/tắt linh hoạt từng phân hệ theo nhu cầu từng trường; menu của các vai trò trong trường sẽ tự động ẩn/hiện tương ứng.',
      },
      {
        name: 'Tài khoản Admin Trường (Username & Mật khẩu)',
        required: true,
        example: 'admin_hoahong / MatKhau@2026',
        meaning: 'Tài khoản Quản trị viên duy nhất quản lý nội bộ trường đó (tạo lớp, cấp tài khoản cho Hiệu trưởng, Giáo viên, Kế toán, Bếp...). Không nhìn thấy dữ liệu trường khác.',
      },
    ],
    tips: [
      'Khi nền tảng có hàng trăm đến hàng nghìn trường, sử dụng ô Tìm kiếm tức thời hoặc nút Phân trang (Trang trước / Trang sau) trong mục "Quản lý Trường & Account".',
      'Trong mục "Kho Món ăn & Thực đơn Mẫu" trên Sidebar, SuperAdmin có thể ban hành Món ăn Chuẩn Kindexa (tự động tính Kcal – Đạm – Béo – Tinh bột từ bảng nguyên liệu 100g) và Bộ Thực đơn Tuần Mẫu Mặc định để Bếp trưởng các trường chọn nhanh 1 chạm.',
      'Nút "Vào hỗ trợ trường" giúp SuperAdmin kiểm tra kỹ thuật trực tiếp trong không gian trường và quay lại Trung tâm bằng 1 chạm trên Sidebar.',
    ],
  },

  // =========================================================================
  // 2. QUẢN TRỊ VIÊN NHÀ TRƯỜNG (ADMIN)
  // =========================================================================
  {
    id: 'admin-school-settings',
    roles: ['admin', 'principal'],
    routePrefixes: ['/campuses', '/devices', '/audit-logs'],
    title: 'Cài đặt Vận hành Nhà trường & Kết nối Máy chấm công',
    purpose:
      'Thiết lập giờ đón – trả trẻ chuẩn, giờ chốt suất ăn sáng cho Bếp, thông tin liên hệ trên phiếu thu và kết nối máy nhận diện khuôn mặt / vân tay.',
    howToAddTitle: 'Cách cập nhật cấu hình trường & thêm thiết bị chấm công',
    steps: [
      'Vào menu "Cài đặt Nhà trường -> Cài đặt Vận hành Nhà trường" (hoặc chuyển sang tab "Hồ sơ Nhà trường & Gói Phần mềm" ngay đầu trang để xem thông tin gói cước & phân hiệu).',
      'Cập nhật Địa chỉ, Hotline, Giờ đón trẻ (VD: 07:00), Giờ trả trẻ (VD: 16:30) và Giờ chốt suất ăn Bếp (VD: 08:00), sau đó bấm "Lưu cài đặt".',
      'Để thêm máy chấm công tại cổng: vào "Máy chấm công & Cầu nối nội bộ", bấm "+ Thêm thiết bị mới", nhập Tên thiết bị, Địa chỉ IP nội bộ và Mã máy (Device ID).',
    ],
    fields: [
      {
        name: 'Giờ đón trẻ – Giờ trả trẻ chuẩn',
        required: true,
        example: '07:00 – 16:30',
        meaning: 'Làm mốc chuẩn để hệ thống tự động đánh dấu học sinh/nhân sự đi muộn hoặc cảnh báo trẻ chưa được đón sau giờ tan trường.',
      },
      {
        name: 'Giờ chốt suất ăn Bếp bán trú',
        required: true,
        example: '08:00',
        meaning: 'Thời điểm hệ thống tổng hợp quân số học sinh Có mặt + Đi muộn của tất cả các lớp để báo số suất nấu chính xác cho Bếp trưởng.',
      },
      {
        name: 'Địa chỉ IP & Mã Thiết bị (Device Serial/ID)',
        required: false,
        example: '192.168.1.201 · ZK-GATE-01',
        meaning: 'Giúp đồng bộ dữ liệu quét khuôn mặt/vân tay từ cổng trường thẳng vào bảng điểm danh học sinh và bảng công nhân sự.',
      },
    ],
    tips: [
      'Mỗi Quản trị viên Nhà trường chỉ quản lý duy nhất trường của mình, đảm bảo an toàn và không lẫn lộn dữ liệu với bất kỳ trường nào khác.',
    ],
  },

  {
    id: 'admin-classrooms',
    roles: ['admin', 'principal'],
    routePrefixes: ['/classrooms'],
    title: 'Quản lý Khung Lớp học & Phân công Giáo viên – Bảo mẫu',
    purpose:
      'Khởi tạo danh sách lớp theo độ tuổi mầm non (Nhà trẻ 6–36 tháng & Mẫu giáo 3–6 tuổi), đặt trần sĩ số lớp và phân công Giáo viên chủ nhiệm cùng các cô Bảo mẫu phụ lớp.',
    howToAddTitle: 'Cách tạo lớp học mới & gán giáo viên phụ trách',
    steps: [
      'Vào menu "Quản lý Khung Lớp học", bấm nút xanh "+ Tạo lớp mới" ở góc phải trên cùng.',
      'Nhập Tên lớp viết tắt, Tên đầy đủ, chọn Nhóm tuổi, Sĩ số tối đa và Năm học rồi bấm "Tạo lớp học".',
      'Sau khi tạo lớp, bấm nút "Gán giáo viên" trên dòng lớp đó -> Chọn 1 Giáo viên chủ nhiệm chính và tích chọn 1 hoặc nhiều Giáo viên phụ lớp / Bảo mẫu -> Bấm "Lưu phân công".',
    ],
    fields: [
      {
        name: 'Tên lớp (Mã lớp ngắn gọn)',
        required: true,
        example: 'MGB3A hoặc NT18A',
        meaning: 'Tên định danh ngắn gọn của lớp (không trùng trong cùng năm học), hiển thị trên thẻ điểm danh, thực đơn và hóa đơn học phí.',
      },
      {
        name: 'Tên đầy đủ của lớp',
        required: false,
        example: 'Mẫu giáo bé 3–4 tuổi Mầm Xanh A',
        meaning: 'Tên mô tả thân thiện hiển thị trên Cổng Phụ huynh và Sổ chăm sóc bé.',
      },
      {
        name: 'Nhóm tuổi (Độ tuổi mầm non)',
        required: true,
        example: 'Nhà trẻ 18–24 tháng / Mẫu giáo 3–4 tuổi',
        meaning: 'Xác định định mức khẩu phần dinh dưỡng Kcal/ngày và tỷ lệ giáo viên/trẻ theo chuẩn trường mầm non.',
      },
      {
        name: 'Sĩ số tối đa',
        required: true,
        example: '25 (từ 1 đến 60 trẻ)',
        meaning: 'Giới hạn sức chứa an toàn của phòng học. Khi xếp lớp hoặc nhập Excel học sinh vượt con số này, hệ thống sẽ bật cảnh báo đỏ.',
      },
      {
        name: 'Năm học',
        required: true,
        example: '2026-2027',
        meaning: 'Định dạng YYYY-YYYY liên tiếp để quản lý lịch sử lên lớp, chuyển lớp qua từng năm học.',
      },
      {
        name: 'Giáo viên chủ nhiệm & Giáo viên phụ lớp (Bảo mẫu)',
        required: false,
        example: 'CN: Cô Nguyễn Thị Mai · Phụ lớp: Cô Đỗ Thị Lan',
        meaning: 'Mỗi cô chỉ chủ nhiệm chính 1 lớp đang hoạt động, nhưng Bảo mẫu/GV phụ có thể hỗ trợ nhiều lớp để cùng điểm danh và ghi sổ chăm sóc.',
      },
    ],
    tips: [
      'Chỉ lưu trữ được lớp học khi đã chuyển hết học sinh đang theo học sang lớp khác (bảo toàn 100% lịch sử điểm danh và học phí cũ).',
    ],
  },

  {
    id: 'admin-accounts',
    roles: ['admin', 'hr'],
    routePrefixes: ['/accounts'],
    title: 'Cấp Tài khoản Nhân sự Nội bộ & Quản lý Tài khoản Phụ huynh',
    purpose:
      'Cấp phát tài khoản đăng nhập đúng vai trò (Hiệu trưởng, Giáo viên, Bảo mẫu, Kế toán, Nhân sự, Bếp, Bảo vệ), in phiếu bàn giao tài khoản và gộp con cho Phụ huynh.',
    howToAddTitle: 'Cách cấp tài khoản mới cho nhân sự nhà trường',
    steps: [
      'Vào menu "Cấp Tài khoản Nhân sự", bấm nút "+ Cấp tài khoản mới".',
      'Chọn Nhóm vai trò & Vị trí công việc (hệ thống tự động gán đúng quyền truy cập màn hình tương ứng).',
      'Nhập Họ và tên (hệ thống tự gợi ý Username không dấu), Số điện thoại, Email và Mật khẩu khởi tạo (tối thiểu 8 ký tự).',
      'Bấm "Tạo tài khoản", sau đó có thể chuyển sang tab "Phiếu bàn giao Tài khoản" để in/xuất phiếu gửi cho nhân sự.',
    ],
    fields: [
      {
        name: 'Nhóm vai trò & Vị trí công tác',
        required: true,
        example: 'Giáo viên & Bảo mẫu -> Giáo viên chủ nhiệm',
        meaning: 'Quyết định bộ menu và quyền hạn dữ liệu sau khi đăng nhập (VD: Kế toán vào Sổ quỹ & Học phí; Bếp vào Thực đơn & Lưu mẫu 24h).',
      },
      {
        name: 'Họ và tên nhân sự',
        required: true,
        example: 'Nguyễn Thị Hương',
        meaning: 'Tự động đồng bộ sang Hồ sơ Nhân sự (HR) để chấm công và tính lương mà không cần nhập lại hai lần.',
      },
      {
        name: 'Tên đăng nhập (Username)',
        required: true,
        example: 'huongnt_gv',
        meaning: 'Duy nhất trong phạm vi trường. Nhân sự có thể đăng nhập bằng Username, Email hoặc Số điện thoại.',
      },
      {
        name: 'Mật khẩu khởi tạo',
        required: true,
        example: 'Kindexa@2026 (tối thiểu 8 ký tự)',
        meaning: 'Mật khẩu ban đầu bàn giao cho nhân sự; người dùng tự đổi mật khẩu riêng tại mục Hồ sơ cá nhân.',
      },
    ],
    tips: [
      'Với Phụ huynh: khi thêm học sinh có nhập Số điện thoại phụ huynh, hệ thống tự động tạo/liên kết tài khoản Phụ huynh và tự gộp chung các bé anh chị em ruột có cùng SĐT bố/mẹ!',
    ],
  },

  // =========================================================================
  // 3. HỌC SINH & NHÂN SỰ (HR)
  // =========================================================================
  {
    id: 'students-management',
    roles: ['admin', 'principal', 'hr', 'teacher'],
    routePrefixes: ['/students'],
    title: 'Quản lý Hồ sơ Học sinh, Y tế – Dị ứng & Nhập Excel Hàng loạt',
    purpose:
      'Lưu trữ trọn vẹn hồ sơ bé, lớp theo học, nhóm máu, danh mục dị ứng thực phẩm (liên thông trực tiếp sang Bếp ăn) và thông tin bố mẹ/người liên hệ khẩn cấp.',
    howToAddTitle: 'Cách thêm mới 1 học sinh hoặc nhập hàng loạt từ file Excel',
    steps: [
      'Vào menu "Học sinh", bấm nút xanh "+ Thêm học sinh" (hoặc bấm "Nhập từ Excel" để tải file mẫu và đẩy danh sách cả lớp cùng lúc).',
      'Điền Thông tin cơ bản của bé: Họ và tên, Ngày sinh, Giới tính, chọn Lớp xếp học và Ngày nhập học.',
      'Tại mục Sức khỏe & Dị ứng thực phẩm: tích chọn các tác nhân gây dị ứng (Tôm cua, Sữa, Đậu phộng, Trứng...) và ghi chú bệnh lý nền nếu có.',
      'Nhập Họ tên + Số điện thoại của Phụ huynh 1 / Phụ huynh 2 rồi bấm "Lưu hồ sơ học sinh".',
    ],
    fields: [
      {
        name: 'Họ và tên học sinh & Ngày sinh',
        required: true,
        example: 'Trần Gia Hân · 05/03/2023',
        meaning: 'Thông tin gốc để xếp đúng nhóm lớp độ tuổi và theo dõi biểu đồ phát triển chiều cao – cân nặng.',
      },
      {
        name: 'Lớp học hiện tại (Classroom)',
        required: true,
        example: 'MGB3A – Mẫu giáo bé 3–4 tuổi',
        meaning: 'Xác định danh sách điểm danh hằng ngày của cô giáo lớp đó và biểu phí áp dụng khi lập hóa đơn đầu tháng.',
      },
      {
        name: 'Dị ứng thực phẩm (10 nhóm chuẩn + Ghi chú riêng)',
        required: false,
        example: 'Giáp xác (tôm, cua), Sữa bò',
        meaning: 'CỰC KỲ QUAN TRỌNG: Ngay khi lưu, Bếp trưởng và Hiệu trưởng sẽ thấy cảnh báo tự động nếu thực đơn tuần có món chứa thành phần bé bị dị ứng để chuẩn bị khay ăn thay thế.',
      },
      {
        name: 'Họ tên & Số điện thoại Phụ huynh (Bố / Mẹ)',
        required: true,
        example: 'Chị Trần Thị Ngọc · 0905123456',
        meaning: 'Dùng làm định danh đăng nhập Cổng Phụ huynh, nhận thông báo điểm danh/học phí và xác thực OTP khi đón trẻ tại cổng.',
      },
      {
        name: 'Mã BHYT / Nhóm máu / Liên hệ khẩn cấp',
        required: false,
        example: 'Nhóm máu O · Khẩn cấp: Ông ngoại 0912...',
        meaning: 'Phục vụ sơ cấp cứu y tế học đường và liên lạc tức thời khi bố mẹ bận đột xuất.',
      },
    ],
    tips: [
      'Khi dùng "Nhập từ Excel", hệ thống có bước Kiểm tra trước (Preview): tự động báo dòng thiếu thông tin hoặc lớp vượt sĩ số trước khi ghi vào CSDL.',
    ],
  },

  {
    id: 'hr-payroll-timekeeping',
    roles: ['admin', 'principal', 'hr', 'accountant', 'guard'],
    routePrefixes: ['/hr', '/payroll', '/timekeeping', '/profile'],
    title: 'Hồ sơ Nhân sự, Trạm Check-in Thẻ từ & Tính – Duyệt Bảng lương Tháng',
    purpose:
      'Quản lý hợp đồng, lương cơ bản, phụ cấp chức vụ/đứng lớp, vận hành Trạm Check-in Mã/Thẻ từ tại cổng và tích hợp tiện ích tự phục vụ (Chấm công, Nghỉ phép, Lịch phân công, Phiếu lương) ngay trong Hồ sơ cá nhân.',
    howToAddTitle: 'Cách thêm hồ sơ nhân sự mới & lập bảng lương tháng',
    steps: [
      'Vào menu "Nhân sự", bấm "+ Thêm nhân sự", chọn chế độ "Tạo mới kèm tài khoản đăng nhập" hoặc liên kết tài khoản có sẵn.',
      'Điền Họ tên, CCCD, Điện thoại, Phòng ban, Chức danh, Lương cơ bản (theo tháng hoặc theo ngày công chuẩn 26 ngày) và các khoản Phụ cấp.',
      'Cuối tháng, vào menu "Lương & Chi trả", chọn Kỳ lương (MM-YYYY) -> bấm "Tính / Tổng hợp bảng lương" từ dữ liệu chấm công thực tế -> Kiểm tra và gửi Hiệu trưởng phê duyệt.',
    ],
    fields: [
      {
        name: 'Chức danh & Phòng ban',
        required: true,
        example: 'Giáo viên chủ nhiệm · Khối Mẫu giáo',
        meaning: 'Xác định định mức phụ cấp trách nhiệm, ca trực tiêu chuẩn và nhóm hạch toán chi phí lương.',
      },
      {
        name: 'Lương cơ bản & Đơn vị tính lương',
        required: true,
        example: '9.500.000 đ / Tháng (26 công chuẩn)',
        meaning: 'Cơ sở tự động nhân với số ngày công đi làm thực tế + ngày nghỉ phép hưởng lương trong tháng.',
      },
      {
        name: 'Phụ cấp & Khấu trừ BHXH',
        required: false,
        example: 'Phụ cấp đứng lớp: 1.200.000 đ · Ăn trưa: 650.000 đ',
        meaning: 'Cộng/trừ tự động vào phiếu lương chi tiết của từng giáo viên, nhân viên.',
      },
      {
        name: 'Số tài khoản & Ngân hàng nhận lương',
        required: false,
        example: 'Vietcombank · 0011004567890',
        meaning: 'Xuất danh sách chi trả lương chuyển khoản nhanh cho Kế toán sau khi Hiệu trưởng duyệt.',
      },
    ],
    tips: [
      'Nhân sự quên quét vân tay có thể gửi "Đề nghị bù công" kèm lý do tại mục Chấm công; HR/Hiệu trưởng duyệt xong công sẽ tự động cập nhật sang bảng lương.',
    ],
  },

  // =========================================================================
  // 4. GIÁO VIÊN & BẢO MẪU
  // =========================================================================
  {
    id: 'teacher-attendance-pickup',
    roles: ['teacher', 'admin', 'principal'],
    routePrefixes: ['/attendance', '/dashboard'],
    title: 'Điểm danh Đón trẻ Buổi sáng & Bàn giao Trả trẻ Buổi chiều',
    purpose:
      'Ghi nhận nhanh trạng thái chuyên cần của từng bé trong lớp, đồng bộ tức thời quân số sang Bếp ăn bán trú và thông báo cho Phụ huynh.',
    howToAddTitle: 'Cách điểm danh lớp hằng ngày',
    steps: [
      'Từ Tổng quan lớp học hoặc menu "Điểm danh & Trả trẻ", chọn Lớp phụ trách.',
      'Mặc định danh sách hiển thị toàn bộ học sinh của lớp: bấm chọn trạng thái từng bé ("Có mặt", "Đi muộn", "Có phép", "Vắng mặt") hoặc bấm "Đánh dấu tất cả Có mặt" rồi chỉnh các bé nghỉ.',
      'Nhập ghi chú ngắn nếu cần (VD: "Mẹ xin đến muộn 8h30 tiêm phòng", "Bé hơi sổ mũi nhờ cô theo dõi") rồi bấm "Lưu điểm danh".',
    ],
    fields: [
      {
        name: 'Trạng thái chuyên cần (4 mức)',
        required: true,
        example: 'Có mặt / Đi muộn / Có phép / Vắng mặt',
        meaning: '"Có mặt" và "Đi muộn" được tính vào suất ăn bán trú trong ngày của Bếp; "Có phép" (đã duyệt đơn nghỉ) sẽ được Kế toán tự động khấu trừ/hoàn tiền ăn cuối tháng.',
      },
      {
        name: 'Ghi chú đón/trả trẻ & Nhiệt độ',
        required: false,
        example: '36.6°C · Bà nội đưa đến lớp',
        meaning: 'Lưu vết sức khỏe đầu ngày của bé và hiển thị minh bạch trên ứng dụng của bố mẹ.',
      },
    ],
    tips: [
      'Hãy hoàn tất điểm danh sáng trước Giờ chốt bếp của trường (thường là 08:00) để Bếp trưởng chốt chính xác số suất nấu.',
    ],
  },

  {
    id: 'teacher-daily-care',
    roles: ['teacher', 'parent'],
    routePrefixes: ['/daily-care', '/parent-care', '/messages'],
    title: 'Ghi Sổ Chăm sóc Lớp Hằng ngày & Gửi Thông báo Đa lớp',
    purpose:
      'Giúp giáo viên ghi nhật ký sinh hoạt cho cả lớp chỉ trong 1 phút (kèm lưu ý riêng cho từng bé cần chú ý) và gửi thông báo chung tới phụ huynh một hoặc nhiều lớp.',
    howToAddTitle: 'Cách ghi sổ chăm sóc lớp & gửi thông báo cho phụ huynh',
    steps: [
      'Vào menu "Sổ chăm sóc lớp", tại khung "Chọn lớp ghi sổ": bấm vào thẻ lớp cần ghi (chấm xanh lá báo lớp đã lưu sổ hôm nay, chấm vàng là chưa ghi).',
      'Điền hoặc bấm chọn nhanh các mẫu câu gợi ý cho 4 mục: Hoạt động học tập, Tình hình ăn uống, Giấc ngủ trưa và Sức khỏe – Vệ sinh.',
      'Nếu lớp có bé cần nhắn riêng cho bố mẹ (VD: ăn ít hơn mọi ngày), tích chọn tên bé ở phần "Gắn lưu ý riêng" rồi bấm "Lưu sổ chăm sóc lớp".',
      'Để gửi thông báo dặn dò chung: chuyển sang tab "2. Gửi Thông Báo Chung Cho Phụ Huynh", tích chọn 1 hoặc nhiều lớp, chọn mẫu nhanh (VD: Giữ ấm giao mùa) và bấm "Gửi thông báo".',
    ],
    fields: [
      {
        name: 'Lớp nhận & Ngày ghi sổ',
        required: true,
        example: 'Lớp MGB3A · 02/12/2026',
        meaning: 'Nếu lớp đã có cô chủ nhiệm hoặc bảo mẫu ghi trước đó trong ngày, hệ thống tự động nạp lại bản ghi để hai cô bổ sung tiếp mà không bao giờ ghi đè mất dữ liệu của nhau.',
      },
      {
        name: '4 mục sinh hoạt (Hoạt động, Ăn uống, Giấc ngủ, Sức khỏe)',
        required: true,
        example: 'Các con ăn hết suất, ngủ sâu giấc 11h30–14h00',
        meaning: 'Tất cả phụ huynh có con trong lớp đều nhận được thông tin sinh hoạt chung này.',
      },
      {
        name: 'Lưu ý riêng từng học sinh (Private Student Note)',
        required: false,
        example: 'Bé Gia Hân: Hôm nay con ăn suất thay thế canh rau ngót rất ngoan',
        meaning: 'Bảo mật riêng tư: chỉ bố mẹ của đúng bé được gắn thẻ mới nhìn thấy dòng lưu ý riêng này!',
      },
    ],
    tips: [
      'Có thể bấm nút "Dùng lại nội dung" từ lịch sử các ngày trước để tiết kiệm thời gian nhập liệu cho giáo viên.',
    ],
  },

  // =========================================================================
  // 5. BẾP ĂN BÁN TRÚ & DINH DƯỠNG 24H (CHEF)
  // =========================================================================
  {
    id: 'chef-nutrition-inventory-sample',
    roles: ['chef', 'principal', 'admin', 'teacher'],
    routePrefixes: ['/kitchen', '/nutrition'],
    title: 'Thực đơn Tuần, Kho Nguyên liệu FEFO & Lưu mẫu Thức ăn 24h (QĐ 1246/BYT)',
    purpose:
      'Quản lý khép kín quy trình bếp mầm non: Chốt suất nấu hôm nay -> Lập thực đơn tuần kiểm soát Kcal & Dị ứng -> Nhập xuất kho theo hạn dùng -> Lưu mẫu đối chứng 24h.',
    howToAddTitle: 'Cách thêm món, lập thực đơn tuần, nhập kho & ghi sổ lưu mẫu 24h',
    steps: [
      'Thêm món ăn mới: Vào "Bếp ăn & Bán trú -> Danh mục Món ăn", bấm "+ Thêm món ăn", nhập Tên món, Bữa ăn, Năng lượng (Kcal) và tích chọn Nhóm chất gây dị ứng (nếu có).',
      'Lập thực đơn tuần: Tại tab "Thực đơn Tuần", chọn Tuần áp dụng -> bấm "Lập / Chỉnh sửa Thực đơn", chọn món cho Bữa sáng, Bữa trưa, Bữa xế từ Thứ 2 đến Thứ 6 (có thể áp dụng đồng loạt cho các lớp) -> bấm "Gửi trình Hiệu trưởng duyệt".',
      'Nhập kho thực phẩm: Tại tab "Kho Thực phẩm & Hạn dùng", bấm "+ Nhập kho", chọn Nguyên liệu, Số lượng, Đơn giá, Mã lô và Hạn sử dụng.',
      'Ghi mẫu lưu 24h: Tại tab "Lưu mẫu 24h (QĐ 1246/BYT)", bấm "+ Ghi nhận mẫu lưu 24h", nhập Món lưu, Khối lượng mẫu, Nhiệt độ tủ bảo quản và Người niêm phong.',
    ],
    fields: [
      {
        name: 'Nhóm chất dị ứng của Món ăn',
        required: false,
        example: 'Giáp xác (tôm, cua) / Sữa / Trứng / Đậu phộng',
        meaning: 'Hệ thống tự động quét chéo với hồ sơ Y tế của toàn bộ học sinh trong trường để cảnh báo danh sách bé dị ứng và yêu cầu phương án món thay thế.',
      },
      {
        name: 'Số lượng, Mã lô (Lot) & Hạn sử dụng khi Nhập kho',
        required: true,
        example: 'Sữa tươi · 30 Lít · Hạn dùng: 05/12/2026 · Tủ mát',
        meaning: 'Áp dụng quy tắc FEFO (Hết hạn trước – Xuất trước): tự động cảnh báo vàng khi lô hàng còn <= 3 ngày sử dụng và chặn xuất nhầm lô quá hạn.',
      },
      {
        name: 'Định lượng mẫu lưu & Nhiệt độ tủ (Chuẩn QĐ 1246/QĐ-BYT)',
        required: true,
        example: 'Món đặc >= 100g (Món lỏng >= 150ml) · Tủ mát 2°C – 8°C',
        meaning: 'Tuân thủ bắt buộc quy định An toàn thực phẩm Bộ Y tế: mẫu phải được niêm phong đủ tối thiểu 24 giờ hệ thống mới cho phép mở nút "Hủy mẫu an toàn".',
      },
    ],
    tips: [
      'Khi Hiệu trưởng bấm "Phê duyệt & Công bố" thực đơn tuần, thông báo sẽ tự động gửi xuống Bếp, Giáo viên các lớp và Cổng Phụ huynh.',
    ],
  },

  // =========================================================================
  // 6. KẾ TOÁN HỌC PHÍ & SỔ QUỸ (ACCOUNTANT)
  // =========================================================================
  {
    id: 'accountant-finance-cashbook',
    roles: ['accountant', 'admin', 'principal'],
    routePrefixes: ['/finance', '/accounting'],
    title: 'Biểu phí, Phát hành Hóa đơn Học phí, Thu tiền & Đối soát Sổ quỹ',
    purpose:
      'Tự động hóa chu kỳ thu học phí hằng tháng, tính khấu trừ tiền ăn ngày nghỉ phép, quản lý hoàn phí, đề nghị chi vận hành và khóa kỳ kế toán an toàn.',
    howToAddTitle: 'Cách lập hóa đơn đầu tháng, thu tiền học phí & lập đề nghị chi',
    steps: [
      'Thiết lập mức thu: Vào "Tài chính -> Biểu phí mẫu", khai báo Học phí cơ bản, Tiền ăn bán trú/ngày và Phụ phí theo từng khối lớp.',
      'Phát hành hóa đơn tháng: Chuyển sang tab "Lập học phí đầu tháng", chọn Kỳ thu (MM-YYYY) và Lớp học -> bấm "Xem trước bảng tính" (kiểm tra tự động trừ tiền ăn tháng trước) -> bấm "Phát hành hóa đơn".',
      'Thu tiền / Gạch nợ: Trong danh sách hóa đơn, bấm nút xanh "Thu tiền" trên dòng học sinh -> Nhập Số tiền thực nộp, Phương thức (Chuyển khoản / Tiền mặt) và Mã giao dịch -> Bấm "Xác nhận thu & In biên lai".',
      'Lập chi vận hành: Vào menu "Chi vận hành", bấm "+ Tạo đề nghị chi", nhập Nội dung chi, Số tiền, Nhóm chi phí và gửi Hiệu trưởng duyệt trước khi xuất quỹ.',
    ],
    fields: [
      {
        name: 'Kỳ thu học phí (MM-YYYY)',
        required: true,
        example: '12-2026 (Tháng 12/2026)',
        meaning: 'Mỗi học sinh chỉ có tối đa 1 hóa đơn chính trong một kỳ tháng để chống phát hành trùng lặp.',
      },
      {
        name: 'Khoản thu chung / Điều chỉnh hóa đơn (Giảm trừ / Phụ thu)',
        required: false,
        example: 'Giảm trừ anh chị em ruột: 300.000 đ · Lý do rõ ràng',
        meaning: 'Mọi thao tác giảm trừ hoặc phụ thu đều bắt buộc nhập Lý do chứng từ để lưu vết kiểm toán minh bạch.',
      },
      {
        name: 'Số tiền thu & Phương thức thanh toán',
        required: true,
        example: '4.400.000 đ · Chuyển khoản ngân hàng · Mã GD: FT26336...',
        meaning: 'Hỗ trợ cả thu đủ 1 lần hoặc thu nhiều đợt (Nộp một phần); tự động sinh Phiếu thu và ghi thẳng vào Sổ quỹ thu – chi.',
      },
      {
        name: 'Khóa sổ kỳ kế toán ( tại Đối soát thu – chi )',
        required: false,
        example: 'Chốt sổ Tháng 11/2026',
        meaning: 'Sau khi khóa kỳ kế toán của tháng, không ai có thể tự ý sửa/xóa chứng từ thu chi của tháng đó nữa.',
      },
    ],
    tips: [
      'Các khoản Hoàn trả học phí / tiền ăn luôn đi qua 2 bước kiểm soát chéo: Kế toán lập yêu cầu -> Hiệu trưởng phê duyệt -> Kế toán xác nhận chi tiền.',
    ],
  },

  // =========================================================================
  // 7. HIỆU TRƯỞNG PHÊ DUYỆT & ĐIỀU HÀNH
  // =========================================================================
  {
    id: 'principal-executive-approvals',
    roles: ['principal', 'admin'],
    routePrefixes: ['/principal', '/reports'],
    title: 'Sổ Điều hành Hiệu trưởng & Phê duyệt Chốt cuối Toàn trường',
    purpose:
      'Tổng hợp mọi chỉ số sống còn của nhà trường trên một màn hình duy nhất (Sĩ số đi học hôm nay, Thực thu học phí, Công nợ, Quỹ lương) và xử lý hàng đợi chờ Hiệu trưởng duyệt.',
    howToAddTitle: 'Cách kiểm tra & phê duyệt hồ sơ trình ký',
    steps: [
      'Tại màn hình "Điều hành & Phê duyệt", quan sát khối "Hồ sơ chờ phê duyệt chốt cuối" ở ngay đầu trang (hiển thị số lượng Bảng lương, Hoàn phí, Chi vận hành, Đơn nghỉ phép đang chờ).',
      'Bấm "Mở duyệt ngay →" vào từng hạng mục để xem chi tiết chứng từ, số tiền và lý do đề xuất.',
      'Nhập Ghi chú phê duyệt (hoặc lý do từ chối để bộ phận lập chỉnh sửa lại) rồi bấm "Phê duyệt".',
    ],
    fields: [
      {
        name: 'Kỳ báo cáo điều hành (Tháng/Năm)',
        required: true,
        example: 'Tháng 12/2026',
        meaning: 'Đồng bộ toàn bộ biểu đồ Thu – Chi – Công nợ, biến động học sinh nhập học/nghỉ học và quỹ lương theo đúng tháng đang chọn.',
      },
      {
        name: 'Ý kiến phê duyệt / Lý do hoàn trả hồ sơ',
        required: false,
        example: 'Đồng ý duyệt chi mua bổ sung học cụ lớp MGB3A',
        meaning: 'Ghi nhận chữ ký số nội bộ của Hiệu trưởng kèm thời gian duyệt vào Nhật ký kiểm toán nhà trường.',
      },
    ],
    tips: [
      'Bấm nút "In báo cáo" trên góc phải để xuất bản tổng hợp sạch đẹp phục vụ họp Hội đồng nhà trường hằng tháng.',
    ],
  },

  // =========================================================================
  // 8. BẢO VỆ TRỰC CỔNG & PHỤ HUYNH ĐÓN TRẺ QR
  // =========================================================================
  {
    id: 'parent-guard-pickup-portal',
    roles: ['parent', 'guard', 'admin', 'principal'],
    routePrefixes: ['/parent-dashboard', '/parent-portal', '/pickups', '/guard'],
    title: 'Cổng Phụ huynh Đa Bé, Xin nghỉ phép & Đăng ký Người đón Ủy quyền An toàn',
    purpose:
      'Kết nối chặt chẽ Phụ huynh – Giáo viên – Bảo vệ cổng trường: bố mẹ theo dõi nhiều bé trên 1 tài khoản, xin nghỉ phép online và đăng ký danh sách người thân được phép đón trẻ chống đón nhầm.',
    howToAddTitle: 'Cách Phụ huynh đăng ký người đón, gửi đơn nghỉ & Nhà trường xác nhận trả trẻ',
    steps: [
      'Chuyển đổi giữa các con (dành cho phụ huynh có 2–3 bé học cùng trường): Bấm chọn thẻ tên bé ở ngay đầu trang Cổng Phụ huynh.',
      'Đăng ký người được phép đón bé: Vào menu "Đăng ký người đón trẻ", điền Họ tên người đón, Mối quan hệ (Ông, Bà, Cô, Chú...), Số điện thoại, CCCD, Biển số xe -> Bấm "Lưu & Gửi duyệt người đón".',
      'Báo đón hôm nay / Gửi đơn xin nghỉ: Chọn Người đón + Giờ đón dự kiến (hoặc vào tab "Xin nghỉ & phản hồi" chọn Từ ngày – Đến ngày và Lý do nghỉ rồi bấm Gửi đơn).',
      'Tại cổng trường (Vai trò Bảo vệ / Giáo viên): Mở danh sách đón trả trẻ, đối chiếu CCCD / thông tin người đón ủy quyền (hoặc bấm xác thực OTP qua SĐT phụ huynh nếu người nhà đón đột xuất) rồi bấm "Đối chiếu & Bàn giao".',
    ],
    fields: [
      {
        name: 'Họ tên, Số điện thoại & Quan hệ của Người đón',
        required: true,
        example: 'Ông Trần Văn Bình · 0913456789 · Ông nội',
        meaning: 'Danh sách người thân đã được phụ huynh ủy quyền hợp lệ; giáo viên và bảo vệ dựa vào đây để đối chiếu trước khi giao bé.',
      },
      {
        name: 'Loại phương tiện & Biển số xe (tùy chọn)',
        required: false,
        example: 'Xe máy · 29B1-686.88',
        meaning: 'Hỗ trợ Bảo vệ cổng trường nhận diện nhanh phương tiện của phụ huynh giờ cao điểm tan tầm.',
      },
      {
        name: 'Mã OTP Ủy quyền Đón đột xuất (4 số cuối CCCD + OTP)',
        required: false,
        example: 'CCCD cuối: 6789 + Mã OTP 6 số gửi tới bố/mẹ',
        meaning: 'Cơ chế bảo vệ 2 lớp khi người thân chưa đăng ký trước đến đón: bắt buộc bố/mẹ đọc mã OTP xác nhận mới được bàn giao trẻ.',
      },
      {
        name: 'Từ ngày – Đến ngày & Lý do xin nghỉ phép',
        required: true,
        example: '03/12/2026 – 04/12/2026 · Bé đi khám răng định kỳ',
        meaning: 'Khi gửi đơn trước giờ chốt bếp và được duyệt, bé được tính "Nghỉ có phép" để Bếp giảm suất nấu và Kế toán hoàn tiền ăn.',
      },
    ],
    tips: [
      'Mọi lượt bàn giao trẻ tại cổng đều lưu lại chính xác Giờ đón, Người đón và Nhân sự xác nhận để nhà trường và phụ huynh tra cứu bất cứ lúc nào.',
    ],
  },
];

/**
 * Tìm bài hướng dẫn phù hợp nhất với đường dẫn hiện tại và vai trò đang đăng nhập.
 * @param {string} pathname
 * @param {string} role
 */
export function resolveActiveGuide(pathname = '/', role = '') {
  const cleanPath = String(pathname || '/').trim();
  const normalizedRole = String(role || '').toLowerCase();

  // Ưu tiên khớp cả route prefix lẫn vai trò hiện tại
  const exactRoleAndRoute = FEATURE_GUIDES.find(
    (g) =>
      g.roles.includes(normalizedRole) &&
      g.routePrefixes.some((prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`) || cleanPath.startsWith(`${prefix}?`))
  );
  if (exactRoleAndRoute) return exactRoleAndRoute;

  // Khớp theo route prefix
  const byRoute = FEATURE_GUIDES.find((g) =>
    g.routePrefixes.some((prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`))
  );
  if (byRoute) return byRoute;

  // Khớp bài đầu tiên của vai trò
  const byRole = FEATURE_GUIDES.find((g) => g.roles.includes(normalizedRole));
  return byRole || FEATURE_GUIDES[0];
}

