import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import KioskAttendancePanel from '../components/KioskAttendancePanel';
import DailyTimekeepingPanel from '../components/DailyTimekeepingPanel';
import { getStoredUser } from '../utils/storage';
import { isNonSecuritySupportStaff } from '../utils/roleWorkspaceConfig';
import { isRouteAllowedByTenant, isTenantModuleEnabled } from '../utils/tenantModules';

const STATION_OPERATOR_ROLES = ['admin', 'principal', 'hr', 'guard'];

const formatLiveVietnamClock = (now) => ({
  time: now.toLocaleTimeString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }),
  date: now.toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  })
});

/**
 * Trang điều hành Trạm Check-in Mã định danh & Điểm danh Thẻ từ (`/timekeeping`)
 * dành cho bộ phận Nhân sự (`hr`), Quản trị trường (`admin`), Ban Giám hiệu (`principal`) và Bảo vệ trực cổng (`guard`).
 *
 * NOTE: Các tiện ích cá nhân của từng nhân sự (Chấm công cá nhân của tôi, Đơn chấm công bù, Nghỉ phép cá nhân)
 * đã được gom gọn vào trang Hồ sơ & Tiện ích Cá nhân (`/profile`). Nếu giáo viên / kế toán / bếp truy cập
 * đường dẫn cũ `/timekeeping`, hệ thống tự động chuyển tiếp mượt mà sang đúng tab trong `/profile`.
 */
export default function CheckInStation() {
  const [searchParams, setSearchParams] = useSearchParams();
  const storedUser = getStoredUser() || {};
  const role = storedUser.role;
  const requestedTab = searchParams.get('tab');

  const [nowClock, setNowClock] = useState(() => formatLiveVietnamClock(new Date()));
  const [sessionStats, setSessionStats] = useState({ total: 0, staff: 0, students: 0 });

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock(formatLiveVietnamClock(new Date()));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const isSupportNonGuard = role === 'guard' && isNonSecuritySupportStaff(storedUser);
  const isStationOperator = STATION_OPERATOR_ROLES.includes(role) && !isSupportNonGuard;

  // Nhân sự không vận hành trạm cổng (GV, Kế toán, Bếp...) hoặc mở link cũ ?tab=leave / ?tab=corrections
  // được điều hướng thẳng vào đúng tab tiện ích trong Hồ sơ Cá nhân (/profile)
  if (!isStationOperator || requestedTab === 'leave' || requestedTab === 'corrections') {
    const targetProfileTab = requestedTab === 'leave' ? 'leave' : 'timekeeping';
    return <Navigate to={`/profile?tab=${targetProfileTab}`} replace />;
  }

  const canMonitorSchoolBoard = ['admin', 'principal', 'hr'].includes(role) && isTenantModuleEnabled('hr');
  const canOpenDevices = ['admin', 'hr'].includes(role) && isRouteAllowedByTenant('/devices');
  const canOpenHrApprovals = ['admin', 'hr'].includes(role) && isRouteAllowedByTenant('/hr');
  const hasPersonalTimekeeping = role !== 'admin';

  const activeTab = canMonitorSchoolBoard && requestedTab === 'daily' ? 'daily' : 'kiosk';

  return (
    <AppShell
      title="Trạm Check-in & Điểm danh Thẻ từ"
      subtitle={
        canMonitorSchoolBoard
          ? 'Ghi nhận trực tiếp giờ vào/ra ca bằng mã nhân sự, điểm danh thẻ từ RFID học sinh và giám sát bảng công toàn trường.'
          : 'Trạm trực cổng ghi nhận giờ vào/ra ca nhân sự bằng mã định danh và điểm danh thẻ từ RFID học sinh.'
      }
      actions={
        <div className="toolbar-buttons">
          {canOpenDevices && (
            <Link className="button button-secondary" to="/devices">
              <Icon name="server" size={15} /> Máy chấm công (ISAPI)
            </Link>
          )}
          {canOpenHrApprovals && (
            <Link className="button button-secondary" to="/hr?tab=timekeeping">
              <Icon name="clipboardCheck" size={15} /> Duyệt đơn công bù
            </Link>
          )}
          {hasPersonalTimekeeping && (
            <Link className="button button-primary" to="/profile?tab=timekeeping">
              <Icon name="clock" size={15} /> Chấm công cá nhân của tôi
            </Link>
          )}
        </div>
      }
    >
      <div className="hr-workspace">
        {/* 3 Thẻ Trạng thái Vận hành Trạm Check-in */}
        <section className="hr-summary" aria-label="Thông số trạm check-in trực tiếp">
          <article>
            <span>
              <Icon name="clock" size={20} />
            </span>
            <div>
              <small>GIỜ CHUẨN NHÀ TRƯỜNG</small>
              <strong>{nowClock.time}</strong>
              <div style={{ fontSize: 12.8, color: '#334155', marginTop: 2, fontWeight: 600 }}>
                {nowClock.date}
              </div>
            </div>
          </article>

          <article>
            <span>
              <Icon name="card" size={20} />
            </span>
            <div>
              <small>PHƯƠNG THỨC TRẠM HỖ TRỢ</small>
              <strong>Mã NS &amp; Thẻ từ RFID</strong>
              <div style={{ fontSize: 12.8, color: '#166534', marginTop: 2, fontWeight: 700 }}>
                Liên thông Máy khuôn mặt Hikvision
              </div>
            </div>
          </article>

          <article>
            <span>
              <Icon name="clipboardCheck" size={20} />
            </span>
            <div>
              <small>GHI NHẬN TRONG PHIÊN NÀY</small>
              <strong>{sessionStats.total} lượt quẹt</strong>
              <div style={{ fontSize: 12.8, color: '#334155', marginTop: 2, fontWeight: 600 }}>
                {sessionStats.staff} nhân sự · {sessionStats.students} học sinh
              </div>
            </div>
          </article>
        </section>

        {/* HR / Admin / Hiệu trưởng có thêm Tab chuyển nhanh sang Bảng công toàn trường hôm nay */}
        {canMonitorSchoolBoard ? (
          <>
            <nav className="timekeeping-hub" aria-label="Chế độ vận hành trạm chấm công">
              <div className="timekeeping-hub-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'kiosk'}
                  className={activeTab === 'kiosk' ? 'active' : ''}
                  onClick={() => setSearchParams({ tab: 'kiosk' })}
                >
                  <Icon name="card" size={17} />
                  <span>Bàn Check-in Mã &amp; Thẻ từ</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'daily'}
                  className={activeTab === 'daily' ? 'active' : ''}
                  onClick={() => setSearchParams({ tab: 'daily' })}
                >
                  <Icon name="users" size={17} />
                  <span>Bảng công nhân sự hôm nay</span>
                </button>
              </div>
            </nav>

            {activeTab === 'daily' ? (
              <DailyTimekeepingPanel />
            ) : (
              <KioskAttendancePanel embedded onStatsChange={setSessionStats} />
            )}
          </>
        ) : (
          <KioskAttendancePanel embedded onStatsChange={setSessionStats} />
        )}
      </div>
    </AppShell>
  );
}
