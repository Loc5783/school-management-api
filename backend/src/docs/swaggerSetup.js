'use strict';

/**
 * @fileoverview Khởi tạo & gắn giao diện Tài liệu Kỹ thuật OpenAPI 3.0.3 (Swagger UI v3.0) + Từ điển Cơ sở dữ liệu 7 Phân vùng.
 *
 * Thiết kế giao diện:
 * - Đồng bộ 100% bảng màu Thương hiệu Hoa Nắng School (Nền Kem nắng ấm `#FAF2DD` / `#FFFDF6`, Xanh lá rừng `#165B2B -> #237B3D`, Vàng nắng `#F59E0B`, chữ Navy `#21365A` tương phản cao).
 * - Khóa triệt để xung đột `html.dark-mode` của Swagger UI v5 trên Windows/macOS Dark Mode.
 * - Bố cục thẻ gọn gàng (`max-width: 1260px`), thanh công cụ dính phía trên (Sticky Header), ngăn hướng dẫn thu gọn `<details>`
 *   giúp danh sách 15 phân hệ API hiển thị ngay trong tầm mắt mà không phải cuộn trang dài.
 *
 * Đường dẫn truy cập (mặc định cổng 5001):
 * - `GET /api-docs` hoặc `GET /api/docs`: Giao diện trực quan Swagger UI.
 * - `GET /api-docs.json` hoặc `GET /api/openapi.json`: Đặc tả JSON OpenAPI 3.0.3 chuẩn cho Postman / Insomnia / Apidog.
 * - `GET /api/docs/database`: Từ điển cấu trúc 7 Phân vùng Database, khóa ngoại (`ref`) và chỉ mục (`indexes`).
 */

const swaggerUi = require('swagger-ui-express');
const { introspectAllDatabaseModels } = require('./mongooseSchemaConverter');
const { isStrictProductionMode } = require('../config/productionSecurityGuard');
const { verifySaasToken } = require('../saas/utils/saasJwt');
const { swaggerPathsPart1 } = require('./swaggerPathsPart1');
const { swaggerPathsPart2 } = require('./swaggerPathsPart2');
const { swaggerPathsPart3 } = require('./swaggerPathsPart3');

let cachedSpec = null;
let cachedDbDictionary = null;
let cachedSwaggerUiMiddleware = null;

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);

/**
 * Đếm tổng số thao tác HTTP (GET/POST/PUT/PATCH/DELETE) đã khai báo trong `paths`.
 *
 * @param {Record<string, Object>} pathsObj
 * @returns {number}
 */
const countDocumentedOperations = (pathsObj) =>
  Object.values(pathsObj || {}).reduce(
    (sum, pathItem) => sum + Object.keys(pathItem || {}).filter((k) => HTTP_METHODS.has(k)).length,
    0
  );

/**
 * Sinh khối giới thiệu gọn gàng, trực quan (kết hợp HTML badges & ngăn thu gọn `<details>`) ngay đầu trang Swagger UI.
 *
 * @param {Array<Object>} databaseDictionary
 * @param {number} totalOperations
 * @returns {string}
 */
