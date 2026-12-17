/**
 * @fileoverview Danh sách phân hiệu hiện có trong hộp thoại Mở nhanh Phân hiệu (`QuickCampusModal`).
 */

/**
 * Hiển thị danh sách phân hiệu hiện hữu kèm thao tác Khóa/Mở khóa hoặc Xóa phân hiệu trống.
 *
 * @param {object} props
 * @param {Array} props.campuses - Danh sách phân hiệu của trường
 * @param {boolean} props.loading - Đang tải danh sách
 * @param {string} props.loadError - Lỗi tải danh sách nếu có
 * @param {string} props.busyCampusId - ID phân hiệu đang xử lý
 * @param {Function} props.onToggleLock - Khóa hoặc mở khóa phân hiệu con
 * @param {Function} props.onDeleteEmpty - Xóa phân hiệu con chưa có dữ liệu
 * @param {Function} [props.onOpenAdvanced] - Mở màn hình chỉnh hạn mức chi tiết từng phân hiệu
 */
export default function QuickCampusExistingList({
  campuses = [],
  loading,
  loadError,
  busyCampusId,
  onToggleLock,
  onDeleteEmpty,
  onOpenAdvanced
}) {
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <strong style={{ fontSize: 13, color: '#334155' }}>
          Danh sách phân hiệu hiện có ({campuses.length})
        </strong>
        {onOpenAdvanced && (
          <button type="button" className="sa-link-inline-btn" onClick={onOpenAdvanced}>
            Chỉnh hạn mức chi tiết từng cơ sở →
          </button>
        )}
      </div>

      {loading ? (
        <div className="inline-loader" style={{ padding: '12px 0' }}>Đang tải danh sách phân hiệu...</div>
      ) : loadError ? (
        <p className="form-error">{loadError}</p>
      ) : campuses.length === 0 ? (
        <p style={{ fontSize: 12.8, color: '#64748B', margin: 0 }}>Chưa có phân hiệu nào được ghi nhận.</p>
      ) : (
        <div className="sa-quick-campus-list">
          {campuses.map((cp) => {
            const isMain = String(cp.code || '').toUpperCase() === 'CS-CHINH';
            const classCount = cp.classroomCount ?? cp.usage?.classrooms ?? 0;
            const studentCount = cp.studentCount ?? cp.usage?.students ?? 0;
            const staffCount = cp.staffCount ?? cp.usage?.staff ?? 0;
            const isEmpty = !isMain && classCount === 0 && studentCount === 0 && staffCount === 0;
            return (
              <div key={cp._id || cp.code} className={`sa-quick-campus-row ${cp.platformLocked ? 'is-locked' : ''}`}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="sa-school-code-pill" style={{ fontSize: 11 }}>{cp.code}</span>
                    <strong style={{ fontSize: 13.5, color: '#0F172A' }}>{cp.name}</strong>
                    <span
                      className={`student-status ${cp.platformLocked || cp.isActive === false ? 'withdrawn' : 'enrolled'}`}
                      style={{ fontSize: 11, padding: '1px 8px' }}
                    >
                      {cp.platformLocked ? 'Đang khóa' : cp.isActive === false ? 'Tạm ngưng' : isMain ? 'Trụ sở chính' : 'Hoạt động'}
                    </span>
                  </div>
                  <small style={{ color: '#64748B', fontSize: 12 }}>
                    {classCount}/{cp.maxClassrooms || 20} lớp · {studentCount} HS · {staffCount} NS
                    {cp.address ? ` · ${cp.address}` : ''}
                  </small>
                </div>

                {!isMain && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ padding: '4px 10px', minHeight: 28, fontSize: 12 }}
                      disabled={Boolean(busyCampusId)}
                      onClick={() => onToggleLock(cp)}
                    >
                      {cp.platformLocked ? 'Mở khóa' : 'Khóa'}
                    </button>
                    {isEmpty && (
                      <button
                        type="button"
                        className="button button-danger"
                        style={{ padding: '4px 10px', minHeight: 28, fontSize: 12 }}
                        disabled={Boolean(busyCampusId)}
                        onClick={() => onDeleteEmpty(cp)}
                      >
                        Xóa
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
