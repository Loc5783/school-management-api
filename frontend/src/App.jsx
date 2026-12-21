import { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import AppShell, { PersistentAppShell } from './components/AppShell';
import Icon from './components/Icon';
import ModalInteractionGuard from './components/ModalInteractionGuard';
import ConfirmDialogHost from './components/ConfirmDialogHost';
import ToastHost from './components/ToastHost';
import FeedbackToastBridge from './components/FeedbackToastBridge';
import Login from './pages/Login';
import { getStoredSuperAdminUser, getStoredTenant, getStoredUser } from './utils/storage';
import {
  getEffectivePosition,
  getHomePathForUser,
  isGeneralSupervisorTeacher,
  isNonSecuritySupportStaff,
  isVicePrincipal
} from './utils/roleWorkspaceConfig';
import {
  MODULE_LABELS,
  MODULE_METADATA,
  isRouteAllowedByTenant,
  isTenantModuleEnabled
} from './utils/tenantModules';

// Tách gói tải theo tuyến đường (Route-level Code Splitting) giúp giảm ~75% dung lượng JS tải lần đầu
const AccountManagement = lazy(() => import('./pages/AccountManagement'));
const StaffOperationalWorkspace = lazy(() => import('./pages/StaffOperationalWorkspace'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const PrincipalOverview = lazy(() => import('./pages/PrincipalOverview'));
const AttendanceClassList = lazy(() => import('./pages/AttendanceClassList'));
const AttendanceDetail = lazy(() => import('./pages/AttendanceDetail'));
const AttendanceAbsenceReport = lazy(() => import('./pages/AttendanceAbsenceReport'));
const AttendanceLeaveManagement = lazy(() => import('./pages/AttendanceLeaveManagement'));
const CheckInStation = lazy(() => import('./pages/CheckInStation'));
const NutritionManagement = lazy(() => import('./pages/NutritionManagement'));
const ChefDashboard = lazy(() => import('./pages/ChefDashboard'));
const AccountantDashboard = lazy(() => import('./pages/AccountantDashboard'));
const AccountingExpenses = lazy(() => import('./pages/AccountingExpenses'));
const OperatingExpenses = lazy(() => import('./pages/OperatingExpenses'));
const AccountingCashbook = lazy(() => import('./modules/cashbook'));
const AccountingReport = lazy(() => import('./pages/AccountingReport'));
const StudentList = lazy(() => import('./pages/StudentList'));
const StudentDetail = lazy(() => import('./pages/StudentDetail'));
const StudentForm = lazy(() => import('./pages/StudentForm'));
const StudentProfileChangeRequests = lazy(() => import('./pages/StudentProfileChangeRequests'));
const ParentPortal = lazy(() => import('./pages/ParentPortal'));
const ParentSettings = lazy(() => import('./pages/ParentSettings'));
const ParentCare = lazy(() => import('./pages/ParentCare'));
const ParentFeedbackManagement = lazy(() => import('./pages/ParentFeedbackManagement'));
const Messages = lazy(() => import('./pages/Messages'));
const DailyCare = lazy(() => import('./pages/DailyCare'));
const ClassroomManagement = lazy(() => import('./pages/ClassroomManagement'));
const SchoolCampusManagement = lazy(() => import('./pages/SchoolCampusManagement'));
const SchoolDeviceSettings = lazy(() => import('./pages/SchoolDeviceSettings'));
const SchoolAuditJournal = lazy(() => import('./pages/SchoolAuditJournal'));
const MultiSchoolManagement = lazy(() => import('./pages/MultiSchoolManagement'));
const FinanceManagement = lazy(() => import('./pages/FinanceManagement'));
const EmployeeManagement = lazy(() => import('./pages/EmployeeManagement'));
const PayrollManagement = lazy(() => import('./pages/PayrollManagement'));
const MonthlyTimesheetPage = lazy(() =>
  import('./modules/timesheet').then((m) => ({ default: m.MonthlyTimesheetPage }))
);
const MyTimesheetPage = lazy(() =>
  import('./modules/timesheet').then((m) => ({ default: m.MyTimesheetPage }))
);
const PersonalProfile = lazy(() => import('./pages/PersonalProfile'));
const AssetManagement = lazy(() => import('./pages/AssetManagement'));
const Reports = lazy(() => import('./pages/Reports'));
const PickupManagement = lazy(() => import('./pages/PickupManagement'));
const GuardOperations = lazy(() => import('./pages/GuardOperations'));
const InternalNotices = lazy(() => import('./pages/InternalNotices'));

function useLiveTenant() {
  const [tenant, setTenant] = useState(() => getStoredTenant());
  useEffect(() => {
    const sync = () => setTenant(getStoredTenant());
    window.addEventListener('tenant-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('tenant-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return tenant;
}

/**
 * Xác định trang chủ chuẩn tương ứng với từng vai trò và các Add-on đang mở của trường.
 */
function getRoleHomePath(roleOrUser, tenantObj = getStoredTenant()) {
  if (roleOrUser && typeof roleOrUser === 'object') {
    return getHomePathForUser(roleOrUser, tenantObj);
  }
  const stored = getStoredUser();
  return getHomePathForUser(stored?.role === roleOrUser ? stored : { role: roleOrUser }, tenantObj);
}

function HomeRedirect() {
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  return <Navigate to={getRoleHomePath(getStoredUser())} replace />;
}

function RouteLoadingFallback() {
  return (
    <div className="inline-loader" style={{ padding: '48px 0' }}>
      <span className="loading-orb" style={{ marginRight: '8px' }} />
      Đang tải phân hệ...
    </div>
  );
}

/**
 * Cổng bảo vệ cấp Route theo gói Add-on của Trường (`tenant.enabledModules`).
 * Nếu người dùng gõ trực tiếp URL hoặc mở bookmark cũ của một Add-on chưa kích hoạt,
 * hiển thị thẻ thông báo tiếng Việt thân thiện thay vì bắn lỗi 403 hàng loạt hay gây lặp điều hướng.
 */
function ModuleGateRoute({ moduleKey, children }) {
  const location = useLocation();
  const tenant = useLiveTenant();
  const user = getStoredUser();

  const fullTarget = `${location.pathname}${location.search || ''}`;
  const allowedByModule = isTenantModuleEnabled(moduleKey, tenant);
  const allowedByTarget = isRouteAllowedByTenant(fullTarget, tenant);

  if (allowedByModule && allowedByTarget) {
    return children;
  }

  const primaryKey = Array.isArray(moduleKey)
    ? (moduleKey[0]?.anyOf?.[0] || moduleKey[0])
    : (moduleKey?.anyOf?.[0] || moduleKey);
  const meta = MODULE_METADATA[primaryKey] || {};
  const moduleTitle = MODULE_LABELS[primaryKey] || 'Phân hệ mở rộng';
  const safeHomePath = getHomePathForUser(user, tenant);

  return (
    <AppShell
      title="Phân hệ chưa kích hoạt cho trường"
      subtitle="Menu và chức năng được hiển thị tự động theo đúng các gói Add-on mà trường đã đăng ký."
    >
      <section
        className="content-card"
        role="region"
        aria-label="Thông báo phân hệ chưa kích hoạt"
        style={{
          maxWidth: 640,
          margin: '28px auto',
          padding: '32px 28px',
          textAlign: 'center',
          borderRadius: 18,
          border: '1px solid #CBE5AE',
          background: 'linear-gradient(180deg, #FFFDF7 0%, #FAF2DD 100%)'
        }}
      >
        <div
          style={{
            width: 56,
            height: 56,
            margin: '0 auto 14px',
            borderRadius: 16,
            background: '#F2FCE2',
            color: '#237B3D',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <Icon name="lock" size={24} />
        </div>
        <p className="card-kicker" style={{ color: '#237B3D', marginBottom: 6 }}>
          GÓI TÍNH NĂNG MỞ RỘNG (ADD-ON)
        </p>
        <h2 style={{ margin: '0 0 10px', fontSize: 20, color: '#0f172a' }}>
          {moduleTitle} hiện chưa bật tại {tenant?.name || 'trường của bạn'}
        </h2>
        <p style={{ margin: '0 auto 20px', maxWidth: 500, fontSize: 14, lineHeight: 1.6, color: '#475569' }}>
          {meta.description
            ? `${meta.description} Để sử dụng chức năng này, nhà trường vui lòng liên hệ Quản trị Hệ thống để kích hoạt gói Add-on tương ứng.`
            : 'Chức năng này chưa nằm trong gói phần mềm đang kích hoạt của trường. Vui lòng liên hệ Ban Giám hiệu hoặc Quản trị Hệ thống khi có nhu cầu mở rộng.'}
        </p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Link className="button button-primary" to={safeHomePath}>
            <Icon name="arrowLeft" size={16} /> Về trang làm việc chính
          </Link>
          {user?.role === 'admin' && (
            <Link className="button button-secondary" to="/campuses">
              Xem gói phần mềm của trường
            </Link>
          )}
        </div>
      </section>
    </AppShell>
  );
}

function ParentRoute({ children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  return user.role === 'parent' ? children : <Navigate to={getRoleHomePath(user)} replace />;
}

function SuperAdminRoute({ children }) {
  const superToken = localStorage.getItem('superadmin_token') || localStorage.getItem('token');
  const user = getStoredSuperAdminUser() || getStoredUser();
  if (!superToken) return <Navigate to="/login" replace />;
  if (user.role !== 'superadmin' && !localStorage.getItem('superadmin_token')) {
    return <Navigate to={getRoleHomePath(user)} replace />;
  }
  return children;
}

function DashboardRoute({ children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  if (['admin', 'principal', 'teacher'].includes(user.role)) {
    return children;
  }
  return <Navigate to={getRoleHomePath(user)} replace />;
}

function StudentManagementRoute({ children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  if (['admin', 'principal', 'teacher', 'hr'].includes(user.role)) {
    return children;
  }
  return <Navigate to={getRoleHomePath(user)} replace />;
}

function ChatRoute({ children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  return ['parent', 'teacher'].includes(user.role)
    ? children
    : <Navigate to={getRoleHomePath(user)} replace />;
}

function PickupRoute({ children }) {
  const user = getStoredUser();
  const location = useLocation();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  if (user.role === 'guard' && isNonSecuritySupportStaff(user)) {
    return <Navigate to={getRoleHomePath(user)} replace />;
  }
  if (user.role === 'teacher') {
    if (!isTenantModuleEnabled('pickups')) {
      return <Navigate to={getRoleHomePath(user)} replace />;
    }
    const searchParams = new URLSearchParams(location.search);
    const classroomId = searchParams.get('classroomId');
    if (classroomId) {
      searchParams.delete('classroomId');
      const search = searchParams.toString();
      return <Navigate to={`/attendance/class/${classroomId}${search ? `?${search}` : ''}`} replace />;
    }
    const search = searchParams.toString();
    return <Navigate to={`/attendance${search ? `?${search}` : ''}`} replace />;
  }
  return ['admin', 'parent', 'principal', 'guard'].includes(user.role)
    ? children
    : <Navigate to={getRoleHomePath(user)} replace />;
}

function SalariedStaffRoute({ children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  return ['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'].includes(user.role)
    ? children
    : <Navigate to={getRoleHomePath(user)} replace />;
}

function InternalAccountRoute({ children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  return ['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'].includes(user.role)
    ? children
    : <Navigate to={getRoleHomePath(user)} replace />;
}

function ClassroomRoute({ children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  return ['admin', 'principal'].includes(user.role) || isGeneralSupervisorTeacher(user)
    ? children
    : <Navigate to={getRoleHomePath(user)} replace />;
}

const isKitchenHelperStaff = (userOrAccount) =>
  Boolean(
    userOrAccount &&
      userOrAccount.role === 'chef' &&
      getEffectivePosition(userOrAccount) === 'kitchen_helper'
  );

function AssetAccessRoute({ children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  if (isKitchenHelperStaff(user)) {
    return <Navigate to={getRoleHomePath(user)} replace />;
  }
  return ['admin', 'principal', 'teacher', 'chef', 'accountant', 'hr'].includes(user.role)
    ? children
    : <Navigate to={getRoleHomePath(user)} replace />;
}

function RoleRoute({ roles, children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  return roles.includes(user.role) ? children : <Navigate to={getRoleHomePath(user)} replace />;
}

/**
 * Bảo vệ các phân hệ Tài chính, Sổ quỹ & Duyệt bảng lương tổng:
 * Chỉ Hiệu trưởng (`principal`), Kế toán (`accountant`), Quản trị trường (`admin`) hoặc HR (với `/payroll`) được truy cập;
 * Phó Hiệu trưởng (`vice_principal`) tập trung chuyên môn & bán trú nên được điều hướng về trang chính.
 */
function ExecutiveFinanceOrRoleRoute({ roles, children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  if (isVicePrincipal(user)) {
    return <Navigate to={getRoleHomePath(user)} replace />;
  }
  return roles.includes(user.role) ? children : <Navigate to={getRoleHomePath(user)} replace />;
}

function ProfileRequestsRoute({ children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  if (user.role === 'admin') return <Navigate to="/accounts?tab=profile-requests" replace />;
  if (user.role === 'principal') return children;
  return <Navigate to={getRoleHomePath(user)} replace />;
}

function GuardAccessRoute({ children }) {
  const user = getStoredUser();
  if (!localStorage.getItem('token')) return <Navigate to="/login" replace />;
  return ['admin', 'guard', 'principal'].includes(user.role) || isGeneralSupervisorTeacher(user)
    ? children
    : <Navigate to={getRoleHomePath(user)} replace />;
}

/**
 * Ngăn nhân viên Y tế / Lao công / Kỹ thuật / Tài xế (cùng dùng nhóm role `guard` cho chấm công)
 * bị mở nhầm vào màn hình Trực cổng QR của Bảo vệ: tự động chuyển sang Không gian Nhân viên riêng.
 */
function GuardWorkspaceGate({ children }) {
  const user = getStoredUser();
  if (isNonSecuritySupportStaff(user)) {
    return <Navigate to="/staff-workspace" replace />;
  }
  return children;
}

function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Navigate to="/login" replace />} />
          <Route path="/multi-school" element={<SuperAdminRoute><MultiSchoolManagement /></SuperAdminRoute>} />
          <Route element={<PersistentAppShell />}>
            {/* 1. Chức năng Hệ thống Trường, Phân hiệu, Tài khoản, Thiết bị & Nhật ký */}
            <Route path="/parent-accounts" element={<RoleRoute roles={['admin']}><Navigate to="/accounts?tab=parents" replace /></RoleRoute>} />
            <Route path="/accounts" element={<RoleRoute roles={['admin', 'hr']}><ModuleGateRoute moduleKey="accounts"><AccountManagement /></ModuleGateRoute></RoleRoute>} />
            <Route path="/campuses" element={<ExecutiveFinanceOrRoleRoute roles={['admin', 'principal']}><SchoolCampusManagement /></ExecutiveFinanceOrRoleRoute>} />
            <Route path="/classrooms" element={<ClassroomRoute><ModuleGateRoute moduleKey="classrooms"><ClassroomManagement /></ModuleGateRoute></ClassroomRoute>} />
            <Route path="/devices" element={<RoleRoute roles={['admin', 'principal', 'hr']}><ModuleGateRoute moduleKey="timekeeping"><SchoolDeviceSettings /></ModuleGateRoute></RoleRoute>} />
            <Route path="/audit-logs" element={<RoleRoute roles={['admin', 'principal']}><SchoolAuditJournal /></RoleRoute>} />
            <Route path="/audit" element={<Navigate to="/audit-logs" replace />} />

            {/* 2. Điều hành Ban Giám đốc / Hiệu trưởng & Tổng quan Giáo viên */}
            <Route path="/principal" element={<RoleRoute roles={['admin', 'principal']}><ModuleGateRoute moduleKey="reports"><PrincipalOverview /></ModuleGateRoute></RoleRoute>} />
            <Route path="/dashboard" element={<DashboardRoute><ModuleGateRoute moduleKey="reports"><Dashboard /></ModuleGateRoute></DashboardRoute>} />

            {/* 3. Học sinh, Điểm danh & Sổ chăm sóc */}
            <Route path="/attendance" element={<RoleRoute roles={['admin', 'principal', 'teacher']}><ModuleGateRoute moduleKey="attendance"><AttendanceClassList /></ModuleGateRoute></RoleRoute>} />
            <Route path="/attendance/class/:classroomId" element={<RoleRoute roles={['admin', 'principal', 'teacher']}><ModuleGateRoute moduleKey="attendance"><AttendanceDetail /></ModuleGateRoute></RoleRoute>} />
            <Route path="/attendance/reports" element={<RoleRoute roles={['admin', 'principal', 'teacher']}><ModuleGateRoute moduleKey="attendance"><AttendanceAbsenceReport /></ModuleGateRoute></RoleRoute>} />
            <Route path="/attendance/absence-report" element={<RoleRoute roles={['admin', 'principal', 'teacher']}><ModuleGateRoute moduleKey="attendance"><AttendanceAbsenceReport /></ModuleGateRoute></RoleRoute>} />
            <Route path="/attendance/leave-requests" element={<RoleRoute roles={['admin', 'principal', 'teacher']}><ModuleGateRoute moduleKey="attendance"><AttendanceLeaveManagement /></ModuleGateRoute></RoleRoute>} />
            <Route path="/attendance/leaves" element={<Navigate to="/attendance/leave-requests" replace />} />
            <Route path="/daily-care" element={<RoleRoute roles={['admin', 'principal', 'teacher']}><ModuleGateRoute moduleKey="daily_care"><DailyCare /></ModuleGateRoute></RoleRoute>} />
            <Route path="/students" element={<StudentManagementRoute><ModuleGateRoute moduleKey="students"><StudentList /></ModuleGateRoute></StudentManagementRoute>} />
            <Route path="/students/new" element={<RoleRoute roles={['admin', 'principal', 'teacher', 'hr']}><ModuleGateRoute moduleKey="students"><StudentForm /></ModuleGateRoute></RoleRoute>} />
            <Route path="/students/:id" element={<RoleRoute roles={['admin', 'principal', 'teacher', 'hr']}><ModuleGateRoute moduleKey="students"><StudentDetail /></ModuleGateRoute></RoleRoute>} />
            <Route path="/students/:id/edit" element={<RoleRoute roles={['admin', 'principal', 'teacher', 'hr']}><ModuleGateRoute moduleKey="students"><StudentForm /></ModuleGateRoute></RoleRoute>} />
            <Route path="/student-profile-change-requests" element={<ProfileRequestsRoute><ModuleGateRoute moduleKey="students"><StudentProfileChangeRequests /></ModuleGateRoute></ProfileRequestsRoute>} />
            <Route path="/parent-feedback" element={<RoleRoute roles={['admin', 'principal']}><ModuleGateRoute moduleKey="feedback"><ParentFeedbackManagement /></ModuleGateRoute></RoleRoute>} />

            {/* 4. Bếp ăn Bán trú, Cơ sở vật chất & An ninh Cổng */}
            <Route path="/kitchen" element={<RoleRoute roles={['admin', 'chef', 'principal']}><ModuleGateRoute moduleKey="nutrition"><ChefDashboard /></ModuleGateRoute></RoleRoute>} />
            <Route path="/nutrition" element={<RoleRoute roles={['admin', 'principal', 'chef', 'teacher', 'accountant', 'parent']}><ModuleGateRoute moduleKey="nutrition"><NutritionManagement /></ModuleGateRoute></RoleRoute>} />
            <Route path="/facilities" element={<AssetAccessRoute><ModuleGateRoute moduleKey="procurement"><AssetManagement /></ModuleGateRoute></AssetAccessRoute>} />
            <Route path="/assets" element={<Navigate to="/facilities" replace />} />
            <Route path="/pickups" element={<PickupRoute><ModuleGateRoute moduleKey="pickups"><PickupManagement /></ModuleGateRoute></PickupRoute>} />
            <Route
              path="/guard"
              element={
                <GuardAccessRoute>
                  <GuardWorkspaceGate>
                    <ModuleGateRoute moduleKey="guard">
                      <GuardOperations />
                    </ModuleGateRoute>
                  </GuardWorkspaceGate>
                </GuardAccessRoute>
              }
            />
            <Route path="/staff-workspace" element={<SalariedStaffRoute><StaffOperationalWorkspace /></SalariedStaffRoute>} />

            {/* 5. Tài chính Học phí & Kế toán (Ẩn đối với Phó Hiệu trưởng) */}
            <Route path="/accounting" element={<RoleRoute roles={['admin', 'accountant']}><ModuleGateRoute moduleKey="finance"><AccountantDashboard /></ModuleGateRoute></RoleRoute>} />
            <Route path="/accounting/expenses" element={<ExecutiveFinanceOrRoleRoute roles={['admin', 'principal', 'accountant']}><ModuleGateRoute moduleKey="finance"><AccountingExpenses /></ModuleGateRoute></ExecutiveFinanceOrRoleRoute>} />
            <Route path="/accounting/operating-expenses" element={<ExecutiveFinanceOrRoleRoute roles={['admin', 'principal', 'accountant']}><ModuleGateRoute moduleKey="finance"><OperatingExpenses /></ModuleGateRoute></ExecutiveFinanceOrRoleRoute>} />
            <Route path="/accounting/cashbook" element={<ExecutiveFinanceOrRoleRoute roles={['admin', 'principal', 'accountant']}><ModuleGateRoute moduleKey="finance"><AccountingCashbook /></ModuleGateRoute></ExecutiveFinanceOrRoleRoute>} />
            <Route path="/accounting/report" element={<ExecutiveFinanceOrRoleRoute roles={['admin', 'principal', 'accountant']}><ModuleGateRoute moduleKey="finance"><AccountingReport /></ModuleGateRoute></ExecutiveFinanceOrRoleRoute>} />
            <Route path="/accounting/reports" element={<ExecutiveFinanceOrRoleRoute roles={['admin', 'principal', 'accountant']}><ModuleGateRoute moduleKey="finance"><AccountingReport /></ModuleGateRoute></ExecutiveFinanceOrRoleRoute>} />
            <Route path="/finance" element={<ExecutiveFinanceOrRoleRoute roles={['admin', 'principal', 'accountant']}><ModuleGateRoute moduleKey="finance"><FinanceManagement /></ModuleGateRoute></ExecutiveFinanceOrRoleRoute>} />
            <Route path="/reports" element={<ExecutiveFinanceOrRoleRoute roles={['admin', 'principal', 'accountant']}><ModuleGateRoute moduleKey="reports"><Reports /></ModuleGateRoute></ExecutiveFinanceOrRoleRoute>} />

            {/* 6. Nhân sự, Chấm công & Tiền lương (Tách bạch: HR quản lý Hồ sơ & Bảng chấm công; Kế toán tính & chi trả Bảng lương) */}
            <Route path="/hr" element={<RoleRoute roles={['admin', 'principal', 'hr']}><ModuleGateRoute moduleKey="hr"><EmployeeManagement /></ModuleGateRoute></RoleRoute>} />
            <Route path="/employees" element={<RoleRoute roles={['admin', 'principal', 'hr']}><ModuleGateRoute moduleKey="hr"><EmployeeManagement /></ModuleGateRoute></RoleRoute>} />
            <Route path="/timesheet" element={<RoleRoute roles={['admin', 'principal', 'hr', 'accountant']}><ModuleGateRoute moduleKey={{ anyOf: ['hr', 'timekeeping'] }}><MonthlyTimesheetPage /></ModuleGateRoute></RoleRoute>} />
            <Route path="/my-timesheet" element={<RoleRoute roles={['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr']}><ModuleGateRoute moduleKey={{ anyOf: ['hr', 'timekeeping'] }}><MyTimesheetPage /></ModuleGateRoute></RoleRoute>} />
            <Route path="/payroll" element={<ExecutiveFinanceOrRoleRoute roles={['admin', 'principal', 'accountant']}><ModuleGateRoute moduleKey={{ anyOf: ['hr', 'finance'] }}><PayrollManagement /></ModuleGateRoute></ExecutiveFinanceOrRoleRoute>} />
            <Route path="/timekeeping-management" element={<Navigate to="/hr?tab=timekeeping" replace />} />
            <Route path="/smart-attendance" element={<Navigate to="/timekeeping?tab=kiosk" replace />} />
            <Route path="/timekeeping" element={<SalariedStaffRoute><ModuleGateRoute moduleKey="timekeeping"><CheckInStation /></ModuleGateRoute></SalariedStaffRoute>} />
            <Route path="/my-leave-requests" element={<SalariedStaffRoute><ModuleGateRoute moduleKey="hr"><Navigate to="/profile?tab=leave" replace /></ModuleGateRoute></SalariedStaffRoute>} />
            <Route path="/my-payroll" element={<InternalAccountRoute><Navigate to="/profile?tab=payroll" replace /></InternalAccountRoute>} />
            <Route path="/my-staffing" element={<SalariedStaffRoute><ModuleGateRoute moduleKey="hr"><Navigate to="/profile?tab=schedule" replace /></ModuleGateRoute></SalariedStaffRoute>} />

            {/* 7. Thông báo nội bộ, Hồ sơ cá nhân & Cài đặt tài khoản */}
            <Route path="/internal-notices" element={<InternalAccountRoute><ModuleGateRoute moduleKey="notifications"><InternalNotices /></ModuleGateRoute></InternalAccountRoute>} />
            <Route path="/notices" element={<InternalAccountRoute><ModuleGateRoute moduleKey="notifications"><InternalNotices /></ModuleGateRoute></InternalAccountRoute>} />
            <Route path="/profile" element={<InternalAccountRoute><PersonalProfile /></InternalAccountRoute>} />
            <Route path="/staff-settings" element={<InternalAccountRoute><Navigate to="/profile?tab=security" replace /></InternalAccountRoute>} />
            <Route path="/my-handovers" element={<HomeRedirect />} />
            <Route path="/my-requests" element={<HomeRedirect />} />
            <Route path="/professional-reviews" element={<HomeRedirect />} />

            {/* 8. Cổng thông tin Phụ huynh & Tin nhắn */}
            <Route path="/parent-dashboard" element={<ParentRoute><ParentPortal /></ParentRoute>} />
            <Route path="/parent-portal" element={<ParentRoute><ParentPortal /></ParentRoute>} />
            <Route path="/parent-settings" element={<ParentRoute><ParentSettings /></ParentRoute>} />
            <Route path="/parent-care" element={<ParentRoute><ModuleGateRoute moduleKey="daily_care"><ParentCare /></ModuleGateRoute></ParentRoute>} />
            <Route path="/messages" element={<ChatRoute><ModuleGateRoute moduleKey="chat"><Messages /></ModuleGateRoute></ChatRoute>} />
          </Route>
          <Route path="*" element={<HomeRedirect />} />
        </Routes>
      </Suspense>
      <ModalInteractionGuard />
      <ConfirmDialogHost />
      {/* NOTE: Toast góc dưới bên phải + cầu nối tự chuyển banner lỗi/thành công thành toast. */}
      <ToastHost />
      <FeedbackToastBridge />
    </BrowserRouter>
  );
}

export default App;
