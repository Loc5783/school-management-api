/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import { getMyInternalAnnouncements, getMyTimesheets, respondMonthlyTimesheet } from '../api/hr';
import api from '../api/axiosConfig';
import { isTenantModuleEnabled } from '../utils/tenantModules';

const when = (value) => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '—';
const formatDateVN = (dateStr) => {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return dateStr;
  }
};

export default function InternalNotices() {
  const [searchParams, setSearchParams] = useSearchParams();
  const canShowTimesheets = isTenantModuleEnabled('hr') || isTenantModuleEnabled('timekeeping');
  const requestedTab = searchParams.get('tab');
  const validTabs = ['announcements', ...(canShowTimesheets ? ['timesheets'] : []), 'reminders'];
  const tab = validTabs.includes(requestedTab) ? requestedTab : 'announcements';
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ data: [], pagination: { page: 1, totalPages: 1 } });
  const [reply, setReply] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const requestSeqRef = useRef(0);
  const abortCtrlRef = useRef(null);

  const load = useCallback(async () => {
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
    }
    const currentAbortCtrl = new AbortController();
    abortCtrlRef.current = currentAbortCtrl;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setError('');
    try {
      const result = tab === 'announcements'
        ? await getMyInternalAnnouncements({ page }, currentAbortCtrl.signal)
        : tab === 'timesheets'
          ? await getMyTimesheets({ page }, currentAbortCtrl.signal)
          : await api.get('/notifications', { params: { page, limit: 10 }, signal: currentAbortCtrl.signal });

      if (seq !== requestSeqRef.current) return;
      setData(result?.data || { data: [], pagination: { page: 1, totalPages: 1 } });
    } catch (err) {
      if (currentAbortCtrl.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }
      setData({ data: [], pagination: { page: 1, totalPages: 1 } });
      if (err.response?.status === 404 && tab === 'timesheets') {
        setError('Tài khoản của bạn chưa được liên kết với hồ sơ nhân viên hoặc chưa có bảng công.');
      } else {
        setError(err.response?.data?.message || 'Không thể tải dữ liệu. Vui lòng thử lại.');
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [tab, page]);

  useEffect(() => {
    setData({ data: [], pagination: { page: 1, totalPages: 1 } });
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    return () => {
      if (abortCtrlRef.current) {
        abortCtrlRef.current.abort();
      }
    };
  }, []);

  // Khóa cuộn nền bên ngoài và hỗ trợ phím Esc khi mở Modal xác nhận bảng công
  useEffect(() => {
    if (!reply) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEsc = (e) => {
      if (e.key === 'Escape' && !busy) setReply(null);
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [reply, busy]);

  const changeTab = (next) => {
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
    }
    setPage(1);
    setData({ data: [], pagination: { page: 1, totalPages: 1 } });
    setSearchParams({ tab: next });
  };

  const respond = async (event) => {
    event.preventDefault();
    if (busy || !reply?.sheet) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await respondMonthlyTimesheet(reply.sheet._id, { status: reply.status, note: reply.note, version: reply.sheet.__v });
      setReply(null);
      await load();
      setNotice('Đã gửi phản hồi bảng công thành công.');
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể gửi phản hồi.');
    } finally {
      setBusy(false);
    }
  };

  const items = Array.isArray(data?.data) ? data.data : [];

  return (
    <AppShell title="Thông báo nội bộ" subtitle="Lịch họp, ca trực, giấy tờ và bảng công chỉ dành cho nhân viên liên quan.">
      <nav className="timekeeping-hub" aria-label="Danh mục thông báo nội bộ">
        <div className="timekeeping-hub-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'announcements'} className={tab === 'announcements' ? 'active' : ''} onClick={() => changeTab('announcements')}>Thông báo</button>
          {canShowTimesheets && (
            <button type="button" role="tab" aria-selected={tab === 'timesheets'} className={tab === 'timesheets' ? 'active' : ''} onClick={() => changeTab('timesheets')}>Bảng công của tôi</button>
          )}
          <button type="button" role="tab" aria-selected={tab === 'reminders'} className={tab === 'reminders' ? 'active' : ''} onClick={() => changeTab('reminders')}>Nhắc việc &amp; giấy tờ</button>
        </div>
      </nav>

      {error && (
        <div className="form-error" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error}</span>
          <button type="button" className="button button-secondary" style={{ padding: '4px 10px', fontSize: '12px' }} onClick={load}>Thử lại</button>
        </div>
      )}
      {notice && <div className="timekeeping-notice success" role="status">{notice}</div>}

      <section className="content-card internal-panel">
        <div className="card-heading">
          <div>
            <p className="card-kicker">
              {tab === 'announcements' ? 'THÔNG BÁO DÀNH CHO BẠN' : tab === 'timesheets' ? 'ĐỐI CHIẾU CÔNG THÁNG' : 'LỜI NHẮC DÀNH CHO BẠN'}
            </p>
            <h2>
              {tab === 'announcements' ? 'Lịch và thông tin mới' : tab === 'timesheets' ? 'Xác nhận bảng công' : 'Nhắc việc & giấy tờ'}
            </h2>
          </div>
        </div>

        {loading ? (
          <div className="inline-loader" style={{ padding: '28px 0', textAlign: 'center' }}>
            <span className="loading-orb" /> Đang tải {tab === 'timesheets' ? 'bảng công' : 'thông tin'}...
          </div>
        ) : (
          <div className="internal-list">
            {tab === 'announcements' && (
              items.length > 0 ? (
                items.map((item) => (
                  <article key={item._id}>
                    <div>
                      <small>{when(item.createdAt)} · {item.category === 'meeting' ? 'Lịch họp' : item.category === 'shift' ? 'Ca trực' : 'Thông tin chung'}</small>
                      <strong>{item.title}</strong>
                      <p>{item.message}</p>
                      {item.eventAt && <small>Thời gian: {when(item.eventAt)} {item.location && `· ${item.location}`}</small>}
                    </div>
                  </article>
                ))
              ) : (
                <p className="empty-state">Chưa có thông báo nào dành cho bạn.</p>
              )
            )}

            {tab === 'reminders' && (
              items.length > 0 ? (
                items.map((item) => (
                  <article key={item._id}>
                    <div>
                      <small>{when(item.createdAt)}</small>
                      <strong>{item.title}</strong>
                      <p>{item.message}</p>
                    </div>
                  </article>
                ))
              ) : (
                <p className="empty-state">Chưa có lời nhắc hoặc thông báo giấy tờ.</p>
              )
            )}

            {tab === 'timesheets' && (
              items.length > 0 ? (
                items.filter((sheet) => sheet && typeof sheet === 'object' && sheet._id).map((sheet) => {
                  const days = Array.isArray(sheet?.days) ? sheet.days : [];
                  return (
                    <article key={sheet._id}>
                      <div className="internal-sheet">
                        <div>
                          <strong>Bảng công tháng {sheet.period}</strong>
                          <small>
                            {sheet.totalWorkdays ?? 0} công · Lần gửi {sheet.revision || 1} · {
                              sheet.status === 'confirmed' ? 'Đã xác nhận' : sheet.status === 'disputed' ? 'Đã phản hồi sai lệch' : 'Cần bạn xác nhận'
                            }
                          </small>
                        </div>
                        <div className="table-wrap">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>NGÀY</th>
                                <th>VÀO</th>
                                <th>RA</th>
                                <th>CÔNG</th>
                              </tr>
                            </thead>
                            <tbody>
                              {days.map((day, idx) => (
                                <tr key={day?.workDate || idx}>
                                  <td>{formatDateVN(day?.workDate)}</td>
                                  <td>{when(day?.checkInTime)}</td>
                                  <td>{when(day?.checkOutTime)}</td>
                                  <td>{day?.workday ?? '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {!days.length && <p>Không có ngày công nào được ghi nhận trong kỳ này.</p>}
                        {sheet.employeeNote && <p className="sheet-feedback"><b>Phản hồi của bạn:</b> {sheet.employeeNote}</p>}
                        {sheet.status === 'pending' && (
                          <div className="classroom-actions" style={{ marginTop: '12px' }}>
                            <button
                              type="button"
                              className="button button-emerald"
                              onClick={() => { setError(''); setReply({ sheet, status: 'confirmed', note: '' }); }}
                            >
                              <Icon name="check" size={17} />
                              Xác nhận bảng công đúng
                            </button>
                            <button
                              type="button"
                              className="button button-soft-amber"
                              onClick={() => { setError(''); setReply({ sheet, status: 'disputed', note: '' }); }}
                            >
                              Báo có sai lệch ngày công
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })
              ) : (
                <p className="empty-state">Chưa có bảng công nào được phát hành cho bạn trong kỳ này.</p>
              )
            )}
          </div>
        )}

        <div className="handover-pagination">
          <span>Trang {data.pagination?.page || 1}/{data.pagination?.totalPages || 1}</span>
          <div>
            <button
              type="button"
              className="button button-secondary"
              disabled={page <= 1 || loading}
              onClick={() => setPage(page - 1)}
            >
              Trước
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={page >= (data.pagination?.totalPages || 1) || loading}
              onClick={() => setPage(page + 1)}
            >
              Sau
            </button>
          </div>
        </div>

        {tab === 'timesheets' && (
          <div className="staff-request-quick-link">
            <p>Phản hồi sai lệch sẽ được chuyển trực tiếp tới phòng Nhân sự và Ban giám hiệu để kiểm tra, đối soát lại ngày công.</p>
          </div>
        )}
      </section>

      {reply &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget && !busy) setReply(null);
            }}
          >
            <form
              className="content-card student-form hr-modal handover-modal"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              onSubmit={respond}
            >
              <div className="card-heading">
                <div>
                  <p className="card-kicker">BẢNG CÔNG THÁNG {reply.sheet.period}</p>
                  <h2>{reply.status === 'confirmed' ? 'Xác nhận ngày công chính xác' : 'Báo sai lệch cho bộ phận Nhân sự'}</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={busy}
                  onClick={() => setReply(null)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
              {error && <div className="form-error" role="alert">{error}</div>}
              <p style={{ fontSize: '15px', color: '#0f172a', fontWeight: 600 }}>
                Tổng cộng: <strong>{reply.sheet.totalWorkdays} công</strong> · Lần gửi {reply.sheet.revision}.
              </p>
              {reply.status === 'disputed' && (
                <label style={{ fontSize: '14.5px', fontWeight: 700, color: '#0f172a' }}>
                  Ngày và chi tiết cần đối soát lại *
                  <textarea
                    required
                    maxLength="1000"
                    value={reply.note}
                    onChange={(e) => setReply({ ...reply, note: e.target.value })}
                    placeholder="Ví dụ: Ngày 15/09 có đi làm từ 07:30 đến 17:00 nhưng trên bảng công hiển thị thiếu giờ ra."
                    style={{ fontSize: '15px' }}
                  />
                </label>
              )}
              <div className="form-actions">
                <button type="button" className="button button-secondary" disabled={busy} onClick={() => setReply(null)}>
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  className={`button ${reply.status === 'confirmed' ? 'button-emerald' : 'button-amber'}`}
                  disabled={busy}
                >
                  {busy ? 'Đang gửi...' : reply.status === 'confirmed' ? '✓ Gửi xác nhận đúng' : 'Gửi báo sai lệch'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </AppShell>
  );
}