const buildDeveloperOverviewMarkdown = (databaseDictionary, totalOperations) => {
  const totalCollections = databaseDictionary.reduce((sum, z) => sum + z.collectionCount, 0);
  const zoneRows = databaseDictionary
    .map((z) => {
      const sampleModels = z.collections
        .slice(0, 6)
        .map((c) => `<code>${c.modelName}</code>`)
        .join(', ');
      const extra = z.collectionCount > 6 ? ` <em>(+${z.collectionCount - 6} bảng khác)</em>` : '';
      return `<tr><td><strong>${z.zoneTitle}</strong></td><td style="text-align:center"><span class="hn-zone-count">${z.collectionCount} bảng</span></td><td>${sampleModels}${extra}</td></tr>`;
    })
    .join('');

  return [
    '<div class="hn-overview-subtitle">Tài liệu kỹ thuật chính thức dành cho lập trình viên <strong>Backend, Frontend &amp; Mobile</strong> tích hợp hệ thống <strong>Quản lý Trường Mầm non Đa Trường &amp; Đa Phân hiệu (Kindexa v3.0)</strong>.</div>',
    '',
    '<div class="hn-stat-strip">',
    '  <div class="hn-stat-chip"><span class="hn-stat-num">15</span><span class="hn-stat-lbl">Phân hệ API Nghiệp vụ</span></div>',
    `  <div class="hn-stat-chip"><span class="hn-stat-num">${totalOperations}</span><span class="hn-stat-lbl">API Endpoints Đặc tả</span></div>`,
    `  <div class="hn-stat-chip"><span class="hn-stat-num">${totalCollections}</span><span class="hn-stat-lbl">Bảng MongoDB (Schemas)</span></div>`,
    '  <div class="hn-stat-chip"><span class="hn-stat-num">7</span><span class="hn-stat-lbl">Phân vùng Kiến trúc (Zones)</span></div>',
    '</div>',
    '',
    '<div class="hn-quick-links">',
    '  <a class="hn-quick-btn hn-quick-btn-primary" href="/api-docs.json" target="_blank" rel="noreferrer">⬇ Tải OpenAPI JSON (Postman / Apidog)</a>',
    '  <a class="hn-quick-btn" href="/api/docs/database" target="_blank" rel="noreferrer">🗄 Xem Từ điển Database JSON (7 Zones)</a>',
    '  <a class="hn-quick-btn" href="/api/health" target="_blank" rel="noreferrer">💚 Kiểm tra /api/health</a>',
    '</div>',
    '',
    '<details class="hn-guide-card">',
    '  <summary>🔐 Hướng dẫn Đăng nhập nhanh &amp; Gắn JWT Token gọi thử API (Bấm để mở)</summary>',
    '  <div class="hn-guide-body">',
    '    <ol>',
    '      <li><strong>Admin Tổng Đa Trường:</strong> Mở mục <code>01. Xác thực &amp; Phiên đăng nhập</code> → gọi <code>POST /api/auth/login</code> với <code>{ "schoolCode": "", "username": "admin", "password": "&lt;mat-khau-quan-tri&gt;" }</code> (để trống <code>schoolCode</code>).</li>',
    '      <li><strong>Tài khoản từng Trường (School Workspace):</strong> Gọi <code>POST /api/auth/login</code> kèm mã trường: <code>{ "schoolCode": "KINDEXA-A", "username": "admin", "password": "&lt;mat-khau-truong&gt;" }</code>.</li>',
    '      <li><strong>Phụ huynh học sinh:</strong> Đăng nhập tại <code>POST /api/auth/login</code> bằng <code>schoolCode</code> + <code>username = Số điện thoại / Email</code> + mật khẩu trên Phiếu bàn giao.</li>',
    '      <li>Sao chép giá trị <code>token</code> trong kết quả JSON → bấm nút <strong>Authorize</strong> màu xanh lá bên dưới → dán Token vào ô <code>BearerAuth</code> → bấm <strong>Authorize</strong>.</li>',
    '    </ol>',
    '    <div class="hn-response-hint">',
    '      <strong>Chuẩn JSON trả về &amp; Múi giờ:</strong> Toàn bộ nghiệp vụ điểm danh, suất ăn, chấm công và học phí thống nhất theo múi giờ <code>Asia/Ho_Chi_Minh</code> (UTC+7). Thành công (<code>200/201</code>): <code>{ "success": true, "message": "...", "data": { ... }, "pagination": { ... } }</code> · Lỗi nghiệp vụ (<code>400/401/403/404/409/422</code>): <code>{ "success": false, "message": "Thông báo tiếng Việt rõ ràng" }</code>.',
    '    </div>',
    '  </div>',
    '</details>',
    '',
    '<details class="hn-guide-card">',
    `  <summary>🗄️ Sơ đồ 7 Phân vùng Cơ sở dữ liệu MongoDB (${totalCollections} Collections &amp; Quy tắc Multi-Tenant — Bấm để xem)</summary>`,
    '  <div class="hn-guide-body">',
    '    <p style="margin:0 0 10px">Toàn bộ mô hình dữ liệu thực tế được tự động đồng bộ xuống mục <strong>Schemas</strong> ở cuối trang (bắt đầu bằng tiền tố <code>DB_*</code>), bao gồm kiểu dữ liệu, <code>enum</code>, khóa ngoại (<code>ref</code>) và <code>Indexes</code>.</p>',
    '    <table class="hn-zone-table">',
    '      <thead><tr><th>Phân vùng kiến trúc (Zone)</th><th style="width:110px;text-align:center">Số bảng</th><th>Các bảng tiêu biểu</th></tr></thead>',
    `      <tbody>${zoneRows}</tbody>`,
    '    </table>',
    '    <div class="hn-tenant-alert"><strong>Quy tắc Cách ly Multi-Tenant bắt buộc:</strong> Mọi bản ghi nghiệp vụ của trường đều gắn khóa <code>tenantId</code> (<code>ObjectId</code> trỏ tới <code>Tenant</code>); dữ liệu mẫu chuẩn toàn hệ thống (Món ăn mẫu, Thực đơn mẫu của Admin Tổng) mang cờ <code>isSystemDefault: true, tenantId: null</code>. Hệ thống luôn trích xuất <code>tenantId</code> từ JWT Token đã xác thực, tuyệt đối không tin tưởng <code>tenantId</code> thô gửi từ Client.</div>',
    '  </div>',
    '</details>'
  ].join('\n');
};

/**
 * Xây dựng và lưu bộ nhớ đệm đặc tả OpenAPI 3.0.3 hoàn chỉnh.
 */
