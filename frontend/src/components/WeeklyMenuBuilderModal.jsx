/**
 * Hộp thoại Lập / Sửa Thực đơn Tuần trực quan dành cho Trưởng bếp & Phó bếp.
 * - Hỗ trợ chọn nhanh "Tuần tới (Làm trước 1 tuần)".
 * - Hỗ trợ áp dụng cho 1 lớp hoặc đồng loạt tất cả các lớp chưa có thực đơn tuần đó.
 * - Chọn món bằng nút Chip 1 chạm (loại bỏ hoàn toàn thao tác giữ phím Ctrl phức tạp).
 * - Có nút sao chép nhanh món từ ngày này sang ngày khác hoặc từ thực đơn mẫu gần nhất.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';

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
    const arr = Array.isArray(day.lunch?.[subKey]) && day.lunch[subKey].length
      ? day.lunch[subKey]
      : day.lunch?.[legacyMap[subKey]]?.dishId
        ? [day.lunch[legacyMap[subKey]]]
        : [];
    return arr.map((x) => String(x.dishId));
  }
  const arr = Array.isArray(day[slotKey]?.items) && day[slotKey].items.length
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
  dietaryAlerts = [],
  blockedAllergens = [],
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
  const [applyScope, setApplyScope] = useState('single'); // 'single' | 'all_classes'

  if (!isOpen) return null;

  const getAllowedDishes = (categories) =>
    dishes.filter(
      (dish) =>
        categories.includes(dish.category) &&
        !(applyScope === 'single' && (dish.allergens || []).some((a) => blockedAllergens.includes(a)))
    );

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

  // Chế độ sửa nhanh 1 ngày
  if (mode === 'single_day' && singleDayForm) {
    const dayMeta = MENU_DAYS.find((d) => d.key === singleDayForm.dayOfWeek);
    return createPortal(
      <div className="modal-backdrop">
        <form
          className="content-card student-form nt-builder-modal"
          onSubmit={onSaveSingleDay}
        >
          <div className="card-heading" style={{ padding: '0 0 14px' }}>
            <div>
              <p className="card-kicker">CHỈNH SỬA MÓN ĂN TRONG NGÀY</p>
              <h2>{dayMeta?.label || singleDayForm.dayOfWeek} — Bấm chọn món phục vụ</h2>
            </div>
            <button type="button" className="button button-secondary" onClick={onClose}>
              Đóng
            </button>
          </div>

          {blockedAllergens.length > 0 && (
            <div className="nt-allergy-strip">
              <strong>Lưu ý dị ứng lớp này:</strong> Đã tự động ẩn các món chứa{' '}
              <b>{blockedAllergens.map((a) => allergenLabels[a] || a).join(', ')}</b>.
            </div>
          )}

          <div className="nt-slot-grid">
            {MEAL_SLOTS.map((slot) => {
              const selectedIds = getSlotDishIds(singleDayForm, slot.key);
              const options = getAllowedDishes(slot.categories);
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
                          {dish.name}
                        </button>
                      );
                    })}
                    {!options.length && <small>Chưa có món thuộc nhóm này trong danh mục.</small>}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="form-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>
              Hủy
            </button>
            <button type="submit" className="button button-primary" disabled={submitting}>
              {submitting ? 'Đang lưu...' : 'Lưu cập nhật ngày này'}
            </button>
          </div>
        </form>
      </div>,
      document.body
    );
  }

  // Chế độ Lập Thực đơn cả tuần (Thứ 2 -> Thứ 6)
  const activeDay = menuForm.days[selectedDayIdx] || menuForm.days[0];
  const completedDaysCount = menuForm.days.filter(isDayComplete).length;

  return createPortal(
    <div className="modal-backdrop">
      <div className="content-card student-form nt-builder-modal">
        <div className="card-heading" style={{ padding: '0 0 14px' }}>
          <div>
            <p className="card-kicker">TRƯỞNG BẾP / PHÓ BẾP LẬP THỰC ĐƠN TRƯỚC 1 TUẦN</p>
            <h2>Lập Thực đơn Tuần & Trình Ban Giám hiệu / Tổng phụ trách duyệt</h2>
          </div>
          <button type="button" className="button button-secondary" disabled={submitting} onClick={onClose}>
            Đóng
          </button>
        </div>

        {/* Hàng cấu hình Tuần & Phạm vi Lớp cực gọn */}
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
            <span>2. Phạm vi lớp áp dụng</span>
            <div className="nt-week-quick-row">
              <button
                type="button"
                className={`finance-filter-pill ${applyScope === 'all_classes' ? 'is-active' : ''}`}
                onClick={() => setApplyScope('all_classes')}
              >
                Tất cả các lớp ({classrooms.length} lớp)
              </button>
              <button
                type="button"
                className={`finance-filter-pill ${applyScope === 'single' ? 'is-active' : ''}`}
                onClick={() => setApplyScope('single')}
              >
                Chọn riêng 1 lớp
              </button>
              {applyScope === 'single' && (
                <select
                  aria-label="Chọn lớp lập thực đơn"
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

        {/* Cảnh báo dị ứng gọn gàng */}
        {applyScope === 'single' && dietaryAlerts.length > 0 && (
          <div className="nt-allergy-strip">
            <strong>Cảnh báo dị ứng lớp đang chọn ({dietaryAlerts.length} trẻ):</strong>{' '}
            {blockedAllergens.length > 0
              ? `Hệ thống đã tự động lọc bỏ các món chứa: ${blockedAllergens
                  .map((a) => allergenLabels[a] || a)
                  .join(', ')}.`
              : 'Kiểm tra lưu ý bệnh lý học sinh trước khi chốt món.'}
          </div>
        )}
        {applyScope === 'all_classes' && (
          <div className="nt-info-strip">
            Hệ thống sẽ tự động kiểm tra hồ sơ dị ứng riêng của từng lớp khi áp dụng đồng loạt. Lớp nào có trẻ dị ứng với món đã chọn sẽ được báo riêng để Bếp điều chỉnh.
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
                const options = getAllowedDishes(slot.categories);
                return (
                  <div key={slot.key} className="nt-slot-box">
                    <div className="nt-slot-head">
                      <strong>{slot.label}</strong>
                      <span>{selectedIds.length > 0 ? `Đã chọn ${selectedIds.length}` : slot.required ? 'Bắt buộc' : 'Tùy chọn'}</span>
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
                            {dish.name}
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
              onClick={() => onSubmitWeek?.({ applyAllClasses: applyScope === 'all_classes', autoSubmit: false })}
            >
              {submitting ? 'Đang lưu...' : 'Lưu bản nháp'}
            </button>
            <button
              type="button"
              className="button button-approve-solid"
              disabled={submitting || !dishes.length}
              onClick={() => onSubmitWeek?.({ applyAllClasses: applyScope === 'all_classes', autoSubmit: true })}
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
