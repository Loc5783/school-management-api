/* eslint-disable react-hooks/set-state-in-effect */
import { confirmAction } from '../utils/confirmDialog';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import api from "../api/axiosConfig";
import { getNotificationsDeduped } from "../api/notifications";
import { cancelLeaveRequest, createLeaveRequest, getLeaveRequests } from "../api/attendance";
import AppShell from "../components/AppShell";
import { HoaNangEmptyState } from "../components/KindexaBrandAssets";
import Icon from "../components/Icon";
import DatePickerInput from "../components/ui/DatePickerInput";
import SkeletonState from "../components/ui/SkeletonState";
import { formatVietnamDate } from "../utils/dateHelpers";
import NutritionBalanceWidget from "../components/NutritionBalanceWidget";
import NutritionLegalReferenceModal from "../components/NutritionLegalReferenceModal";
import { summarizeDayNutrition, summarizeWeekNutrition } from "../utils/nutritionAnalytics";
import { useModalIsolation } from "../utils/nutritionHelpers";
import { HOA_NANG_ASSETS } from "../constants/kindexaDesignTokens";
import { getStoredTenant } from "../utils/storage";
import { isTenantModuleEnabled } from "../utils/tenantModules";
import { ETHNICITY_OPTIONS, PICKER_RELATION_OPTIONS, formatPickerRelationLabel } from "../utils/preschoolOptions";
import {
  HEALTH_DECLARATION_STATUS,
  getEffectiveStudentAllergies,
  getEffectiveStudentDisease,
  isNegativeHealthValue,
  normalizeAllergiesDeclaration,
  normalizeDietaryDeclaration,
  normalizeMedicalDeclaration,
  resolveStudentHealthStatuses,
} from "../utils/healthDeclarationNormalizer";
import {
  formatSingleAllergyDisplay,
  formatStudentAllergyLabels,
  isStandardAllergenCode,
} from "../utils/allergenFormatter";
import {
  formatParentSafeLunch,
  formatParentSafeMealItems,
} from "../components/parent/parentSafeMealResolver";

