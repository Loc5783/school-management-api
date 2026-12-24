/**
 * @fileoverview Studio Lập & Chỉnh sửa Thực đơn Tuần Kéo-Thả & Đa phương tiện (`WeeklyMenuBuilderModal`).
 *
 * Thiết kế tối ưu trải nghiệm thực tế:
 * - Bố cục 2 cột gọn gàng, không cuộn chồng chéo:
 *   + Thanh cấu hình trên cùng 1 dải ngang (Tuần, Phạm vi lớp, Khung bữa, Bật/Tắt Bữa tối, Ngăn kéo Xếp tự động & Bộ mẫu thu gọn).
 *   + Cột trái: Kho Món Ăn (tìm kiếm tức thì, lọc nhóm món/vùng miền/nguồn món, hỗ trợ cả Kéo-Thả chuột lẫn nút "+ Thêm" 1 chạm).
 *   + Cột phải: Bảng Lịch Thực đơn trực quan (chuyển đổi giữa Bảng lưới 5 ngày × Các bữa và Xem chi tiết từng ngày).
 * - Hỗ trợ Kéo-Thả 2 chiều:
 *   1. Kéo món từ Kho Món Ăn thả vào đúng (Thứ mấy × Bữa nào: Sáng, Phụ sáng, Trưa, Xế chiều, Tối).
 *   2. Kéo món đã xếp từ ô ngày/bữa này sang ô ngày/bữa khác để đổi lịch (giữ Ctrl/Alt để nhân bản sang ngày khác).
 * - Tương thích đa phương tiện (Desktop · Laptop · Tablet cảm ứng · Điện thoại).
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import DatePickerInput from './ui/DatePickerInput';
import DishAllergyBadges from './nutrition/DishAllergyBadges';
import {
  evaluateDishConflictForStudent,
  extractDishAllergenCodes
} from '../utils/allergenFormatter';
import NutritionBalanceWidget from './NutritionBalanceWidget';
import DishScientificDetailModal from './DishScientificDetailModal';
import NutritionLegalReferenceModal from './NutritionLegalReferenceModal';
import {
  AutoScheduleDrawer,
  QuickSchoolDishModal,
  autoGenerateSchoolMenuApi
} from '../modules/nutrition';
import { confirmAction } from '../utils/confirmDialog';
import { cleanFoodLabel, useModalIsolation } from '../utils/nutritionHelpers';
import {
  MEAL_SCHEDULE_MODE_OPTIONS,
  REGION_LABELS_VI,
  REGION_OPTIONS_VI,
  TARGET_AGE_LABELS_VI,
  isWeeklyDayCompleteForMode,
  countDaysWithNutritionDeviations,
  summarizeDayNutrition,
  summarizeWeekNutrition
} from '../utils/nutritionAnalytics';
import { evaluateClientDayCompatibility } from '../utils/nutritionScienceEngine';
import './WeeklyMenuBuilderModal.css';

const MENU_DAYS = [
  { key: 'monday', label: 'Thứ Hai', short: 'T2' },
  { key: 'tuesday', label: 'Thứ Ba', short: 'T3' },
  { key: 'wednesday', label: 'Thứ Tư', short: 'T4' },
  { key: 'thursday', label: 'Thứ Năm', short: 'T5' },
  { key: 'friday', label: 'Thứ Sáu', short: 'T6' }
];

const ALL_MEAL_SLOTS = [
  {
    key: 'breakfast',
    label: 'Bữa sáng',
    timeHint: '07:30',
    categories: ['main_course', 'snack', 'beverage', 'side_dish'],
    requiredInFullBoarding: true
  },
  {
    key: 'morningSnack',
    label: 'Phụ sáng',
    timeHint: '09:00',
    categories: ['snack', 'beverage', 'dessert'],
    requiredInFullBoarding: true
  },
  {
    key: 'lunch.mainDishes',
    label: 'Trưa · Món mặn',
    timeHint: '11:00 · Chính',
    categories: ['main_course'],
    requiredAlways: true
  },
  {
    key: 'lunch.stirFryDishes',
    label: 'Trưa · Rau / Xào',
    timeHint: '11:00 · Xào',
    categories: ['stir_fry', 'side_dish'],
    requiredAlways: false
  },
  {
    key: 'lunch.soupDishes',
    label: 'Trưa · Canh / Súp',
    timeHint: '11:00 · Canh',
    categories: ['soup'],
    requiredAlways: true
  },
  {
    key: 'lunch.desserts',
    label: 'Trưa · Tráng miệng',
    timeHint: '11:30',
    categories: ['dessert', 'snack'],
    requiredAlways: false
  },
  {
    key: 'afternoonSnack',
    label: 'Bữa xế / Chiều',
    timeHint: '14:30',
    categories: ['snack', 'beverage', 'dessert', 'main_course'],
    requiredAlways: true
  },
  {
    key: 'dinner',
    label: 'Bữa tối (Đón muộn)',
    timeHint: '17:00 · Tùy chọn',
    categories: ['main_course', 'soup', 'snack', 'beverage'],
    isOptionalDinner: true
  }
];

const CATEGORY_FILTER_TABS = [
  { key: 'match_slot', label: 'Gợi ý theo bữa' },
  { key: 'all', label: 'Tất cả món' },
  { key: 'main_course', label: 'Món mặn / Sáng' },
  { key: 'stir_fry', label: 'Rau / Xào' },
  { key: 'soup', label: 'Canh / Súp' },
  { key: 'snack', label: 'Bữa xế / Phụ' },
  { key: 'dessert', label: 'Tráng miệng' },
  { key: 'beverage', label: 'Sữa / Đồ uống' }
];

const CATEGORY_SHORT_LABELS = {
  main_course: 'Món chính',
  stir_fry: 'Rau/Xào',
  soup: 'Canh/Súp',
  snack: 'Bữa phụ/Xế',
  dessert: 'Tráng miệng',
  beverage: 'Đồ uống',
  side_dish: 'Món kèm'
};

// Nhóm món thay thế được cho nhau (khớp máy chủ): món mặn / canh / bữa phụ
const REPLACEMENT_CATEGORY_GROUP = {
  main_course: 'savory', stir_fry: 'savory', side_dish: 'savory',
  soup: 'soup',
  snack: 'light', dessert: 'light', beverage: 'light'
};
const substitutionKeyOf = (allergen, dishId) => `${allergen}|${dishId ? String(dishId) : '*'}`;

const isNurseryClass = (cls = {}) => {
  const age = String(cls.ageGroup || '').toLowerCase();
  const name = String(cls.name || '').toLowerCase();
  return /^(6-12m|1-2|2-3|18|24)/.test(age) || /^(nt|nhà trẻ|nha tre|cháo|cơm nát)/.test(name);
};

const getSlotDishIds = (day, slotKey) => {
  if (!day) return [];
  if (slotKey.startsWith('lunch.')) {
    const subKey = slotKey.split('.')[1];
    const legacyMap = {
      mainDishes: 'mainDish',
      stirFryDishes: 'stirFryDish',
      soupDishes: 'soupDish',
      desserts: 'dessert'
    };
    const arr =
      Array.isArray(day.lunch?.[subKey]) && day.lunch[subKey].length
        ? day.lunch[subKey]
        : day.lunch?.[legacyMap[subKey]]?.dishId
          ? [day.lunch[legacyMap[subKey]]]
          : [];
    return arr.map((x) => String(x.dishId)).filter(Boolean);
  }
  const arr =
    Array.isArray(day[slotKey]?.items) && day[slotKey].items.length
      ? day[slotKey].items
      : day[slotKey]?.dishId
        ? [day[slotKey]]
        : [];
  return arr.map((x) => String(x.dishId)).filter(Boolean);
};

const setDaySlotDishIds = (day, slotKey, nextIds) => {
  const uniqueIds = [...new Set(nextIds.map(String).filter(Boolean))];
  if (slotKey.startsWith('lunch.')) {
    const subKey = slotKey.split('.')[1];
    return {
      ...day,
      totalCalories: 0,
      totalProtein: 0,
      totalFat: 0,
      totalCarbs: 0,
      lunch: { ...(day.lunch || {}), [subKey]: uniqueIds.map((id) => ({ dishId: id })) }
    };
  }
  return {
    ...day,
    totalCalories: 0,
    totalProtein: 0,
    totalFat: 0,
    totalCarbs: 0,
    [slotKey]: { items: uniqueIds.map((id) => ({ dishId: id })) }
  };
};

const hasAnyDinnerDishes = (days = []) =>
  (days || []).some((d) => getSlotDishIds(d, 'dinner').length > 0);

const countTotalSelectedDishesInWeek = (days = []) =>
  (days || []).reduce(
    (sum, day) => sum + ALL_MEAL_SLOTS.reduce((s, slot) => s + getSlotDishIds(day, slot.key).length, 0),
    0
  );

const mapTemplateDaysIntoBuilder = (templateDays = []) =>
  MENU_DAYS.map(({ key }) => {
    const found = (templateDays || []).find((d) => d.dayOfWeek === key);
    if (!found) {
      return {
        dayOfWeek: key,
        breakfast: { items: [] },
        morningSnack: { items: [] },
        lunch: { mainDishes: [], stirFryDishes: [], soupDishes: [], desserts: [] },
        afternoonSnack: { items: [] },
        dinner: { items: [] }
      };
    }
    const pickIds = (arr = []) =>
      (Array.isArray(arr) ? arr : [])
        .filter((x) => x?.dishId)
        .map((x) => ({ dishId: String(x.dishId) }));
    return {
      dayOfWeek: key,
      breakfast: { items: pickIds(found.breakfast?.items) },
      morningSnack: { items: pickIds(found.morningSnack?.items) },
      lunch: {
        mainDishes: pickIds(found.lunch?.mainDishes),
        stirFryDishes: pickIds(found.lunch?.stirFryDishes),
        soupDishes: pickIds(found.lunch?.soupDishes),
        desserts: pickIds(found.lunch?.desserts)
      },
      afternoonSnack: { items: pickIds(found.afternoonSnack?.items) },
      dinner: { items: pickIds(found.dinner?.items) }
    };
  });

export default function WeeklyMenuBuilderModal({
  isOpen,
  mode = 'week', // 'week' | 'single_day'
  menuForm,
  setMenuForm,
  singleDayForm,
  onChangeSingleDaySlot,
  onSaveSingleDay,
  classrooms = [],
  dishes = [],
  ingredients = [],
  menuTemplates = [],
  schoolAllergies = null,
  allergenLabels = {},
  thisMonday,
  nextMonday,
  addCalendarDays,
  getMonday,
  initialCampus = 'all',
  onChangeClassroom,
  onCopyTemplateMenu,
  hasTemplateMenu = false,
  isDetachingSingleClass = false,
  onDishCreated,
  onSubmitWeek,
  onClose,
  submitting = false
}) {
  const initialHasDinner =
    mode === 'single_day'
      ? getSlotDishIds(singleDayForm, 'dinner').length > 0
      : hasAnyDinnerDishes(menuForm?.days || []);

  const [enableDinnerSlot, setEnableDinnerSlot] = useState(initialHasDinner);
  const [boardView, setBoardView] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'single_day_focus' : 'matrix'
  ); // 'matrix' | 'single_day_focus'
  const [mobilePane, setMobilePane] = useState('board'); // 'board' | 'catalog'
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [focusedSlotKey, setFocusedSlotKey] = useState('breakfast');

  // Ngăn kéo công cụ thu gọn mặc định để không chiếm diện tích bảng kéo thả
  const [activeDrawer, setActiveDrawer] = useState(null); // null | 'auto' | 'templates' | 'nutrition'

  // Trạng thái Kéo & Thả
  const [draggingPayload, setDraggingPayload] = useState(null);
  const [dropOverCellKey, setDropOverCellKey] = useState('');

  // Cấu hình phạm vi & tuần
  const [applyScope, setApplyScope] = useState(() => {
    const sc = menuForm?.menuScope;
    if (sc === 'single_class' || sc === 'single') return 'single';
    if (sc === 'nursery_group' || sc === 'preschool_group') return sc;
    return 'school_wide';
  });
  const [selectedCampus, setSelectedCampus] = useState(() => initialCampus || 'all');
  const [mealScheduleMode, setMealScheduleMode] = useState(
    () => menuForm?.mealScheduleMode || 'full_boarding_breakfast'
  );
  const [templateAgeFilter, setTemplateAgeFilter] = useState('all');
  const [inlineSubmitError, setInlineSubmitError] = useState('');

  // Bộ lọc Kho Món Ăn bên trái
  const [catalogCategory, setCatalogCategory] = useState('match_slot');
  const [dishSourceFilter, setDishSourceFilter] = useState('all');
  const [dishRegionFilter, setDishRegionFilter] = useState('all_regions');
  const [dishQuery, setDishQuery] = useState('');

  // Danh sách món riêng vừa tạo nóng ngay trong phiên lập thực đơn
  const [localCreatedDishes, setLocalCreatedDishes] = useState([]);
  const [quickDishModalOpen, setQuickDishModalOpen] = useState(false);

  const mergedDishes = useMemo(() => {
    if (!localCreatedDishes.length) return dishes;
    const seen = new Set();
    const list = [];
    for (const d of [...localCreatedDishes, ...dishes]) {
      const idStr = String(d?._id || '');
      if (!idStr || seen.has(idStr)) continue;
      seen.add(idStr);
      list.push(d);
    }
    return list;
  }, [localCreatedDishes, dishes]);

  const schoolCustomDishes = useMemo(
    () => mergedDishes.filter((d) => d && !d.isSystemTemplate),
    [mergedDishes]
  );

  // Cấu hình Xếp tự động thông minh & Kết hợp Món riêng của trường
  const [autoDishSourceMode, setAutoDishSourceMode] = useState(() =>
    dishes.some((d) => d && !d.isSystemTemplate) ? 'prioritize_school' : 'prioritize_school'
  );
  const [pinnedSchoolDishIds, setPinnedSchoolDishIds] = useState([]);
  const [lastAutoSummary, setLastAutoSummary] = useState('');
  const [autoInventoryMode, setAutoInventoryMode] = useState('use_inventory');
  const [strictStockOnly, setStrictStockOnly] = useState(false);
  const [autoAgeGroup, setAutoAgeGroup] = useState('auto');
  const [autoDietaryRegime, setAutoDietaryRegime] = useState('balanced');
  const [autoRegion, setAutoRegion] = useState('all_regions');
  const [autoSeason, setAutoSeason] = useState('all_year');
  const [autoAllergyPolicy, setAutoAllergyPolicy] = useState('auto_substitute');
  const [autoGenerating, setAutoGenerating] = useState(false);
  const [autoGenError, setAutoGenError] = useState('');

  // Khóa món thay thế theo (dị nguyên, món gốc); '*' = bản ghi cũ chỉ theo dị nguyên
  const [substitutionsByAllergen, setSubstitutionsByAllergen] = useState(() => {
    const init = {};
    (menuForm?.initialSubstitutions || []).forEach((s) => {
      if (s?.allergen && s?.replacementDishId) {
        init[substitutionKeyOf(s.allergen, s.dishId)] = { replacementDishId: String(s.replacementDishId) };
      }
    });
    return init;
  });

  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [detailDish, setDetailDish] = useState(null);

  useModalIsolation(isOpen, onClose, submitting);

  const visibleSlots = useMemo(
    () => ALL_MEAL_SLOTS.filter((slot) => !slot.isOptionalDinner || enableDinnerSlot),
    [enableDinnerSlot]
  );

  const dishById = useMemo(
    () => new Map(mergedDishes.map((d) => [String(d._id), d])),
    [mergedDishes]
  );

  const distinctCampuses = useMemo(
    () => [...new Set(classrooms.map((c) => String(c.campus || 'Cơ sở chính').trim()).filter(Boolean))],
    [classrooms]
  );

  const campusScopedClassrooms = useMemo(() => {
    if (!selectedCampus || selectedCampus === 'all') return classrooms;
    return classrooms.filter(
      (c) => String(c.campus || 'Cơ sở chính').trim().toLowerCase() === selectedCampus.toLowerCase()
    );
  }, [classrooms, selectedCampus]);

  const nurseryClasses = useMemo(
    () => campusScopedClassrooms.filter(isNurseryClass),
    [campusScopedClassrooms]
  );
  const preschoolClasses = useMemo(
    () => campusScopedClassrooms.filter((c) => !isNurseryClass(c)),
    [campusScopedClassrooms]
  );

  const dayNutritionList = useMemo(
    () => (menuForm?.days || []).map((day) => summarizeDayNutrition(day, dishById)),
    [menuForm?.days, dishById]
  );

  const liveWeekNutrition = useMemo(
    () => summarizeWeekNutrition(menuForm?.days || [], dishById),
    [menuForm?.days, dishById]
  );

  const liveActiveDayNutrition = useMemo(() => {
    if (mode === 'single_day') {
      return summarizeDayNutrition(singleDayForm, dishById);
    }
    return dayNutritionList[selectedDayIdx] || dayNutritionList[0] || { calories: 0, protein: 0, fat: 0, carbs: 0 };
  }, [mode, singleDayForm, dayNutritionList, selectedDayIdx, dishById]);

  const effectiveTargetAgeForCheck = useMemo(() => {
    if (autoAgeGroup && autoAgeGroup !== 'auto') return autoAgeGroup;
    if (applyScope === 'nursery_group') return 'nursery';
    if (applyScope === 'preschool_group') return 'preschool';
    if (applyScope === 'single') {
      const cls = classrooms.find((c) => String(c._id) === String(menuForm?.classroomId));
      if (cls && /^6-12m/i.test(cls.ageGroup || '')) return 'infant';
      if (cls && isNurseryClass(cls)) return 'nursery';
      return 'preschool';
    }
    const scoped = Array.isArray(campusScopedClassrooms) ? campusScopedClassrooms : [];
    if (scoped.length > 0) {
      const hasInfant = scoped.some((c) => /^6-12m/i.test(c?.ageGroup || ''));
      if (!hasInfant) {
        const hasNursery = scoped.some((c) => isNurseryClass(c));
        return hasNursery ? 'all_non_infant' : 'preschool';
      }
    }
    return 'all';
  }, [autoAgeGroup, applyScope, classrooms, campusScopedClassrooms, menuForm?.classroomId]);

  const liveCompatibility = useMemo(() => {
    const extractDaySlots = (dayObj = {}) => ({
      breakfast: getSlotDishIds(dayObj, 'breakfast'),
      morningSnack: getSlotDishIds(dayObj, 'morningSnack'),
      mainDishes: getSlotDishIds(dayObj, 'lunch.mainDishes'),
      stirFryDishes: getSlotDishIds(dayObj, 'lunch.stirFryDishes'),
      soupDishes: getSlotDishIds(dayObj, 'lunch.soupDishes'),
      desserts: getSlotDishIds(dayObj, 'lunch.desserts'),
      afternoonSnack: [...getSlotDishIds(dayObj, 'afternoonSnack'), ...getSlotDishIds(dayObj, 'dinner')]
    });

    if (mode === 'single_day' && singleDayForm) {
      const rep = evaluateClientDayCompatibility(extractDaySlots(singleDayForm), dishById, effectiveTargetAgeForCheck);
      return {
        hardBlocks: rep.hardBlocks.map((b) => ({ ...b, dayLabel: 'Ngày đang sửa' })),
        cautions: rep.cautions.map((c) => ({ ...c, dayLabel: 'Ngày đang sửa' }))
      };
    }

    const hardBlocks = [];
    const cautions = [];
    (menuForm?.days || []).forEach((dayObj, idx) => {
      const lbl = MENU_DAYS[idx]?.label || dayObj.dayOfWeek;
      const rep = evaluateClientDayCompatibility(extractDaySlots(dayObj), dishById, effectiveTargetAgeForCheck);
      rep.hardBlocks.forEach((b) => hardBlocks.push({ ...b, dayLabel: lbl }));
      rep.cautions.forEach((c) => cautions.push({ ...c, dayLabel: lbl }));
    });
    return { hardBlocks, cautions };
  }, [mode, singleDayForm, menuForm?.days, dishById, effectiveTargetAgeForCheck]);

  const focusedSlotMeta = useMemo(
    () => visibleSlots.find((s) => s.key === focusedSlotKey) || visibleSlots[0] || ALL_MEAL_SLOTS[0],
    [visibleSlots, focusedSlotKey]
  );

  // Lọc danh sách món ăn ở cột Kho Món Ăn bên trái
  const catalogDishes = useMemo(() => {
    const q = dishQuery.trim().toLocaleLowerCase('vi-VN');
    const allowedCats =
      catalogCategory === 'match_slot'
        ? focusedSlotMeta.categories
        : catalogCategory === 'all'
          ? null
          : [catalogCategory];

    const excludeInfantOnly = effectiveTargetAgeForCheck !== 'infant' && effectiveTargetAgeForCheck !== 'all';
    const isInfantOnlyDish = (d) =>
      /\bnhũ\s*nhi\b/i.test(String(d?.name || '')) ||
      (Array.isArray(d?.ageGroup) && d.ageGroup.length > 0 && d.ageGroup.every((ag) => /^6-12m$/i.test(String(ag))));

    const matched = mergedDishes.filter((dish) => {
      if (excludeInfantOnly && isInfantOnlyDish(dish)) return false;
      // Nếu người dùng đang gõ tìm kiếm cụ thể thì tìm trên toàn bộ kho món phù hợp độ tuổi để không bị sót
      if (!q && allowedCats && !allowedCats.includes(dish.category)) return false;
      if (dishSourceFilter === 'platform' && !dish.isSystemTemplate) return false;
      if (dishSourceFilter === 'school' && dish.isSystemTemplate) return false;
      if (dishRegionFilter !== 'all_regions' && dish.region !== dishRegionFilter && dish.region !== 'all_regions') {
        return false;
      }
      if (q && !cleanFoodLabel(dish.name).toLocaleLowerCase('vi-VN').includes(q)) return false;
      return true;
    });

    matched.sort((a, b) => {
      const aMatchSlot = focusedSlotMeta.categories.includes(a.category) ? 1 : 0;
      const bMatchSlot = focusedSlotMeta.categories.includes(b.category) ? 1 : 0;
      if (bMatchSlot !== aMatchSlot) return bMatchSlot - aMatchSlot;
      // Đưa món riêng của trường lên đầu nhóm bữa để Bếp thấy và kéo thả thuận tiện nhất
      const aSchool = a.isSystemTemplate ? 0 : 1;
      const bSchool = b.isSystemTemplate ? 0 : 1;
      if (bSchool !== aSchool) return bSchool - aSchool;
      const aTex =
        effectiveTargetAgeForCheck === 'infant' || effectiveTargetAgeForCheck === 'nursery'
          ? (a.servingTextureLevel === 'porridge_pureed' ? 2 : a.servingTextureLevel === 'soft_rice' ? 1 : 0)
          : (a.servingTextureLevel === 'regular' ? 1 : 0);
      const bTex =
        effectiveTargetAgeForCheck === 'infant' || effectiveTargetAgeForCheck === 'nursery'
          ? (b.servingTextureLevel === 'porridge_pureed' ? 2 : b.servingTextureLevel === 'soft_rice' ? 1 : 0)
          : (b.servingTextureLevel === 'regular' ? 1 : 0);
      if (bTex !== aTex) return bTex - aTex;
      return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
    });

    return matched;
  }, [mergedDishes, dishQuery, catalogCategory, focusedSlotMeta, dishSourceFilter, dishRegionFilter, effectiveTargetAgeForCheck]);

  const filteredTemplates = useMemo(() => {
    const activeTemplates = menuTemplates.filter((tpl) => (tpl?.status || 'active') === 'active');
    if (templateAgeFilter === 'all') return activeTemplates;
    return activeTemplates.filter((tpl) => tpl.targetAgeGroup === templateAgeFilter);
  }, [menuTemplates, templateAgeFilter]);

  const targetClassIdSet = useMemo(
    () =>
      new Set(
        (applyScope === 'nursery_group'
          ? nurseryClasses
          : applyScope === 'preschool_group'
            ? preschoolClasses
            : applyScope === 'single'
              ? classrooms.filter((c) => String(c._id) === String(menuForm?.classroomId))
              : campusScopedClassrooms
        ).map((c) => String(c._id))
      ),
    [applyScope, nurseryClasses, preschoolClasses, classrooms, campusScopedClassrooms, menuForm?.classroomId]
  );

  const detectedAllergyConflicts = useMemo(() => {
    if (!isOpen || mode !== 'week') return [];
    const selectedDishIdSet = new Set();
    (menuForm?.days || []).forEach((day) => {
      ALL_MEAL_SLOTS.forEach((slot) => {
        getSlotDishIds(day, slot.key).forEach((id) => selectedDishIdSet.add(id));
      });
    });
    if (!selectedDishIdSet.size) return [];

    const byAllergen = schoolAllergies?.byAllergen || [];
    const allergenDishesMap = new Map();
    for (const id of selectedDishIdSet) {
      const dish = dishById.get(id);
      if (!dish) continue;
      for (const alCode of extractDishAllergenCodes(dish)) {
        if (!allergenDishesMap.has(alCode)) allergenDishesMap.set(alCode, []);
        allergenDishesMap.get(alCode).push(dish);
      }
    }

    // Mọi dị nguyên của từng trẻ (một trẻ có thể dị ứng nhiều thứ): món thay thế phải tránh TẤT CẢ
    const allergensByStudent = new Map();
    byAllergen.forEach((g) => (g.students || []).forEach((st) => {
      const sid = String(st.studentId);
      if (!allergensByStudent.has(sid)) allergensByStudent.set(sid, new Set());
      allergensByStudent.get(sid).add(g.allergenCode);
    }));

    // Một dòng chọn món thay thế cho MỖI món gốc (theo bữa / nhóm món), không dùng chung 1 món cho mọi bữa
    const conflicts = [];
    for (const [alCode, matchedDishes] of allergenDishesMap.entries()) {
      const group = byAllergen.find((g) => g.allergenCode === alCode);
      const affectedStudents = (group?.students || []).filter((st) =>
        targetClassIdSet.has(String(st.classroomId))
      );
      if (affectedStudents.length === 0) continue;
      const avoidAllergens = new Set([alCode]);
      affectedStudents.forEach((st) =>
        (allergensByStudent.get(String(st.studentId)) || []).forEach((code) => avoidAllergens.add(code))
      );
      const hasSevere = affectedStudents.some((st) => ['severe', 'anaphylaxis'].includes(st.severity));
      matchedDishes.forEach((sourceDish) => {
        const sourceGroup = REPLACEMENT_CATEGORY_GROUP[sourceDish.category] || sourceDish.category;
        conflicts.push({
          key: substitutionKeyOf(alCode, sourceDish._id),
          allergenCode: alCode,
          allergenLabel: group?.allergenLabel || allergenLabels[alCode] || alCode,
          dish: sourceDish,
          dishes: [sourceDish],
          students: affectedStudents,
          hasSevere,
          safeReplacementOptions: mergedDishes.filter((d) => {
            if (String(d._id) === String(sourceDish._id)) return false;
            if ((REPLACEMENT_CATEGORY_GROUP[d.category] || d.category) !== sourceGroup) return false;
            const dNameLower = String(d.name || '').toLowerCase();
            const dishSuitableAges = Array.isArray(d.suitableAgeGroups) ? d.suitableAgeGroups : [];
            const isInfantOnlyCandidate =
              /\(\s*nhũ\s*nhi\s*\)|bột\s+nhũ\s+nhi|cháo\s+rây\s+nhũ\s+nhi/i.test(dNameLower) ||
              (dishSuitableAges.length === 1 && dishSuitableAges[0] === 'infant');
            if (isInfantOnlyCandidate && menuForm?.menuScope !== 'infant_group') {
              return false;
            }
            const candidateCodes = extractDishAllergenCodes(d);
            if (candidateCodes.some((code) => avoidAllergens.has(code))) return false;
            // [P0-4] Chặn thêm chất dị ứng nguyên văn ngoài 10 nhóm chuẩn (VD: "đậu đỏ") kể cả trên món có cờ thay thế
            const hasRawTermHit = affectedStudents.some((st) => {
              const rawEntries = [
                ...(Array.isArray(st.allergies) ? st.allergies : []),
                ...(st.rawAllergen || st.allergenDisplay
                  ? [{ allergen: st.rawAllergen || st.allergenDisplay, note: st.note || '' }]
                  : [])
              ];
              return rawEntries.length > 0 && evaluateDishConflictForStudent(d, rawEntries).hasConflict;
            });
            return !hasRawTermHit;
          })
        });
      });
    }
    return conflicts;
  }, [isOpen, mode, mergedDishes, dishById, menuForm?.days, menuForm?.menuScope, targetClassIdSet, schoolAllergies, allergenLabels]);

  if (!isOpen) return null;

  // =========================================================================
  // HÀM THÊM / XÓA / DI CHUYỂN MÓN ĂN TRONG CÁC Ô (DÙNG CHO CẢ KÉO-THẢ & CHẠM)
  // =========================================================================
  const addDishToSlot = (dayIdx, slotKey, dishId) => {
    setInlineSubmitError('');
    const idStr = String(dishId);
    if (mode === 'single_day') {
      const currentIds = getSlotDishIds(singleDayForm, slotKey);
      if (currentIds.includes(idStr)) return;
      onChangeSingleDaySlot?.(slotKey, [...currentIds, idStr]);
      return;
    }
    setMenuForm((prev) => ({
      ...prev,
      days: prev.days.map((day, idx) => {
        if (idx !== dayIdx) return day;
        const currentIds = getSlotDishIds(day, slotKey);
        if (currentIds.includes(idStr)) return day;
        return setDaySlotDishIds(day, slotKey, [...currentIds, idStr]);
      })
    }));
  };

  const removeDishFromSlot = (dayIdx, slotKey, dishId) => {
    setInlineSubmitError('');
    const idStr = String(dishId);
    if (mode === 'single_day') {
      const currentIds = getSlotDishIds(singleDayForm, slotKey);
      onChangeSingleDaySlot?.(
        slotKey,
        currentIds.filter((x) => x !== idStr)
      );
      return;
    }
    setMenuForm((prev) => ({
      ...prev,
      days: prev.days.map((day, idx) => {
        if (idx !== dayIdx) return day;
        const currentIds = getSlotDishIds(day, slotKey);
        return setDaySlotDishIds(
          day,
          slotKey,
          currentIds.filter((x) => x !== idStr)
        );
      })
    }));
  };

  const moveOrCopyDishBetweenSlots = (fromDayIdx, fromSlotKey, toDayIdx, toSlotKey, dishId, keepSource = false) => {
    if (fromDayIdx === toDayIdx && fromSlotKey === toSlotKey) return;
    setInlineSubmitError('');
    const idStr = String(dishId);

    if (mode === 'single_day') {
      if (fromSlotKey === toSlotKey) return;
      const fromIds = getSlotDishIds(singleDayForm, fromSlotKey);
      const toIds = getSlotDishIds(singleDayForm, toSlotKey);
      if (!keepSource) {
        onChangeSingleDaySlot?.(
          fromSlotKey,
          fromIds.filter((x) => x !== idStr)
        );
      }
      if (!toIds.includes(idStr)) {
        onChangeSingleDaySlot?.(toSlotKey, [...toIds, idStr]);
      }
      return;
    }

    setMenuForm((prev) => ({
      ...prev,
      days: prev.days.map((day, idx) => {
        let updated = day;
        if (!keepSource && idx === fromDayIdx) {
          const fromIds = getSlotDishIds(updated, fromSlotKey).filter((x) => x !== idStr);
          updated = setDaySlotDishIds(updated, fromSlotKey, fromIds);
        }
        if (idx === toDayIdx) {
          const toIds = getSlotDishIds(updated, toSlotKey);
          if (!toIds.includes(idStr)) {
            updated = setDaySlotDishIds(updated, toSlotKey, [...toIds, idStr]);
          }
        }
        return updated;
      })
    }));
  };

  const toggleDishInFocusedSlot = (dishId) => {
    const idStr = String(dishId);
    const targetDayObj = mode === 'single_day' ? singleDayForm : menuForm?.days?.[selectedDayIdx];
    const currentIds = getSlotDishIds(targetDayObj, focusedSlotKey);
    if (currentIds.includes(idStr)) {
      removeDishFromSlot(selectedDayIdx, focusedSlotKey, idStr);
    } else {
      addDishToSlot(selectedDayIdx, focusedSlotKey, idStr);
    }
  };

  // =========================================================================
  // SỰ KIỆN HTML5 DRAG & DROP
  // =========================================================================
  const handleCatalogDragStart = (e, dish) => {
    const payload = { source: 'catalog', dishId: String(dish._id) };
    setDraggingPayload(payload);
    try {
      e.dataTransfer.effectAllowed = 'copyMove';
      e.dataTransfer.setData('application/json', JSON.stringify(payload));
      e.dataTransfer.setData('text/plain', String(dish._id));
    } catch {
      // Trình duyệt cũ không cho set application/json vẫn hoạt động qua state draggingPayload
    }
  };

  const handleBoardChipDragStart = (e, dayIdx, slotKey, dishId) => {
    e.stopPropagation();
    const payload = {
      source: 'board',
      dishId: String(dishId),
      fromDayIdx: dayIdx,
      fromSlotKey: slotKey
    };
    setDraggingPayload(payload);
    try {
      e.dataTransfer.effectAllowed = 'copyMove';
      e.dataTransfer.setData('application/json', JSON.stringify(payload));
      e.dataTransfer.setData('text/plain', String(dishId));
    } catch {
      // Fallback an toàn qua draggingPayload
    }
  };

  const handleDragEnd = () => {
    setDraggingPayload(null);
    setDropOverCellKey('');
  };

  const handleCellDragOver = (e, cellKey) => {
    e.preventDefault();
    if (dropOverCellKey !== cellKey) {
      setDropOverCellKey(cellKey);
    }
  };

  const handleCellDrop = (e, targetDayIdx, targetSlotKey) => {
    e.preventDefault();
    setDropOverCellKey('');
    let payload = draggingPayload;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData('application/json');
        if (raw) payload = JSON.parse(raw);
      } catch {
        const plainId = e.dataTransfer.getData('text/plain');
        if (plainId) payload = { source: 'catalog', dishId: plainId };
      }
    }
    setDraggingPayload(null);
    if (!payload?.dishId) return;

    setSelectedDayIdx(targetDayIdx);
    setFocusedSlotKey(targetSlotKey);

    if (payload.source === 'board') {
      const keepCopy = Boolean(e.altKey || e.ctrlKey);
      moveOrCopyDishBetweenSlots(
        payload.fromDayIdx,
        payload.fromSlotKey,
        targetDayIdx,
        targetSlotKey,
        payload.dishId,
        keepCopy
      );
    } else {
      addDishToSlot(targetDayIdx, targetSlotKey, payload.dishId);
    }
  };

  const focusCell = (dayIdx, slotKey, openCatalogOnMobile = false) => {
    setSelectedDayIdx(dayIdx);
    setFocusedSlotKey(slotKey);
    if (openCatalogOnMobile && typeof window !== 'undefined' && window.innerWidth <= 1024) {
      setMobilePane('catalog');
    }
  };

  // =========================================================================
  // CÔNG CỤ ĐIỀN NHANH: XẾP TỰ ĐỘNG, ÁP DỤNG BỘ MẪU, SAO CHÉP / LÀM TRỐNG NGÀY
  // =========================================================================
  const clearDayDishes = async (dayIdx) => {
    const dayLabel = MENU_DAYS[dayIdx]?.label || 'ngày này';
    const dayObj = menuForm?.days?.[dayIdx];
    const hasAny = ALL_MEAL_SLOTS.some((s) => getSlotDishIds(dayObj, s.key).length > 0);
    if (!hasAny) return;
    if (!(await confirmAction(`Làm trống toàn bộ món đã xếp của ${dayLabel}?`))) return;
    setInlineSubmitError('');
    setMenuForm((prev) => ({
      ...prev,
      days: prev.days.map((day, idx) =>
        idx !== dayIdx
          ? day
          : {
              dayOfWeek: day.dayOfWeek,
              breakfast: { items: [] },
              morningSnack: { items: [] },
              lunch: { mainDishes: [], stirFryDishes: [], soupDishes: [], desserts: [] },
              afternoonSnack: { items: [] },
              dinner: { items: [] }
            }
      )
    }));
  };

  const copyDayToEmptyDays = (sourceIdx) => {
    const sourceDay = menuForm?.days?.[sourceIdx];
    if (!sourceDay) return;
    setInlineSubmitError('');
    setMenuForm((prev) => ({
      ...prev,
      days: prev.days.map((day, idx) => {
        if (idx === sourceIdx || isWeeklyDayCompleteForMode(day, mealScheduleMode, dishById)) return day;
        return {
          ...day,
          totalCalories: 0,
          totalProtein: 0,
          totalFat: 0,
          totalCarbs: 0,
          breakfast: JSON.parse(JSON.stringify(sourceDay.breakfast || { items: [] })),
          morningSnack: JSON.parse(JSON.stringify(sourceDay.morningSnack || { items: [] })),
          lunch: JSON.parse(JSON.stringify(sourceDay.lunch || {})),
          afternoonSnack: JSON.parse(JSON.stringify(sourceDay.afternoonSnack || { items: [] })),
          dinner: JSON.parse(JSON.stringify(sourceDay.dinner || { items: [] }))
        };
      })
    }));
  };

  const handleApplyPlatformTemplate = async (tpl) => {
    const hasManualDishes =
      !menuForm.sourceTemplateId && countTotalSelectedDishesInWeek(menuForm.days) > 0;
    if (
      hasManualDishes &&
      !(await confirmAction(`Áp dụng bộ mẫu "${tpl.name}" sẽ thay thế các món đang chọn trong tuần. Tiếp tục áp dụng?`))
    ) {
      return;
    }

    setInlineSubmitError('');
    const hydratedDays = mapTemplateDaysIntoBuilder(tpl.days);
    const nextScheduleMode = tpl.mealScheduleMode || 'full_boarding_breakfast';
    setMealScheduleMode(nextScheduleMode);
    setMenuForm((prev) => ({
      ...prev,
      sourceTemplateId: tpl._id,
      sourceTemplateName: tpl.name,
      mealScheduleMode: nextScheduleMode,
      days: hydratedDays
    }));
    if (tpl.targetAgeGroup === 'nursery' && nurseryClasses.length > 0) {
      setApplyScope('nursery_group');
    } else if (tpl.targetAgeGroup === 'preschool' && nurseryClasses.length > 0) {
      setApplyScope('preschool_group');
    }
    setActiveDrawer(null);
  };

  const handleQuickSchoolDishCreated = (createdDish, { pinForRandomWeek = true } = {}) => {
    if (!createdDish?._id) return;
    const idStr = String(createdDish._id);
    setLocalCreatedDishes((prev) => [createdDish, ...prev.filter((d) => String(d._id) !== idStr)]);
    onDishCreated?.(createdDish);
    if (pinForRandomWeek) {
      setPinnedSchoolDishIds((prev) => (prev.includes(idStr) ? prev : [...prev, idStr]));
      if (autoDishSourceMode === 'platform_only') {
        setAutoDishSourceMode('prioritize_school');
      }
    }
    if (mode === 'single_day') {
      addDishToSlot(0, focusedSlotKey, idStr);
    }
  };

  const handleTogglePinSchoolDish = (dishId) => {
    const idStr = String(dishId);
    setPinnedSchoolDishIds((prev) =>
      prev.includes(idStr) ? prev.filter((x) => x !== idStr) : [...prev, idStr]
    );
  };

  const handleAutoGenerateMenu = async () => {
    try {
      setAutoGenError('');
      setInlineSubmitError('');
      setAutoGenerating(true);
      const res = await autoGenerateSchoolMenuApi({
        targetAgeGroup: autoAgeGroup === 'auto' ? undefined : autoAgeGroup,
        dietaryRegime: autoDietaryRegime,
        mealScheduleMode,
        region: autoRegion,
        season: autoSeason,
        inventoryMode: autoInventoryMode,
        strictStockOnly: autoInventoryMode === 'use_inventory' ? strictStockOnly : false,
        applyScope,
        classroomId: applyScope === 'single' ? menuForm?.classroomId : null,
        dishSourceMode: autoDishSourceMode,
        pinnedDishIds: autoDishSourceMode === 'platform_only' ? [] : pinnedSchoolDishIds,
        respectSchoolAllergies: autoAllergyPolicy
      });
      const generated = res.data?.data;
      if (generated?.days) {
        if ((generated.meta?.totalSelectedMeals || 0) === 0) {
          setAutoGenError(
            'Kho thực phẩm hiện tại chưa đủ 100% nguyên liệu cho món nào. Hãy bỏ tích "Chỉ lấy món đủ 100% kho" hoặc chọn "Tối ưu Dinh dưỡng".'
          );
          return;
        }
        const hydratedDays = mapTemplateDaysIntoBuilder(generated.days);
        const schoolMeals = Number(generated.meta?.schoolDishesUsedCount) || 0;
        const platformMeals = Number(generated.meta?.platformDishesUsedCount) || 0;
        const summaryText =
          res.data?.message ||
          `Đã xếp ngẫu nhiên 5 ngày: ${schoolMeals} bữa Món riêng của trường · ${platformMeals} bữa Kho chuẩn (${generated.averageNutrition?.calories || 0} Kcal/ngày).`;
        setLastAutoSummary(summaryText);
        setMenuForm((prev) => ({
          ...prev,
          sourceTemplateId: null,
          sourceTemplateName:
            schoolMeals > 0
              ? `Xếp ngẫu nhiên (${schoolMeals} bữa Món trường + ${platformMeals} bữa Chuẩn)`
              : `Xếp ngẫu nhiên (${generated.meta?.dietaryRegimeLabel || 'Cân đối'})`,
          days: hydratedDays
        }));
        if (Array.isArray(generated.suggestedSubstitutions) && generated.suggestedSubstitutions.length > 0) {
          const subMap = {};
          generated.suggestedSubstitutions.forEach((sub) => {
            if (sub.allergen && sub.replacementDishId) {
              subMap[substitutionKeyOf(sub.allergen, sub.dishId)] = { replacementDishId: String(sub.replacementDishId) };
            }
          });
          setSubstitutionsByAllergen((prev) => ({ ...prev, ...subMap }));
        }
        setActiveDrawer(null);
      }
    } catch (err) {
      setAutoGenError(err.response?.data?.message || 'Không thể tự động xếp thực đơn tuần.');
    } finally {
      setAutoGenerating(false);
    }
  };

  const buildSubstitutionPayload = () =>
    detectedAllergyConflicts.map((conf) => {
      const chosen = substitutionsByAllergen[conf.key] || substitutionsByAllergen[substitutionKeyOf(conf.allergenCode)] || {};
      const matchedDish = conf.safeReplacementOptions.find((d) => String(d._id) === String(chosen.replacementDishId));
      return {
        allergen: conf.allergenCode,
        dishId: conf.dish._id,
        dishName: cleanFoodLabel(conf.dish.name),
        replacementDishId: matchedDish?._id || null,
        replacementDishName:
          cleanFoodLabel(matchedDish?.name || '') ||
          `Khay ăn riêng không chứa ${conf.allergenLabel}`
      };
    });

  const handleTriggerSubmit = async (autoSubmit) => {
    setInlineSubmitError('');
    if (applyScope === 'single' && !menuForm?.classroomId) {
      setInlineSubmitError('Vui lòng chọn lớp học cần áp dụng thực đơn trên thanh cấu hình.');
      return;
    }
    const totalDishes = countTotalSelectedDishesInWeek(menuForm?.days);
    if (totalDishes === 0) {
      setInlineSubmitError(
        'Thực đơn tuần chưa có món ăn nào. Hãy kéo món từ Kho Món Ăn bên trái thả vào các bữa hoặc bấm "Xếp tự động 5 ngày".'
      );
      return;
    }
    if (autoSubmit) {
      const incompleteLabels = (menuForm?.days || [])
        .filter((d) => !isWeeklyDayCompleteForMode(d, mealScheduleMode, dishById))
        .map((d) => MENU_DAYS.find((m) => m.key === d.dayOfWeek)?.label || d.dayOfWeek);
      if (incompleteLabels.length > 0) {
        setInlineSubmitError(
          `Chưa đủ bữa bắt buộc cho: ${incompleteLabels.join(', ')}. Vui lòng kéo thêm món còn thiếu hoặc bấm "Lưu bản nháp" để hoàn thiện sau.`
        );
        return;
      }
    }

    const maybeErr = await onSubmitWeek?.({
      applyAllClasses: applyScope !== 'single',
      campus: selectedCampus !== 'all' ? selectedCampus : undefined,
      menuScope: applyScope === 'single' ? 'single_class' : applyScope,
      mealScheduleMode,
      allergySubstitutions: buildSubstitutionPayload(),
      sourceTemplateId: menuForm.sourceTemplateId || null,
      sourceTemplateName: menuForm.sourceTemplateName || '',
      autoSubmit
    });
    if (typeof maybeErr === 'string' && maybeErr) {
      setInlineSubmitError(maybeErr);
    }
  };

  const handleToggleDinnerSlot = async () => {
    if (!enableDinnerSlot) {
      setEnableDinnerSlot(true);
      setFocusedSlotKey('dinner');
      return;
    }
    const currentlyHasDinner =
      mode === 'single_day'
        ? getSlotDishIds(singleDayForm, 'dinner').length > 0
        : hasAnyDinnerDishes(menuForm?.days || []);
    if (currentlyHasDinner) {
      const ok = await confirmAction(
        'Hiện đang có món đã xếp trong dòng "Bữa tối". Tắt Bữa tối sẽ xóa các món ở dòng Bữa tối này. Bạn có muốn tiếp tục?'
      );
      if (!ok) return;
      if (mode === 'single_day') {
        onChangeSingleDaySlot?.('dinner', []);
      } else {
        setMenuForm((prev) => ({
          ...prev,
          days: prev.days.map((d) => setDaySlotDishIds(d, 'dinner', []))
        }));
      }
    }
    if (focusedSlotKey === 'dinner') {
      setFocusedSlotKey('afternoonSnack');
    }
    setEnableDinnerSlot(false);
  };

  const handleBackdropMouseDown = (e) => {
    if (e.target === e.currentTarget && !submitting) {
      onClose?.();
    }
  };

  // =========================================================================
  // RENDER Ô MÓN ĂN ĐÃ ĐẶT TRONG BỮA (DÙNG CHUNG CHO MA TRẬN 5 NGÀY & XEM 1 NGÀY)
  // =========================================================================
  const renderPlacedDishes = (dayObj, dayIdx, slotKey) => {
    const ids = getSlotDishIds(dayObj, slotKey);
    if (!ids.length) {
      return (
        <div className="wmb-empty-drop-hint">
          <span>+ Kéo thả món vào đây</span>
        </div>
      );
    }
    return (
      <div className="wmb-cell-dishes">
        {ids.map((id) => {
          const dish = dishById.get(id);
          if (!dish) {
            return (
              <div
                key={id}
                className="wmb-placed-chip"
                style={{
                  background: '#FEF2F2',
                  border: '1.5px solid #EF4444',
                  color: '#991B1B'
                }}
                title="Món ăn này đã chuyển sang Ngừng sử dụng trong danh mục — bấm × để gỡ khỏi thực đơn"
              >
                <div className="wmb-placed-chip-text" style={{ color: '#991B1B', fontWeight: 700 }}>
                  <span>Món đã ngừng sử dụng (Bấm × để gỡ)</span>
                </div>
                <button
                  type="button"
                  className="wmb-remove-chip-btn"
                  style={{ color: '#991B1B' }}
                  aria-label="Gỡ món đã ngừng sử dụng"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeDishFromSlot(dayIdx, slotKey, id);
                  }}
                >
                  ×
                </button>
              </div>
            );
          }
          return (
            <div
              key={id}
              className="wmb-placed-chip"
              draggable
              onDragStart={(e) => handleBoardChipDragStart(e, dayIdx, slotKey, id)}
              onDragEnd={handleDragEnd}
              title="Kéo sang ngày/bữa khác để chuyển món (giữ Ctrl hoặc Alt khi kéo để sao chép)"
            >
              <div className="wmb-placed-chip-text" onClick={(e) => { e.stopPropagation(); setDetailDish(dish); }}>
                <span>
                  {!dish.isSystemTemplate && <span className="smr-school-tag" style={{ marginRight: 5 }}>★ Trường</span>}
                  {cleanFoodLabel(dish.name)}
                </span>
                <span className="wmb-placed-chip-kcal">{dish.calories || 0} Kcal</span>
              </div>
              <button
                type="button"
                className="wmb-remove-chip-btn"
                aria-label={`Bỏ món ${cleanFoodLabel(dish.name)}`}
                onClick={(e) => {
                  e.stopPropagation();
                  removeDishFromSlot(dayIdx, slotKey, id);
                }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  // =========================================================================
  // RENDER KHO MÓN ĂN CỘT TRÁI (DÙNG CHUNG CHO CẢ MODE 'week' VÀ 'single_day')
  // =========================================================================
  const targetDayForCatalog =
    mode === 'single_day'
      ? singleDayForm
      : menuForm?.days?.[selectedDayIdx] || menuForm?.days?.[0];
  const targetDayLabel =
    mode === 'single_day'
      ? MENU_DAYS.find((d) => d.key === singleDayForm?.dayOfWeek)?.label || 'Ngày đang chọn'
      : MENU_DAYS[selectedDayIdx]?.label || 'Thứ Hai';
  const targetSlotSelectedSet = new Set(getSlotDishIds(targetDayForCatalog, focusedSlotKey));

  const renderCatalogSidebar = () => (
    <aside className={`wmb-catalog-pane ${mobilePane !== 'catalog' ? 'is-hidden-mobile' : ''}`}>
      <div className="wmb-catalog-header">
        <div className="wmb-target-indicator">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span>
              Đang gắn cho: <strong>{targetDayLabel} · {focusedSlotMeta.label}</strong>
            </span>
            <button
              type="button"
              className="wmb-mobile-back-btn"
              onClick={() => setMobilePane('board')}
            >
              ← Xem lịch ({targetSlotSelectedSet.size})
            </button>
          </div>
          <div style={{ fontSize: 11.5, color: '#047857', marginTop: 2 }}>
            Kéo thả sang bảng phải, nhấp đúp hoặc bấm <strong>+ Thêm</strong>
          </div>
        </div>

        <div className="wmb-search-box">
          <input
            type="search"
            value={dishQuery}
            onChange={(e) => setDishQuery(e.target.value)}
            placeholder="Tìm món ăn (VD: cháo, cá hồi, canh bí)..."
          />
        </div>

        <div className="wmb-cat-chips">
          {CATEGORY_FILTER_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`wmb-cat-chip ${catalogCategory === tab.key ? 'is-active' : ''}`}
              onClick={() => setCatalogCategory(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="wmb-catalog-subfilters">
          <select
            aria-label="Nguồn danh mục món ăn"
            value={dishSourceFilter}
            onChange={(e) => setDishSourceFilter(e.target.value)}
          >
            <option value="all">Tất cả nguồn ({mergedDishes.length})</option>
            <option value="school">★ Món riêng trường ({schoolCustomDishes.length})</option>
            <option value="platform">Kho Bộ Y tế / Kindexa</option>
          </select>
          <select
            aria-label="Lọc món theo vùng miền"
            value={dishRegionFilter}
            onChange={(e) => setDishRegionFilter(e.target.value)}
          >
            {REGION_OPTIONS_VI.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 6 }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#78350F' }}>
            Món riêng của trường: <strong>{schoolCustomDishes.length}</strong>
          </span>
          <button
            type="button"
            className="smr-add-school-btn is-compact"
            onClick={() => setQuickDishModalOpen(true)}
          >
            + Thêm món trường
          </button>
        </div>
      </div>

      <div className="wmb-catalog-list">
        {catalogDishes.length === 0 ? (
          <div style={{ padding: '24px 12px', textAlign: 'center', color: '#475569', fontSize: 13 }}>
            <strong>
              {dishSourceFilter === 'school' && schoolCustomDishes.length === 0
                ? 'Trường chưa thêm món ăn riêng nào'
                : 'Không có món khớp bộ lọc'}
            </strong>
            <p style={{ margin: '6px 0 10px' }}>
              {dishSourceFilter === 'school'
                ? 'Bấm nút bên dưới để thêm ngay các món đặc trưng của bếp trường.'
                : 'Hãy bấm thẻ "Tất cả món" hoặc thêm món riêng mới cho trường.'}
            </p>
            <button
              type="button"
              className="smr-add-school-btn is-compact"
              onClick={() => setQuickDishModalOpen(true)}
            >
              + Thêm món riêng của trường
            </button>
          </div>
        ) : (
          catalogDishes.map((dish) => {
            const idStr = String(dish._id);
            const alreadyInTarget = targetSlotSelectedSet.has(idStr);
            const isBeingDragged = draggingPayload?.dishId === idStr;
            return (
              <div
                key={idStr}
                className={`wmb-dish-card ${alreadyInTarget ? 'is-in-target' : ''} ${isBeingDragged ? 'is-dragging' : ''}`}
                draggable
                onDragStart={(e) => handleCatalogDragStart(e, dish)}
                onDragEnd={handleDragEnd}
                onDoubleClick={() => toggleDishInFocusedSlot(idStr)}
                title="Kéo thả sang bảng lịch hoặc nhấp đúp chuột để thêm/bỏ nhanh"
              >
                <span className="wmb-dish-grip" aria-hidden="true" title="Giữ chuột để kéo món thả sang lịch">
                  ⋮⋮
                </span>
                <div className="wmb-dish-main">
                  <span className="wmb-dish-name">
                    {!dish.isSystemTemplate && (
                      <span className="smr-school-tag" style={{ marginRight: 5 }}>★ Món trường</span>
                    )}
                    {cleanFoodLabel(dish.name)}
                  </span>
                  <div className="wmb-dish-meta">
                    <span className="wmb-dish-kcal">{dish.calories || 0} Kcal</span>
                    <span>· {CATEGORY_SHORT_LABELS[dish.category] || dish.category}</span>
                    <DishAllergyBadges dish={dish} size="compact" />
                  </div>
                </div>
                <div className="wmb-dish-actions">
                  <button
                    type="button"
                    className={`wmb-add-btn ${alreadyInTarget ? 'is-added' : ''}`}
                    onClick={() => toggleDishInFocusedSlot(idStr)}
                    title={alreadyInTarget ? 'Bấm để gỡ khỏi bữa đang chọn' : `Thêm vào ${targetDayLabel} · ${focusedSlotMeta.label}`}
                  >
                    {alreadyInTarget ? '✓ Đã chọn' : '+ Thêm'}
                  </button>
                  <button
                    type="button"
                    className="wmb-info-btn"
                    onClick={() => setDetailDish(dish)}
                    aria-label={`Xem dinh dưỡng món ${cleanFoodLabel(dish.name)}`}
                    title="Xem định lượng & dinh dưỡng chi tiết"
                  >
                    i
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );

  // =========================================================================
  // CHẾ ĐỘ 1: SỬA NHANH 1 NGÀY (`mode === 'single_day'`)
  // =========================================================================
  if (mode === 'single_day' && singleDayForm) {
    const dayMeta = MENU_DAYS.find((d) => d.key === singleDayForm.dayOfWeek);
    return (
      <>
        {createPortal(
          <div className="modal-backdrop" role="presentation" onMouseDown={handleBackdropMouseDown}>
            <form
              className="content-card student-form wmb-modal-shell is-single-day"
              role="dialog"
              aria-modal="true"
              aria-label="Chỉnh sửa thực đơn trong ngày"
              onSubmit={onSaveSingleDay}
            >
              <div className="wmb-header">
                <div className="wmb-header-title">
                  <p className="card-kicker">
                    {isDetachingSingleClass ? 'THỰC ĐƠN RIÊNG THEO LỚP' : 'CHỈNH SỬA THỰC ĐƠN NGÀY'}
                  </p>
                  <h2>{dayMeta?.label || singleDayForm.dayOfWeek}</h2>
                </div>
                <div className="wmb-header-actions">
                  <button
                    type="button"
                    className={`wmb-pill ${enableDinnerSlot ? 'is-active' : ''}`}
                    onClick={handleToggleDinnerSlot}
                  >
                    {enableDinnerSlot ? '✓ Có Bữa tối' : '+ Bữa tối'}
                  </button>
                  <span className="wmb-kcal-badge">
                    {liveActiveDayNutrition.calories} Kcal/ngày
                  </span>
                  <button
                    type="button"
                    className="button button-secondary modal-close-btn"
                    aria-label="Đóng"
                    disabled={submitting}
                    onClick={onClose}
                  >
                    <Icon name="close" size={18} />
                  </button>
                </div>
              </div>

              {(liveCompatibility.hardBlocks.length > 0 || liveCompatibility.cautions.length > 0) && (
                <div className={`wmb-alerts-bar ${liveCompatibility.hardBlocks.length > 0 ? 'is-danger' : ''}`}>
                  {liveCompatibility.hardBlocks.map((b, i) => (
                    <div key={`sd-hb-${i}`} style={{ fontSize: 13, color: '#991B1B', fontWeight: 700 }}>
                      Cần đổi món: {b.message}
                    </div>
                  ))}
                  {liveCompatibility.cautions.map((c, i) => (
                    <div key={`sd-ct-${i}`} style={{ fontSize: 12.5, color: '#92400E' }}>
                      Lưu ý: {c.message}
                    </div>
                  ))}
                </div>
              )}

              <div className="wmb-mobile-switcher">
                <button
                  type="button"
                  className={`wmb-pill ${mobilePane === 'board' ? 'is-active' : ''}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setMobilePane('board')}
                >
                  Các bữa trong ngày
                </button>
                <button
                  type="button"
                  className={`wmb-pill ${mobilePane === 'catalog' ? 'is-active' : ''}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setMobilePane('catalog')}
                >
                  Kho Món Ăn ({mergedDishes.length})
                </button>
              </div>

              <div className="wmb-studio-body">
                {renderCatalogSidebar()}

                <div className={`wmb-board-pane ${mobilePane !== 'board' ? 'is-hidden-mobile' : ''}`}>
                  <div className="wmb-board-scroll">
                    <div style={{ marginBottom: 12 }}>
                      <NutritionBalanceWidget
                        variant="compact"
                        nutrition={liveActiveDayNutrition}
                        mealScheduleMode={mealScheduleMode}
                        targetGroup={effectiveTargetAgeForCheck}
                      />
                    </div>
                    <div className="wmb-day-slots-list">
                      {visibleSlots.map((slot) => {
                        const cellKey = `single:${slot.key}`;
                        const ids = getSlotDishIds(singleDayForm, slot.key);
                        const isFocused = focusedSlotKey === slot.key;
                        return (
                          <div
                            key={slot.key}
                            className={`wmb-day-slot-card ${ids.length > 0 ? 'has-dishes' : ''} ${isFocused ? 'is-focused-target' : ''} ${dropOverCellKey === cellKey ? 'is-drop-over' : ''}`}
                            onClick={() => focusCell(0, slot.key, false)}
                            onDragOver={(e) => handleCellDragOver(e, cellKey)}
                            onDragLeave={() => setDropOverCellKey((cur) => (cur === cellKey ? '' : cur))}
                            onDrop={(e) => handleCellDrop(e, 0, slot.key)}
                          >
                            <div className="wmb-day-slot-head">
                              <div>
                                <strong>{slot.label}</strong>
                                <small style={{ display: 'block', fontSize: 12, color: '#475569' }}>{slot.timeHint}</small>
                              </div>
                              <button
                                type="button"
                                className="wmb-add-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  focusCell(0, slot.key, true);
                                }}
                              >
                                + Chọn món
                              </button>
                            </div>
                            {renderPlacedDishes(singleDayForm, 0, slot.key)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="wmb-footer">
                <span className="wmb-footer-status">
                  Tổng năng lượng ngày: <strong>{liveActiveDayNutrition.calories} Kcal</strong>
                </span>
                <div className="wmb-footer-actions">
                  <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="button button-approve-solid"
                    disabled={submitting || liveCompatibility.hardBlocks.length > 0}
                  >
                    <Icon name="check" size={16} />
                    {submitting ? 'Đang lưu...' : 'Lưu cập nhật ngày này'}
                  </button>
                </div>
              </div>
            </form>
          </div>,
          document.body
        )}
        <DishScientificDetailModal
          dish={detailDish}
          isOpen={Boolean(detailDish)}
          onClose={() => setDetailDish(null)}
          allDishes={mergedDishes}
          masterIngredients={ingredients}
        />
        <QuickSchoolDishModal
          isOpen={quickDishModalOpen}
          initialSlotKey={focusedSlotKey}
          platformDishes={mergedDishes}
          allergenLabels={allergenLabels}
          onCreated={handleQuickSchoolDishCreated}
          onClose={() => setQuickDishModalOpen(false)}
        />
      </>
    );
  }

  // =========================================================================
  // CHẾ ĐỘ 2: STUDIO LẬP THỰC ĐƠN CẢ TUẦN (THỨ HAI -> THỨ SÁU)
  // =========================================================================
  const isDayDone = (day) => isWeeklyDayCompleteForMode(day, mealScheduleMode, dishById);
  const completedDaysCount = (menuForm?.days || []).filter(isDayDone).length;
  const activeDayObj = menuForm?.days?.[selectedDayIdx] || menuForm?.days?.[0];

  const hasAlerts =
    Boolean(inlineSubmitError) ||
    liveCompatibility.hardBlocks.length > 0 ||
    detectedAllergyConflicts.length > 0;

  return (
    <>
      {createPortal(
        <div className="modal-backdrop" role="presentation" onMouseDown={handleBackdropMouseDown}>
          <div
            className="content-card student-form wmb-modal-shell"
            role="dialog"
            aria-modal="true"
            aria-label="Lập thực đơn tuần chung"
          >
            {/* 1. HEADER GỌN GÀNG */}
            <div className="wmb-header">
              <div className="wmb-header-title">
                <p className="card-kicker">THỰC ĐƠN BÁN TRÚ MẦM NON</p>
                <h2>Lập Thực đơn Tuần (Thứ Hai – Thứ Sáu)</h2>
              </div>
              <div className="wmb-header-actions">
                <button
                  type="button"
                  className="wmb-kcal-badge"
                  onClick={() => setActiveDrawer((cur) => (cur === 'nutrition' ? null : 'nutrition'))}
                  title="Bấm để xem biểu đồ cân đối Đạm - Béo - Tinh bột cả tuần"
                >
                  <Icon name="chart" size={15} />
                  <span>TB {liveWeekNutrition.calories} Kcal/ngày</span>
                </button>
                <button
                  type="button"
                  className="wmb-pill"
                  onClick={() => setLegalModalOpen(true)}
                >
                  <Icon name="scale" size={14} />
                  <span>Xem quy định</span>
                </button>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng cửa sổ lập thực đơn tuần"
                  disabled={submitting}
                  onClick={onClose}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>
            </div>

            {/* 2. THANH CẤU HÌNH NHANH (1 DẢI GỌN GÀNG) */}
            <div className="wmb-config-strip">
              <div className="wmb-config-group">
                <span className="wmb-config-label">Tuần:</span>
                <button
                  type="button"
                  className={`wmb-pill ${menuForm.startDate === nextMonday ? 'is-active' : ''}`}
                  onClick={() => setMenuForm((prev) => ({ ...prev, startDate: nextMonday }))}
                >
                  Tuần tới ({nextMonday.split('-').reverse().slice(0, 2).join('/')})
                </button>
                <button
                  type="button"
                  className={`wmb-pill ${menuForm.startDate === thisMonday ? 'is-active' : ''}`}
                  onClick={() => setMenuForm((prev) => ({ ...prev, startDate: thisMonday }))}
                >
                  Tuần này ({thisMonday.split('-').reverse().slice(0, 2).join('/')})
                </button>
                <DatePickerInput
                  className="wmb-date-input"
                  aria-label="Chọn ngày Thứ Hai của tuần"
                  value={menuForm.startDate}
                  onChange={(e) => {
                    if (e.target.value) {
                      setMenuForm((prev) => ({ ...prev, startDate: getMonday(e.target.value) }));
                    }
                  }}
                />
              </div>

              <div className="wmb-config-group">
                <span className="wmb-config-label">Áp dụng:</span>
                {distinctCampuses.length > 1 && (
                  <select
                    className="wmb-select"
                    aria-label="Chọn phân hiệu"
                    value={selectedCampus}
                    onChange={(e) => setSelectedCampus(e.target.value)}
                  >
                    <option value="all">Tất cả phân hiệu ({classrooms.length} lớp)</option>
                    {distinctCampuses.map((cp) => (
                      <option key={cp} value={cp}>{cp}</option>
                    ))}
                  </select>
                )}
                <select
                  className="wmb-select"
                  aria-label="Phạm vi lớp áp dụng"
                  value={applyScope}
                  onChange={(e) => setApplyScope(e.target.value)}
                >
                  <option value="school_wide">Chung Toàn trường ({campusScopedClassrooms.length} lớp)</option>
                  {nurseryClasses.length > 0 && (
                    <option value="preschool_group">Khối Mẫu giáo ({preschoolClasses.length} lớp)</option>
                  )}
                  {nurseryClasses.length > 0 && (
                    <option value="nursery_group">Khối Nhà trẻ ({nurseryClasses.length} lớp)</option>
                  )}
                  <option value="single">Tách riêng 1 lớp</option>
                </select>
                {applyScope === 'single' && (
                  <select
                    className="wmb-select"
                    aria-label="Chọn lớp áp dụng"
                    value={menuForm.classroomId}
                    onChange={(e) => onChangeClassroom?.(e.target.value)}
                  >
                    <option value="">-- Chọn lớp --</option>
                    {campusScopedClassrooms.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name} {c.campus ? `(${c.campus})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="wmb-config-group">
                <select
                  className="wmb-select"
                  aria-label="Khung bữa ăn trong ngày"
                  value={mealScheduleMode}
                  onChange={(e) => setMealScheduleMode(e.target.value)}
                >
                  {MEAL_SCHEDULE_MODE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value === 'standard_moet' ? 'Khung: Trưa + Xế (Chuẩn Bộ)' : 'Khung: Bán trú cả ngày (Có ăn sáng)'}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  className={`wmb-pill ${enableDinnerSlot ? 'is-active' : ''}`}
                  onClick={handleToggleDinnerSlot}
                  title="Bật thêm dòng Bữa tối cho lớp giữ trẻ đón muộn"
                >
                  {enableDinnerSlot ? '✓ Có Bữa tối' : '+ Bữa tối'}
                </button>

                <button
                  type="button"
                  className={`wmb-pill is-accent ${activeDrawer === 'auto' ? 'is-active' : ''}`}
                  onClick={() => setActiveDrawer((cur) => (cur === 'auto' ? null : 'auto'))}
                >
                  <Icon name="sparkles" size={14} />
                  <span>Xếp ngẫu nhiên 5 ngày</span>
                </button>

                <button
                  type="button"
                  className="wmb-pill"
                  onClick={() => setQuickDishModalOpen(true)}
                  title="Thêm nhanh món ăn riêng của trường để đưa vào thực đơn & lịch xếp ngẫu nhiên"
                >
                  <Icon name="plus" size={13} />
                  <span>Món của trường ({schoolCustomDishes.length})</span>
                </button>

                <button
                  type="button"
                  className={`wmb-pill ${activeDrawer === 'templates' ? 'is-active' : ''}`}
                  onClick={() => setActiveDrawer((cur) => (cur === 'templates' ? null : 'templates'))}
                >
                  <span>Bộ mẫu ({menuTemplates.length})</span>
                </button>

                {hasTemplateMenu && (
                  <button type="button" className="wmb-pill" onClick={onCopyTemplateMenu}>
                    <Icon name="copy" size={13} />
                    <span>Chép tuần trước</span>
                  </button>
                )}
              </div>
            </div>

            {/* NGĂN KÉO MỞ RỘNG KHI CẦN (XẾP NGẪU NHIÊN KẾT HỢP MÓN TRƯỜNG / BỘ MẪU / BIỂU ĐỒ KCAL) */}
            {activeDrawer === 'auto' && (
              <AutoScheduleDrawer
                schoolDishes={schoolCustomDishes}
                totalDishesCount={mergedDishes.length}
                dishSourceMode={autoDishSourceMode}
                setDishSourceMode={setAutoDishSourceMode}
                pinnedDishIds={pinnedSchoolDishIds}
                onTogglePinDish={handleTogglePinSchoolDish}
                onPinAllSchoolDishes={() =>
                  setPinnedSchoolDishIds(schoolCustomDishes.slice(0, 10).map((d) => String(d._id)))
                }
                onClearPinnedDishes={() => setPinnedSchoolDishIds([])}
                onOpenQuickAddDish={() => setQuickDishModalOpen(true)}
                autoInventoryMode={autoInventoryMode}
                setAutoInventoryMode={setAutoInventoryMode}
                strictStockOnly={strictStockOnly}
                setStrictStockOnly={setStrictStockOnly}
                autoAgeGroup={autoAgeGroup}
                setAutoAgeGroup={setAutoAgeGroup}
                autoDietaryRegime={autoDietaryRegime}
                setAutoDietaryRegime={setAutoDietaryRegime}
                autoRegion={autoRegion}
                setAutoRegion={setAutoRegion}
                autoSeason={autoSeason}
                setAutoSeason={setAutoSeason}
                autoAllergyPolicy={autoAllergyPolicy}
                setAutoAllergyPolicy={setAutoAllergyPolicy}
                autoGenerating={autoGenerating}
                submitting={submitting}
                autoGenError={autoGenError}
                lastAutoSummary={lastAutoSummary}
                onRunAutoGenerate={handleAutoGenerateMenu}
              />
            )}

            {activeDrawer === 'templates' && (
              <div className="wmb-drawer">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13, color: '#14532D' }}>Chọn Bộ thực đơn mẫu chuẩn:</strong>
                    {[
                      ['all', `Tất cả (${menuTemplates.length})`],
                      ['preschool', 'Mẫu giáo 3–6 tuổi'],
                      ['nursery', 'Nhà trẻ 1–3 tuổi'],
                      ['infant', 'Nhũ nhi 6–12 tháng']
                    ].map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        className={`wmb-pill ${templateAgeFilter === val ? 'is-active' : ''}`}
                        onClick={() => setTemplateAgeFilter(val)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <button type="button" className="wmb-pill" onClick={() => setActiveDrawer(null)}>
                    Thu gọn
                  </button>
                </div>
                <div className="wmb-template-grid">
                  {filteredTemplates.map((tpl) => {
                    const isSelectedTpl = String(menuForm.sourceTemplateId || '') === String(tpl._id);
                    const avg = tpl.averageNutrition || {};
                    return (
                      <button
                        key={tpl._id}
                        type="button"
                        className={`wmb-template-card ${isSelectedTpl ? 'is-selected' : ''}`}
                        onClick={() => handleApplyPlatformTemplate(tpl)}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 700, color: '#8A5300' }}>
                          <span>{TARGET_AGE_LABELS_VI[tpl.targetAgeGroup] || 'Toàn trường'}</span>
                          <span>{tpl.region && tpl.region !== 'all_regions' ? REGION_LABELS_VI[tpl.region] : 'Toàn quốc'}</span>
                        </div>
                        <strong style={{ fontSize: 13.5, color: '#0F172A' }}>{tpl.name}</strong>
                        <span style={{ fontSize: 12, color: '#15803D', fontWeight: 800 }}>
                          TB {avg.calories || 0} Kcal · Đạm {avg.protein || 0}g · Béo {avg.fat || 0}g · Bột {avg.carbs || 0}g
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeDrawer === 'nutrition' && (
              <div className="wmb-drawer" style={{ background: '#FFFDF8' }}>
                <NutritionBalanceWidget
                  nutrition={liveWeekNutrition}
                  outOfRangeDaysCount={countDaysWithNutritionDeviations(
                    menuForm?.days || [],
                    dishById,
                    applyScope,
                    mealScheduleMode
                  )}
                  mealScheduleMode={mealScheduleMode}
                  onOpenLegalReference={() => setLegalModalOpen(true)}
                  targetGroup={applyScope}
                  title="CÂN ĐỐI DINH DƯỠNG TRUNG BÌNH CẢ TUẦN ĐANG LẬP"
                />
              </div>
            )}

            {/* DẢI CẢNH BÁO TƯƠNG KỴ / KHAY DỊ ỨNG / LỖI (CHỈ HIỆN GỌN KHI CÓ) */}
            {hasAlerts && (
              <div className={`wmb-alerts-bar ${inlineSubmitError || liveCompatibility.hardBlocks.length > 0 ? 'is-danger' : ''}`}>
                {inlineSubmitError && (
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: '#B91C1C' }}>
                    {inlineSubmitError}
                  </div>
                )}
                {liveCompatibility.hardBlocks.map((b, idx) => (
                  <div key={`hb-${idx}`} style={{ fontSize: 12.8, fontWeight: 700, color: '#991B1B' }}>
                    • [{b.dayLabel}] {b.message}
                  </div>
                ))}
                {detectedAllergyConflicts.map((conf) => {
                  const subVal = substitutionsByAllergen[conf.key] || substitutionsByAllergen[substitutionKeyOf(conf.allergenCode)] || {};
                  return (
                    <div
                      key={conf.key}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 12.8 }}
                    >
                      <span>
                        <strong style={{ color: '#B45309' }}>Dị ứng {conf.allergenLabel} ({conf.students.length} trẻ):</strong>{' '}
                        Món <b>{cleanFoodLabel(conf.dish.name)}</b>
                        {conf.hasSevere && !subVal.replacementDishId && (
                          <b style={{ color: '#B91C1C' }}> · Có trẻ dị ứng nặng: bắt buộc chọn món thay thế cụ thể</b>
                        )}
                      </span>
                      <select
                        className="wmb-select"
                        value={subVal.replacementDishId || ''}
                        onChange={(e) =>
                          setSubstitutionsByAllergen((prev) => ({
                            ...prev,
                            [conf.key]: { replacementDishId: e.target.value }
                          }))
                        }
                      >
                        <option value="">-- Tự động tách khay riêng không chứa {conf.allergenLabel} --</option>
                        {conf.safeReplacementOptions.slice(0, 35).map((safeDish) => (
                          <option key={safeDish._id} value={safeDish._id}>
                            Đổi sang: {cleanFoodLabel(safeDish.name)} ({safeDish.calories || 0} Kcal)
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            )}

            {/* THANH CHUYỂN TAB TRÊN TABLET & ĐIỆN THOẠI */}
            <div className="wmb-mobile-switcher">
              <button
                type="button"
                className={`wmb-pill ${mobilePane === 'board' ? 'is-active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => setMobilePane('board')}
              >
                Bảng Thực Đơn ({completedDaysCount}/5 ngày)
              </button>
              <button
                type="button"
                className={`wmb-pill ${mobilePane === 'catalog' ? 'is-active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => setMobilePane('catalog')}
              >
                Kho Món Ăn ({mergedDishes.length})
              </button>
            </div>

            {/* 3. STUDIO 2 CỘT: KHO MÓN ĂN (TRÁI) + BẢNG LỊCH KÉO THẢ (PHẢI) */}
            <div className="wmb-studio-body">
              {renderCatalogSidebar()}

              <div className={`wmb-board-pane ${mobilePane !== 'board' ? 'is-hidden-mobile' : ''}`}>
                <div className="wmb-board-toolbar">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`wmb-pill ${boardView === 'matrix' ? 'is-active' : ''}`}
                      onClick={() => setBoardView('matrix')}
                    >
                      Bảng lưới 5 ngày (Kéo thả nhanh)
                    </button>
                    <button
                      type="button"
                      className={`wmb-pill ${boardView === 'single_day_focus' ? 'is-active' : ''}`}
                      onClick={() => setBoardView('single_day_focus')}
                    >
                      Xem chi tiết từng ngày
                    </button>
                  </div>

                  <span style={{ fontSize: 12.5, color: '#14532D', fontWeight: 700 }}>
                    {lastAutoSummary ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span>✓ {lastAutoSummary}</span>
                        <button
                          type="button"
                          className="wmb-pill is-accent"
                          disabled={autoGenerating || submitting}
                          onClick={handleAutoGenerateMenu}
                        >
                          {autoGenerating ? 'Đang đổi...' : '↻ Đổi lượt ngẫu nhiên khác'}
                        </button>
                      </span>
                    ) : (
                      'Mẹo: Bấm "+ Món của trường" để thêm món riêng rồi chạy "Xếp ngẫu nhiên 5 ngày"'
                    )}
                  </span>
                </div>

                <div className="wmb-board-scroll">
                  {boardView === 'matrix' ? (
                    <table className="wmb-matrix-table">
                      <thead>
                        <tr>
                          <th className="wmb-meal-col-head">Bữa ăn / Thứ</th>
                          {MENU_DAYS.map((d, dayIdx) => {
                            const dayObj = menuForm.days[dayIdx];
                            const done = isDayDone(dayObj);
                            const nut = dayNutritionList[dayIdx] || { calories: 0 };
                            const dateShort = addCalendarDays(menuForm.startDate, dayIdx)
                              .split('-')
                              .reverse()
                              .slice(0, 2)
                              .join('/');
                            return (
                              <th
                                key={d.key}
                                className={`wmb-day-col-head ${done ? 'is-done' : ''} ${selectedDayIdx === dayIdx ? 'is-selected-day' : ''}`}
                                onClick={() => setSelectedDayIdx(dayIdx)}
                              >
                                <div className="wmb-day-head-top">
                                  <strong>{d.label} ({dateShort})</strong>
                                  <button
                                    type="button"
                                    className="wmb-day-clear-btn"
                                    title={`Làm trống ${d.label}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void clearDayDishes(dayIdx);
                                    }}
                                  >
                                    Xóa
                                  </button>
                                </div>
                                <div className="wmb-day-head-meta">
                                  <span style={{ color: done ? '#15803D' : '#B45309' }}>
                                    {done ? '✓ Đủ bữa' : 'Chưa đủ'} · {nut.calories} Kcal
                                  </span>
                                  {done && completedDaysCount < 5 && (
                                    <button
                                      type="button"
                                      className="wmb-day-clear-btn"
                                      style={{ color: '#15803D' }}
                                      title="Sao chép thực đơn ngày này sang các ngày còn trống"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        copyDayToEmptyDays(dayIdx);
                                      }}
                                    >
                                      Chép
                                    </button>
                                  )}
                                </div>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {visibleSlots.map((slot) => {
                          const isOptional =
                            slot.isOptionalDinner ||
                            (!slot.requiredAlways &&
                              !(mealScheduleMode === 'full_boarding_breakfast' && slot.requiredInFullBoarding));
                          return (
                            <tr key={slot.key}>
                              <td className="wmb-meal-row-label">
                                <strong>{slot.label}</strong>
                                <small>{slot.timeHint}</small>
                                <small style={{ color: isOptional ? '#64748B' : '#15803D', fontWeight: 700 }}>
                                  {isOptional ? 'Tùy chọn' : 'Bắt buộc *'}
                                </small>
                              </td>
                              {MENU_DAYS.map((d, dayIdx) => {
                                const dayObj = menuForm.days[dayIdx];
                                const ids = getSlotDishIds(dayObj, slot.key);
                                const cellKey = `${dayIdx}:${slot.key}`;
                                const isFocused = selectedDayIdx === dayIdx && focusedSlotKey === slot.key;
                                return (
                                  <td
                                    key={cellKey}
                                    className={`wmb-drop-cell ${ids.length > 0 ? 'has-dishes' : ''} ${isFocused ? 'is-focused-target' : ''} ${dropOverCellKey === cellKey ? 'is-drop-over' : ''}`}
                                    onClick={() => focusCell(dayIdx, slot.key, false)}
                                    onDragOver={(e) => handleCellDragOver(e, cellKey)}
                                    onDragLeave={() => setDropOverCellKey((cur) => (cur === cellKey ? '' : cur))}
                                    onDrop={(e) => handleCellDrop(e, dayIdx, slot.key)}
                                  >
                                    {renderPlacedDishes(dayObj, dayIdx, slot.key)}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    /* CHẾ ĐỘ XEM CHI TIẾT TỪNG NGÀY (TỐI ƯU CHO MÀN HÌNH NHỎ & ĐIỆN THOẠI) */
                    <div>
                      <div className="wmb-day-tabs">
                        {MENU_DAYS.map((d, idx) => {
                          const done = isDayDone(menuForm.days[idx]);
                          const dateShort = addCalendarDays(menuForm.startDate, idx)
                            .split('-')
                            .reverse()
                            .slice(0, 2)
                            .join('/');
                          return (
                            <button
                              key={d.key}
                              type="button"
                              className={`wmb-pill ${selectedDayIdx === idx ? 'is-active' : ''}`}
                              onClick={() => setSelectedDayIdx(idx)}
                            >
                              {done ? '✓ ' : ''}{d.label} ({dateShort})
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          className="wmb-pill"
                          onClick={() => clearDayDishes(selectedDayIdx)}
                        >
                          Làm trống ngày này
                        </button>
                      </div>

                      <div className="wmb-day-slots-list">
                        {visibleSlots.map((slot) => {
                          const cellKey = `${selectedDayIdx}:${slot.key}`;
                          const ids = getSlotDishIds(activeDayObj, slot.key);
                          const isFocused = focusedSlotKey === slot.key;
                          return (
                            <div
                              key={slot.key}
                              className={`wmb-day-slot-card ${ids.length > 0 ? 'has-dishes' : ''} ${isFocused ? 'is-focused-target' : ''} ${dropOverCellKey === cellKey ? 'is-drop-over' : ''}`}
                              onClick={() => focusCell(selectedDayIdx, slot.key, false)}
                              onDragOver={(e) => handleCellDragOver(e, cellKey)}
                              onDragLeave={() => setDropOverCellKey((cur) => (cur === cellKey ? '' : cur))}
                              onDrop={(e) => handleCellDrop(e, selectedDayIdx, slot.key)}
                            >
                              <div className="wmb-day-slot-head">
                                <div>
                                  <strong>{slot.label}</strong>
                                  <small style={{ display: 'block', fontSize: 12, color: '#475569' }}>{slot.timeHint}</small>
                                </div>
                                <button
                                  type="button"
                                  className="wmb-add-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    focusCell(selectedDayIdx, slot.key, true);
                                  }}
                                >
                                  + Chọn món
                                </button>
                              </div>
                              {renderPlacedDishes(activeDayObj, selectedDayIdx, slot.key)}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 4. FOOTER CỐ ĐỊNH */}
            <div className="wmb-footer">
              <div className="wmb-footer-status">
                Hoàn thiện:{' '}
                <strong style={{ color: completedDaysCount === 5 ? '#15803D' : '#B45309' }}>
                  {completedDaysCount} / 5 ngày
                </strong>{' '}
                · Trung bình <strong style={{ color: '#15803D' }}>{liveWeekNutrition.calories} Kcal/ngày</strong>
                {menuForm.sourceTemplateName && (
                  <span style={{ marginLeft: 8, fontSize: 12.5, color: '#475569' }}>
                    ({menuForm.sourceTemplateName})
                  </span>
                )}
              </div>

              <div className="wmb-footer-actions">
                <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
                  Đóng
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => handleTriggerSubmit(false)}
                >
                  <Icon name="clipboard" size={15} />
                  {submitting ? 'Đang lưu...' : 'Lưu bản nháp'}
                </button>
                <button
                  type="button"
                  className="button button-approve-solid"
                  disabled={submitting || liveCompatibility.hardBlocks.length > 0}
                  onClick={() => handleTriggerSubmit(true)}
                >
                  <Icon name="check" size={16} />
                  {submitting ? 'Đang gửi duyệt...' : 'Lưu & Gửi trình duyệt ngay'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      <DishScientificDetailModal
        dish={detailDish}
        isOpen={Boolean(detailDish)}
        onClose={() => setDetailDish(null)}
        allDishes={mergedDishes}
        masterIngredients={ingredients}
      />

      <QuickSchoolDishModal
        isOpen={quickDishModalOpen}
        initialSlotKey={focusedSlotKey}
        platformDishes={mergedDishes}
        allergenLabels={allergenLabels}
        onCreated={handleQuickSchoolDishCreated}
        onClose={() => setQuickDishModalOpen(false)}
      />

      <NutritionLegalReferenceModal
        isOpen={legalModalOpen}
        onClose={() => setLegalModalOpen(false)}
      />
    </>
  );
}