const getOpenApiSpecAndDictionary = () => {
  if (cachedSpec && cachedDbDictionary) {
    return { spec: cachedSpec, databaseDictionary: cachedDbDictionary };
  }

  const { dbSchemas, databaseDictionary } = introspectAllDatabaseModels();
  cachedDbDictionary = databaseDictionary;

  const mergedPaths = {
    ...swaggerPathsPart1,
    ...swaggerPathsPart2,
    ...swaggerPathsPart3
  };
  const totalOperations = countDocumentedOperations(mergedPaths);

  cachedSpec = {
    openapi: '3.0.3',
    info: {
      title: 'Tài liệu API & Cơ sở dữ liệu — Hệ thống Quản lý Trường Mầm non Kindexa',
      version: '3.0.0',
      description: buildDeveloperOverviewMarkdown(databaseDictionary, totalOperations),
      contact: {
        name: 'Đội ngũ Phát triển Hệ thống Quản lý Mầm non Kindexa'
      }
    },
    servers: [
      {
        url: '/',
        description: 'Máy chủ hiện tại (Tự động theo IP LAN / Localhost / Domain HTTPS đang mở)'
      },
      {
        url: 'http://localhost:5001',
        description: 'Máy chủ Localhost chuẩn (Cổng 5001)'
      }
    ],
    tags: [
      { name: '00. Hệ thống & Từ điển Database', description: 'Kiểm tra trạng thái máy chủ & tra cứu cấu trúc 7 phân vùng Database' },
      { name: '01. Xác thực & Phiên đăng nhập (Auth)', description: 'Đăng nhập hợp nhất 1 luồng, hồ sơ cá nhân, đổi mật khẩu & đăng xuất an toàn' },
      { name: '02. Quản trị Tổng Đa Trường (SuperAdmin)', description: 'Điều hành chuỗi trường, Gói Nền/Add-on, Báo cáo ARR & Thư viện Dinh dưỡng Chuẩn Hệ thống' },
      { name: '03. Trường, Phân hiệu & Tài khoản (System)', description: 'Quản lý Phân hiệu, Tài khoản nội bộ, Phiếu bàn giao & Tự động gộp TK Phụ huynh' },
      { name: '04. Lớp học (Classrooms)', description: 'Quản lý lớp Nhà trẻ (từ 6 tháng tuổi) & Mẫu giáo, phân hiệu và giáo viên chủ nhiệm' },
      { name: '05. Học sinh, Y tế & Nhập Excel (Students)', description: 'Hồ sơ học sinh, BHYT, nhóm máu, sổ tiêm chủng, tăng trưởng tháng, chuyển lớp & nhập Excel' },
      { name: '06. Điểm danh & Đơn xin nghỉ học (Attendance)', description: 'Điểm danh lớp, Kiosk thẻ RFID/QR, báo cáo vắng mặt & duyệt/hủy đơn xin nghỉ học' },
      { name: '07. Đón trả trẻ 1 chạm & Trực cổng (Pickups & Guard)', description: 'Trả trẻ 1 chạm tại lớp, hoàn tác, quét QR đón trẻ, xác thực OTP & nghiệp vụ Bảo vệ cổng trường' },
      { name: '08. Nhân sự, Phân công & Bảng lương (HR & Payroll)', description: 'Hồ sơ nhân sự, lịch phân công/dạy thay, đơn nghỉ phép, bảng lương 3 bước & nhật ký kiểm toán' },
      { name: '09. Chấm công Nhân sự & Máy Hikvision (Timekeeping)', description: 'Chấm công Vào/Ra ca trên Web & Kiosk, đơn công bù, đồng bộ 2 chiều máy Hikvision ISAPI & Connector' },
      { name: '10. Tài chính, Học phí, Sổ quỹ & Khóa kỳ (Finance)', description: 'Biểu phí, hóa đơn trừ tiền ăn nghỉ phép, thu tiền, hoàn phí, chi vận hành, sổ quỹ & khóa kỳ kế toán' },
      { name: '11. Bếp ăn, Thực đơn & An toàn Thực phẩm (Nutrition)', description: 'Thực đơn mẫu dinh dưỡng (Kcal/P-L-G), món ăn, dị ứng, chia suất ăn, lưu mẫu 24h, kiểm thực 3 bước & kho bếp' },
      { name: '12. Mua sắm & Cơ sở vật chất (Procurement & Assets)', description: 'Danh mục tài sản, nhật ký bảo trì, đề xuất mua sắm & đơn đặt hàng nhà cung cấp' },
      { name: '13. Thông báo, Tin nhắn & Phản hồi (Communication)', description: 'Thông báo realtime, Sổ chăm sóc lớp hàng ngày, bản tin lớp, chat 1–1 & duyệt sửa hồ sơ' },
      { name: '14. Báo cáo Điều hành & Thống kê (Reports)', description: 'Dashboard tổng quan, Sổ điều hành Hiệu trưởng, phiếu giao việc & kho báo cáo định kỳ' }
    ],
    security: [{ BearerAuth: [] }],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Dán JWT Token nhận được từ `/api/auth/login` (từng trường) hoặc `/api/multi-school/login` (Admin Tổng)'
        }
      },
      schemas: {
        ApiErrorResponse: {
          title: 'Chuẩn Phản hồi Lỗi (Error Envelope)',
          type: 'object',
          required: ['success', 'message'],
          properties: {
            success: { type: 'boolean', example: false },
            message: { type: 'string', description: 'Thông báo lỗi tiếng Việt rõ ràng', example: 'Dữ liệu nhập vào chưa hợp lệ.' }
          }
        },
        ApiMessageResponse: {
          title: 'Chuẩn Phản hồi Thông báo Thành công',
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            message: { type: 'string', example: 'Thao tác thành công' }
          }
        },
        ApiSuccessAny: {
          title: 'Chuẩn Phản hồi Thành công Chung (Data Envelope)',
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            message: { type: 'string', example: 'Thành công' },
            data: { type: 'object', additionalProperties: true }
          }
        },
        PaginationMeta: {
          title: 'Thông tin Phân trang Chuẩn (Pagination)',
          type: 'object',
          properties: {
            page: { type: 'integer', description: 'Trang hiện tại (bắt đầu từ 1)', example: 1 },
            limit: { type: 'integer', description: 'Số bản ghi tối đa mỗi trang', example: 20 },
            total: { type: 'integer', description: 'Tổng số bản ghi khớp bộ lọc', example: 145 },
            totalPages: { type: 'integer', description: 'Tổng số trang', example: 8 }
          }
        },
        ...dbSchemas
      }
    },
    paths: mergedPaths
  };

  return { spec: cachedSpec, databaseDictionary: cachedDbDictionary };
};

