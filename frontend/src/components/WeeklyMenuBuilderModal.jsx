/**
 * Hộp thoại Lập / Sửa Thực đơn Tuần Chung trực quan dành cho Trưởng bếp & Phó bếp.
 * - Chuẩn UX Modal: Header cố định (Sticky Header) · Nội dung cuộn mượt · Thanh hành động cố định (Sticky Footer),
 *   chống đóng nhầm khi bôi đen văn bản (`onMouseDown` đúng nền backdrop), khóa cuộn nền (`useModalIsolation`).
 * - Hỗ trợ 1 chạm nạp Bộ Thực đơn Tuần Mẫu Mặc định của Hệ thống Hoa Nắng (theo Khối tuổi & Mùa),
 *   tìm kiếm nhanh món ăn và đổi từng món lẻ từ Kho Chuẩn Hoa Nắng hoặc Món riêng của trường.
 * - Hiển thị trực tiếp biểu đồ cân đối năng lượng Kcal & P:L:G (Đạm – Béo – Tinh bột) chuẩn Bộ GD&ĐT.
 * - Không chặn thực đơn chung của toàn trường vì 1 học sinh dị ứng: tự động phát hiện trẻ dị ứng theo lớp
 *   và cho phép Bếp chọn "Món thay thế riêng (Khay ăn riêng)" ngay trong hộp thoại.
 */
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
  { key: 'breakfast', label: '1. Bữa sáng (07:30) *', categories: ['main_course', 'snack', 'beverage', 'side_dish'], required: true },
  { key: 'morningSnack', label: '2. Phụ sáng (09:00) *', categories: ['snack', 'beverage', 'dessert'], required: true },
  { key: 'lunch.mainDishes', label: '3. Trưa — Món mặn chính *', categories: ['main_course'], required: true },
  { key: 'lunch.stirFryDishes', label: '4. Trưa — Món rau / xào', categories: ['stir_fry', 'side_dish'], required: false },
  { key: 'lunch.soupDishes', label: '5. Trưa — Món canh / súp *', categories: ['soup'], required: true },
  { key: 'lunch.desserts', label: '6. Trưa — Tráng miệng', categories: ['dessert'], required: false },
  { key: 'afternoonSnack', label: '7. Xế chiều (14:30) *', categories: ['snack', 'beverage', 'dessert'], required: true }
];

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
    return arr.map((x) => String(x.dishId));
  }
  const arr =
    Array.isArray(day[slotKey]?.items) && day[slotKey].items.length
      ? day[slotKey].items
      : day[slotKey]?.dishId
        ? [day[slotKey]]
        : [];
  return arr.map((x) => String(x.dishId));
};

