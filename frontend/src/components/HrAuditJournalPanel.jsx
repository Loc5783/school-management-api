import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getHrAudit, getHrAuditEntry, getHrAuditOptions } from '../api/hr';
import Icon from './Icon';
import { getVietnamToday } from '../utils/dateHelpers';
import {
  OPERATION_META,
  ROLE_BADGE_TONES,
  formatAuditTimestamp,
  formatNaturalValueFallback,
  getCategoryLabelVi,
  getNaturalSubtitle,
  getNaturalTitle,
  getResultLabelVi,
  getRoleLabelVi,
  getScopeLabelVi
} from '../utils/auditDisplayHelpers';
import './HrAuditJournalPanel.css';

const PAGE_SIZE = 15;

const shiftIsoDate = (baseIso, offsetDays) => {
  const date = new Date(`${baseIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

const EMPTY_DRAFT = {
  search: '',
  actorRole: '',
  actorId: '',
  category: '',
  operation: '',
  fromDate: '',
  toDate: ''
};

export default function HrAuditJournalPanel() {
  const today = getVietnamToday();
  const [options, setOptions] = useState({
    categories: [],
    roles: [],
    actors: [],
    permissions: []
  });
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [query, setQuery] = useState({ page: 1, pageSize: PAGE_SIZE });
  const [data, setData] = useState({
    rows: [],
    total: 0,
    page: 1,
    pageSize: PAGE_SIZE,
    summary: { total: 0, change: 0, read: 0, export: 0, blocked: 0 }
  });
  const [loading, setLoading] = useState(true);
  const [loadingEntryKey, setLoadingEntryKey] = useState('');
  const [error, setError] = useState('');
  const [entry, setEntry] = useState(null);

  const dialogRef = useRef(null);
  const closeBtnRef = useRef(null);

  // 1. Tải danh mục bộ lọc (Nhóm nghiệp vụ, Vai trò, Nhân sự trong trường)
  useEffect(() => {
    let alive = true;
    getHrAuditOptions()
      .then((res) => {
        if (!alive) return;
        const payload = res.data?.data || {};
        setOptions({
          categories: payload.categories || [],
          roles: payload.roles || [],
          actors: payload.actors || [],
          permissions: payload.permissions || []
        });
      })
      .catch(() => {
        if (alive) setError('Không thể tải danh mục bộ lọc nhật ký.');
      });
    return () => {
      alive = false;
    };
  }, []);

  // 2. Tải danh sách Nhật ký hoạt động
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
    }, 0);

    getHrAudit(query, controller.signal)
      .then((res) => {
        const payload = res.data?.data || {};
        setData({
          rows: payload.rows || [],
          total: Number(payload.total) || 0,
          page: Number(payload.page) || query.page || 1,
          pageSize: Number(payload.pageSize) || PAGE_SIZE,
          summary: payload.summary || {
            total: Number(payload.total) || 0,
            change: 0,
            read: 0,
            export: 0,
            blocked: 0
          }
        });
        setError('');
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err.response?.data?.message || 'Không thể tải danh sách nhật ký hoạt động.');
        setLoading(false);
      });

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  // 3. Cô lập tương tác tuyệt đối khi Modal Chi tiết đang mở:
  // - Khóa cuộn html + body
  // - Đặt inert cho #root để vô hiệu hóa toàn bộ click/hover/tab bên ngoài modal
  // - Giữ tiêu điểm bàn phím (Focus Trap) gói gọn bên trong hộp thoại
  useEffect(() => {
    if (!entry) return undefined;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';

    const appRoot = document.getElementById('root');
    const prevInert = appRoot ? appRoot.inert : false;
    const prevAriaHidden = appRoot ? appRoot.getAttribute('aria-hidden') : null;
    if (appRoot) {
      appRoot.inert = true;
      appRoot.setAttribute('aria-hidden', 'true');
    }

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 10);

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setEntry(null);
        return;
      }

      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      if (appRoot) {
        appRoot.inert = prevInert;
        if (prevAriaHidden === null) appRoot.removeAttribute('aria-hidden');
        else appRoot.setAttribute('aria-hidden', prevAriaHidden);
      }
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [entry]);

  // Lọc danh sách nhân sự hiển thị trong ô chọn theo vai trò đang chọn
  const filteredActors = useMemo(() => {
    if (!draft.actorRole) return options.actors;
    return options.actors.filter((actor) => actor.role === draft.actorRole);
  }, [options.actors, draft.actorRole]);

  const applyInstantFilter = (patch) => {
    const nextDraft = { ...draft, ...patch };
    setDraft(nextDraft);
    const cleaned = Object.fromEntries(
      Object.entries(nextDraft).filter(([, val]) => String(val || '').trim() !== '')
    );
    setQuery({ ...cleaned, page: 1, pageSize: PAGE_SIZE });
  };

  const handleSubmitFilters = (event) => {
    event.preventDefault();
    applyInstantFilter({});
  };

  const handleResetFilters = () => {
    setDraft(EMPTY_DRAFT);
    setQuery({ page: 1, pageSize: PAGE_SIZE });
  };

  const applyQuickDateRange = (daysBack) => {
    const fromDate = daysBack === 0 ? today : shiftIsoDate(today, -daysBack);
    applyInstantFilter({ fromDate, toDate: today });
  };

  const openDetailModal = async (row) => {
    const rowKey = `${row.source}-${row._id}`;
    if (loadingEntryKey) return;
    setLoadingEntryKey(rowKey);
    try {
      const res = await getHrAuditEntry(row.source, row._id);
      setEntry(res.data?.data || row);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể tải chi tiết bản ghi hoạt động.');
    } finally {
      setLoadingEntryKey('');
    }
  };

  const activeOp = query.operation || '';
  const summary = data.summary || { total: data.total, change: 0, read: 0, export: 0, blocked: 0 };
  const currentPage = Number(query.page) || 1;
  const totalPages = Math.max(1, Math.ceil((data.total || 0) / PAGE_SIZE));
  const startRow = data.rows.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0;
  const endRow = data.rows.length ? Math.min(startRow + data.rows.length - 1, data.total) : 0;
  const hasActiveFilter = Object.values(draft).some((v) => String(v || '').trim() !== '');

  return (
    <div className="audit-journal">
      {/* 1. 4 Thẻ chỉ số nhanh — Nhấn vào để lọc ngay theo nhóm sự kiện */}
      <section className="audit-kpi-grid" aria-label="Tổng quan nhật ký hoạt động">
        <button
          type="button"
          className={`audit-kpi-card kpi-total ${activeOp === '' ? 'is-active' : ''}`}
          onClick={() => applyInstantFilter({ operation: '' })}
        >
          <div className="audit-kpi-meta">
            <span>Tổng hoạt động ghi nhận</span>
            <strong>{Number(summary?.total || 0).toLocaleString('vi-VN')}</strong>
            <small>Toàn bộ lịch sử trong kỳ đang chọn</small>
          </div>
          <div className="audit-kpi-icon">
            <Icon name="activity" size={22} />
          </div>
        </button>

        <button
          type="button"
          className={`audit-kpi-card kpi-change ${activeOp === 'change' ? 'is-active' : ''}`}
          onClick={() => applyInstantFilter({ operation: activeOp === 'change' ? '' : 'change' })}
        >
          <div className="audit-kpi-meta">
            <span>Thay đổi &amp; Cấp phát dữ liệu</span>
            <strong style={{ color: '#047857' }}>{Number(summary?.change || 0).toLocaleString('vi-VN')}</strong>
            <small>Tạo mới, sửa hồ sơ, đổi quyền, chốt lương</small>
          </div>
          <div className="audit-kpi-icon">
            <Icon name="edit" size={21} />
          </div>
        </button>

        <button
          type="button"
          className={`audit-kpi-card kpi-read ${activeOp === 'read' ? 'is-active' : ''}`}
          onClick={() => applyInstantFilter({ operation: activeOp === 'read' ? '' : 'read' })}
        >
          <div className="audit-kpi-meta">
            <span>Lượt tra cứu &amp; Xuất báo cáo</span>
            <strong style={{ color: '#1B6B32' }}>
              {(Number(summary?.read || 0) + Number(summary?.export || 0)).toLocaleString('vi-VN')}
            </strong>
            <small>
              {Number(summary?.export || 0) > 0
                ? `Trong đó có ${summary.export} lượt xuất tệp Excel`
                : 'Các lượt mở xem danh sách & hồ sơ'}
            </small>
          </div>
          <div className="audit-kpi-icon">
            <Icon name="eye" size={21} />
          </div>
        </button>

        <button
          type="button"
          className={`audit-kpi-card kpi-blocked ${Number(summary?.blocked || 0) > 0 ? 'has-alerts' : ''} ${
            activeOp === 'blocked' ? 'is-active' : ''
          }`}
          onClick={() => applyInstantFilter({ operation: activeOp === 'blocked' ? '' : 'blocked' })}
        >
          <div className="audit-kpi-meta">
            <span>Truy cập vượt quyền bị chặn</span>
            <strong style={{ color: Number(summary?.blocked || 0) > 0 ? '#b91c1c' : '#0f172a' }}>
              {Number(summary?.blocked || 0).toLocaleString('vi-VN')}
            </strong>
            <small>
              {summary.blocked > 0
                ? 'Nhấn để kiểm tra các lượt bị từ chối quyền'
                : 'An toàn — Không có truy cập trái phép'}
            </small>
          </div>
          <div className="audit-kpi-icon">
            <Icon name={summary.blocked > 0 ? 'alertTriangle' : 'shieldCheck'} size={22} />
          </div>
        </button>
      </section>

      {/* 2. Bộ lọc thông minh bằng ngôn ngữ tự nhiên */}
      <form className="audit-filter-panel" onSubmit={handleSubmitFilters}>
        <div className="audit-quick-bar">
          <div className="audit-op-pills" role="tablist" aria-label="Chọn nhanh loại hoạt động">
            <button
              type="button"
              className={`audit-op-pill ${activeOp === '' ? 'active-all' : ''}`}
              onClick={() => applyInstantFilter({ operation: '' })}
            >
              <Icon name="grid" size={16} />
              Tất cả hoạt động
            </button>
            <button
              type="button"
              className={`audit-op-pill ${activeOp === 'change' ? 'active-change' : ''}`}
              onClick={() => applyInstantFilter({ operation: 'change' })}
            >
              <Icon name="edit" size={16} />
              Chỉ xem Thay đổi quan trọng
            </button>
            <button
              type="button"
              className={`audit-op-pill ${activeOp === 'read' ? 'active-read' : ''}`}
              onClick={() => applyInstantFilter({ operation: 'read' })}
            >
              <Icon name="eye" size={16} />
              Lượt mở xem dữ liệu
            </button>
            <button
              type="button"
              className={`audit-op-pill ${activeOp === 'export' ? 'active-export' : ''}`}
              onClick={() => applyInstantFilter({ operation: 'export' })}
            >
              <Icon name="download" size={16} />
              Xuất báo cáo
            </button>
            <button
              type="button"
              className={`audit-op-pill ${activeOp === 'blocked' ? 'active-blocked' : ''}`}
              onClick={() => applyInstantFilter({ operation: 'blocked' })}
            >
              <Icon name="alertTriangle" size={16} />
              Cảnh báo bị chặn
            </button>
          </div>

          <div className="audit-date-presets">
            <span>Mốc thời gian nhanh:</span>
            <button
              type="button"
              className={`audit-preset-btn ${
                draft.fromDate === today && draft.toDate === today ? 'is-selected' : ''
              }`}
              onClick={() => applyQuickDateRange(0)}
            >
              Hôm nay
            </button>
            <button
              type="button"
              className={`audit-preset-btn ${
                draft.fromDate === shiftIsoDate(today, -6) && draft.toDate === today ? 'is-selected' : ''
              }`}
              onClick={() => applyQuickDateRange(6)}
            >
              7 ngày qua
            </button>
            <button
              type="button"
              className={`audit-preset-btn ${
                draft.fromDate === shiftIsoDate(today, -29) && draft.toDate === today ? 'is-selected' : ''
              }`}
              onClick={() => applyQuickDateRange(29)}
            >
              30 ngày qua
            </button>
          </div>
        </div>

        <div className="audit-filter-grid">
          <label className="audit-field">
            Tìm kiếm tự nhiên (Tên người, việc đã làm, từ khóa)
            <div className="audit-search-input-wrap">
              <Icon name="search" size={18} />
              <input
                type="text"
                placeholder="VD: Nguyễn Danh Hòa, cấp tài khoản, mật khẩu, phụ huynh, lương..."
                value={draft.search}
                onChange={(e) => setDraft({ ...draft, search: e.target.value })}
              />
            </div>
          </label>

          <label className="audit-field">
            Vai trò người thực hiện
            <select
              value={draft.actorRole}
              onChange={(e) => {
                const nextRole = e.target.value;
                applyInstantFilter({ actorRole: nextRole, actorId: '' });
              }}
            >
              <option value="">Tất cả vai trò trong trường</option>
              {options.roles.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>

          <label className="audit-field">
            Chọn đích danh người thao tác
            <select
              value={draft.actorId}
              onChange={(e) => applyInstantFilter({ actorId: e.target.value })}
            >
              <option value="">Tất cả tài khoản ({filteredActors.length})</option>
              {filteredActors.map((actor) => (
                <option key={actor._id} value={actor._id}>
                  {actor.fullName} — {actor.roleLabel}
                </option>
              ))}
            </select>
          </label>

          <label className="audit-field">
            Nhóm nghiệp vụ / Dữ liệu
            <select
              value={draft.category}
              onChange={(e) => applyInstantFilter({ category: e.target.value })}
            >
              <option value="">Tất cả phân hệ được cấp quyền</option>
              {options.categories.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="audit-filter-row-dates">
          <label className="audit-field">
            Từ ngày
            <input
              type="date"
              value={draft.fromDate}
              onChange={(e) => setDraft({ ...draft, fromDate: e.target.value })}
            />
          </label>

          <label className="audit-field">
            Đến ngày
            <input
              type="date"
              value={draft.toDate}
              onChange={(e) => setDraft({ ...draft, toDate: e.target.value })}
            />
          </label>

          <div style={{ fontSize: 13.5, color: '#475569', paddingBottom: 6 }}>
            Mặc định hiển thị hoạt động trong <strong>7 ngày gần nhất</strong> (tối đa tra cứu 366 ngày/lần).
          </div>

          <div className="audit-filter-actions">
            {hasActiveFilter && (
              <button
                type="button"
                className="button button-soft-amber"
                onClick={handleResetFilters}
              >
                <Icon name="refresh" size={16} />
                Xóa bộ lọc
              </button>
            )}
            <button type="submit" className="button button-emerald" disabled={loading}>
              <Icon name="search" size={17} />
              {loading ? 'Đang lọc...' : 'Tra cứu nhật ký'}
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {/* 3. Bảng danh sách hoạt động trình bày bằng câu tiếng Việt tự nhiên */}
      <section className="audit-list-card">
        <div className="audit-list-head">
          <div>
            <h3>Danh sách hoạt động đã ghi nhận ({data.total.toLocaleString('vi-VN')} sự kiện)</h3>
            <p>
              Mọi thao tác được diễn giải thành ngôn ngữ tự nhiên giúp Ban Giám hiệu và Quản trị viên nắm bắt ngay ai đã làm gì.
            </p>
          </div>
          <button
            type="button"
            className="button button-secondary"
            disabled={loading}
            onClick={() => setQuery((prev) => ({ ...prev }))}
          >
            <Icon name="refresh" size={16} />
            Làm mới
          </button>
        </div>

        {loading && !data.rows.length ? (
          <div className="inline-loader" style={{ padding: 28 }}>
            <span className="loading-orb" />
            Đang tải nhật ký hoạt động của trường...
          </div>
        ) : !data.rows.length ? (
          <div className="empty-state" style={{ margin: 20 }}>
            <strong>Không có hoạt động nào khớp với bộ lọc hiện tại</strong>
            <span>
              Hãy thử chọn lại &ldquo;Tất cả hoạt động&rdquo;, mở rộng khoảng ngày tra cứu hoặc bấm &ldquo;Xóa bộ lọc&rdquo;.
            </span>
          </div>
        ) : (
          <div className={`audit-table-wrap ${loading ? 'hn-table-updating' : ''}`}>
            <table className="audit-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Người thực hiện</th>
                  <th>Loại tác động &amp; Phân hệ</th>
                  <th>Nội dung công việc đã thực hiện</th>
                  <th style={{ textAlign: 'right' }}>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => {
                  const rowKey = `${row.source}-${row._id}`;
                  const { timeStr, dateStr, relativeStr } = formatAuditTimestamp(row.occurredAt);
                  const roleLabel = getRoleLabelVi(row.actorRole, row.actorRoleLabel);
                  const roleTone = ROLE_BADGE_TONES[row.actorRole] || 'tone-slate';
                  const opMeta = OPERATION_META[row.operation] || OPERATION_META.read;
                  const catLabel = getCategoryLabelVi(
                    row.category,
                    row.categoryLabel,
                    options.categories
                  );
                  const titleText = getNaturalTitle(row);
                  const subtitleText = getNaturalSubtitle(row);
                  const avatarInitial = String(row.actorName || 'H')
                    .trim()
                    .charAt(0)
                    .toUpperCase();

                  return (
                    <tr
                      key={rowKey}
                      className={row.operation === 'blocked' ? 'row-blocked' : ''}
                    >
                      <td className="audit-time-cell">
                        <strong>{timeStr}</strong>
                        <span>{dateStr}</span>
                        {relativeStr && <small>{relativeStr}</small>}
                      </td>

                      <td>
                        <div className="audit-actor-cell">
                          <div className="audit-actor-avatar" aria-hidden="true">
                            {avatarInitial}
                          </div>
                          <div className="audit-actor-info">
                            <strong>{row.actorName}</strong>
                            <span className={`audit-role-badge ${roleTone}`}>{roleLabel}</span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <span className={`audit-op-badge ${opMeta.badgeClass}`}>
                          <Icon name={opMeta.icon} size={14} />
                          {opMeta.label}
                        </span>
                        <span className="audit-category-sub">{catLabel}</span>
                      </td>

                      <td style={{ maxWidth: 460 }}>
                        <strong className="audit-story-title">{titleText}</strong>
                        <span className="audit-story-sub">{subtitleText}</span>
                      </td>

                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="button button-soft-blue"
                          disabled={Boolean(loadingEntryKey)}
                          onClick={() => openDetailModal(row)}
                        >
                          <Icon name="eye" size={16} />
                          {loadingEntryKey === rowKey ? 'Đang mở...' : 'Xem chi tiết'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data.total > 0 && (
          <footer className="audit-pagination">
            <span>
              Đang hiển thị <strong>{startRow}–{endRow}</strong> trên tổng số{' '}
              <strong>{data.total.toLocaleString('vi-VN')}</strong> hoạt động
            </span>
            <div className="audit-pagination-btns">
              <button
                type="button"
                className="button button-secondary"
                disabled={loading || currentPage <= 1}
                onClick={() => setQuery({ ...query, page: currentPage - 1 })}
              >
                ‹ Trang trước
              </button>
              <span style={{ fontWeight: 700, padding: '0 8px' }}>
                Trang {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                className="button button-secondary"
                disabled={loading || currentPage >= totalPages}
                onClick={() => setQuery({ ...query, page: currentPage + 1 })}
              >
                Trang sau ›
              </button>
            </div>
          </footer>
        )}
      </section>

      {/* 4. Chú giải Quy chế phân quyền & Bảo mật nhật ký */}
      <details className="audit-policy-box">
        <summary>Quy chế bảo mật &amp; Phạm vi quyền xem Nhật ký hoạt động</summary>
        <div className="audit-policy-grid">
          {options.permissions.map((item) => (
            <div key={item.role} className="audit-policy-item">
              <strong>{item.role}</strong>
              <span>{item.scope}</span>
            </div>
          ))}
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 13.5, color: '#475569' }}>
          • Nhật ký hệ thống là dữ liệu bất biến (chỉ cho phép tra cứu, không có nút chỉnh sửa hoặc xóa bỏ).<br />
          • Mật khẩu, mã OTP, khóa bảo mật và dữ liệu sinh trắc học không bao giờ xuất hiện trong nhật ký; số CCCD và tài khoản ngân hàng tự động được ẩn bớt ký tự.
        </p>
      </details>

      {/* 5. MODAL CHI TIẾT NHẬT KÝ — CÔ LẬP TƯƠNG TÁC TUYỆT ĐỐI */}
      {entry &&
        createPortal(
          <div
            className="audit-modal-backdrop"
            role="presentation"
            onWheel={(e) => {
              if (dialogRef.current && !dialogRef.current.contains(e.target)) {
                e.preventDefault();
              }
            }}
          >
            <section
              ref={dialogRef}
              className="audit-modal-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="audit-detail-modal-title"
              onClick={(e) => e.stopPropagation()}
            >
              <header className="audit-modal-header">
                <div>
                  <p className="card-kicker" style={{ margin: 0 }}>
                    PHIẾU CHI TIẾT HOẠT ĐỘNG HỆ THỐNG
                  </p>
                  <h2 id="audit-detail-modal-title">{getNaturalTitle(entry)}</h2>
                </div>
                <button
                  ref={closeBtnRef}
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng cửa sổ chi tiết nhật ký"
                  onClick={() => setEntry(null)}
                >
                  <Icon name="close" size={18} />
                </button>
              </header>

              <div className="audit-modal-body">
                {/* Tóm tắt bằng câu tiếng Việt hoàn chỉnh */}
                <div
                  className={`audit-modal-sentence ${
                    entry.operation === 'blocked'
                      ? 'is-blocked'
                      : entry.operation === 'change'
                        ? 'is-change'
                        : ''
                  }`}
                >
                  {(() => {
                    const ts = formatAuditTimestamp(entry.occurredAt);
                    const roleVi = getRoleLabelVi(entry.actorRole, entry.actorRoleLabel);
                    const resVi = getResultLabelVi(entry.result, entry.resultLabel);
                    return (
                      <>
                        Vào lúc <strong>{ts.timeStr}</strong> ngày <strong>{ts.dateStr}</strong>,{' '}
                        <strong>{entry.actorName}</strong> (<em>{roleVi}</em>) đã thực hiện thao tác{' '}
                        <strong>&ldquo;{getNaturalTitle(entry)}&rdquo;</strong>. Trạng thái xử lý của hệ thống:{' '}
                        <strong>{resVi}</strong>.
                      </>
                    );
                  })()}
                </div>

                {/* 4 ô thông tin cốt lõi rõ ràng */}
                <div className="audit-modal-meta-grid">
                  <div className="audit-modal-meta-box">
                    <span>Người thực hiện</span>
                    <strong>{entry.actorName}</strong>
                    <small>
                      Vai trò: {getRoleLabelVi(entry.actorRole, entry.actorRoleLabel)}
                      {entry.actorUsername ? ` · Tài khoản: @${entry.actorUsername}` : ''}
                    </small>
                  </div>

                  <div className="audit-modal-meta-box">
                    <span>Thời điểm ghi nhận</span>
                    <strong>
                      {formatAuditTimestamp(entry.occurredAt).timeStr} —{' '}
                      {formatAuditTimestamp(entry.occurredAt).dateStr}
                    </strong>
                    <small>Theo múi giờ chuẩn Việt Nam (GMT+7)</small>
                  </div>

                  <div className="audit-modal-meta-box">
                    <span>Phân loại &amp; Nghiệp vụ</span>
                    <strong>{(OPERATION_META[entry.operation] || OPERATION_META.read).label}</strong>
                    <small>
                      Phân hệ:{' '}
                      {getCategoryLabelVi(
                        entry.category,
                        entry.categoryLabel,
                        options.categories
                      )}
                    </small>
                  </div>

                  <div className="audit-modal-meta-box">
                    <span>Kết quả &amp; Phạm vi quyền</span>
                    <strong
                      style={{
                        color: entry.operation === 'blocked' ? '#b91c1c' : '#047857'
                      }}
                    >
                      {getResultLabelVi(entry.result, entry.resultLabel)}
                    </strong>
                    <small>Phạm vi: {getScopeLabelVi(entry.scope, entry.scopeLabel)}</small>
                  </div>
                </div>

                {/* Ghi chú / Lý do nghiệp vụ nếu có */}
                {entry.reason && (
                  <div className="audit-context-card">
                    <strong>Lý do / Ghi chú đi kèm thao tác:</strong>
                    <div style={{ marginTop: 4 }}>{entry.reason}</div>
                  </div>
                )}

                {/* Bảng đối chiếu Trước -> Sau cho các thao tác Thay đổi dữ liệu */}
                {Array.isArray(entry.formattedChanges || entry.changes) &&
                (entry.formattedChanges || entry.changes).length > 0 ? (
                  <div className="audit-changes-section">
                    <h3>Chi tiết thông tin thay đổi (Trước → Sau)</h3>
                    <div className="audit-table-wrap" style={{ border: '1px solid #DFD3B6', borderRadius: 12 }}>
                      <table className="audit-table">
                        <thead>
                          <tr>
                            <th>Thông tin được cập nhật</th>
                            <th>Giá trị trước đó</th>
                            <th>Giá trị mới sau khi lưu</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(entry.formattedChanges || entry.changes).map((item) => (
                            <tr key={item.field}>
                              <td>
                                <strong>{item.fieldLabel || item.field}</strong>
                              </td>
                              <td>
                                <span className="audit-diff-before">
                                  {item.beforeText || formatNaturalValueFallback(item.before)}
                                </span>
                              </td>
                              <td>
                                <span className="audit-diff-after">
                                  {item.afterText || formatNaturalValueFallback(item.after)}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="audit-context-card">
                    <strong>Chi tiết ngữ cảnh thực hiện:</strong>
                    <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                      <li>
                        {entry.operation === 'blocked' ? (
                          <span>
                            Hệ thống đã tự động ngăn chặn yêu cầu này để bảo vệ dữ liệu theo quy chế phân quyền.
                          </span>
                        ) : Array.isArray(entry.recordIds) && entry.recordIds.length > 0 ? (
                          <span>
                            Số lượng hồ sơ được hệ thống trích xuất hiển thị:{' '}
                            <strong>{entry.recordIds.length} hồ sơ</strong>.
                          </span>
                        ) : (
                          <span>
                            Thao tác không làm thay đổi dữ liệu gốc (hoặc danh sách tra cứu tại thời điểm đó chưa phát sinh hồ sơ).
                          </span>
                        )}
                      </li>
                      <li>
                        Điều kiện bộ lọc người dùng đã chọn:{' '}
                        <strong>
                          {Array.isArray(entry.filterSummary) && entry.filterSummary.length > 0
                            ? entry.filterSummary.join(' · ')
                            : 'Xem mặc định (không áp bộ lọc phụ)'}
                        </strong>
                      </li>
                    </ul>
                  </div>
                )}

                {/* Khu vực đối soát kỹ thuật được thu gọn để không gây rối cho người dùng thông thường */}
                <details className="audit-tech-details">
                  <summary>Thông tin mã định danh đối soát kỹ thuật (dành cho bộ phận CNTT)</summary>
                  <div style={{ marginTop: 8, lineHeight: 1.6 }}>
                    <div>• Mã bản ghi nhật ký: <code>{String(entry._id)}</code></div>
                    <div>• Nguồn ghi nhận: <code>{entry.source}</code></div>
                    {entry.targetType && (
                      <div>
                        • Loại đối tượng dữ liệu: <code>{entry.targetType}</code>
                        {entry.targetId ? ` (ID: ${String(entry.targetId)})` : ''}
                      </div>
                    )}
                    {(entry.action || entry.route) && (
                      <div>
                        • Mã sự kiện / Đường dẫn hệ thống: <code>{entry.action || entry.route}</code>
                      </div>
                    )}
                  </div>
                </details>
              </div>

              <footer className="audit-modal-footer">
                <span style={{ fontSize: 13, color: '#475569' }}>
                  Nhấn phím <strong>Esc</strong> hoặc bấm nút Đóng để quay lại danh sách nhật ký.
                </span>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => setEntry(null)}
                >
                  Đóng cửa sổ
                </button>
              </footer>
            </section>
          </div>,
          document.body
        )}
    </div>
  );
}