/**
 * Script khởi chạy nhẹ phía trình duyệt:
 * 1. Tắt tự động lớp `dark-mode` của Swagger UI v5 để giao diện luôn sáng rõ, tương phản cao trên mọi máy Windows/macOS.
 * 2. Gắn thanh điều hướng nhanh (Sticky Topbar) chuẩn thương hiệu Hoa Nắng và Việt hóa ô tìm kiếm phân hệ.
 */
const CUSTOM_SWAGGER_JS = `
(function () {
  function enforceCleanLightTheme() {
    var root = document.documentElement;
    if (root && root.classList.contains('dark-mode')) {
      root.classList.remove('dark-mode');
    }
  }
  enforceCleanLightTheme();
  try {
    var obs = new MutationObserver(enforceCleanLightTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  } catch (e) {}

  function enhanceSwaggerDom() {
    enforceCleanLightTheme();
    if (!document.getElementById('hn-swagger-navbar')) {
      var bar = document.createElement('div');
      bar.id = 'hn-swagger-navbar';
      bar.innerHTML =
        '<div class="hn-nav-inner">' +
          '<div class="hn-nav-brand">' +
            '<span class="hn-brand-dot">🌱</span>' +
            '<span><strong>Kindexa v3.0</strong> · Cổng Tài liệu API &amp; Từ điển Database</span>' +
          '</div>' +
          '<div class="hn-nav-actions">' +
            '<a href="#/" onclick="window.scrollTo({top:0,behavior:\\'smooth\\'});return false;">Danh sách API</a>' +
            '<a href="#models" onclick="var m=document.querySelector(\\'.swagger-ui section.models\\');if(m){m.scrollIntoView({behavior:\\'smooth\\'});}return false;">Bảng Database (Schemas)</a>' +
            '<a href="/api-docs.json" target="_blank" rel="noreferrer">OpenAPI JSON</a>' +
            '<a href="/dashboard">Về Trang Quản Trị ↗</a>' +
          '</div>' +
        '</div>';
      document.body.insertBefore(bar, document.body.firstChild);
    }

    var filterInput = document.querySelector('.swagger-ui .filter .operation-filter-input');
    if (filterInput && !filterInput.dataset.viReady) {
      filterInput.dataset.viReady = '1';
      filterInput.placeholder = '🔍 Nhập tên phân hệ để lọc nhanh (VD: Học sinh, Chấm công, Hikvision, Bếp ăn, Học phí, Báo cáo...)';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      enhanceSwaggerDom();
      setTimeout(enhanceSwaggerDom, 400);
      setTimeout(enhanceSwaggerDom, 1200);
    });
  } else {
    enhanceSwaggerDom();
    setTimeout(enhanceSwaggerDom, 400);
    setTimeout(enhanceSwaggerDom, 1200);
  }
})();
`;

