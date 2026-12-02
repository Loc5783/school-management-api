import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import { getMyPayroll } from '../api/hr';

const money = (value) => `${new Intl.NumberFormat('vi-VN').format(Number(value || 0))} đ`;

const STATUS_LABELS = {
  draft: 'Bản nháp',
  reviewed: 'Đã rà soát',
  confirmed: 'Đã xác nhận',
  paid: 'Đã chi trả'
};

const POSITION_LABELS = {
  principal: 'Hiệu trưởng',
  vice_principal: 'Phó Hiệu trưởng',
  general_supervisor: 'Tổng phụ trách chuyên môn',
  youth_leader: 'Tổng phụ trách',
  head_teacher: 'Tổ trưởng chuyên môn',
  teacher: 'Giáo viên đứng lớp',
  assistant_teacher: 'Giáo viên phụ lớp / Bảo mẫu',
  chief_accountant: 'Kế toán trưởng',
  accountant: 'Kế toán',
  hr: 'Nhân sự – Hành chính',
  head_chef: 'Bếp trưởng bán trú',
  chef: 'Nhân viên Bếp bán trú',
  security: 'Bảo vệ an ninh cổng',
  guard: 'Bảo vệ'
};

export default function MyPayroll() {
  const today = new Date();
  const [period, setPeriod] = useState({ month: today.getMonth() + 1, year: today.getFullYear() });
  const [data, setData] = useState(null);
  const [state, setState] = useState({ loading: true, error: '' });
  const hasAutoFallbackRef = useRef(false);

  const load = useCallback(async (targetPeriod = period, allowFallback = false) => {
    setState({ loading: true, error: '' });
    try {
      const response = await getMyPayroll(targetPeriod);
      const payload = response.data?.data || null;
      const historyList = Array.isArray(payload?.history) ? payload.history : [];

      if (allowFallback && !payload?.payroll && historyList.length > 0 && !hasAutoFallbackRef.current) {
        hasAutoFallbackRef.current = true;
        const latest = { month: historyList[0].month, year: historyList[0].year };
        setPeriod(latest);
        const retryRes = await getMyPayroll(latest);
        setData(retryRes.data?.data || payload);
      } else {
        setData(payload);
      }
      setState({ loading: false, error: '' });
    } catch (error) {
      setData(null);
      setState({ loading: false, error: error.response?.data?.message || 'Không thể tải phiếu lương cá nhân.' });
    }
  }, [period]);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void load(period, !hasAutoFallbackRef.current);
    }, 0);
    return () => window.clearTimeout(initialLoad);
  }, [load, period]);

  const payroll = data?.payroll;
  const history = Array.isArray(data?.history) ? data.history : [];
  const allowanceTotal =
    Number(payroll?.allowances?.position || 0) +
    Number(payroll?.allowances?.meal ?? payroll?.allowances?.lunch ?? 0) +
    Number(payroll?.allowances?.other || 0);
  const deductionTotal =
    Number(payroll?.deductions?.insurance || 0) +
    Number(payroll?.deductions?.advancePayment || 0) +
    Number(payroll?.deductions?.other || 0);

  const rawPos = data?.employee?.position || data?.employee?.payrollRole || '';
  const roleLabel = POSITION_LABELS[rawPos] || rawPos;

  return (
    <AppShell title="Lương của tôi">
      <section className="content-card student-list-card">
        <div className="list-toolbar" style={{ flexWrap: 'wrap', gap: 14 }}>
          <div>
            <p className="card-kicker">PHIẾU LƯƠNG CÁ NHÂN</p>
            <h2>{data?.employee?.fullName || 'Tra cứu phiếu lương'}</h2>
            <p>
              {data?.employee?.employeeCode
                ? `Mã NS: #${data.employee.employeeCode} · ${roleLabel}`
                : 'Chọn kỳ lương để xem dữ liệu đã được lập.'}
            </p>
          </div>

          <div className="toolbar-buttons" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#334155' }}>Tháng:</span>
              <select
                aria-label="Tháng lương"
                value={period.month}
                onChange={(event) => {
                  hasAutoFallbackRef.current = true;
                  setPeriod((old) => ({ ...old, month: Number(event.target.value) }));
                }}
                style={{ minHeight: 38, padding: '0 10px', borderRadius: 10, border: '1px solid #cbd5e1', fontWeight: 700 }}
              >
                {Array.from({ length: 12 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    Tháng {String(index + 1).padStart(2, '0')}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#334155' }}>Năm:</span>
              <input
                type="number"
                min="2000"
                max="2100"
                value={period.year}
                onChange={(event) => {
                  hasAutoFallbackRef.current = true;
                  setPeriod((old) => ({ ...old, year: Number(event.target.value) }));
                }}
                style={{ width: 92, minHeight: 38, padding: '0 10px', borderRadius: 10, border: '1px solid #cbd5e1', fontWeight: 700 }}
              />
            </div>

            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                hasAutoFallbackRef.current = true;
                void load(period, false);
              }}
              disabled={state.loading}
            >
              <Icon name="search" size={16} />
              Làm mới
            </button>
          </div>
        </div>

        {history.length > 0 && (
          <div style={{ padding: '0 23px 14px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#475569' }}>Kỳ lương đã phát hành:</span>
            {history.slice(0, 6).map((item) => {
              const isActive = item.month === period.month && item.year === period.year;
              return (
                <button
                  key={item._id}
                  type="button"
                  className={`finance-filter-pill ${isActive ? 'is-active' : ''}`}
                  onClick={() => {
                    hasAutoFallbackRef.current = true;
                    setPeriod({ month: item.month, year: item.year });
                  }}
                >
                  T{String(item.month).padStart(2, '0')}/{item.year} · {STATUS_LABELS[item.status] || item.status}
                </button>
              );
            })}
          </div>
        )}

        {payroll?.baseSalary > 0 && payroll.baseSalary < 1000000 && (
          <div className="salary-unit-warning" role="alert">
            <strong>Kiểm tra lại đơn vị lương cơ bản</strong>
            <p>
              Phiếu này ghi {money(payroll.baseSalary)} cho cả tháng, tương đương khoảng{' '}
              {money(payroll.baseSalary / (payroll.standardWorkDays || 26))} mỗi công. Nếu hợp đồng ghi mức theo công, hãy gửi phản hồi để HR và kế toán đối soát.
            </p>
          </div>
        )}

        {state.loading ? (
          <div className="inline-loader">
            <span className="loading-orb" />
            Đang tải phiếu lương...
          </div>
        ) : state.error ? (
          <div className="empty-state error">
            <strong>{state.error}</strong>
            <p>HR cần liên kết hồ sơ nhân sự trước khi có thể lập và xem bảng lương.</p>
          </div>
        ) : !payroll ? (
          <div className="empty-state">
            <span className="empty-icon">
              <Icon name="money" />
            </span>
            <strong>Chưa phát hành phiếu lương tháng {String(period.month).padStart(2, '0')}/{period.year}</strong>
            <p>Phiếu lương kỳ đang chạy sẽ xuất hiện ngay sau khi Hiệu trưởng phê duyệt xác nhận.</p>
          </div>
        ) : (
          <div className="payroll-self-view" style={{ padding: '0 23px 20px' }}>
            <div className="parent-summary-grid">
              <article>
                <div>
                  <small>Thực nhận kỳ {String(period.month).padStart(2, '0')}/{period.year}</small>
                  <strong style={{ color: '#047857' }}>{money(payroll.netSalary)}</strong>
                </div>
              </article>
              <article>
                <div>
                  <small>Tổng thu nhập</small>
                  <strong>{money(payroll.grossSalary)}</strong>
                </div>
              </article>
              <article>
                <div>
                  <small>Tổng khấu trừ</small>
                  <strong>{money(deductionTotal)}</strong>
                </div>
              </article>
              <article>
                <div>
                  <small>Trạng thái</small>
                  <strong>{STATUS_LABELS[payroll.status] || payroll.status}</strong>
                </div>
              </article>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <tbody>
                  <tr>
                    <th colSpan="2">Chi tiết ngày công</th>
                  </tr>
                  <tr>
                    <td>Lương cơ bản theo tháng</td>
                    <td>
                      <b>{money(payroll.baseSalary)}</b>
                    </td>
                  </tr>
                  <tr>
                    <td>Công thực tế / công chuẩn</td>
                    <td>
                      {payroll.actualWorkDays || 0} / {payroll.standardWorkDays || 26} công{' '}
                      {payroll.paidLeaveDays ? `· ${payroll.paidLeaveDays} ngày nghỉ hưởng lương` : ''}
                    </td>
                  </tr>
                  <tr>
                    <th colSpan="2">Phụ cấp</th>
                  </tr>
                  <tr>
                    <td>Chức vụ + ăn trưa + khác</td>
                    <td>{money(allowanceTotal)}</td>
                  </tr>
                  <tr>
                    <th colSpan="2">Khấu trừ</th>
                  </tr>
                  <tr>
                    <td>Bảo hiểm xã hội / y tế</td>
                    <td>{money(payroll.deductions?.insurance)}</td>
                  </tr>
                  <tr>
                    <td>Tạm ứng + khác</td>
                    <td>
                      {money(Number(payroll.deductions?.advancePayment || 0) + Number(payroll.deductions?.other || 0))}
                    </td>
                  </tr>
                  <tr>
                    <th>Thực nhận</th>
                    <th style={{ color: '#047857', fontSize: 15 }}>{money(payroll.netSalary)}</th>
                  </tr>
                </tbody>
              </table>
            </div>

            {payroll.note && (
              <p className="field-help">
                <b>Ghi chú từ HR/Kế toán:</b> {payroll.note}
              </p>
            )}

            <div className="content-card" style={{ padding: '14px 18px', background: '#f8fafc' }}>
              <strong>Làm thêm đã duyệt</strong>
              <p style={{ margin: '4px 0 0', fontSize: 13.5, color: '#334155' }}>
                {payroll.overtimeMinutes || 0} phút · Đơn giá {money(payroll.overtimeHourlyAmount || 0)}/giờ · Thành tiền{' '}
                <b>{money(payroll.overtimePay || 0)}</b>
              </p>
            </div>

            {payroll.status === 'paid' && (
              <div className="content-card" style={{ padding: '14px 18px', background: '#ecfdf5', borderColor: '#a7f3d0' }}>
                <strong style={{ color: '#065f46' }}>Thông tin chi trả lương</strong>
                <p style={{ margin: '4px 0 0', fontSize: 13.5, color: '#065f46' }}>
                  Ngày ghi nhận:{' '}
                  {payroll.paidAt
                    ? new Date(payroll.paidAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
                    : 'Chưa lưu'}{' '}
                  · Hình thức:{' '}
                  {payroll.paymentMethod === 'cash'
                    ? 'Tiền mặt'
                    : payroll.paymentMethod === 'bank_transfer'
                      ? 'Chuyển khoản ngân hàng'
                      : 'Chưa lưu'}{' '}
                  · Chứng từ: <b>{payroll.paymentReference || 'Chưa lưu'}</b>
                </p>
              </div>
            )}
          </div>
        )}
      </section>
    </AppShell>
  );
}
