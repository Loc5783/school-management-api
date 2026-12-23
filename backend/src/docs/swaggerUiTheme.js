'use strict';

/**
 * @fileoverview Giao diện chủ đề Kem Nắng Ấm & Xanh Rừng Kindexa v3.1 cho Swagger UI:
 * - Khóa hoàn toàn xung đột `html.dark-mode` trên Windows/macOS Dark Mode để độ tương phản chữ luôn đạt chuẩn WCAG AA.
 * - Thanh điều hướng cố định (Sticky Topbar) và ô lọc nhanh tiếng Việt.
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
            '<span><strong>Kindexa v3.1</strong> · Cổng Tài liệu OpenAPI, Webhook/RFID &amp; Từ điển Database</span>' +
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
      filterInput.placeholder = '🔍 Lọc nhanh theo phân hệ (VD: Webhook, RFID, Hikvision, Chấm công, Học sinh, Bếp ăn, Học phí, SuperAdmin...)';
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
  html, body, html.dark-mode, html.dark-mode body {
    background: #FAF2DD !important; color: #21365A !important; color-scheme: light !important;
    font-family: 'Plus Jakarta Sans', 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif !important; margin: 0;
  }
  .swagger-ui, html.dark-mode .swagger-ui {
    background: transparent !important; color: #21365A !important;
    font-family: 'Plus Jakarta Sans', 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif !important;
  }
  .swagger-ui .topbar { display: none !important; }
  #hn-swagger-navbar {
    position: sticky; top: 0; z-index: 1000;
    background: linear-gradient(135deg, #165B2B 0%, #237B3D 60%, #2D8E47 100%);
    color: #ffffff; box-shadow: 0 4px 18px rgba(22, 91, 43, 0.20); border-bottom: 1px solid rgba(200, 242, 138, 0.28);
  }
  #hn-swagger-navbar .hn-nav-inner {
    max-width: 1260px; margin: 0 auto; padding: 12px 24px;
    display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
  }
  #hn-swagger-navbar .hn-nav-brand { display: flex; align-items: center; gap: 10px; font-size: 15px; color: #FFFDF6; }
  #hn-swagger-navbar .hn-brand-dot {
    width: 30px; height: 30px; border-radius: 10px; background: #EFFBD9; border: 1px solid #B5E67A;
    color: #165B2B; display: inline-flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 700;
  }
  #hn-swagger-navbar .hn-nav-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  #hn-swagger-navbar .hn-nav-actions a {
    color: #FFFDF6; text-decoration: none; font-size: 13px; font-weight: 700; padding: 6px 13px; border-radius: 10px;
    background: rgba(255, 253, 246, 0.14); border: 1px solid rgba(255, 253, 246, 0.22); transition: background 0.15s ease;
  }
  #hn-swagger-navbar .hn-nav-actions a:hover { background: #C8F28A; border-color: #96DF52; color: #155728; }
  .swagger-ui .wrapper { max-width: 1260px !important; margin: 0 auto !important; padding: 0 24px !important; }
  .swagger-ui .information-container.wrapper { padding-top: 22px !important; }
  .swagger-ui .info {
    margin: 0 0 16px 0 !important; background: linear-gradient(180deg, #FFFDF6 0%, #FCF5E3 100%) !important;
    border: 1.5px solid #DFD3B6 !important; border-top: 4px solid #237B3D !important;
    border-radius: 18px !important; padding: 24px 28px !important; box-shadow: 0 6px 20px rgba(92, 70, 28, 0.06) !important;
  }
  .swagger-ui .info .title {
    font-size: 23px !important; font-weight: 800 !important; color: #183629 !important;
    display: flex !important; align-items: center !important; flex-wrap: wrap !important; gap: 10px !important; margin-bottom: 8px !important;
  }
  .swagger-ui .info .title small { background: #237B3D !important; border-radius: 8px !important; padding: 3px 9px !important; top: 0 !important; }
  .swagger-ui .info .title small.version-stamp { background: #D97706 !important; }
  .hn-overview-subtitle { font-size: 14px; color: #3E5263; line-height: 1.6; margin-bottom: 14px; }
  .hn-stat-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 10px; margin: 12px 0 14px; }
  .hn-stat-chip { background: #FFFDF8; border: 1px solid #DFD3B6; border-radius: 12px; padding: 11px 15px; display: flex; align-items: baseline; gap: 10px; }
  .hn-stat-num { font-size: 21px; font-weight: 800; color: #1B6B32; }
  .hn-stat-lbl { font-size: 13px; font-weight: 700; color: #21365A; }
  .hn-quick-links { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  .hn-quick-btn {
    display: inline-flex; align-items: center; padding: 8px 14px; border-radius: 10px; font-size: 13px; font-weight: 700;
    text-decoration: none !important; background: #FFFDF6; color: #21365A !important; border: 1.5px solid #DFD3B6;
  }
  .hn-quick-btn:hover { background: #EFFBD9; border-color: #82D62E; color: #165B2B !important; }
  .hn-quick-btn-primary { background: linear-gradient(135deg, #2D8E47 0%, #1F7337 100%); color: #FFFFFF !important; border-color: #1F7337; }
  .hn-quick-btn-primary:hover { background: linear-gradient(135deg, #237B3D 0%, #165B2B 100%); color: #FFFFFF !important; }
  details.hn-guide-card { background: #FAF3DF; border: 1px solid #DFD3B6; border-radius: 12px; margin-top: 10px; overflow: hidden; }
  details.hn-guide-card > summary {
    padding: 12px 16px; cursor: pointer; font-size: 13.5px; font-weight: 800; color: #183629;
    user-select: none; list-style: none; display: flex; align-items: center; justify-content: space-between;
  }
  details.hn-guide-card > summary::-webkit-details-marker { display: none; }
  details.hn-guide-card > summary::after {
    content: '▾ Mở xem'; font-size: 12px; font-weight: 700; color: #18622D;
    background: #EFFBD9; border: 1px solid #BCE784; padding: 3px 10px; border-radius: 8px;
  }
  details.hn-guide-card[open] > summary { border-bottom: 1px solid #DFD3B6; background: #EFFBD9; }
  details.hn-guide-card[open] > summary::after { content: '▴ Thu gọn'; background: #FFFDF6; }
  .hn-guide-body { padding: 14px 18px; background: #FFFDF8; font-size: 13.5px; line-height: 1.65; color: #21365A; }
  .hn-guide-body ol, .hn-guide-body ul { margin: 0 0 10px 18px; padding: 0; }
  .hn-guide-body li { margin-bottom: 6px; color: #21365A !important; }
  .hn-response-hint, .hn-tenant-alert {
    margin-top: 10px; padding: 10px 14px; border-radius: 10px; background: #EFFBD9; border: 1px solid #BCE784; color: #165B2B; font-size: 13px;
  }
  .hn-tenant-alert { background: #FFF5CC; border-color: #F2CE68; color: #784B00; }
  .hn-zone-table { width: 100%; border-collapse: collapse; margin: 8px 0; border: 1px solid #DFD3B6; border-radius: 10px; overflow: hidden; }
  .hn-zone-table th { background: #F5EDD8 !important; color: #183629 !important; font-weight: 800 !important; padding: 10px 12px !important; text-align: left; border-bottom: 1px solid #DFD3B6 !important; font-size: 13px !important; }
  .hn-zone-table td { padding: 9px 12px !important; border-bottom: 1px solid #ECE3CC !important; color: #21365A !important; font-size: 13px !important; background: #FFFDF8 !important; }
  .hn-zone-count { display: inline-block; background: #EFFBD9; border: 1px solid #BCE784; color: #18622D; font-weight: 800; font-size: 12px; padding: 2px 9px; border-radius: 999px; }
  .swagger-ui .markdown code, .swagger-ui .renderedMarkdown code, .hn-guide-body code {
    background: #EFFBD9 !important; color: #165B2B !important; padding: 2px 6px !important;
    border-radius: 6px !important; font-size: 12.5px !important; font-weight: 700 !important; border: 1px solid #C5E99B !important;
  }
  .swagger-ui .scheme-container {
    background: #FFFDF6 !important; box-shadow: 0 3px 12px rgba(92, 70, 28, 0.05) !important;
    border: 1px solid #DFD3B6 !important; border-radius: 14px !important; max-width: 1212px !important; margin: 0 auto 14px !important; padding: 14px 20px !important;
  }
  .swagger-ui select, .swagger-ui input[type=text], .swagger-ui input[type=search], .swagger-ui textarea {
    background: #FFFDF8 !important; color: #21365A !important; border: 1.5px solid #D9CEB4 !important; border-radius: 10px !important; font-size: 13.5px !important;
  }
  .swagger-ui .btn.authorize {
    background: linear-gradient(135deg, #2D8E47 0%, #1F7337 100%) !important; color: #ffffff !important;
    border-color: #1F7337 !important; border-radius: 10px !important; font-weight: 800 !important; padding: 8px 18px !important;
  }
  .swagger-ui .btn.authorize svg { fill: #ffffff !important; }
  .swagger-ui .filter .operation-filter-input {
    width: 100% !important; max-width: 100% !important; padding: 12px 16px !important;
    border: 1.5px solid #D9CEB4 !important; border-radius: 12px !important; background: #FFFDF8 !important; font-size: 14px !important;
  }
  .swagger-ui .opblock-tag-section {
    background: #FFFDF6 !important; border: 1px solid #DFD3B6 !important; border-radius: 14px !important;
    margin-bottom: 12px !important; padding: 2px 16px !important; box-shadow: 0 2px 8px rgba(92, 70, 28, 0.04) !important;
  }
  .swagger-ui .opblock-tag-section:hover { border-color: #82D62E !important; }
  .swagger-ui .opblock-tag { border-bottom: none !important; padding: 14px 6px !important; margin: 0 !important; font-size: 15.5px !important; font-weight: 800 !important; color: #183629 !important; }
  .swagger-ui .opblock-tag small { font-size: 13px !important; font-weight: 600 !important; color: #52616E !important; padding-left: 10px !important; }
  .swagger-ui .opblock-tag-section.is-open .opblock-tag { border-bottom: 1px solid #ECE3CC !important; margin-bottom: 12px !important; }
  .swagger-ui .opblock { border-radius: 12px !important; margin: 0 0 10px 0 !important; box-shadow: none !important; border-width: 1px !important; }
  .swagger-ui .opblock .opblock-summary-method { border-radius: 8px !important; font-weight: 800 !important; font-size: 12px !important; min-width: 74px !important; padding: 6px 10px !important; }
  .swagger-ui .opblock .opblock-summary-path { color: #183629 !important; font-weight: 700 !important; font-size: 13.5px !important; }
  .swagger-ui .opblock .opblock-summary-description { color: #3E5263 !important; font-size: 13px !important; font-weight: 600 !important; }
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
  .swagger-ui section.models { margin: 24px 0 48px !important; padding: 18px 22px !important; border-radius: 16px !important; border: 1.5px solid #DFD3B6 !important; background: #FFFDF6 !important; }
  .swagger-ui section.models .model-container { background: #FAF3DF !important; border: 1px solid #DFD3B6 !important; border-radius: 12px !important; margin: 8px 0 !important; padding: 8px 12px !important; }
  .swagger-ui .dialog-ux .modal-ux { background: #FFFDF6 !important; border: 1.5px solid #DFD3B6 !important; border-radius: 18px !important; }
`;

const SWAGGER_UI_OPTIONS = {
  customSiteTitle: 'Tài liệu API, Webhook/RFID & Database v3.1 — Kindexa School Management',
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

module.exports = {
  CUSTOM_SWAGGER_JS,
  CUSTOM_SWAGGER_CSS,
  SWAGGER_UI_OPTIONS
};
