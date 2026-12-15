/* eslint-disable react-hooks/set-state-in-effect */
import { useCallback, useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import {
  getInternalOverview,
  getMyInternalAnnouncements,
  getMyTimesheets,
  respondMonthlyTimesheet,
  sendInternalAnnouncement
} from '../api/hr';
import api from '../api/axiosConfig';
import { generateClientId, getStoredTenant, getStoredUser } from '../utils/storage';
import { isGeneralSupervisorTeacher } from '../utils/roleWorkspaceConfig';
import { isTenantModuleEnabled } from '../utils/tenantModules';

const TARGET_ROLE_OPTIONS = [
  { value: 'teacher', label: 'Giáo viên' },
  { value: 'hr', label: 'Nhân sự (HR)' },
  { value: 'accountant', label: 'Kế toán' },
  { value: 'chef', label: 'Nhà bếp' },
  { value: 'guard', label: 'Bảo vệ & Vận hành' },
  { value: 'principal', label: 'Ban Giám hiệu' },
  { value: 'admin', label: 'Quản trị trường' }
];

const ALL_TARGET_ROLE_VALUES = TARGET_ROLE_OPTIONS.map((r) => r.value);

const createFreshComposeForm = (defaultTargetCampus = 'all') => ({
  category: 'general',
  priority: 'normal',
  targetCampus: defaultTargetCampus,
  title: '',
  message: '',
  eventAt: '',
  location: '',
  roles: [...ALL_TARGET_ROLE_VALUES],
  employeeIds: [],
  requestId: generateClientId()
});

const CATEGORY_LABELS = {
  meeting: 'Lịch họp',
  shift: 'Ca trực',
  directive: 'Chỉ đạo BGH',
  general: 'Thông tin chung'
};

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
  const currentUser = getStoredUser() || {};
  const storedTenant = getStoredTenant() || {};
  const myUserId = String(currentUser?._id || currentUser?.id || '');
  const role = currentUser.role || '';
  const campusCtx = currentUser.campusContext || {};
  const isBranchLocked = Boolean(campusCtx.isBranchLocked);
  const tenantCampuses = Array.isArray(storedTenant?.campuses)
    ? storedTenant.campuses.filter((c) => c && c.isActive !== false && !c.platformLocked)
    : [];
  const defaultComposeCampus = isBranchLocked ? (campusCtx.campusCode || campusCtx.campusName || 'all') : 'all';
  const isSupervisor = isGeneralSupervisorTeacher(currentUser);
  const canBroadcastNotice = ['admin', 'principal', 'hr'].includes(role) || isSupervisor;
  const canReadOverviewApi = ['admin', 'principal', 'hr'].includes(role);
  const canSendDirective = ['admin', 'principal'].includes(role);

  const [searchParams, setSearchParams] = useSearchParams();
  const canShowTimesheets = isTenantModuleEnabled('hr') || isTenantModuleEnabled('timekeeping');
  const requestedTab = searchParams.get('tab');
  const validTabs = ['announcements', ...(canShowTimesheets ? ['timesheets'] : []), 'reminders'];
  const tab = validTabs.includes(requestedTab) ? requestedTab : 'announcements';
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ data: [], pagination: { page: 1, totalPages: 1 } });
  const [reply, setReply] = useState(null);
  const [showComposeModal, setShowComposeModal] = useState(false);
  const [composeForm, setComposeForm] = useState(() => createFreshComposeForm(defaultComposeCampus));
  const [composeError, setComposeError] = useState('');
  const [sendingCompose, setSendingCompose] = useState(false);
  const [staffCandidates, setStaffCandidates] = useState([]);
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
      if (tab === 'announcements' && canReadOverviewApi) {
        const [mineRes, overviewRes] = await Promise.allSettled([
          getMyInternalAnnouncements({ page }, currentAbortCtrl.signal),
          getInternalOverview({ announcementPage: page, timesheetPage: 1 })
        ]);
        if (seq !== requestSeqRef.current) return;

        const mineRows =
          mineRes.status === 'fulfilled' && Array.isArray(mineRes.value?.data?.data)
            ? mineRes.value.data.data
            : [];
        const minePagination =
          mineRes.status === 'fulfilled'
            ? mineRes.value?.data?.pagination
            : { page: 1, totalPages: 1 };

        if (overviewRes.status === 'fulfilled' && overviewRes.value?.data?.data) {
          const ov = overviewRes.value.data.data;
          if (Array.isArray(ov.employees)) {
            setStaffCandidates(ov.employees);
          }
          const ovRows = Array.isArray(ov.announcements) ? ov.announcements : [];
          const mergedMap = new Map();
          [...ovRows, ...mineRows].forEach((row) => {
            if (row && row._id && !mergedMap.has(String(row._id))) {
              mergedMap.set(String(row._id), row);
            }
          });
          const mergedList = [...mergedMap.values()].sort(
            (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
          );
          setData({
            data: mergedList,
            pagination: ov.announcementPagination || minePagination || { page: 1, totalPages: 1 }
          });
        } else if (mineRes.status === 'fulfilled') {
          setData(mineRes.value?.data || { data: [], pagination: { page: 1, totalPages: 1 } });
        } else {
          throw mineRes.reason || new Error('Không thể tải thông báo nội bộ.');
        }
      } else {
        const result = tab === 'announcements'
          ? await getMyInternalAnnouncements({ page }, currentAbortCtrl.signal)
          : tab === 'timesheets'
            ? await getMyTimesheets({ page }, currentAbortCtrl.signal)
            : await api.get('/notifications', { params: { page, limit: 10 }, signal: currentAbortCtrl.signal });

        if (seq !== requestSeqRef.current) return;
        setData(result?.data || { data: [], pagination: { page: 1, totalPages: 1 } });
      }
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
  }, [tab, page, canReadOverviewApi]);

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

  // Khóa cuộn nền bên ngoài và hỗ trợ phím Esc khi mở Modal
  useEffect(() => {
    if (!reply && !showComposeModal) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        if (reply && !busy) setReply(null);
        if (showComposeModal && !sendingCompose) setShowComposeModal(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [reply, busy, showComposeModal, sendingCompose]);

  const openComposeModal = () => {
    setComposeError('');
    setNotice('');
    setComposeForm(createFreshComposeForm(defaultComposeCampus));
    setShowComposeModal(true);
    if (canReadOverviewApi && staffCandidates.length === 0) {
      getInternalOverview({ announcementPage: 1, timesheetPage: 1 })
        .then((res) => {
          if (Array.isArray(res.data?.data?.employees)) {
            setStaffCandidates(res.data.data.employees);
          }
        })
        .catch(() => { });
    }
  };

  const toggleComposeItem = (field, val) => {
    setComposeForm((curr) => ({
      ...curr,
      [field]: curr[field].includes(val)
        ? curr[field].filter((item) => item !== val)
        : [...curr[field], val]
    }));
  };

  const submitComposeAnnouncement = async (event) => {
    event.preventDefault();
    if (sendingCompose) return;
    if (!composeForm.title.trim() || !composeForm.message.trim()) {
      setComposeError('Vui lòng nhập đầy đủ Tiêu đề và Nội dung thông báo.');
      return;
    }
    if (!composeForm.roles.length && !composeForm.employeeIds.length) {
      setComposeError('Vui lòng chọn ít nhất một bộ phận hoặc nhân sự nhận thông báo.');
      return;
    }
    if (['meeting', 'shift'].includes(composeForm.category) && !composeForm.eventAt) {
      setComposeError('Vui lòng chọn thời gian diễn ra lịch họp hoặc ca trực.');
      return;
    }
    if (composeForm.eventAt) {
      const eventDate = new Date(composeForm.eventAt);
      if (Number.isNaN(eventDate.getTime()) || eventDate <= new Date()) {
        setComposeError('Thời điểm sự kiện / cuộc họp phải lớn hơn thời điểm hiện tại.');
        return;
      }
    }

    setSendingCompose(true);
    setComposeError('');
    try {
      const payload = {
        category: composeForm.category,
        priority: composeForm.priority,
        targetCampus: isBranchLocked ? (campusCtx.campusCode || campusCtx.campusName) : composeForm.targetCampus,
        title: composeForm.title.trim(),
        message: composeForm.message.trim(),
        location: composeForm.location.trim(),
        eventAt: composeForm.eventAt ? new Date(composeForm.eventAt).toISOString() : null,
        roles: composeForm.roles,
        employeeIds: composeForm.employeeIds,
        requestId: composeForm.requestId
      };
      const res = await sendInternalAnnouncement(payload);
      setShowComposeModal(false);
      setComposeForm(createFreshComposeForm(defaultComposeCampus));
      setNotice(res.data?.message || 'Đã phát thông báo nội bộ thành công.');
      if (tab !== 'announcements') {
        setPage(1);
        setSearchParams({ tab: 'announcements' });
      } else if (page !== 1) {
        setPage(1);
      } else {
        await load();
      }
    } catch (err) {
      setComposeError(err.response?.data?.message || 'Không thể phát thông báo nội bộ lúc này.');
    } finally {
      setSendingCompose(false);
    }
  };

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
    <AppShell
      title="Thông báo nội bộ"
      subtitle=""
      actions={
        canBroadcastNotice ? (
          <button type="button" className="button button-primary" onClick={openComposeModal}>
            <Icon name="send" size={16} />
            <span>+ Phát thông báo</span>
          </button>
        ) : null
      }
    >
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
              {tab === 'announcements' ? 'BẢNG TIN NỘI BỘ NHÀ TRƯỜNG' : tab === 'timesheets' ? 'ĐỐI CHIẾU CÔNG THÁNG' : 'LỜI NHẮC DÀNH CHO BẠN'}
            </p>
            <h2>
              {tab === 'announcements' ? 'Lịch và thông tin mới' : tab === 'timesheets' ? 'Xác nhận bảng công' : 'Nhắc việc & giấy tờ'}
            </h2>
          </div>
          {canBroadcastNotice && tab === 'announcements' && (
            <button type="button" className="button button-emerald" onClick={openComposeModal}>
              + Phát thông báo nội bộ
            </button>
          )}
        </div>

        {loading ? (
          <div className="inline-loader" style={{ padding: '28px 0', textAlign: 'center' }}>
            <span className="loading-orb" /> Đang tải {tab === 'timesheets' ? 'bảng công' : 'thông tin'}...
          </div>
        ) : (
          <div className="internal-list">
            {tab === 'announcements' && (
              items.length > 0 ? (
                items.map((item) => {
                  const mine =
                    typeof item.isMine === 'boolean'
                      ? item.isMine
                      : Boolean(myUserId && String(item.createdBy?._id || item.createdBy || '') === myUserId);
                  return (
                    <article
                      key={item._id}
                      className={`hn-notice-card ${mine ? 'is-mine' : 'is-other'}`}
                    >
                      <div>
                        <div className="hn-notice-badge-row">
                          {mine ? (
                            <span className="hn-notice-sender-pill is-mine">Bạn đã gửi</span>
                          ) : (
                            <span className="hn-notice-sender-pill is-other">
                              Từ: {item.senderRoleLabel || 'Nhà trường'}
                              {item.senderName ? ` · ${item.senderName}` : ''}
                            </span>
                          )}
                          <span className="hn-notice-campus-pill">
                            {item.campusLabel || (item.campus ? item.campus : 'Toàn trường')}
                          </span>
                          <small style={{ margin: 0 }}>
                            {when(item.createdAt)} · {CATEGORY_LABELS[item.category] || 'Thông tin chung'}
                            {Array.isArray(item.recipientIds) && item.recipientIds.length > 0
                              ? ` · ${item.recipientIds.length} người nhận`
                              : ''}
                          </small>
                        </div>
                        <strong>
                          {item.priority === 'urgent'
                            ? '[KHẨN] '
                            : item.priority === 'high'
                              ? '[QUAN TRỌNG] '
                              : ''}
                          {item.title}
                        </strong>
                        <p>{item.message}</p>
                        {item.eventAt && <small>Thời gian: {when(item.eventAt)} {item.location && `· ${item.location}`}</small>}
                      </div>
                    </article>
                  );
                })
              ) : (
                <p className="empty-state">Chưa có thông báo nào.</p>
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

      {showComposeModal &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget && !sendingCompose) setShowComposeModal(false);
            }}
          >
            <form
              className="content-card student-form hr-modal handover-modal"
              style={{ width: 'min(660px, 96vw)', maxHeight: '90vh', overflowY: 'auto' }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="compose-internal-notice-title"
              onClick={(e) => e.stopPropagation()}
              onSubmit={submitComposeAnnouncement}
            >
              <div className="card-heading">
                <div>
                  <p className="card-kicker">TRUYỀN THÔNG NỘI BỘ NHÀ TRƯỜNG</p>
                  <h2 id="compose-internal-notice-title">Phát thông báo nội bộ mới</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={sendingCompose}
                  onClick={() => setShowComposeModal(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              {composeError && <div className="form-error" role="alert">{composeError}</div>}

              <div className="student-form-grid">
                <label>
                  Loại thông báo
                  <select
                    value={composeForm.category}
                    onChange={(e) =>
                      setComposeForm((curr) => ({
                        ...curr,
                        category: e.target.value,
                        eventAt: e.target.value === 'general' ? '' : curr.eventAt
                      }))
                    }
                  >
                    <option value="general">Thông tin chung</option>
                    <option value="meeting">Lịch họp</option>
                    <option value="shift">Ca trực</option>
                    {canSendDirective && <option value="directive">Chỉ đạo Ban Giám hiệu</option>}
                  </select>
                </label>

                <label>
                  Mức độ ưu tiên
                  <select
                    value={composeForm.priority}
                    onChange={(e) => setComposeForm((curr) => ({ ...curr, priority: e.target.value }))}
                  >
                    <option value="normal">Bình thường</option>
                    {canSendDirective && <option value="high">Quan trọng</option>}
                    {canSendDirective && <option value="urgent">Khẩn cấp</option>}
                  </select>
                </label>

                {isBranchLocked ? (
                  <div className="form-wide" style={{ padding: '10px 14px', borderRadius: 10, background: '#EFFBD9', border: '1px solid #BCE784', fontSize: 13.5, fontWeight: 700, color: '#166534' }}>
                    Phạm vi gửi: Nhân sự thuộc {campusCtx.campusName || 'Phân hiệu của bạn'}
                  </div>
                ) : tenantCampuses.length > 1 ? (
                  <label className="form-wide">
                    Phạm vi phân hiệu nhận
                    <select
                      value={composeForm.targetCampus}
                      onChange={(e) =>
                        setComposeForm((curr) => ({
                          ...curr,
                          targetCampus: e.target.value,
                          employeeIds: []
                        }))
                      }
                    >
                      <option value="all">Toàn trường (Tất cả phân hiệu)</option>
                      {tenantCampuses.map((cp) => (
                        <option key={cp.code || cp.name} value={cp.code || cp.name}>
                          Riêng phân hiệu: {cp.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <label className="form-wide">
                  Tiêu đề thông báo *
                  <input
                    required
                    maxLength={160}
                    value={composeForm.title}
                    onChange={(e) => setComposeForm((curr) => ({ ...curr, title: e.target.value }))}
                    placeholder="Ví dụ: Lịch họp hội đồng sư phạm chiều Thứ Sáu"
                  />
                </label>

                <label className="form-wide">
                  Nội dung thông báo *
                  <textarea
                    required
                    rows={4}
                    maxLength={2000}
                    value={composeForm.message}
                    onChange={(e) => setComposeForm((curr) => ({ ...curr, message: e.target.value }))}
                    placeholder="Nhập nội dung thông báo gửi tới các bộ phận..."
                  />
                </label>

                {['meeting', 'shift'].includes(composeForm.category) && (
                  <label>
                    Thời gian diễn ra *
                    <input
                      type="datetime-local"
                      required
                      value={composeForm.eventAt}
                      onChange={(e) => setComposeForm((curr) => ({ ...curr, eventAt: e.target.value }))}
                    />
                  </label>
                )}

                <label className={['meeting', 'shift'].includes(composeForm.category) ? '' : 'form-wide'}>
                  Địa điểm (nếu có)
                  <input
                    maxLength={160}
                    value={composeForm.location}
                    onChange={(e) => setComposeForm((curr) => ({ ...curr, location: e.target.value }))}
                    placeholder="Ví dụ: Phòng họp Hội đồng tầng 2"
                  />
                </label>

                <fieldset className="form-wide internal-recipients">
                  <legend>Bộ phận nhận thông báo</legend>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="finance-filter-pill"
                      onClick={() =>
                        setComposeForm((curr) => ({ ...curr, roles: [...ALL_TARGET_ROLE_VALUES] }))
                      }
                    >
                      ✓ Toàn trường
                    </button>
                    <button
                      type="button"
                      className="finance-filter-pill"
                      onClick={() => setComposeForm((curr) => ({ ...curr, roles: [] }))}
                    >
                      Bỏ chọn nhóm
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 14px' }}>
                    {TARGET_ROLE_OPTIONS.map((opt) => (
                      <label key={opt.value} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                        <input
                          type="checkbox"
                          checked={composeForm.roles.includes(opt.value)}
                          onChange={() => toggleComposeItem('roles', opt.value)}
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                {staffCandidates.length > 0 && (
                  <fieldset className="form-wide internal-recipients">
                    <legend>Hoặc chọn thêm nhân sự cụ thể ({composeForm.employeeIds.length} đã chọn)</legend>
                    <div className="internal-people" style={{ maxHeight: 130, overflowY: 'auto' }}>
                      {staffCandidates.map((emp) => (
                        <label key={emp._id}>
                          <input
                            type="checkbox"
                            checked={composeForm.employeeIds.includes(emp._id)}
                            onChange={() => toggleComposeItem('employeeIds', emp._id)}
                          />
                          <span>{emp.fullName}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
              </div>

              <div className="form-actions" style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={sendingCompose}
                  onClick={() => setShowComposeModal(false)}
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={
                    sendingCompose ||
                    (!composeForm.roles.length && !composeForm.employeeIds.length)
                  }
                >
                  <Icon name="send" size={16} />
                  <span>{sendingCompose ? 'Đang phát thông báo...' : 'Phát thông báo ngay'}</span>
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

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