const CUSTOM_SWAGGER_CSS = `
  /* 1. Nền Kem Nắng Ấm Hoa Nắng, chống hoàn toàn xung đột màu tối của trình duyệt */
  html, body, html.dark-mode, html.dark-mode body {
    background: #FAF2DD !important;
    color: #21365A !important;
    color-scheme: light !important;
    font-family: 'Plus Jakarta Sans', 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif !important;
    margin: 0;
  }
  .swagger-ui, html.dark-mode .swagger-ui {
    background: transparent !important;
    color: #21365A !important;
    font-family: 'Plus Jakarta Sans', 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif !important;
  }
  .swagger-ui .topbar { display: none !important; }

  /* 2. Thanh điều hướng dính trên cùng (Sticky Topbar Xanh Rừng Hoa Nắng) */
  #hn-swagger-navbar {
    position: sticky;
    top: 0;
    z-index: 1000;
    background: linear-gradient(135deg, #165B2B 0%, #237B3D 60%, #2D8E47 100%);
    color: #ffffff;
    box-shadow: 0 4px 18px rgba(22, 91, 43, 0.20);
    border-bottom: 1px solid rgba(200, 242, 138, 0.28);
  }
  #hn-swagger-navbar .hn-nav-inner {
    max-width: 1260px;
    margin: 0 auto;
    padding: 12px 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }
  #hn-swagger-navbar .hn-nav-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 15px;
    color: #FFFDF6;
  }
  #hn-swagger-navbar .hn-brand-dot {
    width: 30px;
    height: 30px;
    border-radius: 10px;
    background: #EFFBD9;
    border: 1px solid #B5E67A;
    color: #165B2B;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 16px;
    font-weight: 700;
  }
  #hn-swagger-navbar .hn-nav-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  #hn-swagger-navbar .hn-nav-actions a {
    color: #FFFDF6;
    text-decoration: none;
    font-size: 13px;
    font-weight: 700;
    padding: 6px 13px;
    border-radius: 10px;
    background: rgba(255, 253, 246, 0.14);
    border: 1px solid rgba(255, 253, 246, 0.22);
    transition: background 0.15s ease, transform 0.15s ease;
  }
  #hn-swagger-navbar .hn-nav-actions a:hover {
    background: #C8F28A;
    border-color: #96DF52;
    color: #155728;
  }

  /* 3. Khung căn giữa gọn gàng */
  .swagger-ui .wrapper {
    max-width: 1260px !important;
    margin: 0 auto !important;
    padding: 0 24px !important;
  }

  /* 4. Khối Header Giới thiệu (Hero Card Đồi Cỏ Nắng Sớm) */
  .swagger-ui .information-container.wrapper {
    padding-top: 22px !important;
  }
  .swagger-ui .info {
    margin: 0 0 16px 0 !important;
    background: linear-gradient(180deg, #FFFDF6 0%, #FCF5E3 100%) !important;
    border: 1.5px solid #DFD3B6 !important;
    border-top: 4px solid #237B3D !important;
    border-radius: 18px !important;
    padding: 24px 28px !important;
    box-shadow: 0 6px 20px rgba(92, 70, 28, 0.06) !important;
  }
  .swagger-ui .info .title {
    font-size: 23px !important;
    font-weight: 800 !important;
    color: #183629 !important;
    letter-spacing: -0.01em !important;
    display: flex !important;
    align-items: center !important;
    flex-wrap: wrap !important;
    gap: 10px !important;
    margin-bottom: 8px !important;
  }
  .swagger-ui .info .title small {
    background: #237B3D !important;
    border-radius: 8px !important;
    padding: 3px 9px !important;
    top: 0 !important;
  }
  .swagger-ui .info .title small.version-stamp {
    background: #D97706 !important;
  }
  .hn-overview-subtitle {
    font-size: 14px;
    color: #3E5263;
    line-height: 1.6;
    margin-bottom: 14px;
  }
  .hn-stat-strip {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
    gap: 10px;
    margin: 12px 0 14px;
  }
  .hn-stat-chip {
    background: #FFFDF8;
    border: 1px solid #DFD3B6;
    border-radius: 12px;
    padding: 11px 15px;
    display: flex;
    align-items: baseline;
    gap: 10px;
  }
  .hn-stat-num {
    font-size: 21px;
    font-weight: 800;
    color: #1B6B32;
  }
  .hn-stat-lbl {
    font-size: 13px;
    font-weight: 700;
    color: #21365A;
  }
  .hn-quick-links {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 14px;
  }
  .hn-quick-btn {
    display: inline-flex;
    align-items: center;
    padding: 8px 14px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 700;
    text-decoration: none !important;
    background: #FFFDF6;
    color: #21365A !important;
    border: 1.5px solid #DFD3B6;
    transition: all 0.15s ease;
  }
  .hn-quick-btn:hover {
    background: #EFFBD9;
    border-color: #82D62E;
    color: #165B2B !important;
  }
  .hn-quick-btn-primary {
    background: linear-gradient(135deg, #2D8E47 0%, #1F7337 100%);
    color: #FFFFFF !important;
    border-color: #1F7337;
  }
  .hn-quick-btn-primary:hover {
    background: linear-gradient(135deg, #237B3D 0%, #165B2B 100%);
    color: #FFFFFF !important;
  }

  /* Ngăn hướng dẫn thu gọn <details> */
  details.hn-guide-card {
    background: #FAF3DF;
    border: 1px solid #DFD3B6;
    border-radius: 12px;
    margin-top: 10px;
    overflow: hidden;
  }
  details.hn-guide-card > summary {
    padding: 12px 16px;
    cursor: pointer;
    font-size: 13.5px;
    font-weight: 800;
    color: #183629;
    user-select: none;
    list-style: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  details.hn-guide-card > summary::-webkit-details-marker { display: none; }
  details.hn-guide-card > summary::after {
    content: '▾ Mở xem';
    font-size: 12px;
    font-weight: 700;
    color: #18622D;
    background: #EFFBD9;
    border: 1px solid #BCE784;
    padding: 3px 10px;
    border-radius: 8px;
  }
  details.hn-guide-card[open] > summary {
    border-bottom: 1px solid #DFD3B6;
    background: #EFFBD9;
  }
  details.hn-guide-card[open] > summary::after {
    content: '▴ Thu gọn';
    background: #FFFDF6;
  }
  .hn-guide-body {
    padding: 14px 18px;
    background: #FFFDF8;
    font-size: 13.5px;
    line-height: 1.65;
    color: #21365A;
  }
  .hn-guide-body ol {
    margin: 0 0 10px 18px;
    padding: 0;
  }
  .hn-guide-body li {
    margin-bottom: 6px;
    color: #21365A !important;
  }
  .hn-response-hint, .hn-tenant-alert {
    margin-top: 10px;
    padding: 10px 14px;
    border-radius: 10px;
    background: #EFFBD9;
    border: 1px solid #BCE784;
    color: #165B2B;
    font-size: 13px;
  }
  .hn-tenant-alert {
    background: #FFF5CC;
    border-color: #F2CE68;
    color: #784B00;
  }
  .hn-zone-table {
    width: 100%;
    border-collapse: collapse;
    margin: 8px 0;
    border: 1px solid #DFD3B6;
    border-radius: 10px;
    overflow: hidden;
  }
  .hn-zone-table th {
    background: #F5EDD8 !important;
    color: #183629 !important;
    font-weight: 800 !important;
    padding: 10px 12px !important;
    text-align: left;
    border-bottom: 1px solid #DFD3B6 !important;
    font-size: 13px !important;
  }
  .hn-zone-table td {
    padding: 9px 12px !important;
    border-bottom: 1px solid #ECE3CC !important;
    color: #21365A !important;
    font-size: 13px !important;
    background: #FFFDF8 !important;
  }
  .hn-zone-count {
    display: inline-block;
    background: #EFFBD9;
    border: 1px solid #BCE784;
    color: #18622D;
    font-weight: 800;
    font-size: 12px;
    padding: 2px 9px;
    border-radius: 999px;
  }

  /* Định dạng thẻ <code> sáng rõ, dễ đọc */
  .swagger-ui .markdown code,
  .swagger-ui .renderedMarkdown code,
  .hn-guide-body code {
    background: #EFFBD9 !important;
    color: #165B2B !important;
    padding: 2px 6px !important;
    border-radius: 6px !important;
    font-size: 12.5px !important;
    font-weight: 700 !important;
    border: 1px solid #C5E99B !important;
  }

  /* 5. Thanh chọn Server & Nút Authorize + Ô Tìm kiếm Lọc nhanh */
  .swagger-ui .scheme-container {
    background: #FFFDF6 !important;
    box-shadow: 0 3px 12px rgba(92, 70, 28, 0.05) !important;
    border: 1px solid #DFD3B6 !important;
    border-radius: 14px !important;
    max-width: 1212px !important;
    margin: 0 auto 14px !important;
    padding: 14px 20px !important;
  }
  .swagger-ui .scheme-container .schemes > label {
    color: #21365A !important;
    font-weight: 800 !important;
    font-size: 12.5px !important;
  }
  .swagger-ui select,
  .swagger-ui input[type=text],
  .swagger-ui input[type=search],
  .swagger-ui textarea {
    background: #FFFDF8 !important;
    color: #21365A !important;
    border: 1.5px solid #D9CEB4 !important;
    border-radius: 10px !important;
    font-size: 13.5px !important;
  }
  .swagger-ui .btn.authorize {
    background: linear-gradient(135deg, #2D8E47 0%, #1F7337 100%) !important;
    color: #ffffff !important;
    border-color: #1F7337 !important;
    border-radius: 10px !important;
    font-weight: 800 !important;
    padding: 8px 18px !important;
    box-shadow: 0 4px 12px rgba(35, 123, 61, 0.24) !important;
  }
  .swagger-ui .btn.authorize svg {
    fill: #ffffff !important;
  }
  .swagger-ui .filter-container {
    margin: 0 0 14px 0 !important;
  }
  .swagger-ui .filter .operation-filter-input {
    width: 100% !important;
    max-width: 100% !important;
    padding: 12px 16px !important;
    border: 1.5px solid #D9CEB4 !important;
    border-radius: 12px !important;
    background: #FFFDF8 !important;
    font-size: 14px !important;
    box-shadow: 0 2px 8px rgba(92, 70, 28, 0.04) !important;
  }
  .swagger-ui .filter .operation-filter-input:focus {
    border-color: #3EA63B !important;
    outline: none !important;
    box-shadow: 0 0 0 3px rgba(128, 214, 41, 0.22) !important;
  }

  /* 6. Danh sách 15 Nhóm Phân hệ API (Tag Cards) */
  .swagger-ui .opblock-tag-section {
    background: #FFFDF6 !important;
    border: 1px solid #DFD3B6 !important;
    border-radius: 14px !important;
    margin-bottom: 12px !important;
    padding: 2px 16px !important;
    box-shadow: 0 2px 8px rgba(92, 70, 28, 0.04) !important;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .swagger-ui .opblock-tag-section:hover {
    border-color: #82D62E !important;
    box-shadow: 0 6px 16px rgba(35, 123, 61, 0.08) !important;
  }
  .swagger-ui .opblock-tag {
    border-bottom: none !important;
    padding: 14px 6px !important;
    margin: 0 !important;
    font-size: 15.5px !important;
    font-weight: 800 !important;
    color: #183629 !important;
  }
  .swagger-ui .opblock-tag small {
    font-size: 13px !important;
    font-weight: 600 !important;
    color: #52616E !important;
    padding-left: 10px !important;
  }
  .swagger-ui .opblock-tag-section.is-open .opblock-tag {
    border-bottom: 1px solid #ECE3CC !important;
    margin-bottom: 12px !important;
  }

  /* 7. Thẻ từng API Endpoint (.opblock) phân màu rõ ràng */
  .swagger-ui .opblock {
    border-radius: 12px !important;
    margin: 0 0 10px 0 !important;
    box-shadow: none !important;
    border-width: 1px !important;
  }
  .swagger-ui .opblock .opblock-summary {
    padding: 8px 12px !important;
  }
  .swagger-ui .opblock .opblock-summary-method {
    border-radius: 8px !important;
    font-weight: 800 !important;
    font-size: 12px !important;
    min-width: 74px !important;
    padding: 6px 10px !important;
  }
  .swagger-ui .opblock .opblock-summary-path {
    color: #183629 !important;
    font-weight: 700 !important;
    font-size: 13.5px !important;
  }
  .swagger-ui .opblock .opblock-summary-description {
    color: #3E5263 !important;
    font-size: 13px !important;
    font-weight: 600 !important;
  }
  .swagger-ui .opblock.opblock-get { background: #F4FBF9 !important; border-color: #99E6D8 !important; }
  .swagger-ui .opblock.opblock-get .opblock-summary-method { background: #0F766E !important; }
  .swagger-ui .opblock.opblock-post { background: #F3FCE6 !important; border-color: #B5E67A !important; }
  .swagger-ui .opblock.opblock-post .opblock-summary-method { background: #237B3D !important; }
  .swagger-ui .opblock.opblock-put { background: #FFFBEB !important; border-color: #FCD34D !important; }
  .swagger-ui .opblock.opblock-put .opblock-summary-method { background: #D97706 !important; }
  .swagger-ui .opblock.opblock-patch { background: #EFFDF5 !important; border-color: #86EFAC !important; }
  .swagger-ui .opblock.opblock-patch .opblock-summary-method { background: #15803D !important; }
  .swagger-ui .opblock.opblock-delete { background: #FEF6F6 !important; border-color: #FECACA !important; }
  .swagger-ui .opblock.opblock-delete .opblock-summary-method { background: #DC2626 !important; }

  .swagger-ui .opblock-section-header {
    background: #F5EDD8 !important;
    box-shadow: none !important;
    border-top: 1px solid #DFD3B6 !important;
    border-bottom: 1px solid #DFD3B6 !important;
  }
  .swagger-ui .opblock-section-header h4,
  .swagger-ui table thead tr th,
  .swagger-ui table thead tr td,
  .swagger-ui .parameter__name,
  .swagger-ui .parameter__type,
  .swagger-ui .response-col_status,
  .swagger-ui .response-col_description {
    color: #21365A !important;
  }

  /* 8. Khu vực Mô hình Cơ sở Dữ liệu (Schemas DB_*) ở cuối trang */
  .swagger-ui section.models {
    margin: 24px 0 48px !important;
    padding: 18px 22px !important;
    border-radius: 16px !important;
    border: 1.5px solid #DFD3B6 !important;
    background: #FFFDF6 !important;
    box-shadow: 0 4px 14px rgba(92, 70, 28, 0.05) !important;
  }
  .swagger-ui section.models h4 {
    font-size: 18px !important;
    font-weight: 800 !important;
    color: #183629 !important;
  }
  .swagger-ui section.models .model-container {
    background: #FAF3DF !important;
    border: 1px solid #DFD3B6 !important;
    border-radius: 12px !important;
    margin: 8px 0 !important;
    padding: 8px 12px !important;
  }
  .swagger-ui .model-title {
    color: #183629 !important;
    font-weight: 800 !important;
    font-size: 14px !important;
  }
  .swagger-ui .model {
    color: #21365A !important;
    font-size: 13px !important;
  }
  .swagger-ui .prop-type {
    color: #1B6B32 !important;
    font-weight: 800 !important;
  }

  /* 9. Hộp thoại Authorize Modal đồng bộ Kem Ấm Hoa Nắng */
  .swagger-ui .dialog-ux .modal-ux {
    background: #FFFDF6 !important;
    border: 1.5px solid #DFD3B6 !important;
    border-radius: 18px !important;
    box-shadow: 0 22px 54px rgba(20, 35, 25, 0.28) !important;
  }
  .swagger-ui .dialog-ux .modal-ux-header {
    border-bottom: 1px solid #E5D9BE !important;
  }
  .swagger-ui .dialog-ux .modal-ux-header h3,
  .swagger-ui .dialog-ux .modal-ux-content h4,
  .swagger-ui .dialog-ux .modal-ux-content p,
  .swagger-ui .dialog-ux .modal-ux-content label {
    color: #21365A !important;
  }
`;

