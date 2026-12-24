/**
 * @fileoverview Màn hình phê duyệt đơn xin nghỉ phép của nhân sự (BGH / HR).
 * Tập trung hiển thị trực tiếp danh sách đơn nghỉ phép cần xử lý (Duyệt / Từ chối) ngay đầu trang,
 * bỏ bảng thống kê toàn bộ nhân sự để không đẩy nội dung chính xuống cuối trang khi đông nhân viên.
 */

import { useCallback, useEffect, useState } from 'react';
import { getEmployeeLeaves, getEmployeeLeaveOverview, reviewEmployeeLeave } from '../api/hr';
import LeaveReviewModal from './hr/LeaveReviewModal';
import LeaveShortageAlertBar from './hr/LeaveShortageAlertBar';
import { LEAVE_TYPE_LABEL, formatLeaveDateVi } from './hr/leaveUiHelpers';
import DatePickerInput from './ui/DatePickerInput';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const STATUS_LABEL = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối' };

const STATUS_BADGE_STYLE = {
  pending: { background: '#FEF3C7', color: '#92400E', border: '1px solid #FCD34D' },
  approved: { background: '#DCFCE7', color: '#166534', border: '1px solid #86EFAC' },
  rejected: { background: '#FEE2E2', color: '#991B1B', border: '1px solid #FCA5A5' }
};

const STATUS_FILTER_OPTIONS = [
  { value: 'pending', label: 'Chờ duyệt' },
  { value: 'approved', label: 'Đã duyệt' },
  { value: 'rejected', label: 'Từ chối' },
  { value: '', label: 'Tất cả đơn' }
];

