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
import { cleanFoodLabel, useModalIsolation } from '../utils/nutritionHelpers';
import {
  SEASON_LABELS_VI,
  TARGET_AGE_LABELS_VI,
  summarizeDayNutrition,
  summarizeWeekNutrition
} from '../utils/nutritionAnalytics';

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

const isDayComplete = (day) =>
  MEAL_SLOTS.filter((s) => s.required).every((s) => getSlotDishIds(day, s.key).length > 0);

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
  const [dishQuery, setDishQuery] = useState('');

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

  const filteredDishesBySlot = useMemo(() => {
    const q = dishQuery.trim().toLocaleLowerCase('vi-VN');
    const result = {};
    for (const slot of MEAL_SLOTS) {
      result[slot.key] = dishes.filter((dish) => {
        if (!slot.categories.includes(dish.category)) return false;
        if (dishSourceFilter === 'platform' && !dish.isSystemTemplate) return false;
        if (dishSourceFilter === 'school' && dish.isSystemTemplate) return false;
        if (q && !cleanFoodLabel(dish.name).toLocaleLowerCase('vi-VN').includes(q)) return false;
        return true;
      });
    }
    return result;
  }, [dishes, dishSourceFilter, dishQuery]);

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
    setMenuForm((prev) => ({
      ...prev,
      sourceTemplateId: tpl._id,
      sourceTemplateName: tpl.name,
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
        if (idx === selectedDayIdx || isDayComplete(day)) return day;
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

  const renderDishChip = (dish, active, onClick) => (
    <button
      key={dish._id}
      type="button"
      className={`nt-chip ${active ? 'is-selected' : ''}`}
      title={`${dish.isSystemTemplate ? '[Kho chuẩn Hoa Nắng]' : '[Món riêng trường]'} ${dish.calories || 0} Kcal · Đạm ${dish.protein || 0}g · Béo ${dish.fat || 0}g · Tinh bột ${dish.carbs || 0}g`}
      onClick={onClick}
    >
      {active ? '✓ ' : dish.isSystemTemplate ? '★ ' : ''}
      {cleanFoodLabel(dish.name)}
      <small style={{ marginLeft: 5, opacity: 0.85, fontWeight: 700 }}>
        · {dish.calories || 0} Kcal
      </small>
    </button>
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
    return createPortal(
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
                targetGroup="preschool"
                title="CÂN ĐỐI DINH DƯỠNG NGÀY ĐANG CHỈNH SỬA"
              />
            </div>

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
              <button type="submit" className="button button-approve-solid" disabled={submitting}>
                <Icon name="check" size={16} />
                {submitting ? 'Đang đồng bộ...' : 'Lưu cập nhật ngày này'}
              </button>
            </div>
          </div>
        </form>
      </div>,
      document.body
    );
  }

  // Chế độ Lập Thực đơn Tuần Chung (Thứ 2 -> Thứ 6)
  const activeDay = menuForm.days[selectedDayIdx] || menuForm.days[0];
  const completedDaysCount = menuForm.days.filter(isDayComplete).length;

  return createPortal(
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
            <p className="card-kicker">CHỌN MÓN SẴN KHO HOA NẮNG · ĐỐI CHIẾU P:L:G BỘ GD&amp;ĐT · GẮN KHAY RIÊNG DỊ ỨNG</p>
            <h2>Lập Thực đơn Tuần Chung &amp; Gửi Ban Giám hiệu / Tổng phụ trách Duyệt</h2>
          </div>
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
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: 11, fontWeight: 700, color: '#8A5300' }}>
                        <span>{TARGET_AGE_LABELS_VI[tpl.targetAgeGroup] || 'Toàn trường'}</span>
                        <span>{SEASON_LABELS_VI[tpl.season] || ''}</span>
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

          {/* BIỂU ĐỒ TỔNG HỢP DINH DƯỠNG TRUNG BÌNH TUẦN ĐANG THIẾT KẾ */}
          <div style={{ marginBottom: 14 }}>
            <NutritionBalanceWidget
              nutrition={liveWeekNutrition}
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
              ✓ Bạn có thể bấm nạp nhanh 1 <strong>Bộ Thực đơn Tuần Mẫu</strong> ở trên rồi đổi bất kỳ món lẻ nào theo thực phẩm sẵn có tại trường.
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
                    const done = isDayComplete(menuForm.days[idx]);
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
                  {isDayComplete(activeDay) && completedDaysCount < 5 && (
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
                          {selectedIds.length > 0 ? `Đã chọn ${selectedIds.length}` : slot.required ? 'Bắt buộc' : 'Tùy chọn'}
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
              disabled={submitting || !dishes.length}
              onClick={() =>
                onSubmitWeek?.({
                  applyAllClasses: applyScope !== 'single',
                  menuScope: applyScope === 'single' ? 'single_class' : applyScope,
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
              disabled={submitting || !dishes.length}
              onClick={() =>
                onSubmitWeek?.({
                  applyAllClasses: applyScope !== 'single',
                  menuScope: applyScope === 'single' ? 'single_class' : applyScope,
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
  );
}
