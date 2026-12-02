/**
 * Hộp thoại Hướng dẫn Sử dụng Chi tiết Từng Chức năng & Giải thích Trường Thông tin (`RoleFeatureGuideModal`).
 * - Tự động mở đúng bài hướng dẫn của trang & vai trò người dùng đang đứng.
 * - Cho phép chuyển nhanh sang xem các chức năng khác trong cùng vai trò hoặc tra cứu chéo tất cả 9 nhóm vai trò.
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { HOA_NANG_ASSETS } from '../constants/hoaNangDesignTokens';
import {
  FEATURE_GUIDES,
  ROLE_GUIDE_META,
  resolveActiveGuide,
} from '../constants/roleFeatureGuides';

function RoleFeatureGuideModalContent({
  onClose,
  currentPathname,
  currentRole,
}) {
  const initialGuide = useMemo(
    () => resolveActiveGuide(currentPathname, currentRole),
    [currentPathname, currentRole]
  );

  const [selectedRoleFilter, setSelectedRoleFilter] = useState(
    ROLE_GUIDE_META[currentRole] ? currentRole : 'all'
  );
  const [selectedGuideId, setSelectedGuideId] = useState(initialGuide?.id || FEATURE_GUIDES[0].id);

  // Đóng nhanh bằng phím Escape & khóa cuộn nền
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const visibleGuides = useMemo(() => {
    if (selectedRoleFilter === 'all') return FEATURE_GUIDES;
    const list = FEATURE_GUIDES.filter((g) => g.roles.includes(selectedRoleFilter));
    return list.length ? list : FEATURE_GUIDES;
  }, [selectedRoleFilter]);

  const activeGuide = useMemo(
    () =>
      visibleGuides.find((g) => g.id === selectedGuideId) ||
      FEATURE_GUIDES.find((g) => g.id === selectedGuideId) ||
      visibleGuides[0] ||
      FEATURE_GUIDES[0],
    [visibleGuides, selectedGuideId]
  );

  const activeRoleMeta = ROLE_GUIDE_META[selectedRoleFilter] || ROLE_GUIDE_META[currentRole] || null;

  return createPortal(
    <div
      className="modal-backdrop hn-guide-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hn-guide-modal-title"
      onClick={onClose}
    >
      <div
        className="content-card hn-guide-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="hn-guide-header">
          <div className="hn-guide-header-brand">
            <img
              src={HOA_NANG_ASSETS.mascot2D.reading}
              alt=""
              width={52}
              height={52}
              aria-hidden="true"
            />
            <div>
              <span className="hn-guide-kicker">
                CẨM NANG SỬ DỤNG &amp; GIẢI THÍCH TRƯỜNG DỮ LIỆU
              </span>
              <h2 id="hn-guide-modal-title">
                Hướng dẫn Thao tác Chi tiết theo Vai trò
              </h2>
            </div>
          </div>
          <button
            type="button"
            className="button button-secondary"
            onClick={onClose}
            aria-label="Đóng hướng dẫn"
          >
            ✕ Đóng
          </button>
        </header>

        <div className="hn-guide-role-bar" role="tablist" aria-label="Chọn vai trò cần xem hướng dẫn">
          {Object.values(ROLE_GUIDE_META).map((rm) => {
            const isCurrent = rm.key === selectedRoleFilter;
            const isMyLoginRole = rm.key === currentRole;
            return (
              <button
                key={rm.key}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                className={`hn-guide-role-pill ${isCurrent ? 'is-active' : ''}`}
                onClick={() => {
                  setSelectedRoleFilter(rm.key);
                  const firstForRole = FEATURE_GUIDES.find((g) => g.roles.includes(rm.key));
                  if (firstForRole) setSelectedGuideId(firstForRole.id);
                }}
              >
                <span>{rm.label}</span>
                {isMyLoginRole && <em className="hn-guide-my-tag">Vai trò của bạn</em>}
              </button>
            );
          })}
          <button
            type="button"
            role="tab"
            aria-selected={selectedRoleFilter === 'all'}
            className={`hn-guide-role-pill ${selectedRoleFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setSelectedRoleFilter('all')}
          >
            Tất cả chức năng ({FEATURE_GUIDES.length})
          </button>
        </div>

        {activeRoleMeta && selectedRoleFilter !== 'all' && (
          <div className="hn-guide-role-summary">
            <strong>Trách nhiệm chính ({activeRoleMeta.label}):</strong> {activeRoleMeta.summary}
          </div>
        )}

        <div className="hn-guide-body-grid">
          <aside className="hn-guide-topic-list" aria-label="Danh mục chức năng">
            <p className="hn-guide-list-label">CHỌN CHỨC NĂNG CẦN XEM ({visibleGuides.length})</p>
            {visibleGuides.map((g, idx) => {
              const selected = g.id === activeGuide.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  className={`hn-guide-topic-btn ${selected ? 'is-active' : ''}`}
                  onClick={() => setSelectedGuideId(g.id)}
                >
                  <span className="hn-guide-topic-index">{idx + 1}</span>
                  <span className="hn-guide-topic-text">{g.title}</span>
                </button>
              );
            })}
          </aside>

          <section className="hn-guide-detail-pane" aria-live="polite">
            <div className="hn-guide-purpose-card">
              <span className="hn-guide-section-tag">1. MỤC ĐÍCH CHỨC NĂNG</span>
              <h3>{activeGuide.title}</h3>
              <p>{activeGuide.purpose}</p>
            </div>

            <div className="hn-guide-section-block">
              <span className="hn-guide-section-tag">
                2. THAO TÁC THỰC HIỆN ({activeGuide.howToAddTitle})
              </span>
              <ol className="hn-guide-steps-list">
                {activeGuide.steps.map((st, idx) => (
                  <li key={idx}>
                    <span className="hn-guide-step-num">Bước {idx + 1}</span>
                    <span>{st}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="hn-guide-section-block">
              <span className="hn-guide-section-tag">
                3. CÁC TRƯỜNG THÔNG TIN CẦN NHẬP &amp; Ý NGHĨA CHI TIẾT
              </span>
              <div className="hn-guide-fields-table-wrap">
                <table className="hn-guide-fields-table">
                  <thead>
                    <tr>
                      <th>Trường thông tin</th>
                      <th>Mức độ</th>
                      <th>Ví dụ nhập chuẩn</th>
                      <th>Giải thích ý nghĩa &amp; Liên thông dữ liệu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeGuide.fields.map((f, idx) => (
                      <tr key={idx}>
                        <td>
                          <strong>{f.name}</strong>
                        </td>
                        <td>
                          <span className={`hn-guide-req-badge ${f.required ? 'req' : 'opt'}`}>
                            {f.required ? 'Bắt buộc *' : 'Tùy chọn'}
                          </span>
                        </td>
                        <td>
                          <code className="hn-guide-example-code">{f.example}</code>
                        </td>
                        <td>{f.meaning}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {activeGuide.tips?.length > 0 && (
              <div className="hn-guide-tips-box">
                <strong>💡 Lưu ý vận hành ổn định &amp; tránh nhầm lẫn:</strong>
                <ul>
                  {activeGuide.tips.map((tip, idx) => (
                    <li key={idx}>{tip}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default function RoleFeatureGuideModal({
  open,
  onClose,
  currentPathname = '/',
  currentRole = 'admin',
}) {
  if (!open || typeof document === 'undefined') return null;
  return (
    <RoleFeatureGuideModalContent
      key={`${currentRole}:${currentPathname}`}
      onClose={onClose}
      currentPathname={currentPathname}
      currentRole={currentRole}
    />
  );
}
