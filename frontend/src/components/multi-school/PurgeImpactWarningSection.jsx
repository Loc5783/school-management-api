import Icon from '../Icon';
import { PURGE_MODE_OPTIONS } from './superAdminAuditConstants';

/**
 * Khối chọn nhiều trường, chọn chế độ Dọn/Xóa trắng/Xóa vĩnh viễn & Bảng cảnh báo quy mô bản ghi thực tế.
 */
export default function PurgeImpactWarningSection({
  multiMode,
  initialSchool,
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

  return (
    <>
      {multiMode ? (
        <div style={{ marginBottom: 14, padding: 12, borderRadius: 12, border: '1px solid #DFD3B6', background: '#FFFDF7' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <strong style={{ fontSize: 13.5 }}>Chọn trường cần dọn / xóa trắng ({selectedIds.length} đã chọn)</strong>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: '4px 10px', minHeight: 28, fontSize: 12 }}
                onClick={() => onSelectIds(schools.filter((s) => s.isDemoTenant).map((s) => String(s._id)))}
              >
                Chọn trường Demo
              </button>
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: '4px 10px', minHeight: 28, fontSize: 12 }}
                onClick={() => onSelectIds(schools.map((s) => String(s._id)))}
              >
                Chọn tất cả trang này ({schools.length})
              </button>
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: '4px 10px', minHeight: 28, fontSize: 12 }}
                onClick={() => onSelectIds([])}
              >
                Bỏ chọn
              </button>
            </div>
          </div>
          <div style={{ maxHeight: 145, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 6 }}>
            {schools.map((s) => {
              const checked = selectedIds.includes(String(s._id));
              return (
                <label
                  key={s._id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: checked ? '1.5px solid #C2410C' : '1px solid #E2E8F0',
                    background: checked ? '#FFF7ED' : '#FFFFFF',
                    fontSize: 12.5,
                    cursor: 'pointer'
                  }}
                >
                  <input type="checkbox" checked={checked} onChange={() => onToggleSchoolId(s._id)} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <strong>[{s.code}]</strong> {s.displayName || s.name}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ) : initialSchool && (
        <div style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 10, background: '#FAF3DF', border: '1px solid #DFD3B6', fontSize: 13 }}>
          Đang thao tác trên trường: <strong>[{initialSchool.code}] {initialSchool.displayName || initialSchool.name}</strong>
        </div>
      )}

      <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
        {PURGE_MODE_OPTIONS.map((opt) => {
          const disabledOpt = opt.singleOnly && selectedIds.length > 1;
          const selected = effectiveMode === opt.key;
          return (
            <label
              key={opt.key}
              style={{
                display: 'block',
                padding: '10px 13px',
                borderRadius: 11,
                border: selected ? `2px solid ${opt.tone}` : `1px solid ${opt.border}`,
                background: disabledOpt ? '#F8FAFC' : opt.bg,
                opacity: disabledOpt ? 0.55 : 1,
                cursor: disabledOpt ? 'not-allowed' : 'pointer'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: opt.tone, fontSize: 13.5 }}>
                <input type="radio" name="purgeMode" disabled={disabledOpt} checked={selected} onChange={() => onChangeMode(opt.key)} />
                <span>{opt.title}</span>
              </div>
              <div style={{ marginLeft: 24, marginTop: 4, fontSize: 12.2, color: '#334155', lineHeight: 1.45 }}>
                <div><strong>• Sẽ xóa:</strong> {opt.deletedSummary}</div>
                <div><strong>• Giữ lại:</strong> {opt.keptSummary}</div>
              </div>
            </label>
          );
        })}
      </div>

      <div style={{ marginBottom: 14, padding: '12px 14px', borderRadius: 11, background: '#FEF2F2', border: '1.5px solid #FCA5A5', color: '#7F1D1D', fontSize: 12.5 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 800, fontSize: 13, marginBottom: 6 }}>
          <Icon name="alertCircle" size={16} />
          <span>CẢNH BÁO TÁC ĐỘNG KHÔNG THỂ HOÀN TÁC</span>
        </div>
        {loadingPreview ? (
          <div>Đang kiểm đếm quy mô dữ liệu thực tế của trường...</div>
        ) : preview ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '4px 12px', marginBottom: 6 }}>
            <span>• Học sinh: <strong>{counts.students ?? 0}</strong></span>
            <span>• Lớp học: <strong>{counts.classrooms ?? 0}</strong></span>
            <span>• Hồ sơ nhân sự: <strong>{counts.employees ?? 0}</strong></span>
            <span>• TK Nhân sự / Phụ huynh: <strong>{counts.staffAndBranchAccounts ?? 0} / {counts.parentAccounts ?? 0}</strong></span>
            <span>• TK Admin trường gốc: <strong>{counts.rootAdmins ?? 0}</strong></span>
            <span>• Phiếu học phí: <strong>{counts.tuitionInvoices ?? 0}</strong></span>
            <span>• Điểm danh HS / NV: <strong>{counts.studentAttendances ?? 0} / {counts.staffAttendances ?? 0}</strong></span>
            <span>• Thực đơn / Lưu mẫu: <strong>{counts.menus ?? 0} / {counts.foodSamples ?? 0}</strong></span>
          </div>
        ) : (
          <div>Vui lòng chọn ít nhất 1 trường để xem số lượng bản ghi bị ảnh hưởng.</div>
        )}
        <div style={{ fontSize: 12, color: '#991B1B', borderTop: '1px dashed #FCA5A5', paddingTop: 6 }}>
          Mọi thao tác được ghi vào <strong>Nhật ký Cấp Hệ thống (SuperAdmin)</strong> kèm: <strong>Ai thực hiện, Hành động &amp; Lý do, Thời gian chính xác (GMT+7) và Địa chỉ IP</strong>.
        </div>
      </div>
    </>
  );
}
