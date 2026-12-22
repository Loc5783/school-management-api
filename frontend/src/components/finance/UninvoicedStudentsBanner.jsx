import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import Icon from '../Icon';
import { formatVietnamPeriod } from '../../utils/dateHelpers';
import { matchesVietnameseKeyword } from '../../utils/vietnameseSearch';

/**
 * @fileoverview [P1-13] Thanh cảnh báo độ phủ phát hành Phiếu học phí theo kỳ ("Đã phát hành X/Y học sinh, còn Z chưa có phiếu")
 * kèm hộp thoại xem danh sách học sinh đang theo học chưa được phát hành phiếu trong kỳ.
 *
 * @param {{
 *   coverage?: {
 *     totalEnrolledStudents?: number,
 *     invoicedStudentsCount?: number,
 *     uninvoicedStudentsCount?: number,
 *     uninvoicedStudents?: Array<{ _id: string, studentCode?: string, fullName: string, className?: string }>
 *   } | null,
 *   period: string,
 *   onIssueClick?: (() => void) | null
 * }} props
 */
export default function UninvoicedStudentsBanner({ coverage, period, onIssueClick = null }) {
  const [openModal, setOpenModal] = useState(false);
  const [keyword, setKeyword] = useState('');
  const periodDisplay = formatVietnamPeriod(period);

  const totalEnrolled = Number(coverage?.totalEnrolledStudents || 0);
  const invoiced = Number(coverage?.invoicedStudentsCount || 0);
  const uninvoiced = Number(coverage?.uninvoicedStudentsCount || 0);
  const students = useMemo(
    () => (Array.isArray(coverage?.uninvoicedStudents) ? coverage.uninvoicedStudents : []),
    [coverage]
  );

  const filteredStudents = useMemo(() => {
    if (!keyword.trim()) return students;
    return students.filter((s) =>
      matchesVietnameseKeyword(keyword, [s.fullName, s.studentCode, s.className])
    );
  }, [students, keyword]);

  if (!coverage || totalEnrolled <= 0) return null;

  const isComplete = uninvoiced === 0;

  return (
    <>
      <section
        className="content-card"
        role="status"
        style={{
          padding: '14px 18px',
          marginBottom: 14,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          background: isComplete ? '#F0FDF4' : '#FFFBEB',
          border: `1.5px solid ${isComplete ? '#86EFAC' : '#F59E0B'}`
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: '1 1 320px' }}>
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: isComplete ? '#DCFCE7' : '#FEF3C7',
              color: isComplete ? '#166534' : '#B45309',
              flexShrink: 0
            }}
          >
            <Icon name={isComplete ? 'checkCircle' : 'alertTriangle'} size={18} />
          </span>
          <div>
            <strong style={{ display: 'block', fontSize: 14, color: isComplete ? '#14532D' : '#92400E' }}>
              Đã phát hành {invoiced}/{totalEnrolled} học sinh
              {isComplete ? ' (đã đủ 100% sĩ số đang theo học)' : `, còn ${uninvoiced} chưa có phiếu`}
            </strong>
            <small style={{ color: isComplete ? '#166534' : '#B45309' }}>
              {isComplete
                ? `Toàn bộ học sinh đang theo học đã có phiếu học phí kỳ ${periodDisplay}.`
                : `Kỳ ${periodDisplay} vẫn còn ${uninvoiced} học sinh đang theo học chưa được lập phiếu học phí.`}
            </small>
          </div>
        </div>

        {!isComplete && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                setKeyword('');
                setOpenModal(true);
              }}
            >
              Xem danh sách ({uninvoiced})
            </button>
            {onIssueClick ? (
              <button type="button" className="button button-primary" onClick={onIssueClick}>
                Lập phiếu bổ sung
              </button>
            ) : (
              <Link className="button button-primary" to={`/finance?tab=create&period=${period}`}>
                Lập phiếu kỳ {periodDisplay}
              </Link>
            )}
          </div>
        )}
      </section>

      {openModal &&
        createPortal(
          <div
            className="account-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`Danh sách học sinh chưa có phiếu học phí kỳ ${periodDisplay}`}
            onClick={() => setOpenModal(false)}
          >
            <div
              className="account-modal-card"
              style={{ maxWidth: 680, width: 'min(680px, 94vw)', maxHeight: '86vh', padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="modal-header"
                style={{ padding: '18px 22px 14px', borderBottom: '1px solid #EDE5D0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}
              >
                <div>
                  <p className="card-kicker" style={{ margin: 0 }}>RÀ SOÁT ĐỘ PHỦ KỲ {periodDisplay}</p>
                  <h3 style={{ margin: '4px 0 0' }}>
                    {uninvoiced} học sinh chưa có phiếu học phí
                  </h3>
                </div>
                <button
                  type="button"
                  className="modal-close-x"
                  aria-label="Đóng hộp thoại"
                  onClick={() => setOpenModal(false)}
                  style={{ width: 34, height: 34, borderRadius: 9, border: '1px solid #DFD3B6', background: '#FFFDF9', cursor: 'pointer', fontSize: 18, fontWeight: 700 }}
                >
                  ×
                </button>
              </div>

              <div style={{ padding: '12px 20px', borderBottom: '1px solid #EDE5D0' }}>
                <input
                  type="search"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="Tìm nhanh theo tên học sinh, mã học sinh hoặc lớp..."
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 10,
                    border: '1px solid #D6C7A9',
                    fontSize: 13.5
                  }}
                />
              </div>

              <div style={{ overflowY: 'auto', padding: '0 20px', flex: '1 1 auto' }}>
                <table className="data-table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>Mã HS</th>
                      <th>Họ và tên học sinh</th>
                      <th>Lớp hiện tại</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStudents.length === 0 ? (
                      <tr>
                        <td colSpan={3} style={{ textAlign: 'center', padding: '20px 8px', color: '#64748B' }}>
                          Không tìm thấy học sinh khớp từ khóa.
                        </td>
                      </tr>
                    ) : (
                      filteredStudents.map((stu) => (
                        <tr key={stu._id}>
                          <td><code>{stu.studentCode || '—'}</code></td>
                          <td><strong>{stu.fullName}</strong></td>
                          <td>{stu.className || 'Chưa xếp lớp'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="modal-footer" style={{ padding: '12px 20px', borderTop: '1px solid #EDE5D0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <small style={{ color: '#64748B' }}>
                  Hiển thị {filteredStudents.length}/{students.length} học sinh chưa lập phiếu
                </small>
                <div style={{ display: 'flex', gap: 8 }}>
                  {onIssueClick ? (
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => {
                        setOpenModal(false);
                        onIssueClick();
                      }}
                    >
                      Chuyển sang Tạo kỳ thu
                    </button>
                  ) : (
                    <Link
                      className="button button-primary"
                      to={`/finance?tab=create&period=${period}`}
                      onClick={() => setOpenModal(false)}
                    >
                      Chuyển sang Tạo kỳ thu
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