const isDayCompleteForMode = (day, mealScheduleMode = 'full_boarding_breakfast', dishById = null) => {
  if (!day) return false;
  const mainIds = getSlotDishIds(day, 'lunch.mainDishes');
  const soupIds = getSlotDishIds(day, 'lunch.soupDishes');
  const mainHasPorridge =
    dishById instanceof Map &&
    mainIds.some((id) => /^(bột|cháo|súp)/i.test(String(dishById.get(id)?.name || '').trim()));
  if (mealScheduleMode === 'standard_moet') {
    return (
      mainIds.length > 0 &&
      (soupIds.length > 0 || mainHasPorridge) &&
      getSlotDishIds(day, 'afternoonSnack').length > 0
    );
  }
  return (
    getSlotDishIds(day, 'breakfast').length > 0 &&
    getSlotDishIds(day, 'morningSnack').length > 0 &&
    mainIds.length > 0 &&
    (soupIds.length > 0 || mainHasPorridge) &&
    getSlotDishIds(day, 'afternoonSnack').length > 0
  );
};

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
  onChangeClassroom,
  onCopyTemplateMenu,
  hasTemplateMenu = false,
  onSubmitWeek,
  onClose,
  submitting = false
}) {
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [applyScope, setApplyScope] = useState('school_wide'); // 'school_wide' | 'preschool_group' | 'nursery_group' | 'single'
  const [substitutionsByAllergen, setSubstitutionsByAllergen] = useState({});
  const [dishSourceFilter, setDishSourceFilter] = useState('all'); // 'all' | 'platform' | 'school'
  const [dishRegionFilter, setDishRegionFilter] = useState('all_regions');
  const [dishQuery, setDishQuery] = useState('');
  const [mealScheduleMode, setMealScheduleMode] = useState('full_boarding_breakfast');
  const [legalModalOpen, setLegalModalOpen] = useState(false);

  // Cấu hình Tự động Xếp Thực đơn Ngẫu nhiên Hợp lý (2 Chế độ Kho + Độ tuổi + Dinh dưỡng khoa học)
  const [autoInventoryMode, setAutoInventoryMode] = useState('use_inventory'); // 'use_inventory' | 'ignore_inventory'
  const [strictStockOnly, setStrictStockOnly] = useState(false);
  const [autoAgeGroup, setAutoAgeGroup] = useState('auto');
  const [autoDietaryRegime, setAutoDietaryRegime] = useState('balanced');
  const [autoRegion, setAutoRegion] = useState('all_regions');
  const [autoSeason, setAutoSeason] = useState('all_year');
  const [autoAllergyPolicy, setAutoAllergyPolicy] = useState('auto_substitute'); // 'auto_substitute' | 'exclude_completely'
  const [autoGenerating, setAutoGenerating] = useState(false);
  const [autoGenSummary, setAutoGenSummary] = useState(null);
  const [autoGenError, setAutoGenError] = useState('');
  const [showShortagesPanel, setShowShortagesPanel] = useState(false);

  // Hộp thoại Chi tiết Khoa học & Cách nấu — Nút chữ (i)
  const [detailDish, setDetailDish] = useState(null);

  useModalIsolation(isOpen, onClose, submitting);

  const dishById = useMemo(
    () => new Map(dishes.map((d) => [String(d._id), d])),
    [dishes]
  );

  const nurseryClasses = useMemo(() => classrooms.filter(isNurseryClass), [classrooms]);
  const preschoolClasses = useMemo(
    () => classrooms.filter((c) => !isNurseryClass(c)),
    [classrooms]
  );

  // Tính toán trực tiếp dinh dưỡng từng ngày và trung bình tuần khi đang chọn món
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

  // Kiểm tra tương kỵ thực phẩm & nguy cơ ngộ độc / rối loạn tiêu hóa theo thời gian thực (0ms)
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
      result[slot.key] = dishes.filter((dish) => {
        if (!slot.categories.includes(dish.category)) return false;
        if (dishSourceFilter === 'platform' && !dish.isSystemTemplate) return false;
        if (dishSourceFilter === 'school' && dish.isSystemTemplate) return false;
        if (dishRegionFilter !== 'all_regions' && dish.region !== dishRegionFilter && dish.region !== 'all_regions') {
          return false;
        }
        if (q && !cleanFoodLabel(dish.name).toLocaleLowerCase('vi-VN').includes(q)) return false;
        return true;
      });
    }
    return result;
  }, [dishes, dishSourceFilter, dishRegionFilter, dishQuery]);

  // Phát hiện tự động những món đã chọn trong tuần có trùng dị nguyên với học sinh nào trong phạm vi áp dụng
  const detectedAllergyConflicts = useMemo(() => {
    if (!isOpen || mode !== 'week') return [];
    const selectedDishIdSet = new Set();

    (menuForm?.days || []).forEach((day) => {
      MEAL_SLOTS.forEach((slot) => {
        getSlotDishIds(day, slot.key).forEach((id) => selectedDishIdSet.add(id));
      });
    });

    if (!selectedDishIdSet.size) return [];

    const targetClassIdSet = new Set(
      (applyScope === 'nursery_group'
        ? nurseryClasses
        : applyScope === 'preschool_group'
          ? preschoolClasses
          : applyScope === 'single'
            ? classrooms.filter((c) => String(c._id) === String(menuForm?.classroomId))
            : classrooms
      ).map((c) => String(c._id))
    );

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
  }, [
    isOpen,
    mode,
    dishes,
    dishById,
    menuForm?.days,
    menuForm?.classroomId,
    applyScope,
    nurseryClasses,
    preschoolClasses,
    classrooms,
    schoolAllergies,
    allergenLabels
  ]);

  if (!isOpen) return null;

  const handleBackdropMouseDown = (e) => {
    if (e.target === e.currentTarget && !submitting) {
      onClose?.();
    }
  };

  const handleApplyPlatformTemplate = (tpl) => {
    const hasManualDishes =
      !menuForm.sourceTemplateId &&
      (menuForm.days || []).some((day) => MEAL_SLOTS.some((slot) => getSlotDishIds(day, slot.key).length > 0));

    if (
      hasManualDishes &&
      !window.confirm(`Áp dụng bộ mẫu "${tpl.name}" sẽ thay thế các món bạn vừa chọn thủ công trong tuần. Tiếp tục áp dụng?`)
    ) {
      return;
    }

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
    } else {
      setApplyScope('school_wide');
    }
  };

  const toggleDishInWeekDay = (dayIdx, slotKey, dishId) => {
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
    setMenuForm((prev) => ({
      ...prev,
      days: prev.days.map((day, idx) => {
        if (idx === selectedDayIdx || isDayCompleteForMode(day, mealScheduleMode, dishById)) return day;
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
            'Kho thực phẩm hiện tại chưa đủ 100% nguyên liệu cho bất kỳ món nào. Vui lòng bỏ tích "Chỉ lấy món đủ 100% kho" hoặc nhập kho trước.'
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
      }
    } catch (err) {
      setAutoGenError(err.response?.data?.message || 'Không thể tự động xếp thực đơn tuần');
    } finally {
      setAutoGenerating(false);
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
        title={`${dish.isSystemTemplate ? '[Kho chuẩn Hoa Nắng]' : '[Món riêng trường]'} ${dish.calories || 0} Kcal · Đạm ${dish.protein || 0}g · Béo ${dish.fat || 0}g · Tinh bột ${dish.carbs || 0}g`}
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

  const renderDishFilterToolbar = (extraActions = null) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {[
          ['all', 'Tất cả món'],
          ['platform', '★ Kho chuẩn Hoa Nắng'],
          ['school', '🏠 Món riêng trường']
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
          placeholder="Tìm nhanh tên món..."
          style={{
            minHeight: 34,
            padding: '5px 11px',
            borderRadius: 999,
            border: '1px solid #D8CA9E',
            background: '#FFFDF9',
            color: '#21365A',
            fontSize: 12.5,
            minWidth: 185
          }}
        />
      </div>
      {extraActions}
    </div>
  );

  // Chế độ sửa nhanh 1 ngày (Đồng bộ luôn cho Thực đơn Chung)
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
          {/* STICKY HEADER */}
          <div
            className="card-heading"
            style={{
              padding: '18px 24px 14px',
              margin: 0,
              borderBottom: '1px solid #E5D8B4',
              background: '#FFFDF8',
              flexShrink: 0
            }}
          >
            <div>
              <p className="card-kicker">CHỈNH SỬA MÓN ĂN TRONG NGÀY (TỰ ĐỘNG ĐỒNG BỘ THỰC ĐƠN CHUNG)</p>
              <h2>{dayMeta?.label || singleDayForm.dayOfWeek} — Bấm chọn món phục vụ</h2>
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

          {/* SCROLLABLE BODY */}
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 24px' }}>
            <div style={{ marginBottom: 12 }}>
              <NutritionBalanceWidget
                nutrition={liveActiveDayNutrition}
                targetGroup={effectiveTargetAgeForCheck}
                title="CÂN ĐỐI DINH DƯỠNG NGÀY ĐANG CHỈNH SỬA"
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
                    ? '⛔ Phát hiện món ăn kỵ nhau / nguy cơ rối loạn tiêu hóa cấp cần đổi:'
                    : '⚠️ Lưu ý kết hợp thực phẩm & hấp thu vi chất:'}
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

            <div className="nt-slot-grid">
              {MEAL_SLOTS.map((slot) => {
                const selectedIds = getSlotDishIds(singleDayForm, slot.key);
                const baseOptions = filteredDishesBySlot[slot.key] || [];
                const selectedMissing = selectedIds
                  .filter((id) => !baseOptions.some((d) => String(d._id) === id))
                  .map((id) => dishById.get(id))
                  .filter(Boolean);
                const options = [...selectedMissing, ...baseOptions];
                return (
                  <div key={slot.key} className="nt-slot-box">
                    <div className="nt-slot-head">
                      <strong>{slot.label}</strong>
                      <span>{selectedIds.length} món</span>
                    </div>
                    <div className="nt-chip-list">
                      {options.map((dish) =>
                        renderDishChip(dish, selectedIds.includes(String(dish._id)), () =>
                          toggleDishInSingleDay(slot.key, dish._id)
                        )
                      )}
                      {!options.length && <small>Không có món thuộc bộ lọc hiện tại.</small>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* STICKY FOOTER */}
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

  // Chế độ Lập Thực đơn Tuần Chung (Thứ 2 -> Thứ 6)
  const activeDay = menuForm.days[selectedDayIdx] || menuForm.days[0];
  const isDayDone = (day) => isDayCompleteForMode(day, mealScheduleMode, dishById);
  const completedDaysCount = menuForm.days.filter(isDayDone).length;

  return (
    <>
      {createPortal(
        <div className="modal-backdrop" role="presentation" onMouseDown={handleBackdropMouseDown}>
          <div
            className="content-card student-form nt-builder-modal"
        style={{
          maxHeight: 'min(92dvh, 900px)',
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
            padding: '18px 24px 14px',
            margin: 0,
            borderBottom: '1px solid #E5D8B4',
            background: '#FFFDF8',
            flexShrink: 0
          }}
        >
          <div>
            <p className="card-kicker">VBHN 01/VBHN-BGDĐT (TT 51/2020/TT-BGDĐT) · BẢNG TPTP BỘ Y TẾ 2017 · QĐ 1246/QĐ-BYT</p>
            <h2>Lập Thực đơn Tuần Chung &amp; Gửi Ban Giám hiệu / Tổng phụ trách Duyệt</h2>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setLegalModalOpen(true)}
              style={{ borderColor: '#237B3D', color: '#1E6A34', fontWeight: 700, fontSize: 12.5 }}
            >
              ⚖️ Căn cứ Pháp lý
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
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 24px' }}>
          {/* Hàng cấu hình Tuần & Phạm vi Thực đơn Chung */}
          <div className="nt-builder-top-controls">
            <div className="nt-builder-field">
              <span>1. Chọn tuần áp dụng thực đơn</span>
              <div className="nt-week-quick-row">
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
                  style={{ minHeight: 36, padding: '5px 10px', borderRadius: 9, border: '1px solid #D8CA9E', background: '#FFFDF9', color: '#21365A' }}
                />
              </div>
            </div>

            <div className="nt-builder-field">
              <span>2. Phạm vi áp dụng Thực đơn Chung</span>
              <div className="nt-week-quick-row">
                <button
                  type="button"
                  className={`finance-filter-pill ${applyScope === 'school_wide' ? 'is-active' : ''}`}
                  onClick={() => setApplyScope('school_wide')}
                >
                  ★ Chung Toàn trường ({classrooms.length} lớp)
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
                      Khối Nhà trẻ ăn mềm/cháo ({nurseryClasses.length} lớp)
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
                    style={{ minHeight: 36, padding: '5px 30px 5px 10px', borderRadius: 9, border: '1px solid #D8CA9E', background: '#FFFDF9', color: '#21365A' }}
                  >
                    <option value="">-- Chọn lớp --</option>
                    {classrooms.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>

          {/* CHỌN CHẾ ĐỘ KHUNG BỮA ĂN PHÁP LÝ (CÓ ĂN SÁNG TẠI TRƯỜNG vs CHUẨN BỘ GD&ĐT KHÔNG ĂN SÁNG) */}
          <div
            style={{
              background: '#FAF6E8',
              border: '1px solid #DFD1A7',
              borderRadius: 12,
              padding: '10px 14px',
              marginBottom: 14,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap'
            }}
          >
            <span style={{ fontSize: 12.8, fontWeight: 800, color: '#21365A' }}>
              ⚖️ Khung định mức Kcal pháp lý đối chiếu:
            </span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {MEAL_SCHEDULE_MODE_OPTIONS.map((opt) => {
                const active = mealScheduleMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMealScheduleMode(opt.value)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 700,
                      border: active ? '1.5px solid #237B3D' : '1px solid #D8CA9E',
                      background: active ? '#237B3D' : '#FFFDF9',
                      color: active ? '#FFFFFF' : '#21365A',
                      cursor: 'pointer'
                    }}
                  >
                    {active ? '✓ ' : ''}{opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* KHUNG CHỌN NHANH BỘ THỰC ĐƠN TUẦN MẪU MẶC ĐỊNH CỦA SUPERADMIN (1 CHẠM NẠP ĐỦ 5 NGÀY) */}
          {menuTemplates.length > 0 && (
            <div
              style={{
                background: 'linear-gradient(180deg, #FFFDF8 0%, #F7EED4 100%)',
                border: '1.5px solid #D8C794',
                borderRadius: 14,
                padding: '12px 14px',
                marginBottom: 14
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <strong style={{ fontSize: 13.5, color: '#1E6A34' }}>
                  3. Chọn nhanh Bộ Thực đơn Tuần Mẫu Mặc định của Hệ thống (1 chạm nạp sẵn Thứ Hai – Thứ Sáu):
                </strong>
                {menuForm.sourceTemplateName && (
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#1E6A34', background: '#E6F5D0', padding: '3px 10px', borderRadius: 999 }}>
                    ✓ Đang nạp mẫu: {menuForm.sourceTemplateName}
                  </span>
                )}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(225px, 1fr))',
                  gap: 8
                }}
              >
                {menuTemplates.map((tpl) => {
                  const isSelectedTpl = String(menuForm.sourceTemplateId || '') === String(tpl._id);
                  const avg = tpl.averageNutrition || {};
                  return (
                    <button
                      key={tpl._id}
                      type="button"
                      onClick={() => handleApplyPlatformTemplate(tpl)}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: 11,
                        border: isSelectedTpl ? '2px solid #237B3D' : '1px solid #DFD1A7',
                        background: isSelectedTpl ? '#EBF7DA' : '#FFFDF9',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: 10.5, fontWeight: 700, color: '#8A5300', flexWrap: 'wrap' }}>
                        <span>{TARGET_AGE_LABELS_VI[tpl.targetAgeGroup] || 'Toàn trường'}</span>
                        <span>
                          {tpl.mealScheduleMode === 'standard_moet' ? '⚖️ Chuẩn Bộ GD&ĐT' : '🍱 Cả ngày'}
                          {tpl.region && tpl.region !== 'all_regions' ? ` · ${REGION_LABELS_VI[tpl.region]}` : ''}
                        </span>
                      </div>
                      <strong style={{ fontSize: 13, color: '#21365A', lineHeight: 1.35 }}>
                        {isSelectedTpl ? '✓ ' : '★ '}{tpl.name}
                      </strong>
                      <span style={{ fontSize: 11.5, color: '#1E6A34', fontWeight: 700 }}>
                        TB {avg.calories || 0} Kcal/ngày · Đạm {avg.protein || 0}g · Béo {avg.fat || 0}g · Bột {avg.carbs || 0}g
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* KHỐI 3B: TỰ ĐỘNG XẾP THỰC ĐƠN NGẪU NHIÊN HỢP LÝ (2 CHẾ ĐỘ KHO + ĐỘ TUỔI + CHẾ ĐỘ DINH DƯỠNG KHOA HỌC) */}
          <div
            style={{
              background: 'linear-gradient(180deg, #F4FBE8 0%, #EBF7D8 100%)',
              border: '1.5px solid #B7DE8E',
              borderRadius: 14,
              padding: '13px 15px',
              marginBottom: 14
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
              <div>
                <strong style={{ fontSize: 13.8, color: '#1E6A34', display: 'block' }}>
                  🎲 Tự động xếp thực đơn ngẫu nhiên hợp lý (Đúng chuẩn Khoa học &amp; Không vi phạm quy tắc kỵ món)
                </strong>
                <span style={{ fontSize: 12, color: '#3E563B' }}>
                  Xoay vòng đủ nhóm Đạm 5 ngày, không lặp món chính, chặn 100% cặp thực phẩm kỵ nhau / sai lứa tuổi.
                </span>
              </div>

              {/* CHUYỂN ĐỔI 2 CHẾ ĐỘ ĐỐI CHIẾU KHO */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setAutoInventoryMode('use_inventory')}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                    border: autoInventoryMode === 'use_inventory' ? '1.5px solid #237B3D' : '1px solid #C5D9A9',
                    background: autoInventoryMode === 'use_inventory' ? '#237B3D' : '#FFFDF8',
                    color: autoInventoryMode === 'use_inventory' ? '#FFFFFF' : '#1E6A34',
                    cursor: 'pointer'
                  }}
                >
                  📦 Chế độ 1: Nhìn vào Kho rồi xếp (FEFO)
                </button>
                <button
                  type="button"
                  onClick={() => setAutoInventoryMode('ignore_inventory')}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                    border: autoInventoryMode === 'ignore_inventory' ? '1.5px solid #237B3D' : '1px solid #C5D9A9',
                    background: autoInventoryMode === 'ignore_inventory' ? '#237B3D' : '#FFFDF8',
                    color: autoInventoryMode === 'ignore_inventory' ? '#FFFFFF' : '#1E6A34',
                    cursor: 'pointer'
                  }}
                >
                  ✨ Chế độ 2: Không phụ thuộc Kho (Tối ưu Dinh dưỡng)
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(156px, 1fr))', gap: 10, alignItems: 'end' }}>
              <div style={{ minWidth: 0 }}>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#21365A', marginBottom: 4 }}>
                  Độ tuổi chuẩn khoa học
                </label>
                <select
                  value={autoAgeGroup}
                  onChange={(e) => setAutoAgeGroup(e.target.value)}
                  style={{ width: '100%', minWidth: 0, minHeight: 36, padding: '6px 26px 6px 10px', borderRadius: 9, border: '1px solid #C9D8B6', background: '#FFFDF9', fontSize: 12.3 }}
                >
                  <option value="auto">Theo Khối lớp đang chọn</option>
                  {EXTENDED_AGE_GROUP_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              <div style={{ minWidth: 0 }}>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#21365A', marginBottom: 4 }}>
                  Chế độ dinh dưỡng
                </label>
                <select
                  value={autoDietaryRegime}
                  onChange={(e) => setAutoDietaryRegime(e.target.value)}
                  style={{ width: '100%', minWidth: 0, minHeight: 36, padding: '6px 26px 6px 10px', borderRadius: 9, border: '1px solid #C9D8B6', background: '#FFFDF9', fontSize: 12.3 }}
                >
                  {DIETARY_REGIME_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              <div style={{ minWidth: 0 }}>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#21365A', marginBottom: 4 }}>
                  Vùng miền ẩm thực
                </label>
                <select
                  value={autoRegion}
                  onChange={(e) => setAutoRegion(e.target.value)}
                  style={{ width: '100%', minWidth: 0, minHeight: 36, padding: '6px 26px 6px 10px', borderRadius: 9, border: '1px solid #C9D8B6', background: '#FFFDF9', fontSize: 12.3 }}
                >
                  {REGION_OPTIONS_VI.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              <div style={{ minWidth: 0 }}>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#21365A', marginBottom: 4 }}>
                  Mùa thực phẩm
                </label>
                <select
                  value={autoSeason}
                  onChange={(e) => setAutoSeason(e.target.value)}
                  style={{ width: '100%', minWidth: 0, minHeight: 36, padding: '6px 26px 6px 10px', borderRadius: 9, border: '1px solid #C9D8B6', background: '#FFFDF9', fontSize: 12.3 }}
                >
                  <option value="all_year">Áp dụng Quanh năm</option>
                  <option value="spring_summer">Mùa Xuân – Hè</option>
                  <option value="autumn_winter">Mùa Thu – Đông</option>
                </select>
              </div>

              <div style={{ minWidth: 0 }}>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#21365A', marginBottom: 4 }}>
                  Xử lý trẻ dị ứng
                </label>
                <select
                  value={autoAllergyPolicy}
                  onChange={(e) => setAutoAllergyPolicy(e.target.value)}
                  style={{ width: '100%', minWidth: 0, minHeight: 36, padding: '6px 26px 6px 10px', borderRadius: 9, border: '1px solid #C9D8B6', background: '#FFFDF9', fontSize: 12.3 }}
                >
                  <option value="auto_substitute">Tự gắn Khay ăn riêng</option>
                  <option value="exclude_completely">Né 100% món dị nguyên</option>
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                {autoInventoryMode === 'use_inventory' && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color: '#1E6A34', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={strictStockOnly}
                      onChange={(e) => setStrictStockOnly(e.target.checked)}
                    />
                    Chỉ lấy món đủ 100% kho
                  </label>
                )}
                <button
                  type="button"
                  className="button button-primary"
                  disabled={autoGenerating || submitting || !dishes.length}
                  onClick={handleAutoGenerateMenu}
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  {autoGenerating ? 'Đang xếp thông minh...' : '🎲 Xếp tự động 5 ngày'}
                </button>
              </div>
            </div>

            {autoGenError && (
              <div className="form-error" style={{ marginTop: 10, marginBottom: 0 }}>
                {autoGenError}
              </div>
            )}

            {autoGenSummary && (
              <div
                style={{
                  marginTop: 10,
                  padding: '9px 12px',
                  borderRadius: 10,
                  background: '#FFFDF8',
                  border: '1px solid #CBE5AE',
                  fontSize: 12.3,
                  color: '#1F3422'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>
                    ✓ Đã xếp chuẩn <strong>{autoGenSummary.meta?.ageLabel}</strong> · Chế độ{' '}
                    <strong>{autoGenSummary.meta?.dietaryRegimeLabel}</strong> · TB{' '}
                    <strong style={{ color: '#1E6A34' }}>{autoGenSummary.averageNutrition?.calories || 0} Kcal/ngày</strong> ·{' '}
                    {autoGenSummary.meta?.inventoryMode === 'use_inventory'
                      ? `Đáp ứng từ kho hiện tại: ${autoGenSummary.meta?.stockCoveragePercent || 0}% (${autoGenSummary.meta?.headcount || 30} suất)`
                      : `Dự trù cho ${autoGenSummary.meta?.headcount || 30} suất ăn`}
                  </span>
                  {autoGenSummary.shoppingShortages?.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowShortagesPanel((v) => !v)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 999,
                        border: '1px solid #D8CA9E',
                        background: '#FAF3DF',
                        color: '#8A5300',
                        fontWeight: 700,
                        fontSize: 11.5,
                        cursor: 'pointer'
                      }}
                    >
                      {showShortagesPanel ? 'Ẩn dự trù mua thêm' : `📋 Xem ${autoGenSummary.shoppingShortages.length} nguyên liệu cần nhập thêm`}
                    </button>
                  )}
                </div>

                {showShortagesPanel && autoGenSummary.shoppingShortages?.length > 0 && (
                  <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px dashed #DFD1A7', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {autoGenSummary.shoppingShortages.map((sh, idx) => (
                      <span
                        key={idx}
                        style={{
                          padding: '3px 8px',
                          borderRadius: 8,
                          background: '#FFFBEB',
                          border: '1px solid #FDE68A',
                          color: '#92400E',
                          fontSize: 11.5
                        }}
                      >
                        {sh.ingredientName}: cần mua thêm <strong>{sh.shortageToBuyDisplay} {sh.displayUnit}</strong> (kho có {sh.availableInStockDisplay} {sh.displayUnit})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* CẢNH BÁO TƯƠNG KỴ THỰC PHẨM / NGUY CƠ NGỘ ĐỘC TRỰC TIẾP KHI ĐANG SOẠN */}
          {(liveCompatibility.hardBlocks.length > 0 || liveCompatibility.cautions.length > 0) && (
            <div
              style={{
                marginBottom: 14,
                padding: '11px 14px',
                borderRadius: 12,
                background: liveCompatibility.hardBlocks.length > 0 ? '#FEF2F2' : '#FFFBEB',
                border: `1.5px solid ${liveCompatibility.hardBlocks.length > 0 ? '#FCA5A5' : '#FCD34D'}`,
                display: 'flex',
                flexDirection: 'column',
                gap: 4
              }}
            >
              <strong style={{ fontSize: 12.8, color: liveCompatibility.hardBlocks.length > 0 ? '#991B1B' : '#92400E' }}>
                {liveCompatibility.hardBlocks.length > 0
                  ? `⛔ Phát hiện ${liveCompatibility.hardBlocks.length} xung đột kỵ thực phẩm / sai độ tuổi bắt buộc đổi món trước khi lưu:`
                  : `⚠️ Gợi ý tối ưu tiêu hóa & hấp thu vi chất (${liveCompatibility.cautions.length} lưu ý):`}
              </strong>
              {liveCompatibility.hardBlocks.map((b, idx) => (
                <div key={`wk-hb-${idx}`} style={{ fontSize: 12.2, color: '#991B1B', fontWeight: 600 }}>
                  • <strong>[{b.dayLabel}]</strong> {b.message}
                </div>
              ))}
              {liveCompatibility.cautions.slice(0, 5).map((c, idx) => (
                <div key={`wk-ct-${idx}`} style={{ fontSize: 12, color: '#92400E' }}>
                  • <strong>[{c.dayLabel}]</strong> {c.message}
                </div>
              ))}
            </div>
          )}

          {/* BIỂU ĐỒ TỔNG HỢP DINH DƯỠNG TRUNG BÌNH TUẦN ĐANG THIẾT KẾ */}
          <div style={{ marginBottom: 14 }}>
            <NutritionBalanceWidget
              nutrition={liveWeekNutrition}
              mealScheduleMode={mealScheduleMode}
              onOpenLegalReference={() => setLegalModalOpen(true)}
              targetGroup={
                applyScope === 'school_wide'
                  ? menuTemplates.find((t) => String(t._id) === String(menuForm.sourceTemplateId))?.targetAgeGroup || applyScope
                  : applyScope
              }
              title="CÂN ĐỐI DINH DƯỠNG TRUNG BÌNH CẢ TUẦN ĐANG LẬP"
            />
          </div>

          {/* KHUNG PHÁT HIỆN TRẺ DỊ ỨNG & CHỌN MÓN THAY THẾ KHAY ĂN RIÊNG */}
          {detectedAllergyConflicts.length > 0 ? (
            <div className="nt-allergy-tray-panel" style={{ marginBottom: 14 }}>
              <div className="nt-allergy-tray-head">
                <strong>
                  ⚠ Phát hiện trẻ dị ứng trùng với món trong tuần — Hãy chọn &ldquo;Món thay thế khay riêng&rdquo; (Thực đơn chung của trường vẫn giữ nguyên):
                </strong>
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                {detectedAllergyConflicts.map((conf) => {
                  const subVal = substitutionsByAllergen[conf.allergenCode] || {};
                  const studentSummary = conf.students
                    .map((s) => `${s.studentName} (${s.className})`)
                    .join(', ');
                  return (
                    <div
                      key={conf.allergenCode}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                        gap: 12,
                        alignItems: 'center',
                        padding: '10px 14px',
                        borderRadius: 10,
                        background: '#FFFDF7',
                        border: '1px solid #fcd34d'
                      }}
                    >
                      <div style={{ fontSize: 13, lineHeight: 1.5 }}>
                        <div>
                          <strong style={{ color: '#b91c1c' }}>Dị ứng {conf.allergenLabel}:</strong>{' '}
                          Món đang chọn có{' '}
                          <b>{conf.dishes.map((d) => cleanFoodLabel(d.name)).join(', ')}</b>
                        </div>
                        <div style={{ color: '#334155', marginTop: 2 }}>
                          Học sinh cần khay riêng ({conf.students.length} bé): <strong>{studentSummary}</strong>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
                          style={{
                            flex: '1 1 200px',
                            minHeight: 38,
                            padding: '6px 32px 6px 10px',
                            borderRadius: 8,
                            border: '1.5px solid #237B3D',
                            background: '#FFFDF9',
                            color: '#21365A'
                          }}
                        >
                          <option value="">
                            -- Chọn món thay thế an toàn (hoặc để Bếp nấu riêng) --
                          </option>
                          {conf.safeReplacementOptions.map((safeDish) => (
                            <option key={safeDish._id} value={safeDish._id}>
                              Khay riêng: {cleanFoodLabel(safeDish.name)} ({safeDish.calories || 0} Kcal)
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="nt-info-strip">
              ✓ Bạn có thể bấm nạp nhanh 1 <strong>Bộ Thực đơn Tuần Mẫu</strong> hoặc dùng <strong>Tự động xếp thực đơn ngẫu nhiên hợp lý</strong> ở trên rồi đổi bất kỳ món lẻ nào.
            </div>
          )}

          {dishes.length === 0 ? (
            <div className="finance-empty-box">
              <strong>Danh mục món ăn đang trống</strong>
              <p>Vui lòng sang mục &ldquo;Danh mục Món ăn&rdquo; để thêm món ăn trước khi ghép thực đơn tuần.</p>
            </div>
          ) : (
            <>
              {/* Thanh chọn Thứ (Thứ 2 -> Thứ 6) */}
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

              {renderDishFilterToolbar(
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {hasTemplateMenu && (
                    <button type="button" className="button button-secondary" onClick={onCopyTemplateMenu}>
                      Nạp từ tuần gần nhất
                    </button>
                  )}
                  {isDayDone(activeDay) && completedDaysCount < 5 && (
                    <button type="button" className="button button-secondary" onClick={copyCurrentDayToAllEmpty}>
                      Sao chép sang ngày trống
                    </button>
                  )}
                </div>
              )}

              <div style={{ marginBottom: 10 }}>
                <NutritionBalanceWidget
                  variant="compact"
                  nutrition={liveActiveDayNutrition}
                  mealScheduleMode={mealScheduleMode}
                  targetGroup={applyScope}
                />
              </div>

              {/* Khung bấm chọn món 1 chạm cho ngày đang mở */}
              <div className="nt-slot-grid">
                {MEAL_SLOTS.map((slot) => {
                  const selectedIds = getSlotDishIds(activeDay, slot.key);
                  const baseOptions = filteredDishesBySlot[slot.key] || [];
                  const selectedMissing = selectedIds
                    .filter((id) => !baseOptions.some((d) => String(d._id) === id))
                    .map((id) => dishById.get(id))
                    .filter(Boolean);
                  const options = [...selectedMissing, ...baseOptions];
                  return (
                    <div key={slot.key} className="nt-slot-box">
                      <div className="nt-slot-head">
                        <strong>{slot.label}</strong>
                        <span>
                          {selectedIds.length > 0
                            ? `Đã chọn ${selectedIds.length}`
                            : mealScheduleMode === 'standard_moet' && ['breakfast', 'morningSnack'].includes(slot.key)
                              ? 'Không bắt buộc (Ăn sáng tại nhà)'
                              : slot.required
                                ? 'Bắt buộc'
                                : 'Tùy chọn'}
                        </span>
                      </div>
                      <div className="nt-chip-list">
                        {options.map((dish) =>
                          renderDishChip(dish, selectedIds.includes(String(dish._id)), () =>
                            toggleDishInWeekDay(selectedDayIdx, slot.key, dish._id)
                          )
                        )}
                        {!options.length && <small>Không có món phù hợp trong bộ lọc đang chọn.</small>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* FOOTER CỐ ĐỊNH LUÔN HIỂN THỊ TRÊN MỌI ĐỘ PHÂN GIẢI */}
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
            Đã chọn đủ bữa bắt buộc: <strong>{completedDaysCount} / 5 ngày</strong> · TB{' '}
            <strong style={{ color: '#1E6A34' }}>{liveWeekNutrition.calories} Kcal/ngày</strong>
          </span>
          <div className="classroom-actions">
            <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
              Hủy
            </button>
            <button
              type="button"
              className="button button-secondary"
              disabled={submitting || !dishes.length || liveCompatibility.hardBlocks.length > 0}
              onClick={() =>
                onSubmitWeek?.({
                  applyAllClasses: applyScope !== 'single',
                  menuScope: applyScope === 'single' ? 'single_class' : applyScope,
                  mealScheduleMode,
                  allergySubstitutions: buildSubstitutionPayload(),
                  sourceTemplateId: menuForm.sourceTemplateId || null,
                  sourceTemplateName: menuForm.sourceTemplateName || '',
                  autoSubmit: false
                })
              }
            >
              {submitting ? 'Đang lưu...' : 'Lưu bản nháp'}
            </button>
            <button
              type="button"
              className="button button-approve-solid"
              disabled={submitting || !dishes.length || liveCompatibility.hardBlocks.length > 0}
              onClick={() =>
                onSubmitWeek?.({
                  applyAllClasses: applyScope !== 'single',
                  menuScope: applyScope === 'single' ? 'single_class' : applyScope,
                  mealScheduleMode,
                  allergySubstitutions: buildSubstitutionPayload(),
                  sourceTemplateId: menuForm.sourceTemplateId || null,
                  sourceTemplateName: menuForm.sourceTemplateName || '',
                  autoSubmit: true
                })
              }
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
