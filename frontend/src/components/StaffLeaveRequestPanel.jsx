import { useEffect, useState } from 'react';
import Icon from './Icon';
import { createMyEmployeeLeave, getMyEmployeeLeaves } from '../api/hr';

const STATUS_LABELS = {
  pending: 'Chờ phê duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
  cancelled: 'Đã hủy'
};

const LEAVE_TYPES = {
  annual: 'Nghỉ phép năm',
  sick: 'Nghỉ ốm / Khám bệnh',
  compensatory: 'Nghỉ bù (hưởng lương)',
  personal: 'Nghỉ việc riêng gia đình',
  maternity: 'Nghỉ thai sản',
  unpaid: 'Nghỉ không hưởng lương'
};

const QUICK_LEAVE_REASONS = [
  'Xin nghỉ phép đi khám sức khỏe định kỳ, nhờ nhà trường bố trí giáo viên dạy thay lớp.',
  'Gia đình có việc bận đột xuất, xin phép nghỉ và bàn giao sổ lớp đầy đủ.'
];

import DatePickerInput from './ui/DatePickerInput';
import { formatVietnamDate } from '../utils/dateHelpers';

const formatDateVN = (date) => formatVietnamDate(date, '—');

export default function MyLeaveRequests() {
  const [data, setData] = useState({ employee: null, requests: [] });
  const [form, setForm] = useState({ leaveType: 'annual', startDate: '', endDate: '', reason: '' });
  const [state, setState] = useState({ loading: true, saving: false, error: '', notice: '' });

  const load = async () => {
    setState((old) => ({ ...old, loading: true, error: '' }));
    try {
      const response = await getMyEmployeeLeaves();
      setData(response.data.data || { employee: null, requests: [] });
      setState((old) => ({ ...old, loading: false }));
    } catch (error) {
      setState((old) => ({
        ...old,
        loading: false,
        error: error.response?.data?.message || 'Không thể tải danh sách đơn nghỉ phép.'
      }));
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    if (state.saving) return;
    setState((old) => ({ ...old, saving: true, error: '', notice: '' }));
    try {
      await createMyEmployeeLeave({ ...form, employeeId: data.employee?._id });
      setForm({ leaveType: 'annual', startDate: '', endDate: '', reason: '' });
      setState((old) => ({
        ...old,
        saving: false,
        notice: 'Đã gửi đơn xin nghỉ phép thành công lên Ban Giám hiệu phê duyệt.'
      }));
      await load();
    } catch (error) {
      setState((old) => ({
        ...old,
        saving: false,
        error: error.response?.data?.message || 'Không thể gửi đơn nghỉ phép.'
      }));
    }
  };

  if (state.loading) {
    return (
      <div className="inline-loader" style={{ fontSize: '15px' }}>
        <span className="loading-orb" />
        Đang tải thông tin nghỉ phép cá nhân...
      </div>
    );
  }

  return (
    <div className="tk-leave-stack">
      <div className="adjustment-workspace">
        <form className="adjustment-form-card content-card" onSubmit={submit}>
          <div className="card-heading compact-heading">
            <div>
              <p className="card-kicker">ĐƠN XIN NGHỈ PHÉP CÁ NHÂN</p>
              <h2>Lập đơn xin nghỉ &amp; Báo xếp người dạy thay</h2>
              <p className="tk-card-subdesc">
                {data.employee
                  ? `Nhân sự: ${data.employee.fullName} · Mã NV: ${data.employee.employeeCode}`
                  : 'Tài khoản chưa liên kết hồ sơ nhân sự.'}
              </p>
            </div>
            <span className="form-security">
              <Icon name="calendar" size={15} />
              Gửi Ban Giám hiệu
            </span>
          </div>

          {state.error && (
            <div className="form-error" style={{ margin: '0 24px 14px', fontSize: '14px', fontWeight: 700 }}>
              {state.error}
            </div>
          )}
          {state.notice && (
            <div className="timekeeping-notice success" style={{ margin: '0 24px 14px', fontSize: '14px', fontWeight: 700 }}>
              <Icon name="check" size={17} />
              {state.notice}
            </div>
          )}

          <div className="adjustment-form-body">
            <div className="tk-form-row-3">
              <label>
                Hình thức xin nghỉ *
                <select
                  value={form.leaveType}
                  onChange={(event) => setForm({ ...form, leaveType: event.target.value })}
                >
                  {Object.entries(LEAVE_TYPES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Nghỉ từ ngày *
                <DatePickerInput
                  value={form.startDate}
                  onChange={(event) =>
                    setForm((curr) => ({
                      ...curr,
                      startDate: event.target.value,
                      endDate: curr.endDate && curr.endDate >= event.target.value ? curr.endDate : event.target.value
                    }))
                  }
                  required
                />
              </label>

              <label>
                Đến hết ngày *
                <DatePickerInput
                  min={form.startDate}
                  value={form.endDate}
                  onChange={(event) => setForm({ ...form, endDate: event.target.value })}
                  required
                />
              </label>
            </div>

            <div className="adjustment-full-width">
              <label>
                Lý do xin nghỉ &amp; bàn giao công việc *
                <textarea
                  rows="3"
                  maxLength="500"
                  value={form.reason}
                  onChange={(event) => setForm({ ...form, reason: event.target.value })}
                  placeholder="Ghi ngắn gọn lý do để Ban Giám hiệu kịp bố trí giáo viên / nhân sự trực thay..."
                  required
                />
              </label>
              <div className="teacher-quick-chips" style={{ marginTop: 10 }}>
                {QUICK_LEAVE_REASONS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    className="teacher-quick-chip"
                    onClick={() => setForm((curr) => ({ ...curr, reason: sample }))}
                  >
                    + {sample.slice(0, 54)}...
                  </button>
                ))}
              </div>
            </div>

            <div className="adjustment-full-width">
              <button
                type="submit"
                className="button button-emerald adjustment-submit"
                disabled={state.saving || !data.employee}
              >
                <Icon name="send" size={17} />
                {state.saving ? 'Đang gửi đơn...' : 'Gửi Đơn Xin Nghỉ Phép'}
              </button>
            </div>
          </div>
        </form>

        <aside className="adjustment-policy-card">
          <span className="policy-icon"><Icon name="calendar" size={23} /></span>
          <p className="card-kicker">QUY ĐỊNH NGHỈ PHÉP</p>
          <h3>Hướng dẫn gửi đơn</h3>
          <ul>
            <li>Nên gửi đơn trước tối thiểu 01 ngày để nhà trường chủ động xếp người trực / đứng lớp thay.</li>
            <li>Đơn nghỉ hưởng lương được tự động đồng bộ sang bảng công và kỳ lương tháng sau khi duyệt.</li>
            <li>Trường hợp nghỉ đột xuất đầu giờ sáng, vui lòng báo thêm cho Tổ trưởng hoặc Ban Giám hiệu.</li>
          </ul>
          <p>
            Kết quả phê duyệt sẽ hiển thị trực tiếp tại bảng <strong>Đơn đã gửi</strong> ngay phía dưới.
          </p>
        </aside>
      </div>

      <section className="content-card adjustment-history">
        <div className="card-heading">
          <div>
            <p className="card-kicker">LỊCH SỬ CÁ NHÂN</p>
            <h2>Đơn xin nghỉ phép đã gửi</h2>
          </div>
          <span className="history-count">{data.requests.length} đơn</span>
        </div>
        {data.requests.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Thời gian nghỉ</th>
                  <th>Loại nghỉ</th>
                  <th>Lý do &amp; Phản hồi</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {data.requests.map((request) => (
                  <tr key={request._id}>
                    <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {formatDateVN(request.startDate)} – {formatDateVN(request.endDate)}
                    </td>
                    <td style={{ fontWeight: 600 }}>{LEAVE_TYPES[request.leaveType] || request.leaveType}</td>
                    <td>
                      {request.reason}
                      {request.rejectionReason && (
                        <small style={{ display: 'block', color: '#b91c1c', fontWeight: 700, marginTop: 4 }}>
                          Phản hồi: {request.rejectionReason}
                        </small>
                      )}
                    </td>
                    <td>
                      <span
                        className={`student-status ${
                          request.status === 'approved'
                            ? 'enrolled'
                            : request.status === 'pending'
                              ? 'temporarily_absent'
                              : 'withdrawn'
                        }`}
                      >
                        {STATUS_LABELS[request.status] || request.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state compact">
            <span className="empty-icon"><Icon name="calendar" /></span>
            <strong>Bạn chưa gửi đơn xin nghỉ phép nào</strong>
            <p>Các đơn xin nghỉ phép năm, nghỉ ốm hoặc nghỉ việc riêng sẽ được lưu đối soát tại đây.</p>
          </div>
        )}
      </section>
    </div>
  );
}
