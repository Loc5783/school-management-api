/**
 * Hộp thoại Lập / Sửa Thực đơn Tuần Chung trực quan dành cho Trưởng bếp, Phó bếp & Ban Giám hiệu.
 * - Bố cục gọn gàng, không cuộn dài:
 *   + Bước 1 & 2: Chọn Tuần áp dụng + Phân hiệu (nếu trường nhiều cơ sở) + Phạm vi lớp + Khung Kcal pháp lý.
 *   + Bước 3: 3 chế độ khởi tạo gọn trong 1 khung (🎲 Xếp tự động thông minh · 📚 12 Bộ mẫu chuẩn · ✍️ Tự chọn thủ công).
 *   + Bước 4: Chuyển đổi 1 chạm giữa "📅 Bảng tổng quan 5 ngày (Thứ 2 – Thứ 6)" và "🍽️ Chọn & đổi món từng ngày"
 *     (ghim món đã chọn lên đầu, thu gọn danh sách 220 món có nút Xem thêm & tìm kiếm tức thì).
 * - Lưu nháp linh hoạt (kể cả khi mới lên 1–2 ngày) & kiểm tra đủ 5 ngày chuẩn xác khi Gửi trình duyệt
 *   (tự nhận diện món Bột / Cháo / Súp / Bún / Phở / Miến không bắt buộc canh phụ).
 * - Hiển thị lỗi trực tiếp ngay trong Modal (không bao giờ bị che khuất phía sau nền tối).
 */
import { confirmAction } from '../utils/confirmDialog';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import NutritionBalanceWidget from './NutritionBalanceWidget';
import DishScientificDetailModal from './DishScientificDetailModal';
import NutritionLegalReferenceModal from './NutritionLegalReferenceModal';
import { autoGenerateSchoolMenu } from '../api/nutrition';
import { cleanFoodLabel, useModalIsolation } from '../utils/nutritionHelpers';
import {
  MEAL_SCHEDULE_MODE_OPTIONS,
  REGION_LABELS_VI,
  REGION_OPTIONS_VI,
  TARGET_AGE_LABELS_VI,
  isWeeklyDayCompleteForMode,
  summarizeDayNutrition,
  summarizeWeekNutrition
} from '../utils/nutritionAnalytics';
import {
  DIETARY_REGIME_OPTIONS,
  EXTENDED_AGE_GROUP_OPTIONS,
  evaluateClientDayCompatibility
} from '../utils/nutritionScienceEngine';

const MENU_DAYS = [
  { key: 'monday', label: 'Thứ Hai', short: 'T2' },
  { key: 'tuesday', label: 'Thứ Ba', short: 'T3' },
  { key: 'wednesday', label: 'Thứ Tư', short: 'T4' },
  { key: 'thursday', label: 'Thứ Năm', short: 'T5' },
  { key: 'friday', label: 'Thứ Sáu', short: 'T6' }
];

const MEAL_SLOTS = [
  { key: 'breakfast', label: '1. Bữa sáng (07:30)', shortLabel: 'Sáng', categories: ['main_course', 'snack', 'beverage', 'side_dish'], required: true },
  { key: 'morningSnack', label: '2. Phụ sáng (09:00)', shortLabel: 'Phụ sáng', categories: ['snack', 'beverage', 'dessert'], required: true },
  { key: 'lunch.mainDishes', label: '3. Trưa — Món mặn chính', shortLabel: 'Trưa mặn', categories: ['main_course'], required: true },
  { key: 'lunch.stirFryDishes', label: '4. Trưa — Món rau / xào', shortLabel: 'Rau/xào', categories: ['stir_fry', 'side_dish'], required: false },
  { key: 'lunch.soupDishes', label: '5. Trưa — Món canh / súp', shortLabel: 'Canh/súp', categories: ['soup'], required: true },
  { key: 'lunch.desserts', label: '6. Trưa — Tráng miệng', shortLabel: 'Tráng miệng', categories: ['dessert'], required: false },
  { key: 'afternoonSnack', label: '7. Xế chiều (14:30)', shortLabel: 'Xế chiều', categories: ['snack', 'beverage', 'dessert'], required: true }
];

const INITIAL_CHIP_LIMIT = 16;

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

