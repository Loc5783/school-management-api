/**
 * Không gian trưng bày Gói Phần mềm, Các Phân hệ Add-on Mở rộng & Cổng Webhook của trường.
 * Thay thế danh sách huy hiệu phẳng cũ bằng hệ thống thẻ tính năng trực quan (Bento Feature Cards),
 * tách bạch rõ Gói Add-on Mở rộng và Gói Nền tảng Cốt lõi kèm mô tả nghiệp vụ & lối tắt truy cập.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../../components/Icon';
import { matchesVietnameseKeyword } from '../../../utils/vietnameseSearch';
import {
  PACKAGE_FILTER_TABS,
  buildSchoolPackageCatalog,
} from '../utils/schoolPackageCatalog';
import '../styles/schoolPackageShowcase.css';

/**
 * Thẻ hiển thị chi tiết một phân hệ (Add-on hoặc Gói Nền).
 *
 * @param {object} props Thuộc tính thẻ phân hệ
 * @param {object} props.item Thông tin phân hệ từ `buildSchoolPackageCatalog`
 * @param {boolean} props.canNavigate Cờ cho phép hiển thị nút mở nhanh phân hệ
 * @returns {JSX.Element} Thẻ tính năng chuẩn Kindexa
 */
function PackageFeatureCard({ item, canNavigate }) {
  return (
    <article className={`kx-pkg-card ${item.isEnabled ? 'is-enabled' : 'is-locked'}`}>
      <div className="kx-pkg-card-head">
        <span className={`kx-pkg-icon tone-${item.tone}`}>
          <Icon name={item.icon} size={21} />
        </span>

        <span className={`kx-pkg-status ${item.isEnabled ? 'is-active' : 'is-locked'}`}>
          {item.isEnabled ? (
            'Đang kích hoạt'
          ) : (
            <>
              <Icon name="lock" size={12} /> Chưa mở khóa
            </>
          )}
        </span>
      </div>

      <div className="kx-pkg-title-group">
        <span className="kx-pkg-domain">
          {item.domainLabel} · {item.tier === 'addon' ? 'Add-on Mở rộng' : 'Gói Nền'}
        </span>
        <h5>{item.label}</h5>
      </div>

      <p className="kx-pkg-desc">{item.description}</p>

      {item.highlights?.length > 0 && (
        <ul className="kx-pkg-highlights">
          {item.highlights.map((point) => (
            <li key={point}>
              <Icon name="checkCircle" size={14} />
              <span>{point}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="kx-pkg-card-foot">
        <span className="kx-pkg-roles">{item.targetRoles}</span>

        {item.isEnabled && canNavigate && item.adminRoute ? (
          <Link to={item.adminRoute.to} className="kx-pkg-open-link">
            <span>{item.adminRoute.label}</span>
            <Icon name="arrowRight" size={13} />
          </Link>
        ) : null}
      </div>
    </article>
  );
}

/**
 * Component hiển thị toàn cảnh Bản quyền Gói Add-on, Gói Nền tảng & Cổng Webhook trên tab Tổng quan Trường.
 *
 * @param {object} props Thuộc tính component
 * @param {object|null} props.school Thông tin trường học hiện tại (`name`, `code`, `enabledModules`)
 * @param {boolean} props.hasTimekeepingAddon Cờ trường đã mở gói Máy chấm công
 * @param {string} props.dynamicWebhookUrl Đường dẫn Webhook đẩy sự kiện máy chấm công
 * @param {boolean} props.copiedWebhook Trạng thái vừa sao chép URL Webhook
 * @param {Function} props.onCopyWebhook Hàm xử lý sao chép URL Webhook
 * @param {boolean} props.canNavigateAdmin Cờ cho phép hiển thị lối tắt cấu hình dành cho Admin trường
 * @returns {JSX.Element} Khu vực trưng bày Gói phần mềm & Webhook
 */
export default function SchoolPackageShowcase({
  school,
  hasTimekeepingAddon = false,
  dynamicWebhookUrl = '',
  copiedWebhook = false,
  onCopyWebhook,
  canNavigateAdmin = false,
}) {
  const [filterMode, setFilterMode] = useState('all');
  const [keyword, setKeyword] = useState('');

  const catalog = useMemo(
    () => buildSchoolPackageCatalog(school?.enabledModules || []),
    [school?.enabledModules]
  );

  const totalModules = catalog.allItems.length;
  const activeRatioPercent = totalModules
    ? Math.round((catalog.totalEnabledCount / totalModules) * 100)
    : 0;

  const filteredAddonItems = useMemo(
    () =>
      catalog.addonItems.filter((item) =>
        !keyword.trim()
          ? true
          : matchesVietnameseKeyword(
              `${item.label} ${item.domainLabel} ${item.description} ${item.targetRoles}`,
              keyword
            )
      ),
    [catalog.addonItems, keyword]
  );

  const filteredCoreItems = useMemo(
    () =>
      catalog.coreItems.filter((item) =>
        !keyword.trim()
          ? true
          : matchesVietnameseKeyword(
              `${item.label} ${item.domainLabel} ${item.description} ${item.targetRoles}`,
              keyword
            )
      ),
    [catalog.coreItems, keyword]
  );

  const showAddons = filterMode === 'all' || filterMode === 'addon';
  const showCores = filterMode === 'all' || filterMode === 'core';

  return (
    <div className="kx-pkg-stack">
      {/* 1. BANNER TỔNG QUAN BẢN QUYỀN & BỘ LỌC */}
      <section className="kx-pkg-hero" aria-label="Tổng quan gói bản quyền phần mềm nhà trường">
        <div className="kx-pkg-hero-top">
          <div className="kx-pkg-hero-copy">
            <p className="card-kicker" style={{ color: '#1B6B32' }}>
              BẢN QUYỀN PHẦN MỀM &amp; HỆ SINH THÁI ADD-ON
            </p>
            <h3>
              Không gian tính năng đang cấp cho {school?.name || 'Nhà trường'}
            </h3>
            <p>
              Mỗi gói Add-on mở khóa tự động đồng bộ menu chức năng, phân quyền nghiệp vụ và ứng dụng tương ứng cho Ban Giám hiệu, Giáo viên, Kế toán, Bếp ăn và Phụ huynh.
            </p>
          </div>

          <div className="kx-pkg-meter-card">
            <div className="kx-pkg-meter-ring">
              {catalog.totalEnabledCount}/{totalModules}
            </div>
            <div className="kx-pkg-meter-info">
              <strong>
                {catalog.enabledAddonCount}/{catalog.addonItems.length} Gói Add-on mở rộng
              </strong>
              <small>Kèm {catalog.enabledCoreCount}/{catalog.coreItems.length} phân hệ Gói Nền mặc định</small>
              <div className="kx-pkg-progress-bar" aria-hidden="true">
                <span style={{ width: `${activeRatioPercent}%` }} />
              </div>
            </div>
          </div>
        </div>

        <div className="kx-pkg-controls">
          <div className="kx-pkg-tabs" role="tablist" aria-label="Lọc nhóm phân hệ phần mềm">
            {[
              { key: 'all', label: 'Tất cả phân hệ', count: `${catalog.totalEnabledCount}/${totalModules}` },
              ...PACKAGE_FILTER_TABS.filter((t) => t.key !== 'all').map((t) => ({
                ...t,
                count:
                  t.key === 'addon'
                    ? `${catalog.enabledAddonCount}/${catalog.addonItems.length}`
                    : `${catalog.enabledCoreCount}/${catalog.coreItems.length}`,
              })),
            ].map((tabItem) => (
              <button
                key={tabItem.key}
                type="button"
                role="tab"
                aria-selected={filterMode === tabItem.key}
                className={`kx-pkg-tab ${filterMode === tabItem.key ? 'is-active' : ''}`}
                onClick={() => setFilterMode(tabItem.key)}
              >
                <span>{tabItem.label}</span>
                <span className="kx-pkg-tab-count">{tabItem.count}</span>
              </button>
            ))}
          </div>

          <input
            type="search"
            className="kx-pkg-search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm tên gói Add-on, nghiệp vụ..."
            aria-label="Tìm kiếm gói phân hệ phần mềm"
          />
        </div>
      </section>

      {/* 2. NHÓM GÓI ADD-ON MỞ RỘNG (ƯU TIÊN HIỂN THỊ ĐẦU TIÊN) */}
      {showAddons && filteredAddonItems.length > 0 && (
        <section className="kx-pkg-section-block" aria-label="Danh sách các gói Add-on mở rộng">
          <div className="kx-pkg-section-head">
            <h4>
              <Icon name="sparkles" size={17} />
              <span>Các Gói Mở rộng Chuyên sâu (Add-on Modules)</span>
            </h4>
            <span className="kx-pkg-section-pill">
              Đang bật {catalog.enabledAddonCount} / {catalog.addonItems.length} gói Add-on
            </span>
          </div>

          <div className="kx-pkg-grid">
            {filteredAddonItems.map((item) => (
              <PackageFeatureCard
                key={item.key}
                item={item}
                canNavigate={canNavigateAdmin}
              />
            ))}
          </div>
        </section>
      )}

      {/* 3. NHÓM GÓI NỀN TẢNG CỐT LÕI (CORE PACKAGE) */}
      {showCores && filteredCoreItems.length > 0 && (
        <section className="kx-pkg-section-block" aria-label="Danh sách phân hệ Gói Nền cốt lõi">
          <div className="kx-pkg-section-head">
            <h4>
              <Icon name="shieldCheck" size={17} />
              <span>Gói Nền tảng Cốt lõi (Core Platform)</span>
            </h4>
            <span className="kx-pkg-section-pill">
              Tích hợp sẵn {catalog.enabledCoreCount} / {catalog.coreItems.length} phân hệ nền
            </span>
          </div>

          <div className="kx-pkg-grid">
            {filteredCoreItems.map((item) => (
              <PackageFeatureCard
                key={item.key}
                item={item}
                canNavigate={canNavigateAdmin}
              />
            ))}
          </div>
        </section>
      )}

      {/* 4. THẺ CỔNG KẾT NỐI WEBHOOK MÁY CHẤM CÔNG TÁCH RIÊNG GỌN RÕ */}
      {hasTimekeepingAddon && school?.code && (
        <section className="kx-pkg-webhook-card" aria-label="Cổng kết nối Webhook máy chấm công">
          <div className="kx-pkg-webhook-head">
            <div>
              <p className="card-kicker" style={{ color: '#0F766E' }}>
                TÍCH HỢP PHẦN CỨNG CHẤM CÔNG (ISAPI / WEBHOOK)
              </p>
              <h4>Địa chỉ nhận dữ liệu đẩy thời gian thực từ Máy chấm công</h4>
            </div>
            {canNavigateAdmin && (
              <Link to="/devices" className="button button-secondary" style={{ minHeight: 36, fontSize: 12.5 }}>
                <Icon name="cpu" size={15} /> Quản lý khóa &amp; Thiết bị
              </Link>
            )}
          </div>

          <div className="kx-pkg-webhook-box">
            <div className="kx-pkg-webhook-url">
              <span className="kx-pkg-method-tag">POST</span>
              <code>{dynamicWebhookUrl}</code>
            </div>
            <button
              type="button"
              className="button button-primary"
              style={{ minHeight: 36, padding: '0 14px', fontSize: 12.5 }}
              onClick={onCopyWebhook}
            >
              <Icon name={copiedWebhook ? 'check' : 'copy'} size={14} />
              <span>{copiedWebhook ? 'Đã sao chép URL!' : 'Sao chép URL'}</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
