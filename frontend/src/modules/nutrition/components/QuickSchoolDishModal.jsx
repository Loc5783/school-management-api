/**
 * @fileoverview Hộp thoại Thêm nhanh Món ăn Riêng của Trường ngay trong Studio Thực đơn (`QuickSchoolDishModal`).
 *
 * Cho phép Bếp trưởng / BGH / Quản trị trường:
 * 1. Tạo mới món đặc trưng của trường chỉ trong vài giây (hệ thống tự ước tính Kcal - Đạm - Béo - Tinh bột chuẩn Nhi khoa
 *    hoặc nhận Kcal nhập tay) và đưa thẳng vào kho món + ghim vào lịch xếp ngẫu nhiên tuần này.
 * 2. Hoặc chọn nhanh 1 món từ Kho chuẩn Bộ Y tế để nhân bản & đổi tên thành món riêng của trường.
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';
import { REGION_OPTIONS_VI } from '../../../utils/nutritionAnalytics';
import { cleanFoodLabel, useModalIsolation } from '../../../utils/nutritionHelpers';
import { createQuickSchoolDishApi } from '../api/schoolNutritionApi';
import '../styles/schoolMenuRandom.css';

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
  { code: 'tree_nut', label: 'Hạt cây (Óc chó, Hạnh nhân)' }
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
  const [quickCat, setQuickCat] = useState(() => mapSlotToQuickCat(initialSlotKey));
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

  useModalIsolation(isOpen, onClose, saving);

  const selectedCatMeta = useMemo(
    () => QUICK_CATEGORY_OPTIONS.find((o) => o.value === quickCat) || QUICK_CATEGORY_OPTIONS[0],
    [quickCat]
  );

  const matchingTemplates = useMemo(() => {
    const q = templateSearch.trim().toLocaleLowerCase('vi-VN');
    if (!q) return [];
    return platformDishes
      .filter((d) => d.isSystemTemplate && cleanFoodLabel(d.name).toLocaleLowerCase('vi-VN').includes(q))
      .slice(0, 8);
  }, [platformDishes, templateSearch]);

  if (!isOpen) return null;

  const handlePickTemplate = (tplDish) => {
    setSourceTemplateId(String(tplDish._id));
    setName(`${cleanFoodLabel(tplDish.name)} (Bếp trường)`);
    const mappedCat =
      tplDish.category === 'main_course' && /^(cháo|phở|bún|nui|súp)/i.test(tplDish.name || '')
        ? 'main_course_breakfast'
        : tplDish.category || 'main_course';
    setQuickCat(
      QUICK_CATEGORY_OPTIONS.some((o) => o.value === mappedCat) ? mappedCat : 'main_course'
    );
    setCaloriesInput(String(tplDish.calories || ''));
    setServingSizeInput(String(tplDish.servingSizeGram || ''));
    setSelectedAllergens(Array.isArray(tplDish.allergens) ? tplDish.allergens : []);
    setRecipeNote(tplDish.recipe || '');
    setTemplateSearch('');
  };

  const toggleAllergen = (code) => {
    setSelectedAllergens((prev) =>
      prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]
    );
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
        if (e.target === e.currentTarget && !saving) onClose?.();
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
            <h3 style={{ margin: '4px 0 0', fontSize: 18, color: '#0F172A' }}>
              Thêm món ăn riêng của trường
            </h3>
          </div>
          <button
            type="button"
            className="button button-secondary modal-close-btn"
            aria-label="Đóng"
            disabled={saving}
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="smr-quick-body">
          {/* Gợi ý lấy nhanh từ món chuẩn nếu bếp muốn biến tấu từ món có sẵn */}
          <div style={{ background: '#FAF3E0', padding: '9px 12px', borderRadius: 10, border: '1px solid #DEC99A' }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 800, color: '#78350F', marginBottom: 4 }}>
              Lấy nhanh thông số từ món chuẩn Bộ Y tế để tùy chỉnh riêng (tùy chọn):
            </label>
            <input
              type="search"
              value={templateSearch}
              onChange={(e) => setTemplateSearch(e.target.value)}
              placeholder="Gõ tìm món chuẩn để chép nhanh (VD: cá hồi, sườn non, canh cua)..."
              style={{ width: '100%' }}
            />
            {matchingTemplates.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 7 }}>
                {matchingTemplates.map((tpl) => (
                  <button
                    key={tpl._id}
                    type="button"
                    className="smr-pin-chip"
                    onClick={() => handlePickTemplate(tpl)}
                  >
                    + Chép: {cleanFoodLabel(tpl.name)} ({tpl.calories} Kcal)
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="form-grid">
            <label className="full-width">
              Tên món ăn của trường *
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="VD: Cơm gà xé phay trường mình / Cá hồi sốt cam / Canh cua rau đay..."
              />
            </label>

            <label className="full-width">
              Nhóm bữa phục vụ (để hệ thống xếp đúng vào Bữa sáng, Trưa hoặc Xế) *
              <select value={quickCat} onChange={(e) => setQuickCat(e.target.value)}>
                {QUICK_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Năng lượng 1 suất (Kcal)
              <input
                type="number"
                min="15"
                max="750"
                value={caloriesInput}
                onChange={(e) => setCaloriesInput(e.target.value)}
                placeholder={`Bỏ trống = tự ước tính ~${selectedCatMeta.defaultKcal} Kcal`}
              />
            </label>

            <label>
              Định lượng 1 trẻ (g/ml) &amp; Vùng miền
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(115px, 1fr) minmax(110px, 1fr)', gap: 6 }}>
                <input
                  type="number"
                  min="15"
                  max="600"
                  value={servingSizeInput}
                  onChange={(e) => setServingSizeInput(e.target.value)}
                  placeholder="VD: 180 g/ml"
                  style={{ minWidth: 0, width: '100%', boxSizing: 'border-box' }}
                />
                <select value={region} onChange={(e) => setRegion(e.target.value)} style={{ minWidth: 0, width: '100%', boxSizing: 'border-box' }}>
                  {REGION_OPTIONS_VI.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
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

          <label style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>
            Ghi chú cách nấu / thành phần đặc trưng của trường (tùy chọn)
            <textarea
              rows={2}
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
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.8, fontWeight: 800, color: '#14532D', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={pinForRandomWeek}
              onChange={(e) => setPinForRandomWeek(e.target.checked)}
            />
            Ghim đưa ngay món này vào lịch Xếp ngẫu nhiên tuần đang lập
          </label>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="button button-secondary" disabled={saving} onClick={onClose}>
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
