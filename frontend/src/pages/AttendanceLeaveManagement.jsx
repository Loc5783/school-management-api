import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { getLeaveRequests, reviewLeaveRequest } from '../api/attendance';
import AppShell from '../components/AppShell';
import PageBackBar from '../components/PageBackBar';
import Icon from '../components/Icon';
import { getStoredUser } from '../utils/storage';

const formatDate = (value) => {
  if (!value) return '—';
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [yyyy, mm, dd] = str.split('-');
    return `${dd}/${mm}/${yyyy}`;
  }
  return new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
};

const STATUS_LABELS = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt nghỉ có phép',
  rejected: 'Đã từ chối',
  cancelled: 'Phụ huynh đã hủy'
};

const STATUS_TABS = [
  { key: 'pending', label: 'Chờ duyệt', icon: 'clock' },
  { key: 'approved', label: 'Đã duyệt', icon: 'check' },
  { key: 'rejected', label: 'Đã từ chối', icon: 'close' },
  { key: 'cancelled', label: 'Đã hủy', icon: 'close' },
  { key: '', label: 'Tất cả đơn', icon: 'fileText' }
];

export default function AttendanceLeaveManagement() {
  const [requests, setRequests] = useState([]);
  const [status, setStatus] = useState('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [state, setState] = useState({ loading: true, error: '', notice: '' });
  const [reviewModal, setReviewModal] = useState(null); // { item, decision }
  const [reviewNote, setReviewNote] = useState('');
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const role = getStoredUser().role;
  const canReview = ['admin', 'principal', 'teacher'].includes(role);

  const load = useCallback(async (targetStatus = status, targetSearch = searchQuery) => {
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const params = {};
      if (targetStatus) params.status = targetStatus;
      if (targetSearch && targetSearch.trim()) params.search = targetSearch.trim();
      const res = await getLeaveRequests(params);
      setRequests(res.data?.data || []);
      setState((prev) => ({ ...prev, loading: false, error: '' }));
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: err.response?.data?.message || 'Không thể tải danh sách đơn xin nghỉ.'
      }));
    }
  }, [status, searchQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load(status, searchQuery);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [load, status, searchQuery]);

  useEffect(() => {
    if (!reviewModal) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) {
        setReviewModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [reviewModal, submitting]);

  const openReviewModal = (item, decision) => {
    setReviewNote('');
    setModalError('');
    setReviewModal({ item, decision });
  };

  const handleConfirmReview = async (e) => {
    e.preventDefault();
    if (!reviewModal || submitting) return;
    if (reviewModal.decision === 'rejected' && reviewNote.trim().length < 5) {
      setModalError('Vui lòng nhập lý do từ chối (tối thiểu 5 ký tự) để thông báo rõ ràng cho phụ huynh.');
      return;
    }
    setSubmitting(true);
    setModalError('');
    try {
      await reviewLeaveRequest(reviewModal.item._id, {
        decision: reviewModal.decision,
        reviewNote: reviewNote.trim()
      });
      setState((prev) => ({
        ...prev,
        error: '',
        notice:
          reviewModal.decision === 'approved'
            ? `Đã duyệt đơn xin nghỉ của bé ${reviewModal.item.studentName}.`
            : `Đã từ chối đơn xin nghỉ của bé ${reviewModal.item.studentName}.`
      }));
      setReviewModal(null);
      await load(status);
    } catch (err) {
      setModalError(err.response?.data?.message || 'Không thể xử lý đơn xin nghỉ.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title={canReview ? 'Duyệt Đơn Xin Nghỉ Học Sinh' : 'Đơn Xin Nghỉ Của Học Sinh Lớp Tôi'}
      subtitle={
        canReview
          ? 'Duyệt đơn của phụ huynh gửi lên; hệ thống tự động ghi nhận "Nghỉ có phép" vào bảng điểm danh để khấu trừ tiền ăn đúng quy định.'
          : 'Theo dõi các đơn phụ huynh xin nghỉ cho bé thuộc lớp bạn phụ trách để nắm rõ sĩ số và lý do vắng mặt trong ngày.'
      }
      actions={
        <Link to="/attendance" className="button button-soft-blue">
          <Icon name="arrowLeft" size={16} />
          Về Điểm danh lớp
        </Link>
      }
    >
      <PageBackBar
        to="/attendance"
        label="Quay lại Điểm danh các lớp"
        breadcrumbs={[
          { label: 'Điểm danh các lớp', to: '/attendance' },
          { label: canReview ? 'Duyệt đơn xin nghỉ' : 'Đơn xin nghỉ của lớp' }
        ]}
      />

      {state.error && <div className="form-error">{state.error}</div>}
      {state.notice && (
        <div className="timekeeping-notice success" style={{ marginBottom: 14 }}>
          <Icon name="check" size={17} />
          <span>{state.notice}</span>
        </div>
      )}

      <div className="teacher-mode-tabs" role="tablist" aria-label="Bộ lọc trạng thái đơn nghỉ">
        {STATUS_TABS.map((tab) => {
          const active = status === tab.key;
          return (
            <button
              key={tab.key || 'all'}
              type="button"
              role="tab"
              aria-selected={active}
              className={`teacher-mode-tab ${active ? 'active' : ''}`}
              onClick={() => setStatus(tab.key)}
            >
              <Icon name={tab.icon} size={18} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <section className="content-card student-list-card">
        <div className="list-toolbar">
          <div>
            <p className="card-kicker">THEO DÕI CHUYÊN CẦN &amp; NGHỈ CÓ PHÉP</p>
            <h2>
              {canReview ? 'Danh sách đơn xin nghỉ từ phụ huynh' : 'Đơn xin nghỉ của học sinh trong lớp'} ({requests.length})
            </h2>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <label className="search-box">
              <Icon name="search" size={16} />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tên học sinh..."
              />
            </label>
            <button
              type="button"
              className="button button-secondary"
              disabled={state.loading}
              onClick={() => load(status, searchQuery)}
            >
              <Icon name="refresh" size={16} />
              Làm mới
            </button>
          </div>
        </div>

        {state.loading ? (
          <div className="inline-loader">
            <span className="loading-orb" />
            Đang tải danh sách đơn xin nghỉ...
          </div>
        ) : !requests.length ? (
          <div className="empty-state">
            <strong>Chưa có đơn xin nghỉ nào ở mục này</strong>
            <span>Khi phụ huynh gửi đơn xin nghỉ qua ứng dụng, thông tin bé và lý do nghỉ sẽ hiển thị ngay tại đây.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Học sinh &amp; Lớp</th>
                  <th>Ngày xin nghỉ</th>
                  <th>Lý do phụ huynh báo</th>
                  <th>Phụ huynh gửi</th>
                  <th>Trạng thái</th>
                  {canReview && <th>Phê duyệt</th>}
                </tr>
              </thead>
              <tbody>
                {requests.map((item) => (
                  <tr key={item._id}>
                    <td>
                      <strong style={{ fontSize: 15, color: '#0f172a' }}>{item.studentName}</strong>
                      <small style={{ display: 'block', fontSize: 13.5, color: '#1B6B32', fontWeight: 700 }}>
                        {item.className || 'Chưa rõ lớp'}
                      </small>
                    </td>
                    <td>
                      <strong style={{ fontSize: 14.5, color: '#0f172a' }}>
                        {formatDate(item.startDate)} → {formatDate(item.endDate)}
                      </strong>
                    </td>
                    <td style={{ maxWidth: 340 }}>
                      <div style={{ fontSize: 14.5, color: '#1e293b', fontWeight: 600 }}>{item.reason || '—'}</div>
                      {item.reviewNote && (
                        <small style={{ display: 'block', marginTop: 4, fontSize: 13, color: '#475569' }}>
                          Phản hồi nhà trường: <b>{item.reviewNote}</b>
                        </small>
                      )}
                    </td>
                    <td style={{ fontSize: 14.5, color: '#1e293b', fontWeight: 600 }}>
                      {item.requesterName || 'Phụ huynh'}
                    </td>
                    <td>
                      <span
                        className={`student-status ${item.status === 'approved'
                            ? 'enrolled'
                            : item.status === 'pending'
                              ? 'temporarily_absent'
                              : 'withdrawn'
                          }`}
                      >
                        {STATUS_LABELS[item.status] || item.status}
                      </span>
                    </td>
                    {canReview && (
                      <td>
                        {item.status === 'pending' ? (
                          <div className="classroom-actions">
                            <button
                              type="button"
                              className="button button-emerald"
                              onClick={() => openReviewModal(item, 'approved')}
                            >
                              <Icon name="check" size={15} />
                              Duyệt có phép
                            </button>
                            <button
                              type="button"
                              className="button button-soft-amber"
                              onClick={() => openReviewModal(item, 'rejected')}
                            >
                              Từ chối
                            </button>
                          </div>
                        ) : (
                          <span style={{ color: '#64748b', fontSize: 13.5 }}>Đã xử lý</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {reviewModal &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget && !submitting) setReviewModal(null);
            }}
          >
            <form
              className="content-card student-form"
              style={{ width: 'min(520px, 100%)' }}
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleConfirmReview}
            >
              <div className="card-heading">
                <div>
                  <p className="card-kicker">XỬ LÝ ĐƠN XIN NGHỈ CỦA PHỤ HUYNH</p>
                  <h2>
                    {reviewModal.decision === 'approved'
                      ? `Duyệt nghỉ có phép — ${reviewModal.item.studentName}`
                      : `Từ chối đơn xin nghỉ — ${reviewModal.item.studentName}`}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => setReviewModal(null)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: reviewModal.decision === 'approved' ? '#ecfdf5' : '#fffbeb',
                  border: `1.5px solid ${reviewModal.decision === 'approved' ? '#6ee7b7' : '#fcd34d'}`,
                  fontSize: 14.5,
                  color: '#0f172a',
                  marginBottom: 14,
                  lineHeight: 1.5
                }}
              >
                <div>
                  <strong>Lớp:</strong> {reviewModal.item.className || '—'} ·{' '}
                  <strong>Thời gian:</strong> {formatDate(reviewModal.item.startDate)} → {formatDate(reviewModal.item.endDate)}
                </div>
                <div style={{ marginTop: 4 }}>
                  <strong>Lý do phụ huynh báo:</strong> {reviewModal.item.reason || '—'}
                </div>
              </div>

              {modalError && (
                <div className="form-error" role="alert" style={{ marginBottom: 14 }}>
                  <Icon name="alertCircle" size={16} />
                  <span>{modalError}</span>
                </div>
              )}

              <label style={{ display: 'block', fontSize: 14, fontWeight: 700, color: '#0f172a' }}>
                {reviewModal.decision === 'approved'
                  ? 'Lời nhắn gửi lại phụ huynh (không bắt buộc)'
                  : 'Lý do từ chối gửi phụ huynh *'}
                <textarea
                  rows={3}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  required={reviewModal.decision === 'rejected'}
                  minLength={reviewModal.decision === 'rejected' ? 5 : undefined}
                  maxLength={500}
                  placeholder={
                    reviewModal.decision === 'approved'
                      ? 'VD: Nhà trường đã ghi nhận nghỉ có phép và chúc bé mau khỏe...'
                      : 'VD: Bé đã đến lớp điểm danh sáng nay / Phụ huynh vui lòng chọn lại đúng ngày nghỉ...'
                  }
                  style={{ width: '100%', marginTop: 6, fontSize: 14.5 }}
                />
              </label>
              {reviewModal.decision === 'rejected' && (() => {
                // Cảnh báo nội tuyến ngay dưới ô nhập: còn thiếu bao nhiêu ký tự để đạt tối thiểu 5 ký tự.
                const trimmedLen = reviewNote.trim().length;
                const missing = Math.max(0, 5 - trimmedLen);
                return (
                  <small
                    aria-live="polite"
                    style={{ display: 'block', marginTop: 6, fontSize: 13.5, fontWeight: 700, color: missing > 0 ? '#b91c1c' : '#15803d' }}
                  >
                    {missing > 0
                      ? `Bắt buộc nhập lý do để phụ huynh nắm rõ — còn thiếu ${missing} ký tự (tối thiểu 5).`
                      : `✓ Lý do hợp lệ (${trimmedLen}/500 ký tự). Phụ huynh sẽ nhận được thông báo kèm lý do này.`}
                  </small>
                );
              })()}

              <div className="form-actions" style={{ marginTop: 16 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setReviewModal(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className={`button ${reviewModal.decision === 'approved' ? 'button-emerald' : 'button-amber'}`}
                  disabled={submitting}
                >
                  {submitting
                    ? 'Đang lưu...'
                    : reviewModal.decision === 'approved'
                      ? '✓ Xác nhận duyệt có phép'
                      : 'Xác nhận từ chối đơn'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </AppShell>
  );
}
