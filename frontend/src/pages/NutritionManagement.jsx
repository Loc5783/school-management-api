/**
 * Phân hệ Bếp ăn Bán trú, Duyệt Thực đơn Tuần, Kho Thực phẩm & Sổ Lưu mẫu 24h (QĐ 1246/QĐ-BYT).
 *
 * Quy trình phối hợp chuẩn thực tế trường mầm non:
 * 1. Trưởng bếp / Phó bếp (`chef`): Lập trước thực đơn 1 tuần (cho 1 lớp hoặc đồng loạt toàn trường) -> Gửi trình duyệt.
 * 2. Hiệu trưởng / Phó Hiệu trưởng (`principal`) HOẶC Tổng phụ trách (`teacher` giữ vị trí quản lý chuyên môn / tổng phụ trách):
 *    Phê duyệt & Công bố (từng lớp hoặc đồng loạt) -> Hệ thống tự động gửi thông báo xuống Bếp, Giáo viên lớp & Phụ huynh.
 * 3. Lưu mẫu Thực phẩm 24h: Tuân thủ Quyết định 1246/QĐ-BYT của Bộ Y tế Việt Nam (đặc >= 100g, lỏng >= 150ml, tủ 2-8°C, đủ >= 24h).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import MealServingOperations from '../components/MealServingOperations';
import FoodSampleRegistryPanel from '../components/FoodSampleRegistryPanel';
import WeeklyMenuBuilderModal from '../components/WeeklyMenuBuilderModal';
import { isGeneralSupervisorTeacher } from '../utils/roleWorkspaceConfig';
import { getStoredUser } from '../utils/storage';
import {
  approveKitchenRequest,
  approveMenu,
  archiveMenu,
  cloneMenu,
  createBulkMenus,
  createDish,
  createIngredient,
  createKitchenRequest,
  createMenu,
  deleteDish,
  deleteIngredient,
  disposeInventoryLot,
  exportInventoryStock,
  getClassroomDietaryAlerts,
  getDailyMealFinancials,
  getDailyServingPlan,
  getDishes,
  getEquipments,
  getIngredients,
  getInventory,
  getInventoryAlerts,
  getInventoryReconciliations,
  getInventoryTransactions,
  getKitchenClassrooms,
  getKitchenRequests,
  getWeeklyMenus,
  importInventoryStock,
  reconcileInventoryLot,
  returnMenuForRevision,
  returnUnusedFood,
  submitMenuForApproval,
  updateDish,
  updateIngredient,
  updateMenu
} from '../api/nutrition';
import './FinanceManagement.css';
import './NutritionManagement.css';

const MENU_DAYS = [
  { key: 'monday', label: 'Thứ Hai' },
  { key: 'tuesday', label: 'Thứ Ba' },
  { key: 'wednesday', label: 'Thứ Tư' },
  { key: 'thursday', label: 'Thứ Năm' },
  { key: 'friday', label: 'Thứ Sáu' }
];

const ALLERGEN_OPTIONS = [
  { value: 'gluten', label: 'Gluten / lúa mì' },
  { value: 'crustacean', label: 'Tôm, cua (giáp xác)' },
  { value: 'fish', label: 'Cá' },
  { value: 'egg', label: 'Trứng' },
  { value: 'milk', label: 'Sữa bò' },
  { value: 'peanut', label: 'Đậu phộng (lạc)' },
  { value: 'soy', label: 'Đậu nành' },
  { value: 'sesame', label: 'Mè / vừng' },
  { value: 'tree_nut', label: 'Hạt cây' },
  { value: 'mollusc', label: 'Nghêu, sò, ốc' }
];
const ALLERGEN_LABELS = Object.fromEntries(ALLERGEN_OPTIONS.map(({ value, label }) => [value, label]));

const DISH_CATEGORY_LABELS = {
  main_course: 'Món mặn chính',
  stir_fry: 'Rau / xào',
  soup: 'Canh / súp',
  snack: 'Bữa phụ',
  dessert: 'Tráng miệng',
  beverage: 'Đồ uống',
  side_dish: 'Món kèm'
};

const INGREDIENT_CATEGORY_LABELS = {
  meat: 'Thịt gia súc / gia cầm',
  seafood: 'Thủy hải sản',
  vegetable: 'Rau củ tươi',
  fruit: 'Trái cây',
  dry_grain: 'Gạo / đồ khô',
  dairy: 'Sữa & chế phẩm',
  spice: 'Gia vị',
  other: 'Khác'
};

const MENU_STATUS_META = {
  draft: { label: 'Bản nháp (Chưa gửi duyệt)', cls: 'is-draft', short: 'Nháp' },
  pending_approval: { label: 'Chờ phê duyệt', cls: 'is-partial', short: 'Chờ duyệt' },
  published: { label: 'Đã phê duyệt & Công bố', cls: 'is-paid', short: 'Đã duyệt' },
  archived: { label: 'Đã lưu trữ', cls: 'is-approved', short: 'Lưu trữ' }
};

const MEAL_TYPE_LABELS = {
  breakfast: 'Bữa sáng',
  morningSnack: 'Phụ sáng',
  lunch: 'Bữa trưa',
  afternoonSnack: 'Xế chiều',
  dinner: 'Bữa tối',
  general: 'Dùng chung'
};

const PAGE_SIZE = 10;

const createEmptyDishForm = () => ({
  name: '',
  category: 'main_course',
  calories: 180,
  protein: 15,
  fat: 6,
  carbs: 10,
  servingSizeGram: 100,
  allergens: [],
  ingredients: []
});

const dateToInput = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getMonday = (value) => {
  const date = value
    ? typeof value === 'string'
      ? new Date(`${value.slice(0, 10)}T12:00:00`)
      : new Date(value)
    : new Date();
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return dateToInput(date);
};

const addCalendarDays = (workDate, amount) => {
  const date = new Date(`${workDate.slice(0, 10)}T12:00:00`);
  date.setDate(date.getDate() + amount);
  return dateToInput(date);
};

const formatShortDateVN = (ymd) => {
  if (!ymd) return '—';
  const [y, m, d] = String(ymd).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

const emptyMeal = () => ({ items: [] });

const createBlankMenu = (classroomId, startDate) => ({
  classroomId,
  startDate,
  dietaryType: 'standard',
  days: MENU_DAYS.map(({ key }) => ({
    dayOfWeek: key,
    breakfast: emptyMeal(),
    morningSnack: emptyMeal(),
    lunch: {
      mainDishes: [],
      stirFryDishes: [],
      soupDishes: [],
      desserts: []
    },
    afternoonSnack: emptyMeal()
  }))
});

const mapExistingDaysToForm = (sourceDays = []) =>
  MENU_DAYS.map(({ key }) => {
    const found = sourceDays.find((d) => d.dayOfWeek === key);
    if (!found) {
      return {
        dayOfWeek: key,
        breakfast: emptyMeal(),
        morningSnack: emptyMeal(),
        lunch: { mainDishes: [], stirFryDishes: [], soupDishes: [], desserts: [] },
        afternoonSnack: emptyMeal()
      };
    }
    const mapSlot = (meal) => {
      const arr = Array.isArray(meal?.items) && meal.items.length ? meal.items : meal?.dishId ? [meal] : [];
      return { items: arr.filter((x) => x?.dishId).map((x) => ({ dishId: String(x.dishId) })) };
    };
    const mapLunch = (listKey, legacyKey) => {
      const arr =
        Array.isArray(found.lunch?.[listKey]) && found.lunch[listKey].length
          ? found.lunch[listKey]
          : found.lunch?.[legacyKey]?.dishId
            ? [found.lunch[legacyKey]]
            : [];
      return arr.filter((x) => x?.dishId).map((x) => ({ dishId: String(x.dishId) }));
    };
    return {
      dayOfWeek: key,
      breakfast: mapSlot(found.breakfast),
      morningSnack: mapSlot(found.morningSnack),
      lunch: {
        mainDishes: mapLunch('mainDishes', 'mainDish'),
        stirFryDishes: mapLunch('stirFryDishes', 'stirFryDish'),
        soupDishes: mapLunch('soupDishes', 'soupDish'),
        desserts: mapLunch('desserts', 'dessert')
      },
      afternoonSnack: mapSlot(found.afternoonSnack)
    };
  });

const getMealCalories = (meal) =>
  Array.isArray(meal?.items) && meal.items.length
    ? meal.items.reduce((total, item) => total + Number(item.calories || 0), 0)
    : Number(meal?.calories || 0);

const getLunchCalories = (lunch) => {
  const groups = [
    lunch?.mainDishes || (lunch?.mainDish?.dishId ? [lunch.mainDish] : []),
    lunch?.stirFryDishes || (lunch?.stirFryDish?.dishId ? [lunch.stirFryDish] : []),
    lunch?.soupDishes || (lunch?.soupDish?.dishId ? [lunch.soupDish] : []),
    lunch?.desserts || (lunch?.dessert?.dishId ? [lunch.dessert] : [])
  ];
  return groups.flat().reduce((total, item) => total + Number(item.calories || 0), 0) || Number(lunch?.calories || 0);
};

const getDayCalories = (day) =>
  Number(day.totalCalories) ||
  getMealCalories(day.breakfast) +
    getMealCalories(day.morningSnack) +
    getLunchCalories(day.lunch) +
    getMealCalories(day.afternoonSnack);

const getDishNames = (meal) => {
  const items = Array.isArray(meal?.items) && meal.items.length ? meal.items : meal?.dishName ? [meal] : [];
  return items.map((item) => item.dishName).filter(Boolean).join(', ') || 'Chưa xếp';
};

const getLunchDishNames = (lunch, collectionKey, legacyKey) => {
  const items =
    Array.isArray(lunch?.[collectionKey]) && lunch[collectionKey].length
      ? lunch[collectionKey]
      : lunch?.[legacyKey]?.dishName
        ? [lunch[legacyKey]]
        : [];
  return items.map((item) => item.dishName).filter(Boolean).join(', ') || '—';
};

const summarizeAvailableInventory = (inventoryLots = []) =>
  Object.values(
    inventoryLots
      .filter((lot) => Number(lot.quantity) > 0 && ['available', 'near_expiry'].includes(lot.status))
      .reduce((summary, lot) => {
        const ingredientId = typeof lot.ingredientId === 'object' ? lot.ingredientId?._id : lot.ingredientId;
        const key = String(ingredientId || lot.ingredientName);
        if (!summary[key]) {
          summary[key] = {
            key,
            ingredientName: lot.ingredientName,
            unit: lot.unit,
            quantity: 0,
            lots: 0,
            locations: new Set(),
            nearestExpiryDate: lot.expiryDate
          };
        }
        summary[key].quantity += Number(lot.quantity) || 0;
        summary[key].lots += 1;
        if (lot.storageLocation) summary[key].locations.add(lot.storageLocation);
        if (
          lot.expiryDate &&
          (!summary[key].nearestExpiryDate || new Date(lot.expiryDate) < new Date(summary[key].nearestExpiryDate))
        ) {
          summary[key].nearestExpiryDate = lot.expiryDate;
        }
        return summary;
      }, {})
  )
    .map((item) => ({ ...item, locations: [...item.locations].join(', ') }))
    .sort((left, right) => left.ingredientName.localeCompare(right.ingredientName, 'vi'));

const paginate = (items, requestedPage) => {
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const page = Math.min(Math.max(requestedPage, 1), totalPages);
  return { page, totalPages, rows: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) };
};

function PaginationControls({ pagination, total, onPageChange }) {
  if (total <= PAGE_SIZE) return null;
  return (
    <div className="nutrition-pagination">
      <span>
        Hiển thị {(pagination.page - 1) * PAGE_SIZE + 1}–{Math.min(pagination.page * PAGE_SIZE, total)} / {total} dòng
      </span>
      <div>
        <button type="button" disabled={pagination.page === 1} onClick={() => onPageChange(pagination.page - 1)}>
          ‹ Trước
        </button>
        <span>
          Trang {pagination.page}/{pagination.totalPages}
        </span>
        <button
          type="button"
          disabled={pagination.page === pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
        >
          Sau ›
        </button>
      </div>
    </div>
  );
}

export default function NutritionManagement() {
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUser = getStoredUser() || {};
  const sessionRole = currentUser.role || '';
  const isSupervisor =
    isGeneralSupervisorTeacher(currentUser) ||
    (sessionRole === 'teacher' && currentUser.employeeInfo?.position === 'general_supervisor');
  const isRegularTeacher = sessionRole === 'teacher' && !isSupervisor;
  const isParent = sessionRole === 'parent';
  const isExecutiveOrSupervisor = sessionRole === 'principal' || isSupervisor;

  const canManageMenuContent = ['admin', 'chef'].includes(sessionRole);
  const canManageInventory = ['admin', 'chef'].includes(sessionRole);
  const canManageSamples = ['admin', 'chef'].includes(sessionRole);
  const canApproveMenus = ['admin', 'principal'].includes(sessionRole) || isSupervisor;
  const canReconcileInventory = sessionRole === 'admin';
  const canApproveKitchenRequest = ['admin', 'principal', 'accountant'].includes(sessionRole);
  const canViewFinance = ['admin', 'principal'].includes(sessionRole);

  const thisMonday = useMemo(() => getMonday(), []);
  const nextMonday = useMemo(() => addCalendarDays(thisMonday, 7), [thisMonday]);

  // Chuẩn hóa tab khởi tạo từ URL query (hỗ trợ cả các bookmark cũ)
  const resolveValidTab = useCallback(
    (rawTab) => {
      if (isParent) return 'menus';
      if (isRegularTeacher) return ['menus', 'servings'].includes(rawTab) ? rawTab : 'menus';
      if (['dailyKitchenReport', 'finance', 'equipment'].includes(rawTab)) return 'menuArchive';
      if (rawTab === 'inventoryAudit') return 'inventory';
      const allowed = isExecutiveOrSupervisor
        ? ['menus', 'samples', 'inventory', 'menuArchive']
        : ['menus', 'samples', 'inventory', 'dishes', 'menuArchive'];
      return allowed.includes(rawTab) ? rawTab : 'menus';
    },
    [isParent, isRegularTeacher, isExecutiveOrSupervisor]
  );

  const [activeTab, setActiveTab] = useState(() => resolveValidTab(searchParams.get('tab') || 'menus'));
  const [inventorySubview, setInventorySubview] = useState(() =>
    searchParams.get('tab') === 'inventoryAudit' ? 'audit' : 'lots'
  );
  const [archiveSubview, setArchiveSubview] = useState(() => {
    const raw = searchParams.get('tab');
    if (raw === 'dailyKitchenReport') return 'servings';
    if (raw === 'finance') return 'finance';
    if (raw === 'equipment') return 'equipment';
    return 'menus';
  });

  const switchTab = (nextKey) => {
    setActiveTab(nextKey);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', nextKey);
    setSearchParams(nextParams, { replace: true });
  };

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  const showFeedback = useCallback((type, text) => {
    setMessage({ type, text });
    window.setTimeout(() => {
      setMessage((prev) => (prev.text === text ? { type: '', text: '' } : prev));
    }, 4500);
  }, []);

  // Dữ liệu Lớp & Thực đơn tuần
  const [classrooms, setClassrooms] = useState([]);
  const [classroomLoadError, setClassroomLoadError] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedWeekStart, setSelectedWeekStart] = useState(() => getMonday());
  const [weekMenus, setWeekMenus] = useState([]);
  const [allMenusHistory, setAllMenusHistory] = useState([]);
  const [selectedArchivedMenu, setSelectedArchivedMenu] = useState(null);
  const [menuArchiveClassId, setMenuArchiveClassId] = useState('');
  const [menuArchiveStatus, setMenuArchiveStatus] = useState('all');
  const [menuArchivePage, setMenuArchivePage] = useState(1);

  // Dữ liệu Món ăn, Kho, Thiết bị & Báo cáo
  const [dishes, setDishes] = useState([]);
  const [ingredients, setIngredients] = useState([]);
  const [inventories, setInventories] = useState([]);
  const [inventoryAlerts, setInventoryAlerts] = useState({ expiredItems: [], expiringItems: [], lowStockAlerts: [] });
  const [reconciliations, setReconciliations] = useState([]);
  const [inventoryTransactions, setInventoryTransactions] = useState([]);
  const [equipments, setEquipments] = useState([]);
  const [kitchenRequests, setKitchenRequests] = useState([]);
  const [servingPlan, setServingPlan] = useState(null);
  const [financialReport, setFinancialReport] = useState(null);
  const [classroomDietaryAlerts, setClassroomDietaryAlerts] = useState([]);
  const [classroomBlockedAllergens, setClassroomBlockedAllergens] = useState([]);

  // Phân trang
  const [inventoryPage, setInventoryPage] = useState(1);
  const [stockSummaryPage, setStockSummaryPage] = useState(1);
  const [transactionPage, setTransactionPage] = useState(1);
  const [auditLotPage, setAuditLotPage] = useState(1);
  const [reconciliationPage, setReconciliationPage] = useState(1);
  const [dishPage, setDishPage] = useState(1);
  const [equipmentPage, setEquipmentPage] = useState(1);
  const [equipmentRequestPage, setEquipmentRequestPage] = useState(1);

  // Điều khiển Hộp thoại (Modals)
  const [showNewMenuModal, setShowNewMenuModal] = useState(false);
  const [templateMenuForBuilder, setTemplateMenuForBuilder] = useState(null);
  const [showEditDayModal, setShowEditDayModal] = useState(false);
  const [editingDayIndex, setEditingDayIndex] = useState(null);
  const [dailyMenuForm, setDailyMenuForm] = useState(null);
  const [returnMenuModalOpen, setReturnMenuModalOpen] = useState(false);
  const [returnReasonText, setReturnReasonText] = useState('');
  const [workflowBusyAction, setWorkflowBusyAction] = useState('');

  const [showNewDishModal, setShowNewDishModal] = useState(false);
  const [editingDishId, setEditingDishId] = useState(null);
  const [newDishForm, setNewDishForm] = useState(createEmptyDishForm);

  const [showImportStockModal, setShowImportStockModal] = useState(false);
  const [showExportStockModal, setShowExportStockModal] = useState(false);
  const [showReturnLotModal, setShowReturnLotModal] = useState(false);
  const [showDisposeLotModal, setShowDisposeLotModal] = useState(false);
  const [showReconcileLotModal, setShowReconcileLotModal] = useState(false);
  const [showIngredientManager, setShowIngredientManager] = useState(false);
  const [showNewIngredientModal, setShowNewIngredientModal] = useState(false);
  const [showNewRequestModal, setShowNewRequestModal] = useState(false);
  const [requestApproval, setRequestApproval] = useState(null);

  // Form states
  const [newMenuForm, setNewMenuForm] = useState(() => createBlankMenu('', nextMonday));
  const [importStockForm, setImportStockForm] = useState({
    ingredientId: '',
    supplierName: '',
    quantity: '',
    costPerUnit: '',
    expiryDate: '',
    storageLocation: 'Kho mát',
    customStorageLocation: ''
  });
  const [newIngredientForm, setNewIngredientForm] = useState({
    name: '',
    category: 'vegetable',
    unit: 'kg',
    minStockAlert: 5,
    description: ''
  });
  const [editingIngredient, setEditingIngredient] = useState(null);
  const [exportStockForm, setExportStockForm] = useState({
    ingredientId: '',
    quantity: '',
    mealType: 'lunch',
    reason: 'Xuất chế biến bữa trưa bán trú'
  });
  const [selectedInventoryLot, setSelectedInventoryLot] = useState(null);
  const [disposeReason, setDisposeReason] = useState('Lô thực phẩm hết hạn sử dụng');
  const [returnFoodForm, setReturnFoodForm] = useState({
    sourceExportTransactionId: '',
    inventoryId: '',
    quantity: '',
    reason: 'Nguyên liệu chưa qua sơ chế, còn nguyên trạng sau ca bếp',
    rawAndSafe: false
  });
  const [reconcileForm, setReconcileForm] = useState({ actualQuantity: '', notes: '' });
  const [newRequestForm, setNewRequestForm] = useState(() => ({
    requestCode: `YC-${Date.now().toString().slice(-6)}`,
    requestType: 'equipment_new',
    title: '',
    items: [{ name: '', quantity: 1, unit: 'cái', estimatedCost: 0 }]
  }));

  // 1. Tải danh sách lớp học
  useEffect(() => {
    let alive = true;
    const fetchClassrooms = async () => {
      try {
        const res = await getKitchenClassrooms();
        const list = res.data?.data || res.data || [];
        if (!alive) return;
        setClassrooms(list);
        setClassroomLoadError('');
        if (list.length > 0) {
          setSelectedClassId((prev) => prev || list[0]._id);
        }
      } catch (err) {
        if (!alive) return;
        setClassroomLoadError(err.response?.data?.message || 'Không thể tải danh sách lớp học.');
      }
    };
    void fetchClassrooms();
    return () => {
      alive = false;
    };
  }, []);

  // 2. Tải dữ liệu theo từng Tab
  const loadTabData = useCallback(async () => {
    if (activeTab === 'samples' || activeTab === 'servings') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      if (activeTab === 'menus') {
        const res = await getWeeklyMenus({ startDate: selectedWeekStart });
        setWeekMenus(res.data?.data || []);
      } else if (activeTab === 'inventory') {
        const [invRes, alertRes, ingRes, recRes, txRes] = await Promise.all([
          getInventory(),
          getInventoryAlerts(),
          getIngredients(),
          canReconcileInventory ? getInventoryReconciliations() : Promise.resolve({ data: { data: [] } }),
          getInventoryTransactions()
        ]);
        setInventories(invRes.data?.data || []);
        setInventoryAlerts(alertRes.data?.data || { expiredItems: [], expiringItems: [], lowStockAlerts: [] });
        setIngredients(ingRes.data?.data || []);
        setReconciliations(recRes.data?.data || []);
        setInventoryTransactions(txRes.data?.data || []);
      } else if (activeTab === 'dishes') {
        const [dRes, iRes] = await Promise.all([getDishes(), getIngredients()]);
        setDishes(dRes.data?.data || []);
        setIngredients(iRes.data?.data || []);
      } else if (activeTab === 'menuArchive') {
        const todayStr = dateToInput(new Date());
        const [menusRes, servingRes, finRes, eqRes, reqRes] = await Promise.all([
          getWeeklyMenus({}),
          isExecutiveOrSupervisor || sessionRole === 'admin' || sessionRole === 'chef'
            ? getDailyServingPlan(todayStr).catch(() => ({ data: { data: null } }))
            : Promise.resolve({ data: { data: null } }),
          canViewFinance
            ? getDailyMealFinancials(new Date().toISOString()).catch(() => ({ data: { data: null } }))
            : Promise.resolve({ data: { data: null } }),
          canManageMenuContent || isExecutiveOrSupervisor
            ? getEquipments().catch(() => ({ data: { data: [] } }))
            : Promise.resolve({ data: { data: [] } }),
          canManageMenuContent || canApproveKitchenRequest
            ? getKitchenRequests().catch(() => ({ data: { data: [] } }))
            : Promise.resolve({ data: { data: [] } })
        ]);
        const sortedMenus = (menusRes.data?.data || []).sort(
          (a, b) => new Date(b.startDate) - new Date(a.startDate) || String(a.className || '').localeCompare(String(b.className || ''), 'vi')
        );
        setAllMenusHistory(sortedMenus);
        setSelectedArchivedMenu((prev) =>
          prev && sortedMenus.some((m) => m._id === prev._id) ? prev : sortedMenus[0] || null
        );
        setServingPlan(servingRes.data?.data || null);
        setFinancialReport(finRes.data?.data || null);
        setEquipments(eqRes.data?.data || []);
        setKitchenRequests(reqRes.data?.data || []);
      }
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể tải dữ liệu bếp ăn.');
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    selectedWeekStart,
    canReconcileInventory,
    isExecutiveOrSupervisor,
    sessionRole,
    canViewFinance,
    canManageMenuContent,
    canApproveKitchenRequest,
    showFeedback
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadTabData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadTabData]);

  // Tính thực đơn của lớp đang chọn và danh sách chờ duyệt trong tuần
  const menuByClassroomMap = useMemo(() => {
    const map = new Map();
    for (const m of weekMenus) {
      map.set(String(m.classroomId), m);
    }
    return map;
  }, [weekMenus]);

  const currentMenu = useMemo(
    () => (selectedClassId ? menuByClassroomMap.get(String(selectedClassId)) || null : weekMenus[0] || null),
    [menuByClassroomMap, selectedClassId, weekMenus]
  );

  const pendingWeekMenus = useMemo(
    () => weekMenus.filter((m) => m.status === 'pending_approval'),
    [weekMenus]
  );

  const criticalInventoryCount = useMemo(
    () =>
      (inventoryAlerts.expiredItems?.length || 0) +
      (inventoryAlerts.expiringItems?.length || 0) +
      (inventoryAlerts.lowStockAlerts?.length || 0),
    [inventoryAlerts]
  );

  // Dữ liệu Kho & Lưu trữ đã lọc + phân trang
  const availableStockItems = useMemo(() => summarizeAvailableInventory(inventories), [inventories]);
  const visibleInventoryLots = useMemo(
    () => inventories.filter((lot) => Number(lot.quantity) > 0 && lot.status !== 'disposed'),
    [inventories]
  );
  const inventoryPagination = paginate(visibleInventoryLots, inventoryPage);
  const stockSummaryPagination = paginate(availableStockItems, stockSummaryPage);
  const transactionPagination = paginate(inventoryTransactions, transactionPage);
  const auditLotPagination = paginate(visibleInventoryLots, auditLotPage);
  const reconciliationPagination = paginate(reconciliations, reconciliationPage);
  const dishPagination = paginate(dishes, dishPage);

  const filteredArchivedMenus = useMemo(
    () =>
      allMenusHistory.filter((menu) => {
        if (menuArchiveClassId && String(menu.classroomId) !== String(menuArchiveClassId)) return false;
        if (menuArchiveStatus === 'published') return menu.status === 'published';
        if (menuArchiveStatus === 'archived') return menu.status === 'archived';
        if (menuArchiveStatus === 'pending') return ['draft', 'pending_approval'].includes(menu.status);
        return true;
      }),
    [allMenusHistory, menuArchiveClassId, menuArchiveStatus]
  );
  const menuArchivePagination = paginate(filteredArchivedMenus, menuArchivePage);

  const equipmentPagination = paginate(equipments, equipmentPage);
  const equipmentRequests = useMemo(
    () => kitchenRequests.filter((r) => ['equipment_new', 'equipment_repair', 'ingredient_purchase', 'cleaning_supplies'].includes(r.requestType)),
    [kitchenRequests]
  );
  const equipmentRequestPagination = paginate(equipmentRequests, equipmentRequestPage);

  const exportTransactions = useMemo(
    () => inventoryTransactions.filter((item) => item.type === 'export'),
    [inventoryTransactions]
  );
  const selectedReturnExport = exportTransactions.find(
    (item) => item._id === returnFoodForm.sourceExportTransactionId
  );
  const returnableLots = (selectedReturnExport?.lotAllocations || [])
    .map((allocation) => {
      const returnedQuantity = inventoryTransactions
        .filter(
          (item) =>
            item.type === 'return' &&
            item.sourceExportTransactionId === selectedReturnExport._id &&
            item.sourceInventoryId === allocation.inventoryId
        )
        .reduce((total, item) => total + Number(item.quantity || 0), 0);
      return { ...allocation, remainingQuantity: Number(allocation.quantity || 0) - returnedQuantity };
    })
    .filter((allocation) => allocation.remainingQuantity > 0);

  // Cấu hình danh sách Tab hợp lý theo từng vai trò
  const roleTabs = useMemo(() => {
    if (isParent) {
      return [{ key: 'menus', label: 'Thực đơn Tuần của Bé', icon: 'utensils' }];
    }
    if (isRegularTeacher) {
      return [
        { key: 'menus', label: 'Thực đơn Tuần của Lớp', icon: 'utensils' },
        { key: 'servings', label: 'Xác nhận Suất ăn Lớp', icon: 'attendance' }
      ];
    }
    if (isExecutiveOrSupervisor) {
      return [
        {
          key: 'menus',
          label: 'Duyệt Thực đơn Tuần',
          icon: 'check',
          badge: pendingWeekMenus.length > 0 ? pendingWeekMenus.length : null
        },
        { key: 'samples', label: 'Lưu mẫu 24h (QĐ 1246/BYT)', icon: 'shield' },
        {
          key: 'inventory',
          label: 'Giám sát Kho & Hạn dùng',
          icon: 'grid',
          badge: criticalInventoryCount > 0 ? criticalInventoryCount : null
        },
        { key: 'menuArchive', label: 'Lưu trữ Thực đơn & Suất ăn', icon: 'calendar' }
      ];
    }
    return [
      {
        key: 'menus',
        label: 'Thực đơn Tuần (Làm trước 1 tuần)',
        icon: 'utensils',
        badge: pendingWeekMenus.length > 0 ? pendingWeekMenus.length : null
      },
      { key: 'samples', label: 'Lưu mẫu 24h (QĐ 1246/BYT)', icon: 'shield' },
      {
        key: 'inventory',
        label: 'Kho Thực phẩm & Hạn dùng',
        icon: 'grid',
        badge: criticalInventoryCount > 0 ? criticalInventoryCount : null
      },
      { key: 'dishes', label: 'Danh mục Món ăn', icon: 'menu' },
      { key: 'menuArchive', label: 'Lưu trữ Thực đơn & Thiết bị', icon: 'calendar' }
    ];
  }, [isParent, isRegularTeacher, isExecutiveOrSupervisor, pendingWeekMenus.length, criticalInventoryCount]);

  // Mở Modal Lập Thực đơn Tuần (mặc định gợi ý Tuần tới nếu đang chuẩn bị trước, hoặc tuần đang chọn)
  const openNewMenuModal = async (presetStartDate) => {
    const targetStart = presetStartDate || (currentMenu ? nextMonday : selectedWeekStart);
    try {
      const [dishResponse, alertsResponse, recentMenusRes] = await Promise.all([
        getDishes(),
        selectedClassId ? getClassroomDietaryAlerts(selectedClassId) : Promise.resolve({ data: { data: [] } }),
        getWeeklyMenus(selectedClassId ? { classroomId: selectedClassId } : {})
      ]);
      const dishList = dishResponse.data?.data || [];
      const recentMenus = (recentMenusRes.data?.data || []).sort(
        (a, b) => new Date(b.startDate) - new Date(a.startDate)
      );
      setDishes(dishList);
      setClassroomDietaryAlerts(alertsResponse.data?.data || []);
      setClassroomBlockedAllergens(alertsResponse.data?.blockedAllergens || []);
      setTemplateMenuForBuilder(recentMenus[0] || null);
      setNewMenuForm(createBlankMenu(selectedClassId || classrooms[0]?._id || '', targetStart));
      setShowNewMenuModal(true);
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể tải danh mục món ăn.');
    }
  };

  const changeMenuClassroom = async (classroomId) => {
    try {
      const response = classroomId
        ? await getClassroomDietaryAlerts(classroomId)
        : { data: { data: [], blockedAllergens: [] } };
      setClassroomDietaryAlerts(response.data?.data || []);
      setClassroomBlockedAllergens(response.data?.blockedAllergens || []);
      setNewMenuForm((prev) => ({ ...prev, classroomId }));
    } catch (err) {
      setClassroomDietaryAlerts([]);
      setClassroomBlockedAllergens([]);
      showFeedback('error', err.response?.data?.message || 'Không thể tải cảnh báo dị ứng của lớp.');
    }
  };

  const handleCopyTemplateIntoBuilder = () => {
    if (!templateMenuForBuilder?.days?.length) return;
    setNewMenuForm((prev) => ({
      ...prev,
      days: mapExistingDaysToForm(templateMenuForBuilder.days)
    }));
    showFeedback('success', 'Đã nạp các món từ thực đơn tuần gần nhất để chỉnh sửa nhanh.');
  };

  // Lưu thực đơn tuần (hỗ trợ 1 lớp hoặc đồng loạt tất cả các lớp, lưu nháp hoặc gửi trình duyệt ngay)
  const handleSubmitWeekMenu = async ({ applyAllClasses = false, autoSubmit = false }) => {
    if (submitting) return;
    const requiredMealFields = [
      ['breakfast', 'Bữa sáng'],
      ['morningSnack', 'Phụ sáng'],
      ['lunch.mainDishes', 'Món mặn trưa'],
      ['lunch.soupDishes', 'Canh / súp trưa'],
      ['afternoonSnack', 'Xế chiều']
    ];
    const incompleteDays = newMenuForm.days
      .filter((day) =>
        requiredMealFields.some(([field]) => {
          const val = field.startsWith('lunch.') ? day.lunch?.[field.split('.')[1]] : day[field]?.items;
          return !val?.length;
        })
      )
      .map((day) => MENU_DAYS.find((entry) => entry.key === day.dayOfWeek)?.label || day.dayOfWeek);

    if (incompleteDays.length > 0) {
      showFeedback('error', `Vui lòng chọn đủ món cho các ngày: ${incompleteDays.join(', ')}.`);
      return;
    }
    if (!applyAllClasses && !newMenuForm.classroomId) {
      showFeedback('error', 'Vui lòng chọn lớp áp dụng thực đơn.');
      return;
    }

    setSubmitting(true);
    try {
      if (applyAllClasses) {
        const res = await createBulkMenus({
          startDate: newMenuForm.startDate,
          dietaryType: newMenuForm.dietaryType,
          days: newMenuForm.days,
          applyToAll: true,
          autoSubmit
        });
        showFeedback('success', res.data?.message || 'Đã lập thực đơn tuần cho các lớp.');
      } else {
        const res = await createMenu(newMenuForm);
        const createdMenu = res.data?.data;
        if (autoSubmit && createdMenu?._id && !res.data?.allergyWarningsFound) {
          const submitRes = await submitMenuForApproval(createdMenu._id);
          showFeedback('success', submitRes.data?.message || 'Đã lưu và gửi trình Ban Giám hiệu / Tổng phụ trách phê duyệt.');
        } else {
          showFeedback(
            'success',
            res.data?.allergyWarningsFound
              ? `Đã lưu bản nháp. Có ${res.data.allergyWarningsFound} cảnh báo dị ứng cần đổi món trước khi gửi duyệt.`
              : 'Đã lưu bản nháp thực đơn tuần.'
          );
        }
      }
      setShowNewMenuModal(false);
      setSelectedWeekStart(newMenuForm.startDate);
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể tạo thực đơn tuần.');
    } finally {
      setSubmitting(false);
    }
  };

  // Mở sửa nhanh 1 ngày
  const openDailyMenuEditor = async (dayIndex) => {
    if (!currentMenu?.days?.[dayIndex]) return;
    try {
      const [dishResponse, alertsResponse] = await Promise.all([
        getDishes(),
        getClassroomDietaryAlerts(currentMenu.classroomId)
      ]);
      setDishes(dishResponse.data?.data || []);
      setClassroomDietaryAlerts(alertsResponse.data?.data || []);
      setClassroomBlockedAllergens(alertsResponse.data?.blockedAllergens || []);
      setEditingDayIndex(dayIndex);
      setDailyMenuForm(JSON.parse(JSON.stringify(currentMenu.days[dayIndex])));
      setShowEditDayModal(true);
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể mở chỉnh sửa món trong ngày.');
    }
  };

  const updateDailyMenuMeal = (mealKey, dishIds) => {
    setDailyMenuForm((day) => {
      if (!day) return day;
      if (mealKey.startsWith('lunch.')) {
        const lunchKey = mealKey.split('.')[1];
        return { ...day, lunch: { ...day.lunch, [lunchKey]: dishIds.map((dishId) => ({ dishId })) } };
      }
      return { ...day, [mealKey]: { items: dishIds.map((dishId) => ({ dishId })) } };
    });
  };

  const handleSaveDailyMenu = async (e) => {
    e.preventDefault();
    if (!currentMenu || editingDayIndex === null || !dailyMenuForm || submitting) return;
    setSubmitting(true);
    try {
      const days = (currentMenu.days || []).map((day, idx) => (idx === editingDayIndex ? dailyMenuForm : day));
      await updateMenu(currentMenu._id, { days });
      setShowEditDayModal(false);
      setDailyMenuForm(null);
      showFeedback('success', 'Đã cập nhật món ăn cho ngày đã chọn.');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể lưu cập nhật ngày này.');
    } finally {
      setSubmitting(false);
    }
  };

  // Xử lý trình duyệt / phê duyệt / lưu trữ
  const handleMenuWorkflow = async (action) => {
    if (!currentMenu || workflowBusyAction) return;
    if (action === 'return') {
      setReturnReasonText('');
      setReturnMenuModalOpen(true);
      return;
    }
    setWorkflowBusyAction(action);
    try {
      let response;
      if (action === 'submit') response = await submitMenuForApproval(currentMenu._id);
      if (action === 'approve') response = await approveMenu(currentMenu._id);
      if (action === 'archive') response = await archiveMenu(currentMenu._id);
      showFeedback('success', response?.data?.message || 'Đã cập nhật trạng thái thực đơn.');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể cập nhật trạng thái thực đơn.');
    } finally {
      setWorkflowBusyAction('');
    }
  };

  const handleConfirmReturnMenu = async (e) => {
    e.preventDefault();
    if (!currentMenu || !returnReasonText.trim() || workflowBusyAction) return;
    setWorkflowBusyAction('return');
    try {
      const res = await returnMenuForRevision(currentMenu._id, { reason: returnReasonText.trim() });
      setReturnMenuModalOpen(false);
      setReturnReasonText('');
      showFeedback('success', res.data?.message || 'Đã trả thực đơn về bộ phận Bếp để chỉnh sửa.');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể trả thực đơn chỉnh sửa.');
    } finally {
      setWorkflowBusyAction('');
    }
  };

  // Phê duyệt đồng loạt tất cả các lớp đang chờ duyệt trong tuần
  const handleApproveAllPendingInWeek = async () => {
    if (!pendingWeekMenus.length || workflowBusyAction) return;
    setWorkflowBusyAction('approve_all');
    let okCount = 0;
    let failCount = 0;
    try {
      for (const menu of pendingWeekMenus) {
        try {
          await approveMenu(menu._id);
          okCount += 1;
        } catch {
          failCount += 1;
        }
      }
      if (okCount > 0) {
        showFeedback(
          'success',
          `Đã phê duyệt & công bố ${okCount} thực đơn lớp (đã gửi thông báo đến Bếp, Giáo viên & Phụ huynh)${
            failCount > 0 ? `. Có ${failCount} lớp cần kiểm tra dị ứng.` : '.'
          }`
        );
      } else {
        showFeedback('error', 'Không thể phê duyệt đồng loạt do vướng cảnh báo dị ứng học sinh.');
      }
      await loadTabData();
    } finally {
      setWorkflowBusyAction('');
    }
  };

  // Sao chép thực đơn từ Kho lưu trữ sang Tuần tới
  const handleCloneArchivedToNextWeek = async (sourceMenu) => {
    if (!sourceMenu || submitting) return;
    setSubmitting(true);
    try {
      const res = await cloneMenu({
        sourceMenuId: sourceMenu._id,
        targetClassroomId: sourceMenu.classroomId,
        targetStartDate: nextMonday,
        targetEndDate: addCalendarDays(nextMonday, 4)
      });
      showFeedback(
        'success',
        res.data?.message || `Đã sao chép thực đơn lớp ${sourceMenu.className} sang Tuần tới (${formatShortDateVN(nextMonday)}).`
      );
      setSelectedClassId(String(sourceMenu.classroomId));
      setSelectedWeekStart(nextMonday);
      switchTab('menus');
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Lớp này đã có thực đơn ở Tuần tới hoặc không thể sao chép.');
    } finally {
      setSubmitting(false);
    }
  };

  // CRUD Món ăn, Nguyên liệu, Kho & Đề xuất
  const handleCreateDish = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (
      newDishForm.ingredients.some(
        (item) => !item.ingredientId || !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || !item.unit
      )
    ) {
      showFeedback('error', 'Vui lòng điền đủ nguyên liệu và định lượng trên 1 suất ăn.');
      return;
    }
    setSubmitting(true);
    try {
      if (editingDishId) {
        await updateDish(editingDishId, newDishForm);
        showFeedback('success', 'Đã cập nhật món ăn.');
      } else {
        await createDish(newDishForm);
        showFeedback('success', 'Đã thêm món ăn mới vào danh mục.');
      }
      setShowNewDishModal(false);
      setEditingDishId(null);
      setNewDishForm(createEmptyDishForm());
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể lưu món ăn.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditDishModal = (dish) => {
    setEditingDishId(dish._id);
    setNewDishForm({
      name: dish.name || '',
      category: dish.category || 'main_course',
      calories: Number(dish.calories) || 0,
      protein: Number(dish.protein) || 0,
      fat: Number(dish.fat) || 0,
      carbs: Number(dish.carbs) || 0,
      servingSizeGram: Number(dish.servingSizeGram) || 100,
      allergens: dish.allergens || [],
      ingredients: (dish.ingredients || []).map((item) => ({
        ingredientId: String(item.ingredientId?._id || item.ingredientId || ''),
        ingredientName: item.ingredientName || '',
        quantity: item.quantity || '',
        unit: item.unit || ''
      }))
    });
    setShowNewDishModal(true);
  };

  const handleDeleteDish = async (dish) => {
    if (!window.confirm(`Xóa món "${dish.name}" khỏi danh mục?`)) return;
    try {
      const response = await deleteDish(dish._id);
      showFeedback('success', response.data?.message || 'Đã xóa món ăn.');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể xóa món ăn đang dùng trong thực đơn.');
    }
  };

  const handleImportStock = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const quantity = Number(importStockForm.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      showFeedback('error', 'Số lượng nhập phải lớn hơn 0.');
      return;
    }
    const storageLocation =
      importStockForm.storageLocation === 'other'
        ? importStockForm.customStorageLocation.trim()
        : importStockForm.storageLocation;
    if (!storageLocation) {
      showFeedback('error', 'Vui lòng chọn vị trí bảo quản lô hàng.');
      return;
    }
    setSubmitting(true);
    try {
      await importInventoryStock({ ...importStockForm, storageLocation, quantity });
      showFeedback('success', 'Đã nhập lô nguyên liệu mới vào kho.');
      setShowImportStockModal(false);
      setImportStockForm({
        ingredientId: '',
        supplierName: '',
        quantity: '',
        costPerUnit: '',
        expiryDate: '',
        storageLocation: 'Kho mát',
        customStorageLocation: ''
      });
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể nhập kho.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateIngredient = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const response = await createIngredient({
        ...newIngredientForm,
        minStockAlert: Number(newIngredientForm.minStockAlert) || 0
      });
      const ingredient = response.data?.data;
      if (ingredient) {
        setIngredients((cur) => [...cur, ingredient].sort((a, b) => a.name.localeCompare(b.name, 'vi')));
        setImportStockForm((cur) => ({ ...cur, ingredientId: ingredient._id }));
      }
      setNewIngredientForm({ name: '', category: 'vegetable', unit: 'kg', minStockAlert: 5, description: '' });
      setShowNewIngredientModal(false);
      showFeedback('success', `Đã thêm nguyên liệu "${ingredient?.name || ''}".`);
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể thêm nguyên liệu.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateIngredient = async (e) => {
    e.preventDefault();
    if (!editingIngredient || submitting) return;
    setSubmitting(true);
    try {
      await updateIngredient(editingIngredient._id, {
        name: editingIngredient.name,
        category: editingIngredient.category,
        unit: editingIngredient.unit,
        minStockAlert: Number(editingIngredient.minStockAlert),
        description: editingIngredient.description || ''
      });
      setEditingIngredient(null);
      showFeedback('success', 'Đã cập nhật danh mục nguyên liệu.');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể cập nhật nguyên liệu.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteIngredient = async (ingredient) => {
    if (!window.confirm(`Xóa nguyên liệu "${ingredient.name}"?`)) return;
    try {
      const res = await deleteIngredient(ingredient._id);
      showFeedback('success', res.data?.message || 'Đã xóa nguyên liệu.');
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể xóa nguyên liệu đang còn tồn kho.');
    }
  };

  const handleExportStock = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await exportInventoryStock({
        ...exportStockForm,
        quantity: Number(exportStockForm.quantity),
        classroomId: selectedClassId
      });
      showFeedback('success', 'Đã xuất nguyên liệu cho bếp chế biến (ưu tiên lô cận hạn FEFO).');
      setShowExportStockModal(false);
      setExportStockForm({ ingredientId: '', quantity: '', mealType: 'lunch', reason: 'Xuất chế biến bữa trưa bán trú' });
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể xuất kho.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDisposeLot = async (e) => {
    e.preventDefault();
    if (!selectedInventoryLot || submitting) return;
    setSubmitting(true);
    try {
      await disposeInventoryLot(selectedInventoryLot._id, { reason: disposeReason });
      showFeedback('success', 'Đã lập biên bản hủy lô thực phẩm hết hạn.');
      setShowDisposeLotModal(false);
      setSelectedInventoryLot(null);
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể xử lý hủy lô hàng.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReturnUnusedFood = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const lot = inventories.find((item) => item._id === returnFoodForm.inventoryId);
    if (!lot) {
      showFeedback('error', 'Vui lòng chọn lô nguyên liệu cần hoàn trả.');
      return;
    }
    setSubmitting(true);
    try {
      await returnUnusedFood(lot._id, {
        quantity: Number(returnFoodForm.quantity),
        reason: returnFoodForm.reason,
        rawAndSafe: returnFoodForm.rawAndSafe,
        sourceExportTransactionId: returnFoodForm.sourceExportTransactionId
      });
      showFeedback('success', 'Đã hoàn trả nguyên liệu chưa chế biến về kho.');
      setShowReturnLotModal(false);
      setReturnFoodForm({
        sourceExportTransactionId: '',
        inventoryId: '',
        quantity: '',
        reason: 'Nguyên liệu chưa qua sơ chế, còn nguyên trạng sau ca bếp',
        rawAndSafe: false
      });
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể hoàn trả nguyên liệu.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReconcileLot = async (e) => {
    e.preventDefault();
    if (!selectedInventoryLot || submitting) return;
    setSubmitting(true);
    try {
      await reconcileInventoryLot(selectedInventoryLot._id, {
        actualQuantity: Number(reconcileForm.actualQuantity),
        notes: reconcileForm.notes
      });
      showFeedback('success', 'Đã lưu biên bản kiểm kê và cân bằng tồn kho.');
      setShowReconcileLotModal(false);
      setSelectedInventoryLot(null);
      setReconcileForm({ actualQuantity: '', notes: '' });
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể ghi kiểm kê.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateRequest = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const items = newRequestForm.items
      .filter((item) => item.name.trim())
      .map((item) => ({
        ...item,
        name: item.name.trim(),
        quantity: Number(item.quantity) || 1,
        estimatedCost: Number(item.estimatedCost) || 0
      }));
    if (!items.length) {
      showFeedback('error', 'Vui lòng nhập ít nhất 1 hạng mục đề xuất.');
      return;
    }
    setSubmitting(true);
    try {
      await createKitchenRequest({ ...newRequestForm, items });
      showFeedback('success', 'Đã gửi phiếu đề xuất bếp lên Ban Giám hiệu.');
      setShowNewRequestModal(false);
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể gửi phiếu đề xuất.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveRequest = async (e) => {
    e.preventDefault();
    if (!requestApproval || submitting) return;
    if (requestApproval.status === 'rejected' && !requestApproval.approvalNotes.trim()) {
      showFeedback('error', 'Vui lòng nhập lý do từ chối.');
      return;
    }
    setSubmitting(true);
    try {
      await approveKitchenRequest(requestApproval.request._id, {
        status: requestApproval.status,
        approvalNotes: requestApproval.approvalNotes.trim()
      });
      showFeedback('success', requestApproval.status === 'approved' ? 'Đã phê duyệt đề xuất.' : 'Đã từ chối đề xuất.');
      setRequestApproval(null);
      await loadTabData();
    } catch (err) {
      showFeedback('error', err.response?.data?.message || 'Không thể cập nhật đề xuất.');
    } finally {
      setSubmitting(false);
    }
  };

  const pageTitle = isExecutiveOrSupervisor
    ? 'Duyệt Thực đơn, Lưu mẫu 24h & Giám sát Bếp'
    : isParent
      ? 'Thực đơn Bán trú của Bé'
      : isRegularTeacher
        ? 'Thực đơn & Suất ăn Lớp học'
        : 'Bếp ăn Bán trú, Thực đơn Tuần & Lưu mẫu 24h';

  const pageSubtitle = isExecutiveOrSupervisor
    ? 'Phê duyệt thực đơn tuần gửi thông báo tự động xuống các bộ phận, kiểm tra sổ lưu mẫu QĐ 1246/BYT và tồn kho thực phẩm'
    : isParent
      ? 'Theo dõi khẩu phần ăn bán trú hàng ngày đã được Ban Giám hiệu phê duyệt'
      : isRegularTeacher
        ? 'Xem thực đơn đã công bố, cảnh báo dị ứng học sinh lớp mình và xác nhận suất ăn hàng ngày'
        : 'Trưởng bếp / Phó bếp lập thực đơn trước 1 tuần trình duyệt, niêm phong mẫu lưu 24h (QĐ 1246/BYT) và quản lý kho';

  return (
    <AppShell
      title={pageTitle}
      subtitle={pageSubtitle}
      actions={
        <div className="classroom-actions">
          {activeTab === 'menus' && canManageMenuContent && (
            <button
              type="button"
              className="button button-primary"
              onClick={() => openNewMenuModal(nextMonday)}
            >
              <Icon name="plus" size={16} />
              Lập thực đơn tuần mới
            </button>
          )}
          {activeTab === 'dishes' && canManageMenuContent && (
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setEditingDishId(null);
                setNewDishForm(createEmptyDishForm());
                setShowNewDishModal(true);
              }}
            >
              <Icon name="plus" size={16} />
              Thêm món ăn
            </button>
          )}
          {activeTab === 'inventory' && canManageInventory && (
            <>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  setEditingIngredient(null);
                  setShowIngredientManager(true);
                }}
              >
                Danh mục nguyên liệu
              </button>
              <button type="button" className="button button-secondary" onClick={() => setShowExportStockModal(true)}>
                Xuất cho bếp
              </button>
              <button type="button" className="button button-secondary" onClick={() => setShowReturnLotModal(true)}>
                Hoàn chưa dùng
              </button>
              <button type="button" className="button button-primary" onClick={() => setShowImportStockModal(true)}>
                <Icon name="plus" size={16} />
                Nhập kho
              </button>
            </>
          )}
          <button type="button" className="button button-secondary" onClick={() => void loadTabData()}>
            <Icon name="refresh" size={15} />
            Làm mới
          </button>
        </div>
      }
    >
      <div className="finance-workspace nutrition-module">
        {/* Dải tóm tắt quy trình 3 bước ngắn gọn cho Lãnh đạo / Tổng phụ trách / Trưởng-Phó bếp */}
        {(isExecutiveOrSupervisor || canManageMenuContent) && (
          <div className="nt-role-strip">
            <div className="nt-role-steps">
              <span className={`nt-step-pill ${canManageMenuContent ? 'is-mine' : ''}`}>
                1. Trưởng / Phó bếp: Lập trước 1 tuần &amp; Gửi trình duyệt
              </span>
              <span>→</span>
              <span className={`nt-step-pill ${canApproveMenus ? 'is-mine' : ''}`}>
                2. Hiệu trưởng / Tổng phụ trách: Phê duyệt &amp; Công bố
              </span>
              <span>→</span>
              <span className="nt-step-pill">
                3. Tự động báo xuống Bếp, Giáo viên lớp &amp; Phụ huynh
              </span>
            </div>
          </div>
        )}

        {/* Thông báo phản hồi rõ nét */}
        {message.text && (
          <div className={`nt-feedback-banner ${message.type === 'success' ? 'is-success' : 'is-error'}`} role="status">
            <span>{message.text}</span>
            <button type="button" onClick={() => setMessage({ type: '', text: '' })} aria-label="Đóng thông báo">
              ✕
            </button>
          </div>
        )}

        {/* Thanh Tab đồng bộ chuẩn tương phản cao */}
        {roleTabs.length > 1 && (
          <div className="finance-tabs" role="tablist" aria-label="Các mục quản lý bếp ăn và dinh dưỡng">
            {roleTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                data-no-progress="true"
                className={`finance-tab ${activeTab === tab.key ? 'is-active' : ''}`}
                onClick={() => switchTab(tab.key)}
              >
                <Icon name={tab.icon} size={17} />
                <span>{tab.label}</span>
                {tab.badge ? <span className="finance-tab-badge is-warning">{tab.badge}</span> : null}
              </button>
            ))}
          </div>
        )}

        {/* TAB PHỤC VỤ CỦA GIÁO VIÊN LỚP */}
        {activeTab === 'servings' && isRegularTeacher && <MealServingOperations role="teacher" />}

        {/* TAB SỔ LƯU MẪU 24H CHUẨN PHÁP LUẬT VIỆT NAM (QĐ 1246/QĐ-BYT) */}
        {activeTab === 'samples' && (
          <FoodSampleRegistryPanel canManageSamples={canManageSamples} onFeedback={showFeedback} />
        )}

        {loading && activeTab !== 'samples' && activeTab !== 'servings' && (
          <div className="inline-loader">Đang tải dữ liệu bếp ăn...</div>
        )}

        {/* =====================================================================
         * TAB 1: THỰC ĐƠN TUẦN — LẬP TRƯỚC 1 TUẦN & PHÊ DUYỆT ĐỒNG BỘ
         * ===================================================================== */}
        {activeTab === 'menus' && !loading && (
          <div className="nt-stack">
            <section className="nt-week-control-card">
              <div className="nt-week-top-row">
                <div className="nt-week-picker-group">
                  <span>Tuần áp dụng thực đơn</span>
                  <div className="nt-week-buttons">
                    <button
                      type="button"
                      className="finance-filter-pill"
                      onClick={() => setSelectedWeekStart(addCalendarDays(selectedWeekStart, -7))}
                    >
                      ‹ Tuần trước
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${selectedWeekStart === thisMonday ? 'is-active' : ''}`}
                      onClick={() => setSelectedWeekStart(thisMonday)}
                    >
                      Tuần này
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${selectedWeekStart === nextMonday ? 'is-active' : ''}`}
                      onClick={() => setSelectedWeekStart(nextMonday)}
                    >
                      ★ Tuần tới (Làm trước 1 tuần)
                    </button>
                    <input
                      type="date"
                      aria-label="Chọn ngày trong tuần"
                      value={selectedWeekStart}
                      onChange={(e) => {
                        if (e.target.value) setSelectedWeekStart(getMonday(e.target.value));
                      }}
                    />
                    <span className="nt-week-range-badge">
                      Thứ Hai {formatShortDateVN(selectedWeekStart)} – Thứ Sáu{' '}
                      {formatShortDateVN(addCalendarDays(selectedWeekStart, 4))}
                    </span>
                  </div>
                </div>

                {canApproveMenus && pendingWeekMenus.length > 1 && (
                  <button
                    type="button"
                    className="button button-approve-solid"
                    disabled={Boolean(workflowBusyAction)}
                    onClick={handleApproveAllPendingInWeek}
                  >
                    <Icon name="check" size={16} />
                    {workflowBusyAction === 'approve_all'
                      ? 'Đang duyệt toàn trường...'
                      : `Phê duyệt đồng loạt (${pendingWeekMenus.length} lớp chờ duyệt)`}
                  </button>
                )}
              </div>

              {/* Dải Lớp học hiển thị trực tiếp chấm trạng thái của từng lớp trong tuần */}
              {classrooms.length > 0 ? (
                <div className="nt-class-strip" role="group" aria-label="Chọn lớp học xem thực đơn">
                  <span className="nt-class-strip-label">Lớp học ({classrooms.length}):</span>
                  {classrooms.map((cls) => {
                    const clsMenu = menuByClassroomMap.get(String(cls._id));
                    const statusKey = clsMenu?.status || 'empty';
                    const isSelected = String(cls._id) === String(selectedClassId);
                    return (
                      <button
                        key={cls._id}
                        type="button"
                        className={`nt-class-pill ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => setSelectedClassId(cls._id)}
                      >
                        <span className={`nt-dot ${statusKey}`} aria-hidden="true" />
                        <span>{cls.name}</span>
                        <small style={{ color: '#475569', fontWeight: 700 }}>
                          · {MENU_STATUS_META[statusKey]?.short || 'Chưa lập'}
                        </small>
                      </button>
                    );
                  })}
                </div>
              ) : (
                classroomLoadError && <div className="nt-allergy-strip">{classroomLoadError}</div>
              )}
            </section>

            {/* Cảnh báo dị ứng ngắn gọn nếu thực đơn lớp đang có xung đột */}
            {currentMenu?.allergyWarnings?.length > 0 && (
              <div className="nt-allergy-strip" role="alert">
                <strong>
                  Cảnh báo dị ứng học sinh ({currentMenu.allergyWarnings.length} xung đột cần xử lý trước khi công bố):
                </strong>{' '}
                {currentMenu.allergyWarnings
                  .map(
                    (w) =>
                      `${w.studentName} — món "${w.dishName}" (${ALLERGEN_LABELS[w.allergenMatched] || w.allergenMatched || w.diseaseMatched})`
                  )
                  .join(' · ')}
              </div>
            )}

            {currentMenu ? (
              <>
                {/* Thanh trạng thái & nút hành động Phê duyệt / Gửi duyệt */}
                <section
                  className={`nt-workflow-bar ${currentMenu.status === 'pending_approval' ? 'is-pending' : ''}`}
                >
                  <div className="nt-workflow-meta">
                    <strong>{currentMenu.className || 'Lớp đang chọn'}</strong>
                    <span className={`finance-status-pill ${MENU_STATUS_META[currentMenu.status]?.cls || 'is-draft'}`}>
                      {MENU_STATUS_META[currentMenu.status]?.label || currentMenu.status}
                    </span>
                    {currentMenu.createdByName && <span>Người lập: {currentMenu.createdByName}</span>}
                    {currentMenu.approvedByName && <span>Người duyệt: {currentMenu.approvedByName}</span>}
                    {currentMenu.status === 'published' && (
                      <span style={{ color: '#065f46', fontWeight: 700 }}>
                        ✓ Đã thông báo xuống Bếp, Giáo viên &amp; Phụ huynh
                      </span>
                    )}
                    {currentMenu.approvalNote && (
                      <span style={{ color: '#92400e', fontWeight: 700 }}>Ghi chú: {currentMenu.approvalNote}</span>
                    )}
                  </div>

                  <div className="classroom-actions">
                    {currentMenu.status === 'draft' && canManageMenuContent && (
                      <button
                        type="button"
                        className="button button-approve-solid"
                        disabled={Boolean(workflowBusyAction)}
                        onClick={() => handleMenuWorkflow('submit')}
                      >
                        <Icon name="check" size={16} />
                        {workflowBusyAction === 'submit' ? 'Đang gửi...' : 'Gửi trình duyệt'}
                      </button>
                    )}

                    {currentMenu.status === 'pending_approval' && canApproveMenus && (
                      <>
                        <button
                          type="button"
                          className="button button-approve-solid"
                          disabled={Boolean(workflowBusyAction)}
                          onClick={() => handleMenuWorkflow('approve')}
                        >
                          <Icon name="check" size={16} />
                          {workflowBusyAction === 'approve' ? 'Đang duyệt...' : 'Phê duyệt & Công bố'}
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={Boolean(workflowBusyAction)}
                          onClick={() => handleMenuWorkflow('return')}
                        >
                          Trả chỉnh sửa
                        </button>
                      </>
                    )}

                    {currentMenu.status === 'published' && canApproveMenus && (
                      <button
                        type="button"
                        className="button button-secondary"
                        disabled={Boolean(workflowBusyAction)}
                        onClick={() => handleMenuWorkflow('archive')}
                      >
                        {workflowBusyAction === 'archive' ? 'Đang lưu...' : 'Đưa vào Lưu trữ'}
                      </button>
                    )}
                  </div>
                </section>

                {/* Lưới 5 ngày Thứ Hai -> Thứ Sáu rõ nét, nhìn lướt 3 giây nắm trọn khẩu phần */}
                <div className="nt-week-grid">
                  {(currentMenu.days || []).map((day, index) => {
                    const dayMeta = MENU_DAYS.find((d) => d.key === day.dayOfWeek);
                    return (
                      <article key={day.dayOfWeek} className="nt-day-card">
                        <header className="nt-day-card-head">
                          <div>
                            <strong>{dayMeta?.label || day.dayOfWeek}</strong>
                            <small>{formatShortDateVN(addCalendarDays(selectedWeekStart, index))}</small>
                          </div>
                          <span className="nt-kcal-pill">{getDayCalories(day)} Kcal</span>
                        </header>

                        <div className="nt-day-card-body">
                          <div className="nt-meal-block">
                            <span>Bữa sáng (07:30)</span>
                            <strong>{getDishNames(day.breakfast)}</strong>
                          </div>

                          <div className="nt-meal-block">
                            <span>Phụ sáng (09:00)</span>
                            <strong>{getDishNames(day.morningSnack)}</strong>
                          </div>

                          <div className="nt-lunch-highlight">
                            <span>Bữa trưa chính (10:45)</span>
                            <ul className="nt-lunch-list">
                              <li>
                                Mặn: <strong>{getLunchDishNames(day.lunch, 'mainDishes', 'mainDish')}</strong>
                              </li>
                              <li>
                                Rau/xào: <strong>{getLunchDishNames(day.lunch, 'stirFryDishes', 'stirFryDish')}</strong>
                              </li>
                              <li>
                                Canh: <strong>{getLunchDishNames(day.lunch, 'soupDishes', 'soupDish')}</strong>
                              </li>
                              <li>
                                Tráng miệng: <strong>{getLunchDishNames(day.lunch, 'desserts', 'dessert')}</strong>
                              </li>
                            </ul>
                          </div>

                          <div className="nt-meal-block">
                            <span>Xế chiều (14:30)</span>
                            <strong>{getDishNames(day.afternoonSnack)}</strong>
                          </div>
                        </div>

                        {canManageMenuContent && currentMenu.status === 'draft' && (
                          <footer className="nt-day-card-foot">
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ width: '100%' }}
                              onClick={() => openDailyMenuEditor(index)}
                            >
                              Sửa món ngày này
                            </button>
                          </footer>
                        )}
                      </article>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="finance-empty-box">
                <strong>
                  Chưa có thực đơn cho tuần {formatShortDateVN(selectedWeekStart)} –{' '}
                  {formatShortDateVN(addCalendarDays(selectedWeekStart, 4))}
                </strong>
                <p>
                  {canManageMenuContent
                    ? 'Trưởng bếp hoặc Phó bếp có thể bấm nút bên dưới để lập thực đơn trước 1 tuần (hỗ trợ áp dụng đồng loạt cho toàn bộ các lớp).'
                    : 'Bộ phận Bếp chưa lập hoặc chưa gửi trình thực đơn cho tuần này.'}
                </p>
                {canManageMenuContent && (
                  <div style={{ marginTop: '14px' }}>
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => openNewMenuModal(selectedWeekStart)}
                    >
                      <Icon name="plus" size={16} />
                      Lập thực đơn cho tuần này ngay
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* =====================================================================
         * TAB KHO THỰC PHẨM & HẠN DÙNG (ỔN ĐỊNH, GỌN GÀNG, CHIA BẢNG RÕ RÀNG)
         * ===================================================================== */}
        {activeTab === 'inventory' && !loading && (
          <div className="nt-stack">
            {/* 3 Thẻ chỉ số trọng tâm của Kho thực phẩm */}
            <section className="nt-kpi-grid-3">
              <div className={`nt-kpi-card ${(inventoryAlerts.expiredItems?.length || 0) > 0 ? 'is-warning' : ''}`} style={{ cursor: 'default' }}>
                <span className="nt-kpi-label">Lô thực phẩm đã hết hạn</span>
                <strong className="nt-kpi-val text-rose">{inventoryAlerts.expiredItems?.length || 0} lô</strong>
                <small>
                  {inventoryAlerts.expiredItems?.length
                    ? inventoryAlerts.expiredItems
                        .slice(0, 2)
                        .map((i) => i.ingredientName)
                        .join(', ')
                    : 'Không có lô quá hạn tồn đọng'}
                </small>
              </div>

              <div className={`nt-kpi-card ${(inventoryAlerts.expiringItems?.length || 0) > 0 ? 'is-warning' : ''}`} style={{ cursor: 'default' }}>
                <span className="nt-kpi-label">Cận hạn sử dụng (≤ 3 ngày)</span>
                <strong className="nt-kpi-val text-amber">{inventoryAlerts.expiringItems?.length || 0} lô</strong>
                <small>
                  {inventoryAlerts.expiringItems?.length
                    ? `Ưu tiên xuất trước: ${inventoryAlerts.expiringItems
                        .slice(0, 2)
                        .map((i) => i.ingredientName)
                        .join(', ')}`
                    : 'Không có lô cận hạn trong 3 ngày tới'}
                </small>
              </div>

              <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                <span className="nt-kpi-label">Nguyên liệu dưới định mức tồn</span>
                <strong className="nt-kpi-val">{inventoryAlerts.lowStockAlerts?.length || 0} mặt hàng</strong>
                <small>
                  {inventoryAlerts.lowStockAlerts?.length
                    ? inventoryAlerts.lowStockAlerts
                        .slice(0, 2)
                        .map((i) => `${i.name} (còn ${i.currentStock} ${i.unit})`)
                        .join(', ')
                    : `Đang có ${availableStockItems.length} mặt hàng đủ định mức`}
                </small>
              </div>
            </section>

            {/* Thanh chọn chế độ xem bảng Kho */}
            <div className="nt-subview-bar">
              <div className="nt-subview-pills">
                <button
                  type="button"
                  className={`finance-filter-pill ${inventorySubview === 'lots' ? 'is-active' : ''}`}
                  onClick={() => setInventorySubview('lots')}
                >
                  Chi tiết theo Lô &amp; Hạn dùng ({visibleInventoryLots.length})
                </button>
                <button
                  type="button"
                  className={`finance-filter-pill ${inventorySubview === 'summary' ? 'is-active' : ''}`}
                  onClick={() => setInventorySubview('summary')}
                >
                  Tổng hợp Mặt hàng ({availableStockItems.length})
                </button>
                <button
                  type="button"
                  className={`finance-filter-pill ${inventorySubview === 'transactions' ? 'is-active' : ''}`}
                  onClick={() => setInventorySubview('transactions')}
                >
                  Nhật ký Nhập – Xuất – Hủy ({inventoryTransactions.length})
                </button>
                {canReconcileInventory && (
                  <button
                    type="button"
                    className={`finance-filter-pill ${inventorySubview === 'audit' ? 'is-active' : ''}`}
                    onClick={() => setInventorySubview('audit')}
                  >
                    Biên bản Kiểm kê ({reconciliations.length})
                  </button>
                )}
              </div>

              {canManageInventory && (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowNewIngredientModal(true)}
                >
                  + Thêm nguyên liệu chuẩn
                </button>
              )}
            </div>

            {/* Bảng 1: Chi tiết lô hàng & hạn sử dụng */}
            {inventorySubview === 'lots' && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>Tồn kho theo từng Lô thực phẩm &amp; Hạn sử dụng</h3>
                  </div>
                </div>
                {visibleInventoryLots.length === 0 ? (
                  <div className="finance-empty-box">
                    <strong>Chưa có lô thực phẩm nào đang tồn kho</strong>
                    <p>Khi nhập kho thực phẩm mới, từng lô và hạn sử dụng sẽ hiển thị tại đây.</p>
                  </div>
                ) : (
                  <>
                    <div className="finance-table-wrap">
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Nguyên liệu</th>
                            <th>Mã lô</th>
                            <th>Tồn hiện tại</th>
                            <th>Đơn giá nhập</th>
                            <th>Hạn sử dụng</th>
                            <th>Nhà cung cấp / Vị trí</th>
                            <th>Trạng thái</th>
                            {canManageInventory && <th>Xử lý</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {inventoryPagination.rows.map((inv) => (
                            <tr key={inv._id}>
                              <td>
                                <strong>{inv.ingredientName}</strong>
                              </td>
                              <td>
                                <code>{inv.batchNumber}</code>
                              </td>
                              <td>
                                <strong>
                                  {inv.quantity} {inv.unit}
                                </strong>
                              </td>
                              <td>{Number(inv.costPerUnit || 0).toLocaleString('vi-VN')} đ</td>
                              <td>
                                <strong>{new Date(inv.expiryDate).toLocaleDateString('vi-VN')}</strong>
                              </td>
                              <td>
                                <div>{inv.supplierName || '—'}</div>
                                <small className="finance-subtext">{inv.storageLocation || '—'}</small>
                              </td>
                              <td>
                                <span
                                  className={`finance-status-pill ${
                                    inv.status === 'available'
                                      ? 'is-paid'
                                      : inv.status === 'near_expiry'
                                        ? 'is-partial'
                                        : 'is-unpaid'
                                  }`}
                                >
                                  {inv.status === 'available'
                                    ? 'An toàn'
                                    : inv.status === 'near_expiry'
                                      ? 'Cận hạn'
                                      : inv.status === 'expired'
                                        ? 'Hết hạn'
                                        : 'Đã hết'}
                                </span>
                              </td>
                              {canManageInventory && (
                                <td>
                                  <div className="classroom-actions">
                                    {inv.status === 'expired' && inv.quantity > 0 && (
                                      <button
                                        type="button"
                                        className="button button-danger"
                                        onClick={() => {
                                          setSelectedInventoryLot(inv);
                                          setDisposeReason('Lô thực phẩm hết hạn sử dụng');
                                          setShowDisposeLotModal(true);
                                        }}
                                      >
                                        Hủy lô
                                      </button>
                                    )}
                                    {canReconcileInventory && (
                                      <button
                                        type="button"
                                        className="button button-secondary"
                                        onClick={() => {
                                          setSelectedInventoryLot(inv);
                                          setReconcileForm({ actualQuantity: inv.quantity, notes: '' });
                                          setShowReconcileLotModal(true);
                                        }}
                                      >
                                        Kiểm kê
                                      </button>
                                    )}
                                    {!canReconcileInventory && inv.status !== 'expired' && <span>—</span>}
                                  </div>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <PaginationControls
                      pagination={inventoryPagination}
                      total={visibleInventoryLots.length}
                      onPageChange={setInventoryPage}
                    />
                  </>
                )}
              </section>
            )}

            {/* Bảng 2: Tổng hợp theo mặt hàng */}
            {inventorySubview === 'summary' && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>Tổng tồn khả dụng theo Nguyên liệu</h3>
                  </div>
                </div>
                {availableStockItems.length === 0 ? (
                  <div className="finance-empty-box">
                    <strong>Chưa có mặt hàng khả dụng</strong>
                  </div>
                ) : (
                  <>
                    <div className="finance-table-wrap">
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Nguyên liệu</th>
                            <th>Tổng lượng khả dụng</th>
                            <th>Số lô còn hạn</th>
                            <th>Hạn dùng gần nhất</th>
                            <th>Vị trí bảo quản</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stockSummaryPagination.rows.map((item) => (
                            <tr key={item.key}>
                              <td>
                                <strong>{item.ingredientName}</strong>
                              </td>
                              <td>
                                <strong>
                                  {item.quantity} {item.unit}
                                </strong>
                              </td>
                              <td>{item.lots} lô</td>
                              <td>
                                {item.nearestExpiryDate
                                  ? new Date(item.nearestExpiryDate).toLocaleDateString('vi-VN')
                                  : '—'}
                              </td>
                              <td>{item.locations || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <PaginationControls
                      pagination={stockSummaryPagination}
                      total={availableStockItems.length}
                      onPageChange={setStockSummaryPage}
                    />
                  </>
                )}
              </section>
            )}

            {/* Bảng 3: Nhật ký giao dịch kho */}
            {inventorySubview === 'transactions' && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>Nhật ký Nhập – Xuất – Hoàn trả – Hủy kho</h3>
                  </div>
                </div>
                {inventoryTransactions.length === 0 ? (
                  <div className="finance-empty-box">
                    <strong>Chưa phát sinh giao dịch kho</strong>
                  </div>
                ) : (
                  <>
                    <div className="finance-table-wrap">
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Thời gian</th>
                            <th>Nghiệp vụ</th>
                            <th>Nguyên liệu / Mã lô</th>
                            <th>Số lượng</th>
                            <th>Người thực hiện</th>
                            <th>Ghi chú</th>
                          </tr>
                        </thead>
                        <tbody>
                          {transactionPagination.rows.map((tx) => (
                            <tr key={tx._id}>
                              <td>{new Date(tx.createdAt).toLocaleString('vi-VN')}</td>
                              <td>
                                <strong>
                                  {{
                                    import: 'Nhập kho',
                                    export: 'Xuất nấu bếp',
                                    return: 'Hoàn chưa dùng',
                                    spoilage: 'Hủy / Hao hụt',
                                    adjustment: 'Điều chỉnh kiểm kê'
                                  }[tx.type] || tx.type}
                                </strong>
                              </td>
                              <td>
                                <div>
                                  <strong>{tx.ingredientName}</strong>
                                </div>
                                <small className="finance-subtext">{tx.batchNumber || '—'}</small>
                              </td>
                              <td>
                                <strong style={{ color: tx.quantity > 0 ? '#065f46' : '#9f1239' }}>
                                  {tx.quantity > 0 ? '+' : ''}
                                  {tx.quantity} {tx.unit}
                                </strong>
                              </td>
                              <td>{tx.performedByName || '—'}</td>
                              <td>{tx.reason || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <PaginationControls
                      pagination={transactionPagination}
                      total={inventoryTransactions.length}
                      onPageChange={setTransactionPage}
                    />
                  </>
                )}
              </section>
            )}

            {/* Bảng 4: Kiểm kê kho (Admin) */}
            {inventorySubview === 'audit' && canReconcileInventory && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>Biên bản Kiểm kê Kho gần đây</h3>
                  </div>
                </div>
                <div className="finance-table-wrap">
                  <table className="finance-table">
                    <thead>
                      <tr>
                        <th>Thời gian</th>
                        <th>Nguyên liệu / Lô</th>
                        <th>Sổ kho</th>
                        <th>Thực tế</th>
                        <th>Chênh lệch</th>
                        <th>Người kiểm</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reconciliationPagination.rows.map((rec) => (
                        <tr key={rec._id}>
                          <td>{new Date(rec.createdAt).toLocaleString('vi-VN')}</td>
                          <td>
                            <strong>{rec.ingredientName}</strong>
                            <div className="finance-subtext">{rec.batchNumber}</div>
                          </td>
                          <td>
                            {rec.systemQuantity} {rec.unit}
                          </td>
                          <td>
                            {rec.actualQuantity} {rec.unit}
                          </td>
                          <td>
                            <strong style={{ color: rec.difference === 0 ? '#065f46' : '#9f1239' }}>
                              {rec.difference > 0 ? '+' : ''}
                              {rec.difference} {rec.unit}
                            </strong>
                          </td>
                          <td>{rec.countedByName || '—'}</td>
                        </tr>
                      ))}
                      {!reconciliations.length && (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center' }}>
                            Chưa có biên bản kiểm kê nào.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <PaginationControls
                  pagination={reconciliationPagination}
                  total={reconciliations.length}
                  onPageChange={setReconciliationPage}
                />
                {visibleInventoryLots.length > 0 && (
                  <PaginationControls
                    pagination={auditLotPagination}
                    total={visibleInventoryLots.length}
                    onPageChange={setAuditLotPage}
                  />
                )}
              </section>
            )}
          </div>
        )}

        {/* =====================================================================
         * TAB DANH MỤC MÓN ĂN (TRƯỞNG BẾP / PHÓ BẾP / ADMIN)
         * ===================================================================== */}
        {activeTab === 'dishes' && !loading && (
          <section className="finance-card">
            <div className="finance-card-header">
              <div className="finance-card-title">
                <h3>Danh mục Món ăn Bán trú ({dishes.length} món)</h3>
              </div>
            </div>
            {dishes.length === 0 ? (
              <div className="finance-empty-box">
                <strong>Danh mục món ăn đang trống</strong>
                <p>Bấm &ldquo;Thêm món ăn&rdquo; ở góc phải trên để khai báo món ăn cho thực đơn tuần.</p>
              </div>
            ) : (
              <>
                <div className="finance-table-wrap">
                  <table className="finance-table">
                    <thead>
                      <tr>
                        <th>Tên món ăn</th>
                        <th>Nhóm bữa</th>
                        <th>Khẩu phần</th>
                        <th>Năng lượng</th>
                        <th>Đạm / Béo / Tinh bột</th>
                        <th>Dị nguyên cần lưu ý</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dishPagination.rows.map((dish) => (
                        <tr key={dish._id}>
                          <td>
                            <strong>{dish.name}</strong>
                          </td>
                          <td>{DISH_CATEGORY_LABELS[dish.category] || dish.category}</td>
                          <td>{dish.servingSizeGram || 100} g / trẻ</td>
                          <td>
                            <strong>{dish.calories} Kcal</strong>
                          </td>
                          <td>
                            {dish.protein}g / {dish.fat}g / {dish.carbs}g
                          </td>
                          <td>
                            {dish.allergens?.length > 0 ? (
                              dish.allergens.map((a) => ALLERGEN_LABELS[a] || a).join(', ')
                            ) : (
                              <span className="finance-subtext">Không có</span>
                            )}
                          </td>
                          <td>
                            <div className="classroom-actions">
                              <button
                                type="button"
                                className="button button-secondary"
                                onClick={() => openEditDishModal(dish)}
                              >
                                Sửa
                              </button>
                              <button
                                type="button"
                                className="button button-danger"
                                onClick={() => handleDeleteDish(dish)}
                              >
                                Xóa
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginationControls pagination={dishPagination} total={dishes.length} onPageChange={setDishPage} />
              </>
            )}
          </section>
        )}

        {/* =====================================================================
         * TAB LƯU TRỮ THỰC ĐƠN, SUẤT ĂN HÔM NAY & THIẾT BỊ BẾP
         * ===================================================================== */}
        {activeTab === 'menuArchive' && !loading && (
          <div className="nt-stack">
            <div className="nt-subview-bar">
              <div className="nt-subview-pills">
                <button
                  type="button"
                  className={`finance-filter-pill ${archiveSubview === 'menus' ? 'is-active' : ''}`}
                  onClick={() => setArchiveSubview('menus')}
                >
                  Kho Lưu trữ Thực đơn ({allMenusHistory.length})
                </button>
                <button
                  type="button"
                  className={`finance-filter-pill ${archiveSubview === 'servings' ? 'is-active' : ''}`}
                  onClick={() => setArchiveSubview('servings')}
                >
                  Suất ăn theo Điểm danh hôm nay
                </button>
                {canViewFinance && (
                  <button
                    type="button"
                    className={`finance-filter-pill ${archiveSubview === 'finance' ? 'is-active' : ''}`}
                    onClick={() => setArchiveSubview('finance')}
                  >
                    Định mức Ngân sách Bếp
                  </button>
                )}
                {(canManageMenuContent || canApproveKitchenRequest) && (
                  <button
                    type="button"
                    className={`finance-filter-pill ${archiveSubview === 'equipment' ? 'is-active' : ''}`}
                    onClick={() => setArchiveSubview('equipment')}
                  >
                    Thiết bị &amp; Đề xuất Bếp ({equipmentRequests.length})
                  </button>
                )}
              </div>
            </div>

            {/* 1. Kho lưu trữ thực đơn tất cả các tuần */}
            {archiveSubview === 'menus' && (
              <div className="nutrition-menu-archive">
                <section className="nt-subview-bar">
                  <div className="nt-subview-pills">
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuArchiveStatus === 'all' ? 'is-active' : ''}`}
                      onClick={() => {
                        setMenuArchiveStatus('all');
                        setMenuArchivePage(1);
                      }}
                    >
                      Tất cả ({allMenusHistory.length})
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuArchiveStatus === 'published' ? 'is-active' : ''}`}
                      onClick={() => {
                        setMenuArchiveStatus('published');
                        setMenuArchivePage(1);
                      }}
                    >
                      Đã công bố
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuArchiveStatus === 'archived' ? 'is-active' : ''}`}
                      onClick={() => {
                        setMenuArchiveStatus('archived');
                        setMenuArchivePage(1);
                      }}
                    >
                      Đã lưu trữ
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuArchiveStatus === 'pending' ? 'is-active' : ''}`}
                      onClick={() => {
                        setMenuArchiveStatus('pending');
                        setMenuArchivePage(1);
                      }}
                    >
                      Nháp / Chờ duyệt
                    </button>
                  </div>

                  <div className="nt-subview-pills">
                    <select
                      aria-label="Lọc thực đơn lưu trữ theo lớp"
                      value={menuArchiveClassId}
                      onChange={(e) => {
                        setMenuArchiveClassId(e.target.value);
                        setMenuArchivePage(1);
                        setSelectedArchivedMenu(null);
                      }}
                    >
                      <option value="">Tất cả lớp học</option>
                      {classrooms.map((c) => (
                        <option key={c._id} value={c._id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </section>

                <div className="nutrition-archive-layout">
                  <section className="nutrition-archive-list">
                    {menuArchivePagination.rows.map((menu) => (
                      <button
                        key={menu._id}
                        type="button"
                        className={selectedArchivedMenu?._id === menu._id ? 'is-active' : ''}
                        onClick={() => setSelectedArchivedMenu(menu)}
                      >
                        <span>
                          Tuần {menu.weekNumber} · {menu.schoolYear}
                        </span>
                        <strong>{menu.className || 'Lớp học'}</strong>
                        <small>
                          {new Date(menu.startDate).toLocaleDateString('vi-VN')} –{' '}
                          {new Date(menu.endDate).toLocaleDateString('vi-VN')}
                        </small>
                        <em>{MENU_STATUS_META[menu.status]?.short || menu.status}</em>
                      </button>
                    ))}
                    {!filteredArchivedMenus.length && (
                      <div className="nutrition-archive-empty">Chưa có thực đơn phù hợp với bộ lọc đang chọn.</div>
                    )}
                    <PaginationControls
                      pagination={menuArchivePagination}
                      total={filteredArchivedMenus.length}
                      onPageChange={setMenuArchivePage}
                    />
                  </section>

                  <section className="nutrition-archive-detail">
                    {selectedArchivedMenu ? (
                      <>
                        <header>
                          <div>
                            <span>CHI TIẾT THỰC ĐƠN LƯU TRỮ</span>
                            <h3>
                              {selectedArchivedMenu.className} · Tuần {selectedArchivedMenu.weekNumber} (
                              {new Date(selectedArchivedMenu.startDate).toLocaleDateString('vi-VN')} –{' '}
                              {new Date(selectedArchivedMenu.endDate).toLocaleDateString('vi-VN')})
                            </h3>
                          </div>
                          {canManageMenuContent && (
                            <button
                              type="button"
                              className="button button-primary"
                              disabled={submitting}
                              onClick={() => handleCloneArchivedToNextWeek(selectedArchivedMenu)}
                            >
                              Sao chép sang Tuần tới ({formatShortDateVN(nextMonday)})
                            </button>
                          )}
                        </header>
                        <div className="nutrition-archive-days">
                          {(selectedArchivedMenu.days || []).map((day) => (
                            <article key={day.dayOfWeek}>
                              <h4>{MENU_DAYS.find((item) => item.key === day.dayOfWeek)?.label || day.dayOfWeek}</h4>
                              <dl>
                                <div>
                                  <dt>Sáng</dt>
                                  <dd>{getDishNames(day.breakfast)}</dd>
                                </div>
                                <div>
                                  <dt>Phụ sáng</dt>
                                  <dd>{getDishNames(day.morningSnack)}</dd>
                                </div>
                                <div>
                                  <dt>Món mặn</dt>
                                  <dd>{getLunchDishNames(day.lunch, 'mainDishes', 'mainDish')}</dd>
                                </div>
                                <div>
                                  <dt>Rau / xào</dt>
                                  <dd>{getLunchDishNames(day.lunch, 'stirFryDishes', 'stirFryDish')}</dd>
                                </div>
                                <div>
                                  <dt>Canh</dt>
                                  <dd>{getLunchDishNames(day.lunch, 'soupDishes', 'soupDish')}</dd>
                                </div>
                                <div>
                                  <dt>Tráng miệng</dt>
                                  <dd>{getLunchDishNames(day.lunch, 'desserts', 'dessert')}</dd>
                                </div>
                                <div>
                                  <dt>Xế chiều</dt>
                                  <dd>{getDishNames(day.afternoonSnack)}</dd>
                                </div>
                              </dl>
                            </article>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="nutrition-archive-empty">Chọn một thực đơn bên trái để xem chi tiết các bữa.</div>
                    )}
                  </section>
                </div>
              </div>
            )}

            {/* 2. Suất ăn theo điểm danh hôm nay */}
            {archiveSubview === 'servings' && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>
                      Tổng hợp Suất ăn cần nấu theo Điểm danh hôm nay (
                      {servingPlan?.dateKey ? formatShortDateVN(servingPlan.dateKey) : 'Hôm nay'})
                    </h3>
                  </div>
                </div>
                {servingPlan ? (
                  <>
                    <div className="nt-kpi-grid" style={{ padding: '16px 20px 0' }}>
                      <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                        <span className="nt-kpi-label">Tổng suất cần nấu</span>
                        <strong className="nt-kpi-val text-emerald">{servingPlan.totalRecommendedServings} suất</strong>
                        <small>Tính theo học sinh có mặt &amp; đi muộn</small>
                      </div>
                      <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                        <span className="nt-kpi-label">Tổng sĩ số đang học</span>
                        <strong className="nt-kpi-val">{servingPlan.totalEnrolledStudents} trẻ</strong>
                        <small>Toàn bộ các lớp hoạt động</small>
                      </div>
                      <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                        <span className="nt-kpi-label">Học sinh báo nghỉ</span>
                        <strong className="nt-kpi-val text-rose">{servingPlan.totalAbsentStudents} trẻ</strong>
                        <small>Không tính vào suất chế biến</small>
                      </div>
                      <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                        <span className="nt-kpi-label">Chưa chốt điểm danh</span>
                        <strong className="nt-kpi-val text-amber">{servingPlan.totalUnmarkedStudents} trẻ</strong>
                        <small>Cập nhật tự động khi lớp điểm danh</small>
                      </div>
                    </div>

                    <div className="finance-table-wrap" style={{ marginTop: '14px' }}>
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Lớp học</th>
                            <th>Sĩ số</th>
                            <th>Có mặt</th>
                            <th>Báo nghỉ</th>
                            <th>Chưa điểm danh</th>
                            <th>Suất cần nấu</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(servingPlan.classBreakdown || []).map((item) => (
                            <tr key={item.classroomId}>
                              <td>
                                <strong>{item.className}</strong>
                              </td>
                              <td>{item.totalEnrolledStudents}</td>
                              <td>{item.actualPresentStudents}</td>
                              <td>{item.absentCount}</td>
                              <td>{item.unmarkedCount}</td>
                              <td>
                                <strong>{item.recommendedServings} suất</strong>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <div className="finance-empty-box">
                    <strong>Chưa có dữ liệu suất ăn hôm nay</strong>
                  </div>
                )}
              </section>
            )}

            {/* 3. Định mức ngân sách bếp (Hiệu trưởng / Admin) */}
            {archiveSubview === 'finance' && canViewFinance && (
              <section className="finance-card">
                <div className="finance-card-header">
                  <div className="finance-card-title">
                    <h3>Cân đối Định mức Ngân sách Suất ăn trong ngày</h3>
                  </div>
                </div>
                {financialReport ? (
                  <div className="nt-kpi-grid" style={{ padding: '18px 20px' }}>
                    <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                      <span className="nt-kpi-label">Suất ăn chuẩn bị</span>
                      <strong className="nt-kpi-val">{financialReport.totalRecommendedServings} suất</strong>
                      <small>
                        Định mức: {Number(financialReport.standardMealRatePerStudent || 0).toLocaleString('vi-VN')} đ/trẻ
                      </small>
                    </div>
                    <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                      <span className="nt-kpi-label">Ngân sách tiền ăn ngày</span>
                      <strong className="nt-kpi-val">
                        {Number(financialReport.totalMealRevenueBudget || 0).toLocaleString('vi-VN')} đ
                      </strong>
                      <small>Theo số trẻ có mặt thực tế</small>
                    </div>
                    <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                      <span className="nt-kpi-label">Chi phí đã xuất kho</span>
                      <strong className="nt-kpi-val text-amber">
                        {Number(financialReport.totalIngredientCost || 0).toLocaleString('vi-VN')} đ
                      </strong>
                      <small>{financialReport.exportTransactionsCount || 0} phiếu xuất kho</small>
                    </div>
                    <div className="nt-kpi-card" style={{ cursor: 'default' }}>
                      <span className="nt-kpi-label">Chênh lệch ngân sách</span>
                      <strong className={`nt-kpi-val ${financialReport.balance >= 0 ? 'text-emerald' : 'text-rose'}`}>
                        {Number(financialReport.balance || 0).toLocaleString('vi-VN')} đ
                      </strong>
                      <small>{financialReport.balance >= 0 ? 'Đang trong định mức' : 'Vượt định mức ngày'}</small>
                    </div>
                  </div>
                ) : (
                  <div className="finance-empty-box">
                    <strong>Chưa có báo cáo ngân sách bếp hôm nay</strong>
                  </div>
                )}
              </section>
            )}

            {/* 4. Thiết bị bếp & Đề xuất mua sắm */}
            {archiveSubview === 'equipment' && (
              <div className="nt-stack">
                <section className="finance-card">
                  <div className="finance-card-header">
                    <div className="finance-card-title">
                      <h3>Đề xuất Mua sắm &amp; Sửa chữa từ Bộ phận Bếp ({equipmentRequests.length})</h3>
                    </div>
                    {canManageMenuContent && (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => {
                          setNewRequestForm({
                            requestCode: `YC-${Date.now().toString().slice(-6)}`,
                            requestType: 'equipment_new',
                            title: '',
                            items: [{ name: '', quantity: 1, unit: 'cái', estimatedCost: 0 }]
                          });
                          setShowNewRequestModal(true);
                        }}
                      >
                        <Icon name="plus" size={15} />
                        Tạo đề xuất bếp
                      </button>
                    )}
                  </div>

                  {equipmentRequests.length === 0 ? (
                    <div className="finance-empty-box">
                      <strong>Chưa có phiếu đề xuất nào từ nhà bếp</strong>
                    </div>
                  ) : (
                    <>
                      <div className="finance-table-wrap">
                        <table className="finance-table">
                          <thead>
                            <tr>
                              <th>Mã phiếu / Tiêu đề</th>
                              <th>Hạng mục đề xuất</th>
                              <th>Dự toán</th>
                              <th>Người lập</th>
                              <th>Trạng thái</th>
                              {canApproveKitchenRequest && <th>Phê duyệt</th>}
                            </tr>
                          </thead>
                          <tbody>
                            {equipmentRequestPagination.rows.map((req) => (
                              <tr key={req._id}>
                                <td>
                                  <strong>{req.title}</strong>
                                  <div className="finance-subtext">{req.requestCode}</div>
                                </td>
                                <td>
                                  {req.items?.map((i) => `${i.name} (${i.quantity} ${i.unit})`).join(', ') || '—'}
                                </td>
                                <td>
                                  <strong>{Number(req.totalEstimatedCost || 0).toLocaleString('vi-VN')} đ</strong>
                                </td>
                                <td>{req.requestedByName || '—'}</td>
                                <td>
                                  <span
                                    className={`finance-status-pill ${
                                      req.status === 'approved'
                                        ? 'is-paid'
                                        : req.status === 'rejected'
                                          ? 'is-unpaid'
                                          : 'is-partial'
                                    }`}
                                  >
                                    {req.status === 'approved'
                                      ? 'Đã duyệt'
                                      : req.status === 'rejected'
                                        ? 'Từ chối'
                                        : 'Chờ duyệt'}
                                  </span>
                                </td>
                                {canApproveKitchenRequest && (
                                  <td>
                                    {req.status === 'pending' ? (
                                      <div className="classroom-actions">
                                        <button
                                          type="button"
                                          className="button button-approve-solid"
                                          onClick={() =>
                                            setRequestApproval({ request: req, status: 'approved', approvalNotes: '' })
                                          }
                                        >
                                          Duyệt
                                        </button>
                                        <button
                                          type="button"
                                          className="button button-secondary"
                                          onClick={() =>
                                            setRequestApproval({ request: req, status: 'rejected', approvalNotes: '' })
                                          }
                                        >
                                          Từ chối
                                        </button>
                                      </div>
                                    ) : (
                                      <span>{req.approvalNotes || '—'}</span>
                                    )}
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <PaginationControls
                        pagination={equipmentRequestPagination}
                        total={equipmentRequests.length}
                        onPageChange={setEquipmentRequestPage}
                      />
                    </>
                  )}
                </section>

                {equipments.length > 0 && (
                  <section className="finance-card">
                    <div className="finance-card-header">
                      <div className="finance-card-title">
                        <h3>Danh sách Thiết bị Bếp hiện có ({equipments.length})</h3>
                      </div>
                    </div>
                    <div className="finance-table-wrap">
                      <table className="finance-table">
                        <thead>
                          <tr>
                            <th>Thiết bị</th>
                            <th>Mã</th>
                            <th>Vị trí</th>
                            <th>Tình trạng</th>
                          </tr>
                        </thead>
                        <tbody>
                          {equipmentPagination.rows.map((eq) => (
                            <tr key={eq._id}>
                              <td>
                                <strong>{eq.name}</strong>
                              </td>
                              <td>{eq.code}</td>
                              <td>{eq.location || '—'}</td>
                              <td>{eq.condition === 'good' ? 'Hoạt động tốt' : 'Cần bảo dưỡng'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <PaginationControls
                      pagination={equipmentPagination}
                      total={equipments.length}
                      onPageChange={setEquipmentPage}
                    />
                  </section>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* =====================================================================
       * CÁC HỘP THOẠI NHẬP LIỆU CHUẨN MỰC (NỀN TỐI TOÀN MÀN HÌNH, GỌN GÀNG)
       * ===================================================================== */}

      {/* 1. Modal Lập thực đơn tuần mới (1 chạm) */}
      <WeeklyMenuBuilderModal
        isOpen={showNewMenuModal}
        mode="week"
        menuForm={newMenuForm}
        setMenuForm={setNewMenuForm}
        classrooms={classrooms}
        dishes={dishes}
        dietaryAlerts={classroomDietaryAlerts}
        blockedAllergens={classroomBlockedAllergens}
        allergenLabels={ALLERGEN_LABELS}
        thisMonday={thisMonday}
        nextMonday={nextMonday}
        addCalendarDays={addCalendarDays}
        getMonday={getMonday}
        onChangeClassroom={changeMenuClassroom}
        onCopyTemplateMenu={handleCopyTemplateIntoBuilder}
        hasTemplateMenu={Boolean(templateMenuForBuilder?.days?.length)}
        onSubmitWeek={handleSubmitWeekMenu}
        onClose={() => setShowNewMenuModal(false)}
        submitting={submitting}
      />

      {/* 2. Modal Sửa nhanh 1 ngày */}
      <WeeklyMenuBuilderModal
        isOpen={showEditDayModal && Boolean(dailyMenuForm)}
        mode="single_day"
        menuForm={newMenuForm}
        setMenuForm={setNewMenuForm}
        singleDayForm={dailyMenuForm}
        onChangeSingleDaySlot={updateDailyMenuMeal}
        onSaveSingleDay={handleSaveDailyMenu}
        dishes={dishes}
        blockedAllergens={classroomBlockedAllergens}
        allergenLabels={ALLERGEN_LABELS}
        onClose={() => {
          setShowEditDayModal(false);
          setDailyMenuForm(null);
        }}
        submitting={submitting}
      />

      {/* 3. Modal Trả thực đơn về Bếp chỉnh sửa */}
      {returnMenuModalOpen &&
        currentMenu &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form nt-compact-modal" onSubmit={handleConfirmReturnMenu}>
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">YÊU CẦU ĐIỀU CHỈNH THỰC ĐƠN</p>
                  <h2>Trả thực đơn về Trưởng / Phó bếp chỉnh sửa</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setReturnMenuModalOpen(false)}
                >
                  Đóng
                </button>
              </div>
              <div className="form-grid">
                <label className="full-width">
                  Nội dung cần điều chỉnh (gửi thông báo trực tiếp cho Bộ phận Bếp) *
                  <textarea
                    rows={3}
                    required
                    value={returnReasonText}
                    onChange={(e) => setReturnReasonText(e.target.value)}
                    placeholder="Ví dụ: Đổi món cá Thứ Tư sang thịt băm do trùng món Thứ Ba..."
                  />
                </label>
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setReturnMenuModalOpen(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={Boolean(workflowBusyAction)}>
                  {workflowBusyAction === 'return' ? 'Đang gửi...' : 'Xác nhận trả chỉnh sửa'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 4. Modal Thêm / Sửa Món ăn */}
      {showNewDishModal &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form nt-wide-modal" onSubmit={handleCreateDish}>
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">DANH MỤC MÓN ĂN BÁN TRÚ</p>
                  <h2>{editingDishId ? 'Cập nhật món ăn' : 'Thêm món ăn mới'}</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowNewDishModal(false)}
                >
                  Đóng
                </button>
              </div>

              <div className="form-grid">
                <label>
                  Tên món ăn *
                  <input
                    type="text"
                    required
                    value={newDishForm.name}
                    onChange={(e) => setNewDishForm({ ...newDishForm, name: e.target.value })}
                    placeholder="Ví dụ: Cá hồi sốt cam"
                  />
                </label>
                <label>
                  Nhóm bữa phục vụ *
                  <select
                    value={newDishForm.category}
                    onChange={(e) => setNewDishForm({ ...newDishForm, category: e.target.value })}
                  >
                    {Object.entries(DISH_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Định lượng 1 suất (g/ml) *
                  <input
                    type="number"
                    min="1"
                    required
                    value={newDishForm.servingSizeGram}
                    onChange={(e) => setNewDishForm({ ...newDishForm, servingSizeGram: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Năng lượng (Kcal / suất) *
                  <input
                    type="number"
                    min="0"
                    required
                    value={newDishForm.calories}
                    onChange={(e) => setNewDishForm({ ...newDishForm, calories: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Đạm — Protein (g)
                  <input
                    type="number"
                    min="0"
                    value={newDishForm.protein}
                    onChange={(e) => setNewDishForm({ ...newDishForm, protein: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Chất béo — Lipid (g)
                  <input
                    type="number"
                    min="0"
                    value={newDishForm.fat}
                    onChange={(e) => setNewDishForm({ ...newDishForm, fat: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Tinh bột — Carb (g)
                  <input
                    type="number"
                    min="0"
                    value={newDishForm.carbs}
                    onChange={(e) => setNewDishForm({ ...newDishForm, carbs: Number(e.target.value) })}
                  />
                </label>
              </div>

              <div className="nt-slot-box" style={{ marginTop: '14px' }}>
                <div className="nt-slot-head">
                  <strong>Dị nguyên có trong món (bấm chọn nếu có)</strong>
                </div>
                <div className="nt-chip-list">
                  {ALLERGEN_OPTIONS.map((al) => {
                    const active = newDishForm.allergens.includes(al.value);
                    return (
                      <button
                        key={al.value}
                        type="button"
                        className={`nt-chip ${active ? 'is-selected' : ''}`}
                        onClick={() =>
                          setNewDishForm((prev) => ({
                            ...prev,
                            allergens: active
                              ? prev.allergens.filter((v) => v !== al.value)
                              : [...prev.allergens, al.value]
                          }))
                        }
                      >
                        {active ? '✓ ' : ''}
                        {al.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="nt-slot-box" style={{ marginTop: '12px' }}>
                <div className="nt-slot-head">
                  <strong>Định lượng nguyên liệu kho cho 1 trẻ (tùy chọn)</strong>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() =>
                      setNewDishForm((old) => ({
                        ...old,
                        ingredients: [...old.ingredients, { ingredientId: '', ingredientName: '', quantity: '', unit: '' }]
                      }))
                    }
                  >
                    + Thêm nguyên liệu
                  </button>
                </div>
                {newDishForm.ingredients.map((item, idx) => (
                  <div key={idx} className="nutrition-recipe-row" style={{ marginTop: '8px' }}>
                    <select
                      required
                      value={item.ingredientId}
                      onChange={(ev) => {
                        const sel = ingredients.find((ing) => ing._id === ev.target.value);
                        setNewDishForm((old) => ({
                          ...old,
                          ingredients: old.ingredients.map((cur, r) =>
                            r === idx
                              ? {
                                  ingredientId: sel?._id || '',
                                  ingredientName: sel?.name || '',
                                  quantity: cur.quantity,
                                  unit: sel?.unit || ''
                                }
                              : cur
                          )
                        }));
                      }}
                    >
                      <option value="">-- Chọn nguyên liệu --</option>
                      {ingredients.map((ing) => (
                        <option key={ing._id} value={ing._id}>
                          {ing.name} ({ing.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      required
                      placeholder="Lượng / trẻ"
                      value={item.quantity}
                      onChange={(ev) =>
                        setNewDishForm((old) => ({
                          ...old,
                          ingredients: old.ingredients.map((cur, r) =>
                            r === idx ? { ...cur, quantity: ev.target.value } : cur
                          )
                        }))
                      }
                    />
                    <span>{item.unit || 'ĐVT'}</span>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() =>
                        setNewDishForm((old) => ({
                          ...old,
                          ingredients: old.ingredients.filter((_, r) => r !== idx)
                        }))
                      }
                    >
                      Xóa
                    </button>
                  </div>
                ))}
              </div>

              <div className="form-actions">
                <button type="button" className="button button-secondary" onClick={() => setShowNewDishModal(false)}>
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang lưu...' : editingDishId ? 'Lưu cập nhật' : 'Thêm món ăn'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 5. Modal Nhập kho thực phẩm */}
      {showImportStockModal &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form nt-compact-modal" onSubmit={handleImportStock}>
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">NHẬP LÔ THỰC PHẨM MỚI</p>
                  <h2>Nhập kho &amp; Ghi nhận Hạn sử dụng</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowImportStockModal(false)}
                >
                  Đóng
                </button>
              </div>

              <div className="form-grid">
                <label className="full-width">
                  <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Nguyên liệu nhập *</span>
                    <button
                      type="button"
                      className="button button-secondary"
                      style={{ minHeight: '30px', padding: '0 10px', fontSize: '12px' }}
                      onClick={() => setShowNewIngredientModal(true)}
                    >
                      + Tạo nguyên liệu mới
                    </button>
                  </span>
                  <select
                    required
                    value={importStockForm.ingredientId}
                    onChange={(e) => setImportStockForm({ ...importStockForm, ingredientId: e.target.value })}
                  >
                    <option value="">-- Chọn nguyên liệu --</option>
                    {ingredients.map((ing) => (
                      <option key={ing._id} value={ing._id}>
                        {ing.name} ({ing.unit})
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Số lượng nhập *
                  <input
                    type="number"
                    min="0.001"
                    step="any"
                    required
                    value={importStockForm.quantity}
                    onChange={(e) => setImportStockForm({ ...importStockForm, quantity: e.target.value })}
                  />
                </label>

                <label>
                  Đơn giá nhập (VNĐ)
                  <input
                    type="number"
                    min="0"
                    value={importStockForm.costPerUnit}
                    onChange={(e) => setImportStockForm({ ...importStockForm, costPerUnit: e.target.value })}
                  />
                </label>

                <label>
                  Hạn sử dụng *
                  <input
                    type="date"
                    required
                    value={importStockForm.expiryDate}
                    onChange={(e) => setImportStockForm({ ...importStockForm, expiryDate: e.target.value })}
                  />
                </label>

                <label>
                  Nhà cung cấp *
                  <input
                    type="text"
                    required
                    value={importStockForm.supplierName}
                    onChange={(e) => setImportStockForm({ ...importStockForm, supplierName: e.target.value })}
                    placeholder="Tên đơn vị giao thực phẩm"
                  />
                </label>

                <label className="full-width">
                  Khu vực bảo quản *
                  <select
                    required
                    value={importStockForm.storageLocation}
                    onChange={(e) => setImportStockForm({ ...importStockForm, storageLocation: e.target.value })}
                  >
                    <option value="Kho mát">Kho mát</option>
                    <option value="Kho lạnh 01">Kho lạnh 01</option>
                    <option value="Kho lạnh 02">Kho lạnh 02</option>
                    <option value="Kho khô">Kho khô</option>
                    <option value="Khu sơ chế">Khu sơ chế</option>
                    <option value="other">Vị trí khác...</option>
                  </select>
                </label>

                {importStockForm.storageLocation === 'other' && (
                  <label className="full-width">
                    Tên vị trí bảo quản cụ thể *
                    <input
                      type="text"
                      required
                      value={importStockForm.customStorageLocation}
                      onChange={(e) =>
                        setImportStockForm({ ...importStockForm, customStorageLocation: e.target.value })
                      }
                      placeholder="Ví dụ: Tủ đông số 3"
                    />
                  </label>
                )}
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowImportStockModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang nhập...' : 'Xác nhận nhập kho'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 6. Modal Xuất kho cho bếp */}
      {showExportStockModal &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form nt-compact-modal" onSubmit={handleExportStock}>
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">XUẤT KHO CHẾ BIẾN (FEFO)</p>
                  <h2>Xuất nguyên liệu cho Bếp nấu</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowExportStockModal(false)}
                >
                  Đóng
                </button>
              </div>

              <div className="form-grid">
                <label className="full-width">
                  Nguyên liệu cần xuất *
                  <select
                    required
                    value={exportStockForm.ingredientId}
                    onChange={(e) => setExportStockForm({ ...exportStockForm, ingredientId: e.target.value })}
                  >
                    <option value="">-- Chọn nguyên liệu --</option>
                    {ingredients.map((ing) => (
                      <option key={ing._id} value={ing._id}>
                        {ing.name} ({ing.unit})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Số lượng xuất *
                  <input
                    type="number"
                    min="0.001"
                    step="any"
                    required
                    value={exportStockForm.quantity}
                    onChange={(e) => setExportStockForm({ ...exportStockForm, quantity: e.target.value })}
                  />
                </label>
                <label>
                  Dùng cho bữa ăn *
                  <select
                    value={exportStockForm.mealType}
                    onChange={(e) => setExportStockForm({ ...exportStockForm, mealType: e.target.value })}
                  >
                    {Object.entries(MEAL_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="full-width">
                  Ghi chú xuất kho
                  <input
                    type="text"
                    value={exportStockForm.reason}
                    onChange={(e) => setExportStockForm({ ...exportStockForm, reason: e.target.value })}
                  />
                </label>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowExportStockModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang xuất...' : 'Xác nhận xuất kho'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 7. Modal Hoàn trả nguyên liệu chưa dùng */}
      {showReturnLotModal &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form nt-compact-modal" onSubmit={handleReturnUnusedFood}>
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">HOÀN TRẢ NGUYÊN LIỆU NGUYÊN TRẠNG</p>
                  <h2>Cộng lại nguyên liệu chưa qua chế biến</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowReturnLotModal(false)}
                >
                  Đóng
                </button>
              </div>

              <div className="form-grid">
                <label className="full-width">
                  Phiếu xuất nguồn *
                  <select
                    required
                    value={returnFoodForm.sourceExportTransactionId}
                    onChange={(e) =>
                      setReturnFoodForm({
                        ...returnFoodForm,
                        sourceExportTransactionId: e.target.value,
                        inventoryId: '',
                        quantity: ''
                      })
                    }
                  >
                    <option value="">-- Chọn phiếu đã xuất --</option>
                    {exportTransactions.map((tx) => (
                      <option key={tx._id} value={tx._id}>
                        {new Date(tx.createdAt).toLocaleString('vi-VN')} — {tx.ingredientName} ({Math.abs(tx.quantity)}{' '}
                        {tx.unit})
                      </option>
                    ))}
                  </select>
                </label>

                {returnFoodForm.sourceExportTransactionId && (
                  <label className="full-width">
                    Lô hàng hoàn trả *
                    <select
                      required
                      value={returnFoodForm.inventoryId}
                      onChange={(e) =>
                        setReturnFoodForm({ ...returnFoodForm, inventoryId: e.target.value, quantity: '' })
                      }
                    >
                      <option value="">-- Chọn lô --</option>
                      {returnableLots.map((lot) => (
                        <option key={lot.inventoryId} value={lot.inventoryId}>
                          {lot.batchNumber} — tối đa {lot.remainingQuantity} {lot.unit}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label>
                  Số lượng hoàn lại *
                  <input
                    type="number"
                    min="0.001"
                    step="any"
                    max={returnableLots.find((l) => l.inventoryId === returnFoodForm.inventoryId)?.remainingQuantity}
                    required
                    value={returnFoodForm.quantity}
                    onChange={(e) => setReturnFoodForm({ ...returnFoodForm, quantity: e.target.value })}
                  />
                </label>

                <label>
                  Lý do hoàn trả
                  <input
                    type="text"
                    value={returnFoodForm.reason}
                    onChange={(e) => setReturnFoodForm({ ...returnFoodForm, reason: e.target.value })}
                  />
                </label>

                <label className="full-width" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexDirection: 'row' }}>
                  <input
                    type="checkbox"
                    required
                    checked={returnFoodForm.rawAndSafe}
                    onChange={(e) => setReturnFoodForm({ ...returnFoodForm, rawAndSafe: e.target.checked })}
                    style={{ width: '20px', height: '20px' }}
                  />
                  <span>Xác nhận nguyên liệu chưa sơ chế/nấu, còn hạn sử dụng và bảo quản an toàn.</span>
                </label>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowReturnLotModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang hoàn...' : 'Cộng lại kho'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 8. Modal Xử lý hủy lô hết hạn */}
      {showDisposeLotModal &&
        selectedInventoryLot &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form nt-compact-modal" onSubmit={handleDisposeLot}>
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">BIÊN BẢN HỦY LÔ THỰC PHẨM</p>
                  <h2>
                    Hủy lô {selectedInventoryLot.ingredientName} ({selectedInventoryLot.quantity}{' '}
                    {selectedInventoryLot.unit})
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowDisposeLotModal(false)}
                >
                  Đóng
                </button>
              </div>
              <div className="form-grid">
                <label className="full-width">
                  Lý do hủy lô *
                  <textarea
                    rows={2}
                    required
                    value={disposeReason}
                    onChange={(e) => setDisposeReason(e.target.value)}
                  />
                </label>
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowDisposeLotModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-danger" disabled={submitting}>
                  {submitting ? 'Đang xử lý...' : 'Xác nhận hủy lô'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 9. Modal Kiểm kê lô (Admin) */}
      {showReconcileLotModal &&
        selectedInventoryLot &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form nt-compact-modal" onSubmit={handleReconcileLot}>
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">KIỂM KÊ THỰC TẾ</p>
                  <h2>
                    {selectedInventoryLot.ingredientName} — Lô {selectedInventoryLot.batchNumber}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowReconcileLotModal(false)}
                >
                  Đóng
                </button>
              </div>
              <div className="form-grid">
                <label>
                  Số lượng thực tế đếm được ({selectedInventoryLot.unit}) *
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={reconcileForm.actualQuantity}
                    onChange={(e) => setReconcileForm({ ...reconcileForm, actualQuantity: e.target.value })}
                  />
                </label>
                <label>
                  Ghi chú chênh lệch
                  <input
                    type="text"
                    value={reconcileForm.notes}
                    onChange={(e) => setReconcileForm({ ...reconcileForm, notes: e.target.value })}
                    placeholder="Ví dụ: Hao hụt tự nhiên"
                  />
                </label>
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowReconcileLotModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang lưu...' : 'Lưu biên bản kiểm kê'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 10. Modal Thêm nguyên liệu chuẩn */}
      {showNewIngredientModal &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form nt-compact-modal" onSubmit={handleCreateIngredient}>
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">DANH MỤC NGUYÊN LIỆU KHO</p>
                  <h2>Thêm nguyên liệu chuẩn</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowNewIngredientModal(false)}
                >
                  Đóng
                </button>
              </div>
              <div className="form-grid">
                <label className="full-width">
                  Tên nguyên liệu *
                  <input
                    type="text"
                    required
                    value={newIngredientForm.name}
                    onChange={(e) => setNewIngredientForm({ ...newIngredientForm, name: e.target.value })}
                    placeholder="Ví dụ: Thịt thăn heo sạch"
                  />
                </label>
                <label>
                  Nhóm thực phẩm *
                  <select
                    value={newIngredientForm.category}
                    onChange={(e) => setNewIngredientForm({ ...newIngredientForm, category: e.target.value })}
                  >
                    {Object.entries(INGREDIENT_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Đơn vị tính *
                  <select
                    value={newIngredientForm.unit}
                    onChange={(e) => setNewIngredientForm({ ...newIngredientForm, unit: e.target.value })}
                  >
                    <option value="kg">kg</option>
                    <option value="g">g</option>
                    <option value="l">lít</option>
                    <option value="ml">ml</option>
                    <option value="piece">quả / cái</option>
                    <option value="box">hộp</option>
                    <option value="pack">gói</option>
                  </select>
                </label>
                <label>
                  Ngưỡng cảnh báo sắp hết *
                  <input
                    type="number"
                    min="0"
                    required
                    value={newIngredientForm.minStockAlert}
                    onChange={(e) => setNewIngredientForm({ ...newIngredientForm, minStockAlert: e.target.value })}
                  />
                </label>
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowNewIngredientModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang lưu...' : 'Lưu nguyên liệu'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 11. Modal Quản lý danh mục nguyên liệu */}
      {showIngredientManager &&
        createPortal(
          <div className="modal-backdrop">
            <div className="content-card student-form nt-wide-modal">
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">DANH MỤC KHO DÙNG CHUNG</p>
                  <h2>Danh sách Nguyên liệu ({ingredients.length})</h2>
                </div>
                <div className="classroom-actions">
                  {!editingIngredient && (
                    <button
                      type="button"
                      className="button button-primary"
                      onClick={() => {
                        setShowIngredientManager(false);
                        setShowNewIngredientModal(true);
                      }}
                    >
                      + Thêm nguyên liệu
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => {
                      setEditingIngredient(null);
                      setShowIngredientManager(false);
                    }}
                  >
                    Đóng
                  </button>
                </div>
              </div>

              {editingIngredient ? (
                <form onSubmit={handleUpdateIngredient}>
                  <div className="form-grid">
                    <label>
                      Tên nguyên liệu *
                      <input
                        type="text"
                        required
                        value={editingIngredient.name}
                        onChange={(e) => setEditingIngredient({ ...editingIngredient, name: e.target.value })}
                      />
                    </label>
                    <label>
                      Nhóm *
                      <select
                        value={editingIngredient.category}
                        onChange={(e) => setEditingIngredient({ ...editingIngredient, category: e.target.value })}
                      >
                        {Object.entries(INGREDIENT_CATEGORY_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Đơn vị *
                      <select
                        value={editingIngredient.unit}
                        onChange={(e) => setEditingIngredient({ ...editingIngredient, unit: e.target.value })}
                      >
                        <option value="kg">kg</option>
                        <option value="g">g</option>
                        <option value="l">lít</option>
                        <option value="ml">ml</option>
                        <option value="piece">quả / cái</option>
                        <option value="box">hộp</option>
                        <option value="pack">gói</option>
                      </select>
                    </label>
                    <label>
                      Ngưỡng cảnh báo tồn *
                      <input
                        type="number"
                        min="0"
                        required
                        value={editingIngredient.minStockAlert}
                        onChange={(e) => setEditingIngredient({ ...editingIngredient, minStockAlert: e.target.value })}
                      />
                    </label>
                  </div>
                  <div className="form-actions">
                    <button type="button" className="button button-secondary" onClick={() => setEditingIngredient(null)}>
                      Quay lại
                    </button>
                    <button type="submit" className="button button-primary" disabled={submitting}>
                      Lưu thay đổi
                    </button>
                  </div>
                </form>
              ) : (
                <div className="finance-table-wrap">
                  <table className="finance-table">
                    <thead>
                      <tr>
                        <th>Tên nguyên liệu</th>
                        <th>Nhóm</th>
                        <th>Đơn vị</th>
                        <th>Ngưỡng cảnh báo</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ingredients.map((ing) => (
                        <tr key={ing._id}>
                          <td>
                            <strong>{ing.name}</strong>
                          </td>
                          <td>{INGREDIENT_CATEGORY_LABELS[ing.category] || ing.category}</td>
                          <td>{ing.unit}</td>
                          <td>
                            {ing.minStockAlert} {ing.unit}
                          </td>
                          <td>
                            <div className="classroom-actions">
                              <button
                                type="button"
                                className="button button-secondary"
                                onClick={() => setEditingIngredient({ ...ing })}
                              >
                                Sửa
                              </button>
                              <button
                                type="button"
                                className="button button-danger"
                                onClick={() => handleDeleteIngredient(ing)}
                              >
                                Xóa
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {!ingredients.length && (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center' }}>
                            Chưa có nguyên liệu nào.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* 12. Modal Tạo đề xuất mua sắm / sửa chữa bếp */}
      {showNewRequestModal &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form nt-wide-modal" onSubmit={handleCreateRequest}>
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">ĐỀ XUẤT BỘ PHẬN BẾP</p>
                  <h2>Gửi đề xuất mua sắm / sửa chữa</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowNewRequestModal(false)}
                >
                  Đóng
                </button>
              </div>

              <div className="form-grid">
                <label>
                  Loại đề xuất *
                  <select
                    value={newRequestForm.requestType}
                    onChange={(e) => setNewRequestForm({ ...newRequestForm, requestType: e.target.value })}
                  >
                    <option value="equipment_new">Mua dụng cụ / tủ lưu mẫu / thiết bị mới</option>
                    <option value="equipment_repair">Sửa chữa thiết bị bếp</option>
                    <option value="ingredient_purchase">Mua bổ sung nguyên liệu</option>
                    <option value="cleaning_supplies">Vật tư vệ sinh / hộp lưu mẫu tiệt trùng</option>
                  </select>
                </label>
                <label>
                  Tiêu đề đề xuất *
                  <input
                    type="text"
                    required
                    value={newRequestForm.title}
                    onChange={(e) => setNewRequestForm({ ...newRequestForm, title: e.target.value })}
                    placeholder="Ví dụ: Bổ sung 30 hộp inox tiệt trùng lưu mẫu 24h"
                  />
                </label>
              </div>

              <div className="nt-slot-box" style={{ marginTop: '14px' }}>
                <div className="nt-slot-head">
                  <strong>Danh sách hạng mục đề xuất</strong>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() =>
                      setNewRequestForm((prev) => ({
                        ...prev,
                        items: [...prev.items, { name: '', quantity: 1, unit: 'cái', estimatedCost: 0 }]
                      }))
                    }
                  >
                    + Thêm dòng
                  </button>
                </div>
                {newRequestForm.items.map((item, idx) => (
                  <div key={idx} className="nutrition-request-item" style={{ marginTop: '8px' }}>
                    <input
                      type="text"
                      required={idx === 0}
                      placeholder="Tên hạng mục"
                      value={item.name}
                      onChange={(e) =>
                        setNewRequestForm((prev) => ({
                          ...prev,
                          items: prev.items.map((cur, i) => (i === idx ? { ...cur, name: e.target.value } : cur))
                        }))
                      }
                    />
                    <input
                      type="number"
                      min="1"
                      placeholder="SL"
                      value={item.quantity}
                      onChange={(e) =>
                        setNewRequestForm((prev) => ({
                          ...prev,
                          items: prev.items.map((cur, i) => (i === idx ? { ...cur, quantity: e.target.value } : cur))
                        }))
                      }
                    />
                    <input
                      type="text"
                      placeholder="ĐVT"
                      value={item.unit}
                      onChange={(e) =>
                        setNewRequestForm((prev) => ({
                          ...prev,
                          items: prev.items.map((cur, i) => (i === idx ? { ...cur, unit: e.target.value } : cur))
                        }))
                      }
                    />
                    <input
                      type="number"
                      min="0"
                      placeholder="Giá dự kiến (đ)"
                      value={item.estimatedCost}
                      onChange={(e) =>
                        setNewRequestForm((prev) => ({
                          ...prev,
                          items: prev.items.map((cur, i) =>
                            i === idx ? { ...cur, estimatedCost: e.target.value } : cur
                          )
                        }))
                      }
                    />
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() =>
                        setNewRequestForm((prev) => ({
                          ...prev,
                          items: prev.items.length > 1 ? prev.items.filter((_, i) => i !== idx) : prev.items
                        }))
                      }
                    >
                      Xóa
                    </button>
                  </div>
                ))}
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowNewRequestModal(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang gửi...' : 'Gửi đề xuất'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* 13. Modal Phê duyệt / Từ chối đề xuất bếp */}
      {requestApproval &&
        createPortal(
          <div className="modal-backdrop">
            <form className="content-card student-form nt-compact-modal" onSubmit={handleApproveRequest}>
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">PHÊ DUYỆT ĐỀ XUẤT BẾP</p>
                  <h2>{requestApproval.status === 'approved' ? 'Duyệt đề xuất' : 'Từ chối đề xuất'}</h2>
                </div>
                <button type="button" className="button button-secondary" onClick={() => setRequestApproval(null)}>
                  Đóng
                </button>
              </div>
              <div className="form-grid">
                <label className="full-width">
                  {requestApproval.status === 'approved' ? 'Ghi chú duyệt (tùy chọn)' : 'Lý do từ chối *'}
                  <textarea
                    rows={3}
                    required={requestApproval.status === 'rejected'}
                    value={requestApproval.approvalNotes}
                    onChange={(e) => setRequestApproval({ ...requestApproval, approvalNotes: e.target.value })}
                  />
                </label>
              </div>
              <div className="form-actions">
                <button type="button" className="button button-secondary" onClick={() => setRequestApproval(null)}>
                  Hủy
                </button>
                <button
                  type="submit"
                  className={requestApproval.status === 'approved' ? 'button button-approve-solid' : 'button button-danger'}
                  disabled={submitting}
                >
                  {submitting ? 'Đang xử lý...' : 'Xác nhận'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </AppShell>
  );
}
