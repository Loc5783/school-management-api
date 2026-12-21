/**
 * @fileoverview Thanh Cảnh báo Giáo viên Nghỉ làm & Xử lý Nhanh Lớp Thiếu Giáo viên
 * dành cho Nhân sự (HR), Tổng phụ trách Chuyên môn, Ban Giám hiệu & Quản trị trường.
 */

import { Link } from 'react-router-dom';
import Icon from '../../../components/Icon';
import '../styles/classroomContinuity.css';

/**
 * Hiển thị tổng quan cảnh báo liên tục giáo viên lớp học và các nút xử lý 1 chạm khi thiếu dữ liệu.
 *
 * @param {Object} props
 * @param {Object|null} props.report - Kết quả từ `/api/teacher-continuity/overview`
 * @param {boolean} props.canManageContinuity - Người dùng có quyền gán/đôn GV & làm sạch dữ liệu
 * @param {boolean} props.canOpenHrStaffing - Trường mở phân hệ HR và vai trò được vào `/hr`
 * @param {boolean} props.onlyAlertClasses - Đang bật bộ lọc chỉ xem lớp thiếu/vắng GV
 * @param {(next: boolean) => void} props.onToggleOnlyAlertClasses
 * @param {boolean} props.reconciling - Trạng thái đang đồng bộ / đôn tiếp quản
 * @param {(options?: Object) => void} props.onReconcile
 * @param {(classroomId: string) => void} props.onAssignTeacherForClassroom
 */
