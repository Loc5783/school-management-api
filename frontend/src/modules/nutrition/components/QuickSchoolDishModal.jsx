/**
 * @fileoverview Hộp thoại Thêm nhanh Món ăn Riêng của Trường ngay trong Studio Thực đơn (`QuickSchoolDishModal`).
 *
 * Cho phép Bếp trưởng / BGH / Quản trị trường:
 * 1. Tạo mới món đặc trưng của trường chỉ trong vài giây (hệ thống tự ước tính Kcal - Đạm - Béo - Tinh bột chuẩn Nhi khoa
 *    hoặc nhận Kcal nhập tay) và đưa thẳng vào kho món + ghim vào lịch xếp ngẫu nhiên tuần này.
 * 2. Hoặc tìm không dấu / chọn trực tiếp toàn bộ Kho món chuẩn Bộ Y tế để chép nhanh thông số & biến tấu cho trường.
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';
import { REGION_OPTIONS_VI } from '../../../utils/nutritionAnalytics';
import { cleanFoodLabel, useModalIsolation } from '../../../utils/nutritionHelpers';
import { createQuickSchoolDishApi } from '../api/schoolNutritionApi';
import QuickDishTemplatePicker from './QuickDishTemplatePicker';
import '../styles/schoolMenuRandom.css';
import '../styles/quickSchoolDishModal.css';

const QUICK_CATEGORY_OPTIONS = [
  { value: 'main_course', mealHint: 'general', label: 'Món mặn chính Bữa trưa (VD: Cá hồi sốt cam, Thịt kho trứng)', defaultKcal: 250 },
  { value: 'main_course_breakfast', mealHint: 'breakfast', label: 'Món chính Bữa sáng (VD: Phở gà ta, Miến gà, Cháo sườn)', defaultKcal: 215 },
  { value: 'soup', mealHint: 'general', label: 'Canh / Súp Bữa trưa (VD: Canh cua mồng tơi, Canh bí đỏ)', defaultKcal: 85 },
  { value: 'stir_fry', mealHint: 'general', label: 'Rau củ Xào / Luộc (VD: Su su xào thịt băm, Bông cải hấp)', defaultKcal: 75 },
  { value: 'snack', mealHint: 'general', label: 'Bữa phụ sáng / Bữa xế chiều (VD: Bánh bông lan, Chè hạt sen)', defaultKcal: 160 },
  { value: 'dessert', mealHint: 'general', label: 'Tráng miệng sau bữa trưa (VD: Đu đủ chín, Chuối hương)', defaultKcal: 65 },
  { value: 'beverage', mealHint: 'general', label: 'Sữa / Đồ uống dinh dưỡng (VD: Sữa hạt óc chó trường nấu)', defaultKcal: 115 }
];

const COMMON_ALLERGEN_OPTIONS = [
  { code: 'milk', label: 'Sữa bò' },
  { code: 'egg', label: 'Trứng' },
  { code: 'fish', label: 'Cá' },
  { code: 'crustacean', label: 'Tôm / Cua' },
  { code: 'peanut', label: 'Đậu phộng (Lạc)' },
  { code: 'soy', label: 'Đậu nành' },
  { code: 'wheat', label: 'Lúa mì / Gluten' },
  { code: 'tree_nut', label: 'Hạt cây' }
];

const mapSlotToQuickCat = (slotKey = '') => {
  if (slotKey === 'breakfast') return 'main_course_breakfast';
  if (slotKey === 'lunch.soupDishes') return 'soup';
  if (slotKey === 'lunch.stirFryDishes') return 'stir_fry';
  if (slotKey === 'lunch.desserts') return 'dessert';
  if (slotKey === 'morningSnack' || slotKey === 'afternoonSnack') return 'snack';
  return 'main_course';
};

export default function QuickSchoolDishModal({
  isOpen,
  initialSlotKey = 'lunch.mainDishes',
  platformDishes = [],
  allergenLabels = {},
  onCreated,
  onClose
}) {
  const [name, setName] = useState('');
  const [quickCatOverride, setQuickCatOverride] = useState('');
  const [region, setRegion] = useState('all_regions');
  const [caloriesInput, setCaloriesInput] = useState('');
  const [servingSizeInput, setServingSizeInput] = useState('');
  const [selectedAllergens, setSelectedAllergens] = useState([]);
  const [recipeNote, setRecipeNote] = useState('');
  const [pinForRandomWeek, setPinForRandomWeek] = useState(true);
  const [templateSearch, setTemplateSearch] = useState('');
  const [sourceTemplateId, setSourceTemplateId] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const quickCat = quickCatOverride || mapSlotToQuickCat(initialSlotKey);

  const handleCloseModal = () => {
    setQuickCatOverride('');
    onClose?.();
  };

  useModalIsolation(isOpen, handleCloseModal, saving);

  const selectedCatMeta = useMemo(
    () => QUICK_CATEGORY_OPTIONS.find((o) => o.value === quickCat) || QUICK_CATEGORY_OPTIONS[0],
    [quickCat]
  );

  if (!isOpen) return null;

  const handlePickTemplate = (tplDish) => {
    if (!tplDish) return;
    setSourceTemplateId(String(tplDish._id));
    setName(`${cleanFoodLabel(tplDish.name)} (Bếp trường)`);
    const mappedCat =
      tplDish.category === 'main_course' && /^(cháo|phở|bún|nui|súp|miến|mì |xôi|bánh)/i.test(tplDish.name || '')
        ? 'main_course_breakfast'
        : tplDish.category || 'main_course';
    setQuickCatOverride(QUICK_CATEGORY_OPTIONS.some((o) => o.value === mappedCat) ? mappedCat : 'main_course');
    setCaloriesInput(String(tplDish.calories || ''));
    setServingSizeInput(String(tplDish.servingSizeGram || ''));
    setSelectedAllergens(Array.isArray(tplDish.allergens) ? tplDish.allergens : []);
    setRecipeNote(tplDish.recipe || '');
    setTemplateSearch('');
  };

  const toggleAllergen = (code) => {
    setSelectedAllergens((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setErrorMsg('Vui lòng nhập tên món ăn của trường.');
      return;
    }

    setErrorMsg('');
    setSaving(true);
    try {
      const realCategory = quickCat === 'main_course_breakfast' ? 'main_course' : quickCat;
      const res = await createQuickSchoolDishApi({
        name: cleanName,
        category: realCategory,
        mealHint: selectedCatMeta.mealHint,
        region,
        calories: caloriesInput !== '' ? Number(caloriesInput) : undefined,
        servingSizeGram: servingSizeInput !== '' ? Number(servingSizeInput) : undefined,
        allergens: selectedAllergens,
        recipe: recipeNote.trim(),
        sourceTemplateId: sourceTemplateId || undefined
      });
      const createdDish = res.data?.data;
      if (createdDish) {
        onCreated?.(createdDish, { pinForRandomWeek });
      }
      setName('');
      setQuickCatOverride('');
      setCaloriesInput('');
      setServingSizeInput('');
      setSelectedAllergens([]);
      setRecipeNote('');
      setSourceTemplateId('');
      onClose?.();
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Không thể thêm món ăn riêng của trường.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="smr-quick-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) handleCloseModal();
      }}
    >
      <form
        className="smr-quick-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Thêm món ăn riêng của trường"
        onSubmit={handleSubmit}
      >
        <div className="smr-quick-head">
          <div>
            <p className="card-kicker" style={{ margin: 0, color: '#8A5300' }}>
              MÓN ĂN ĐẶC TRƯNG CỦA TRƯỜNG · ĐƯA NGAY VÀO LỊCH XẾP NGẪU NHIÊN
            </p>
            <h3 style={{ margin: '3px 0 0', fontSize: 18.5, color: '#0F172A' }}>
              Thêm món ăn riêng của trường
            </h3>
          </div>
          <button
            type="button"
            className="smr-close-btn"
            aria-label="Đóng hộp thoại"
            disabled={saving}
            onClick={handleCloseModal}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="smr-quick-body">
          <QuickDishTemplatePicker
            platformDishes={platformDishes}
            quickCat={quickCat}
            sourceTemplateId={sourceTemplateId}
            templateSearch={templateSearch}
            onSearchChange={setTemplateSearch}
            onPickTemplate={handlePickTemplate}
          />

          <label className="smr-field">
            <span>Tên món ăn của trường *</span>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="VD: Cơm gà xé phay trường mình / Cá hồi sốt cam / Canh cua rau đay..."
            />
          </label>

          <label className="smr-field">
            <span>Nhóm bữa phục vụ (để hệ thống xếp đúng vào Bữa sáng, Trưa hoặc Xế) *</span>
            <select value={quickCat} onChange={(e) => setQuickCatOverride(e.target.value)}>
              {QUICK_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="smr-field-grid-3">
            <label className="smr-field">
              <span>Năng lượng 1 suất (Kcal)</span>
              <input
                type="number"
                min="15"
                max="750"
                value={caloriesInput}
                onChange={(e) => setCaloriesInput(e.target.value)}
                placeholder={`Tự tính ~${selectedCatMeta.defaultKcal} Kcal`}
              />
            </label>

            <label className="smr-field">
              <span>Định lượng 1 trẻ (g / ml)</span>
              <input
                type="number"
                min="15"
                max="600"
                value={servingSizeInput}
                onChange={(e) => setServingSizeInput(e.target.value)}
                placeholder="VD: 180 g/ml"
              />
            </label>

            <label className="smr-field">
              <span>Vùng miền ẩm thực</span>
              <select value={region} onChange={(e) => setRegion(e.target.value)}>
                {REGION_OPTIONS_VI.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div>
            <span style={{ display: 'block', fontSize: 12.5, fontWeight: 800, color: '#0F172A', marginBottom: 6 }}>
              Dị nguyên có trong món (tích nếu có để tự động báo khay ăn riêng cho trẻ dị ứng):
            </span>
            <div className="smr-allergen-grid">
              {COMMON_ALLERGEN_OPTIONS.map((al) => {
                const checked = selectedAllergens.includes(al.code);
                return (
                  <button
                    key={al.code}
                    type="button"
                    className={`smr-allergen-pill ${checked ? 'is-checked' : ''}`}
                    onClick={() => toggleAllergen(al.code)}
                  >
                    {checked ? '✓ ' : '+ '}
                    {allergenLabels[al.code] || al.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="smr-field">
            <span>Ghi chú cách nấu / thành phần đặc trưng của trường (tùy chọn)</span>
            <textarea
              rows={3}
              value={recipeNote}
              onChange={(e) => setRecipeNote(e.target.value)}
              placeholder="VD: Cá hồi phi lê áp chảo sốt cam ngọt tự nhiên, nêm nhạt chuẩn mầm non..."
            />
          </label>

          {errorMsg && (
            <div className="form-error" role="alert">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="smr-quick-foot">
          <label className="smr-pin-check">
            <input
              type="checkbox"
              checked={pinForRandomWeek}
              onChange={(e) => setPinForRandomWeek(e.target.checked)}
            />
            <span>Ghim đưa ngay vào lịch Xếp ngẫu nhiên tuần này</span>
          </label>

          <div className="smr-foot-actions">
            <button type="button" className="button button-secondary" disabled={saving} onClick={handleCloseModal}>
              Hủy
            </button>
            <button type="submit" className="button button-approve-solid" disabled={saving}>
              <Icon name="check" size={16} />
              {saving ? 'Đang lưu...' : 'Lưu món của trường'}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
}
