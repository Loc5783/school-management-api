import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon';
import { HoaNangBrandMark } from './KindexaBrandAssets';
import RoleFeatureGuideModal from './RoleFeatureGuideModal';
import LegalComplianceModal from './LegalComplianceModal';
import FirstLoginPasswordModal from './auth/FirstLoginPasswordModal';
import TwoFactorRecommendationBanner from './auth/TwoFactorRecommendationBanner';
import AppErrorBoundary from './ErrorBoundary';
import api from '../api/axiosConfig';
import { getUnreadChat } from '../api/chat';
import { getPublicSystemMeta } from '../api/multiSchool';
import { getNotificationsDeduped, invalidateNotificationsDedupCache } from '../api/notifications';
import { playGentleAttendanceChime } from '../utils/vietnameseHardwareTranslator';
import {
  getEffectivePosition,
  getHomePathForUser,
  getUserRoleBadgeLabel,
  isBranchLockedUser,
  isGeneralSupervisorTeacher,
  isNonSecuritySupportStaff,
  isVicePrincipal
} from '../utils/roleWorkspaceConfig';
import { isRouteAllowedByTenant, isTenantModuleEnabled } from '../utils/tenantModules';

const isNavAllowedByTenantModules = (targetTo, tenantObj) => isRouteAllowedByTenant(targetTo, tenantObj);

// Context truyền các khe cắm (Portal Slots) của Topbar từ PersistentAppShell xuống từng trang,
// giúp giữ nguyên Sidebar & Topbar xuyên suốt quá trình chuyển trang mà không bị remount hay nhấp nháy.
const AppShellSlotContext = createContext(null);

