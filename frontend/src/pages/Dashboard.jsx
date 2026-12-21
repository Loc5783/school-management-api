import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api/axiosConfig';
import AppShell from '../components/AppShell';
import CampusFilterBar from '../components/CampusFilterBar';
import Icon from '../components/Icon';
import SkeletonState from '../components/ui/SkeletonState';
import EmptyStateCard from '../components/ui/EmptyStateCard';
import { getSchoolCampuses } from '../api/multiSchool';
import { getStoredTenant, getStoredUser } from '../utils/storage';
import { isBranchLockedUser, isGeneralSupervisorTeacher } from '../utils/roleWorkspaceConfig';
import { isRouteAllowedByTenant, isTenantModuleEnabled } from '../utils/tenantModules';
import { buildCampusOptions } from '../utils/preschoolOptions';

const formatMoney = (value) => new Intl.NumberFormat('vi-VN').format(value || 0) + 'đ';
const statusLabel = { present: 'Có mặt', absent: 'Vắng mặt', late: 'Đi muộn', absent_permission: 'Có phép' };

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [principalWork, setPrincipalWork] = useState(null);
  const [principalWorkError, setPrincipalWorkError] = useState('');
  const [supervisorOverview, setSupervisorOverview] = useState(null);
  const [attendancePage, setAttendancePage] = useState(1);
  const [campusesList, setCampusesList] = useState([]);
  const navigate = useNavigate();
  const storedUser = getStoredUser() || {};
  const role = storedUser.role;
  const isSupervisor = isGeneralSupervisorTeacher(storedUser);
  const isTeacher = role === 'teacher' && !isSupervisor;
  const isPrincipal = role === 'principal';
  const branchLocked = isBranchLockedUser(storedUser);
  const lockedCampusName = String(
    storedUser?.campusContext?.campusName || storedUser?.campus || storedUser?.employeeInfo?.campus || ''
  ).trim();
  const [selectedCampus, setSelectedCampus] = useState(() =>
    branchLocked && lockedCampusName ? lockedCampusName : 'all'
  );

  useEffect(() => {
    if (isTeacher || role === 'parent') return undefined;
    let alive = true;
    getSchoolCampuses()
      .then((res) => {
        if (alive) setCampusesList(res.data?.data?.campuses || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isTeacher, role]);

  useEffect(() => {
    if (!isPrincipal) return;
    api.get('/reports/principal-work')
      .then((response) => setPrincipalWork(response.data.data))
      .catch(() => setPrincipalWorkError('Không tải được số việc chờ xử lý. Vui lòng tải lại trang.'));
  }, [isPrincipal]);

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const campusQuery = selectedCampus !== 'all' ? { campus: selectedCampus } : {};
        const [res, supRes] = await Promise.all([
          api.get('/reports/dashboard', { params: { page: attendancePage, limit: 10, ...campusQuery } }),
          isSupervisor
            ? api.get('/attendance/reports/daily-overview', { params: campusQuery }).catch(() => null)
            : Promise.resolve(null)
        ]);
        setData(res.data.data);
        if (supRes?.data?.data) {
          setSupervisorOverview(supRes.data.data);
        }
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
  }, [navigate, attendancePage, isSupervisor, selectedCampus]);

  const todayText = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());
  const headerProps = {
    title: isPrincipal
      ? 'Tổng quan hiệu trưởng'
      : isSupervisor
        ? 'Bàn làm việc Quản lý chuyên môn'
        : isTeacher
          ? 'Tổng quan Lớp học của tôi'
          : 'Tổng quan',
    subtitle: '',
    actions: (
      <Link
        className={`button ${isPrincipal ? 'button-primary' : 'button-emerald'}`}
        to={isPrincipal ? '/reports' : isSupervisor ? '/attendance/reports' : '/attendance'}
      >
        <Icon name={isPrincipal || isSupervisor ? 'chart' : 'attendance'} size={18} />
        {isPrincipal
          ? 'Xem báo cáo trường'
          : isSupervisor
            ? 'Báo cáo chuyên cần'
            : 'Điểm danh & Trả trẻ ngay'}
      </Link>
    )
  };

  if (loading) {
    return (
      <AppShell {...headerProps}>
        <SkeletonState label="Đang tải dữ liệu tổng quan vận hành nhà trường..." cards={4} rows={4} />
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
      title: 'Quản lý Lớp học Nhà trường',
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
      to: ['admin', 'accountant'].includes(role) && isRouteAllowedByTenant('/finance?tab=create', tenant)
        ? '/finance?tab=create'
        : role === 'principal' && isRouteAllowedByTenant('/finance', tenant)
          ? '/finance'
          : '/attendance',
      tone: 'green',
      icon: 'money'
    }
  ]
    .filter((item) => isRouteAllowedByTenant(item.to, tenant))
    .map((item, idx) => ({ ...item, step: `Bước ${idx + 1}` }));

  const supSchool = supervisorOverview?.schoolSummary || {};
  const supTotalClasses = supSchool.totalClasses ?? summary.totalClassrooms ?? 0;
  const supTotalStudents = supSchool.totalStudents ?? summary.totalStudents ?? 0;
  const supArrived = supSchool.arrivedCount ?? summary.attendedToday ?? 0;
  const supAttendanceRate = supTotalStudents > 0 ? Math.round((supArrived / supTotalStudents) * 1000) / 10 : 0;
  const supPermittedAbsent = supSchool.absentPermissionCount ?? 0;
  const supUnexcusedAbsent = supSchool.absentUnexcusedCount ?? 0;
  const supTotalAbsent = supSchool.absentCount ?? (supPermittedAbsent + supUnexcusedAbsent);

  const supervisorShortcuts = [
    {
      title: 'Quản lý Khung Lớp học',
      desc: `${supTotalClasses} lớp · Sĩ số & phân công GV đứng lớp`,
      cta: 'Mở Lớp học →',
      btnCls: 'button-primary',
      bg: '#F4FBE8',
      border: '#A8DB6A',
      to: '/classrooms',
      icon: 'classes'
    },
    {
      title: 'Điểm danh các lớp',
      desc: `Có mặt ${supArrived}/${supTotalStudents} bé (${supAttendanceRate}%)`,
      cta: 'Điểm danh lớp →',
      btnCls: 'button-emerald',
      bg: '#ecfdf5',
      border: '#34d399',
      to: '/attendance',
      icon: 'attendance'
    },
    {
      title: 'Báo cáo chuyên cần',
      desc: `Nghỉ phép: ${supPermittedAbsent} · Không phép: ${supUnexcusedAbsent}`,
      cta: 'Xem Báo cáo →',
      btnCls: 'button-primary',
      bg: '#F2FCE2',
      border: '#82D62E',
      to: '/attendance/reports',
      icon: 'chart'
    },
    {
      title: 'Duyệt Thực đơn & Lưu mẫu',
      desc: 'Kiểm soát thực đơn tuần, dị ứng & lưu mẫu 24h',
      cta: 'Mở Bán trú →',
      btnCls: 'button-amber',
      bg: '#fffbeb',
      border: '#fbbf24',
      to: '/nutrition',
      icon: 'utensils'
    }
  ].filter((item) => isRouteAllowedByTenant(item.to, tenant));

  const cards = (isSupervisor ? [
    {
      label: branchLocked || selectedCampus !== 'all' ? 'Tổng số lớp tại phân hiệu' : 'Tổng số lớp toàn trường',
      value: `${supTotalClasses} lớp`,
      note: `${supTotalStudents} học sinh đang xếp lớp`,
      icon: 'classes',
      tone: 'orange',
      to: '/classrooms',
      detailLabel: 'Quản lý khung lớp học'
    },
    {
      label: 'Có mặt & % Chuyên cần hôm nay',
      value: `${supArrived}/${supTotalStudents} (${supAttendanceRate}%)`,
      note: `Tỷ lệ chuyên cần hôm nay: ${supAttendanceRate}%`,
      icon: 'attendance',
      tone: 'green',
      to: '/attendance',
      detailLabel: 'Theo dõi điểm danh các lớp'
    },
    {
      label: 'Nghỉ có phép / Không phép',
      value: `${supPermittedAbsent} phép / ${supUnexcusedAbsent} không phép`,
      note: `Tổng học sinh vắng hôm nay: ${supTotalAbsent}`,
      icon: 'chart',
      tone: 'blue',
      to: '/attendance/reports',
      detailLabel: 'Mở báo cáo chuyên cần'
    }
  ] : isTeacher ? [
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
  const attendanceOverview = isSupervisor && supervisorOverview?.schoolSummary
    ? {
        total: supArrived + supTotalAbsent,
        present: (supervisorOverview.classes || []).reduce((s, c) => s + (c.presentCount || 0), 0),
        late: (supervisorOverview.classes || []).reduce((s, c) => s + (c.lateCount || 0), 0),
        absent: supUnexcusedAbsent,
        absent_permission: supPermittedAbsent
      }
    : data?.attendanceSummary || {};
  const attendanceBreakdown = [
    { key: 'present', label: 'Có mặt', color: '#35b783', count: attendanceOverview.present || 0 },
    { key: 'late', label: 'Đi muộn', color: '#f0a44b', count: attendanceOverview.late || 0 },
    { key: 'absent', label: 'Vắng mặt', color: '#ed7180', count: attendanceOverview.absent || 0 },
    { key: 'absent_permission', label: 'Có phép', color: '#0D9488', count: attendanceOverview.absent_permission || 0 },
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
    : '#EAE0C8 0 100%';
  // Thống nhất với định mức suất ăn của Bếp: đi muộn vẫn là trẻ có mặt tại trường
  const attendedCount = (attendanceBreakdown[0].count || 0) + (attendanceBreakdown[1].count || 0);
  const presentRate = attendanceTotal ? Math.round((attendedCount / attendanceTotal) * 100 * 10) / 10 : 0;

  const campusOptions = buildCampusOptions(tenant, campusesList);
  const activeScopeLabel = branchLocked
    ? lockedCampusName || 'Phân hiệu trực thuộc'
    : selectedCampus !== 'all'
      ? selectedCampus
      : 'Toàn trường';

  return (
    <AppShell {...headerProps}>
      {!isTeacher && role !== 'parent' && (
        <CampusFilterBar
          campuses={campusesList.length ? campusesList : campusOptions}
          selectedCampus={branchLocked && lockedCampusName ? lockedCampusName : selectedCampus}
          onSelectCampus={(next) => {
            if (branchLocked) return;
            setSelectedCampus(next);
            setAttendancePage(1);
          }}
          canManageCampuses={role === 'admin' && !branchLocked}
        />
      )}
      {error && <div className="notice notice-warning"><span>!</span>{error}</div>}

      {operationalAlerts.length > 0 && (
        <section
          className="content-card"
          aria-label="Nhắc việc và thông báo vận hành trong ngày của trường"
          style={{
            padding: '16px 20px',
            marginBottom: '18px',
            border: '1px solid #fde68a',
            background: 'linear-gradient(135deg, #fffbeb, #FFFDF6)'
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
                  background: al.severity === 'critical' ? '#fff1f2' : '#FFFDF6',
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

      {isSupervisor ? (
        <section
          className="content-card"
          aria-label="Lối tắt điều phối Tổng phụ trách"
          style={{ padding: '18px 22px', marginBottom: '18px' }}
        >
          <div style={{ marginBottom: 14 }}>
            <p className="card-kicker" style={{ marginBottom: 2, color: '#1B6B32', fontWeight: 800 }}>
              ĐIỀU PHỐI CHUYÊN MÔN &amp; NỀ NẾP {activeScopeLabel.toUpperCase()} · {tenant?.name || 'KINDEXA'}
            </p>
            <h2 style={{ margin: 0, fontSize: '18px', color: '#0f172a' }}>
              Lối tắt nhanh dành cho Tổng phụ trách
            </h2>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            {supervisorShortcuts.map((item) => (
              <article
                key={item.to}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '15px 16px',
                  border: `1.5px solid ${item.border}`,
                  borderRadius: 14,
                  background: item.bg
                }}
              >
                <div>
                  <strong style={{ display: 'block', fontSize: 15.5, color: '#0f172a', marginBottom: 3 }}>
                    {item.title}
                  </strong>
                  <p style={{ margin: 0, fontSize: 13.5, color: '#334155', lineHeight: 1.4 }}>
                    {item.desc}
                  </p>
                </div>
                <Link
                  to={item.to}
                  className={`button ${item.btnCls}`}
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  <Icon name={item.icon} size={16} />
                  {item.cta}
                </Link>
              </article>
            ))}
          </div>
        </section>
      ) : isTeacher ? (
        <section className="content-card" aria-label="Công việc lớp học hôm nay" style={{ padding: '14px 18px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '16px', color: '#0f172a' }}>Lối tắt Lớp học hôm nay</strong>
              <span style={{ fontSize: 12.5, padding: '2px 10px', borderRadius: 999, background: '#FAF3DF', border: '1px solid #DFD3B6', fontWeight: 700, color: '#334155' }}>
                {todayText}
              </span>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: '10px' }}>
            {[
              {
                title: isTenantModuleEnabled('pickups', tenant) ? '1. Điểm danh & Trả trẻ' : '1. Điểm danh Lớp',
                desc: 'Đón sáng, báo bếp & trả trẻ chiều',
                cta: 'Điểm danh →',
                btnCls: 'button-emerald',
                bg: '#ecfdf5',
                border: '#34d399',
                to: '/attendance',
                icon: 'attendance'
              },
              {
                title: '2. Sổ chăm sóc lớp',
                desc: 'Ăn, ngủ, sức khỏe & thông báo lớp',
                cta: 'Ghi Sổ →',
                btnCls: 'button-primary',
                bg: '#F2FCE2',
                border: '#82D62E',
                to: '/daily-care',
                icon: 'card'
              },
              {
                title: '3. Thực đơn & Dị ứng',
                desc: 'Món ăn ngày & khay dị ứng riêng',
                cta: 'Xem Thực đơn →',
                btnCls: 'button-amber',
                bg: '#fffbeb',
                border: '#fbbf24',
                to: '/nutrition',
                icon: 'utensils'
              },
              {
                title: '4. Tin nhắn Phụ huynh',
                desc: 'Trao đổi 1-1 với phụ huynh lớp',
                cta: 'Mở Tin nhắn →',
                btnCls: 'button-primary',
                bg: '#EFFBD9',
                border: '#76C945',
                to: '/messages',
                icon: 'chat'
              }
            ]
              .filter((item) => isRouteAllowedByTenant(item.to, tenant))
              .map((item) => (
                <article
                  key={item.title}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '12px 14px',
                    border: `1.5px solid ${item.border}`,
                    borderRadius: '13px',
                    background: item.bg
                  }}
                >
                  <div>
                    <strong style={{ display: 'block', fontSize: '15px', color: '#0f172a', marginBottom: 2 }}>
                      {item.title}
                    </strong>
                    <p style={{ margin: 0, fontSize: '12.8px', color: '#334155', lineHeight: 1.4 }}>
                      {item.desc}
                    </p>
                  </div>
                  <Link
                    to={item.to}
                    className={`button ${item.btnCls}`}
                    style={{ width: '100%', justifyContent: 'center', minHeight: 38 }}
                  >
                    <Icon name={item.icon} size={16} />
                    {item.cta}
                  </Link>
                </article>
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
                style={{ margin: 0, padding: '12px 14px', border: '1px solid #DFD3B6', borderRadius: '14px', background: '#FAF3DF' }}
              >
                <span className={`quick-icon ${item.tone}`}><Icon name={item.icon} /></span>
                <span>
                  <small style={{ fontWeight: 700, color: '#237B3D', textTransform: 'uppercase', fontSize: '11px' }}>{item.step}</small>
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
            <h2>{staffing.missingTeacherTotal ? `Thiếu ${staffing.missingTeacherTotal} giáo viên tại ${(staffing?.teacherShortages || []).length} lớp` : 'Các lớp đủ giáo viên theo định mức'}</h2>
            {staffing.uncoveredShifts > 0 && <p>Còn {staffing.uncoveredShifts} ca bếp/bảo vệ chưa có người trực hoặc người thay.</p>}
          </div>
          <div className="dashboard-staffing-list">
            {(staffing?.teacherShortages || []).map((item) => (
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
          {isSupervisor && Array.isArray(supervisorOverview?.classes) && supervisorOverview.classes.length > 0 ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lớp học</th>
                    <th>Có mặt / Sĩ số</th>
                    <th>Nghỉ phép / Không phép</th>
                    <th>Chưa điểm danh</th>
                  </tr>
                </thead>
                <tbody>
                  {supervisorOverview.classes.slice(0, 10).map((cls) => (
                    <tr key={cls.classroomId}>
                      <td>
                        <Link to={`/attendance/class/${cls.classroomId}`} style={{ fontWeight: 700, color: '#1B6B32', textDecoration: 'none' }}>
                          {cls.name}
                        </Link>
                      </td>
                      <td>
                        <strong>{cls.arrivedCount}</strong>/{cls.totalStudents} học sinh
                      </td>
                      <td>
                        {cls.absentPermissionCount || 0} phép · {cls.absentUnexcusedCount || 0} không phép
                      </td>
                      <td>{cls.unmarkedCount || 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : attendance.length ? (
            <>
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Học sinh</th><th>Trạng thái</th><th>Thời gian đến</th></tr></thead>
                  <tbody>
                    {attendance.map((item, index) => (
                      <tr key={item._id || index}>
                        <td><span className="student-avatar">{item.studentName?.charAt(0) || 'H'}</span>{item.studentName || 'Học sinh'}</td>
                        <td><span className={`status-badge ${item.status || 'present'}`}><i />{statusLabel[item.status] || 'Có mặt'}</span></td>
                        <td>{item.checkInTime ? new Date(item.checkInTime).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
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
            <EmptyStateCard
              icon="attendance"
              title="Chưa có dữ liệu điểm danh hôm nay"
              description="Bắt đầu điểm danh sáng để hệ thống tự động đồng bộ sĩ số và suất ăn sang Nhà Bếp."
              actions={<Link to="/attendance" className="button button-secondary">Chọn lớp điểm danh</Link>}
            />
          )}
        </article>

        <aside className="quick-panel">
          <p className="card-kicker">TIỆN ÍCH &amp; CHẾ ĐỘ CÁ NHÂN</p>
          <h2>{isTeacher || isSupervisor ? 'Công việc & Chế độ của tôi' : 'Công việc hôm nay'}</h2>
          {!isTeacher && !isSupervisor && isRouteAllowedByTenant('/attendance', tenant) && (
            <Link to="/attendance" className="quick-action">
              <span className="quick-icon blue"><Icon name="attendance" /></span>
              <span>
                <strong>{isTenantModuleEnabled('pickups', tenant) ? 'Điểm danh & Trả trẻ' : 'Điểm danh lớp học'}</strong>
                <small>{isTenantModuleEnabled('pickups', tenant) ? 'Ghi nhận có mặt sáng & trả trẻ chiều' : 'Ghi nhận trẻ đến lớp hằng ngày'}</small>
              </span>
              <Icon name="chevronRight" size={18} />
            </Link>
          )}
          {isSupervisor ? (
            <>
              {isRouteAllowedByTenant('/internal-notices', tenant) && (
                <Link to="/internal-notices" className="quick-action">
                  <span className="quick-icon orange"><Icon name="bell" /></span>
                  <span>
                    <strong style={{ fontSize: '15px', color: '#0f172a' }}>Thông báo nội bộ trường</strong>
                    <small style={{ fontSize: '13.5px', color: '#334155' }}>Phát và theo dõi thông báo chuyên môn, sự kiện</small>
                  </span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/students', tenant) && (
                <Link to="/students" className="quick-action">
                  <span className="quick-icon blue"><Icon name="students" /></span>
                  <span>
                    <strong style={{ fontSize: '15px', color: '#0f172a' }}>
                      {branchLocked ? 'Hồ sơ Học sinh phân hiệu' : 'Hồ sơ Học sinh toàn trường'}
                    </strong>
                    <small style={{ fontSize: '13.5px', color: '#334155' }}>Tra cứu danh sách học sinh và thông tin y tế</small>
                  </span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/facilities', tenant) && (
                <Link to="/facilities" className="quick-action">
                  <span className="quick-icon green"><Icon name="settings" /></span>
                  <span>
                    <strong style={{ fontSize: '15px', color: '#0f172a' }}>Đề xuất vật tư &amp; học cụ</strong>
                    <small style={{ fontSize: '13.5px', color: '#334155' }}>Xin cấp trang thiết bị sự kiện và khối lớp</small>
                  </span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/profile', tenant) && (
                <Link to="/profile" className="quick-action">
                  <span className="quick-icon violet"><Icon name="clock" /></span>
                  <span>
                    <strong style={{ fontSize: '15px', color: '#0f172a' }}>Chấm công &amp; Hồ sơ cá nhân</strong>
                    <small style={{ fontSize: '13.5px', color: '#334155' }}>Chấm công, nghỉ phép và phiếu lương cá nhân</small>
                  </span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
            </>
          ) : isTeacher ? (
            <>
              {isRouteAllowedByTenant('/attendance/leave-requests', tenant) && (
                <Link to="/attendance/leave-requests" className="quick-action">
                  <span className="quick-icon orange"><Icon name="attendance" /></span>
                  <span>
                    <strong style={{ fontSize: '15px', color: '#0f172a' }}>Đơn xin nghỉ của học sinh</strong>
                    <small style={{ fontSize: '13.5px', color: '#334155' }}>Xem các bé có đơn xin nghỉ phép hôm nay</small>
                  </span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/profile?tab=schedule', tenant) && (
                <Link to="/profile?tab=schedule" className="quick-action">
                  <span className="quick-icon blue"><Icon name="calendar" /></span>
                  <span>
                    <strong style={{ fontSize: '15px', color: '#0f172a' }}>Lịch phân công &amp; Dạy thay</strong>
                    <small style={{ fontSize: '13.5px', color: '#334155' }}>Kiểm tra ca đứng lớp trong Hồ sơ cá nhân</small>
                  </span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/facilities', tenant) && (
                <Link to="/facilities" className="quick-action">
                  <span className="quick-icon green"><Icon name="settings" /></span>
                  <span>
                    <strong style={{ fontSize: '15px', color: '#0f172a' }}>Đề xuất mua sắm lớp</strong>
                    <small style={{ fontSize: '13.5px', color: '#334155' }}>Xin cấp học cụ, đồ chơi, vật tư lớp</small>
                  </span>
                  <Icon name="chevronRight" size={18} />
                </Link>
              )}
              {isRouteAllowedByTenant('/profile?tab=leave', tenant) && (
                <Link to="/profile?tab=leave" className="quick-action">
                  <span className="quick-icon violet"><Icon name="clock" /></span>
                  <span>
                    <strong style={{ fontSize: '15px', color: '#0f172a' }}>Chấm công &amp; Nghỉ phép cá nhân</strong>
                    <small style={{ fontSize: '13.5px', color: '#334155' }}>Chấm công, gửi đơn nghỉ phép trong Hồ sơ cá nhân</small>
                  </span>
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