const countTotalSelectedDishesInWeek = (days = []) =>
  (days || []).reduce(
    (sum, day) => sum + MEAL_SLOTS.reduce((s, slot) => s + getSlotDishIds(day, slot.key).length, 0),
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
        afternoonSnack: { items: [] }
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
      afternoonSnack: { items: pickIds(found.afternoonSnack?.items) }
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
  onSubmitWeek,
  onClose,
  submitting = false
}) {
  const hasPreloadedDishes = countTotalSelectedDishesInWeek(menuForm?.days || []) > 0;

  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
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
  const [starterTab, setStarterTab] = useState(() => (hasPreloadedDishes ? 'manual' : 'auto')); // 'auto' | 'templates' | 'manual'
  const [weekViewMode, setWeekViewMode] = useState(() => (hasPreloadedDishes ? 'overview' : 'day_editor')); // 'overview' | 'day_editor'
  const [showNutritionChart, setShowNutritionChart] = useState(false);
  const [templateAgeFilter, setTemplateAgeFilter] = useState('all');
  const [expandedSlots, setExpandedSlots] = useState({});
  const [inlineSubmitError, setInlineSubmitError] = useState('');

  const [substitutionsByAllergen, setSubstitutionsByAllergen] = useState(() => {
    const init = {};
    (menuForm?.initialSubstitutions || []).forEach((s) => {
      if (s?.allergen && s?.replacementDishId) {
        init[s.allergen] = { replacementDishId: String(s.replacementDishId) };
      }
    });
    return init;
  });

  const [dishSourceFilter, setDishSourceFilter] = useState('all'); // 'all' | 'platform' | 'school'
  const [dishRegionFilter, setDishRegionFilter] = useState('all_regions');
  const [dishQuery, setDishQuery] = useState('');
  const [legalModalOpen, setLegalModalOpen] = useState(false);

  // Cấu hình Tự động Xếp Thực đơn Ngẫu nhiên Hợp lý
  const [autoInventoryMode, setAutoInventoryMode] = useState('use_inventory'); // 'use_inventory' | 'ignore_inventory'
  const [strictStockOnly, setStrictStockOnly] = useState(false);
  const [autoAgeGroup, setAutoAgeGroup] = useState('auto');
  const [autoDietaryRegime, setAutoDietaryRegime] = useState('balanced');
  const [autoRegion, setAutoRegion] = useState('all_regions');
  const [autoSeason, setAutoSeason] = useState('all_year');
  const [autoAllergyPolicy, setAutoAllergyPolicy] = useState('auto_substitute');
  const [autoGenerating, setAutoGenerating] = useState(false);
  const [autoGenSummary, setAutoGenSummary] = useState(null);
  const [autoGenError, setAutoGenError] = useState('');
  const [showShortagesPanel, setShowShortagesPanel] = useState(false);

  const [detailDish, setDetailDish] = useState(null);

  useModalIsolation(isOpen, onClose, submitting);

  const dishById = useMemo(
    () => new Map(dishes.map((d) => [String(d._id), d])),
    [dishes]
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
    return 'all';
  }, [autoAgeGroup, applyScope, classrooms, menuForm?.classroomId]);

  const liveCompatibility = useMemo(() => {
    const extractDaySlots = (dayObj = {}) => ({
      breakfast: getSlotDishIds(dayObj, 'breakfast'),
      morningSnack: getSlotDishIds(dayObj, 'morningSnack'),
      mainDishes: getSlotDishIds(dayObj, 'lunch.mainDishes'),
      stirFryDishes: getSlotDishIds(dayObj, 'lunch.stirFryDishes'),
      soupDishes: getSlotDishIds(dayObj, 'lunch.soupDishes'),
      desserts: getSlotDishIds(dayObj, 'lunch.desserts'),
      afternoonSnack: getSlotDishIds(dayObj, 'afternoonSnack')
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

  const filteredDishesBySlot = useMemo(() => {
    const q = dishQuery.trim().toLocaleLowerCase('vi-VN');
    const result = {};
    for (const slot of MEAL_SLOTS) {
      const matched = dishes.filter((dish) => {
        if (!slot.categories.includes(dish.category)) return false;
        if (dishSourceFilter === 'platform' && !dish.isSystemTemplate) return false;
        if (dishSourceFilter === 'school' && dish.isSystemTemplate) return false;
        if (dishRegionFilter !== 'all_regions' && dish.region !== dishRegionFilter && dish.region !== 'all_regions') {
          return false;
        }
        if (q && !cleanFoodLabel(dish.name).toLocaleLowerCase('vi-VN').includes(q)) return false;
        return true;
      });
      // Ưu tiên món phù hợp độ tuổi đang chọn lên đầu danh sách
      matched.sort((a, b) => {
        const aTextureScore =
          effectiveTargetAgeForCheck === 'infant' || effectiveTargetAgeForCheck === 'nursery'
            ? (a.servingTextureLevel === 'porridge_pureed' ? 2 : a.servingTextureLevel === 'soft_rice' ? 1 : 0)
            : (a.servingTextureLevel === 'regular' ? 1 : 0);
        const bTextureScore =
          effectiveTargetAgeForCheck === 'infant' || effectiveTargetAgeForCheck === 'nursery'
            ? (b.servingTextureLevel === 'porridge_pureed' ? 2 : b.servingTextureLevel === 'soft_rice' ? 1 : 0)
            : (b.servingTextureLevel === 'regular' ? 1 : 0);
        if (bTextureScore !== aTextureScore) return bTextureScore - aTextureScore;
        return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
      });
      result[slot.key] = matched;
    }
    return result;
  }, [dishes, dishSourceFilter, dishRegionFilter, dishQuery, effectiveTargetAgeForCheck]);

  const filteredTemplates = useMemo(() => {
    if (templateAgeFilter === 'all') return menuTemplates;
    return menuTemplates.filter((tpl) => tpl.targetAgeGroup === templateAgeFilter);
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

  // Phát hiện trẻ dị ứng thực phẩm & trẻ có chế độ ăn kiêng / độ thô riêng trong phạm vi lớp đã chọn
  const detectedAllergyConflicts = useMemo(() => {
    if (!isOpen || mode !== 'week') return [];
    const selectedDishIdSet = new Set();

    (menuForm?.days || []).forEach((day) => {
      MEAL_SLOTS.forEach((slot) => {
        getSlotDishIds(day, slot.key).forEach((id) => selectedDishIdSet.add(id));
      });
    });

    if (!selectedDishIdSet.size) return [];

    const byAllergen = schoolAllergies?.byAllergen || [];
    const allergenDishesMap = new Map();

    for (const id of selectedDishIdSet) {
      const dish = dishById.get(id);
      if (!dish || !Array.isArray(dish.allergens)) continue;
      for (const alCode of dish.allergens) {
        if (!allergenDishesMap.has(alCode)) allergenDishesMap.set(alCode, []);
        allergenDishesMap.get(alCode).push(dish);
      }
    }

    const conflicts = [];
    for (const [alCode, matchedDishes] of allergenDishesMap.entries()) {
      const group = byAllergen.find((g) => g.allergenCode === alCode);
      const affectedStudents = (group?.students || []).filter((st) =>
        targetClassIdSet.has(String(st.classroomId))
      );
      if (affectedStudents.length > 0) {
        conflicts.push({
          allergenCode: alCode,
          allergenLabel: group?.allergenLabel || allergenLabels[alCode] || alCode,
          dishes: matchedDishes,
          students: affectedStudents,
          safeReplacementOptions: dishes.filter(
            (d) =>
              matchedDishes.some((md) => md.category === d.category) &&
              !(d.allergens || []).includes(alCode)
          )
        });
      }
    }
    return conflicts;
  }, [isOpen, mode, dishes, dishById, menuForm?.days, targetClassIdSet, schoolAllergies, allergenLabels]);

  const scopedDietaryStudents = useMemo(() => {
    const list = schoolAllergies?.dietaryStudents || [];
    return list.filter((st) => targetClassIdSet.has(String(st.classroomId)));
  }, [schoolAllergies, targetClassIdSet]);

  if (!isOpen) return null;

  const handleBackdropMouseDown = (e) => {
    if (e.target === e.currentTarget && !submitting) {
      onClose?.();
    }
  };

  const handleApplyPlatformTemplate = async (tpl) => {
    const hasManualDishes =
      !menuForm.sourceTemplateId &&
      countTotalSelectedDishesInWeek(menuForm.days) > 0;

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
    setWeekViewMode('overview');
  };

  const toggleDishInWeekDay = (dayIdx, slotKey, dishId) => {
    setInlineSubmitError('');
    const idStr = String(dishId);
    setMenuForm((prev) => ({
      ...prev,
      days: prev.days.map((day, idx) => {
        if (idx !== dayIdx) return day;
        const currentIds = getSlotDishIds(day, slotKey);
        const nextIds = currentIds.includes(idStr)
          ? currentIds.filter((x) => x !== idStr)
          : [...currentIds, idStr];
        if (slotKey.startsWith('lunch.')) {
          const subKey = slotKey.split('.')[1];
          return {
            ...day,
            totalCalories: 0,
            totalProtein: 0,
            totalFat: 0,
            totalCarbs: 0,
            lunch: { ...day.lunch, [subKey]: nextIds.map((id) => ({ dishId: id })) }
          };
        }
        return {
          ...day,
          totalCalories: 0,
          totalProtein: 0,
          totalFat: 0,
          totalCarbs: 0,
          [slotKey]: { items: nextIds.map((id) => ({ dishId: id })) }
        };
      })
    }));
  };

  const toggleDishInSingleDay = (slotKey, dishId) => {
    const idStr = String(dishId);
    const currentIds = getSlotDishIds(singleDayForm, slotKey);
    const nextIds = currentIds.includes(idStr)
      ? currentIds.filter((x) => x !== idStr)
      : [...currentIds, idStr];
    onChangeSingleDaySlot?.(slotKey, nextIds);
  };

  const copyCurrentDayToAllEmpty = () => {
    const sourceDay = menuForm.days[selectedDayIdx];
    if (!sourceDay) return;
    setInlineSubmitError('');
    setMenuForm((prev) => ({
      ...prev,
      days: prev.days.map((day, idx) => {
        if (idx === selectedDayIdx || isWeeklyDayCompleteForMode(day, mealScheduleMode, dishById)) return day;
        return {
          ...day,
          totalCalories: 0,
          totalProtein: 0,
          totalFat: 0,
          totalCarbs: 0,
          breakfast: JSON.parse(JSON.stringify(sourceDay.breakfast || { items: [] })),
          morningSnack: JSON.parse(JSON.stringify(sourceDay.morningSnack || { items: [] })),
          lunch: JSON.parse(JSON.stringify(sourceDay.lunch || {})),
          afternoonSnack: JSON.parse(JSON.stringify(sourceDay.afternoonSnack || { items: [] }))
        };
      })
    }));
  };

  const clearCurrentDayDishes = (dayIdx) => {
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
              afternoonSnack: { items: [] }
            }
      )
    }));
  };

  const buildSubstitutionPayload = () =>
    detectedAllergyConflicts.map((conf) => {
      const chosen = substitutionsByAllergen[conf.allergenCode] || {};
      const matchedDish = dishes.find((d) => String(d._id) === String(chosen.replacementDishId));
      return {
        allergen: conf.allergenCode,
        dishName: conf.dishes.map((d) => cleanFoodLabel(d.name)).join(', '),
        replacementDishId: matchedDish?._id || null,
        replacementDishName:
          cleanFoodLabel(matchedDish?.name || chosen.customName || '') ||
          `Khay ăn riêng không chứa ${conf.allergenLabel}`
      };
    });

  const handleAutoGenerateMenu = async () => {
    try {
      setAutoGenError('');
      setInlineSubmitError('');
      setAutoGenerating(true);
      const res = await autoGenerateSchoolMenu({
        targetAgeGroup: autoAgeGroup === 'auto' ? undefined : autoAgeGroup,
        dietaryRegime: autoDietaryRegime,
        mealScheduleMode,
        region: autoRegion,
        season: autoSeason,
        inventoryMode: autoInventoryMode,
        strictStockOnly: autoInventoryMode === 'use_inventory' ? strictStockOnly : false,
        applyScope,
        classroomId: applyScope === 'single' ? menuForm?.classroomId : null,
        dishScope: dishSourceFilter,
        respectSchoolAllergies: autoAllergyPolicy
      });
      const generated = res.data?.data;
      if (generated?.days) {
        if ((generated.meta?.totalSelectedMeals || 0) === 0) {
          setAutoGenError(
            'Kho thực phẩm hiện tại chưa đủ 100% nguyên liệu cho bất kỳ món nào. Vui lòng bỏ tích "Chỉ lấy món đủ 100% kho" hoặc chuyển sang Chế độ 2.'
          );
          return;
        }
        const hydratedDays = mapTemplateDaysIntoBuilder(generated.days);
        setMenuForm((prev) => ({
          ...prev,
          sourceTemplateId: null,
          sourceTemplateName: `Tự động xếp (${generated.meta?.dietaryRegimeLabel || 'Cân đối'} · ${
            autoInventoryMode === 'use_inventory' ? 'Theo tồn kho' : 'Tối ưu dinh dưỡng'
          })`,
          days: hydratedDays
        }));

        if (Array.isArray(generated.suggestedSubstitutions) && generated.suggestedSubstitutions.length > 0) {
          const subMap = {};
          generated.suggestedSubstitutions.forEach((sub) => {
            if (sub.allergen && sub.replacementDishId) {
              subMap[sub.allergen] = { replacementDishId: String(sub.replacementDishId) };
            }
          });
          setSubstitutionsByAllergen((prev) => ({ ...prev, ...subMap }));
        }
        setAutoGenSummary(generated);
        setWeekViewMode('overview');
      }
    } catch (err) {
      setAutoGenError(err.response?.data?.message || 'Không thể tự động xếp thực đơn tuần.');
    } finally {
      setAutoGenerating(false);
    }
  };

  const handleTriggerSubmit = async (autoSubmit) => {
    setInlineSubmitError('');
    if (applyScope === 'single' && !menuForm?.classroomId) {
      setInlineSubmitError('Vui lòng chọn lớp học cần áp dụng ở mục "2. Phạm vi áp dụng".');
      return;
    }
    const totalDishes = countTotalSelectedDishesInWeek(menuForm?.days);
    if (totalDishes === 0) {
      setInlineSubmitError(
        'Thực đơn tuần chưa có món ăn nào. Bạn hãy bấm "Xếp tự động 5 ngày", chọn 1 Bộ mẫu chuẩn hoặc bấm chọn món cho ít nhất 1 ngày nhé.'
      );
      return;
    }
    if (autoSubmit) {
      const incompleteLabels = (menuForm?.days || [])
        .filter((d) => !isWeeklyDayCompleteForMode(d, mealScheduleMode, dishById))
        .map((d) => MENU_DAYS.find((m) => m.key === d.dayOfWeek)?.label || d.dayOfWeek);
      if (incompleteLabels.length > 0) {
        setInlineSubmitError(
          `Để gửi trình duyệt ngay, vui lòng hoàn thiện đủ bữa bắt buộc cho: ${incompleteLabels.join(', ')} (hoặc bấm "Lưu bản nháp" nếu bạn muốn làm tiếp sau).`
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

  const renderDishChip = (dish, active, onClick) => (
    <div
      key={dish._id}
      style={{
        display: 'inline-flex',
        alignItems: 'stretch',
        maxWidth: '100%',
        borderRadius: 999,
        border: active ? '1.5px solid #237B3D' : '1px solid #DFD1A7',
        background: active ? '#237B3D' : '#FFFDF8',
        overflow: 'hidden'
      }}
    >
      <button
        type="button"
        title={`${dish.isSystemTemplate ? '[Kho chuẩn Kindexa]' : '[Món riêng trường]'} ${dish.calories || 0} Kcal · Đạm ${dish.protein || 0}g · Béo ${dish.fat || 0}g · Tinh bột ${dish.carbs || 0}g`}
        onClick={onClick}
        style={{
          padding: '6px 9px 6px 11px',
          minWidth: 0,
          textAlign: 'left',
          border: 'none',
          background: 'transparent',
          color: active ? '#FFFFFF' : '#21365A',
          fontSize: 12.5,
          fontWeight: active ? 700 : 600,
          cursor: 'pointer'
        }}
      >
        {active ? '✓ ' : dish.isSystemTemplate ? '★ ' : ''}
        {cleanFoodLabel(dish.name)}
        <small style={{ marginLeft: 5, opacity: 0.85, fontWeight: 700 }}>
          · {dish.calories || 0} Kcal
        </small>
      </button>
      <button
        type="button"
        title={`Xem cách nấu & các món kỵ với "${cleanFoodLabel(dish.name)}"`}
        aria-label={`Chi tiết món ${cleanFoodLabel(dish.name)}`}
        onClick={() => setDetailDish(dish)}
        style={{
          padding: '0 9px 0 6px',
          border: 'none',
          borderLeft: active ? '1px solid rgba(255,255,255,0.28)' : '1px solid #E5D8B4',
          background: 'transparent',
          color: active ? '#E6F5D0' : '#1E6A34',
          fontWeight: 900,
          fontFamily: 'Georgia, serif',
          fontStyle: 'italic',
          fontSize: 12.5,
          cursor: 'pointer'
        }}
      >
        i
      </button>
    </div>
  );

  const renderSlotEditorGrid = (dayData, onToggleSlotDish) => {
    const isSearching = dishQuery.trim().length > 0;
    return (
      <div className="nt-slot-grid">
        {MEAL_SLOTS.map((slot) => {
          const selectedIds = getSlotDishIds(dayData, slot.key);
          const baseOptions = filteredDishesBySlot[slot.key] || [];
          const selectedDishes = selectedIds.map((id) => dishById.get(id)).filter(Boolean);
          const unselectedOptions = baseOptions.filter((d) => !selectedIds.includes(String(d._id)));
          const isSlotExpanded = Boolean(expandedSlots[slot.key]) || isSearching;
          const visibleUnselected = isSlotExpanded
            ? unselectedOptions
            : unselectedOptions.slice(0, INITIAL_CHIP_LIMIT);
          const hiddenCount = Math.max(0, unselectedOptions.length - visibleUnselected.length);

          return (
            <div key={slot.key} className="nt-slot-box">
              <div className="nt-slot-head">
                <strong>{slot.label}</strong>
                <span style={{ color: selectedIds.length > 0 ? '#1E6A34' : undefined, fontWeight: 700 }}>
                  {selectedIds.length > 0
                    ? `✓ Đã chọn ${selectedIds.length} món`
                    : mealScheduleMode === 'standard_moet' && ['breakfast', 'morningSnack'].includes(slot.key)
                      ? 'Không bắt buộc (Ăn sáng tại nhà)'
                      : slot.required
                        ? 'Bắt buộc *'
                        : 'Tùy chọn'}
                </span>
              </div>

              {selectedDishes.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 6,
                    paddingBottom: 8,
                    marginBottom: 8,
                    borderBottom: '1px dashed #E5D8B4'
                  }}
                >
                  {selectedDishes.map((dish) =>
                    renderDishChip(dish, true, () => onToggleSlotDish(slot.key, dish._id))
                  )}
                </div>
              )}

              <div className="nt-chip-list">
                {visibleUnselected.map((dish) =>
                  renderDishChip(dish, false, () => onToggleSlotDish(slot.key, dish._id))
                )}
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpandedSlots((prev) => ({ ...prev, [slot.key]: true }))}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 999,
                      border: '1px dashed #237B3D',
                      background: '#F4FBE8',
                      color: '#1E6A34',
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    + Xem thêm {hiddenCount} món khác...
                  </button>
                )}
                {Boolean(expandedSlots[slot.key]) && !isSearching && unselectedOptions.length > INITIAL_CHIP_LIMIT && (
                  <button
                    type="button"
                    onClick={() => setExpandedSlots((prev) => ({ ...prev, [slot.key]: false }))}
                    style={{
                      padding: '5px 11px',
                      borderRadius: 999,
                      border: '1px solid #D8CA9E',
                      background: '#FAF3DF',
                      color: '#64748B',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Thu gọn bớt
                  </button>
                )}
                {!selectedDishes.length && !visibleUnselected.length && (
                  <small>Không có món phù hợp trong bộ lọc đang chọn.</small>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderDishFilterToolbar = (extraActions = null) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {[
          ['all', `Tất cả (${dishes.length})`],
          ['platform', 'Kho chuẩn Quốc gia'],
          ['school', 'Món riêng trường']
        ].map(([srcKey, srcLabel]) => (
          <button
            key={srcKey}
            type="button"
            className={`finance-filter-pill ${dishSourceFilter === srcKey ? 'is-active' : ''}`}
            onClick={() => setDishSourceFilter(srcKey)}
          >
            {srcLabel}
          </button>
        ))}
        <select
          aria-label="Lọc món ăn theo vùng miền"
          value={dishRegionFilter}
          onChange={(e) => setDishRegionFilter(e.target.value)}
          style={{
            minHeight: 34,
            padding: '4px 26px 4px 10px',
            borderRadius: 999,
            border: '1px solid #D8CA9E',
            background: '#FFFDF9',
            color: '#21365A',
            fontSize: 12.2,
            fontWeight: 700
          }}
        >
          {REGION_OPTIONS_VI.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
        <input
          type="search"
          value={dishQuery}
          onChange={(e) => setDishQuery(e.target.value)}
          placeholder="Gõ tên món để tìm nhanh trong kho..."
          style={{
            minHeight: 34,
            padding: '5px 12px',
            borderRadius: 999,
            border: '1.5px solid #237B3D',
            background: '#FFFFFF',
            color: '#21365A',
            fontSize: 12.5,
            minWidth: 240
          }}
        />
      </div>
      {extraActions}
    </div>
  );

  // Chế độ sửa nhanh 1 ngày
  if (mode === 'single_day' && singleDayForm) {
    const dayMeta = MENU_DAYS.find((d) => d.key === singleDayForm.dayOfWeek);
    return (
      <>
        {createPortal(
          <div className="modal-backdrop" role="presentation" onMouseDown={handleBackdropMouseDown}>
            <form
              className="content-card student-form nt-builder-modal"
              style={{
                maxHeight: 'min(92dvh, 880px)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                padding: 0
              }}
              role="dialog"
              aria-modal="true"
              aria-label="Chỉnh sửa thực đơn trong ngày"
              onSubmit={onSaveSingleDay}
            >
              <div
                className="card-heading"
                style={{
                  padding: '16px 24px 13px',
                  margin: 0,
                  borderBottom: '1px solid #E5D8B4',
                  background: '#FFFDF8',
                  flexShrink: 0
                }}
              >
                <div>
                  <p className="card-kicker">
                    {isDetachingSingleClass
                      ? 'CHỈNH SỬA MÓN ĂN TRONG NGÀY (TÁCH RIÊNG CHO LỚP ĐANG CHỌN)'
                      : 'CHỈNH SỬA MÓN ĂN TRONG NGÀY (ĐỒNG BỘ THỰC ĐƠN CHUNG)'}
                  </p>
                  <h2>{dayMeta?.label || singleDayForm.dayOfWeek} — Bấm chọn hoặc đổi món phục vụ</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng cửa sổ chỉnh sửa ngày"
                  disabled={submitting}
                  onClick={onClose}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '14px 24px' }}>
                <div style={{ marginBottom: 12 }}>
                  <NutritionBalanceWidget
                    variant="compact"
                    nutrition={liveActiveDayNutrition}
                    mealScheduleMode={mealScheduleMode}
                    targetGroup={effectiveTargetAgeForCheck}
                  />
                </div>

                {(liveCompatibility.hardBlocks.length > 0 || liveCompatibility.cautions.length > 0) && (
                  <div
                    style={{
                      marginBottom: 12,
                      padding: '10px 14px',
                      borderRadius: 12,
                      background: liveCompatibility.hardBlocks.length > 0 ? '#FEF2F2' : '#FFFBEB',
                      border: `1.5px solid ${liveCompatibility.hardBlocks.length > 0 ? '#FCA5A5' : '#FCD34D'}`
                    }}
                  >
                    <strong style={{ fontSize: 12.5, color: liveCompatibility.hardBlocks.length > 0 ? '#991B1B' : '#92400E' }}>
                      {liveCompatibility.hardBlocks.length > 0
                        ? 'Phát hiện món ăn kỵ nhau / sai độ tuổi cần đổi:'
                        : 'Lưu ý kết hợp thực phẩm & hấp thu vi chất:'}
                    </strong>
                    {liveCompatibility.hardBlocks.map((b, i) => (
                      <div key={`sd-hb-${i}`} style={{ fontSize: 12.2, color: '#991B1B', marginTop: 3, fontWeight: 600 }}>• {b.message}</div>
                    ))}
                    {liveCompatibility.cautions.map((c, i) => (
                      <div key={`sd-ct-${i}`} style={{ fontSize: 12, color: '#92400E', marginTop: 3 }}>• {c.message}</div>
                    ))}
                  </div>
                )}

                {renderDishFilterToolbar()}
                {renderSlotEditorGrid(singleDayForm, toggleDishInSingleDay)}
              </div>

              <div
                className="nt-builder-footer"
                style={{
                  padding: '13px 24px',
                  margin: 0,
                  borderTop: '1px solid #E5D8B4',
                  background: '#FAF3DF',
                  flexShrink: 0
                }}
              >
                <span className="nt-builder-progress">
                  Tổng năng lượng ngày: <strong>{liveActiveDayNutrition.calories} Kcal</strong>
                </span>
                <div className="classroom-actions">
                  <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="button button-approve-solid"
                    disabled={submitting || liveCompatibility.hardBlocks.length > 0}
                  >
                    <Icon name="check" size={16} />
                    {submitting ? 'Đang đồng bộ...' : 'Lưu cập nhật ngày này'}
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
          allDishes={dishes}
          masterIngredients={ingredients}
        />
      </>
    );
  }

  // Chế độ Lập / Sửa Thực đơn Tuần Chung (Thứ 2 -> Thứ 6)
  const activeDay = menuForm.days[selectedDayIdx] || menuForm.days[0];
  const isDayDone = (day) => isWeeklyDayCompleteForMode(day, mealScheduleMode, dishById);
  const completedDaysCount = menuForm.days.filter(isDayDone).length;
  const formatSlotSummary = (day, slotKey) => {
    const names = getSlotDishIds(day, slotKey)
      .map((id) => cleanFoodLabel(dishById.get(id)?.name || ''))
      .filter(Boolean);
    return names.length > 0 ? names.join(', ') : '—';
  };

  return (
    <>
      {createPortal(
        <div className="modal-backdrop" role="presentation" onMouseDown={handleBackdropMouseDown}>
          <div
            className="content-card student-form nt-builder-modal"
            style={{
              maxHeight: 'min(93dvh, 910px)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              padding: 0
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Lập thực đơn tuần chung"
          >
            {/* HEADER CỐ ĐỊNH */}
            <div
              className="card-heading"
              style={{
                padding: '15px 24px 12px',
                margin: 0,
                borderBottom: '1px solid #E5D8B4',
                background: '#FFFDF8',
                flexShrink: 0
              }}
            >
              <div>
                <p className="card-kicker">VBHN 01/VBHN-BGDĐT · BẢNG TPTP BỘ Y TẾ 2017 · QĐ 1246/QĐ-BYT</p>
                <h2 style={{ margin: '2px 0 0', fontSize: 19 }}>
                  Lập Thực đơn Tuần (Thứ Hai – Thứ Sáu) &amp; Trình Ban Giám hiệu Duyệt
                </h2>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setShowNutritionChart((v) => !v)}
                  style={{ fontSize: 12.2, fontWeight: 700 }}
                >
                  <Icon name="chart" size={14} />
                  {showNutritionChart ? 'Ẩn biểu đồ P-L-G' : `Biểu đồ Kcal (${liveWeekNutrition.calories} Kcal/ngày)`}
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setLegalModalOpen(true)}
                  style={{ borderColor: '#237B3D', color: '#1E6A34', fontWeight: 700, fontSize: 12.2 }}
                >
                  <Icon name="scale" size={14} /> Căn cứ Pháp lý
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

            {/* BODY CUỘN MƯỢT */}
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '14px 24px' }}>
              {/* BƯỚC 1 & 2: TUẦN ÁP DỤNG, PHÂN HIỆU, PHẠM VI LỚP & KHUNG ĐỊNH MỨC */}
              <div
                style={{
                  background: '#FAF6E8',
                  border: '1px solid #DFD1A7',
                  borderRadius: 12,
                  padding: '11px 14px',
                  marginBottom: 12,
                  display: 'grid',
                  gap: 10
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  {/* 1. Tuần */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 12.5, color: '#21365A', marginRight: 2 }}>1. Tuần:</strong>
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuForm.startDate === nextMonday ? 'is-active' : ''}`}
                      onClick={() => setMenuForm((prev) => ({ ...prev, startDate: nextMonday }))}
                    >
                      ★ Tuần tới ({nextMonday.split('-').reverse().slice(0, 2).join('/')})
                    </button>
                    <button
                      type="button"
                      className={`finance-filter-pill ${menuForm.startDate === thisMonday ? 'is-active' : ''}`}
                      onClick={() => setMenuForm((prev) => ({ ...prev, startDate: thisMonday }))}
                    >
                      Tuần này ({thisMonday.split('-').reverse().slice(0, 2).join('/')})
                    </button>
                    <input
                      type="date"
                      aria-label="Ngày Thứ Hai bắt đầu tuần"
                      value={menuForm.startDate}
                      onChange={(e) => {
                        if (e.target.value) {
                          setMenuForm((prev) => ({ ...prev, startDate: getMonday(e.target.value) }));
                        }
                      }}
                      style={{ minHeight: 33, padding: '4px 9px', borderRadius: 8, border: '1px solid #D8CA9E', background: '#FFFDF9', fontSize: 12.2 }}
                    />
                  </div>

                  {/* Khung pháp lý */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 12.3, color: '#21365A' }}>Khung bữa:</strong>
                    {MEAL_SCHEDULE_MODE_OPTIONS.map((opt) => {
                      const active = mealScheduleMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setMealScheduleMode(opt.value)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: 999,
                            fontSize: 11.8,
                            fontWeight: 700,
                            border: active ? '1.5px solid #237B3D' : '1px solid #D8CA9E',
                            background: active ? '#237B3D' : '#FFFDF9',
                            color: active ? '#FFFFFF' : '#21365A',
                            cursor: 'pointer'
                          }}
                        >
                          {active ? '✓ ' : ''}{opt.value === 'standard_moet' ? 'Chuẩn Bộ GD&ĐT (Trưa + Xế)' : 'Bán trú cả ngày (Có ăn sáng)'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Phân hiệu (nếu >= 2 phân hiệu) + Phạm vi lớp */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingTop: 8, borderTop: '1px dashed #DFD1A7' }}>
                  <strong style={{ fontSize: 12.5, color: '#21365A' }}>2. Áp dụng cho:</strong>
                  {distinctCampuses.length > 1 && (
                    <select
                      aria-label="Chọn phân hiệu áp dụng thực đơn"
                      value={selectedCampus}
                      onChange={(e) => setSelectedCampus(e.target.value)}
                      style={{
                        minHeight: 33,
                        padding: '4px 26px 4px 10px',
                        borderRadius: 999,
                        border: '1.5px solid #237B3D',
                        background: '#FFFDF9',
                        color: '#1E6A34',
                        fontWeight: 800,
                        fontSize: 12.2
                      }}
                    >
                      <option value="all">Tất cả phân hiệu ({classrooms.length} lớp)</option>
                      {distinctCampuses.map((cp) => (
                        <option key={cp} value={cp}>
                          {cp}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    className={`finance-filter-pill ${applyScope === 'school_wide' ? 'is-active' : ''}`}
                    onClick={() => setApplyScope('school_wide')}
                  >
                    ★ Chung {selectedCampus !== 'all' ? selectedCampus : 'Toàn trường'} ({campusScopedClassrooms.length} lớp)
                  </button>
                  {nurseryClasses.length > 0 && (
                    <>
                      <button
                        type="button"
                        className={`finance-filter-pill ${applyScope === 'preschool_group' ? 'is-active' : ''}`}
                        onClick={() => setApplyScope('preschool_group')}
                      >
                        Khối Mẫu giáo ({preschoolClasses.length} lớp)
                      </button>
                      <button
                        type="button"
                        className={`finance-filter-pill ${applyScope === 'nursery_group' ? 'is-active' : ''}`}
                        onClick={() => setApplyScope('nursery_group')}
                      >
                        Khối Nhà trẻ ({nurseryClasses.length} lớp)
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={`finance-filter-pill ${applyScope === 'single' ? 'is-active' : ''}`}
                    onClick={() => setApplyScope('single')}
                  >
                    Tách riêng 1 lớp
                  </button>
                  {applyScope === 'single' && (
                    <select
                      aria-label="Chọn lớp lập thực đơn riêng"
                      value={menuForm.classroomId}
                      onChange={(e) => onChangeClassroom?.(e.target.value)}
                      style={{ minHeight: 33, padding: '4px 26px 4px 10px', borderRadius: 8, border: '1px solid #D8CA9E', background: '#FFFDF9', fontSize: 12.3 }}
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
              </div>

              {/* BƯỚC 3: 3 PHƯƠNG THỨC LÊN THỰC ĐƠN NHANH (CHỈ MỞ 1 TAB GỌN GÀNG) */}
              <div
                style={{
                  border: '1.5px solid #C5DCAB',
                  borderRadius: 13,
                  background: '#F9FDF4',
                  marginBottom: 12,
                  overflow: 'hidden'
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                    padding: '8px 12px',
                    background: '#EEF8E1',
                    borderBottom: starterTab !== 'manual' ? '1px solid #D4E6BE' : 'none'
                  }}
                >
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <strong style={{ fontSize: 12.5, color: '#1E6A34', marginRight: 4 }}>3. Cách lên thực đơn:</strong>
                    {[
                      ['auto', 'Xếp tự động thông minh (1 chạm)'],
                      ['templates', `Chọn Bộ mẫu chuẩn (${menuTemplates.length})`],
                      ['manual', 'Tự chọn món / Thu gọn']
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStarterTab(key)}
                        style={{
                          padding: '5px 11px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                          border: starterTab === key ? '1.5px solid #237B3D' : '1px solid #C5D9A9',
                          background: starterTab === key ? '#237B3D' : '#FFFFFF',
                          color: starterTab === key ? '#FFFFFF' : '#1E6A34',
                          cursor: 'pointer'
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {menuForm.sourceTemplateName && (
                    <span style={{ fontSize: 11.8, fontWeight: 700, color: '#1E6A34' }}>
                      ✓ Đang áp dụng: {menuForm.sourceTemplateName}
                    </span>
                  )}
                </div>

                {starterTab === 'auto' && (
                  <div style={{ padding: '12px 14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                      <span style={{ fontSize: 12.2, color: '#334155' }}>
                        Tự động xoay vòng nhóm Đạm 5 ngày, không lặp món chính, chặn 100% cặp thực phẩm kỵ nhau:
                      </span>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setAutoInventoryMode('use_inventory')}
                          className={`finance-filter-pill ${autoInventoryMode === 'use_inventory' ? 'is-active' : ''}`}
                        >
                          Ưu tiên theo Tồn kho (FEFO)
                        </button>
                        <button
                          type="button"
                          onClick={() => setAutoInventoryMode('ignore_inventory')}
                          className={`finance-filter-pill ${autoInventoryMode === 'ignore_inventory' ? 'is-active' : ''}`}
                        >
                          Không phụ thuộc Kho (Tối ưu Dinh dưỡng)
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, alignItems: 'end' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: 11.3, fontWeight: 700, color: '#21365A', marginBottom: 3 }}>Độ tuổi</label>
                        <select
                          value={autoAgeGroup}
                          onChange={(e) => setAutoAgeGroup(e.target.value)}
                          style={{ width: '100%', minHeight: 35, padding: '5px 8px', borderRadius: 8, border: '1px solid #C9D8B6', background: '#FFFDF9', fontSize: 12.2 }}
                        >
                          <option value="auto">Theo khối lớp chọn</option>
                          {EXTENDED_AGE_GROUP_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: 11.3, fontWeight: 700, color: '#21365A', marginBottom: 3 }}>Chế độ dinh dưỡng</label>
                        <select
                          value={autoDietaryRegime}
                          onChange={(e) => setAutoDietaryRegime(e.target.value)}
                          style={{ width: '100%', minHeight: 35, padding: '5px 8px', borderRadius: 8, border: '1px solid #C9D8B6', background: '#FFFDF9', fontSize: 12.2 }}
                        >
                          {DIETARY_REGIME_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: 11.3, fontWeight: 700, color: '#21365A', marginBottom: 3 }}>Vùng miền</label>
                        <select
                          value={autoRegion}
                          onChange={(e) => setAutoRegion(e.target.value)}
                          style={{ width: '100%', minHeight: 35, padding: '5px 8px', borderRadius: 8, border: '1px solid #C9D8B6', background: '#FFFDF9', fontSize: 12.2 }}
                        >
                          {REGION_OPTIONS_VI.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: 11.3, fontWeight: 700, color: '#21365A', marginBottom: 3 }}>Mùa &amp; Dị ứng</label>
                        <div style={{ display: 'flex', gap: 5 }}>
                          <select
                            value={autoSeason}
                            onChange={(e) => setAutoSeason(e.target.value)}
                            style={{ flex: 1, minWidth: 0, minHeight: 35, padding: '5px 6px', borderRadius: 8, border: '1px solid #C9D8B6', background: '#FFFDF9', fontSize: 12 }}
                          >
                            <option value="all_year">Quanh năm</option>
                            <option value="spring_summer">Xuân–Hè</option>
                            <option value="autumn_winter">Thu–Đông</option>
                          </select>
                          <select
                            value={autoAllergyPolicy}
                            onChange={(e) => setAutoAllergyPolicy(e.target.value)}
                            style={{ flex: 1, minWidth: 0, minHeight: 35, padding: '5px 6px', borderRadius: 8, border: '1px solid #C9D8B6', background: '#FFFDF9', fontSize: 12 }}
                          >
                            <option value="auto_substitute">Khay riêng</option>
                            <option value="exclude_completely">Né dị ứng</option>
                          </select>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {autoInventoryMode === 'use_inventory' && (
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.3, fontWeight: 700, color: '#1E6A34', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={strictStockOnly}
                              onChange={(e) => setStrictStockOnly(e.target.checked)}
                            />
                            Chỉ món đủ 100% kho
                          </label>
                        )}
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={autoGenerating || submitting || !dishes.length}
                          onClick={handleAutoGenerateMenu}
                          style={{ width: '100%', justifyContent: 'center', minHeight: 35 }}
                        >
                          <Icon name="sparkles" size={14} />
                          {autoGenerating ? 'Đang xếp 5 ngày...' : 'Xếp tự động 5 ngày'}
                        </button>
                      </div>
                    </div>

                    {autoGenError && (
                      <div className="form-error" style={{ marginTop: 8, marginBottom: 0 }}>{autoGenError}</div>
                    )}

                    {autoGenSummary && (
                      <div style={{ marginTop: 8, padding: '8px 11px', borderRadius: 9, background: '#FFFFFF', border: '1px solid #CBE5AE', fontSize: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span>
                            ✓ Đã xếp chuẩn <strong>{autoGenSummary.meta?.ageLabel}</strong> ·{' '}
                            <strong>{autoGenSummary.meta?.dietaryRegimeLabel}</strong> · TB{' '}
                            <strong style={{ color: '#1E6A34' }}>{autoGenSummary.averageNutrition?.calories || 0} Kcal/ngày</strong>
                          </span>
                          {autoGenSummary.shoppingShortages?.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowShortagesPanel((v) => !v)}
                              style={{ padding: '3px 9px', borderRadius: 999, border: '1px solid #D8CA9E', background: '#FAF3DF', color: '#8A5300', fontWeight: 700, fontSize: 11.3, cursor: 'pointer' }}
                            >
                              {showShortagesPanel ? 'Ẩn dự trù mua thêm' : `${autoGenSummary.shoppingShortages.length} nguyên liệu cần mua thêm`}
                            </button>
                          )}
                        </div>
                        {showShortagesPanel && autoGenSummary.shoppingShortages?.length > 0 && (
                          <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px dashed #DFD1A7', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {autoGenSummary.shoppingShortages.map((sh, idx) => (
                              <span key={idx} style={{ padding: '2px 8px', borderRadius: 7, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', fontSize: 11.3 }}>
                                {sh.ingredientName}: mua thêm <strong>{sh.shortageToBuyDisplay} {sh.displayUnit}</strong>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {starterTab === 'templates' && (
                  <div style={{ padding: '12px 14px' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8, alignItems: 'center' }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>Lọc theo độ tuổi:</span>
                      {[
                        ['all', `Tất cả (${menuTemplates.length})`],
                        ['preschool', 'Mẫu giáo 3–6 tuổi'],
                        ['nursery', 'Nhà trẻ 1–3 tuổi'],
                        ['infant', 'Nhũ nhi 6–12 tháng']
                      ].map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          className={`finance-filter-pill ${templateAgeFilter === val ? 'is-active' : ''}`}
                          onClick={() => setTemplateAgeFilter(val)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8, maxHeight: 220, overflowY: 'auto', paddingRight: 4 }}>
                      {filteredTemplates.map((tpl) => {
                        const isSelectedTpl = String(menuForm.sourceTemplateId || '') === String(tpl._id);
                        const avg = tpl.averageNutrition || {};
                        return (
                          <button
                            key={tpl._id}
                            type="button"
                            onClick={() => handleApplyPlatformTemplate(tpl)}
                            style={{
                              textAlign: 'left',
                              padding: '9px 11px',
                              borderRadius: 10,
                              border: isSelectedTpl ? '2px solid #237B3D' : '1px solid #DFD1A7',
                              background: isSelectedTpl ? '#EBF7DA' : '#FFFDF9',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 3
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4, fontSize: 10.5, fontWeight: 700, color: '#8A5300' }}>
                              <span>{TARGET_AGE_LABELS_VI[tpl.targetAgeGroup] || 'Toàn trường'}</span>
                              <span>
                                {tpl.mealScheduleMode === 'standard_moet' ? 'Chuẩn Bộ GD&ĐT' : 'Bán trú cả ngày'}
                                {tpl.region && tpl.region !== 'all_regions' ? ` · ${REGION_LABELS_VI[tpl.region]}` : ''}
                              </span>
                            </div>
                            <strong style={{ fontSize: 12.6, color: '#21365A', lineHeight: 1.3 }}>
                              {isSelectedTpl ? '✓ ' : '★ '}{tpl.name}
                            </strong>
                            <span style={{ fontSize: 11.2, color: '#1E6A34', fontWeight: 700 }}>
                              TB {avg.calories || 0} Kcal · P {avg.protein || 0}g · L {avg.fat || 0}g · G {avg.carbs || 0}g
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* BIỂU ĐỒ KCAL & P-L-G THU GỌN / MỞ RỘNG LINH HOẠT */}
              {showNutritionChart && (
                <div style={{ marginBottom: 12 }}>
                  <NutritionBalanceWidget
                    nutrition={liveWeekNutrition}
                    mealScheduleMode={mealScheduleMode}
                    onOpenLegalReference={() => setLegalModalOpen(true)}
                    targetGroup={applyScope}
                    title="CÂN ĐỐI DINH DƯỠNG TRUNG BÌNH CẢ TUẦN ĐANG LẬP"
                  />
                </div>
              )}

              {/* CẢNH BÁO TƯƠNG KỴ THỰC PHẨM */}
              {(liveCompatibility.hardBlocks.length > 0 || liveCompatibility.cautions.length > 0) && (
                <div
                  style={{
                    marginBottom: 12,
                    padding: '10px 14px',
                    borderRadius: 11,
                    background: liveCompatibility.hardBlocks.length > 0 ? '#FEF2F2' : '#FFFBEB',
                    border: `1.5px solid ${liveCompatibility.hardBlocks.length > 0 ? '#FCA5A5' : '#FCD34D'}`,
                    display: 'grid',
                    gap: 3
                  }}
                >
                  <strong style={{ fontSize: 12.5, color: liveCompatibility.hardBlocks.length > 0 ? '#991B1B' : '#92400E' }}>
                    {liveCompatibility.hardBlocks.length > 0
                      ? `Phát hiện ${liveCompatibility.hardBlocks.length} xung đột kỵ thực phẩm / sai độ tuổi bắt buộc đổi món:`
                      : `Gợi ý tối ưu tiêu hóa & hấp thu vi chất (${liveCompatibility.cautions.length} lưu ý):`}
                  </strong>
                  {liveCompatibility.hardBlocks.map((b, idx) => (
                    <div key={`wk-hb-${idx}`} style={{ fontSize: 12, color: '#991B1B', fontWeight: 600 }}>
                      • <strong>[{b.dayLabel}]</strong> {b.message}
                    </div>
                  ))}
                  {liveCompatibility.cautions.slice(0, 3).map((c, idx) => (
                    <div key={`wk-ct-${idx}`} style={{ fontSize: 11.8, color: '#92400E' }}>
                      • <strong>[{c.dayLabel}]</strong> {c.message}
                    </div>
                  ))}
                </div>
              )}

              {/* KHUNG TRẺ DỊ ỨNG & CHẾ ĐỘ ĂN KIÊNG RIÊNG */}
              {(detectedAllergyConflicts.length > 0 || scopedDietaryStudents.length > 0) && (
                <div className="nt-allergy-tray-panel" style={{ marginBottom: 12 }}>
                  <div className="nt-allergy-tray-head">
                    <strong>
                      Lưu ý Khay ăn riêng cho Học sinh Đặc biệt trong phạm vi đã chọn (Thực đơn chung toàn trường vẫn giữ nguyên):
                    </strong>
                  </div>
                  <div style={{ display: 'grid', gap: 8 }}>
                    {detectedAllergyConflicts.map((conf) => {
                      const subVal = substitutionsByAllergen[conf.allergenCode] || {};
                      const studentSummary = conf.students.map((s) => `${s.studentName} (${s.className})`).join(', ');
                      return (
                        <div
                          key={conf.allergenCode}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                            gap: 10,
                            alignItems: 'center',
                            padding: '8px 12px',
                            borderRadius: 9,
                            background: '#FFFDF7',
                            border: '1px solid #fcd34d'
                          }}
                        >
                          <div style={{ fontSize: 12.5, lineHeight: 1.45 }}>
                            <div>
                              <strong style={{ color: '#b91c1c' }}>Dị ứng {conf.allergenLabel}:</strong>{' '}
                              <b>{conf.dishes.map((d) => cleanFoodLabel(d.name)).join(', ')}</b>
                            </div>
                            <div style={{ color: '#334155' }}>
                              Trẻ cần khay riêng ({conf.students.length}): <strong>{studentSummary}</strong>
                            </div>
                          </div>
                          <select
                            value={subVal.replacementDishId || ''}
                            onChange={(e) =>
                              setSubstitutionsByAllergen((prev) => ({
                                ...prev,
                                [conf.allergenCode]: {
                                  ...prev[conf.allergenCode],
                                  replacementDishId: e.target.value
                                }
                              }))
                            }
                            style={{ minHeight: 36, padding: '5px 10px', borderRadius: 8, border: '1.5px solid #237B3D', background: '#FFFDF9', fontSize: 12.2 }}
                          >
                            <option value="">-- Tự động bố trí Khay riêng không chứa {conf.allergenLabel} --</option>
                            {conf.safeReplacementOptions.slice(0, 40).map((safeDish) => (
                              <option key={safeDish._id} value={safeDish._id}>
                                Khay riêng: {cleanFoodLabel(safeDish.name)} ({safeDish.calories || 0} Kcal)
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}

                    {scopedDietaryStudents.length > 0 && (
                      <div style={{ padding: '7px 12px', borderRadius: 9, background: '#F8FAFC', border: '1px solid #CBD5E1', fontSize: 12.2, color: '#334155' }}>
                        <strong>Chế độ ăn kiêng / Độ mềm riêng ({scopedDietaryStudents.length} trẻ — hệ thống tự gắn hướng dẫn xuống Bếp &amp; Lớp):</strong>{' '}
                        {scopedDietaryStudents
                          .slice(0, 8)
                          .map((st) => `${st.studentName} (${st.className}: ${[...(st.dietaryRestrictions || []).map((r) => r.label), st.foodTexture !== 'regular' ? st.foodTextureLabel : ''].filter(Boolean).join(', ')})`)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* BƯỚC 4: THANH CHUYỂN ĐỔI XEM BẢNG 5 NGÀY <-> CHỌN MÓN TỪNG NGÀY */}
              {dishes.length === 0 ? (
                <div className="finance-empty-box">
                  <strong>Danh mục món ăn đang trống</strong>
                  <p>Vui lòng sang mục &ldquo;Danh mục Món ăn&rdquo; để thêm món ăn trước khi ghép thực đơn tuần.</p>
                </div>
              ) : (
                <>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      flexWrap: 'wrap',
                      marginBottom: 10
                    }}
                  >
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <strong style={{ fontSize: 13, color: '#21365A' }}>4. Chi tiết Thực đơn Thứ Hai – Thứ Sáu:</strong>
                      <button
                        type="button"
                        className={`finance-filter-pill ${weekViewMode === 'overview' ? 'is-active' : ''}`}
                        onClick={() => setWeekViewMode('overview')}
                      >
                        Xem bảng tổng quan 5 ngày
                      </button>
                      <button
                        type="button"
                        className={`finance-filter-pill ${weekViewMode === 'day_editor' ? 'is-active' : ''}`}
                        onClick={() => setWeekViewMode('day_editor')}
                      >
                        Chọn &amp; đổi món từng ngày
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {hasTemplateMenu && (
                        <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={onCopyTemplateMenu}>
                          <Icon name="copy" size={13} /> Sao chép từ tuần gần nhất
                        </button>
                      )}
                      {weekViewMode === 'day_editor' && isDayDone(activeDay) && completedDaysCount < 5 && (
                        <button type="button" className="button button-secondary" style={{ fontSize: 12 }} onClick={copyCurrentDayToAllEmpty}>
                          Sao chép sang ngày trống
                        </button>
                      )}
                      {weekViewMode === 'day_editor' && (
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ fontSize: 12 }}
                          onClick={() => clearCurrentDayDishes(selectedDayIdx)}
                        >
                          Làm trống ngày này
                        </button>
                      )}
                    </div>
                  </div>

                  {weekViewMode === 'overview' ? (
                    /* CHẾ ĐỘ XEM BẢNG TỔNG QUAN CẢ 5 NGÀY TRỰC QUAN */
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
                        gap: 10
                      }}
                    >
                      {MENU_DAYS.map((d, idx) => {
                        const dayObj = menuForm.days[idx];
                        const done = isDayDone(dayObj);
                        const dayNut = dayNutritionList[idx] || { calories: 0 };
                        return (
                          <div
                            key={d.key}
                            style={{
                              borderRadius: 12,
                              border: done ? '1.5px solid #86EFAC' : '1.5px dashed #DFD1A7',
                              background: done ? '#FFFFFF' : '#FFFDF8',
                              padding: '11px 12px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 6
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #EEF2F6', paddingBottom: 6 }}>
                              <div>
                                <strong style={{ fontSize: 13.5, color: '#0F172A', display: 'block' }}>{d.label}</strong>
                                <small style={{ fontSize: 11.3, color: '#64748B' }}>
                                  {addCalendarDays(menuForm.startDate, idx).split('-').reverse().slice(0, 2).join('/')}
                                </small>
                              </div>
                              <span
                                style={{
                                  padding: '3px 8px',
                                  borderRadius: 999,
                                  fontSize: 11.2,
                                  fontWeight: 800,
                                  background: done ? '#DCFCE7' : '#FEF3C7',
                                  color: done ? '#166534' : '#92400E'
                                }}
                              >
                                {dayNut.calories > 0 ? `${dayNut.calories} Kcal` : 'Chưa chọn'}
                              </span>
                            </div>

                            <div style={{ fontSize: 12, lineHeight: 1.45, color: '#334155', display: 'grid', gap: 4, flex: 1 }}>
                              {mealScheduleMode !== 'standard_moet' && (
                                <>
                                  <div><span style={{ color: '#64748B' }}>Sáng:</span> <strong>{formatSlotSummary(dayObj, 'breakfast')}</strong></div>
                                  <div><span style={{ color: '#64748B' }}>Phụ sáng:</span> <strong>{formatSlotSummary(dayObj, 'morningSnack')}</strong></div>
                                </>
                              )}
                              <div style={{ padding: '5px 7px', borderRadius: 7, background: '#FAF6E8' }}>
                                <div><span style={{ color: '#8A5300' }}>Mặn:</span> <strong>{formatSlotSummary(dayObj, 'lunch.mainDishes')}</strong></div>
                                <div><span style={{ color: '#8A5300' }}>Rau:</span> {formatSlotSummary(dayObj, 'lunch.stirFryDishes')}</div>
                                <div><span style={{ color: '#8A5300' }}>Canh:</span> <strong>{formatSlotSummary(dayObj, 'lunch.soupDishes')}</strong></div>
                                <div><span style={{ color: '#8A5300' }}>Tráng miệng:</span> {formatSlotSummary(dayObj, 'lunch.desserts')}</div>
                              </div>
                              <div><span style={{ color: '#64748B' }}>Xế chiều:</span> <strong>{formatSlotSummary(dayObj, 'afternoonSnack')}</strong></div>
                            </div>

                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ width: '100%', justifyContent: 'center', fontSize: 12, padding: '6px 10px', marginTop: 4 }}
                              onClick={() => {
                                setSelectedDayIdx(idx);
                                setWeekViewMode('day_editor');
                              }}
                            >
                              <Icon name="edit" size={13} /> {done ? 'Đổi món ngày này' : 'Chọn món ngày này'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    /* CHẾ ĐỘ CHỌN & ĐỔI MÓN CHI TIẾT TỪNG NGÀY */
                    <>
                      <div className="nt-day-tabs-bar">
                        <div className="nt-day-tabs">
                          {MENU_DAYS.map((d, idx) => {
                            const done = isDayDone(menuForm.days[idx]);
                            const dayNut = dayNutritionList[idx] || { calories: 0 };
                            return (
                              <button
                                key={d.key}
                                type="button"
                                className={`nt-day-tab ${selectedDayIdx === idx ? 'is-active' : ''} ${done ? 'is-done' : ''}`}
                                onClick={() => setSelectedDayIdx(idx)}
                              >
                                <span>{d.label}</span>
                                <small>
                                  {addCalendarDays(menuForm.startDate, idx).split('-').reverse().slice(0, 2).join('/')}
                                  {dayNut.calories > 0 ? ` · ${dayNut.calories} Kcal` : ''}
                                </small>
                                {done && <i aria-hidden="true">✓</i>}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {renderDishFilterToolbar()}

                      <div style={{ marginBottom: 10 }}>
                        <NutritionBalanceWidget
                          variant="compact"
                          nutrition={liveActiveDayNutrition}
                          mealScheduleMode={mealScheduleMode}
                          targetGroup={applyScope}
                        />
                      </div>

                      {renderSlotEditorGrid(activeDay, (slotKey, dishId) =>
                        toggleDishInWeekDay(selectedDayIdx, slotKey, dishId)
                      )}
                    </>
                  )}
                </>
              )}
            </div>

            {/* BANNER LỖI TRỰC TIẾP NGAY TRÊN THANH HÀNH ĐỘNG (KHÔNG BAO GIỜ BỊ KHUẤT) */}
            {inlineSubmitError && (
              <div
                role="alert"
                style={{
                  padding: '9px 24px',
                  background: '#FEF2F2',
                  borderTop: '1.5px solid #FCA5A5',
                  color: '#991B1B',
                  fontSize: 12.8,
                  fontWeight: 700,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  flexShrink: 0
                }}
              >
                <span>{inlineSubmitError}</span>
                <button
                  type="button"
                  onClick={() => setInlineSubmitError('')}
                  style={{ border: 'none', background: 'transparent', color: '#991B1B', fontWeight: 900, cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>
            )}

            {/* FOOTER CỐ ĐỊNH */}
            <div
              className="nt-builder-footer"
              style={{
                padding: '12px 24px',
                margin: 0,
                borderTop: '1px solid #E5D8B4',
                background: '#FAF3DF',
                flexShrink: 0
              }}
            >
              <span className="nt-builder-progress">
                Hoàn thiện: <strong style={{ color: completedDaysCount === 5 ? '#166534' : '#92400E' }}>{completedDaysCount} / 5 ngày</strong> · TB{' '}
                <strong style={{ color: '#1E6A34' }}>{liveWeekNutrition.calories} Kcal/ngày</strong>
              </span>
              <div className="classroom-actions">
                <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
                  Đóng
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting || !dishes.length || liveCompatibility.hardBlocks.length > 0}
                  onClick={() => handleTriggerSubmit(false)}
                >
                  <Icon name="save" size={15} />
                  {submitting ? 'Đang lưu...' : 'Lưu bản nháp'}
                </button>
                <button
                  type="button"
                  className="button button-approve-solid"
                  disabled={submitting || !dishes.length || liveCompatibility.hardBlocks.length > 0}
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
        allDishes={dishes}
        masterIngredients={ingredients}
      />
      <NutritionLegalReferenceModal
        isOpen={legalModalOpen}
        onClose={() => setLegalModalOpen(false)}
      />
    </>
  );
}
