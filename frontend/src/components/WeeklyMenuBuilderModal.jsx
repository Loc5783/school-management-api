/**
 * Hộp thoại Lập / Sửa Thực đơn Tuần Chung trực quan dành cho Trưởng bếp & Phó bếp.
 * - Mặc định lập 1 Thực đơn Tuần Chung cho Toàn trường (hoặc tách Khối Mẫu giáo 3–5 tuổi / Khối Nhà trẻ < 3 tuổi ăn mềm/cháo).
 * - Không chặn thực đơn chung của toàn trường vì 1 học sinh dị ứng: tự động phát hiện trẻ dị ứng theo lớp
 *   và cho phép Bếp chọn "Món thay thế riêng (Khay ăn riêng)" ngay trong hộp thoại.
 * - Cô lập tương tác hoàn toàn bên trong Modal (khóa cuộn nền, bẫy tiêu điểm Tab, nút X rõ ràng).
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { cleanFoodLabel, useModalIsolation } from '../utils/nutritionHelpers';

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
  // Mặc định lập 1 Thực đơn Tuần Chung cho toàn trường để Bếp không phải tạo lẻ từng lớp
  const [applyScope, setApplyScope] = useState('school_wide'); // 'school_wide' | 'preschool_group' | 'nursery_group' | 'single'
  const [substitutionsByAllergen, setSubstitutionsByAllergen] = useState({});

  useModalIsolation(isOpen, onClose, submitting);

  const nurseryClasses = useMemo(() => classrooms.filter(isNurseryClass), [classrooms]);
  const preschoolClasses = useMemo(
    () => classrooms.filter((c) => !isNurseryClass(c)),
    [classrooms]
  );

  // Phát hiện tự động những món đã chọn trong tuần có trùng dị nguyên với học sinh nào trong phạm vi áp dụng
  const detectedAllergyConflicts = useMemo(() => {
    if (!isOpen || mode !== 'week') return [];
    const dishMap = new Map(dishes.map((d) => [String(d._id), d]));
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
      const dish = dishMap.get(id);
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

  const getDishesByCategories = (categories) =>
    dishes.filter((dish) => categories.includes(dish.category));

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
            lunch: { ...day.lunch, [subKey]: nextIds.map((id) => ({ dishId: id })) }
          };
        }
        return {
          ...day,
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

  // Chế độ sửa nhanh 1 ngày (Đồng bộ luôn cho Thực đơn Chung)
  if (mode === 'single_day' && singleDayForm) {
    const dayMeta = MENU_DAYS.find((d) => d.key === singleDayForm.dayOfWeek);
    return createPortal(
      <div className="modal-backdrop" role="presentation">
        <form
          className="content-card student-form nt-builder-modal"
          style={{ maxHeight: '92dvh', overflowY: 'auto' }}
          role="dialog"
          aria-modal="true"
          onClick={(e) => e.stopPropagation()}
          onSubmit={onSaveSingleDay}
        >
          <div className="card-heading" style={{ padding: '0 0 14px' }}>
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

          <div className="nt-slot-grid">
            {MEAL_SLOTS.map((slot) => {
              const selectedIds = getSlotDishIds(singleDayForm, slot.key);
              const options = getDishesByCategories(slot.categories);
              return (
                <div key={slot.key} className="nt-slot-box">
                  <div className="nt-slot-head">
                    <strong>{slot.label}</strong>
                    <span>{selectedIds.length} món</span>
                  </div>
                  <div className="nt-chip-list">
                    {options.map((dish) => {
                      const active = selectedIds.includes(String(dish._id));
                      return (
                        <button
                          key={dish._id}
                          type="button"
                          className={`nt-chip ${active ? 'is-selected' : ''}`}
                          onClick={() => toggleDishInSingleDay(slot.key, dish._id)}
                        >
                          {active ? '✓ ' : ''}
                          {cleanFoodLabel(dish.name)}
                        </button>
                      );
                    })}
                    {!options.length && <small>Chưa có món thuộc nhóm này trong danh mục.</small>}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="form-actions" style={{ marginTop: 16 }}>
            <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
              Hủy
            </button>
            <button type="submit" className="button button-approve-solid" disabled={submitting}>
              <Icon name="check" size={16} />
              {submitting ? 'Đang đồng bộ...' : 'Lưu cập nhật ngày này'}
            </button>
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
    <div className="modal-backdrop" role="presentation">
      <div
        className="content-card student-form nt-builder-modal"
        style={{ maxHeight: '92dvh', overflowY: 'auto' }}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-heading" style={{ padding: '0 0 14px' }}>
          <div>
            <p className="card-kicker">LẬP 1 LẦN DÙNG CHUNG ĐỒNG BỘ · TỰ ĐỘNG GẮN KHAY RIÊNG TRẺ DỊ ỨNG</p>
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

        {/* KHUNG PHÁT HIỆN TRẺ DỊ ỨNG & CHỌN MÓN THAY THẾ KHAY ĂN RIÊNG (KHÔNG CHẶN THỰC ĐƠN CHUNG) */}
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
                      gridTemplateColumns: 'minmax(240px, 1.3fr) minmax(240px, 1fr)',
                      gap: 12,
                      alignItems: 'center',
                      padding: '10px 14px',
                      borderRadius: 10,
                      background: '#FFFDF7',
                      border: '1px solid #fcd34d'
                    }}
                  >
                    <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>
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
                        style={{ flex: '1 1 180px', minHeight: 38, borderRadius: 8, border: '1.5px solid #059669' }}
                      >
                        <option value="">
                          -- Chọn món thay thế an toàn (hoặc để Bếp nấu riêng) --
                        </option>
                        {conf.safeReplacementOptions.map((safeDish) => (
                          <option key={safeDish._id} value={safeDish._id}>
                            Khay riêng: {cleanFoodLabel(safeDish.name)}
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
            ✓ Thực đơn tuần này sẽ áp dụng đồng bộ cho các lớp thuộc phạm vi đã chọn. Nếu chọn món có dị nguyên trùng với học sinh trong trường, hệ thống sẽ tự động gợi ý chọn <strong>Món thay thế khay ăn riêng</strong> và báo đỏ xuống Giáo viên lớp đó.
          </div>
        )}

        {dishes.length === 0 ? (
          <div className="finance-empty-box">
            <strong>Danh mục món ăn đang trống</strong>
            <p>Vui lòng sang mục &ldquo;Danh mục Món ăn&rdquo; để thêm món ăn trước khi ghép thực đơn tuần.</p>
          </div>
        ) : (
          <>
            {/* Thanh chọn Thứ (Thứ 2 -> Thứ 6) + Sao chép nhanh */}
            <div className="nt-day-tabs-bar">
              <div className="nt-day-tabs">
                {MENU_DAYS.map((d, idx) => {
                  const done = isDayComplete(menuForm.days[idx]);
                  return (
                    <button
                      key={d.key}
                      type="button"
                      className={`nt-day-tab ${selectedDayIdx === idx ? 'is-active' : ''} ${done ? 'is-done' : ''}`}
                      onClick={() => setSelectedDayIdx(idx)}
                    >
                      <span>{d.label}</span>
                      <small>{addCalendarDays(menuForm.startDate, idx).split('-').reverse().slice(0, 2).join('/')}</small>
                      {done && <i aria-hidden="true">✓</i>}
                    </button>
                  );
                })}
              </div>

              <div className="nt-day-tools">
                {hasTemplateMenu && (
                  <button type="button" className="button button-secondary" onClick={onCopyTemplateMenu}>
                    Nạp từ thực đơn tuần gần nhất
                  </button>
                )}
                {isDayComplete(activeDay) && completedDaysCount < 5 && (
                  <button type="button" className="button button-secondary" onClick={copyCurrentDayToAllEmpty}>
                    Sao chép ngày này sang các ngày trống
                  </button>
                )}
              </div>
            </div>

            {/* Khung bấm chọn món 1 chạm cho ngày đang mở */}
            <div className="nt-slot-grid">
              {MEAL_SLOTS.map((slot) => {
                const selectedIds = getSlotDishIds(activeDay, slot.key);
                const options = getDishesByCategories(slot.categories);
                return (
                  <div key={slot.key} className="nt-slot-box">
                    <div className="nt-slot-head">
                      <strong>{slot.label}</strong>
                      <span>
                        {selectedIds.length > 0 ? `Đã chọn ${selectedIds.length}` : slot.required ? 'Bắt buộc' : 'Tùy chọn'}
                      </span>
                    </div>
                    <div className="nt-chip-list">
                      {options.map((dish) => {
                        const active = selectedIds.includes(String(dish._id));
                        return (
                          <button
                            key={dish._id}
                            type="button"
                            className={`nt-chip ${active ? 'is-selected' : ''}`}
                            onClick={() => toggleDishInWeekDay(selectedDayIdx, slot.key, dish._id)}
                          >
                            {active ? '✓ ' : ''}
                            {cleanFoodLabel(dish.name)}
                          </button>
                        );
                      })}
                      {!options.length && <small>Không có món phù hợp trong nhóm này.</small>}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="nt-builder-footer">
          <span className="nt-builder-progress">
            Đã chọn đủ bữa bắt buộc: <strong>{completedDaysCount} / 5 ngày</strong> (Thứ Hai – Thứ Sáu)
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
                  autoSubmit: true
                })
              }
            >
              <Icon name="check" size={16} />
              {submitting ? 'Đang gửi duyệt...' : 'Lưu Thực đơn Chung & Gửi duyệt ngay'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