export default function ClassroomContinuityAlertBar({
  report,
  canManageContinuity = false,
  canOpenHrStaffing = false,
  onlyAlertClasses = false,
  onToggleOnlyAlertClasses,
  reconciling = false,
  onReconcile,
  onAssignTeacherForClassroom
}) {
  if (!report?.summary) return null;

  const { summary, alerts = [] } = report;
  const hasCritical = summary.criticalUnassignedCount > 0;
  const hasAnyAlert = alerts.length > 0 || summary.orphanReferenceClassCount > 0;

  if (!hasAnyAlert) {
    return (
      <section className="kx-continuity-banner is-healthy" aria-label="Trạng thái giáo viên đứng lớp">
        <div className="kx-continuity-head">
          <div>
            <p className="kx-continuity-kicker">GIÁM SÁT LIÊN TỤC GIÁO VIÊN &amp; DỮ LIỆU LỚP</p>
            <h3 className="kx-continuity-title">
              Tất cả lớp đang có học sinh đều đủ giáo viên phụ trách hôm nay
            </h3>
            <p className="kx-continuity-sub">
              Hệ thống tự động cảnh báo cho HR, Tổng phụ trách, Ban Giám hiệu &amp; Giáo viên phụ ngay khi có giáo viên nghỉ phép hoặc biến động nhân sự.
            </p>
          </div>
          <span className="kx-continuity-pill ok">
            <Icon name="check" size={14} />
            <span>
              {summary.healthyCount}/{summary.enrolledClassroomsCount ?? summary.totalClassrooms} lớp có học sinh ổn định
              {summary.emptyClassroomsCount > 0 ? ` · ${summary.emptyClassroomsCount} lớp chưa có học sinh` : ''}
            </span>
          </span>
        </div>
      </section>
    );
  }

  return (
    <section
      className={`kx-continuity-banner ${hasCritical ? 'is-critical' : ''}`}
      aria-label="Cảnh báo lớp có giáo viên nghỉ làm hoặc thiếu dữ liệu phân công"
    >
      <div className="kx-continuity-head">
        <div>
          <p className="kx-continuity-kicker">
            CẢNH BÁO GIÁO VIÊN NGHỈ LÀM &amp; XỬ LÝ LỚP THIẾU GIÁO VIÊN ({alerts.length})
          </p>
          <h3 className="kx-continuity-title">
            {hasCritical
              ? `Khẩn: Có ${summary.criticalUnassignedCount} lớp đang có học sinh nhưng trống hoàn toàn giáo viên!`
              : `Phát hiện ${alerts.length} lớp có giáo viên nghỉ làm, khuyết GV Chủ nhiệm hoặc thiếu dữ liệu`}
          </h3>
          <p className="kx-continuity-sub">
            HR, Tổng phụ trách chuyên môn và Giáo viên phụ cùng lớp đều được đồng bộ cảnh báo để tiếp quản Điểm danh, Báo suất ăn Bếp, Đón trả &amp; Sổ chăm sóc không gián đoạn.
          </p>
        </div>

        <div className="kx-continuity-toolbar">
          {typeof onToggleOnlyAlertClasses === 'function' && alerts.length > 0 && (
            <button
              type="button"
              className={`button ${onlyAlertClasses ? 'button-primary' : 'button-secondary'}`}
              onClick={() => onToggleOnlyAlertClasses(!onlyAlertClasses)}
            >
              <Icon name="alertCircle" size={16} />
              <span>{onlyAlertClasses ? 'Hiện tất cả lớp' : `Lọc ${alerts.length} lớp thiếu/vắng GV`}</span>
            </button>
          )}

          {canManageContinuity && summary.missingHomeroomCoveredCount > 0 && (
            <button
              type="button"
              className="button button-primary"
              disabled={reconciling}
              onClick={() => onReconcile?.({ autoPromoteSupport: true })}
              title="Tự động bổ nhiệm Giáo viên phụ lớp đủ điều kiện lên làm GV Chủ nhiệm cho các lớp đang khuyết GVCN"
            >
              <Icon name="users" size={16} />
              <span>{reconciling ? 'Đang xử lý...' : 'Tự đôn GV phụ tiếp quản lớp khuyết'}</span>
            </button>
          )}

          {canManageContinuity && summary.orphanReferenceClassCount > 0 && (
            <button
              type="button"
              className="button button-secondary"
              disabled={reconciling}
              onClick={() => onReconcile?.({ autoPromoteSupport: false })}
              title="Gỡ tham chiếu giáo viên cũ đã nghỉ việc/khóa tài khoản và đồng bộ lại sĩ số thực tế"
            >
              <Icon name="check" size={16} />
              <span>{reconciling ? 'Đang đồng bộ...' : `Làm sạch ${summary.orphanReferenceClassCount} lớp lệch dữ liệu`}</span>
            </button>
          )}
        </div>
      </div>

      <div className="kx-continuity-pills">
        {summary.criticalUnassignedCount > 0 && (
          <span className="kx-continuity-pill critical">
            Trống toàn bộ GV: {summary.criticalUnassignedCount} lớp
          </span>
        )}
        {summary.absentTeacherClassCount > 0 && (
          <span className="kx-continuity-pill warning">
            Có GV nghỉ hôm nay: {summary.absentTeacherClassCount} lớp
          </span>
        )}
        {summary.missingHomeroomCoveredCount > 0 && (
          <span className="kx-continuity-pill warning">
            Khuyết GVCN (GV phụ đang gánh): {summary.missingHomeroomCoveredCount} lớp
          </span>
        )}
        {summary.orphanReferenceClassCount > 0 && (
          <span className="kx-continuity-pill info">
            Cần đồng bộ dữ liệu cũ: {summary.orphanReferenceClassCount} lớp
          </span>
        )}
      </div>

      {alerts.length > 0 && (
        <div className="kx-continuity-grid">
          {alerts.slice(0, 6).map((cls) => {
            const firstPromotable = cls.promotableSupportTeachers?.[0] || null;
            return (
              <article
                key={cls.classroomId}
                className={`kx-continuity-card ${cls.severity === 'critical' ? 'critical' : 'warning'}`}
              >
                <div>
                  <div className="kx-continuity-card-top">
                    <span className="kx-continuity-class-name">
                      {cls.name} {cls.campus ? `· ${cls.campus}` : ''}
                    </span>
                    <span className="kx-continuity-student-tag">{cls.studentCount} học sinh</span>
                  </div>
                  <p className="kx-continuity-headline">{cls.statusHeadline}</p>
                  {cls.fallbackGuidance && (
                    <p className="kx-continuity-guidance">{cls.fallbackGuidance}</p>
                  )}
                </div>

                {canManageContinuity && (
                  <div className="kx-continuity-card-actions">
                    {firstPromotable && (
                      <button
                        type="button"
                        className="button button-primary"
                        style={{ minHeight: 32, padding: '0 10px', fontSize: 12.5 }}
                        disabled={reconciling}
                        onClick={() =>
                          onReconcile?.({
                            classroomId: cls.classroomId,
                            promoteTeacherId: firstPromotable.teacherId
                          })
                        }
                      >
                        Đôn {firstPromotable.name} làm GVCN
                      </button>
                    )}

                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ minHeight: 32, padding: '0 10px', fontSize: 12.5 }}
                      disabled={reconciling}
                      onClick={() => onAssignTeacherForClassroom?.(String(cls.classroomId))}
                    >
                      Gán giáo viên
                    </button>

                    {canOpenHrStaffing && cls.absentTeachers?.length > 0 && (
                      <Link
                        to="/hr?tab=staffing"
                        className="button button-secondary"
                        style={{ minHeight: 32, padding: '0 10px', fontSize: 12.5 }}
                      >
                        Phân dạy thay →
                      </Link>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
