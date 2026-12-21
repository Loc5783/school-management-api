/**
 * @fileoverview Bàn làm việc Bếp trưởng Bán trú (`/kitchen`).
 *
 * Vận hành bếp bán trú 6 bước trong ngày:
 * 1. Suất nấu & Thực đơn hôm nay
 * 2. Đi chợ & Định lượng
 * 3. Chia ăn & Giao lớp
 * 4. ATTP & Chốt ngày
 * 5. Tổ Bếp & Phân công
 * 6. Thiết bị & Đề xuất
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell';
import CampusFilterBar from '../components/CampusFilterBar';
import Icon from '../components/Icon';
import SkeletonState from '../components/ui/SkeletonState';
import MealServingOperationsPanel from '../components/MealServingOperationsPanel';
import KitchenSafetyPanel from '../components/KitchenSafetyPanel';
import KitchenReconciliationPanel from '../components/KitchenReconciliationPanel';
import DailyIngredientProcurementPanel from '../components/DailyIngredientProcurementPanel';
import KitchenTeamPanel from '../components/KitchenTeamPanel';
import KitchenEquipmentPanel from '../components/KitchenEquipmentPanel';
import {
  getDailyServingPlan,
  getDishes,
  getEquipments,
  getInventory,
  getKitchenRequests,
  getKitchenStaff,
  getMealCancellations,
  getSchoolAllergiesOverview,
  getWeeklyMenus,
  reviewMealCancellation
} from '../api/nutrition';
import { buildKitchenIngredientPlan, displayIngredientQuantity } from '../utils/kitchenIngredientPlan';
import { ALLERGEN_LABELS_VI } from '../utils/nutritionAnalytics';
import { kitchenErrorMessage } from '../utils/kitchenErrorMessage';
import { confirmAction } from '../utils/confirmDialog';
import { getSchoolCampuses } from '../api/multiSchool';
import { getStoredTenant, getStoredUser } from '../utils/storage';
import { isBranchLockedUser } from '../utils/roleWorkspaceConfig';
import { buildCampusOptions } from '../utils/preschoolOptions';
import './ChefDashboard.css';

const SEVERITY_LABELS_VI = {
  mild: 'Mức nhẹ',
  moderate: 'Trung bình',
  severe: 'Nghiêm trọng'
};

const formatAllergenLabelVi = (raw) => {
  const key = String(raw || '').trim().toLowerCase();
  return ALLERGEN_LABELS_VI[key] || raw || 'Dị nguyên';
};

const SERVING_MEAL_LABELS_VI = {
  breakfast: 'bữa sáng',
  morningSnack: 'bữa phụ sáng',
  lunch: 'bữa trưa',
  afternoonSnack: 'bữa xế chiều'
};

// Tổng suất Bữa trưa (bữa chính) theo đúng từng bữa; tránh cộng lẫn bữa xế của lớp đã cắt trưa.
const lunchTotalOf = (plan, isFuture) => {
  const lunch = plan?.totalsByMeal?.lunch;
  if (lunch) return isFuture ? lunch.projectedServings : lunch.kitchenServings;
  return isFuture ? plan?.totalProjectedServings : plan?.totalRecommendedServings;
};

// Ghi rõ bữa đang hiển thị khi số suất của lớp không phải Bữa trưa (VD: cả lớp đã cắt trưa).
const representativeNoteOf = (cls, isFuture) => {
  const key = isFuture ? cls?.projectedRepresentativeMealKey : cls?.representativeMealKey;
  if (cls?.isLunchCancelledForEntireClass) {
    return key && key !== 'lunch'
      ? `Cả lớp đã cắt bữa trưa · số suất là ${SERVING_MEAL_LABELS_VI[key] || key}`
      : 'Cả lớp đã cắt bữa trưa';
  }
  return '';
};

const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const weekStart = (date) => {
  const day = new Date(`${date}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
};

const dayKey = (date) =>
  ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
    new Date(`${date}T00:00:00.000Z`).getUTCDay()
  ];

const dishNames = (meal) => {
  const items = meal?.items?.map((item) => item.dishName).filter(Boolean) || [];
  return items.length ? items.join(', ') : meal?.dishName || 'Chưa có món';
};

const lunchNames = (meal, listKey, legacyKey) => {
  const items = meal?.[listKey]?.map((item) => item.dishName).filter(Boolean) || [];
  return items.length ? items.join(', ') : meal?.[legacyKey]?.dishName || 'Chưa có món';
};

const todayMeals = (day) => {
  const base = [
    ['Bữa sáng', dishNames(day.breakfast)],
    ['Phụ sáng', dishNames(day.morningSnack)],
    ['Món chính trưa', lunchNames(day.lunch, 'mainDishes', 'mainDish')],
    ['Rau / xào', lunchNames(day.lunch, 'stirFryDishes', 'stirFryDish')],
    ['Canh', lunchNames(day.lunch, 'soupDishes', 'soupDish')],
    ['Tráng miệng', lunchNames(day.lunch, 'desserts', 'dessert')],
    ['Bữa phụ chiều', dishNames(day.afternoonSnack)]
  ];
  const dinnerStr = dishNames(day.dinner);
  if (dinnerStr && dinnerStr !== 'Chưa có món') {
    base.push(['Bữa chiều tối', dinnerStr]);
  }
  return base;
};

export default function ChefDashboard() {
  const [date, setDate] = useState(today);
  const [activeTab, setActiveTab] = useState('today'); // 'today' | 'procurement' | 'servings' | 'safety' | 'team'
  const [refreshKey, setRefreshKey] = useState(0);
  const [plan, setPlan] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [totalEnrolledAllergyStudents, setTotalEnrolledAllergyStudents] = useState(0);
  const [menus, setMenus] = useState([]);
  const [menuConflicts, setMenuConflicts] = useState({});
  const [dishes, setDishes] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [kitchenStaff, setKitchenStaff] = useState([]);
  const [equipments, setEquipments] = useState([]);
  const [kitchenRequests, setKitchenRequests] = useState([]);
  const [pendingLateCancels, setPendingLateCancels] = useState([]);
  const [reviewingCancelId, setReviewingCancelId] = useState('');
  const [notice, setNotice] = useState('');
  const [state, setState] = useState({ loading: true, error: '', updatedAt: '' });
  const requestId = useRef(0);
  const storedUser = getStoredUser() || {};
  const tenant = getStoredTenant();
  const userRole = storedUser.role || 'chef';
  const canManageTeam = ['admin', 'chef', 'principal'].includes(userRole);
  const branchLocked = isBranchLockedUser(storedUser);
  const lockedCampusName = String(
    storedUser?.campusContext?.campusName || storedUser?.campus || storedUser?.employeeInfo?.campus || ''
  ).trim();
  const [campusesList, setCampusesList] = useState([]);
  const [selectedCampus, setSelectedCampus] = useState(() =>
    branchLocked && lockedCampusName ? lockedCampusName : 'all'
  );

  useEffect(() => {
    let alive = true;
    getSchoolCampuses()
      .then((res) => {
        if (alive) setCampusesList(res.data?.data?.campuses || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const load = useCallback(async () => {
    const currentRequest = ++requestId.current;
    try {
      // NOTE: Gom toàn bộ dữ liệu vận hành bếp + Tổ bếp + Thiết bị trong 9 request song song (không N+1)
      const campusQuery = selectedCampus !== 'all' ? { campus: selectedCampus } : {};
      const [
        response,
        menuResponse,
        dishResponse,
        inventoryResponse,
        allergiesResponse,
        pendingCancelRes,
        staffRes,
        equipRes,
        reqRes
      ] = await Promise.all([
        getDailyServingPlan(date, campusQuery),
        getWeeklyMenus({ startDate: weekStart(date) }),
        getDishes(),
        getInventory(),
        getSchoolAllergiesOverview().catch(() => ({ data: { data: { students: [] } } })),
        getMealCancellations({ status: 'pending_approval' }).catch(() => ({ data: { data: [] } })),
        getKitchenStaff().catch(() => ({ data: { data: [] } })),
        getEquipments().catch(() => ({ data: { data: [] } })),
        getKitchenRequests().catch(() => ({ data: { data: [] } }))
      ]);
      if (currentRequest !== requestId.current) return;

      const nextPlan = response.data.data;
      const weeklyMenus = menuResponse.data.data || [];
      const classes = nextPlan?.classBreakdown || [];
      const selectedDayKey = dayKey(date);

      const presentIds = new Set(classes.flatMap((item) => (item.presentStudentIds || []).map(String)));
      const classNameById = new Map(classes.map((item) => [String(item.classroomId), item.className]));
      const overviewStudents = allergiesResponse?.data?.data?.students || [];
      const presentAlerts = overviewStudents
        .filter((st) => presentIds.has(String(st.studentId)))
        .map((st) => ({
          ...st,
          className: classNameById.get(String(st.classroomId)) || st.className || '',
          medicalReviewRequired: Boolean(st.medicalNote)
        }));

      const conflictMap = {};
      weeklyMenus
        .filter((menu) => menu.status === 'published')
        .forEach((menu) => {
          const cid = String(menu.classroomId);
          const dayWarnings = (menu.allergyWarnings || []).filter(
            (w) => !w.dayOfWeek || w.dayOfWeek === selectedDayKey
          );
          conflictMap[cid] = dayWarnings;
        });

      setPlan(nextPlan);
      setWarnings(presentAlerts);
      setTotalEnrolledAllergyStudents(
        allergiesResponse?.data?.data?.totalAllergicStudents ??
          overviewStudents.filter((st) => st.hasTrueAllergy).length
      );
      setMenus(weeklyMenus);
      setMenuConflicts(conflictMap);
      setDishes(dishResponse.data.data || []);
      setInventory(inventoryResponse.data.data || []);
      setPendingLateCancels(pendingCancelRes?.data?.data || []);
      setKitchenStaff(staffRes?.data?.data || []);
      setEquipments(equipRes?.data?.data || []);
      setKitchenRequests(reqRes?.data?.data || []);
      setState({
        loading: false,
        error: '',
        updatedAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
      });
    } catch (error) {
      if (currentRequest !== requestId.current) return;
      setPlan(null);
      setWarnings([]);
      setMenus([]);
      setMenuConflicts({});
      setDishes([]);
      setInventory([]);
      setState({
        loading: false,
        error: kitchenErrorMessage(error, 'Không tải được dữ liệu bếp. Hãy thử cập nhật lại.'),
        updatedAt: ''
      });
    }
  }, [date, selectedCampus]);

  useEffect(() => {
    const timer = window.setTimeout(load, 0);
    return () => {
      window.clearTimeout(timer);
      requestId.current += 1;
    };
  }, [load, refreshKey]);

  // Tự động đồng bộ LIVE từ Điểm danh & Đón trả trẻ qua SSE + cơ chế làm mới ngầm định kỳ 25 giây
  useEffect(() => {
    if (date !== today()) return undefined;
    const onLiveEvent = (evt) => {
      const type = evt?.detail?.type || '';
      if (type === 'KITCHEN_SERVING_SYNC' || type === 'STUDENT_GATE_SCAN') {
        void load();
      }
    };
    window.addEventListener('kindexa:campus-live-event', onLiveEvent);
    const pollId = window.setInterval(() => {
      void load();
    }, 25000);
    return () => {
      window.removeEventListener('kindexa:campus-live-event', onLiveEvent);
      window.clearInterval(pollId);
    };
  }, [date, load]);

  const changeDate = (nextDate) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate) || Number.isNaN(new Date(`${nextDate}T00:00:00.000Z`).getTime())) {
      setState((old) => ({ ...old, error: 'Ngày phục vụ không hợp lệ. Hãy chọn lại ngày.', loading: false }));
      return;
    }
    setState((old) => ({ ...old, loading: true, error: '' }));
    setDate(nextDate);
  };

  const refresh = () => {
    setState((old) => ({ ...old, loading: true, error: '' }));
    setRefreshKey((value) => value + 1);
  };

  const handleReviewLateCancel = async (cancelItem, decision) => {
    if (reviewingCancelId) return;
    const isApprove = decision === 'approved';
    const confirmed = await confirmAction(
      isApprove
        ? `Xác nhận DUYỆT phiếu cắt suất muộn của lớp ${cancelItem.className} ("${cancelItem.title}")?\n\nTác động: Hệ thống sẽ trừ suất nấu hôm nay và cập nhật định lượng nguyên liệu.`
        : `Xác nhận TỪ CHỐI phiếu cắt suất muộn của lớp ${cancelItem.className}?\n\nLý do mặc định: Bếp đã chốt đơn thực phẩm tươi.`
    );
    if (!confirmed) return;

    setReviewingCancelId(cancelItem._id);
    setNotice('');
    try {
      await reviewMealCancellation(cancelItem._id, {
        status: decision,
        reviewNote: isApprove
          ? 'Bếp trưởng xác nhận điều chỉnh giảm suất nấu'
          : 'Bếp đã chốt đơn thực phẩm tươi'
      });
      setNotice(
        isApprove
          ? `Đã duyệt giảm suất nấu cho lớp ${cancelItem.className}.`
          : `Đã từ chối phiếu cắt suất muộn của lớp ${cancelItem.className}.`
      );
      refresh();
    } catch (err) {
      setState((old) => ({ ...old, error: kitchenErrorMessage(err, 'Không thể xử lý phiếu cắt suất muộn.') }));
    } finally {
      setReviewingCancelId('');
    }
  };

  const menuByClass = useMemo(() => {
    const map = new Map();
    menus.forEach((menu) => {
      const key = String(menu.classroomId);
      if (!map.has(key) || (menu.status === 'published' && map.get(key).status !== 'published')) {
        map.set(key, menu);
      }
    });
    return map;
  }, [menus]);

  const ingredientPlan = useMemo(
    () =>
      plan
        ? buildKitchenIngredientPlan({
            classes: plan.classBreakdown || [],
            menus,
            dishes,
            inventory,
            date,
            dayOfWeek: dayKey(date)
          })
        : null,
    [plan, menus, dishes, inventory, date]
  );

  const activeTeamCount = useMemo(
    () => kitchenStaff.filter((m) => m.status === 'active').length,
    [kitchenStaff]
  );

  const handlePrintKitchenServingSheet = () => {
    if (!plan) return;
    const esc = (str) =>
      String(str ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
    const dateLabel = date.split('-').reverse().join('/');
    const classRowsHtml = (plan.classBreakdown || [])
      .map(
        (c) => `<tr>
          <td><strong>${esc(c.className)}</strong></td>
          <td style="text-align:center">${c.totalEnrolledStudents}</td>
          <td style="text-align:center"><strong>${date > today() ? c.projectedServings : c.recommendedServings}</strong>${representativeNoteOf(c, date > today()) ? `<br/><small>${esc(representativeNoteOf(c, date > today()))}</small>` : ''}</td>
          <td style="text-align:center">${c.standardServingsCount ?? c.recommendedServings}</td>
          <td style="text-align:center">${c.allergyTraysCount || 0}</td>
          <td>${c.excludedServingsCount > 0 ? `Trừ ${c.excludedServingsCount} suất cắt/mang riêng` : '—'}</td>
        </tr>`
      )
      .join('');

    const allergyRowsHtml = warnings.length
      ? warnings
          .map(
            (st) => `<tr>
              <td><strong>${esc(st.studentName)}</strong></td>
              <td>${esc(st.className)}</td>
              <td>${esc(
                (st.allergies || [])
                  .map((a) => `${a.allergenLabel || formatAllergenLabelVi(a.allergen)} (${SEVERITY_LABELS_VI[a.severity] || a.severity})`)
                  .join('; ') || st.dietarySummary || 'Chế độ ăn riêng'
              )}</td>
              <td>${esc(st.medicalNote || st.dietaryNote || 'Tách khay riêng trước khi chia lớp')}</td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="4" style="text-align:center">Không có trẻ có mặt hôm nay cần tách khay dị ứng.</td></tr>';

    const win = window.open('', '_blank', 'width=920,height=760');
    if (!win) return;
    win.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8" />
      <title>Phiếu Chia Suất & Khay Dị Ứng - ${esc(dateLabel)}</title>
      <style>
        body { font-family: Arial, sans-serif; color: #0f172a; padding: 20px; line-height: 1.45; }
        h1 { font-size: 20px; margin: 0 0 4px; text-transform: uppercase; }
        h2 { font-size: 15px; margin: 18px 0 8px; text-transform: uppercase; border-bottom: 2px solid #0f172a; padding-bottom: 4px; }
        .meta { font-size: 14px; margin-bottom: 12px; color: #334155; }
        .summary { display: flex; gap: 18px; background: #f8fafc; border: 1.5px solid #94a3b8; padding: 10px 14px; border-radius: 8px; font-size: 15px; }
        table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 14px; }
        th, td { border: 1px solid #64748b; padding: 8px 10px; text-align: left; }
        th { background: #e2e8f0; font-weight: 700; }
        .signs { display: flex; justify-content: space-between; margin-top: 28px; font-size: 14px; text-align: center; }
        @media print { button { display: none; } }
      </style></head><body>
      <div style="display:flex;justify-content:space-between;align-items:flex-start">
        <div>
          <h1>PHIẾU CHỐT SUẤT NẤU, CHIA KHAY LỚP &amp; CẢNH BÁO DỊ ỨNG</h1>
          <div class="meta">Ngày phục vụ: <strong>${esc(dateLabel)}</strong> · In lúc: ${esc(new Date().toLocaleString('vi-VN'))}</div>
        </div>
        <button onclick="window.print()" style="padding:8px 16px;font-weight:700;cursor:pointer">In phiếu dán Bếp</button>
      </div>
      <div class="summary">
        <div>Suất trưa cần nấu: <strong>${lunchTotalOf(plan, date > today())} suất</strong></div>
        <div>Suất thường: <strong>${plan.totalStandardServings ?? plan.totalRecommendedServings}</strong></div>
        <div>Khay dị ứng riêng: <strong>${plan.totalAllergyTrays || 0}</strong></div>
        <div>Lớp đã chốt: <strong>${plan.confirmedClassesCount || 0}/${(plan.classBreakdown || []).length}</strong></div>
      </div>
      <h2>1. Bảng Chia Suất Theo Từng Lớp</h2>
      <table>
        <thead><tr><th>Lớp</th><th>Sĩ số</th><th>Tổng suất Bếp giao</th><th>Suất thường</th><th>Khay dị ứng riêng</th><th>Ghi chú cắt suất</th></tr></thead>
        <tbody>${classRowsHtml}</tbody>
      </table>
      <h2>2. Danh Sách Trẻ Dị Ứng / Chế Độ Ăn Riêng Cần Tách Khay (${warnings.length} trẻ)</h2>
      <table>
        <thead><tr><th>Họ tên học sinh</th><th>Lớp</th><th>Dị ứng / Kiêng khem</th><th>Hướng dẫn chế biến &amp; chia khay</th></tr></thead>
        <tbody>${allergyRowsHtml}</tbody>
      </table>
      <div class="signs">
        <div><strong>Người chia suất</strong><br/><br/><br/>(Ký, ghi rõ họ tên)</div>
        <div><strong>Kiểm thực &amp; Lưu mẫu 24h</strong><br/><br/><br/>(Ký, ghi rõ họ tên)</div>
        <div><strong>Bếp trưởng xác nhận</strong><br/><br/><br/>(Ký, ghi rõ họ tên)</div>
      </div>
    </body></html>`);
    win.document.close();
  };

  const tabs = [
    { key: 'today', label: '1. Suất nấu & Thực đơn', icon: 'utensils' },
    { key: 'procurement', label: '2. Đi chợ & Định lượng', icon: 'clipboardCheck' },
    { key: 'servings', label: '3. Chia ăn & Giao lớp', icon: 'checkCircle' },
    { key: 'safety', label: '4. ATTP & Chốt ngày', icon: 'shieldCheck' },
    { key: 'team', label: `5. Tổ Bếp (${activeTeamCount})`, icon: 'users' },
    { key: 'equipment', label: `6. Thiết bị & Đề xuất (${equipments.length})`, icon: 'settings' }
  ];

  return (
    <AppShell
      title="Bàn làm việc Bếp trưởng"
      subtitle="Vận hành bếp bán trú 6 bước trong ngày"
      actions={
        <div className="toolbar-buttons">
          <Link className="button button-primary" to="/nutrition?tab=menus">
            <Icon name="utensils" size={15} />
            Lập Thực đơn Tuần
          </Link>
          <Link className="button button-secondary" to="/nutrition?tab=samples">
            <Icon name="shield" size={15} />
            Kho &amp; Lưu mẫu 24h
          </Link>
        </div>
      }
    >
      <main className="chef-dashboard">
        <CampusFilterBar
          campuses={campusesList.length ? campusesList : buildCampusOptions(tenant, campusesList)}
          selectedCampus={branchLocked && lockedCampusName ? lockedCampusName : selectedCampus}
          onSelectCampus={(next) => {
            if (branchLocked) return;
            setState((old) => ({ ...old, loading: true, error: '' }));
            setSelectedCampus(next);
          }}
          canManageCampuses={userRole === 'admin' && !branchLocked}
        />
        {/* Thanh điều khiển ngày phục vụ gọn gàng */}
        <div className="chef-toolbar content-card">
          <div>
            <p className="card-kicker">VẬN HÀNH BẾP BÁN TRÚ</p>
            <h2>Kế hoạch ngày {date.split('-').reverse().join('/')}</h2>
            <p>Đối chiếu sĩ số báo bếp, thực đơn, đi chợ và ca trực theo ngày.</p>
          </div>
          <div className="chef-toolbar-actions">
            <label>
              Ngày phục vụ
              <input type="date" value={date} onChange={(event) => changeDate(event.target.value)} />
            </label>
            <button type="button" className="button button-secondary" onClick={refresh} disabled={state.loading}>
              <Icon name="refresh" size={15} />
              Làm mới
            </button>
          </div>
        </div>

        {state.error && (
          <div className="form-error" role="alert">
            {state.error}
          </div>
        )}
        {notice && (
          <div className="timekeeping-notice success" role="status">
            {notice}
          </div>
        )}
        {state.loading && (
          <SkeletonState label="Đang đối chiếu điểm danh LIVE, thực đơn tuần và nhân sự Tổ Bếp..." cards={4} rows={4} />
        )}

        {!state.loading && plan && (
          <>
            {/* 4 Thẻ chỉ số tổng quan bấm trực tiếp nhảy sang tab tương ứng */}
            <div className="chef-metrics">
              <button
                type="button"
                className="chef-metric chef-metric-main chef-metric-btn"
                onClick={() => setActiveTab('today')}
              >
                <small>{date > today() ? 'DỰ KIẾN SUẤT TRƯA' : 'SUẤT TRƯA BẾP NẤU'}</small>
                <strong>{lunchTotalOf(plan, date > today())}</strong>
                <span>
                  {date > today()
                    ? `Theo sĩ số ${plan.totalEnrolledStudents} trừ đơn nghỉ`
                    : `${plan.totalsByMeal?.lunch?.standardServingsCount ?? plan.totalStandardServings ?? plan.totalRecommendedServings} suất thường · ${plan.totalsByMeal?.lunch?.allergyTraysCount ?? plan.totalAllergyTrays ?? 0} khay riêng`}
                </span>
              </button>

              <button
                type="button"
                className="chef-metric chef-metric-btn"
                onClick={() => setActiveTab('servings')}
              >
                <small>LỚP ĐÃ CHỐT BÁO BẾP</small>
                <strong>
                  {plan.confirmedClassesCount || 0}/{(plan.classBreakdown || []).length}
                </strong>
                <span>
                  {(plan.totalLateAdditions || 0) > 0
                    ? `+${plan.totalLateAdditions} bé đi muộn bổ sung`
                    : plan.totalUnmarkedStudents > 0
                      ? `Còn ${plan.totalUnmarkedStudents} trẻ chưa điểm danh`
                      : 'Tất cả lớp đã điểm danh đủ'}
                </span>
              </button>

              <button
                type="button"
                className="chef-metric chef-metric-alert chef-metric-btn"
                onClick={() => setActiveTab('today')}
              >
                <small>KHAY THAY THẾ DỊ ỨNG</small>
                <strong>{plan.totalAllergyTrays || 0}</strong>
                <span>
                  {warnings.length > 0
                    ? `${warnings.length} trẻ cần lưu ý ăn uống hôm nay`
                    : 'Không có cảnh báo dị ứng hôm nay'}
                </span>
              </button>

              <button
                type="button"
                className="chef-metric chef-metric-team chef-metric-btn"
                onClick={() => setActiveTab('team')}
              >
                <small>THÀNH VIÊN TỔ BẾP</small>
                <strong>
                  {activeTeamCount}/{kitchenStaff.length}
                </strong>
                <span>Bấm để quản lý ca trực &amp; phân công Tổ Bếp</span>
              </button>
            </div>

            {/* Khung duyệt nhanh các phiếu báo cắt suất muộn (chỉ hiện khi có phiếu chờ duyệt) */}
            {pendingLateCancels.length > 0 && (
              <section className="content-card chef-late-cancel-box">
                <strong style={{ color: '#92400E', fontSize: 15 }}>
                  Có {pendingLateCancels.length} phiếu Cô giáo báo cắt suất muộn sau 16:00 cần Bếp trưởng xác nhận:
                </strong>
                <div style={{ display: 'grid', gap: 10 }}>
                  {pendingLateCancels.map((c) => (
                    <div key={c._id} className="chef-late-cancel-row">
                      <div style={{ fontSize: 14 }}>
                        <strong>
                          Lớp {c.className} — Ngày {c.targetDateKey.split('-').reverse().join('/')}: {c.title}
                        </strong>
                        <div style={{ color: '#475569', fontSize: 13, marginTop: 2 }}>
                          Người gửi: {c.createdByName} · Phạm vi:{' '}
                          {c.scope === 'entire_class' ? 'Cả lớp' : `${c.studentIds?.length || 0} học sinh`} · Bữa cắt:{' '}
                          {(c.cancelledMeals || [])
                            .map((m) => ({ breakfast: 'Sáng', morningSnack: 'Phụ sáng', lunch: 'Trưa', afternoonSnack: 'Xế' }[m] || m))
                            .join(', ')}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={Boolean(reviewingCancelId)}
                          onClick={() => handleReviewLateCancel(c, 'approved')}
                        >
                          Duyệt cắt suất
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={Boolean(reviewingCancelId)}
                          onClick={() => handleReviewLateCancel(c, 'rejected')}
                        >
                          Từ chối
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Thanh 5 Tab công việc rõ ràng */}
            <nav className="chef-tab-bar" aria-label="Các bước vận hành Bếp trưởng">
              {tabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`chef-tab-btn ${activeTab === tab.key ? 'is-active' : ''}`}
                  onClick={() => setActiveTab(tab.key)}
                >
                  <Icon name={tab.icon} size={16} />
                  <span>{tab.label}</span>
                </button>
              ))}
            </nav>

            {/* TAB 1: SUẤT NẤU, THỰC ĐƠN HÔM NAY & CẢNH BÁO DỊ ỨNG */}
            {activeTab === 'today' && (
              <div className="chef-tab-panel">
                {plan.totalUnmarkedStudents > 0 && (
                  <div className="chef-attendance-note" role="status">
                    <strong>Còn {plan.totalUnmarkedStudents} trẻ chưa điểm danh sáng:</strong> Số liệu sẽ tự động cập nhật khi các lớp lưu điểm danh.
                  </div>
                )}

                {warnings.length > 0 && (
                  <section className="content-card chef-warnings" style={{ borderColor: '#F59E0B' }}>
                    <div className="chef-section-heading">
                      <div>
                        <p className="card-kicker">ƯU TIÊN AN TOÀN TRƯỚC KHI CHẾ BIẾN</p>
                        <h2>Cảnh báo dị ứng &amp; chế độ ăn hôm nay ({warnings.length} trẻ có mặt)</h2>
                      </div>
                      <span>
                        {warnings.length} trẻ có mặt{totalEnrolledAllergyStudents > 0 ? ` / ${totalEnrolledAllergyStudents} hồ sơ toàn trường` : ''}
                      </span>
                    </div>
                    <div className="chef-warning-list">
                      {warnings.map((student) => {
                        const dietaryTags = [
                          ...(student.dietaryRestrictions || []).map((d) => d.label || d.code),
                          student.foodTexture && student.foodTexture !== 'regular' ? student.foodTextureLabel : '',
                          student.dietaryNote || ''
                        ]
                          .filter(Boolean)
                          .join(' · ');
                        return (
                          <article key={`top-${student.classroomId}-${student.studentId}`}>
                            <div>
                              <strong>{student.studentName}</strong>
                              <small>{student.className}</small>
                            </div>
                            <div>
                              {student.allergies?.length > 0 && (
                                <p>
                                  <b>Dị ứng:</b>{' '}
                                  {student.allergies
                                    .map((allergy) =>
                                      [
                                        allergy.allergenLabel || formatAllergenLabelVi(allergy.allergen),
                                        SEVERITY_LABELS_VI[allergy.severity] || allergy.severity,
                                        allergy.note
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')
                                    )
                                    .join('; ')}
                                </p>
                              )}
                              {(student.dietarySummary || dietaryTags) && (
                                <p>
                                  <b>Chế độ ăn / Độ thô:</b> {student.dietarySummary || dietaryTags}
                                </p>
                              )}
                              {student.medicalReviewRequired && student.medicalNote && (
                                <p>
                                  <b>Cần xác nhận với y tế trường:</b> {student.medicalNote}
                                </p>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                )}

                <section className="content-card chef-classes">
                  <div className="chef-section-heading">
                    <div>
                      <p className="card-kicker">SĨ SỐ BÁO BẾP THEO LỚP</p>
                      <h2>Suất cần chuẩn bị hôm nay</h2>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <small>Cập nhật lúc {state.updatedAt}</small>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={handlePrintKitchenServingSheet}
                      >
                        <Icon name="fileText" size={15} />
                        <span>In phiếu chia suất dán Bếp</span>
                      </button>
                    </div>
                  </div>
                  <div className="chef-class-list">
                    {plan.classBreakdown?.map((item) => (
                      <article key={item.classroomId}>
                        <div>
                          <strong>{item.className}</strong>
                          <small style={{ display: 'block', marginTop: 3 }}>
                            {item.morningReport?.status === 'teacher_confirmed'
                              ? `Đã chốt Bếp · ${item.standardServingsCount} thường${item.allergyTraysCount > 0 ? ` + ${item.allergyTraysCount} khay riêng` : ''}`
                              : item.attendanceComplete
                                ? `Điểm danh đủ · ${item.standardServingsCount} thường${item.allergyTraysCount > 0 ? ` + ${item.allergyTraysCount} khay riêng` : ''}`
                                : `Còn ${item.unmarkedCount} trẻ chưa điểm danh`}
                          </small>
                          {representativeNoteOf(item, date > today()) && (
                            <small style={{ color: '#9D174D', fontWeight: 800, display: 'block' }}>
                              {representativeNoteOf(item, date > today())}
                            </small>
                          )}
                          {(item.excludedServingsCount || 0) > 0 && (
                            <small style={{ color: '#9D174D', fontWeight: 700, display: 'block' }}>
                              Trừ {item.excludedServingsCount} suất cắt / mang đồ riêng
                            </small>
                          )}
                          {(item.morningReport?.lateAdditionsCount || 0) > 0 && (
                            <small style={{ color: '#C2410C', fontWeight: 800, display: 'block' }}>
                              +{item.morningReport.lateAdditionsCount} suất đi muộn bổ sung
                            </small>
                          )}
                        </div>
                        <div className="chef-class-count">
                          <strong>{date > today() ? item.projectedServings : item.recommendedServings}</strong>
                          <span>/ {item.totalEnrolledStudents} trẻ</span>
                        </div>
                      </article>
                    ))}
                  </div>
                  {!plan.classBreakdown?.length && <p className="chef-empty">Chưa có lớp đang hoạt động.</p>}
                </section>

                <section className="content-card chef-menus">
                  <div className="chef-section-heading">
                    <div>
                      <p className="card-kicker">THỰC ĐƠN NGÀY</p>
                      <h2>Món cần chuẩn bị theo lớp</h2>
                    </div>
                    <Link className="button button-primary" to="/nutrition?tab=menus">
                      Quản lý Thực đơn Tuần
                    </Link>
                  </div>
                  <div className="chef-menu-list">
                    {plan.classBreakdown?.map((item) => {
                      const menu = menuByClass.get(String(item.classroomId));
                      const day =
                        menu?.status === 'published'
                          ? menu.days?.find((entry) => entry.dayOfWeek === dayKey(date))
                          : null;
                      const conflicts = menu?.status === 'published' ? menuConflicts[String(item.classroomId)] || [] : [];
                      const unresolvedConflicts = conflicts.filter((w) => !w.resolved);
                      const traySubstitutions = conflicts.filter((w) => w.resolved);
                      return (
                        <article key={item.classroomId} className={day ? '' : 'chef-menu-missing'}>
                          <div className="chef-menu-head">
                            <strong>{item.className}</strong>
                            <span>{item.recommendedServings} suất</span>
                          </div>
                          {!day ? (
                            <p className="chef-menu-status">
                              {menu && menu.status !== 'published'
                                ? 'Thực đơn tuần đang chờ duyệt (chưa công bố).'
                                : 'Chưa có thực đơn công bố cho ngày này.'}
                            </p>
                          ) : (
                            <>
                              <div className="chef-meal-list">
                                {todayMeals(day).map(([label, mealDishes]) => (
                                  <div key={label}>
                                    <small>{label}</small>
                                    <strong>{mealDishes}</strong>
                                  </div>
                                ))}
                              </div>
                              {traySubstitutions.length > 0 && (
                                <p className="chef-menu-tray-note" role="status">
                                  <strong>Khay ăn riêng ({traySubstitutions.length} lưu ý):</strong>{' '}
                                  {traySubstitutions
                                    .map(
                                      (w) =>
                                        `${w.studentName} (${formatAllergenLabelVi(w.allergenCode || w.allergenMatched)} → ${w.replacementDishName || 'Khay chế biến riêng'})`
                                    )
                                    .join('; ')}
                                  .
                                </p>
                              )}
                              {unresolvedConflicts.length > 0 && (
                                <p className="chef-menu-conflict" role="alert">
                                  {unresolvedConflicts.length} xung đột dị ứng chưa xử lý:{' '}
                                  {unresolvedConflicts
                                    .map(
                                      (warning) =>
                                        `${warning.dishName} (${formatAllergenLabelVi(warning.allergenCode || warning.allergenMatched)} · ${warning.studentName})`
                                    )
                                    .join('; ')}
                                  . Cần tách khay riêng và báo điều chỉnh thực đơn.
                                </p>
                              )}
                            </>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>

                <section className="content-card chef-warnings">
                  <div className="chef-section-heading">
                    <div>
                      <p className="card-kicker">CẦN XEM TRƯỚC KHI NẤU</p>
                      <h2>Cảnh báo dị ứng &amp; chế độ ăn hôm nay</h2>
                    </div>
                    <span>
                      {warnings.length} trẻ có mặt{totalEnrolledAllergyStudents > 0 ? ` / ${totalEnrolledAllergyStudents} hồ sơ toàn trường` : ''}
                    </span>
                  </div>
                  {warnings.length ? (
                    <div className="chef-warning-list">
                      {warnings.map((student) => {
                        const dietaryTags = [
                          ...(student.dietaryRestrictions || []).map((d) => d.label || d.code),
                          student.foodTexture && student.foodTexture !== 'regular' ? student.foodTextureLabel : '',
                          student.dietaryNote || ''
                        ]
                          .filter(Boolean)
                          .join(' · ');
                        return (
                          <article key={`${student.classroomId}-${student.studentId}`}>
                            <div>
                              <strong>{student.studentName}</strong>
                              <small>{student.className}</small>
                            </div>
                            <div>
                              {student.allergies?.length > 0 && (
                                <p>
                                  <b>Dị ứng:</b>{' '}
                                  {student.allergies
                                    .map((allergy) =>
                                      [
                                        allergy.allergenLabel || formatAllergenLabelVi(allergy.allergen),
                                        SEVERITY_LABELS_VI[allergy.severity] || allergy.severity,
                                        allergy.note
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')
                                    )
                                    .join('; ')}
                                </p>
                              )}
                              {(student.dietarySummary || dietaryTags) && (
                                <p>
                                  <b>Chế độ ăn / Độ thô:</b> {student.dietarySummary || dietaryTags}
                                </p>
                              )}
                              {student.medicalReviewRequired && student.medicalNote && (
                                <p>
                                  <b>Cần xác nhận với y tế trường:</b> {student.medicalNote}
                                </p>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="chef-empty">
                      {totalEnrolledAllergyStudents > 0
                        ? `Chưa có trẻ thuộc diện dị ứng được điểm danh có mặt (toàn trường có ${totalEnrolledAllergyStudents} hồ sơ lưu ý).`
                        : 'Không có lưu ý dị ứng trong số trẻ có mặt hôm nay.'}
                    </p>
                  )}
                  <p className="chef-safety-note">
                    Lưu ý bệnh lý cần xác nhận với Y tế trường &amp; Ban Giám hiệu trước khi đổi chế độ ăn.
                  </p>
                </section>
              </div>
            )}

            {/* TAB 2: ĐI CHỢ THEO NGÀY & ĐỐI CHIẾU ĐỊNH LƯỢNG KHO */}
            {activeTab === 'procurement' && (
              <div className="chef-tab-panel">
                <DailyIngredientProcurementPanel
                  key={`procurement-${date}-${refreshKey}`}
                  date={date}
                  canManage={['admin', 'chef', 'principal', 'accountant'].includes(userRole)}
                  onReceived={refresh}
                />

                <section className="content-card chef-ingredients">
                  <div className="chef-section-heading">
                    <div>
                      <p className="card-kicker">ĐỐI CHIẾU CÔNG THỨC &amp; TỒN KHO</p>
                      <h2>Kiểm tra định lượng nguyên liệu món ăn</h2>
                    </div>
                    <Link className="button button-secondary" to="/nutrition?tab=inventory">
                      Mở Kho Thực phẩm
                    </Link>
                  </div>
                  <p className="chef-ingredient-hint">
                    Nhu cầu = định lượng món cho 1 trẻ × số suất thực tế theo điểm danh &amp; cắt suất.
                  </p>
                  {ingredientPlan &&
                    (ingredientPlan.missingMenus.length > 0 ||
                      ingredientPlan.missingRecipes.length > 0 ||
                      ingredientPlan.incompatibleStockUnits.length > 0) && (
                      <div className="chef-ingredient-warning" role="status">
                        <strong>Chưa thể đối chiếu đầy đủ nguyên liệu:</strong>
                        {ingredientPlan.missingMenus.length > 0 && (
                          <p>Thiếu thực đơn đã công bố: {ingredientPlan.missingMenus.join(', ')}.</p>
                        )}
                        {ingredientPlan.missingRecipes.length > 0 && (
                          <p>
                            Món chưa có công thức/định lượng: {ingredientPlan.missingRecipes.join(', ')}. Cập nhật trong &ldquo;Thư viện Món ăn&rdquo;.
                          </p>
                        )}
                        {ingredientPlan.incompatibleStockUnits.length > 0 && (
                          <p>Đơn vị công thức và kho chưa khớp: {ingredientPlan.incompatibleStockUnits.join('; ')}.</p>
                        )}
                      </div>
                    )}
                  <div className="chef-ingredient-table-wrap">
                    <table className="chef-ingredient-table">
                      <thead>
                        <tr>
                          <th>Nguyên liệu</th>
                          <th>Cần chuẩn bị</th>
                          <th>Tồn khả dụng</th>
                          <th>Còn thiếu</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(ingredientPlan?.rows || []).map((row) => (
                          <tr key={row.key || `${row.ingredientId || row.nameKey}:${row.unit}`}>
                            <td>{row.ingredientName}</td>
                            <td>{displayIngredientQuantity(row.required, row.unit, row.ingredientName)}</td>
                            <td>{displayIngredientQuantity(row.available, row.unit, row.ingredientName)}</td>
                            <td className={row.shortage > 0 ? 'is-short' : 'is-enough'}>
                              {row.shortage > 0
                                ? displayIngredientQuantity(row.shortage, row.unit, row.ingredientName)
                                : 'Đủ theo sổ kho'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!(ingredientPlan?.rows || []).length && (
                      <p className="chef-empty">
                        Chưa có định lượng nguyên liệu để đối chiếu. Hãy công bố Thực đơn Tuần và khai báo định lượng cho món ăn.
                      </p>
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* TAB 3: CHIA ĂN & GIAO LỚP */}
            {activeTab === 'servings' && (
              <div className="chef-tab-panel">
                <MealServingOperationsPanel
                  key={`servings-${date}-${selectedCampus}`}
                  role={userRole}
                  date={date}
                  campus={selectedCampus !== 'all' ? selectedCampus : ''}
                  classes={plan.classBreakdown || []}
                  publishedClassIds={
                    new Set(
                      [...menuByClass.entries()]
                        .filter(([, m]) => m?.status === 'published' && m.days?.some((d) => d.dayOfWeek === dayKey(date)))
                        .map(([cid]) => String(cid))
                    )
                  }
                />
              </div>
            )}

            {/* TAB 4: AN TOÀN THỰC PHẨM (KIỂM THỰC 3 BƯỚC) & CHỐT ĐỐI CHIẾU CUỐI NGÀY */}
            {activeTab === 'safety' && (
              <div className="chef-tab-panel">
                <div className="content-card chef-sample-shortcut">
                  <div>
                    <p className="card-kicker">QUYẾT ĐỊNH 1246/QĐ-BYT</p>
                    <h3 style={{ margin: '4px 0', color: '#0F172A', fontSize: 17 }}>Sổ Lưu mẫu Thức ăn 24 giờ (Biểu mẫu số 5)</h3>
                    <p style={{ margin: 0, color: '#334155', fontSize: 14 }}>
                      Niêm phong lưu mẫu 24h cho từng món ăn chín, canh, sữa và khay dị ứng trước khi chia ăn cho các lớp.
                    </p>
                  </div>
                  <Link className="button button-primary" to="/nutrition?tab=samples">
                    <Icon name="shield" size={16} />
                    Mở Sổ Lưu mẫu 24h
                  </Link>
                </div>
                <KitchenSafetyPanel
                  key={`safety-${date}-${selectedCampus}`}
                  role={userRole}
                  date={date}
                  campus={selectedCampus !== 'all' ? selectedCampus : ''}
                />
                <KitchenReconciliationPanel
                  key={`reconciliation-${date}-${selectedCampus}`}
                  role={userRole}
                  date={date}
                  campus={selectedCampus !== 'all' ? selectedCampus : ''}
                />
              </div>
            )}

            {/* TAB 5: QUẢN LÝ TỔ BẾP & PHÂN CÔNG THÀNH VIÊN */}
            {activeTab === 'team' && (
              <div className="chef-tab-panel">
                <KitchenTeamPanel
                  staffList={kitchenStaff}
                  canManage={canManageTeam}
                  onChanged={load}
                />
              </div>
            )}

            {/* TAB 6: THIẾT BỊ BẾP, SỔ VỆ SINH BẢO DƯỠNG & PHIẾU ĐỀ XUẤT MUA SẮM BẾP */}
            {activeTab === 'equipment' && (
              <div className="chef-tab-panel">
                <KitchenEquipmentPanel
                  equipments={equipments}
                  requests={kitchenRequests}
                  canManage={canManageTeam}
                  canApproveRequest={['admin', 'principal', 'accountant'].includes(userRole)}
                  onChanged={load}
                />
              </div>
            )}
          </>
        )}
      </main>
    </AppShell>
  );
}