const attendanceText = {
  present: "Có mặt",
  absent: "Vắng",
  late: "Đi muộn",
  absent_permission: "Có phép",
};
const leaveText = {
  pending: "Đang chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Từ chối",
  cancelled: "Đã hủy",
};
const dateText = (value) => formatVietnamDate(value, "—");
const money = (value) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(value || 0);
const mealItems = (meal) => {
  const m = meal || {};
  if (Array.isArray(meal)) return meal;
  if (Array.isArray(m.items)) return m.items;
  if (m.dishName) return [m];
  return [];
};
const DAY_LABELS_VI = {
  monday: "Thứ Hai",
  tuesday: "Thứ Ba",
  wednesday: "Thứ Tư",
  thursday: "Thứ Năm",
  friday: "Thứ Sáu",
  saturday: "Thứ Bảy",
  sunday: "Chủ Nhật",
};
const formatMenuDayTitle = (day) => {
  const dayLabel = DAY_LABELS_VI[String(day?.dayOfWeek || "").toLowerCase()] || day?.dayOfWeek || "";
  if (!day?.date) return dayLabel || "Ngày học";
  const formattedDate = formatVietnamDate(day.date, "");
  if (!formattedDate) return dayLabel || "Ngày học";
  return dayLabel ? `${dayLabel} · ${formattedDate}` : formattedDate;
};
const vnDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const today = () => vnDateFormatter.format(new Date());
const nextSchoolWeekdayYmd = (baseYmd = today()) => {
  const m = String(baseYmd || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return baseYmd;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (d.getDay() === 6) d.setDate(d.getDate() + 2);
  else if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const toSchoolDateKey = (value) => {
  if (!value) return "";
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? raw.slice(0, 10) : vnDateFormatter.format(parsed);
};
const parentAllergens = [
  ["gluten", "Gluten / lúa mì"], ["crustacean", "Tôm, cua / giáp xác"],
  ["fish", "Cá"], ["egg", "Trứng"], ["milk", "Sữa"],
  ["peanut", "Đậu phộng / lạc"], ["soy", "Đậu nành"],
  ["sesame", "Mè / vừng"], ["tree_nut", "Các loại hạt"], ["mollusc", "Nhuyễn thể"],
];
const dateInput = (value) => toSchoolDateKey(value);

/**
 * Sao chép chuỗi an toàn vào clipboard, tự động fallback qua textarea ẩn khi chạy trên HTTP mạng LAN.
 */
const copyTextSafely = async (text) => {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback sang document.execCommand bên dưới nếu trình duyệt từ chối quyền Clipboard API
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
};

export default function ParentPortal() {
  const location = useLocation();
  const navigate = useNavigate();
  const [tenant, setTenant] = useState(() => getStoredTenant());
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  useEffect(() => {
    const sync = () => setTenant(getStoredTenant());
    window.addEventListener("tenant-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("tenant-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const hasAttendance = isTenantModuleEnabled("attendance", tenant);
  const hasPickups = isTenantModuleEnabled("pickups", tenant);
  const hasFinance = isTenantModuleEnabled("finance", tenant);
  const hasNutrition = isTenantModuleEnabled("nutrition", tenant);
  const hasFeedback = isTenantModuleEnabled("feedback", tenant);
  const hasNotifications = isTenantModuleEnabled("notifications", tenant);
  const hasClassAnnouncements =
    isTenantModuleEnabled("daily_care", tenant) ||
    isTenantModuleEnabled("chat", tenant) ||
    hasNotifications;

  const allowedPortalTabs = useMemo(
    () => [
      "profile",
      ...(hasClassAnnouncements ? ["announcements"] : []),
      ...(hasAttendance ? ["attendance", "leave"] : []),
      ...(hasFinance ? ["finance"] : []),
      ...(hasNutrition ? ["menu"] : []),
    ],
    [hasClassAnnouncements, hasAttendance, hasFinance, hasNutrition],
  );

  const queryTab = new URLSearchParams(location.search).get("tab");
  const [activeTab, setActiveTab] = useState(() =>
    queryTab && ["profile", "announcements", "attendance", "leave", "finance", "menu"].includes(queryTab)
      ? queryTab
      : "profile",
  );

  useEffect(() => {
    if (queryTab && allowedPortalTabs.includes(queryTab)) {
      setActiveTab(queryTab);
    } else if (!allowedPortalTabs.includes(activeTab)) {
      setActiveTab("profile");
    }
  }, [queryTab, allowedPortalTabs, activeTab]);
  const [students, setStudents] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [data, setData] = useState({
    profile: null,
    attendance: [],
    invoices: [],
    menus: [],
    leaves: [],
    announcements: [],
    notifications: [],
    unreadNotificationTotal: 0,
    profileChangeRequests: [],
  });
  const [state, setState] = useState({ loading: true, error: "" });
  const [partialLoadWarning, setPartialLoadWarning] = useState(false);
  const [leaveSaving, setLeaveSaving] = useState(false);
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileNotice, setProfileNotice] = useState("");
  const [profileForm, setProfileForm] = useState({});
  const [onlinePaymentInvoice, setOnlinePaymentInvoice] = useState(null);
  const [copiedTransferMemo, setCopiedTransferMemo] = useState(false);
  const copyTimerRef = useRef(null);
  const [selectedMenuIdx, setSelectedMenuIdx] = useState(0);
  useModalIsolation(Boolean(onlinePaymentInvoice), () => {
    setCopiedTransferMemo(false);
    setOnlinePaymentInvoice(null);
  });

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);
  const [leaveNotice, setLeaveNotice] = useState("");
  const [leaveForm, setLeaveForm] = useState(() => {
    const defaultSchoolDay = nextSchoolWeekdayYmd(today());
    return {
      startDate: defaultSchoolDay,
      endDate: defaultSchoolDay,
      reason: "",
    };
  });
  const selected = useMemo(
    () => students.find((item) => item._id === selectedId),
    [students, selectedId],
  );
  const isOverview = location.pathname === "/parent-dashboard";
  const openPortalTab = (tab) => {
    const safeTab = allowedPortalTabs.includes(tab) ? tab : "profile";
    setActiveTab(safeTab);
    setProfileNotice("");
    setLeaveNotice("");
    setState((old) => (old.error ? { ...old, error: "" } : old));
    navigate(safeTab === "profile" ? "/parent-portal" : `/parent-portal?tab=${encodeURIComponent(safeTab)}`);
  };

  const loadChildren = useCallback(async () => {
    try {
      const res = await api.get("/students", {
        params: { status: "all", limit: 100, sortBy: "fullName" },
      });
      const list = res.data.data || [];
      setStudents(list);
      setSelectedId((current) => current || list[0]?._id || "");
      if (list.length === 0) {
        setState({ loading: false, error: "" });
      }
    } catch (err) {
      setState({
        loading: false,
        error: err.response?.data?.message || "Không thể tải hồ sơ của con.",
      });
    }
  }, []);
  const loadChildData = useCallback(async () => {
    if (!selected) return;
    setState((old) => ({ ...old, loading: true, error: "" }));
    setPartialLoadWarning(false);
    let hasSubSectionFailure = false;
    const handleSubApiError = (err) => {
      if (err?.response?.status !== 404) {
        hasSubSectionFailure = true;
      }
      return { data: { data: [] } };
    };
    try {
      const end = today();
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 30);
      const [
        profileRes,
        attendanceRes,
        invoiceRes,
        menuRes,
        leaveRes,
        announcementRes,
        notificationRes,
        profileRequestRes,
      ] = await Promise.all([
        api.get(`/students/${selected._id}`),
        hasAttendance
          ? api.get(`/attendance/student/${selected._id}`, {
              params: {
                startDate: vnDateFormatter.format(startDate),
                endDate: end,
              },
            }).catch(handleSubApiError)
          : Promise.resolve({ data: { data: [] } }),
        hasFinance
          ? api.get(`/finance/tuition/student/${selected._id}`).catch(handleSubApiError)
          : Promise.resolve({ data: { data: [] } }),
        hasNutrition
          ? api.get("/nutrition/menus", {
              params: { classroomId: selected.classroomId },
            }).catch(handleSubApiError)
          : Promise.resolve({ data: { data: [] } }),
        hasAttendance ? getLeaveRequests().catch(handleSubApiError) : Promise.resolve({ data: { data: [] } }),
        hasClassAnnouncements
          ? api.get("/class-communication/announcements", {
              params: { classroomId: selected.classroomId },
            }).catch(handleSubApiError)
          : Promise.resolve({ data: { data: [] } }),
        hasNotifications
          ? getNotificationsDeduped({ limit: 10 }).catch(handleSubApiError)
          : Promise.resolve({ data: { data: [], unread: 0 } }),
        hasFeedback
          ? api.get("/student-profile-change-requests", { params: { studentId: selected._id, limit: 10 } }).catch(handleSubApiError)
          : Promise.resolve({ data: { data: [] } }),
      ]);
      const leaves = (leaveRes.data.data || []).filter(
        (item) => String(item.studentId) === selected._id,
      );
      setData({
        profile: profileRes.data.data || selected,
        attendance: attendanceRes.data.data || [],
        invoices: invoiceRes.data.data || [],
        menus: menuRes.data.data || [],
        leaves,
        announcements: announcementRes.data.data || [],
        notifications: notificationRes.data.data || [],
        unreadNotificationTotal: Number(
          notificationRes.data?.unread ??
            (notificationRes.data?.data || []).filter((item) => !item.isRead).length
        ),
        profileChangeRequests: profileRequestRes.data.data || [],
      });
      setPartialLoadWarning(hasSubSectionFailure);
      setState({ loading: false, error: "" });
    } catch (err) {
      setPartialLoadWarning(false);
      setState({
        loading: false,
        error: err.response?.data?.message || "Không thể tải dữ liệu của con.",
      });
    }
  }, [selected, hasAttendance, hasFinance, hasNutrition, hasClassAnnouncements, hasNotifications, hasFeedback]);
  useEffect(() => {
    loadChildren();
  }, [loadChildren]);
  useEffect(() => {
    loadChildData();
  }, [loadChildData]);
  const [leaveNoticeTone, setLeaveNoticeTone] = useState("success");
  const submitLeave = async (event) => {
    event.preventDefault();
    if (!selected) return;
    setLeaveSaving(true);
    setLeaveNotice("");
    try {
      await createLeaveRequest({ studentId: selected._id, ...leaveForm });
      setLeaveNoticeTone("success");
      setLeaveNotice(
        "Đã gửi đơn xin nghỉ. Nhà trường sẽ phản hồi sau khi duyệt.",
      );
      setLeaveForm(() => {
        const defaultSchoolDay = nextSchoolWeekdayYmd(today());
        return { startDate: defaultSchoolDay, endDate: defaultSchoolDay, reason: "" };
      });
      await loadChildData();
    } catch (err) {
      setLeaveNoticeTone("error");
      setLeaveNotice(
        err.response?.data?.message || "Không thể gửi đơn xin nghỉ.",
      );
    } finally {
      setLeaveSaving(false);
    }
  };
  const handleCancelParentLeave = async (leaveId) => {
    if (!(await confirmAction("Bạn có chắc chắn muốn hủy đơn xin nghỉ phép đang chờ duyệt này không?"))) return;
    setLeaveSaving(true);
    setLeaveNotice("");
    try {
      const res = await cancelLeaveRequest(leaveId);
      setLeaveNoticeTone("success");
      setLeaveNotice(res.data?.message || "Đã hủy đơn xin nghỉ phép thành công.");
      await loadChildData();
    } catch (err) {
      setLeaveNoticeTone("error");
      setLeaveNotice(err.response?.data?.message || "Không thể hủy đơn xin nghỉ lúc này.");
    } finally {
      setLeaveSaving(false);
    }
  };
  const beginProfileEdit = () => {
    setProfileNotice("");
    const cleanChildAllergies = getEffectiveStudentAllergies(child);
    const cleanChildDisease = getEffectiveStudentDisease(child);
    const sevMap = {};
    const stdAllergens = [];
    const customVerbatim = [];
    cleanChildAllergies.forEach((item) => {
      if (isStandardAllergenCode(item?.allergen) && !item?.note) {
        const code = item.allergen.toLowerCase();
        stdAllergens.push(code);
        sevMap[code] = item.severity || "moderate";
      } else if (item?.allergen || item?.note) {
        customVerbatim.push(item);
      }
    });
    setProfileForm({
      fullName: child.fullName || "", birthDate: dateInput(child.birthDate), gender: child.gender || "male",
      address: child.address || "", nationality: child.nationality || "Việt Nam", ethnicity: child.ethnicity || "",
      birthPlace: child.birthPlace || "",
      healthInsuranceCode: child.healthInsuranceCode || "", bloodType: child.bloodType || "",
      allergens: stdAllergens,
      allergenSeverities: sevMap,
      preservedVerbatimAllergies: customVerbatim,
      diseaseName: cleanChildDisease?.name || "", diseaseDescription: cleanChildDisease?.description || cleanChildDisease?.note || "",
      emergencyName: child.emergencyContact?.name || "", emergencyPhone: child.emergencyContact?.phone || "",
      emergencyRelationship: child.emergencyContact?.relationship || "",
    });
    setProfileEditing(true);
  };
  const toggleParentAllergen = (allergen) => setProfileForm((old) => ({
    ...old,
    allergens: old.allergens?.includes(allergen) ? old.allergens.filter((item) => item !== allergen) : [...(old.allergens || []), allergen],
  }));
  const saveProfile = async (event) => {
    event.preventDefault(); setProfileSaving(true); setProfileNotice("");
    try {
      await api.post("/student-profile-change-requests", {
        studentId: selected._id,
        changes: {
        fullName: profileForm.fullName, birthDate: profileForm.birthDate, gender: profileForm.gender,
        address: profileForm.address, nationality: profileForm.nationality, ethnicity: profileForm.ethnicity,
        birthPlace: profileForm.birthPlace,
        healthInsuranceCode: (profileForm.healthInsuranceCode || "").trim().toUpperCase(),
        bloodType: profileForm.bloodType || "",
        allergies: normalizeAllergiesDeclaration([
          ...(profileForm.preservedVerbatimAllergies || []),
          ...(profileForm.allergens || []).map((allergen) => ({
            allergen,
            severity: profileForm.allergenSeverities?.[allergen] || "moderate",
          })),
        ]).allergies,
        disease: normalizeMedicalDeclaration({
          name: profileForm.diseaseName,
          description: profileForm.diseaseDescription,
        }).disease,
        emergencyContact: { name: profileForm.emergencyName, phone: profileForm.emergencyPhone, relationship: profileForm.emergencyRelationship },
        },
      });
      await loadChildData();
      setProfileEditing(false); setProfileNotice("Đã gửi yêu cầu cập nhật hồ sơ. Nhà trường sẽ phê duyệt trước khi áp dụng.");
    } catch (err) { setProfileNotice(err.response?.data?.message || "Không thể gửi yêu cầu cập nhật hồ sơ."); }
    finally { setProfileSaving(false); }
  };
  const activeInvoices = data.invoices.filter((item) => item.status !== "cancelled");
  const upcomingInvoices = activeInvoices.filter(
    (item) => (item.totalAmount || 0) > (item.paidAmount || 0),
  );
  const completedInvoices = activeInvoices.filter(
    (item) => (item.totalAmount || 0) <= (item.paidAmount || 0),
  );
  const child = data.profile || selected;
  const todayKey = today();
  const publishedMenus = useMemo(() => {
    const raw = Array.isArray(data.menus) ? data.menus : [];
    const pub = raw.filter((m) => !m.status || m.status === "published");
    return pub.length > 0 ? pub : raw;
  }, [data.menus]);
  const currentWeekMenuIdx = useMemo(() => {
    const idx = publishedMenus.findIndex((m) => {
      const s = toSchoolDateKey(m.startDate);
      const e = toSchoolDateKey(m.endDate);
      return s && e && s <= todayKey && todayKey <= e;
    });
    return idx >= 0 ? idx : 0;
  }, [publishedMenus, todayKey]);
  useEffect(() => {
    setSelectedMenuIdx(currentWeekMenuIdx);
  }, [selectedId, currentWeekMenuIdx]);
  const currentWeekMenu = publishedMenus[currentWeekMenuIdx] || publishedMenus[0] || null;
  const latestMenu = publishedMenus[selectedMenuIdx] || currentWeekMenu;
  const todayAttendance = data.attendance.find(
    (item) => (item.attendanceDateKey || toSchoolDateKey(item.attendDate)) === todayKey,
  );
  const pendingLeaves = data.leaves.filter((item) => item.status === "pending");
  const overdueInvoices = upcomingInvoices.filter(
    (item) => item.dueDate && toSchoolDateKey(item.dueDate) < todayKey,
  );
  const unreadNotifications = data.notifications.filter((item) => !item.isRead);
  const unreadNotificationCount = Math.max(
    Number(data.unreadNotificationTotal || 0),
    unreadNotifications.length
  );
  const menuForToday = useMemo(() => {
    const days = currentWeekMenu?.days || [];
    const byDate = days.find((day) => toSchoolDateKey(day.date) === todayKey);
    if (byDate) return byDate;
    const weekdayName = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Ho_Chi_Minh",
      weekday: "long",
    }).format(new Date()).toLowerCase();
    return days.find((day) => String(day.dayOfWeek || "").toLowerCase() === weekdayName) || null;
  }, [currentWeekMenu, todayKey]);
  const inDueInvoices = upcomingInvoices.filter(
    (item) => !item.dueDate || toSchoolDateKey(item.dueDate) >= todayKey,
  );
  const actionItems = [
    ...(hasFinance && overdueInvoices.length ? [{ type: "finance", icon: "money", title: `${overdueInvoices.length} phiếu thu học phí quá hạn`, detail: `Cần thanh toán ${money(overdueInvoices.reduce((sum, item) => sum + Math.max(0, (item.totalAmount || 0) - (item.paidAmount || 0)), 0))}.`, tab: "finance" }] : []),
    ...(hasFinance && !overdueInvoices.length && inDueInvoices.length ? [{ type: "finance", icon: "money", title: `Phiếu báo học phí kỳ ${inDueInvoices[0].period}`, detail: `Cần nộp ${money(inDueInvoices.reduce((sum, item) => sum + Math.max(0, (item.totalAmount || 0) - (item.paidAmount || 0)), 0))} (hạn ${dateText(inDueInvoices[0].dueDate)}).`, tab: "finance" }] : []),
    ...(hasAttendance && pendingLeaves.length ? [{ type: "leave", icon: "calendar", title: `${pendingLeaves.length} đơn xin nghỉ đang chờ duyệt`, detail: "Nhà trường sẽ phản hồi sau khi xét duyệt.", tab: "leave" }] : []),
    ...(hasNotifications && unreadNotificationCount > 0 ? [{ type: "notification", icon: "bell", title: `${unreadNotificationCount} thông báo chưa đọc`, detail: unreadNotifications[0]?.title || "Có thông tin mới từ nhà trường.", tab: unreadNotifications[0]?.type === "finance" && hasFinance ? "finance" : hasClassAnnouncements ? "announcements" : "profile" }] : []),
  ];
  return (
    <AppShell
      title={isOverview ? "Tổng quan phụ huynh" : "Cổng thông tin phụ huynh"}
      subtitle={isOverview ? "Theo dõi nhanh những việc cần xử lý và tình hình hôm nay của con." : "Theo dõi thông tin, điểm danh, thực đơn, học phí và gửi đơn xin nghỉ cho con."}
      actions={
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => navigate("/parent-settings")}
          >
            <Icon name="chat" size={16} /> Góp ý nhà trường
          </button>
        </div>
      }
    >
      {state.error && <div className="form-error">{state.error}</div>}
      {partialLoadWarning && !state.error && (
        <div
          className="notice notice-warning"
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            marginBottom: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flex: "1 1 280px" }}>
            <span className="notice-icon" aria-hidden="true" style={{ width: 22, height: 22, borderRadius: "50%", background: "#D97706", color: "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 12, flexShrink: 0 }}>!</span>
            <span style={{ color: "#78350F", fontSize: 13.5, fontWeight: 600 }}>Một số mục dữ liệu đang tải chậm, phụ huynh có thể bấm Làm mới để cập nhật đầy đủ.</span>
          </div>
          <button
            type="button"
            className="button button-secondary"
            disabled={state.loading}
            onClick={loadChildData}
            style={{ padding: "5px 12px", fontSize: 12.5 }}
          >
            <Icon name="refresh" size={14} /> Làm mới
          </button>
        </div>
      )}
      {students.length > 1 && (
        <section className="parent-child-switcher">
          {students.map((student) => (
            <button
              key={student._id}
              className={student._id === selectedId ? "active" : ""}
              onClick={() => {
                setSelectedId(student._id);
                setProfileEditing(false);
                setProfileNotice("");
                setLeaveNotice("");
                setPartialLoadWarning(false);
                setState((old) => (old.error ? { ...old, error: "" } : old));
              }}
            >
              <span className="student-avatar">
                {student.fullName?.charAt(0) || "B"}
              </span>
              <span>
                <strong>{student.fullName}</strong>
                <small>{student.currentClassName || "Chưa xếp lớp"}</small>
              </span>
            </button>
          ))}
        </section>
      )}
      {state.loading && (!selected || !data.profile) ? (
        <SkeletonState
          label="Đang đồng bộ hồ sơ, điểm danh và thực đơn của bé..."
          cards={3}
          rows={4}
        />
      ) : !selected ? (
        <div className="content-card">
          <HoaNangEmptyState
            variant="empty"
            title="Chưa có hồ sơ học sinh được liên kết"
            description="Vui lòng liên hệ nhà trường để xác minh thông tin phụ huynh và học sinh."
          />
        </div>
      ) : (
        <>
          <section className="parent-child-hero hn-parent-meadow-hero">
            <div style={{ display: "flex", alignItems: "center", gap: 14, flex: "1 1 280px", minWidth: 0 }}>
              <span className="student-avatar large" style={{ background: "linear-gradient(135deg, #2D8E47, #1E7034)", color: "#fff", flexShrink: 0 }}>
                {child.fullName?.charAt(0) || "B"}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p className="card-kicker">{child.studentCode} · {tenant?.name || "Kindexa"}</p>
                <h2>{child.fullName}</h2>
                <p>
                  {child.currentClassName || "Chưa xếp lớp"} ·{" "}
                  {child.gender === "female" ? "Nữ" : "Nam"} · Sinh ngày{" "}
                  {dateText(child.birthDate)}
                </p>
              </div>
            </div>

            {!isOverview && (
              <div className="parent-hero-quick-pills">
                {hasAttendance && (
                  <button type="button" className="parent-hero-stat-pill" onClick={() => openPortalTab("attendance")}>
                    <Icon name="attendance" size={15} />
                    <span>
                      Đi học 30 ngày: <b>{data.attendance.filter((item) => ["present", "late"].includes(item.status)).length}</b> ngày
                    </span>
                  </button>
                )}
                {hasFinance && (
                  <button type="button" className="parent-hero-stat-pill" onClick={() => openPortalTab("finance")}>
                    <Icon name="money" size={15} />
                    <span>
                      Học phí cần nộp:{" "}
                      <b>
                        {money(
                          upcomingInvoices.reduce(
                            (sum, item) => sum + Math.max(0, (item.totalAmount || 0) - (item.paidAmount || 0)),
                            0,
                          ),
                        )}
                      </b>
                    </span>
                  </button>
                )}
                {hasNutrition && (
                  <button type="button" className="parent-hero-stat-pill" onClick={() => openPortalTab("menu")}>
                    <Icon name="utensils" size={15} />
                    <span>
                      Thực đơn: <b>{latestMenu ? `Tuần ${latestMenu.weekNumber}` : "Chưa công bố"}</b>
                    </span>
                  </button>
                )}
              </div>
            )}

            <div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
              <span className="student-status enrolled">
                {{
                  enrolled: "Đang theo học",
                  active: "Đang theo học",
                  pending_admission: "Chờ nhập học",
                  temporarily_absent: "Tạm nghỉ / Bảo lưu",
                  withdrawn: "Đã thôi học",
                  transferred: "Đã chuyển trường",
                  graduated: "Đã tốt nghiệp",
                }[child.status] || "Đang theo học"}
              </span>
              <img
                className="hn-banner-mascot-art"
                src={HOA_NANG_ASSETS.illustrations3D.fullBody}
                alt=""
                width={64}
                height={64}
                loading="lazy"
                aria-hidden="true"
              />
            </div>
          </section>

          {isOverview && (
            <section className="parent-summary-grid">
              {hasAttendance && (
                <article style={{ cursor: "pointer" }} onClick={() => openPortalTab("attendance")}>
                  <span>
                    <Icon name="attendance" />
                  </span>
                  <div>
                    <small>Điểm danh 30 ngày</small>
                    <strong>
                      {data.attendance.filter((item) => ["present", "late"].includes(item.status)).length} ngày có mặt
                    </strong>
                  </div>
                </article>
              )}
              {hasFinance && (
                <article style={{ cursor: "pointer" }} onClick={() => openPortalTab("finance")}>
                  <span>
                    <Icon name="money" />
                  </span>
                  <div>
                    <small>Học phí cần theo dõi</small>
                    <strong>
                      {money(
                        upcomingInvoices.reduce(
                          (sum, item) => sum + Math.max(0, (item.totalAmount || 0) - (item.paidAmount || 0)),
                          0,
                        ),
                      )}
                    </strong>
                  </div>
                </article>
              )}
              {hasNutrition && (
                <article style={{ cursor: "pointer" }} onClick={() => openPortalTab("menu")}>
                  <span>
                    <Icon name="utensils" />
                  </span>
                  <div>
                    <small>Thực đơn bán trú</small>
                    <strong>{latestMenu ? `Tuần ${latestMenu.weekNumber}` : "Chưa công bố"}</strong>
                  </div>
                </article>
              )}
            </section>
          )}
          {isOverview ? (
            <section className="parent-dashboard">
              <article className="content-card parent-action-card">
                <div className="card-heading">
                  <div>
                    <p className="card-kicker">ƯU TIÊN HÔM NAY</p>
                    <h2>Việc phụ huynh cần xử lý</h2>
                  </div>
                  <span className={`parent-action-count ${actionItems.length ? "has-actions" : ""}`}>{actionItems.length}</span>
                </div>
                {actionItems.length ? (
                  <div className="parent-action-list">
                    {actionItems.map((item) => <button type="button" key={item.type} className={`parent-action-item ${item.type}`} onClick={() => openPortalTab(item.tab)}>
                      <span><Icon name={item.icon} size={18} /></span><div><strong>{item.title}</strong><small>{item.detail}</small></div><Icon name="chevronRight" size={17} />
                    </button>)}
                  </div>
                ) : (
                  <div style={{ display: "grid", gap: 14, padding: "20px 22px 22px" }}>
                    <div className="parent-all-clear" style={{ padding: 0 }}>
                      <span><Icon name="check" size={20} /></span>
                      <div>
                        <strong>Hôm nay chưa có việc nào cần xử lý</strong>
                        <p>Các thông báo học phí, phản hồi đơn xin nghỉ và tin mới từ giáo viên sẽ hiển thị ngay tại đây.</p>
                      </div>
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                        gap: 10,
                        paddingTop: 14,
                        borderTop: "1px solid #ECE2C6"
                      }}
                    >
                      <div style={{ padding: "11px 13px", borderRadius: 11, background: "#FAF6EA", border: "1px solid #E5D9BE" }}>
                        <small style={{ display: "block", fontSize: 12, fontWeight: 800, color: "#475569" }}>MÃ HỌC SINH &amp; LỚP</small>
                        <strong style={{ display: "block", marginTop: 3, fontSize: 14.5, color: "#0F172A" }}>
                          {child.studentCode} · {child.currentClassName || "Chưa xếp lớp"}
                        </strong>
                      </div>
                      <div style={{ padding: "11px 13px", borderRadius: 11, background: "#FAF6EA", border: "1px solid #E5D9BE" }}>
                        <small style={{ display: "block", fontSize: 12, fontWeight: 800, color: "#475569" }}>LIÊN HỆ KHẨN CẤP</small>
                        <strong style={{ display: "block", marginTop: 3, fontSize: 14.5, color: "#0F172A" }}>
                          {child.emergencyContact?.name || "Chưa cập nhật"}
                          {child.emergencyContact?.phone ? ` · ${child.emergencyContact.phone}` : ""}
                        </strong>
                      </div>
                    </div>
                  </div>
                )}
              </article>
              <div className="parent-dashboard-side">
                <article className="content-card parent-today-card">
                  <div className="card-heading"><div><p className="card-kicker">TÌNH HÌNH HÔM NAY</p><h2>{child.fullName}</h2></div></div>
                  <div className="parent-today-list">
                    {hasAttendance && (
                      <div><span className={`parent-today-icon ${["present", "late"].includes(todayAttendance?.status) ? "good" : ""}`}><Icon name="attendance" size={16} /></span><p><small>Điểm danh</small><strong>{todayAttendance ? (attendanceText[todayAttendance.status] || todayAttendance.status) : "Chưa có dữ liệu"}</strong></p></div>
                    )}
                    {hasNutrition && (
                      <div>
                        <span className="parent-today-icon warm"><Icon name="utensils" size={16} /></span>
                        <p>
                          <small>Bữa trưa &amp; Năng lượng ngày</small>
                          {(() => {
                            if (!menuForToday) return <strong>Chưa công bố</strong>;
                            const safeTodayLunch = formatParentSafeLunch({
                              lunch: menuForToday.lunch,
                              student: child,
                              menuDoc: currentWeekMenu,
                              dayOfWeek: menuForToday.dayOfWeek,
                            });
                            return (
                              <>
                                <strong>{safeTodayLunch.text || "Đã có thực đơn"}</strong>
                                {safeTodayLunch.substitutions.length > 0 && (
                                  <small style={{ display: "block", color: "#B45309", fontWeight: 700, marginTop: 2 }}>
                                    ✓ Đã áp dụng khay riêng an toàn theo hồ sơ dị ứng của bé
                                  </small>
                                )}
                              </>
                            );
                          })()}
                          {menuForToday && (() => {
                            const todayNut = summarizeDayNutrition(menuForToday);
                            return todayNut.calories > 0 ? (
                              <small style={{ display: "block", color: "#1E6A34", fontWeight: 700, marginTop: 2 }}>
                                {todayNut.calories} Kcal · Đạm {todayNut.protein}g · Béo {todayNut.fat}g · Bột {todayNut.carbs}g
                              </small>
                            ) : null;
                          })()}
                        </p>
                      </div>
                    )}
                    <div><span className="parent-today-icon purple"><Icon name="classes" size={16} /></span><p><small>Lớp học</small><strong>{child.currentClassName || "Chưa xếp lớp"}</strong></p></div>
                  </div>
                </article>
                <article className="content-card parent-quick-card">
                  <p className="card-kicker">TRUY CẬP NHANH</p>
                  <div>
                    <button type="button" onClick={() => openPortalTab("profile")}><Icon name="students" size={16} /> Hồ sơ bé</button>
                    {hasAttendance && <button type="button" onClick={() => openPortalTab("leave")}><Icon name="calendar" size={16} /> Xin nghỉ</button>}
                    {hasNutrition && <button type="button" onClick={() => openPortalTab("menu")}><Icon name="utensils" size={16} /> Thực đơn</button>}
                    {hasFinance && <button type="button" onClick={() => openPortalTab("finance")}><Icon name="money" size={16} /> Học phí</button>}
                  </div>
                </article>
              </div>
              {hasNotifications && (
                <article className="content-card parent-notification-card">
                  <div className="card-heading"><div><p className="card-kicker">THÔNG TIN MỚI</p><h2>Thông báo gần đây</h2></div>{hasClassAnnouncements && <button type="button" className="button button-secondary" onClick={() => openPortalTab("announcements")}>Xem thông báo lớp</button>}</div>
                  {data.notifications.length ? (
                    <div className="parent-dashboard-notifications">
                      {data.notifications.slice(0, 4).map((item) => (
                        <button
                          type="button"
                          key={item._id}
                          className={item.isRead ? "" : "unread"}
                          onClick={() =>
                            openPortalTab(
                              item.type === "finance" && hasFinance
                                ? "finance"
                                : item.type === "attendance" && hasAttendance
                                  ? "attendance"
                                  : hasClassAnnouncements
                                    ? "announcements"
                                    : "profile"
                            )
                          }
                        >
                          <span>
                            <Icon name={item.type === "finance" ? "money" : item.type === "attendance" ? "attendance" : "bell"} size={16} />
                          </span>
                          <div>
                            <strong>{item.title}</strong>
                            <small>{item.message}</small>
                          </div>
                          {!item.isRead && <i aria-label="Chưa đọc" />}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-state compact">Chưa có thông báo mới từ nhà trường.</div>
                  )}
                </article>
              )}
            </section>
          ) : <>
          <nav className="parent-portal-tabs" aria-label="Chức năng dành cho phụ huynh">
            {[
              ["profile", "students", "Hồ sơ của con"],
              ...(hasClassAnnouncements ? [["announcements", "bell", "Thông báo lớp"]] : []),
              ...(hasAttendance ? [["attendance", "attendance", "Điểm danh"], ["leave", "calendar", "Xin nghỉ & phản hồi"]] : []),
              ...(hasFinance ? [["finance", "money", "Học phí"]] : []),
              ...(hasNutrition ? [["menu", "utensils", "Thực đơn bán trú"]] : []),
            ].map(([key, icon, label]) => (
              <button
                key={key}
                type="button"
                className={activeTab === key ? "active" : ""}
                onClick={() => openPortalTab(key)}
                aria-current={activeTab === key ? "page" : undefined}
              >
                <Icon name={icon} size={16} />
                {label}
              </button>
            ))}
          </nav>
          {activeTab === "profile" && (
          <section className="content-card parent-profile-card">
            <div className="card-heading">
              <div>
                <p className="card-kicker">HỒ SƠ CỦA CON</p>
                <h2>Thông tin nhà trường đang lưu</h2>
              </div>
              <div className="parent-profile-actions">
                <span className="history-count">Năm học {child.schoolYear || "—"}</span>
                {hasFeedback && !profileEditing && <button type="button" className="button button-primary" onClick={beginProfileEdit}><Icon name="settings" size={15} /> Gửi yêu cầu cập nhật</button>}
              </div>
            </div>
            {profileNotice && <div className={`timekeeping-notice ${profileNotice.startsWith("Đã ") ? "success" : "error"}`}>{profileNotice}</div>}
            {!profileEditing && child?.studentCode && (
              <div className="parent-student-id-banner">
                <div className="parent-student-id-main">
                  <span className="parent-student-id-icon" aria-hidden="true">
                    <Icon name="card" size={22} />
                  </span>
                  <div className="parent-student-id-copy">
                    <strong>{child.fullName}</strong>
                    <div className="parent-student-id-meta">
                      <span>
                        Mã học sinh: <b style={{ color: "#166534" }}>{child.studentCode}</b>
                      </span>
                      <span>
                        Lớp: <b>{child.currentClassName || child.className || "Chưa xếp lớp"}</b>
                      </span>
                      <span>
                        Thẻ từ điểm danh:{" "}
                        <b style={{ color: child.attendanceCardId ? "#166534" : "#64748B" }}>
                          {child.attendanceCardId ? `#${child.attendanceCardId}` : "Điểm danh trực tiếp tại lớp"}
                        </b>
                      </span>
                    </div>
                    <p className="parent-student-id-note">
                      Nhà trường quản lý điểm danh bằng Thẻ từ học sinh / điểm danh lớp và chỉ bàn giao bé cho Bố/Mẹ hoặc người thân trong danh sách ủy quyền.
                    </p>
                  </div>
                </div>
                {hasPickups && (
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => navigate("/pickups")}
                  >
                    <Icon name="users" size={16} /> Đăng ký người đón trẻ
                  </button>
                )}
              </div>
            )}
            {profileEditing ? (
            <form className="student-form-grid parent-profile-form" onSubmit={saveProfile}>
              <div className="parent-form-section-title form-wide"><span><Icon name="students" size={17} /></span><div><strong>Thông tin cơ bản</strong><small>Thông tin nhận diện và nơi ở hiện tại của bé</small></div></div>
              <label>Họ và tên<input required maxLength="120" value={profileForm.fullName || ""} onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })} /></label>
              <label>Ngày sinh<DatePickerInput required max={today()} value={profileForm.birthDate || ""} onChange={(e) => setProfileForm({ ...profileForm, birthDate: e.target.value })} /></label>
              <label>Giới tính<select value={profileForm.gender || "male"} onChange={(e) => setProfileForm({ ...profileForm, gender: e.target.value })}><option value="male">Nam</option><option value="female">Nữ</option></select></label>
              <label>Quốc tịch<input maxLength="80" value={profileForm.nationality || ""} onChange={(e) => setProfileForm({ ...profileForm, nationality: e.target.value })} /></label>
              <label>
                Dân tộc
                <select value={profileForm.ethnicity || "Kinh"} onChange={(e) => setProfileForm({ ...profileForm, ethnicity: e.target.value })}>
                  {[...new Set([profileForm.ethnicity, ...ETHNICITY_OPTIONS].filter(Boolean))].map((eth) => (
                    <option key={eth} value={eth}>{eth}</option>
                  ))}
                </select>
              </label>
              <label>Nơi sinh<input maxLength="120" value={profileForm.birthPlace || ""} onChange={(e) => setProfileForm({ ...profileForm, birthPlace: e.target.value })} /></label>
              <label className="form-wide">Địa chỉ<input maxLength="500" value={profileForm.address || ""} onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })} /></label>
              <div className="parent-form-section-title form-wide"><span className="warm"><Icon name="utensils" size={17} /></span><div><strong>Dị ứng và dinh dưỡng</strong><small>Dữ liệu này sẽ được giáo viên và nhà bếp sử dụng khi chuẩn bị bữa ăn</small></div></div>
              <fieldset className="form-wide parent-allergy-field"><legend>Dị ứng / lưu ý ăn uống</legend><p>Chọn các nhóm thực phẩm bé bị dị ứng để giáo viên và nhà bếp nhận biết.</p><div>{parentAllergens.map(([value, label]) => <label key={value}><input type="checkbox" checked={profileForm.allergens?.includes(value) || false} onChange={() => toggleParentAllergen(value)} /> <span>{label}</span></label>)}</div></fieldset>
              <div className="parent-form-section-title form-wide"><span className="green"><Icon name="phone" size={17} /></span><div><strong>Sức khỏe và liên hệ khẩn cấp</strong><small>Cung cấp người có thể liên hệ ngay khi bé cần hỗ trợ</small></div></div>
              <label>Bệnh lý cần lưu ý<input maxLength="120" value={profileForm.diseaseName || ""} onChange={(e) => setProfileForm({ ...profileForm, diseaseName: e.target.value })} /></label>
              <label>Mô tả bệnh lý<input maxLength="500" value={profileForm.diseaseDescription || ""} onChange={(e) => setProfileForm({ ...profileForm, diseaseDescription: e.target.value })} /></label>
              <label>Số thẻ BHYT<input maxLength="30" placeholder="VD: TE1012600012345" value={profileForm.healthInsuranceCode || ""} onChange={(e) => setProfileForm({ ...profileForm, healthInsuranceCode: e.target.value.toUpperCase() })} /></label>
              <label>Nhóm máu<select value={profileForm.bloodType || ""} onChange={(e) => setProfileForm({ ...profileForm, bloodType: e.target.value })}><option value="">Chưa xác định</option>{["A", "B", "AB", "O", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bt) => <option key={bt} value={bt}>Nhóm máu {bt}</option>)}</select></label>
              <label>Người liên hệ khẩn cấp<input maxLength="120" value={profileForm.emergencyName || ""} onChange={(e) => setProfileForm({ ...profileForm, emergencyName: e.target.value })} /></label>
              <label>Số điện thoại<input maxLength="15" value={profileForm.emergencyPhone || ""} onChange={(e) => setProfileForm({ ...profileForm, emergencyPhone: e.target.value })} /></label>
              <label className="form-wide">
                Quan hệ với bé
                <select value={formatPickerRelationLabel(profileForm.emergencyRelationship) || ""} onChange={(e) => setProfileForm({ ...profileForm, emergencyRelationship: e.target.value })}>
                  <option value="">-- Chọn mối quan hệ --</option>
                  {PICKER_RELATION_OPTIONS.map((rel) => (
                    <option key={rel} value={rel}>{rel}</option>
                  ))}
                </select>
              </label>
              <div className="form-actions form-wide"><button type="button" className="button button-secondary" onClick={() => setProfileEditing(false)}>Hủy</button><button className="button button-primary" disabled={profileSaving}>{profileSaving ? "Đang lưu..." : "Lưu hồ sơ"}</button></div>
              <p className="form-wide parent-profile-policy">Mọi thay đổi đều được gửi nhà trường phê duyệt trước khi áp dụng. Mã học sinh, lớp, năm học và trạng thái học tập do nhà trường quản lý.</p>
            </form>
            ) : (
            <>
              <div className="parent-profile-tiles">
                <div className="parent-profile-tile">
                  <small>Ngày nhập học</small>
                  <strong>{dateText(child.admissionDate)}</strong>
                </div>
                <div className="parent-profile-tile">
                  <small>Lớp &amp; Năm học</small>
                  <strong>
                    {child.currentClassName || child.className || "Chưa xếp lớp"}
                    {child.schoolYear ? ` · ${child.schoolYear}` : ""}
                  </strong>
                </div>
                <div className="parent-profile-tile">
                  <small>Nơi sinh</small>
                  <strong>{child.birthPlace || "Chưa cập nhật"}</strong>
                </div>
                <div className="parent-profile-tile">
                  <small>Quốc tịch / Dân tộc</small>
                  <strong>
                    {[child.nationality, child.ethnicity].filter(Boolean).join(" · ") || "Chưa cập nhật"}
                  </strong>
                </div>
                <div className="parent-profile-tile">
                  <small>Số thẻ Bảo hiểm Y tế</small>
                  <strong>{child.healthInsuranceCode || "Chưa cập nhật"}</strong>
                </div>
                <div className="parent-profile-tile">
                  <small>Nhóm máu</small>
                  <strong>{child.bloodType ? `Nhóm ${child.bloodType}` : "Chưa xác định"}</strong>
                </div>
                <div className="parent-profile-tile">
                  <small>Liên hệ khẩn cấp</small>
                  <strong>{child.emergencyContact?.name || "Chưa cập nhật"}</strong>
                  {child.emergencyContact?.phone && <p>{child.emergencyContact.phone}</p>}
                </div>
                <div className="parent-profile-tile">
                  <small>Địa chỉ thường trú</small>
                  <strong>{child.address || "Chưa cập nhật"}</strong>
                </div>
              </div>

              <div className="parent-health-pair">
                <div className="parent-health-box">
                  <small>Dị ứng &amp; Chế độ ăn đặc thù</small>
                  <strong>
                    {(() => {
                      const cleanAllergies = getEffectiveStudentAllergies(child);
                      const cleanDietary = normalizeDietaryDeclaration(child);
                      const statuses = resolveStudentHealthStatuses(child);
                      const items = [
                        ...cleanAllergies.map((item) => formatSingleAllergyDisplay(item, { includeSeverity: true })),
                        ...cleanDietary.dietaryRestrictions.map(
                          (code) =>
                            ({
                              vegetarian: "Ăn chay trường",
                              vegetarian_lunar: "Ăn chay Rằm/Mùng 1",
                              no_pork: "Không ăn thịt lợn",
                              no_beef: "Không ăn thịt bò",
                              no_seafood: "Không ăn hải sản",
                              no_allium: "Kiêng hành tỏi",
                              low_sugar_no_spicy: "Ít đường, không cay",
                              g6pd_deficiency: "Thiếu men G6PD",
                            }[code] || code)
                        ),
                        cleanDietary.foodTexture !== "regular"
                          ? { soft_rice: "Ăn cơm nát/mềm", porridge_pureed: "Ăn cháo/xay nhuyễn" }[cleanDietary.foodTexture]
                          : "",
                      ].filter(Boolean);
                      if (items.length > 0) return items.join(" · ");
                      return statuses.allergyStatus === HEALTH_DECLARATION_STATUS.CONFIRMED_NONE
                        ? "Đã xác nhận không dị ứng / kiêng khem"
                        : "Chưa khai báo dị ứng / kiêng khem";
                    })()}
                  </strong>
                </div>

                <div className="parent-health-box">
                  <small>Bệnh lý cần lưu ý &amp; Ghi chú nhà trường</small>
                  <strong>
                    {(() => {
                      const cleanDisease = getEffectiveStudentDisease(child);
                      const statuses = resolveStudentHealthStatuses(child);
                      const noteVal = String(child.notes || "").trim();
                      const parts = [
                        cleanDisease?.name || "",
                        cleanDisease?.description || "",
                        noteVal && !isNegativeHealthValue(noteVal) ? `Ghi chú: ${noteVal}` : ""
                      ].filter(Boolean);
                      if (parts.length > 0) return parts.join(" · ");
                      return statuses.medicalStatus === HEALTH_DECLARATION_STATUS.CONFIRMED_NONE
                        ? "Đã xác nhận không có bệnh lý đặc biệt"
                        : "Chưa khai báo bệnh lý";
                    })()}
                  </strong>
                </div>
              </div>
            </>
            )}
            <div className="parent-medical-pair">
              <div className="parent-medical-box">
                <h3>Theo dõi Cân nặng &amp; Chiều cao theo tháng</h3>
                {child.growthRecords?.length ? (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Tháng</th>
                          <th>Cân nặng</th>
                          <th>Chiều cao</th>
                          <th>BMI</th>
                          <th>Thể trạng</th>
                        </tr>
                      </thead>
                      <tbody>
                        {child.growthRecords.map((g, idx) => (
                          <tr key={g._id || idx}>
                            <td><strong>{g.month ? g.month.split("-").reverse().join("/") : "—"}</strong></td>
                            <td>{g.weightKg} kg</td>
                            <td>{g.heightCm} cm</td>
                            <td>{g.bmi || "—"}</td>
                            <td>{g.nutritionStatus || "Bình thường"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: "14px", color: "#475569" }}>Nhà trường chưa cập nhật số đo cân nặng – chiều cao hàng tháng cho bé.</p>
                )}
              </div>

              <div className="parent-medical-box">
                <h3>Sổ tiêm chủng</h3>
                {child.vaccinations?.length ? (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Vắc-xin</th>
                          <th>Mũi số</th>
                          <th>Ngày tiêm</th>
                          <th>Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody>
                        {child.vaccinations.map((v, idx) => (
                          <tr key={v._id || idx}>
                            <td><strong>{v.vaccineName}</strong></td>
                            <td>Mũi {v.doseNumber || 1}</td>
                            <td>{v.vaccinatedDate ? dateText(v.vaccinatedDate) : "—"}</td>
                            <td>
                              <span className={`student-status ${v.status === "completed" ? "enrolled" : "temporarily_absent"}`}>
                                {v.status === "completed" ? "Đã tiêm" : v.status === "scheduled" ? "Lịch hẹn" : "Chưa tiêm"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{ margin: 0, fontSize: "14px", color: "#475569" }}>Chưa có dữ liệu mũi tiêm chủng trong hồ sơ.</p>
                )}
              </div>
            </div>
            {data.profileChangeRequests.length > 0 && <div className="parent-profile-request-history"><strong>Yêu cầu cập nhật gần đây</strong>{data.profileChangeRequests.slice(0, 3).map((request) => <div key={request._id}><span className={`student-status ${request.status === 'approved' ? 'enrolled' : request.status === 'pending' ? 'temporarily_absent' : 'withdrawn'}`}>{request.status === 'pending' ? 'Chờ duyệt' : request.status === 'approved' ? 'Đã duyệt' : request.status === 'rejected' ? 'Từ chối' : 'Đã hủy'}</span><p>{dateText(request.createdAt)} · {Object.keys(request.changes || {}).length} thông tin thay đổi{request.reviewNote ? ` · ${request.reviewNote}` : ''}</p></div>)}</div>}
          </section>
          )}
          {activeTab === "announcements" && (
          <section className="content-card">
            <div className="card-heading">
              <div>
                <p className="card-kicker">THÔNG BÁO LỚP</p>
                <h2>Thông tin từ giáo viên</h2>
              </div>
            </div>
            {data.announcements.length ? (
              <div
                className="daily-care-history parent-care-history"
                style={data.announcements.length === 1 ? { gridTemplateColumns: "1fr" } : undefined}
              >
                {data.announcements.slice(0, 6).map((item) => (
                  <article key={item._id}>
                    <div>
                      <strong>{item.title}</strong>
                      <small>{dateText(item.publishedAt)}</small>
                    </div>
                    <p>{item.content}</p>
                    <p>
                      <b>Người gửi:</b> {item.createdByName}
                    </p>
                  </article>
                ))}
              </div>
            ) : (
              <div className="empty-state compact" style={{ padding: "36px 20px" }}>
                Chưa có thông báo mới từ lớp.
              </div>
            )}
          </section>
          )}
          {activeTab === "attendance" && (
          <section className="content-card">
            <div className="card-heading" style={{ flexWrap: "wrap", gap: 10 }}>
              <div>
                <p className="card-kicker">ĐIỂM DANH &amp; ĐÓN TRẢ</p>
                <h2>Nhật ký chuyên cần 30 ngày gần đây</h2>
              </div>
              <button type="button" className="button button-primary" onClick={() => openPortalTab("leave")}>
                <Icon name="calendar" size={16} /> Gửi đơn xin nghỉ phép
              </button>
            </div>

            <div className="parent-att-kpi-grid">
              <div className="parent-att-kpi tone-present">
                <small>Có mặt đúng giờ</small>
                <strong>{data.attendance.filter((x) => x.status === "present").length} ngày</strong>
              </div>
              <div className="parent-att-kpi tone-late">
                <small>Đi muộn</small>
                <strong>{data.attendance.filter((x) => x.status === "late").length} ngày</strong>
              </div>
              <div className="parent-att-kpi tone-excused">
                <small>Nghỉ có phép</small>
                <strong>{data.attendance.filter((x) => x.status === "absent_permission").length} ngày</strong>
              </div>
              <div className="parent-att-kpi tone-absent">
                <small>Vắng không phép</small>
                <strong>{data.attendance.filter((x) => x.status === "absent").length} ngày</strong>
              </div>
            </div>

            {state.loading ? (
              <div className="inline-loader">
                <span className="loading-orb" />
                Đang tải dữ liệu điểm danh...
              </div>
            ) : data.attendance.length ? (
              <div className="table-wrap" style={{ padding: "0 22px 20px" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Ngày học</th>
                      <th>Trạng thái</th>
                      <th>Giờ đến</th>
                      <th>Giờ về &amp; Người đón</th>
                      <th>Ghi chú giáo viên</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.attendance.slice(0, 30).map((item) => (
                      <tr key={item._id}>
                        <td><strong>{dateText(item.attendDate)}</strong></td>
                        <td>
                          <span
                            className={`student-status ${["present", "late"].includes(item.status) ? "enrolled" : "temporarily_absent"}`}
                          >
                            {attendanceText[item.status] || item.status}
                          </span>
                        </td>
                        <td>
                          {item.checkInTime
                            ? new Date(item.checkInTime).toLocaleTimeString(
                                "vi-VN",
                                { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" },
                              )
                            : "—"}
                        </td>
                        <td>
                          {item.checkOutTime
                            ? `${new Date(item.checkOutTime).toLocaleTimeString("vi-VN", {
                                timeZone: "Asia/Ho_Chi_Minh",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}${item.pickerName ? ` · ${item.pickerName}` : ""}`
                            : "—"}
                        </td>
                        <td>{item.note || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state compact" style={{ padding: "36px 20px" }}>
                Chưa phát sinh bản ghi điểm danh của bé trong 30 ngày gần đây.
              </div>
            )}
          </section>
          )}
          {activeTab === "finance" && (
          <section className="parent-two-col-balanced">
            <article className="content-card">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">PHIẾU BÁO THU HỌC PHÍ</p>
                  <h2>Khoản cần nộp của {child.fullName}</h2>
                </div>
              </div>
              {upcomingInvoices.length ? (
                <div className="parent-invoice-list" style={{ display: "grid", gap: 12, padding: "0 20px 18px" }}>
                  {upcomingInvoices.map((item) => {
                    const remaining = Math.max(0, (item.totalAmount || 0) - (item.paidAmount || 0));
                    const extraItemsTotal = (item.additionalItems || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
                    return (
                      <article
                        key={item._id}
                        style={{
                          padding: "14px 16px",
                          borderRadius: 13,
                          border: "1px solid #DFD3B6",
                          background: "#FFFDF8",
                          display: "grid",
                          gap: 10
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 }}>
                          <div>
                            <strong style={{ fontSize: 15, color: "#0F172A" }}>Kỳ học phí {item.period}</strong>
                            <small style={{ display: "block", color: "#64748B", marginTop: 2 }}>
                              Hạn nộp: <strong>{dateText(item.dueDate)}</strong> · Lớp {item.className || child.currentClassName || "—"}
                            </small>
                          </div>
                          <div className="parent-invoice-payment">
                            <span style={{ fontSize: 16, fontWeight: 800, color: "#B91C1C" }}>{money(remaining)}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setCopiedTransferMemo(false);
                                setOnlinePaymentInvoice(item);
                              }}
                            >
                              <Icon name="money" size={14} /> Xem chi tiết &amp; Đóng phí
                            </button>
                          </div>
                        </div>

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
                            gap: 10,
                            padding: "11px 14px",
                            borderRadius: 10,
                            background: "#FAF3DF",
                            fontSize: 13.5
                          }}
                        >
                          <div><span style={{ color: "#64748B" }}>Học phí chính:</span> <strong style={{ display: "block" }}>{money(item.tuitionBase || 0)}</strong></div>
                          <div><span style={{ color: "#64748B" }}>Tiền ăn bán trú:</span> <strong style={{ display: "block" }}>{money(item.mealFee || 0)}</strong></div>
                          {((item.busFee || 0) + (item.extraFee || 0) + extraItemsTotal) > 0 && (
                            <div><span style={{ color: "#64748B" }}>Xe &amp; Khoản khác:</span> <strong style={{ display: "block" }}>{money((item.busFee || 0) + (item.extraFee || 0) + extraItemsTotal)}</strong></div>
                          )}
                          {(item.discount || 0) > 0 && (
                            <div><span style={{ color: "#15803D" }}>Trừ nghỉ phép / Giảm:</span> <strong style={{ display: "block", color: "#15803D" }}>−{money(item.discount)}</strong></div>
                          )}
                          {(item.paidAmount || 0) > 0 && (
                            <div><span style={{ color: "#1D4ED8" }}>Đã nộp:</span> <strong style={{ display: "block", color: "#1D4ED8" }}>{money(item.paidAmount)}</strong></div>
                          )}
                        </div>

                        {item.note && (
                          <p style={{ margin: 0, fontSize: 12, color: "#14532D", background: "#EFFBD9", padding: "7px 10px", borderRadius: 8 }}>
                            Ghi chú: {item.note}
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="empty-state compact">
                  Bé không có khoản học phí nào còn nợ trong kỳ hiện tại.
                </div>
              )}
            </article>

            <article className="content-card">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">LỊCH SỬ ĐÓNG HỌC PHÍ</p>
                  <h2>Các kỳ đã hoàn tất ({completedInvoices.length})</h2>
                </div>
              </div>
              {completedInvoices.length ? (
                <div style={{ display: "grid", gap: 8, padding: "0 20px 18px" }}>
                  {completedInvoices.slice(0, 8).map((item) => (
                    <div
                      key={item._id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "10px 12px",
                        borderRadius: 10,
                        border: "1px solid #E2E8F0",
                        background: "#F8FAFC"
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 14.5, color: "#0F172A" }}>Kỳ {item.period}</strong>
                        <small style={{ display: "block", color: "#475569", fontSize: 13 }}>
                          Đã nộp đủ: {money(item.paidAmount || item.totalAmount || 0)}
                          {(item.discount || 0) > 0 ? ` · Đã khấu trừ: ${money(item.discount)}` : ""}
                        </small>
                      </div>
                      <span className="student-status enrolled">Đã nộp đủ</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state compact">
                  Chưa có lịch sử kỳ thu hoàn tất.
                </div>
              )}
            </article>
          </section>
          )}
          {activeTab === "leave" && (
          <section className="parent-two-col-balanced">
            <article className="content-card student-form">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">XIN NGHỈ</p>
                  <h2>Gửi đơn cho {selected.fullName}</h2>
                </div>
              </div>
              {leaveNotice && (
                <div className={`timekeeping-notice ${leaveNoticeTone}`}>
                  {leaveNotice}
                </div>
              )}
              <form className="student-form-grid" onSubmit={submitLeave}>
                <label>
                  Từ ngày
                  <DatePickerInput
                    min={today()}
                    disableWeekends
                    value={leaveForm.startDate}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setLeaveNotice("");
                      setLeaveForm((prev) => ({
                        ...prev,
                        startDate: nextStart,
                        endDate: !prev.endDate || prev.endDate < nextStart ? nextStart : prev.endDate
                      }));
                    }}
                    required
                  />
                </label>
                <label>
                  Đến ngày
                  <DatePickerInput
                    min={leaveForm.startDate || today()}
                    disableWeekends
                    value={leaveForm.endDate}
                    onChange={(e) => {
                      setLeaveNotice("");
                      setLeaveForm({ ...leaveForm, endDate: e.target.value });
                    }}
                    required
                  />
                </label>
                <label className="form-wide">
                  Lý do xin nghỉ
                  <textarea
                    value={leaveForm.reason}
                    onChange={(e) =>
                      setLeaveForm({ ...leaveForm, reason: e.target.value })
                    }
                    placeholder="Ví dụ: Bé bị sốt, cần nghỉ để theo dõi sức khỏe."
                    minLength="5"
                    maxLength="1000"
                    required
                  />
                </label>
                <div className="form-actions form-wide">
                  <button
                    className="button button-primary"
                    disabled={leaveSaving}
                  >
                    {leaveSaving ? "Đang gửi..." : "Gửi đơn xin nghỉ"}
                  </button>
                </div>
              </form>
            </article>
            <article className="content-card parent-leave-response-card">
              <div className="card-heading">
                <div>
                  <p className="card-kicker">PHẢN HỒI ĐƠN XIN NGHỈ</p>
                  <h2>Nhà trường phản hồi</h2>
                </div>
              </div>
              <div className="parent-leave-responses">
                {data.leaves.length ? data.leaves.slice(0, 8).map((item) => (
                  <article key={item._id} className={`leave-response ${item.status}`}>
                    <div className="leave-response-head">
                      <div><strong>{dateText(item.startDate)} – {dateText(item.endDate)}</strong><small>{item.reason}</small></div>
                      <span className={`student-status ${item.status === "approved" ? "enrolled" : item.status === "pending" ? "temporarily_absent" : "withdrawn"}`}>{leaveText[item.status]}</span>
                    </div>
                    {item.status === "pending" ? (
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 6 }}>
                        <p style={{ margin: 0 }}>Đơn đang chờ nhà trường xét duyệt.</p>
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={leaveSaving}
                          onClick={() => handleCancelParentLeave(item._id)}
                          style={{ padding: "5px 12px", fontSize: 13 }}
                        >
                          Hủy đơn
                        </button>
                      </div>
                    ) : <div className="leave-response-note"><b>{item.reviewerName || "Nhà trường"}</b><p>{item.reviewNote || (item.status === "approved" ? "Đơn xin nghỉ đã được duyệt và ghi nhận nghỉ có phép." : item.status === "cancelled" ? "Phụ huynh đã chủ động hủy đơn xin nghỉ." : "Nhà trường chưa thể phê duyệt đơn xin nghỉ này.")}</p>{item.reviewedAt && <small>Phản hồi lúc {new Date(item.reviewedAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</small>}</div>}
                  </article>
                )) : <div className="empty-state compact">Chưa có đơn xin nghỉ để nhà trường phản hồi.</div>}
              </div>
            </article>
          </section>
          )}
          {activeTab === "menu" && (
          <section className="content-card parent-menu-card">
            <div className="card-heading" style={{ flexWrap: "wrap", gap: 10 }}>
              <div>
                <p className="card-kicker">THỰC ĐƠN BÁN TRÚ</p>
                <h2>
                  {latestMenu
                    ? `Thực đơn lớp ${child.currentClassName || ""}`
                    : "Chưa có thực đơn được công bố"}
                </h2>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{
                    minHeight: 34,
                    padding: "0 12px",
                    fontSize: 12,
                    borderColor: "#237B3D",
                    color: "#1E6A34",
                    background: "#F4FBE8",
                    fontWeight: 800,
                  }}
                  onClick={() => setLegalModalOpen(true)}
                >
                  <Icon name="scale" size={14} /> Căn cứ Pháp lý Bộ GD&amp;ĐT · Bộ Y tế
                </button>
                {publishedMenus.length > 1 ? (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {publishedMenus.slice(0, 4).map((m, idx) => {
                      const isActive = (publishedMenus[selectedMenuIdx]?._id || currentWeekMenu?._id) === m._id;
                      return (
                        <button
                          key={m._id || idx}
                          type="button"
                          className={isActive ? "button button-primary" : "button button-secondary"}
                          style={{ minHeight: 34, padding: "0 12px", fontSize: 12 }}
                          onClick={() => setSelectedMenuIdx(idx)}
                        >
                          Tuần {m.weekNumber}{idx === currentWeekMenuIdx ? " (Tuần này)" : ""}
                        </button>
                      );
                    })}
                  </div>
                ) : latestMenu ? (
                  <span className="history-count">
                    Tuần {latestMenu.weekNumber}
                  </span>
                ) : null}
              </div>
            </div>
            {latestMenu ? (
              <>
                <div style={{ marginBottom: 14, padding: "12px 22px 0" }}>
                  <NutritionBalanceWidget
                    nutrition={summarizeWeekNutrition(latestMenu.days || [])}
                    targetGroup={latestMenu.menuScope || "preschool"}
                    mealScheduleMode={latestMenu.mealScheduleMode || "full_boarding_breakfast"}
                    onOpenLegalReference={() => setLegalModalOpen(true)}
                    title="HÀM LƯỢNG DINH DƯỠNG TRUNG BÌNH / NGÀY CỦA BÉ TẠI TRƯỜNG"
                  />
                </div>
                {child.mealProvisionMode === "bring_own_meal" ? (
                  <div
                    style={{
                      margin: "0 22px 14px",
                      padding: "10px 14px",
                      borderRadius: 10,
                      background: "#E0F2FE",
                      border: "1px solid #7DD3FC",
                      color: "#075985",
                      fontSize: 13,
                      fontWeight: 700
                    }}
                  >
                    Nhà trường đã ghi nhận bé sử dụng hộp đồ ăn riêng do gia đình chuẩn bị và tự động loại trừ khỏi suất nấu của Bếp bán trú.
                  </div>
                ) : getEffectiveStudentAllergies(child).length > 0 ? (
                  <div
                    style={{
                      margin: "0 22px 14px",
                      padding: "10px 14px",
                      borderRadius: 10,
                      background: "#EBF7DA",
                      border: "1px solid #AEDD7A",
                      color: "#1E6A34",
                      fontSize: 13,
                      fontWeight: 600
                    }}
                  >
                    ✓ Nhà trường đã ghi nhận lưu ý dị ứng của bé ({formatStudentAllergyLabels(child).join(", ")}) và bố trí khay ăn thay thế an toàn riêng vào những ngày có món trùng dị nguyên.
                  </div>
                ) : null}
                <div className="parent-menu-days">
                  {(latestMenu.days || []).slice(0, 5).map((day) => {
                    const isStandardMoet = latestMenu.mealScheduleMode === "standard_moet";
                    const safeBreakfast = formatParentSafeMealItems({
                      items: mealItems(day.breakfast),
                      student: child,
                      menuDoc: latestMenu,
                      dayOfWeek: day.dayOfWeek,
                      mealType: "breakfast",
                    });
                    const safeMorningSnack = formatParentSafeMealItems({
                      items: mealItems(day.morningSnack),
                      student: child,
                      menuDoc: latestMenu,
                      dayOfWeek: day.dayOfWeek,
                      mealType: "morningSnack",
                    });
                    const safeLunch = formatParentSafeLunch({
                      lunch: day.lunch,
                      student: child,
                      menuDoc: latestMenu,
                      dayOfWeek: day.dayOfWeek,
                    });
                    const safeAfternoonSnack = formatParentSafeMealItems({
                      items: mealItems(day.afternoonSnack),
                      student: child,
                      menuDoc: latestMenu,
                      dayOfWeek: day.dayOfWeek,
                      mealType: "afternoonSnack",
                    });
                    const safeDinner = formatParentSafeMealItems({
                      items: mealItems(day.dinner),
                      student: child,
                      menuDoc: latestMenu,
                      dayOfWeek: day.dayOfWeek,
                      mealType: "dinner",
                    });
                    const breakfastText = safeBreakfast.text;
                    const morningSnackText = safeMorningSnack.text;
                    const hasDaySubstitution =
                      safeBreakfast.substitutions.length > 0 ||
                      safeMorningSnack.substitutions.length > 0 ||
                      safeLunch.substitutions.length > 0 ||
                      safeAfternoonSnack.substitutions.length > 0 ||
                      safeDinner.substitutions.length > 0;
                    const dayDateKey = day?.date ? vnDateFormatter.format(new Date(day.date)) : "";
                    const dayCancellations = (latestMenu.activeMealCancellations || []).filter(
                      (c) => dayDateKey && c.targetDateKey === dayDateKey
                    );
                    return (
                      <article key={day.dayOfWeek} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                          <strong>{formatMenuDayTitle(day)}</strong>
                          {hasDaySubstitution && (
                            <span
                              style={{
                                padding: "2px 8px",
                                borderRadius: 999,
                                background: "#FEF3C7",
                                border: "1px solid #F59E0B",
                                color: "#92400E",
                                fontSize: 11.5,
                                fontWeight: 700,
                              }}
                            >
                              ✓ Có món khay riêng an toàn
                            </span>
                          )}
                        </div>
                        {dayCancellations.map((c) => (
                          <div
                            key={c._id}
                            style={{
                              padding: "6px 9px",
                              borderRadius: 8,
                              background: "#FDF2F8",
                              border: "1px solid #F9A8D4",
                              color: "#9D174D",
                              fontSize: 12,
                              fontWeight: 700
                            }}
                          >
                            {c.title}: Tạm cắt{" "}
                            {(c.cancelledMeals || [])
                              .map((m) => ({ breakfast: "Bữa sáng", morningSnack: "Phụ sáng", lunch: "Bữa trưa", afternoonSnack: "Bữa xế" }[m] || m))
                              .join(", ")}{" "}
                            ({c.billingPolicy === "refund_to_parent" ? "Khấu trừ tiền ăn kỳ sau" : "Chuyển sang liên hoan lớp"})
                          </div>
                        ))}
                        {(!isStandardMoet || breakfastText) && (
                          <p>
                            <b>Sáng:</b> {breakfastText || "—"}
                          </p>
                        )}
                        {(!isStandardMoet || morningSnackText) && (
                          <p>
                            <b>Phụ sáng:</b> {morningSnackText || "—"}
                          </p>
                        )}
                        {isStandardMoet && !breakfastText && !morningSnackText && (
                          <p style={{ color: "#64748B", fontSize: 12.5 }}>
                            <b>Buổi sáng:</b> Bé ăn sáng tại gia đình (Chuẩn 01/VBHN-BGDĐT)
                          </p>
                        )}
                        <p>
                          <b>Trưa:</b> {safeLunch.text || "—"}
                        </p>
                        <p>
                          <b>Xế:</b> {safeAfternoonSnack.text || "—"}
                        </p>
                        {safeDinner.text ? (
                          <p>
                            <b>Tối:</b> {safeDinner.text}
                          </p>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="empty-state compact">
                Nhà trường chưa công bố thực đơn cho lớp này.
              </div>
            )}
          </section>
          )}
          </>}
          {onlinePaymentInvoice &&
            createPortal(
              <div
                className="modal-backdrop parent-payment-backdrop"
                role="dialog"
                aria-modal="true"
                aria-labelledby="online-payment-title"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) {
                    setCopiedTransferMemo(false);
                    setOnlinePaymentInvoice(null);
                  }
                }}
              >
                <section className="content-card parent-payment-coming-soon" style={{ textAlign: "left", width: "min(500px, calc(100% - 28px))" }}>
                  <button
                    type="button"
                    className="parent-payment-close"
                    onClick={() => {
                      setCopiedTransferMemo(false);
                      setOnlinePaymentInvoice(null);
                    }}
                    aria-label="Đóng"
                  >
                    ×
                  </button>
                  <p className="card-kicker">CHI TIẾT PHIẾU BÁO THU &amp; HƯỚNG DẪN ĐÓNG HỌC PHÍ</p>
                  <h2 id="online-payment-title" style={{ marginTop: 4 }}>Học phí kỳ {onlinePaymentInvoice.period} — {child.fullName}</h2>

                  <div style={{ display: "grid", gap: 6, margin: "14px 0", padding: "12px 14px", borderRadius: 12, background: "#FAF6EA", border: "1px solid #DFD3B6", fontSize: 13 }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}><span>Học phí chính:</span><strong>{money(onlinePaymentInvoice.tuitionBase || 0)}</strong></div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}><span>Tiền ăn bán trú:</span><strong>{money(onlinePaymentInvoice.mealFee || 0)}</strong></div>
                    {(onlinePaymentInvoice.busFee || 0) > 0 && <div style={{ display: "flex", justifyContent: "space-between" }}><span>Tiền xe đưa đón:</span><strong>{money(onlinePaymentInvoice.busFee)}</strong></div>}
                    {(onlinePaymentInvoice.extraFee || 0) > 0 && <div style={{ display: "flex", justifyContent: "space-between" }}><span>Khoản thu định kỳ khác:</span><strong>{money(onlinePaymentInvoice.extraFee)}</strong></div>}
                    {(onlinePaymentInvoice.additionalItems || []).map((ext, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: "space-between" }}><span>{ext.name}:</span><strong>{money(ext.amount)}</strong></div>
                    ))}
                    {(onlinePaymentInvoice.discount || 0) > 0 && (
                      <div style={{ display: "flex", justifyContent: "space-between", color: "#15803D" }}><span>Khấu trừ nghỉ phép / Miễn giảm:</span><strong>−{money(onlinePaymentInvoice.discount)}</strong></div>
                    )}
                    {(onlinePaymentInvoice.paidAmount || 0) > 0 && (
                      <div style={{ display: "flex", justifyContent: "space-between", color: "#1D4ED8" }}><span>Đã thanh toán:</span><strong>−{money(onlinePaymentInvoice.paidAmount)}</strong></div>
                    )}
                    <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 8, borderTop: "1px dashed #CBD5E1", fontSize: 15 }}>
                      <strong>Số tiền cần đóng:</strong>
                      <strong style={{ color: "#B91C1C" }}>{money(Math.max(0, (onlinePaymentInvoice.totalAmount || 0) - (onlinePaymentInvoice.paidAmount || 0)))}</strong>
                    </div>
                  </div>

                  {onlinePaymentInvoice.note && (
                    <p style={{ margin: "0 0 12px", padding: "8px 10px", borderRadius: 8, background: "#EFFBD9", color: "#14532D", fontSize: 12 }}>
                      {onlinePaymentInvoice.note}
                    </p>
                  )}

                  <div style={{ padding: "12px 14px", borderRadius: 12, background: "#F8FAFC", border: "1px solid #E2E8F0", marginBottom: 16 }}>
                    <small style={{ display: "block", color: "#64748B", fontWeight: 700 }}>NỘI DUNG CHUYỂN KHOẢN CHUẨN ĐỂ KẾ TOÁN ĐỐI SOÁT NHANH:</small>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 6 }}>
                      <code style={{ fontSize: 13, fontWeight: 800, color: "#0F172A" }}>
                        {`${child.studentCode || ""} ${child.fullName || ""} HP ${onlinePaymentInvoice.period}`.trim()}
                      </code>
                      <button
                        type="button"
                        className="button button-soft-emerald"
                        style={{ padding: "5px 10px", fontSize: 11.5 }}
                        onClick={async () => {
                          const memo = `${child.studentCode || ""} ${child.fullName || ""} HP ${onlinePaymentInvoice.period}`.trim();
                          const ok = await copyTextSafely(memo);
                          if (ok) {
                            setCopiedTransferMemo(true);
                            if (copyTimerRef.current) {
                              window.clearTimeout(copyTimerRef.current);
                            }
                            copyTimerRef.current = window.setTimeout(() => setCopiedTransferMemo(false), 2200);
                          }
                        }}
                      >
                        {copiedTransferMemo ? "✓ Đã sao chép" : "Sao chép"}
                      </button>
                    </div>
                    <small style={{ display: "block", marginTop: 6, color: "#475569", fontSize: 13 }}>
                      Quý phụ huynh có thể chuyển khoản theo nội dung trên hoặc nộp trực tiếp tại phòng Kế toán nhà trường. Ngay khi ghi nhận, biên lai điện tử sẽ cập nhật tự động trên ứng dụng.
                    </small>
                  </div>
                </section>
              </div>,
              document.body
            )}
        </>
      )}
      <NutritionLegalReferenceModal isOpen={legalModalOpen} onClose={() => setLegalModalOpen(false)} />
    </AppShell>
  );
}