const readStoredJson = (key) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const allNavItems = [
  { to: '/dashboard', label: 'Tổng quan', icon: 'grid', roles: ['admin', 'principal', 'teacher'], theme: 'system' },
  { to: '/principal', label: 'Sổ điều hành', icon: 'chart', roles: ['admin', 'principal'], theme: 'system' },
  { to: '/campuses', label: 'Cài đặt Vận hành Nhà trường', icon: 'settings', roles: ['admin', 'principal'], theme: 'system' },
  { to: '/accounts', label: 'Tài khoản & vai trò', icon: 'shield', roles: ['admin', 'hr'], theme: 'hr' },
  { to: '/students', label: 'Học sinh', icon: 'students', roles: ['admin', 'principal', 'teacher', 'hr'], theme: 'student' },
  { to: '/classrooms', label: 'Lớp học', icon: 'classes', roles: ['admin', 'principal'], theme: 'student' },
  { to: '/attendance', label: 'Điểm danh', icon: 'attendance', roles: ['admin', 'teacher'], theme: 'student' },
  { to: '/attendance/reports', label: 'Báo cáo điểm danh', icon: 'attendance', roles: ['principal'], theme: 'student' },
  { to: '/timekeeping', label: 'Trạm Check-in Mã & Thẻ từ', icon: 'card', roles: ['admin', 'principal', 'guard', 'hr'], theme: 'hr' },
  { to: '/timesheet', label: 'Bảng chấm công tháng', icon: 'clock', roles: ['admin', 'principal', 'hr', 'accountant'], theme: 'hr' },
  { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'clock', roles: ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'], theme: 'hr' },
  { to: '/hr', label: 'Nhân sự', icon: 'users', roles: ['admin', 'principal', 'hr'], theme: 'hr' },
  { to: '/payroll', label: 'Lương & Chi trả', icon: 'money', roles: ['admin', 'principal', 'accountant'], theme: 'hr' },
  { to: '/finance', label: 'Tài chính', icon: 'money', roles: ['admin', 'principal', 'accountant'], theme: 'finance' },
  { to: '/accounting', label: 'Tổng quan kế toán', icon: 'grid', roles: ['accountant'], theme: 'system' },
  { to: '/accounting/expenses', label: 'Sổ chi mua sắm', icon: 'money', roles: ['accountant', 'admin'], theme: 'finance' },
  { to: '/accounting/operating-expenses', label: 'Chi vận hành', icon: 'money', roles: ['admin', 'principal', 'accountant'], theme: 'finance' },
  { to: '/accounting/cashbook', label: 'Đối soát thu – chi', icon: 'chart', roles: ['accountant', 'admin', 'principal'], theme: 'finance' },
  { to: '/accounting/report', label: 'Báo cáo kế toán', icon: 'chart', roles: ['accountant', 'admin', 'principal'], theme: 'finance' },
  { to: '/kitchen', label: 'Bếp hôm nay', icon: 'grid', roles: ['chef', 'admin'], theme: 'ops' },
  { to: '/nutrition', label: 'Bếp ăn & Bán trú', icon: 'utensils', roles: ['admin', 'principal', 'chef', 'teacher'], theme: 'ops' },
  { to: '/guard', label: 'Tổng quan trực cổng', icon: 'grid', roles: ['guard', 'admin', 'principal'], theme: 'ops' },
  { to: '/pickups', label: 'Đón trẻ', icon: 'users', roles: ['parent', 'admin', 'principal'], theme: 'student' },
  { to: '/facilities', label: 'Đề xuất mua sắm', icon: 'settings', roles: ['teacher', 'accountant'], theme: 'ops' },
  { to: '/facilities', label: 'Cơ sở vật chất', icon: 'settings', roles: ['admin', 'principal'], theme: 'ops' },
  { to: '/reports', label: 'Báo cáo', icon: 'chart', roles: ['admin', 'principal', 'accountant'], theme: 'system' },
  { to: '/internal-notices', label: 'Thông báo nội bộ', icon: 'calendar', roles: ['admin', 'principal', 'hr', 'teacher', 'accountant', 'chef', 'guard'], theme: 'hr' },
  { to: '/student-profile-change-requests', label: 'Duyệt cập nhật hồ sơ', icon: 'card', roles: ['principal'], theme: 'student' },
  { to: '/parent-feedback', label: 'Phản hồi phụ huynh', icon: 'chat', roles: ['principal'], theme: 'student' },
  { to: '/parent-dashboard', label: 'Tổng quan', icon: 'grid', roles: ['parent'], theme: 'system' },
  { to: '/parent-portal', label: 'Thông tin của con', icon: 'students', roles: ['parent'], theme: 'student' },
  { to: '/parent-care', label: 'Sổ chăm sóc của con', icon: 'attendance', roles: ['parent'], theme: 'student' },
  { to: '/parent-settings', label: 'Góp ý & Bảo mật TK', icon: 'settings', roles: ['parent'], theme: 'personal' },
  { to: '/messages', label: 'Tin nhắn', icon: 'chat', roles: ['parent', 'teacher'], theme: 'student' },
  { to: '/daily-care', label: 'Sổ chăm sóc lớp', icon: 'attendance', roles: ['teacher'], theme: 'student' },
];

const ADMIN_SIDEBAR_STORAGE_KEY = 'admin_sidebar_open_groups';

/**
 * Bảng phân chia nhóm Menu theo đúng chức trách của từng Vai trò (8 vai trò trong trường):
 * 1. `admin` (Quản trị Hệ thống Trường & Phân hiệu): Chỉ quản lý cấu hình hệ thống của trường/phân hiệu,
 *    khung lớp học, cấp tài khoản cho các vai trò nội bộ, kết nối thiết bị chấm công/Webhook & nhật ký hệ thống.
 * 2. `principal` (Ban Giám đốc / Hiệu trưởng): Điều hành toàn diện học sinh, giáo viên, tài chính, bếp ăn, tài sản & phê duyệt.
 * 3. `teacher` (Giáo viên đứng lớp): Quản lý lớp được phân công, điểm danh, sổ chăm sóc, tin nhắn phụ huynh.
 * 4. `chef` (Đầu bếp / Dinh dưỡng): Suất nấu hôm nay, thực đơn tuần, kho thực phẩm, lưu mẫu 24h & đề xuất mua sắm bếp.
 * 5. `accountant` (Kế toán): Học phí, công nợ, hoàn phí, đối soát lương, chi vận hành, sổ quỹ & báo cáo kế toán.
 * 6. `hr` (Nhân sự): Hồ sơ nhân sự, cấp tài khoản nhân viên, phân công ca/lớp, bảng công, lập lương & điều chuyển HS.
 * 7. `guard` (Bảo vệ): Ca trực cổng, quét QR đón trẻ, khách ra vào, giao nhận hàng hóa, sự cố & khẩn cấp.
 * 8. `parent` (Phụ huynh): Theo dõi con, sổ chăm sóc, đăng ký người đón QR, học phí, đơn xin nghỉ & nhắn tin giáo viên.
 */
const adminNavSections = [
  {
    id: 'admin-campus-system',
    label: 'KHUNG TRƯỜNG & CƠ SỞ',
    icon: 'settings',
    theme: 'system',
    items: [
      { to: '/campuses', label: 'Quản lý Cơ sở Nhà trường', icon: 'settings' },
      { to: '/classrooms', label: 'Quản lý Khung Lớp học', icon: 'grid' },
      { to: '/students', label: 'Hồ sơ Học sinh Toàn trường', icon: 'students' },
      { to: '/facilities', label: 'Cơ sở Vật chất & Tài sản', icon: 'clipboardCheck' },
    ],
  },
  {
    id: 'admin-accounts-rbac',
    label: 'TÀI KHOẢN & NHÂN SỰ',
    icon: 'shield',
    theme: 'hr',
    items: [
      { to: '/accounts', label: 'Cấp Tài khoản & Phiếu bàn giao', icon: 'shield' },
      { to: '/hr', label: 'Hồ sơ Nhân sự & Phân ca', icon: 'users' },
    ],
  },
  {
    id: 'admin-devices-logs',
    label: 'THIẾT BỊ & NHẬT KÝ HỆ THỐNG',
    icon: 'clock',
    theme: 'ops',
    items: [
      { to: '/devices', label: 'Máy chấm công & Cầu nối nội bộ', icon: 'clock' },
      { to: '/timekeeping', label: 'Trạm Check-in Mã & Thẻ từ', icon: 'card' },
      { to: '/audit-logs', label: 'Nhật ký Hoạt động Nhà trường', icon: 'fileText' },
    ],
  },
  {
    id: 'admin-security',
    label: 'TRUYỀN THÔNG NỘI BỘ',
    icon: 'bell',
    theme: 'personal',
    items: [
      { to: '/internal-notices', label: 'Thông báo Nội bộ Trường', icon: 'bell' },
    ],
  },
];

const PRINCIPAL_SIDEBAR_STORAGE_KEY = 'principal_sidebar_open_groups_v2';
const VICE_PRINCIPAL_SIDEBAR_STORAGE_KEY = 'vice_principal_sidebar_open_groups_v2';

/**
 * Menu tinh gọn 8 mục cốt lõi dành riêng cho HIỆU TRƯỞNG:
 * Gộp các trang trùng nhau về một trung tâm Báo cáo Toàn trường duy nhất,
 * tập trung vào Báo cáo (Thu-Chi-Công nợ, Sĩ số, Quỹ lương) và Phê duyệt chốt cuối.
 */
const principalNavSections = [
  {
    id: 'principal-reports',
    label: 'BÁO CÁO TOÀN TRƯỜNG',
    icon: 'chart',
    theme: 'system',
    items: [
      { to: '/principal', label: 'Báo cáo & Tổng quan Trường', icon: 'chart' },
      { to: '/reports', label: 'Kho Báo cáo Định kỳ', icon: 'fileText' },
      { to: '/audit-logs', label: 'Nhật ký Kiểm toán Trường', icon: 'shield' },
    ],
  },
  {
    id: 'principal-approvals',
    label: 'PHÊ DUYỆT TÀI CHÍNH & MUA SẮM',
    icon: 'money',
    theme: 'finance',
    items: [
      { to: '/finance', label: 'Học phí, Công nợ & Hoàn phí', icon: 'money' },
      { to: '/payroll?tab=approvals', label: 'Duyệt Bảng lương tháng', icon: 'check' },
      { to: '/accounting/operating-expenses', label: 'Duyệt Chi vận hành', icon: 'card' },
      { to: '/accounting/cashbook', label: 'Đối soát Sổ quỹ thu – chi', icon: 'chart' },
      { to: '/facilities', label: 'Tài sản & Duyệt mua sắm', icon: 'settings' },
      { to: '/accounting/report', label: 'Báo cáo & Khóa sổ Kế toán', icon: 'chart' },
    ],
  },
  {
    id: 'principal-school-lookup',
    label: 'LỚP HỌC, BÁN TRÚ & AN NINH',
    icon: 'students',
    theme: 'student',
    items: [
      { to: '/classrooms', label: 'Quản lý Khung Lớp học', icon: 'classes' },
      { to: '/students', label: 'Hồ sơ Học sinh Toàn trường', icon: 'students' },
      { to: '/student-profile-change-requests', label: 'Duyệt sửa hồ sơ HS', icon: 'card' },
      { to: '/attendance', label: 'Điểm danh & Đơn xin nghỉ HS', icon: 'attendance' },
      { to: '/daily-care', label: 'Sổ chăm sóc các lớp', icon: 'heart' },
      { to: '/pickups', label: 'Giám sát Đón trả trẻ', icon: 'users' },
      { to: '/hr', label: 'Nhân sự, Chấm công & Nghỉ phép', icon: 'users' },
      { to: '/timesheet', label: 'Bảng chấm công toàn trường', icon: 'clock' },
      { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'calendar' },
      { to: '/nutrition', label: 'Bếp ăn Bán trú & Thực đơn', icon: 'utensils' },
      { to: '/guard', label: 'An ninh & Sự cố cổng', icon: 'shield' },
      { to: '/internal-notices', label: 'Thông báo Nội bộ Trường', icon: 'bell' },
      { to: '/parent-feedback', label: 'Góp ý từ Phụ huynh', icon: 'chat' },
    ],
  },
];

/**
 * Menu tinh gọn theo đúng chức trách PHÓ HIỆU TRƯỞNG (Chuyên môn & Bán trú):
 * Sát sao điểm danh lớp, sổ chăm sóc bé, thực đơn – suất ăn – lưu mẫu 24h, đề xuất vật tư lớp, duyệt nghỉ phép GV & phụ huynh;
 * ẩn hoàn toàn Sổ quỹ thu-chi, Đơn đặt hàng tài chính và Duyệt bảng lương tổng của Hiệu trưởng.
 */
const vicePrincipalNavSections = [
  {
    id: 'vp-academic-ops',
    label: 'CHUYÊN MÔN & LỚP HỌC',
    icon: 'classes',
    theme: 'system',
    items: [
      { to: '/principal', label: 'Điều hành Lớp & Bán trú', icon: 'grid' },
      { to: '/attendance', label: 'Điểm danh các lớp hôm nay', icon: 'attendance' },
      { to: '/daily-care', label: 'Sổ chăm sóc các lớp', icon: 'heart' },
      { to: '/classrooms', label: 'Quản lý Khung Lớp & Giáo viên', icon: 'classes' },
    ],
  },
  {
    id: 'vp-students-parents',
    label: 'HỌC SINH & PHỤ HUYNH',
    icon: 'students',
    theme: 'student',
    items: [
      { to: '/students', label: 'Hồ sơ Học sinh & Y tế', icon: 'students' },
      { to: '/student-profile-change-requests', label: 'Duyệt sửa hồ sơ HS', icon: 'card' },
      { to: '/pickups', label: 'Giám sát Đón trả trẻ', icon: 'users' },
      { to: '/parent-feedback', label: 'Góp ý từ Phụ huynh', icon: 'chat' },
    ],
  },
  {
    id: 'vp-boarding-staff',
    label: 'BÁN TRÚ, AN NINH & VẬT TƯ',
    icon: 'utensils',
    theme: 'ops',
    items: [
      { to: '/nutrition', label: 'Thực đơn, Suất ăn & Lưu mẫu', icon: 'utensils' },
      { to: '/guard', label: 'An ninh & Sự cố cổng', icon: 'shield' },
      { to: '/facilities', label: 'Đề xuất & Vật tư lớp', icon: 'settings' },
      { to: '/hr?tab=leave', label: 'Duyệt Nghỉ phép Giáo viên', icon: 'calendar' },
      { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'clock' },
      { to: '/internal-notices', label: 'Thông báo Nội bộ Trường', icon: 'bell' },
    ],
  },
];

const TEACHER_SIDEBAR_STORAGE_KEY = 'teacher_sidebar_open_groups';

const teacherNavSections = [
  {
    id: 'teacher-overview',
    label: 'TỔNG QUAN',
    icon: 'grid',
    theme: 'system',
    items: [
      { to: '/dashboard', label: 'Tổng quan lớp học', icon: 'grid' },
    ],
  },
  {
    id: 'teacher-classroom-care',
    label: 'HỌC SINH & LỚP HỌC',
    icon: 'classes',
    theme: 'student',
    items: [
      { to: '/students', label: 'Học sinh lớp tôi', icon: 'students' },
      { to: '/attendance', label: 'Điểm danh & Trả trẻ', icon: 'attendance' },
      { to: '/daily-care', label: 'Sổ chăm sóc lớp', icon: 'attendance' },
      { to: '/messages', label: 'Tin nhắn phụ huynh', icon: 'chat' },
      { to: '/nutrition', label: 'Thực đơn & Dị ứng lớp', icon: 'utensils' },
    ],
  },
  {
    id: 'teacher-work',
    label: 'CÔNG VIỆC GIÁO VIÊN',
    icon: 'calendar',
    theme: 'hr',
    items: [
      { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'clock' },
      { to: '/internal-notices', label: 'Thông báo nội bộ', icon: 'bell' },
      { to: '/facilities', label: 'Đề xuất mua sắm lớp', icon: 'settings' },
    ],
  },
];

const CHEF_SIDEBAR_STORAGE_KEY = 'chef_sidebar_open_groups';

const chefNavSections = [
  {
    id: 'chef-kitchen-ops',
    label: 'VẬN HÀNH BẾP BÁN TRÚ',
    icon: 'utensils',
    theme: 'ops',
    items: [
      { to: '/kitchen', label: 'Bếp hôm nay (Suất nấu)', icon: 'grid' },
      { to: '/nutrition', label: 'Thực đơn, Kho & Lưu mẫu 24h', icon: 'utensils' },
      { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'clock' },
      { to: '/facilities', label: 'Đề xuất Mua sắm Bếp', icon: 'settings' },
      { to: '/internal-notices', label: 'Thông báo nội bộ', icon: 'bell' },
    ],
  },
];

const HR_SIDEBAR_STORAGE_KEY = 'hr_sidebar_open_groups';

const hrNavSections = [
  {
    id: 'hr-core',
    label: 'NHÂN SỰ & CHẤM CÔNG',
    icon: 'users',
    theme: 'hr',
    items: [
      { to: '/hr', label: 'Hồ sơ, Phân ca & Nghỉ phép', icon: 'users' },
      { to: '/timesheet', label: 'Bảng chấm công tháng', icon: 'clock' },
      { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'calendar' },
      { to: '/timekeeping', label: 'Trạm Check-in Mã & Thẻ từ', icon: 'card' },
      { to: '/devices', label: 'Máy chấm công & Cầu nối', icon: 'clock' },
      { to: '/accounts', label: 'Cấp Tài khoản & Bàn giao', icon: 'shield' },
    ],
  },
  {
    id: 'hr-coordination',
    label: 'ĐIỀU PHỐI & TRUYỀN THÔNG',
    icon: 'students',
    theme: 'student',
    items: [
      { to: '/students', label: 'Tra cứu & Điều chuyển HS', icon: 'students' },
      { to: '/facilities', label: 'Đề xuất vật tư văn phòng', icon: 'settings' },
      { to: '/internal-notices', label: 'Thông báo & Bảng tin trường', icon: 'bell' },
    ],
  },
];

const ACCOUNTANT_SIDEBAR_STORAGE_KEY = 'accountant_sidebar_open_groups';

const accountantNavSections = [
  {
    id: 'accountant-overview',
    label: 'TỔNG QUAN',
    icon: 'grid',
    theme: 'system',
    items: [
      { to: '/accounting', label: 'Tổng quan kế toán', icon: 'grid' },
    ],
  },
  {
    id: 'accountant-tuition',
    label: 'HỌC PHÍ HỌC SINH',
    icon: 'money',
    theme: 'student',
    items: [
      { to: '/finance', label: 'Học phí, Công nợ & Hoàn phí', icon: 'card' },
    ],
  },
  {
    id: 'accountant-expenses',
    label: 'LƯƠNG & CHI PHÍ',
    icon: 'money',
    theme: 'hr',
    items: [
      { to: '/timesheet', label: 'Bảng chấm công nhân sự', icon: 'clock' },
      { to: '/payroll', label: 'Tính & Chi trả Bảng lương', icon: 'users' },
      { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'calendar' },
      { to: '/facilities', label: 'Đề xuất & Đặt mua sắm', icon: 'settings' },
      { to: '/accounting/expenses', label: 'Sổ chi mua sắm', icon: 'money' },
      { to: '/accounting/operating-expenses', label: 'Chi vận hành', icon: 'money' },
    ],
  },
  {
    id: 'accountant-cashbook',
    label: 'SỔ QUỸ & BÁO CÁO',
    icon: 'chart',
    theme: 'finance',
    items: [
      { to: '/accounting/cashbook', label: 'Sổ thu – chi / Đối soát', icon: 'chart' },
      { to: '/accounting/report', label: 'Báo cáo kế toán', icon: 'chart' },
      { to: '/reports', label: 'Báo cáo tổng hợp', icon: 'chart' },
      { to: '/internal-notices', label: 'Thông báo nội bộ', icon: 'bell' },
    ],
  },
];

const generalSupervisorNavSections = [
  {
    id: 'supervisor-overview',
    label: 'QUẢN LÝ CHUYÊN MÔN',
    icon: 'grid',
    theme: 'system',
    items: [
      { to: '/dashboard', label: 'Bàn làm việc Quản lý chuyên môn', icon: 'grid' },
      { to: '/classrooms', label: 'Quản lý Khung Lớp học', icon: 'classes' },
    ],
  },
  {
    id: 'supervisor-discipline',
    label: 'NỀ NẾP, BÁN TRÚ & AN NINH',
    icon: 'attendance',
    theme: 'student',
    items: [
      { to: '/attendance', label: 'Điểm danh & Sĩ số các lớp', icon: 'attendance' },
      { to: '/daily-care', label: 'Sổ chăm sóc các lớp', icon: 'heart' },
      { to: '/attendance/reports', label: 'Báo cáo chuyên cần & Vắng', icon: 'chart' },
      { to: '/nutrition', label: 'Duyệt Thực đơn & Lưu mẫu Bếp', icon: 'utensils' },
      { to: '/guard', label: 'An ninh & Khẩn cấp cổng', icon: 'shield' },
      { to: '/students', label: 'Tra cứu Hồ sơ học sinh', icon: 'students' },
      { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'clock' },
      { to: '/internal-notices', label: 'Thông báo & Sự kiện trường', icon: 'bell' },
      { to: '/facilities', label: 'Đề xuất vật tư hoạt động', icon: 'settings' },
    ],
  },
];

const kitchenHelperNavSections = [
  {
    id: 'helper-kitchen',
    label: 'CÔNG VIỆC CẤP DƯỠNG HÔM NAY',
    icon: 'utensils',
    theme: 'ops',
    items: [
      { to: '/kitchen', label: 'Suất ăn & Chia khay hôm nay', icon: 'grid' },
      { to: '/nutrition', label: 'Thực đơn tuần & Lưu mẫu 24h', icon: 'utensils' },
      { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'clock' },
      { to: '/internal-notices', label: 'Thông báo nội bộ', icon: 'bell' },
    ],
  },
];

const supportStaffNavSections = [
  {
    id: 'support-workspace',
    label: 'CÔNG VIỆC HẰNG NGÀY',
    icon: 'grid',
    theme: 'ops',
    items: [
      { to: '/staff-workspace', label: 'Không gian làm việc hôm nay', icon: 'grid' },
      { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'clock' },
      { to: '/internal-notices', label: 'Bảng tin nhà trường', icon: 'bell' },
    ],
  },
];

const GUARD_SIDEBAR_STORAGE_KEY = 'guard_sidebar_open_groups';

const guardNavSections = [
  {
    id: 'guard-security',
    label: 'AN NINH & TRỰC CỔNG',
    icon: 'shield',
    theme: 'ops',
    items: [
      { to: '/guard', label: 'Trực cổng, Khách & An ninh', icon: 'shield' },
      { to: '/pickups', label: 'Đối chiếu Đón trả trẻ', icon: 'card' },
      { to: '/timekeeping', label: 'Trạm Check-in Mã & Thẻ từ', icon: 'clock' },
      { to: '/my-timesheet', label: 'Bảng chấm công của tôi', icon: 'calendar' },
      { to: '/internal-notices', label: 'Thông báo nội bộ', icon: 'bell' },
    ],
  },
];

const PARENT_SIDEBAR_STORAGE_KEY = 'parent_sidebar_open_groups';

const parentNavSections = [
  {
    id: 'parent-children',
    label: 'THEO DÕI CON HẰNG NGÀY',
    icon: 'students',
    theme: 'student',
    items: [
      { to: '/parent-dashboard', label: 'Tổng quan hôm nay', icon: 'grid' },
      { to: '/parent-portal', label: 'Hồ sơ, Học phí & Xin nghỉ', icon: 'students' },
      { to: '/parent-care', label: 'Sổ chăm sóc của con', icon: 'attendance' },
      { to: '/pickups', label: 'Đăng ký người đón trẻ', icon: 'card' },
      { to: '/messages', label: 'Nhắn tin với Giáo viên', icon: 'chat' },
      { to: '/parent-settings', label: 'Góp ý & Bảo mật TK', icon: 'settings' },
    ],
  },
];

const isNavItemActive = (itemTo, pathname, search) => {
  const [targetPath, targetQuery] = itemTo.split('?');
  const targetParams = new URLSearchParams(targetQuery || '');
  const targetTab = targetParams.get('tab');

  const currentParams = new URLSearchParams(search || '');
  const currentTab = currentParams.get('tab');

  if (pathname !== targetPath) {
    if (pathname.startsWith(`${targetPath}/`)) {
      if (targetPath === '/accounting') {
        return false;
      }
      if (targetTab) {
        return currentTab === targetTab;
      }
      return true;
    }
    return false;
  }

  // Exact pathname match
  if (
    targetPath === '/payroll' ||
    targetPath === '/timekeeping' ||
    targetPath === '/timesheet' ||
    targetPath === '/my-timesheet' ||
    targetPath === '/campuses' ||
    targetPath === '/accounts' ||
    targetPath === '/guard' ||
    targetPath === '/finance'
  ) {
    // Mỗi vai trò chỉ có duy nhất 1 mục tổng hợp trên Sidebar, giữ sáng xuyên suốt khi chuyển giữa các tab con trên trang
    return true;
  }

  if (targetPath === '/hr') {
    if (targetTab) {
      return currentTab === targetTab;
    }
    // Menu tổng hợp của HR/Hiệu trưởng (/hr không gắn ?tab=) luôn giữ sáng ở mọi tab con trên trang Nhân sự
    return true;
  }

  if (targetPath === '/profile') {
    if (targetTab) {
      return currentTab === targetTab;
    }
    return !currentTab || currentTab === 'overview';
  }

  if (targetTab) {
    return currentTab === targetTab;
  }

  return true;
};

/**
 * Chọn duy nhất 1 mục menu khớp chính xác nhất với URL hiện tại trên toàn Sidebar.
 * Tránh lỗi sáng xanh cùng lúc 2 mục khi có route cha/con cùng tiền tố
 * (VD: `/attendance` và `/attendance/reports`, hoặc `/hr` và `/hr?tab=devices`).
 */
const resolveActiveNavItemTo = (items, pathname, search) => {
  let bestTo = null;
  let bestScore = -1;

  for (const item of items) {
    if (!item?.to || !isNavItemActive(item.to, pathname, search)) continue;
    const [targetPath, targetQuery] = item.to.split('?');
    const hasTabQuery = Boolean(new URLSearchParams(targetQuery || '').get('tab'));

    let score = 0;
    if (pathname === targetPath) {
      score = (hasTabQuery ? 300 : 200) + targetPath.length;
    } else if (pathname.startsWith(`${targetPath}/`)) {
      score = 100 + targetPath.length;
    }

    if (score > bestScore) {
      bestScore = score;
      bestTo = item.to;
    }
  }

  return bestTo;
};

const getActiveSectionId = (sections, pathname, search) => {
  const allItems = sections.flatMap((section) => section.items || []);
  const activeTo = resolveActiveNavItemTo(allItems, pathname, search);
  if (!activeTo) return null;
  for (const section of sections) {
    if (section.items.some((item) => item.to === activeTo)) {
      return section.id;
    }
  }
  return null;
};

function ShellFrame({ title, subtitle, actions, children, isPersistentLayout = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const navRef = useRef(null);
  const notificationMenuRef = useRef(null);
  const chatUnreadRequestRef = useRef(0);
  const [titleSlot, setTitleSlot] = useState(null);
  const [subtitleSlot, setSubtitleSlot] = useState(null);
  const [actionsSlot, setActionsSlot] = useState(null);
  const [user, setUser] = useState(() => readStoredJson('user'));
  const [tenant, setTenant] = useState(() => readStoredJson('tenant'));
  const [permissions, setPermissions] = useState(() => readStoredJson('user')?.permissions || []);
  const [loading, setLoading] = useState(() => !readStoredJson('user'));
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [chatUnread, setChatUnread] = useState({ total: 0, data: [] });
  const [showNotifications, setShowNotifications] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [systemBanner, setSystemBanner] = useState(null);
  const [prevPath, setPrevPath] = useState(location.pathname);

  useEffect(() => {
    let cancelled = false;
    const currentSchoolCode = tenant?.code || user?.schoolCode || '';
    getPublicSystemMeta(currentSchoolCode)
      .then((res) => {
        const banner = res.data?.data?.systemBanner;
        if (!cancelled) {
          setSystemBanner(banner?.enabled && banner?.message ? banner : null);
        }
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [tenant?.code, user?.schoolCode]);
  const slotContextValue = useMemo(
    () => (isPersistentLayout ? { titleSlot, subtitleSlot, actionsSlot } : null),
    [isPersistentLayout, titleSlot, subtitleSlot, actionsSlot]
  );
  const [openSections, setOpenSections] = useState(() => {
    const initialUser = readStoredJson('user');
    const targetSections = isVicePrincipal(initialUser) ? vicePrincipalNavSections : principalNavSections;
    const storageKey = isVicePrincipal(initialUser) ? VICE_PRINCIPAL_SIDEBAR_STORAGE_KEY : PRINCIPAL_SIDEBAR_STORAGE_KEY;
    let initialOpen = targetSections.map((s) => s.id);
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some((id) => targetSections.some((s) => s.id === id))) {
          initialOpen = parsed;
        }
      }
    } catch (e) {
      console.error('Lỗi đọc trạng thái menu BGH:', e);
    }
    const activeSectionId = getActiveSectionId(targetSections, location.pathname, location.search);
    if (activeSectionId && !initialOpen.includes(activeSectionId)) {
      initialOpen = [...initialOpen, activeSectionId];
    }
    return initialOpen;
  });

  const [teacherOpenSections, setTeacherOpenSections] = useState(() => {
    const allTeacherGroupSections = [...teacherNavSections, ...generalSupervisorNavSections];
    let initialOpen = allTeacherGroupSections.map((s) => s.id);
    try {
      const saved = localStorage.getItem(TEACHER_SIDEBAR_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some((id) => allTeacherGroupSections.some((s) => s.id === id))) {
          initialOpen = parsed;
        }
      }
    } catch (e) {
      console.error('Lỗi đọc trạng thái menu giáo viên:', e);
    }
    const activeSectionId = getActiveSectionId(allTeacherGroupSections, location.pathname, location.search);
    if (activeSectionId && !initialOpen.includes(activeSectionId)) {
      initialOpen = [...initialOpen, activeSectionId];
    }
    return initialOpen;
  });

  const [accountantOpenSections, setAccountantOpenSections] = useState(() => {
    let initialOpen = accountantNavSections.map((s) => s.id);
    try {
      const saved = localStorage.getItem(ACCOUNTANT_SIDEBAR_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some((id) => accountantNavSections.some((s) => s.id === id))) {
          initialOpen = parsed;
        }
      }
    } catch (e) {
      console.error('Lỗi đọc trạng thái menu kế toán:', e);
    }
    const activeSectionId = getActiveSectionId(accountantNavSections, location.pathname, location.search);
    if (activeSectionId && !initialOpen.includes(activeSectionId)) {
      initialOpen = [...initialOpen, activeSectionId];
    }
    return initialOpen;
  });

  const [guardOpenSections, setGuardOpenSections] = useState(() => {
    const allGuardGroupSections = [...guardNavSections, ...supportStaffNavSections];
    let initialOpen = allGuardGroupSections.map((s) => s.id);
    try {
      const saved = localStorage.getItem(GUARD_SIDEBAR_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some((id) => allGuardGroupSections.some((s) => s.id === id))) {
          initialOpen = parsed;
        }
      }
    } catch (e) {
      console.error('Lỗi đọc trạng thái menu bảo vệ:', e);
    }
    const activeSectionId = getActiveSectionId(allGuardGroupSections, location.pathname, location.search);
    if (activeSectionId && !initialOpen.includes(activeSectionId)) {
      initialOpen = [...initialOpen, activeSectionId];
    }
    return initialOpen;
  });

  const [adminOpenSections, setAdminOpenSections] = useState(() => {
    let initialOpen = adminNavSections.map((s) => s.id);
    try {
      const saved = localStorage.getItem(ADMIN_SIDEBAR_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some((id) => adminNavSections.some((s) => s.id === id))) {
          initialOpen = parsed;
        }
      }
    } catch (e) {
      console.error('Lỗi đọc trạng thái menu quản trị:', e);
    }
    const activeSectionId = getActiveSectionId(adminNavSections, location.pathname, location.search);
    if (activeSectionId && !initialOpen.includes(activeSectionId)) {
      initialOpen = [...initialOpen, activeSectionId];
    }
    return initialOpen;
  });

  const [chefOpenSections, setChefOpenSections] = useState(() => {
    const allChefGroupSections = [...chefNavSections, ...kitchenHelperNavSections];
    let initialOpen = allChefGroupSections.map((s) => s.id);
    try {
      const saved = localStorage.getItem(CHEF_SIDEBAR_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some((id) => allChefGroupSections.some((s) => s.id === id))) {
          initialOpen = parsed;
        }
      }
    } catch {
      // Bỏ qua lỗi localStorage
    }
    const activeSectionId = getActiveSectionId(allChefGroupSections, location.pathname, location.search);
    if (activeSectionId && !initialOpen.includes(activeSectionId)) {
      initialOpen = [...initialOpen, activeSectionId];
    }
    return initialOpen;
  });

  const [hrOpenSections, setHrOpenSections] = useState(() => {
    let initialOpen = hrNavSections.map((s) => s.id);
    try {
      const saved = localStorage.getItem(HR_SIDEBAR_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some((id) => hrNavSections.some((s) => s.id === id))) {
          initialOpen = parsed;
        }
      }
    } catch {
      // Bỏ qua lỗi localStorage
    }
    const activeSectionId = getActiveSectionId(hrNavSections, location.pathname, location.search);
    if (activeSectionId && !initialOpen.includes(activeSectionId)) {
      initialOpen = [...initialOpen, activeSectionId];
    }
    return initialOpen;
  });

  const [parentOpenSections, setParentOpenSections] = useState(() => {
    let initialOpen = parentNavSections.map((s) => s.id);
    try {
      const saved = localStorage.getItem(PARENT_SIDEBAR_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) initialOpen = parsed;
      }
    } catch {
      // Bỏ qua lỗi localStorage
    }
    const activeSectionId = getActiveSectionId(parentNavSections, location.pathname, location.search);
    if (activeSectionId && !initialOpen.includes(activeSectionId)) {
      initialOpen = [...initialOpen, activeSectionId];
    }
    return initialOpen;
  });

  if (prevPath !== location.pathname) {
    setPrevPath(location.pathname);
    setMobileNavOpen(false);
    setShowNotifications(false);
  }

  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showLegalModal, setShowLegalModal] = useState(false);

  // Luôn đưa khung nhìn về đầu trang mượt mà khi chuyển sang đường dẫn mới (VD: từ cuối bảng Học sinh sang Thêm mới / Chi tiết)
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname]);

  useEffect(() => {
    const fetchUser = async () => {
      try {
        const res = await api.get('/auth/me');
        const userData = res.data?.data || res.data;
        if (userData && typeof userData === 'object') {
          const serializedUser = JSON.stringify(userData);
          if (localStorage.getItem('user') !== serializedUser) {
            setUser(userData);
            setPermissions(userData.permissions || []);
            localStorage.setItem('user', serializedUser);
            window.dispatchEvent(new Event('user-updated'));
          } else {
            setPermissions(userData.permissions || []);
          }
        }
        if (res.data?.tenant) {
          const serializedTenant = JSON.stringify(res.data.tenant);
          if (localStorage.getItem('tenant') !== serializedTenant) {
            setTenant(res.data.tenant);
            localStorage.setItem('tenant', serializedTenant);
            window.dispatchEvent(new Event('tenant-updated'));
          }
        } else if (res.data && Object.prototype.hasOwnProperty.call(res.data, 'tenant')) {
          if (localStorage.getItem('tenant') !== null) {
            setTenant(null);
            localStorage.removeItem('tenant');
            window.dispatchEvent(new Event('tenant-updated'));
          }
        }
      } catch (err) {
        // Không xóa tenant khi chỉ bị rớt mạng tạm thời hoặc lỗi 5xx thoáng qua
        console.error('Lỗi lấy user:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchUser();
    const syncStoredTenant = () => {
      setTenant(readStoredJson('tenant'));
    };
    const syncStoredUser = () => {
      const nextUser = readStoredJson('user');
      if (nextUser) setUser(nextUser);
    };
    const handleStorageSync = (event) => {
      if (event.key === 'token' && !event.newValue) {
        window.location.assign('/login');
        return;
      }
      if (event.key === 'user') {
        const nextUser = readStoredJson('user');
        if (nextUser) setUser(nextUser);
      }
      if (event.key === 'tenant') {
        setTenant(readStoredJson('tenant'));
      }
    };
    window.addEventListener('tenant-updated', syncStoredTenant);
    window.addEventListener('user-updated', syncStoredUser);
    window.addEventListener('storage', handleStorageSync);
    return () => {
      window.removeEventListener('tenant-updated', syncStoredTenant);
      window.removeEventListener('user-updated', syncStoredUser);
      window.removeEventListener('storage', handleStorageSync);
    };
  }, []);

  useEffect(() => {
    if (!isPersistentLayout) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname, isPersistentLayout]);

  useEffect(() => {
    if (loading) return undefined;
    const frame = requestAnimationFrame(() => {
      const nav = navRef.current;
      const activeLink = nav?.querySelector('.nav-link.active');
      if (!nav || !activeLink) return;
      // Chỉ cuộn thanh bên khi mục đang chọn nằm khuất ngoài khung nhìn hiện tại,
      // tránh làm danh sách menu bị giật lên/xuống dưới trỏ chuột mỗi lần chuyển trang.
      const navRect = nav.getBoundingClientRect();
      const linkRect = activeLink.getBoundingClientRect();
      if (linkRect.top < navRect.top + 12 || linkRect.bottom > navRect.bottom - 12) {
        activeLink.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [location.pathname, location.search, loading]);

  const loadNotifications = useCallback(async (force = false) => {
    if (!isTenantModuleEnabled('notifications', tenant)) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    try {
      if (force) invalidateNotificationsDedupCache();
      const res = await getNotificationsDeduped({ limit: 10 }, { force });
      setNotifications(res.data.data || []);
      setUnreadCount(res.data.unread || 0);
    } catch (err) { console.error('Lỗi lấy thông báo:', err); }
  }, [tenant]);

  const loadUnreadChat = useCallback(async () => {
    if (!isTenantModuleEnabled('chat', tenant)) {
      setChatUnread({ total: 0, data: [] });
      return;
    }
    const requestId = ++chatUnreadRequestRef.current;
    try {
      const res = await getUnreadChat();
      if (requestId === chatUnreadRequestRef.current) {
        setChatUnread({ total: res.data.total || 0, data: res.data.data || [] });
      }
    } catch (err) { console.error('Lỗi lấy tin nhắn chưa đọc:', err); }
  }, [tenant]);

  useEffect(() => {
    if (!user || user.mustChangePassword || user.securitySettings?.mustChangePassword) return undefined;
    const notificationsEnabled = isTenantModuleEnabled('notifications', tenant);
    const chatEnabled = ['parent', 'teacher'].includes(user.role) && isTenantModuleEnabled('chat', tenant);
    let lastPolledAt = 0;
    const refresh = (force = false) => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (!force && now - lastPolledAt < 8000) return;
      lastPolledAt = now;
      if (notificationsEnabled) void loadNotifications(force);
      // Khi người dùng đang mở trực tiếp màn hình Tin nhắn (/messages), trang đó đã tự đồng bộ hội thoại riêng
      if (chatEnabled && !window.location.pathname.startsWith('/messages')) {
        void loadUnreadChat();
      }
    };
    const forceRefresh = () => refresh(true);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastPolledAt >= 20000) {
        refresh(true);
      }
    };
    refresh(true);
    // Giãn chu kỳ polling nền sang 45 giây và tự tạm dừng khi ẩn tab để giảm tải API lặp lại
    const timer = window.setInterval(() => refresh(false), 45000);
    window.addEventListener('chat:updated', forceRefresh);
    window.addEventListener('hoanang:notifications-updated', forceRefresh);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleVisibilityChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('chat:updated', forceRefresh);
      window.removeEventListener('hoanang:notifications-updated', forceRefresh);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleVisibilityChange);
    };
  }, [user, tenant, loadNotifications, loadUnreadChat]);

  useEffect(() => {
    if (!showNotifications) return undefined;
    const handlePointerDown = (event) => {
      if (notificationMenuRef.current && !notificationMenuRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setShowNotifications(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showNotifications]);

  const isAdminRole = user?.role === 'admin';
  const isPrincipal = user?.role === 'principal';
  const isTeacher = user?.role === 'teacher';
  const isChef = user?.role === 'chef';
  const isHr = user?.role === 'hr';
  const isAccountant = user?.role === 'accountant';
  const isGuard = user?.role === 'guard';
  const isParent = user?.role === 'parent';

  // Luồng thông báo tiếng Việt thời gian thực (SSE) trong phạm vi đúng nhà trường (`tenantId`)
  const [liveToasts, setLiveToasts] = useState([]);
  const [liveSoundEnabled, setLiveSoundEnabled] = useState(() => localStorage.getItem('hn_live_sound') !== 'off');
  const liveSoundRef = useRef(liveSoundEnabled);

  useEffect(() => {
    liveSoundRef.current = liveSoundEnabled;
  }, [liveSoundEnabled]);

  const toggleLiveSound = () => {
    setLiveSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('hn_live_sound', next ? 'on' : 'off');
      } catch { /* ignore */ }
      return next;
    });
  };

  // Tự động cuộn mượt về đầu khung nội dung khi đổi trang hoặc đổi ?tab=settings
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname, location.search]);

  // Luồng SSE thời gian thực cô lập đúng nhà trường (dùng vé ngắn hạn 60s thay vì lộ JWT trên URL — [BUG-07])
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (user?.mustChangePassword) {
      return undefined;
    }
    const canReceiveLiveGate = ['admin', 'principal', 'teacher', 'guard', 'hr', 'chef'].includes(user?.role);
    const hasLiveCapableModule =
      isTenantModuleEnabled('timekeeping', tenant) ||
      isTenantModuleEnabled('attendance', tenant) ||
      isTenantModuleEnabled('nutrition', tenant);
    if (!token || !tenant?._id || !canReceiveLiveGate || !hasLiveCapableModule || typeof window.EventSource === 'undefined') {
      return undefined;
    }

    let cancelled = false;
    let es = null;
    const toastTimers = new Set();
    let consecutiveErrors = 0;

    const handleCampusEvent = (evt) => {
      consecutiveErrors = 0;
      try {
        const parsed = JSON.parse(evt.data || '{}');
        if (!parsed?.message) return;
        window.dispatchEvent(new CustomEvent('hoanang:campus-live-event', { detail: parsed }));
        window.dispatchEvent(new CustomEvent('kindexa:campus-live-event', { detail: parsed }));

        if (parsed.type === 'KITCHEN_SERVING_SYNC') {
          return;
        }
        if (user?.role === 'teacher' && parsed.type && parsed.type !== 'STUDENT_GATE_SCAN') {
          return;
        }

        setLiveToasts((prev) => [parsed, ...prev.filter((x) => x.id !== parsed.id)].slice(0, 3));
        if (liveSoundRef.current) {
          playGentleAttendanceChime();
        }
        const timerId = window.setTimeout(() => {
          toastTimers.delete(timerId);
          setLiveToasts((prev) => prev.filter((x) => x.id !== parsed.id));
        }, 8500);
        toastTimers.add(timerId);
      } catch {
        // ignore malformed event
      }
    };

    const handleStreamError = () => {
      consecutiveErrors += 1;
      if (consecutiveErrors >= 4 || !localStorage.getItem('token')) {
        es?.close();
      }
    };

    api
      .post('/v1/timekeeping/live-stream-ticket', {}, { disableRetry: true })
      .then((res) => {
        if (cancelled) return;
        const ticket = res.data?.ticket;
        if (!ticket) return;
        es = new window.EventSource(`/api/v1/timekeeping/live-stream?streamToken=${encodeURIComponent(ticket)}`);
        es.addEventListener('campus_event', handleCampusEvent);
        es.addEventListener('error', handleStreamError);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      toastTimers.forEach((id) => window.clearTimeout(id));
      toastTimers.clear();
      if (es) {
        es.removeEventListener('campus_event', handleCampusEvent);
        es.removeEventListener('error', handleStreamError);
        es.close();
      }
    };
  }, [tenant, user?.role, user?.mustChangePassword]);
  const currentLocationKey = `${location.pathname}${location.search}`;
  const [prevLocationKey, setPrevLocationKey] = useState(currentLocationKey);

  if (prevLocationKey !== currentLocationKey) {
    setPrevLocationKey(currentLocationKey);
    if (isAdminRole) {
      const activeSectionId = getActiveSectionId(adminNavSections, location.pathname, location.search);
      if (activeSectionId && !adminOpenSections.includes(activeSectionId)) {
        const next = [...adminOpenSections, activeSectionId];
        setAdminOpenSections(next);
        try {
          localStorage.setItem(ADMIN_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
        } catch (e) {
          console.error('Lỗi lưu trạng thái menu quản trị:', e);
        }
      }
    }
    if (isPrincipal) {
      const targetSections = isVicePrincipal(user) ? vicePrincipalNavSections : principalNavSections;
      const storageKey = isVicePrincipal(user) ? VICE_PRINCIPAL_SIDEBAR_STORAGE_KEY : PRINCIPAL_SIDEBAR_STORAGE_KEY;
      const activeSectionId = getActiveSectionId(targetSections, location.pathname, location.search);
      if (activeSectionId && !openSections.includes(activeSectionId)) {
        const next = [...openSections, activeSectionId];
        setOpenSections(next);
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch (e) {
          console.error('Lỗi lưu trạng thái menu BGH:', e);
        }
      }
    }
    if (isTeacher) {
      const activeSectionId = getActiveSectionId(teacherNavSections, location.pathname, location.search);
      if (activeSectionId && !teacherOpenSections.includes(activeSectionId)) {
        const next = [...teacherOpenSections, activeSectionId];
        setTeacherOpenSections(next);
        try {
          localStorage.setItem(TEACHER_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
        } catch (e) {
          console.error('Lỗi lưu trạng thái menu giáo viên:', e);
        }
      }
    }
    if (isChef) {
      const activeSectionId = getActiveSectionId(chefNavSections, location.pathname, location.search);
      if (activeSectionId && !chefOpenSections.includes(activeSectionId)) {
        const next = [...chefOpenSections, activeSectionId];
        setChefOpenSections(next);
        try {
          localStorage.setItem(CHEF_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Bỏ qua lỗi localStorage
        }
      }
    }
    if (isHr) {
      const activeSectionId = getActiveSectionId(hrNavSections, location.pathname, location.search);
      if (activeSectionId && !hrOpenSections.includes(activeSectionId)) {
        const next = [...hrOpenSections, activeSectionId];
        setHrOpenSections(next);
        try {
          localStorage.setItem(HR_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Bỏ qua lỗi localStorage
        }
      }
    }
    if (isAccountant) {
      const activeSectionId = getActiveSectionId(accountantNavSections, location.pathname, location.search);
      if (activeSectionId && !accountantOpenSections.includes(activeSectionId)) {
        const next = [...accountantOpenSections, activeSectionId];
        setAccountantOpenSections(next);
        try {
          localStorage.setItem(ACCOUNTANT_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
        } catch (e) {
          console.error('Lỗi lưu trạng thái menu kế toán:', e);
        }
      }
    }
    if (isGuard) {
      const activeSectionId = getActiveSectionId(guardNavSections, location.pathname, location.search);
      if (activeSectionId && !guardOpenSections.includes(activeSectionId)) {
        const next = [...guardOpenSections, activeSectionId];
        setGuardOpenSections(next);
        try {
          localStorage.setItem(GUARD_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
        } catch (e) {
          console.error('Lỗi lưu trạng thái menu bảo vệ:', e);
        }
      }
    }
    if (isParent) {
      const activeSectionId = getActiveSectionId(parentNavSections, location.pathname, location.search);
      if (activeSectionId && !parentOpenSections.includes(activeSectionId)) {
        const next = [...parentOpenSections, activeSectionId];
        setParentOpenSections(next);
        try {
          localStorage.setItem(PARENT_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Bỏ qua lỗi localStorage
        }
      }
    }
  }

  const toggleAdminSection = (sectionId) => {
    setAdminOpenSections((prev) => {
      const next = prev.includes(sectionId)
        ? prev.filter((id) => id !== sectionId)
        : [...prev, sectionId];
      try {
        localStorage.setItem(ADMIN_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
      } catch (e) {
        console.error('Lỗi lưu trạng thái menu quản trị:', e);
      }
      return next;
    });
  };

  const toggleSection = (sectionId) => {
    const storageKey = isVicePrincipal(user) ? VICE_PRINCIPAL_SIDEBAR_STORAGE_KEY : PRINCIPAL_SIDEBAR_STORAGE_KEY;
    setOpenSections((prev) => {
      const next = prev.includes(sectionId)
        ? prev.filter((id) => id !== sectionId)
        : [...prev, sectionId];
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch (e) {
        console.error('Lỗi lưu trạng thái menu BGH:', e);
      }
      return next;
    });
  };

  const toggleTeacherSection = (sectionId) => {
    setTeacherOpenSections((prev) => {
      const next = prev.includes(sectionId)
        ? prev.filter((id) => id !== sectionId)
        : [...prev, sectionId];
      try {
        localStorage.setItem(TEACHER_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
      } catch (e) {
        console.error('Lỗi lưu trạng thái menu giáo viên:', e);
      }
      return next;
    });
  };

  const toggleAccountantSection = (sectionId) => {
    setAccountantOpenSections((prev) => {
      const next = prev.includes(sectionId)
        ? prev.filter((id) => id !== sectionId)
        : [...prev, sectionId];
      try {
        localStorage.setItem(ACCOUNTANT_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
      } catch (e) {
        console.error('Lỗi lưu trạng thái menu kế toán:', e);
      }
      return next;
    });
  };

  const toggleGuardSection = (sectionId) => {
    setGuardOpenSections((prev) => {
      const next = prev.includes(sectionId)
        ? prev.filter((id) => id !== sectionId)
        : [...prev, sectionId];
      try {
        localStorage.setItem(GUARD_SIDEBAR_STORAGE_KEY, JSON.stringify(next));
      } catch (e) {
        console.error('Lỗi lưu trạng thái menu bảo vệ:', e);
      }
      return next;
    });
  };

  const toggleChefSection = (sectionId) => {
    setChefOpenSections((prev) => {
      const next = prev.includes(sectionId) ? prev.filter((id) => id !== sectionId) : [...prev, sectionId];
      try { localStorage.setItem(CHEF_SIDEBAR_STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const toggleHrSection = (sectionId) => {
    setHrOpenSections((prev) => {
      const next = prev.includes(sectionId) ? prev.filter((id) => id !== sectionId) : [...prev, sectionId];
      try { localStorage.setItem(HR_SIDEBAR_STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const toggleParentSection = (sectionId) => {
    setParentOpenSections((prev) => {
      const next = prev.includes(sectionId) ? prev.filter((id) => id !== sectionId) : [...prev, sectionId];
      try { localStorage.setItem(PARENT_SIDEBAR_STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const toggleNotifications = async () => {
    setShowNotifications((value) => !value);
    if (!showNotifications) {
      if (isTenantModuleEnabled('notifications', tenant)) await loadNotifications();
      if (['parent', 'teacher'].includes(user?.role) && isTenantModuleEnabled('chat', tenant)) await loadUnreadChat();
    }
  };

  const openNotification = async (item) => {
    if (!item.isRead) {
      try { await api.patch(`/notifications/${item._id}/read`); } catch (err) { console.error(err); }
    }
    setNotifications((items) => items.map((entry) => entry._id === item._id ? { ...entry, isRead: true } : entry));
    setUnreadCount((count) => Math.max(0, count - (item.isRead ? 0 : 1)));
    setShowNotifications(false);
    if (item.link?.startsWith('/')) navigate(item.link);
  };

  const openChatAlert = (item) => {
    setShowNotifications(false);
    navigate(`/messages?conversation=${item.conversationId}`);
  };

  // Tự động đưa thanh cuộn lên đầu trang khi người dùng chuyển trang (C-05)
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname]);

  if (loading) return <div className="page-loader"><span className="loading-orb" /></div>;

  const displayName = user?.profile?.fullName || user?.username || 'Quản trị viên';
  const isAdmin = user?.role === 'admin';
  const isVendorSupportSession = Boolean(user?.isVendorSupport || localStorage.getItem('superadmin_token'));
  const isBranchLocked = isBranchLockedUser(user) && !isVendorSupportSession;
  const userCampusName = String(
    user?.campusContext?.campusName || user?.campus || user?.employeeInfo?.campus || ''
  ).trim();
  const userCampusCode = String(
    user?.campusContext?.campusCode || user?.campusCode || user?.employeeInfo?.campusCode || ''
  )
    .trim()
    .toUpperCase();
  const sidebarCampusSubline = isBranchLocked
    ? `Cơ sở: ${userCampusName || userCampusCode || 'Cơ sở trực thuộc'}`
    : user?.role === 'parent'
      ? tenant?.code || ''
      : `Toàn trường · ${tenant?.code || 'Kindexa'}`;
  const roleLabel = getUserRoleBadgeLabel(user, isVendorSupportSession);
  const totalUnread = unreadCount + chatUnread.total;
  const homePath = getHomePathForUser(user, tenant);
  const effectivePosition = getEffectivePosition(user);
  const isSupervisorView = isGeneralSupervisorTeacher(user);
  const isSupportNonSecurityView = isNonSecuritySupportStaff(user);
  const isKitchenHelperView = isChef && effectivePosition === 'kitchen_helper';

  // Lọc menu dựa trên permissions và vai trò
  // Đảm bảo không trùng lặp route trong danh sách
  const seenPaths = new Set();
  const navItems = allNavItems.filter((item) => {
    if (!isNavAllowedByTenantModules(item.to, tenant)) return false;
    if (user?.role === 'parent') return Boolean(item.roles?.includes('parent'));
    if (item.positions && !item.positions.includes(user?.employeeInfo?.position)) return false;
    if (item.roles && !item.roles.includes(user?.role)) return false;
    if (!item.roles && !isAdmin) {
      if (!item.permission || !permissions.includes(item.permission)) return false;
    }
    if (seenPaths.has(item.to)) return false;
    seenPaths.add(item.to);
    return true;
  });

  const renderAccordionSections = (sections, openIds, onToggle, ariaLabel, extraClass = '', mobile = false) => {
    const prefix = mobile ? 'mobile' : 'desktop';
    const sectionItemsMap = sections.map((section) => ({
      section,
      visibleItems: section.items.filter(
        (item) =>
          isNavAllowedByTenantModules(item.to, tenant) &&
          (!item.positions || item.positions.includes(user?.employeeInfo?.position))
      )
    }));
    const activeItemTo = resolveActiveNavItemTo(
      sectionItemsMap.flatMap((entry) => entry.visibleItems),
      location.pathname,
      location.search
    );
    return (
      <div
        className={`principal-nav-accordion ${extraClass}`.trim()}
        role="region"
        aria-label={ariaLabel}
      >
        {sectionItemsMap.map(({ section, visibleItems }) => {
          if (!visibleItems.length) return null;

          const isOpen = openIds.includes(section.id);
          const contentId = `${prefix}-nav-section-${section.id}`;
          const themeClass = `nav-theme-${section.theme || 'system'}`;

          return (
            <div key={section.id} className={`nav-accordion-section ${themeClass}`}>
              <button
                type="button"
                className={`nav-accordion-header ${isOpen ? 'is-open' : ''}`}
                aria-expanded={isOpen}
                aria-controls={contentId}
                onClick={() => onToggle(section.id)}
              >
                <span className="nav-accordion-header-title">
                  {section.icon ? <Icon name={section.icon} size={15} /> : <span className="nav-theme-dot" aria-hidden="true" />}
                  <span>{section.label}</span>
                </span>
                <span className={`nav-accordion-chevron ${isOpen ? 'expanded' : ''}`}>
                  <Icon name="chevronRight" size={14} />
                </span>
              </button>
              <div
                id={contentId}
                className="nav-accordion-content"
                hidden={!isOpen}
              >
                {visibleItems.map((item) => {
                  const isActive = item.to === activeItemTo;
                  const resolvedLabel =
                    item.to === '/parent-portal'
                      ? isTenantModuleEnabled('finance', tenant) && isTenantModuleEnabled('attendance', tenant)
                        ? 'Hồ sơ, Học phí & Xin nghỉ'
                        : isTenantModuleEnabled('finance', tenant)
                          ? 'Hồ sơ & Học phí của con'
                          : isTenantModuleEnabled('attendance', tenant)
                            ? 'Hồ sơ & Đơn xin nghỉ'
                            : 'Hồ sơ & Sức khỏe của con'
                      : item.label;
                  return (
                    <NavLink
                      to={item.to}
                      key={item.to}
                      aria-current={isActive ? 'page' : undefined}
                      className={() => `nav-link nav-sub-link ${isActive ? 'active' : ''}`.trim()}
                      onClick={mobile ? () => setMobileNavOpen(false) : undefined}
                    >
                      <Icon name={item.icon} />
                      <span>{resolvedLabel}</span>
                      {item.to === '/messages' && chatUnread.total > 0 && (
                        <span className="nav-chat-count">
                          {chatUnread.total > 99 ? '99+' : chatUnread.total}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderNavigation = (mobile = false) => {
    if (isAdmin) {
      const effectiveAdminSections = isBranchLocked
        ? adminNavSections.map((sec) => ({
            ...sec,
            items: sec.items
              .filter((it) => it.to !== '/accounting/report')
              .map((it) => {
                if (it.to === '/campuses') return { ...it, label: 'Thông tin Cơ sở' };
                if (it.to === '/students') return { ...it, label: 'Hồ sơ Học sinh Cơ sở' };
                if (it.to === '/internal-notices') return { ...it, label: 'Thông báo Cơ sở' };
                return it;
              })
          }))
        : adminNavSections;
      return renderAccordionSections(
        effectiveAdminSections,
        adminOpenSections,
        toggleAdminSection,
        mobile ? 'Menu chức năng quản trị di động' : 'Menu chức năng quản trị',
        'admin-nav-accordion',
        mobile
      );
    }

    if (isPrincipal) {
      const isVP = isVicePrincipal(user);
      const targetSections = isVP ? vicePrincipalNavSections : principalNavSections;
      const validOpenIds = openSections.some((id) => targetSections.some((s) => s.id === id))
        ? openSections
        : targetSections.map((s) => s.id);
      return renderAccordionSections(
        targetSections,
        validOpenIds,
        toggleSection,
        isVP
          ? (mobile ? 'Menu phó hiệu trưởng di động' : 'Menu phó hiệu trưởng')
          : (mobile ? 'Menu hiệu trưởng di động' : 'Menu hiệu trưởng'),
        '',
        mobile
      );
    }

    if (isTeacher) {
      const targetSections = isSupervisorView ? generalSupervisorNavSections : teacherNavSections;
      const validTeacherOpenIds = teacherOpenSections.some((id) => targetSections.some((s) => s.id === id))
        ? teacherOpenSections
        : targetSections.map((s) => s.id);
      return renderAccordionSections(
        targetSections,
        validTeacherOpenIds,
        toggleTeacherSection,
        mobile ? 'Menu chức năng giáo viên di động' : 'Menu chức năng giáo viên',
        'teacher-nav-accordion',
        mobile
      );
    }

    if (isAccountant) {
      return renderAccordionSections(
        accountantNavSections,
        accountantOpenSections,
        toggleAccountantSection,
        mobile ? 'Menu chức năng kế toán di động' : 'Menu chức năng kế toán',
        'accountant-nav-accordion',
        mobile
      );
    }

    if (isGuard) {
      if (isSupportNonSecurityView) {
        const validSupportOpenIds = guardOpenSections.some((id) => supportStaffNavSections.some((s) => s.id === id))
          ? guardOpenSections
          : supportStaffNavSections.map((s) => s.id);
        return renderAccordionSections(
          supportStaffNavSections,
          validSupportOpenIds,
          toggleGuardSection,
          mobile ? 'Menu nhân viên vận hành di động' : 'Menu nhân viên vận hành',
          'guard-nav-accordion',
          mobile
        );
      }
      return renderAccordionSections(
        guardNavSections,
        guardOpenSections,
        toggleGuardSection,
        mobile ? 'Menu chức năng bảo vệ di động' : 'Menu chức năng bảo vệ',
        'guard-nav-accordion',
        mobile
      );
    }

    if (isChef) {
      const targetChefSections = isKitchenHelperView ? kitchenHelperNavSections : chefNavSections;
      const validChefOpenIds = chefOpenSections.some((id) => targetChefSections.some((s) => s.id === id))
        ? chefOpenSections
        : targetChefSections.map((s) => s.id);
      return renderAccordionSections(
        targetChefSections,
        validChefOpenIds,
        toggleChefSection,
        mobile ? 'Menu chức năng bếp ăn di động' : 'Menu chức năng bếp ăn',
        'chef-nav-accordion',
        mobile
      );
    }

    if (isHr) {
      return renderAccordionSections(
        hrNavSections,
        hrOpenSections,
        toggleHrSection,
        mobile ? 'Menu chức năng nhân sự di động' : 'Menu chức năng nhân sự',
        'hr-nav-accordion',
        mobile
      );
    }

    if (isParent) {
      return renderAccordionSections(
        parentNavSections,
        parentOpenSections,
        toggleParentSection,
        mobile ? 'Menu phụ huynh di động' : 'Menu phụ huynh',
        'parent-nav-accordion',
        mobile
      );
    }

    const activeFlatItemTo = resolveActiveNavItemTo(navItems, location.pathname, location.search);

    return (
      <>
        <p className="nav-label">QUẢN LÝ THEO CHỦ ĐỀ</p>
        {navItems.map((item) => {
          const isActive = item.to === activeFlatItemTo;
          const itemTheme = `nav-link-theme-${item.theme || 'system'}`;
          return (
            <NavLink
              to={item.to}
              key={item.to}
              aria-current={isActive ? 'page' : undefined}
              className={() => `nav-link ${itemTheme} ${isActive ? 'active' : ''}`.trim()}
              onClick={mobile ? () => setMobileNavOpen(false) : undefined}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.to === '/messages' && chatUnread.total > 0 && (
                <span className="nav-chat-count">
                  {chatUnread.total > 99 ? '99+' : chatUnread.total}
                </span>
              )}
            </NavLink>
          );
        })}
      </>
    );
  };

  const hasSuperAdminReturn = Boolean(localStorage.getItem('superadmin_token'));
  const returnToMultiSchoolConsole = () => {
    const superToken = localStorage.getItem('superadmin_token');
    const superUserRaw = localStorage.getItem('superadmin_user');
    if (superToken) {
      localStorage.setItem('token', superToken);
    }
    if (superUserRaw) {
      localStorage.setItem('user', superUserRaw);
    }
    localStorage.removeItem('tenant');
    window.dispatchEvent(new Event('user-updated'));
    window.dispatchEvent(new Event('tenant-updated'));
    navigate('/multi-school', { replace: true });
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Bỏ qua lỗi kết nối khi logout
    } finally {
      const wasSuperAdminSession = Boolean(localStorage.getItem('superadmin_token'));
      setUser(null);
      setTenant(null);
      localStorage.removeItem('superadmin_token');
      localStorage.removeItem('superadmin_user');
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      localStorage.removeItem('tenant');
      if (wasSuperAdminSession) {
        localStorage.removeItem('last_school_code');
      }
      navigate('/login', { replace: true });
    }
  };

  return (
    <div className="app-shell">
      {/* Mobile Drawer Overlay */}
      {mobileNavOpen && (
        <div className="mobile-nav-backdrop" onClick={() => setMobileNavOpen(false)} role="presentation">
          <aside className="sidebar mobile-sidebar" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-sidebar-header">
              <NavLink to={homePath} className="brand" onClick={() => setMobileNavOpen(false)} aria-label="Kindexa – Hệ thống Quản lý Mầm non">
                <HoaNangBrandMark title="Kindexa" subtitle="Mầm Non · Nuôi dưỡng" iconSize={42} />
              </NavLink>
              <button type="button" className="mobile-nav-close" onClick={() => setMobileNavOpen(false)} aria-label="Đóng menu">
                <Icon name="close" size={20} />
              </button>
            </div>
            {tenant && (
              <div className="school-tenant-badge" title={`Trường học: ${tenant.name || tenant.code} · ${sidebarCampusSubline}`}>
                <span className="tenant-status-dot" />
                <div className="tenant-info-text">
                  <span className="tenant-school-name">{tenant.name || tenant.code}</span>
                  <span className="tenant-school-code">{sidebarCampusSubline}</span>
                </div>
              </div>
            )}
            {hasSuperAdminReturn && (
              <div className="vendor-campus-switcher">
                <button type="button" className="superadmin-switch-btn" onClick={returnToMultiSchoolConsole}>
                  <Icon name="shield" size={14} /> ← Về Trung tâm SuperAdmin
                </button>
              </div>
            )}
            <nav className="sidebar-nav" aria-label="Điều hướng chính di động">
              {renderNavigation(true)}
            </nav>
            <div className="sidebar-bottom">
              {user?.role && user.role !== 'parent' && (
                <NavLink
                  to="/profile"
                  onClick={() => setMobileNavOpen(false)}
                  className={({ isActive }) => `sidebar-personal-shortcut ${isActive ? 'active' : ''}`.trim()}
                  title={
                    isAdmin
                      ? 'Mở Thông tin & Bảo mật tài khoản Quản trị viên'
                      : 'Mở Hồ sơ cá nhân, Chấm công, Nghỉ phép, Lịch phân công & Phiếu lương của tôi'
                  }
                >
                  <span className="sidebar-personal-shortcut-label">
                    <Icon name="users" size={16} />
                    <span>{isAdmin ? 'Tài khoản & Bảo mật Admin' : 'Hồ sơ & Tiện ích cá nhân'}</span>
                  </span>
                  <Icon name="chevronRight" size={14} />
                </NavLink>
              )}
              <button
                type="button"
                data-no-progress="true"
                onClick={() => {
                  setMobileNavOpen(false);
                  setShowLegalModal(true);
                }}
                style={{
                  width: '100%',
                  marginBottom: '8px',
                  padding: '7px 10px',
                  borderRadius: '10px',
                  border: '1px solid #D9CEB2',
                  background: '#FAF3DF',
                  color: '#1B6B32',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  cursor: 'pointer'
                }}
              >
                <Icon name="shield" size={14} />
                <span>Điều khoản &amp; Bảo mật dữ liệu</span>
              </button>
              <button type="button" className="sidebar-logout" onClick={logout} title="Đăng xuất khỏi hệ thống">
                <Icon name="logout" size={17} />
                <span>Đăng xuất</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Persistent Sidebar */}
      <aside className="sidebar desktop-sidebar">
        <NavLink to={homePath} className="brand" aria-label="Kindexa – Hệ thống Quản lý Mầm non">
          <HoaNangBrandMark title="Kindexa" subtitle="Mầm Non · Nuôi dưỡng" iconSize={44} />
        </NavLink>
        {tenant && (
          <div className="school-tenant-badge" title={`Trường học: ${tenant.name || tenant.code} · ${sidebarCampusSubline}`}>
            <span className="tenant-status-dot" />
            <div className="tenant-info-text">
              <span className="tenant-school-name">{tenant.name || tenant.code}</span>
              <span className="tenant-school-code">{sidebarCampusSubline}</span>
            </div>
          </div>
        )}
        {hasSuperAdminReturn && (
          <div className="vendor-campus-switcher">
            <button type="button" className="superadmin-switch-btn" onClick={returnToMultiSchoolConsole}>
              <Icon name="shield" size={14} /> ← Về Trung tâm SuperAdmin
            </button>
          </div>
        )}
        <nav ref={navRef} className="sidebar-nav" aria-label="Điều hướng chính">
          {renderNavigation()}
        </nav>
        <div className="sidebar-bottom">
          {user?.role && user.role !== 'parent' && (
            <NavLink
              to="/profile"
              className={({ isActive }) => `sidebar-personal-shortcut ${isActive ? 'active' : ''}`.trim()}
              title={
                isAdmin
                  ? 'Mở Thông tin & Bảo mật tài khoản Quản trị viên'
                  : 'Mở Hồ sơ cá nhân, Chấm công vào/ra ca, Nghỉ phép, Lịch phân công & Phiếu lương của tôi'
              }
            >
              <span className="sidebar-personal-shortcut-label">
                <Icon name="users" size={16} />
                <span>{isAdmin ? 'Tài khoản & Bảo mật Admin' : 'Hồ sơ & Tiện ích cá nhân'}</span>
              </span>
              <Icon name="chevronRight" size={14} />
            </NavLink>
          )}
          <button
            type="button"
            data-no-progress="true"
            onClick={() => setShowLegalModal(true)}
            title="Xem Điều khoản dịch vụ SaaS & Chính sách bảo vệ dữ liệu cá nhân (Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP)"
            style={{
              width: '100%',
              marginBottom: '8px',
              padding: '7px 10px',
              borderRadius: '10px',
              border: '1px solid #D9CEB2',
              background: '#FAF3DF',
              color: '#1B6B32',
              fontSize: '11.5px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <Icon name="shield" size={14} />
            <span>Điều khoản &amp; Bảo mật dữ liệu</span>
          </button>
          <button type="button" className="sidebar-logout" onClick={logout} title="Đăng xuất khỏi hệ thống">
            <Icon name="logout" size={17} />
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar">
          <div className="topbar-copy">
            <button type="button" className="mobile-menu-toggle" onClick={() => setMobileNavOpen(true)} aria-label="Mở menu điều hướng">
              <Icon name="menu" size={20} />
            </button>
            <div className="topbar-heading-stack">
              <div className="topbar-title-inline">
                {isPersistentLayout ? (
                  <div ref={setTitleSlot} className="topbar-title-slot" />
                ) : (
                  <h1 title={typeof title === 'string' ? title : undefined}>{title}</h1>
                )}
                {tenant && (
                  <span className="topbar-tenant-tag" title={`Trường học: ${tenant.name || tenant.code} · ${sidebarCampusSubline}`}>
                    <Icon name="shield" size={12} />
                    {tenant.code}
                    {isBranchLocked && (userCampusName || userCampusCode)
                      ? ` · ${userCampusName || userCampusCode}`
                      : user?.role !== 'parent' && Array.isArray(tenant.campuses) && tenant.campuses.length > 1
                        ? ' · Toàn trường'
                        : ''}
                  </span>
                )}
              </div>
              {isPersistentLayout ? (
                <div ref={setSubtitleSlot} className="topbar-subtitle-slot" />
              ) : (
                subtitle && (
                  <p className="page-subtitle" title={typeof subtitle === 'string' ? subtitle : undefined}>
                    {subtitle}
                  </p>
                )
              )}
            </div>
          </div>
          <div className="topbar-actions">
            {isPersistentLayout ? (
              <div ref={setActionsSlot} className="topbar-page-actions-slot" />
            ) : (
              actions
            )}
            <div className="topbar-utility-group">
              <button
                type="button"
                className="topbar-guide-btn"
                data-no-progress="true"
                onClick={() => setShowGuideModal(true)}
                title="Mở cẩm nang hướng dẫn thao tác & giải thích các trường thông tin cần nhập trên trang này"
              >
                <span className="topbar-guide-qmark" aria-hidden="true">?</span>
                <span>Hướng dẫn</span>
              </button>
              <div className="notification-menu" ref={notificationMenuRef}>
                <button className="icon-button" aria-label={`Thông báo${totalUnread ? `, ${totalUnread} chưa đọc` : ''}`} onClick={toggleNotifications}>
                  <Icon name="bell" />{totalUnread > 0 && <span className="notification-count">{totalUnread > 99 ? '99+' : totalUnread}</span>}
                </button>
                {showNotifications && (
                  <div className="notification-popover">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong>Thông báo nhà trường</strong>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        {totalUnread > 0 && <span>{totalUnread} chưa đọc</span>}
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: '#237B3D',
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: 'pointer',
                              padding: 0
                            }}
                            onClick={async () => {
                              try {
                                await api.patch('/notifications/read-all');
                                setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
                                setUnreadCount(0);
                              } catch {
                                // Bỏ qua nếu lỗi mạng tạm thời
                              }
                            }}
                          >
                            Đọc tất cả
                          </button>
                        )}
                      </div>
                    </div>
                    {chatUnread.data.length > 0 && (
                      <>
                        <div className="notification-group-label">TIN NHẮN</div>
                        {chatUnread.data.map((item) => (
                          <button key={item.conversationId} className="chat-alert unread" onClick={() => openChatAlert(item)}>
                            <strong>Bạn có {item.count} tin nhắn từ {user?.role === 'teacher' ? 'phụ huynh' : 'giáo viên'} {item.senderName}</strong>
                            <small>Về bé {item.studentName} · Nhấn để xem và đánh dấu đã đọc</small>
                            <span className="chat-unread-dot" />
                          </button>
                        ))}
                      </>
                    )}
                    {notifications.length > 0 && chatUnread.data.length > 0 && <div className="notification-group-label">THÔNG BÁO KHÁC</div>}
                    {notifications.length ? (
                      notifications.map((item) => (
                        <button key={item._id} className={`${item.isRead ? '' : 'unread'} ${item.metadata?.priority === 'high' ? 'priority' : ''}`.trim()} onClick={() => openNotification(item)}>
                          <strong>{item.metadata?.priority === 'high' ? '[Quan trọng] ' : ''}{item.title}</strong>
                          <small>{item.message}</small>
                        </button>
                      ))
                    ) : chatUnread.data.length === 0 && <p>Chưa có thông báo mới.</p>}
                  </div>
                )}
              </div>
              <NavLink
                to={user?.role === 'parent' ? '/parent-settings' : '/profile'}
                className={({ isActive }) =>
                  `topbar-profile topbar-profile-role-${user?.role || 'default'} ${isActive ? 'active' : ''}`.trim()
                }
                title={
                  user?.role === 'parent'
                    ? 'Mở Hồ sơ cá nhân & Cài đặt tài khoản'
                    : 'Mở Hồ sơ cá nhân, Chấm công, Nghỉ phép, Lịch phân công, Lương & Bảo mật'
                }
              >
                <span className={`topbar-profile-avatar topbar-avatar-${user?.role || 'default'}`} aria-hidden="true">
                  <span>{displayName.charAt(0).toUpperCase()}</span>
                  <i className="topbar-profile-status-dot" />
                </span>
                <span className="topbar-profile-meta">
                  <strong className="topbar-profile-name">{displayName}</strong>
                  <small className="topbar-profile-role">
                    <i className="topbar-role-dot" aria-hidden="true" />
                    <span>{roleLabel}</span>
                  </small>
                </span>
                <span className="topbar-profile-chevron" aria-hidden="true">
                  <Icon name="chevronRight" size={14} />
                </span>
              </NavLink>
            </div>
          </div>
        </header>
        {hasSuperAdminReturn && (
          <div
            role="region"
            aria-label="Phiên hỗ trợ kỹ thuật Super Admin"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              padding: '8px 24px',
              background: '#ECFDF5',
              borderBottom: '1px solid #A7F3D0',
              color: '#065F46',
              fontSize: '13px',
              fontWeight: 600
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Icon name="shield" size={15} />
              <span>
                Đang trong <strong>Phiên hỗ trợ kỹ thuật</strong> tại{' '}
                <strong>{tenant?.name || tenant?.code || 'trường thành viên'}</strong>
              </span>
            </span>
            <button
              type="button"
              onClick={returnToMultiSchoolConsole}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 12px',
                borderRadius: '8px',
                border: '1px solid #059669',
                background: '#059669',
                color: '#FFFFFF',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Icon name="arrowLeft" size={14} />
              <span>Quay về Quản trị Đa trường</span>
            </button>
          </div>
        )}
        {systemBanner?.enabled && systemBanner?.message && (
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '10px 24px',
              fontSize: '13.5px',
              fontWeight: 600,
              background:
                systemBanner.level === 'critical'
                  ? '#fef2f2'
                  : systemBanner.level === 'warning'
                    ? '#fffbeb'
                    : '#F2FCE2',
              color:
                systemBanner.level === 'critical'
                  ? '#991b1b'
                  : systemBanner.level === 'warning'
                    ? '#92400e'
                    : '#18622D',
              borderBottom:
                systemBanner.level === 'critical'
                  ? '1px solid #fecaca'
                  : systemBanner.level === 'warning'
                    ? '1px solid #fde68a'
                    : '1px solid #BCE784'
            }}
          >
            <Icon name="alertCircle" size={16} />
            <span>
              <strong>Thông báo từ Hệ thống Trung tâm:</strong> {systemBanner.message}
            </span>
          </div>
        )}
        <TwoFactorRecommendationBanner user={user} />
        <div className="page-content">
          {user?.mustChangePassword ? (
            <div className="content-card" style={{ padding: '42px 24px', textAlign: 'center', color: '#475569' }}>
              Vui lòng hoàn tất thiết lập mật khẩu cá nhân của bạn ở hộp thoại bảo mật để bắt đầu làm việc.
            </div>
          ) : isPersistentLayout ? (
            <AppShellSlotContext.Provider value={slotContextValue}>
              <AppErrorBoundary inline resetKey={`${location.pathname}${location.search}`}>
                <Suspense
                  fallback={
                    <div className="inline-loader" style={{ borderRadius: '16px' }}>
                      <span className="loading-orb" />
                      Đang mở trang...
                    </div>
                  }
                >
                  <div key={location.pathname} className="route-view-transition">
                    {children}
                  </div>
                </Suspense>
              </AppErrorBoundary>
            </AppShellSlotContext.Provider>
          ) : (
            <AppErrorBoundary inline resetKey={`${location.pathname}${location.search}`}>
              {children}
            </AppErrorBoundary>
          )}
        </div>

        {/* HỘP THÔNG BÁO TIẾNG VIỆT THỜI GIAN THỰC KHI TRẺ / NHÂN SỰ QUÉT MẶT TẠI CỔNG */}
        {liveToasts.length > 0 && (
          <div className="hn-live-toast-stack" role="region" aria-label="Thông báo điểm danh trực tiếp">
            {liveToasts.map((toast) => (
              <div key={toast.id} className={`hn-live-toast hn-live-toast-${toast.tone || 'success'}`}>
                <div className="hn-live-toast-head">
                  <strong>{toast.title || 'Điểm danh trực tiếp tại cổng'}</strong>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="hn-live-sound-btn"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      onClick={toggleLiveSound}
                      title={liveSoundEnabled ? 'Đang bật chuông báo nhẹ (Bấm để tắt tiếng)' : 'Đang tắt tiếng chuông (Bấm để bật)'}
                    >
                      <Icon name={liveSoundEnabled ? 'volume2' : 'volumeX'} size={13} />
                      <span>{liveSoundEnabled ? 'Chuông' : 'Tắt tiếng'}</span>
                    </button>
                    <button
                      type="button"
                      className="hn-live-close-btn"
                      onClick={() => setLiveToasts((prev) => prev.filter((x) => x.id !== toast.id))}
                      aria-label="Đóng thông báo"
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <p>{toast.message}</p>
              </div>
            ))}
          </div>
        )}
        <RoleFeatureGuideModal
          open={showGuideModal}
          onClose={() => setShowGuideModal(false)}
          currentPathname={location.pathname}
          currentRole={user?.role || 'admin'}
        />
        <LegalComplianceModal
          isOpen={showLegalModal}
          onClose={() => setShowLegalModal(false)}
        />
        <FirstLoginPasswordModal
          user={user}
          onCompleted={(updatedUser) => {
            setUser(updatedUser);
          }}
          onLogout={logout}
        />
      </main>
    </div>
  );
}

/**
 * Khung điều hướng cố định (Persistent Layout Route) bọc quanh toàn bộ các route đăng nhập.
 * Giữ Sidebar & Topbar không bao giờ bị hủy/tạo lại khi đổi trang, triệt tiêu hoàn toàn hiện tượng nhấp nháy.
 */
export function PersistentAppShell() {
  if (!localStorage.getItem('token')) {
    return <Navigate to="/login" replace />;
  }
  return (
    <ShellFrame isPersistentLayout>
      <Outlet />
    </ShellFrame>
  );
}

/**
 * Thành phần khai báo tiêu đề/hành động của từng màn hình.
 * Khi nằm trong PersistentAppShell, chỉ cập nhật Topbar qua Portal và trả về nội dung trang mượt mà;
 * khi render độc lập (ví dụ trong kiểm thử đơn lẻ), tự động fallback về ShellFrame đầy đủ.
 */
export default function AppShell({ title, subtitle, actions, children }) {
  const slots = useContext(AppShellSlotContext);
  if (slots) {
    return (
      <>
        {slots.titleSlot &&
          createPortal(<h1 title={typeof title === 'string' ? title : undefined}>{title}</h1>, slots.titleSlot)}
        {slots.subtitleSlot &&
          createPortal(
            subtitle ? (
              <p className="page-subtitle" title={typeof subtitle === 'string' ? subtitle : undefined}>
                {subtitle}
              </p>
            ) : null,
            slots.subtitleSlot
          )}
        {slots.actionsSlot && createPortal(actions || null, slots.actionsSlot)}
        {children}
      </>
    );
  }

  return (
    <ShellFrame title={title} subtitle={subtitle} actions={actions}>
      {children}
    </ShellFrame>
  );
}
