import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import KioskAttendancePanel from '../components/KioskAttendancePanel';
import ManualTimekeepingPanel from '../components/ManualTimekeepingPanel';
import StaffLeaveRequestPanel from '../components/StaffLeaveRequestPanel';
import { getMyTimekeeping, manualCheckIn, manualCheckOut } from '../api/timekeeping';
import { getStoredUser } from '../utils/storage';
import { isTenantModuleEnabled } from '../utils/tenantModules';

const tabs = [
  { id: 'kiosk', label: 'Chấm công bằng mã / Thẻ', icon: 'clock', roles: ['admin', 'principal', 'teacher', 'guard', 'accountant', 'chef', 'hr'], Component: KioskAttendancePanel },
  { id: 'corrections', label: 'Đơn chấm công bù & Lịch sử', icon: 'attendance', roles: ['admin', 'principal', 'teacher', 'accountant', 'chef', 'hr'], Component: ManualTimekeepingPanel },
  { id: 'leave', label: 'Nghỉ phép cá nhân', icon: 'calendar', roles: null, moduleKey: 'hr', Component: StaffLeaveRequestPanel }
];

const getVietnamToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const toYmdVN = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
};

const formatClockVN = (val) =>
  val
    ? new Date(val).toLocaleTimeString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit'
      })
    : '—';