const FILTER_INPUT_STYLE = { minHeight: 38, padding: '0 10px', borderRadius: 10, border: '1px solid #D5DEC9' };
const FILTER_LABEL_STYLE = { display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#4B5D4C' };

/**
 * Bảng duyệt đơn xin nghỉ phép nhân sự gọn trực diện (`canApprove`, `onOpenStaffing`, `onPendingCountChange`).
 */
export default function EmployeeLeavePanel({ canApprove, onOpenStaffing, onPendingCountChange }) {
  const [year, setYear] = useState(Number(today().slice(0, 4)));
  const [date, setDate] = useState(today);
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [impact, setImpact] = useState(null);
  const [requests, setRequests] = useState([]);
  const [review, setReview] = useState(null);
  const [reviewNote, setReviewNote] = useState('');
  const [state, setState] = useState({ loading: true, saving: false, error: '', notice: '' });

  const load = useCallback(async () => {
    setState((old) => ({ ...old, loading: true, error: '' }));
    try {
      const [overviewRes, requestsRes] = await Promise.all([
        getEmployeeLeaveOverview({ year, date, includeEmployees: 0 }),
        getEmployeeLeaves({ year, page, limit: 15, ...(status && { status }) })
      ]);
      setImpact(overviewRes.data?.data?.impact || null);
      setRequests(requestsRes.data?.data || []);
      const pag = requestsRes.data?.pagination || { page: 1, totalPages: 1, total: 0 };
      setPagination(pag);
      if (status === 'pending' && typeof onPendingCountChange === 'function') {
        onPendingCountChange(pag.total || 0);
      }
      setState((old) => ({ ...old, loading: false }));
    } catch (error) {
      setState((old) => ({
        ...old,
        loading: false,
        error: error.response?.data?.message || 'Không thể tải danh sách đơn nghỉ phép.'
      }));
    }
  }, [year, date, status, page, onPendingCountChange]);

  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const submitReview = async (event) => {
    event.preventDefault();
    if (!review) return;
    setState((old) => ({ ...old, saving: true, error: '' }));
    try {
      await reviewEmployeeLeave(review.item._id, {
        approved: review.approved,
        rejectionReason: review.approved ? '' : reviewNote
      });
      const wasApproved = Boolean(review.approved);
      const rawApprovedStart = review.item?.startDate ? String(review.item.startDate) : '';
      const approvedStartYmd = /^\d{4}-\d{2}-\d{2}/.test(rawApprovedStart)
        ? rawApprovedStart.slice(0, 10)
        : '';
      setReview(null);
      setReviewNote('');
      if (wasApproved && approvedStartYmd && approvedStartYmd !== date) {
        setDate(approvedStartYmd);
      } else {
        await load();
      }
      setState((old) => ({
        ...old,
        saving: false,
        notice: wasApproved
          ? 'Đã duyệt đơn nghỉ phép. Ngày kiểm tra lớp đã chuyển tới ngày nghỉ để rà soát cảnh báo thiếu giáo viên.'
          : 'Đã từ chối đơn nghỉ phép.'
      }));
    } catch (error) {
      setState((old) => ({
        ...old,
        saving: false,
        error: error.response?.data?.message || 'Không thể xử lý đơn nghỉ phép.'
      }));
    }
  };

  const hasShortage = Boolean(impact?.teacherShortages?.length || impact?.uncoveredShifts?.length);

  return (
    <div className="staffing-page" style={{ gap: 14 }}>
      {state.error && <div className="form-error">{state.error}</div>}
      {state.notice && <div className="timekeeping-notice success">{state.notice}</div>}

      <LeaveShortageAlertBar date={date} impact={impact} onOpenStaffing={onOpenStaffing} />

      <section className="content-card staffing-section">
        <div className="card-heading" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingBottom: 14 }}>
          <div>
            <p className="card-kicker">QUY TRÌNH PHÊ DUYỆT NGHỈ PHÉP</p>
            <h2 style={{ margin: '2px 0 4px' }}>Đơn xin nghỉ phép của nhân sự ({pagination.total})</h2>
            <p style={{ margin: 0, fontSize: 13.5, color: '#5F6F5E' }}>
              Kiểm tra lý do, thời gian nghỉ và bấm Duyệt hoặc Từ chối trực tiếp trên từng đơn.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
            <label style={FILTER_LABEL_STYLE}>
              Năm đơn
              <input
                type="number"
                min="2000"
                max="2100"
                value={year}
                onChange={(event) => {
                  setYear(Number(event.target.value));
                  setPage(1);
                }}
                style={{ ...FILTER_INPUT_STYLE, width: 92 }}
              />
            </label>
            <label style={FILTER_LABEL_STYLE}>
              Ngày kiểm tra lớp
              <DatePickerInput
                required
                value={date}
                onChange={(event) => {
                  if (event.target.value) setDate(event.target.value);
                }}
              />
            </label>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            padding: '0 22px 14px'
          }}
        >
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="tablist" aria-label="Lọc trạng thái đơn nghỉ">
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const isActive = status === opt.value;
              return (
                <button
                  key={opt.value || 'all'}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={isActive ? 'button button-primary' : 'button button-secondary'}
                  style={{ minHeight: 34, padding: '5px 14px', fontSize: 13 }}
                  onClick={() => {
                    setStatus(opt.value);
                    setPage(1);
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {!hasShortage && !state.loading && (
            <span style={{ fontSize: 13, fontWeight: 600, color: '#166534' }}>
              ✓ Ngày {formatLeaveDateVi(date)}: Đủ giáo viên đứng lớp & ca trực
            </span>
          )}
        </div>

        {state.loading ? (
          <div className="inline-loader" style={{ margin: '12px 22px 22px' }}>
            Đang tải danh sách đơn nghỉ phép...
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Nhân sự xin nghỉ</th>
                    <th>Thời gian nghỉ</th>
                    <th>Số ngày</th>
                    <th>Loại nghỉ & Lý do</th>
                    <th>Trạng thái</th>
                    <th>Người xử lý</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((item) => {
                    const badgeStyle = STATUS_BADGE_STYLE[item.status] || STATUS_BADGE_STYLE.pending;
                    return (
                      <tr key={item._id}>
                        <td>
                          <strong>{item.employeeName || '—'}</strong>
                        </td>
                        <td>
                          {formatLeaveDateVi(item.startDate)} – {formatLeaveDateVi(item.endDate)}
                        </td>
                        <td>
                          <strong>{item.totalDays}</strong> ngày
                        </td>
                        <td>
                          <strong>{LEAVE_TYPE_LABEL[item.leaveType] || item.leaveType}</strong>
                          {item.reason && <small style={{ display: 'block', marginTop: 2 }}>{item.reason}</small>}
                        </td>
                        <td>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '3px 10px',
                              borderRadius: 999,
                              fontSize: 12.5,
                              fontWeight: 700,
                              ...badgeStyle
                            }}
                          >
                            {STATUS_LABEL[item.status] || item.status}
                          </span>
                        </td>
                        <td>
                          {item.approvedByName || '—'}
                          {item.approvedAt && <small style={{ display: 'block' }}>{formatLeaveDateVi(item.approvedAt)}</small>}
                          {item.rejectionReason && (
                            <small style={{ display: 'block', color: '#991B1B' }}>Lý do: {item.rejectionReason}</small>
                          )}
                        </td>
                        <td>
                          {canApprove && item.status === 'pending' ? (
                            <div className="classroom-actions" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="button button-primary"
                                onClick={() => {
                                  setReview({ item, approved: true });
                                  setReviewNote('');
                                }}
                              >
                                Duyệt
                              </button>
                              <button
                                type="button"
                                className="button button-secondary"
                                onClick={() => {
                                  setReview({ item, approved: false });
                                  setReviewNote('');
                                }}
                              >
                                Từ chối
                              </button>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {!requests.length && (
                    <tr>
                      <td colSpan="7" className="history-empty" style={{ padding: '28px 16px', textAlign: 'center' }}>
                        {status === 'pending' ? (
                          <div style={{ display: 'grid', gap: 8, justifyItems: 'center' }}>
                            <strong>Hiện không có đơn xin nghỉ phép nào đang chờ duyệt.</strong>
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ minHeight: 34, padding: '4px 14px', fontSize: 13 }}
                              onClick={() => {
                                setStatus('');
                                setPage(1);
                              }}
                            >
                              Xem lịch sử tất cả đơn nghỉ
                            </button>
                          </div>
                        ) : (
                          'Không có đơn nghỉ phép nào trong bộ lọc này.'
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="table-pagination">
              <span>
                Tổng {pagination.total} đơn · Trang {pagination.page}/{Math.max(1, pagination.totalPages)}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="button button-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  ‹ Trang trước
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage(page + 1)}
                >
                  Trang sau ›
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <LeaveReviewModal
        review={review}
        reviewNote={reviewNote}
        saving={state.saving}
        onChangeNote={setReviewNote}
        onClose={() => setReview(null)}
        onSubmit={submitReview}
      />
    </div>
  );
}
