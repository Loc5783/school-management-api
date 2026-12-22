import Icon from '../Icon';
import { PURGE_MODE_OPTIONS } from './superAdminAuditConstants';

/**
 * Khối chọn nhiều trường, lưới 3 chế độ nằm ngang cân đối & 4 ô thống kê dữ liệu chịu tác động.
 */
export default function PurgeImpactWarningSection({
  multiMode,
  schools = [],
  selectedIds = [],
  effectiveMode,
  loadingPreview,
  preview,
  onSelectIds,
  onToggleSchoolId,
  onChangeMode
}) {
  const counts = preview?.impactCounts || {};
  const isCleanOnly = effectiveMode === 'CLEAN_TRANSACTIONS';
  const isDeleteAll = effectiveMode === 'DELETE_SCHOOL';

  return (
    <>
      {multiMode && (
        <div className="sa-purge-multi-picker">
          <div className="sa-purge-multi-bar">
            <strong style={{ fontSize: 13, color: '#0F172A' }}>
              Chọn trường cần thực hiện ({selectedIds.length}/{schools.length} trường trên trang)
            </strong>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: '4px 10px', minHeight: 28, fontSize: 11.8 }}
                onClick={() => onSelectIds(schools.filter((s) => s.isDemoTenant).map((s) => String(s._id)))}
              >
                Chọn trường Demo
              </button>
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: '4px 10px', minHeight: 28, fontSize: 11.8 }}
                onClick={() => onSelectIds(schools.map((s) => String(s._id)))}
              >
                Chọn tất cả ({schools.length})
              </button>
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: '4px 10px', minHeight: 28, fontSize: 11.8 }}
                onClick={() => onSelectIds([])}
              >
                Bỏ chọn
              </button>
            </div>
          </div>
          <div className="sa-purge-multi-list">
            {schools.map((s) => {
              const checked = selectedIds.includes(String(s._id));
              return (
                <label key={s._id} className={`sa-purge-school-chip ${checked ? 'is-checked' : ''}`}>
                  <input type="checkbox" checked={checked} onChange={() => onToggleSchoolId(s._id)} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <strong>[{s.code}]</strong> {s.displayName || s.name}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div className="sa-purge-mode-grid" role="radiogroup" aria-label="Chế độ dọn dữ liệu hoặc xóa trường">
        {PURGE_MODE_OPTIONS.map((opt) => {
          const disabledOpt = opt.singleOnly && selectedIds.length > 1;
          const selected = effectiveMode === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabledOpt}
              onClick={() => onChangeMode(opt.key)}
              className={`sa-purge-mode-card mode-${opt.key} ${selected ? 'is-active' : ''}`}
              style={
                selected
                  ? {
                      borderColor: opt.border,
                      background: opt.bg,
                      boxShadow: `0 0 0 2px ${opt.border}26`
                    }
                  : undefined
              }
            >
              <div className="sa-purge-mode-top">
                <span
                  className="sa-purge-mode-badge"
                  style={{ background: `${opt.tone}18`, color: opt.tone }}
                >
                  {opt.badge}
                </span>
                <span
                  className="sa-purge-radio-dot"
                  style={selected ? { borderColor: opt.tone, color: opt.tone } : undefined}
                />
              </div>
              <h4 className="sa-purge-mode-title" style={selected ? { color: opt.tone } : undefined}>
                {opt.shortTitle}
              </h4>
              <p className="sa-purge-mode-desc">{opt.deletedSummary}</p>
              <div className="sa-purge-mode-keep">✓ {opt.keptSummary}</div>
            </button>
          );
        })}
      </div>

      <div className="sa-purge-impact-box">
        <div className="sa-purge-impact-head">
          <span className="sa-purge-impact-title">
            <Icon name="alertTriangle" size={15} />
            <span>Quy mô dữ liệu thực tế chịu tác động (Không thể hoàn tác)</span>
          </span>
          <span className="sa-purge-audit-pill">
            Ghi Log SuperAdmin: Người làm · Giờ GMT+7 · Địa chỉ IP
          </span>
        </div>

        {loadingPreview ? (
          <div style={{ fontSize: 12.5, color: '#7F1D1D', padding: '4px 0' }}>
            Đang kiểm đếm số lượng bản ghi thực tế của trường...
          </div>
        ) : preview ? (
          <div className="sa-purge-stat-grid">
            <div className="sa-purge-stat-tile">
              <small>HỌC SINH &amp; LỚP HỌC</small>
              <strong>{counts.students ?? 0} HS · {counts.classrooms ?? 0} lớp</strong>
              <span className={`sa-purge-stat-tag ${isCleanOnly ? 'is-keep' : 'is-delete'}`}>
                {isCleanOnly ? '✓ Giữ nguyên' : '✕ Sẽ xóa sạch'}
              </span>
            </div>
            <div className="sa-purge-stat-tile">
              <small>NHÂN SỰ &amp; TK NỘI BỘ / PH</small>
              <strong>{counts.employees ?? 0} NS · {(counts.staffAndBranchAccounts ?? 0) + (counts.parentAccounts ?? 0)} TK</strong>
              <span className={`sa-purge-stat-tag ${isCleanOnly ? 'is-keep' : 'is-delete'}`}>
                {isCleanOnly ? '✓ Giữ nguyên' : '✕ Sẽ xóa sạch'}
              </span>
            </div>
            <div className="sa-purge-stat-tile">
              <small>TK ADMIN TRƯỜNG GỐC</small>
              <strong>{counts.rootAdmins ?? 0} tài khoản</strong>
              <span className={`sa-purge-stat-tag ${isDeleteAll ? 'is-delete' : 'is-keep'}`}>
                {isDeleteAll ? '✕ Xóa vĩnh viễn' : '✓ Được giữ lại'}
              </span>
            </div>
            <div className="sa-purge-stat-tile">
              <small>GIAO DỊCH PHÁT SINH</small>
              <strong>{counts.tuitionInvoices ?? 0} HP · {(counts.studentAttendances ?? 0) + (counts.staffAttendances ?? 0)} công</strong>
              <span className="sa-purge-stat-tag is-delete">
                ✕ Sẽ dọn sạch
              </span>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 12.5, color: '#7F1D1D', padding: '4px 0' }}>
            Vui lòng chọn ít nhất 1 trường học ở danh sách trên để kiểm tra số lượng bản ghi.
          </div>
        )}
      </div>
    </>
  );
}