export default function TimekeepingHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const role = getStoredUser().role;
  const hasHr = isTenantModuleEnabled('hr');

  const [todayRecord, setTodayRecord] = useState(null);
  const [myCode, setMyCode] = useState('');
  const [punching, setPunching] = useState(false);
  const [selfNotice, setSelfNotice] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadSelfSummary = useCallback(async () => {
    try {
      const res = await getMyTimekeeping();
      const records = res.data?.data?.records || [];
      const code = res.data?.data?.employeeCode || getStoredUser()?.employeeInfo?.employeeId || '';
      setMyCode(code);
      const todayKey = getVietnamToday();
      const found = records.find((r) => toYmdVN(r.workDate) === todayKey) || null;
      setTodayRecord(found);
    } catch {
      // Giữ im lặng nếu chưa có hồ sơ công
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSelfSummary();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSelfSummary, refreshTick]);

  const handleSelfCheckIn = async () => {
    setPunching(true);
    setSelfNotice(null);
    try {
      const res = await manualCheckIn('Chấm công vào ca trên Web');
      setSelfNotice({
        type: res.data?.alreadyCheckedIn ? 'info' : 'success',
        text: res.data?.message || 'Đã ghi nhận giờ vào ca hôm nay.'
      });
      await loadSelfSummary();
      setRefreshTick((n) => n + 1);
    } catch (err) {
      setSelfNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể chấm công vào ca lúc này.'
      });
    } finally {
      setPunching(false);
    }
  };

  const handleSelfCheckOut = async () => {
    setPunching(true);
    setSelfNotice(null);
    try {
      const res = await manualCheckOut('Chấm công ra ca trên Web');
      setSelfNotice({
        type: 'success',
        text: res.data?.message || 'Đã ghi nhận giờ ra ca và chốt công hôm nay.'
      });
      await loadSelfSummary();
      setRefreshTick((n) => n + 1);
    } catch (err) {
      setSelfNotice({
        type: 'error',
        text: err.response?.data?.message || 'Không thể chấm công ra ca lúc này.'
      });
    } finally {
      setPunching(false);
    }
  };

  const visibleTabs = tabs.filter(
    (tab) =>
      (role !== 'guard' || tab.id !== 'corrections') &&
      (!tab.roles || tab.roles.includes(role)) &&
      (!tab.moduleKey || (tab.moduleKey === 'hr' && hasHr))
  );
  const requested = searchParams.get('tab');
  const active = visibleTabs.some((tab) => tab.id === requested) ? requested : visibleTabs[0]?.id;
  const activeTab = visibleTabs.find((tab) => tab.id === active);
  const Content = activeTab?.Component;

  const hasCheckedIn = Boolean(todayRecord?.checkInTime);
  const hasCheckedOut = Boolean(todayRecord?.checkOutTime);

  const subtitleText = role === 'guard'
    ? 'Chấm công ca trực và gửi đơn xin nghỉ phép cá nhân.'
    : 'Ghi nhận chấm công hàng ngày, lập đơn chấm công bổ sung và gửi đơn xin nghỉ phép cá nhân.';

  return (
    <AppShell title="Chấm công nhân sự" subtitle={subtitleText}>
      {/* Banner trạng thái ca làm việc cá nhân hôm nay — chống cắt chữ & hiển thị rõ giờ vào/ra */}
      <section className="tk-self-banner" aria-label="Ca làm việc cá nhân hôm nay">
        <div className="tk-self-banner-main">
          <span className="tk-self-banner-icon" aria-hidden="true">
            <Icon name={hasCheckedIn && hasCheckedOut ? 'check' : 'clock'} size={24} />
          </span>
          <div className="tk-self-banner-copy">
            <div className="tk-self-kicker-row">
              <p className="card-kicker">CA LÀM VIỆC CÁ NHÂN HÔM NAY</p>
              {myCode && <span className="tk-self-code-pill">Mã NS: {myCode}</span>}
            </div>
            <h2>
              {hasCheckedIn && hasCheckedOut
                ? 'Đã hoàn tất vào ca & ra ca hôm nay'
                : hasCheckedIn
                  ? `Đang trong ca làm việc (Vào lúc ${formatClockVN(todayRecord.checkInTime)})`
                  : 'Bạn chưa chấm công vào ca hôm nay'}
            </h2>
            <div className="tk-self-meta-row">
              <span className="tk-self-meta-chip">
                Giờ vào: <strong>{formatClockVN(todayRecord?.checkInTime)}</strong>
              </span>
              <span className="tk-self-meta-chip">
                Giờ ra: <strong>{formatClockVN(todayRecord?.checkOutTime)}</strong>
              </span>
              {todayRecord?.shift && (
                <span className="tk-self-meta-chip">
                  Ca: <strong>{todayRecord.shift.name} ({todayRecord.shift.startTime}–{todayRecord.shift.endTime})</strong>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="tk-self-banner-actions">
          <button
            type="button"
            className="button button-primary"
            disabled={punching || hasCheckedIn}
            onClick={handleSelfCheckIn}
          >
            <Icon name="check" size={16} />
            {hasCheckedIn ? `Đã vào ca (${formatClockVN(todayRecord?.checkInTime)})` : punching ? 'Đang xử lý...' : 'Chấm Vào ca'}
          </button>
          <button
            type="button"
            className={`button ${hasCheckedIn && !hasCheckedOut ? 'button-primary' : 'button-secondary'}`}
            disabled={punching || !hasCheckedIn || hasCheckedOut}
            onClick={handleSelfCheckOut}
          >
            <Icon name="clock" size={16} />
            {hasCheckedOut
              ? `Đã ra ca (${formatClockVN(todayRecord?.checkOutTime)})`
              : punching
                ? 'Đang xử lý...'
                : 'Chấm Ra ca & Chốt công'}
          </button>
        </div>

        {selfNotice && (
          <div className={`timekeeping-notice ${selfNotice.type} tk-self-banner-notice`}>
            <Icon name={selfNotice.type === 'success' ? 'check' : 'shield'} size={17} />
            <span>{selfNotice.text}</span>
          </div>
        )}
      </section>

      {/* Thanh chuyển Tab đồng bộ chuẩn Hoa Nắng, không lồng viền hộp thừa */}
      <div className="timekeeping-hub">
        <div
          className="timekeeping-hub-tabs"
          role="tablist"
          aria-label="Chức năng chấm công"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, visibleTabs.length)}, minmax(200px, 1fr))` }}
        >
          {visibleTabs.map((tab) => (
            <button
              type="button"
              key={tab.id}
              role="tab"
              aria-selected={active === tab.id}
              className={active === tab.id ? 'active' : ''}
              onClick={() => setSearchParams({ tab: tab.id })}
            >
              <Icon name={tab.icon} size={17} />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
        <div className="timekeeping-hub-body">
          {Content && <Content key={`${active}-${refreshTick}`} embedded defaultEmployeeCode={myCode} onSwitchTab={(nextTab) => setSearchParams({ tab: nextTab })} />}
        </div>
      </div>
    </AppShell>
  );
}