const SWAGGER_UI_OPTIONS = {
  customSiteTitle: 'Tài liệu API & Database v3.0 — Kindexa School Management',
  customCss: CUSTOM_SWAGGER_CSS,
  customJsStr: CUSTOM_SWAGGER_JS,
  swaggerOptions: {
    docExpansion: 'none',
    defaultModelsExpandDepth: 1,
    defaultModelExpandDepth: 2,
    filter: true,
    persistAuthorization: true,
    displayRequestDuration: true,
    tryItOutEnabled: true
  }
};

/**
 * Cổng bảo vệ tài liệu kỹ thuật Swagger & Từ điển CSDL trên môi trường Production:
 * - Ở Dev / Test hoặc khi bật tường minh `ENABLE_SWAGGER_DOCS=true`: cho phép truy cập trực tiếp.
 * - Ở Production mặc định: chỉ cho phép truy cập khi đính kèm Bearer Token hợp lệ của `PlatformAdmin`,
 *   ngược lại trả về 404 kín đáo để chống dò quét sơ đồ 103 bảng CSDL.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const swaggerProductionGateMiddleware = (req, res, next) => {
  if (!isStrictProductionMode() || process.env.ENABLE_SWAGGER_DOCS === 'true') {
    return next();
  }

  const authHeader = String(req.header('Authorization') || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';

  if (bearerToken) {
    try {
      verifySaasToken(bearerToken, 'PLATFORM_ADMIN_ACCESS');
      return next();
    } catch {
      // Bỏ qua và trả 404 đồng nhất bên dưới để không lộ sự tồn tại của endpoint tài liệu nội bộ
    }
  }

  return res.status(404).json({
    success: false,
    message: 'Không tìm thấy đường dẫn API'
  });
};

/**
 * Gắn các endpoint tài liệu OpenAPI / Swagger UI và Từ điển Database vào ứng dụng Express.
 * NOTE: Phải được gọi TRƯỚC `tenantFeatureGate` và `attachFrontendStatic` để không bị nuốt route.
 *
 * @param {import('express').Application} app
 */
