import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api/axiosConfig';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import { getStoredTenant, getStoredUser } from '../utils/storage';
import { isRouteAllowedByTenant, isTenantModuleEnabled } from '../utils/tenantModules';

const formatMoney = (value) => new Intl.NumberFormat('vi-VN').format(value || 0) + 'đ';
const statusLabel = { present: 'Có mặt', absent: 'Vắng mặt', late: 'Đi muộn', absent_permission: 'Có phép' };

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [principalWork, setPrincipalWork] = useState(null);
  const [principalWorkError, setPrincipalWorkError] = useState('');
  const [attendancePage, setAttendancePage] = useState(1);
  const navigate = useNavigate();
  const role = getStoredUser().role;
  const isTeacher = role === 'teacher';
  const isPrincipal = role === 'principal';

  useEffect(() => {
    if (!isPrincipal) return;
    api.get('/reports/principal-work')
      .then((response) => setPrincipalWork(response.data.data))
      .catch(() => setPrincipalWorkError('Không tải được số việc chờ xử lý. Vui lòng tải lại trang.'));
  }, [isPrincipal]);

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const res = await api.get('/reports/dashboard', { params: { page: attendancePage, limit: 10 } });
        setData(res.data.data);
      } catch (err) {
        if (err.response?.status === 401) {
          localStorage.removeItem('token');
          navigate('/login');
          return;
        }
        setError('Chưa thể kết nối dữ liệu tổng quan. Các số liệu bên dưới đang hiển thị mặc định.');
        setData({ summary: {}, recentAttendance: [] });
      } finally {
        setLoading(false);
      }
    };
    fetchDashboard();
  }, [navigate, attendancePage]);

  const todayText = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());
  const headerProps = {
    title: isPrincipal ? 'Tổng quan hiệu trưởng' : 'Tổng quan',
    subtitle: `Hôm nay là ${todayText}.`,
    actions: (
      <Link className="button button-primary" to={isPrincipal ? '/reports' : '/attendance'}>
        <Icon name={isPrincipal ? 'chart' : 'attendance'} size={18} />
        {isPrincipal ? 'Xem báo cáo trường' : 'Điểm danh hôm nay'}
      </Link>
    )
  };

  if (loading) {
    return (
      <AppShell {...headerProps}>
        <div className="content-card inline-loader">
          <span className="loading-orb" />
          Đang tải dữ liệu tổng quan...
        </div>
      </AppShell>
    );
  }

  const tenant = getStoredTenant();
  const summary = data?.summary || {};
  const staffing = isTenantModuleEnabled('hr', tenant) ? data?.staffing : null;
  const operationalAlerts = (Array.isArray(data?.operationalAlerts) ? data.operationalAlerts : []).filter(
    (al) => !al.link || isRouteAllowedByTenant(al.link, tenant)
  );
  const principalWorkItems = [
    { key: 'payroll', label: 'Bảng lương kỳ này', detail: 'Đã đối soát, chờ duyệt', to: '/payroll?tab=approvals', icon: 'money', tone: 'blue' },
    { key: 'leave', label: 'Đơn nghỉ nhân sự', detail: 'Chờ người phụ trách xử lý', to: '/hr?tab=leave', icon: 'calendar', tone: 'orange' },
    { key: 'refunds', label: 'Yêu cầu hoàn học phí', detail: 'Chờ duyệt hoàn tiền', to: '/finance?tab=refunds', icon: 'money', tone: 'green' },
    { key: 'operatingExpenses', label: 'Đề nghị chi vận hành', detail: 'Chờ duyệt trước khi chi', to: '/accounting/operating-expenses', icon: 'money', tone: 'orange' },
    { key: 'profileChanges', label: 'Cập nhật hồ sơ học sinh', detail: 'Thay đổi nhạy cảm chờ duyệt', to: '/student-profile-change-requests', icon: 'card', tone: 'blue' },
    { key: 'parentFeedback', label: 'Ý kiến phụ huynh', detail: 'Chờ tiếp nhận', to: '/parent-feedback', icon: 'chat', tone: 'violet' },
  ].filter((item) => isRouteAllowedByTenant(item.to, tenant));

  const quickSetupSteps = [
    {
      title: 'Tạo Phân hiệu & Lớp học',
      desc: `${summary.totalClassrooms || 0} lớp đang hoạt động`,
      to: '/classrooms',
      tone: 'orange',
      icon: 'classes'
    },
    {
      title: 'Thêm Giáo viên & Cấp TK',
      desc: `${summary.totalStaff ?? summary.totalTeachers ?? 0} nhân sự`,
      to: isRouteAllowedByTenant('/hr', tenant) ? '/hr' : '/accounts',
      tone: 'violet',
      icon: 'users'
    },
    {
      title: 'Nhập Excel Học sinh',
      desc: 'Tự tạo TK Phụ huynh theo SĐT',
      to: '/students',
      tone: 'blue',
      icon: 'students'
    },
    {
      title: isTenantModuleEnabled('finance', tenant) ? 'Điểm danh & Thu Học phí' : 'Điểm danh Lớp học',
      desc: isTenantModuleEnabled('finance', tenant) ? 'Tự trừ tiền ăn nghỉ có phép' : 'Theo dõi chuyên cần & đơn nghỉ',
      to: ['admin', 'accountant', 'principal'].includes(role) && isRouteAllowedByTenant('/finance?tab=create', tenant)
        ? '/finance?tab=create'
        : '/attendance',
      tone: 'green',
      icon: 'money'
    }
  ]
    .filter((item) => isRouteAllowedByTenant(item.to, tenant))
    .map((item, idx) => ({ ...item, step: `Bước ${idx + 1}` }));

  const cards = (isTeacher ? [
    { label: 'Học sinh lớp tôi', value: summary.totalStudents || 0, note: 'Đang theo học', icon: 'students', tone: 'blue', to: '/students', detailLabel: 'Xem học sinh được phân công' },
    { label: 'Lớp được phân công', value: summary.totalClassrooms || 0, note: 'Đang hoạt động', icon: 'classes', tone: 'orange', to: '/attendance', detailLabel: 'Điểm danh lớp ngay' },
    { label: 'Có mặt hôm nay', value: summary.attendedToday || 0, note: 'Theo điểm danh của lớp', icon: 'attendance', tone: 'green', to: '/attendance', detailLabel: 'Điểm danh lớp' },
  ] : [
    { label: 'Tổng số học sinh', value: summary.totalStudents || 0, note: 'Đang theo học', icon: 'students', tone: 'blue', to: '/students', detailLabel: 'Xem danh sách học sinh' },
    ...(isRouteAllowedByTenant('/hr', tenant)
      ? [{ label: 'Giáo viên & nhân sự', value: summary.totalStaff ?? summary.totalTeachers ?? 0, note: 'Đang làm việc', icon: 'users', tone: 'violet', to: '/hr', detailLabel: 'Xem danh sách nhân sự' }]
      : []),
    { label: 'Lớp học hoạt động', value: summary.totalClassrooms || 0, note: 'Trong năm học này', icon: 'classes', tone: 'orange', to: '/classrooms', detailLabel: 'Xem danh sách lớp học' },
    ...(isRouteAllowedByTenant('/finance', tenant)
      ? [{ label: 'Doanh thu hôm nay', value: formatMoney(summary.todayRevenue), note: 'Cập nhật trong ngày', icon: 'money', tone: 'green', to: '/finance', detailLabel: 'Xem giao dịch tài chính' }]
      : []),
  ]).filter((item) => isRouteAllowedByTenant(item.to, tenant));

  const attendance = data?.recentAttendance || [];
  const attendancePagination = data?.recentAttendancePagination || {};
  const attendanceOverview = data?.attendanceSummary || {};
  const attendanceBreakdown = [
    { key: 'present', label: 'Có mặt', color: '#35b783', count: attendanceOverview.present || 0 },
    { key: 'late', label: 'Đi muộn', color: '#f0a44b', count: attendanceOverview.late || 0 },
    { key: 'absent', label: 'Vắng mặt', color: '#ed7180', count: attendanceOverview.absent || 0 },
    { key: 'absent_permission', label: 'Có phép', color: '#8a7ae1', count: attendanceOverview.absent_permission || 0 },
  ];
  const attendanceTotal = attendanceOverview.total ?? attendancePagination.total ?? attendance.length;
  const totalAttendancePages = Math.max(1, attendancePagination.totalPages || Math.ceil(attendanceTotal / 10));
  let chartOffset = 0;
  const attendanceChart = attendanceTotal
    ? attendanceBreakdown.filter((entry) => entry.count > 0).map((entry) => {
      const start = chartOffset;
      chartOffset += (entry.count / attendanceTotal) * 100;
      return `${entry.color} ${start}% ${chartOffset}%`;
    }).join(', ')
    : '#e7edf8 0 100%';
  // Thống nhất với định mức suất ăn của Bếp: đi muộn vẫn là trẻ có mặt tại trường
  const attendedCount = (attendanceBreakdown[0].count || 0) + (attendanceBreakdown[1].count || 0);
  const presentRate = attendanceTotal ? Math.round((attendedCount / attendanceTotal) * 100 * 10) / 10 : 0;

  return (
    <AppShell {...headerProps}>
      {error && <div className="notice notice-warning"><span>!</span>{error}</div>}

      {operationalAlerts.length > 0 && (
        <section
          className="content-card"
          aria-label="Nhắc việc và thông báo vận hành trong ngày của trường"
          style={{
            padding: '16px 20px',
            marginBottom: '18px',
            border: '1px solid #fde68a',
            background: 'linear-gradient(135deg, #fffbeb, #ffffff)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
            <div>
              <p className="card-kicker" style={{ color: '#b45309', marginBottom: 2 }}>
                THÔNG BÁO & NHẮC VIỆC NỘI BỘ TRƯỜNG HÔM NAY ({operationalAlerts.length})
              </p>
              <h2 style={{ margin: 0, fontSize: 16, color: '#0f172a' }}>
                Các đầu việc cần nhà trường xử lý trong ngày
              </h2>
            </div>
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            {operationalAlerts.map((al) => (
              <div
                key={al.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  padding: '11px 14px',
                  borderRadius: 12,
                  background: al.severity === 'critical' ? '#fff1f2' : '#ffffff',
                  border: `1px solid ${al.severity === 'critical' ? '#fecdd3' : '#fde68a'}`
                }}
              >
                <div style={{ flex: '1 1 320px' }}>
                  <strong style={{ display: 'block', fontSize: 13.5, color: '#0f172a' }}>{al.title}</strong>
                  <small style={{ color: '#475569', fontSize: 12.5 }}>{al.message}</small>
                </div>
                {al.link && (
                  <Link className="button button-primary" to={al.link}>
                    Mở xử lý ngay <Icon name="chevronRight" size={15} />
                  </Link>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {isTeacher ? (
        <section className="content-card" aria-label="Công việc lớp học hôm nay" style={{ padding: '18px 22px', marginBottom: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
            <div>
              <p className="card-kicker" style={{ marginBottom: '2px' }}>LỚP HỌC CỦA TÔI HÔM NAY</p>
              <h2 style={{ margin: 0, fontSize: '17px' }}>Thao tác nhanh dành riêng cho Giáo viên đứng lớp</h2>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
            {[
              { title: isTenantModuleEnabled('pickups', tenant) ? 'Điểm danh & Trả trẻ' : 'Điểm danh Lớp học', desc: isTenantModuleEnabled('pickups', tenant) ? 'Ghi nhận trẻ đến lớp & bàn giao chiều' : 'Ghi nhận trẻ đến lớp trong ngày', to: '/attendance', tone: 'green', icon: 'attendance' },
              { title: 'Sổ chăm sóc hằng ngày', desc: 'Cập nhật ăn, ngủ, vệ sinh & sức khỏe', to: '/daily-care', tone: 'blue', icon: 'card' },
              { title: 'Tin nhắn Phụ huynh', desc: 'Trao đổi trực tiếp với phụ huynh lớp', to: '/messages', tone: 'violet', icon: 'chat' },
              { title: 'Thực đơn & Dị ứng lớp', desc: 'Kiểm tra món ăn & trẻ dị ứng hôm nay', to: '/nutrition', tone: 'orange', icon: 'utensils' }
            ]
              .filter((item) => isRouteAllowedByTenant(item.to, tenant))
              .map((item) => (
              <Link
                key={item.title}
                to={item.to}
                className="quick-action"
                style={{ margin: 0, padding: '12px 14px', border: '1px solid #e2e8f0', borderRadius: '14px', background: '#f8fafc' }}
              >
                <span className={`quick-icon ${item.tone}`}><Icon name={item.icon} /></span>
                <span>
                  <strong style={{ display: 'block' }}>{item.title}</strong>
                  <small>{item.desc}</small>
                </span>
                <Icon name="chevronRight" size={16} />
              </Link>
            ))}
          </div>
        </section>
      ) : (
        <section className="content-card" aria-label="Quy trình bắt đầu nhanh 4 bước" style={{ padding: '18px 22px', marginBottom: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
            <div>
              <p className="card-kicker" style={{ marginBottom: '2px' }}>BẮT ĐẦU SỬ DỤNG NHANH</p>
              <h2 style={{ margin: 0, fontSize: '17px' }}>Quy trình vận hành chuẩn cho nhà trường (Nhìn vào dùng ngay)</h2>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
            {quickSetupSteps.map((item) => (
              <Link
                key={item.step}
                to={item.to}
                className="quick-action"
                style={{ margin: 0, padding: '12px 14px', border: '1px solid #e2e8f0', borderRadius: '14px', background: '#f8fafc' }}
              >
                <span className={`quick-icon ${item.tone}`}><Icon name={item.icon} /></span>
                <span>
                  <small style={{ fontWeight: 700, color: '#2563eb', textTransform: 'uppercase', fontSize: '11px' }}>{item.step}</small>
                  <strong style={{ display: 'block' }}>{item.title}</strong>
                  <small>{item.desc}</small>
                </span>
                <Icon name="chevronRight" size={16} />
              </Link>
            ))}
          </div>
        </section>
      )}

      {isPrincipal && principalWorkItems.length > 0 && (
        <section className="content-card" aria-label="Công việc cần hiệu trưởng xem xét">
          <div className="card-heading">
            <div>
              <p className="card-kicker">ĐIỀU HÀNH NHÀ TRƯỜNG</p>
              <h2>Việc cần xem xét</h2>
              <p>Số lượng đang chờ xử lý trên toàn trường. Chọn một mục để mở đúng quy trình.</p>
            </div>
          </div>
          {principalWorkError && <div className="notice notice-warning" role="alert">{principalWorkError}</div>}
          <div className="principal-action-grid">
            {principalWorkItems.map((item) => (
              <Link className="quick-action" to={item.to} key={item.key}>
                <span className={`quick-icon ${item.tone}`}><Icon name={item.icon} /></span>
                <span><strong>{item.label}</strong><small>{item.detail}</small></span>
                <b className="principal-work-count" aria-label={`${principalWork?.[item.key] ?? 'Đang tải'} việc`}>
                  {principalWork ? principalWork[item.key] : '—'}
                </b>
                <Icon name="chevronRight" size={18} />
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="stat-grid" aria-label="Chỉ số tổng quan">
        {cards.map((card) => (
          <Link className="stat-card stat-card-link" to={card.to} key={card.label} aria-label={card.detailLabel}>
            <div className={`stat-icon ${card.tone}`}><Icon name={card.icon} size={23} /></div>
            <div>
              <p>{card.label}</p>
              <strong>{card.value}</strong>
              <small>{card.note}</small>
              <span className="stat-card-link-hint">{card.detailLabel}<Icon name="chevronRight" size={14} /></span>
            </div>
          </Link>
        ))}
      </section>

      {!isTeacher && data?.staffingError && (
        <div className="notice notice-warning">Chưa thể kiểm tra tình trạng thiếu giáo viên. Vui lòng mở phần phân công để kiểm tra lại.</div>
      )}

      {!isTeacher && staffing && (
        <section className={`content-card dashboard-staffing-alert ${staffing.missingTeacherTotal ? 'has-shortage' : ''}`}>
          <div>
            <p className="card-kicker">PHÂN CÔNG HÔM NAY · {staffing.date}</p>
            <h2>{staffing.missingTeacherTotal ? `Thiếu ${staffing.missingTeacherTotal} giáo viên tại ${staffing.teacherShortages.length} lớp` : 'Các lớp đủ giáo viên theo định mức'}</h2>
            {staffing.uncoveredShifts > 0 && <p>Còn {staffing.uncoveredShifts} ca bếp/bảo vệ chưa có người trực hoặc người thay.</p>}
          </div>
          <div className="dashboard-staffing-list">
            {staffing.teacherShortages.map((item) => (
              <span key={item._id}><strong>{item.name}</strong> · thiếu {item.missingTeachers} người ({item.presentTeachers}/{item.requiredTeachers})</span>
            ))}
          </div>
          <Link className="button button-secondary" to="/hr?tab=staffing">Xem phân công</Link>
        </section>
      )}

      <section className="dashboard-grid">
        <article className="content-card attendance-card">
          <div className="card-heading">
            <div><p className="card-kicker">THEO DÕI HÀNG NGÀY</p><h2>Điểm danh gần đây</h2></div>
            <Link to="/attendance" className="text-link">Xem tất cả <Icon name="chevronRight" size={16} /></Link>
          </div>
          <section className="attendance-chart-section" aria-label="Biểu đồ tình hình điểm danh gần đây">
            <div className="attendance-chart-copy">
              <p>PHÂN BỐ ĐIỂM DANH</p>
              <h3>Tình hình điểm danh hôm nay</h3>
              <span>{attendanceTotal ? `Tổng ${attendanceTotal} lượt điểm danh hôm nay` : 'Chưa có lượt điểm danh để tổng hợp'}</span>
            </div>
            <div className="attendance-donut" style={{ '--attendance-chart': attendanceChart }}>
              <div><strong>{presentRate}%</strong><small>Có mặt</small></div>
            </div>
            <ul className="attendance-chart-legend">
              {attendanceBreakdown.map((entry) => (
                <li key={entry.key}><i style={{ background: entry.color }} /><span>{entry.label}</span><b>{entry.count}</b></li>
              ))}
            </ul>
          </section>
          {attendance.length ? (
            <>
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Học sinh</th><th>Trạng thái</th><th>Thời gian đến</th></tr></thead>
                  <tbody>
                    {attendance.map((item, index) => (
                      <tr key={item._id || index}>
                        <td><span className="student-avatar">{item.studentName?.charAt(0) || 'H'}</span>{item.studentName || 'Học sinh'}</td>
                        <td><span className={`status-badge ${item.status || 'present'}`}><i />{statusLabel[item.status] || 'Có mặt'}</span></td>
                        <td>{item.checkInTime ? new Date(item.checkInTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {totalAttendancePages > 1 && (
                <nav className="dashboard-pagination" aria-label="Phân trang điểm danh gần đây">
                  <span>Trang {attendancePage}/{totalAttendancePages} · {attendanceTotal} lượt</span>
                  <div>
                    <button type="button" onClick={() => setAttendancePage((page) => Math.max(1, page - 1))} disabled={attendancePage === 1}>Trước</button>
                    <button type="button" onClick={() => setAttendancePage((page) => Math.min(totalAttendancePages, page + 1))} disabled={attendancePage === totalAttendancePages}>Sau <Icon name="chevronRight" size={14} /></button>
                  </div>
                </nav>
              )}
            </>
          ) : (
            <div className="empty-state">
              <span className="empty-icon"><Icon name="attendance" /></span>
              <strong>Chưa có dữ liệu điểm danh</strong>
              <p>Bắt đầu điểm danh để theo dõi tình hình đến lớp hôm nay.</p>
              <Link to="/attendance" className="button button-secondary">Chọn lớp điểm danh</Link>
            </div>
          )}
        </article>

        <aside className="quick-panel">
          <p className="card-kicker">TRUY CẬP NHANH</p>
          <h2>Công việc hôm nay</h2>
          {isRouteAllowedByTenant('/attendance', tenant) && (
            <Link to="/attendance" className="quick-action">
              <span className="quick-icon blue"><Icon name="attendance" /></span>
              <span>
                <strong>{isTenantModuleEnabled('pickups', tenant) ? 'Điểm danh & Trả trẻ' : 'Điểm danh lớp học'}</strong>
                <small>{isTenantModuleEnabled('pickups', tenant) ? 'Ghi nhận có mặt sáng & trả trẻ chiều' : 'Ghi nhận trẻ đến lớp hằng ngày'}</small>
              </span>
              <Icon name="chevronRight" size={18} />
            </Link>
          )}
          {isTeacher ? (
            <>
              {isRouteAllowedByTenant('/attendance/leave-requests', tenant) && (
                <Link to="/attendance/leave-requests" className="quick-action">
                  <span className="quick-icon orange"><Icon name="attendance" /></span>
                  <span><strong>Đơn nghỉ lớp tôi</strong><small>Theo dõi đơn phụ huynh đã gửi</small></span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/nutrition', tenant) && (
                <Link to="/nutrition" className="quick-action">
                  <span className="quick-icon violet"><Icon name="utensils" /></span>
                  <span><strong>Thực đơn & lưu ý ăn uống</strong><small>Xem thực đơn và cảnh báo của lớp</small></span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/messages', tenant) && (
                <Link to="/messages" className="quick-action">
                  <span className="quick-icon blue"><Icon name="chat" /></span>
                  <span><strong>Trao đổi phụ huynh</strong><small>Tin nhắn theo từng học sinh</small></span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
            </>
          ) : (
            <>
              {isRouteAllowedByTenant('/students', tenant) && (
                <Link to="/students" className="quick-action">
                  <span className="quick-icon orange"><Icon name="students" /></span>
                  <span><strong>Hồ sơ học sinh</strong><small>Danh sách và nhập Excel tự tạo TK PH</small></span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/pickups', tenant) && (
                <Link to="/pickups" className="quick-action">
                  <span className="quick-icon green"><Icon name="users" /></span>
                  <span><strong>Sổ đón trả trẻ</strong><small>Trả trẻ 1 chạm tại lớp & xác thực OTP</small></span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/nutrition', tenant) && (
                <Link to="/nutrition" className="quick-action">
                  <span className="quick-icon amber"><Icon name="utensils" /></span>
                  <span><strong>Bếp ăn & Dinh dưỡng</strong><small>Thực đơn tuần và an toàn thực phẩm</small></span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/reports', tenant) && (
                <Link to="/reports" className="quick-action">
                  <span className="quick-icon violet"><Icon name="chart" /></span>
                  <span><strong>Xem báo cáo</strong><small>Chuyên cần, dinh dưỡng & vận hành</small></span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
            </>
          )}
        </aside>
      </section>
    </AppShell>
  );
}