const attachSwaggerDocs = (app) => {
  const sendOpenApiJson = (req, res) => {
    const { spec } = getOpenApiSpecAndDictionary();
    res.setHeader('Cache-Control', 'no-cache');
    return res.status(200).json(spec);
  };

  const sendDatabaseDictionary = (req, res) => {
    const { databaseDictionary } = getOpenApiSpecAndDictionary();
    const totalCollections = databaseDictionary.reduce((sum, z) => sum + z.collectionCount, 0);
    return res.status(200).json({
      success: true,
      totalZones: databaseDictionary.length,
      totalCollections,
      zones: databaseDictionary
    });
  };

  app.get('/api-docs.json', swaggerProductionGateMiddleware, sendOpenApiJson);
  app.get('/api/openapi.json', swaggerProductionGateMiddleware, sendOpenApiJson);
  app.get('/api/v1/openapi.json', swaggerProductionGateMiddleware, sendOpenApiJson);
  app.get('/api/docs/database', swaggerProductionGateMiddleware, sendDatabaseDictionary);

  const setupMiddleware = (req, res, next) => {
    if (!cachedSwaggerUiMiddleware) {
      const { spec } = getOpenApiSpecAndDictionary();
      cachedSwaggerUiMiddleware = swaggerUi.setup(spec, SWAGGER_UI_OPTIONS);
    }
    return cachedSwaggerUiMiddleware(req, res, next);
  };

  app.use('/api-docs', swaggerProductionGateMiddleware, swaggerUi.serve, setupMiddleware);
  app.use('/api/docs', swaggerProductionGateMiddleware, swaggerUi.serve, setupMiddleware);
};

module.exports = {
  getOpenApiSpecAndDictionary,
  attachSwaggerDocs
};
