import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import SkeletonState from './ui/SkeletonState';
import DishAllergyBadges from './nutrition/DishAllergyBadges';
import NutritionBalanceWidget from './NutritionBalanceWidget';
import DishScientificDetailModal from './DishScientificDetailModal';
import NutritionLegalReferenceModal from './NutritionLegalReferenceModal';
import { NUTRITION_LEGAL_DOCUMENTS_CLIENT } from '../utils/nutritionAnalytics';
import {
  getPlatformNutritionLibrary,
  reseedPlatformNutritionDefaults,
  createPlatformDish,
  updatePlatformDish,
  deletePlatformDish,
  createPlatformMenuTemplate,
  autoGeneratePlatformMenuTemplate,
  updatePlatformMenuTemplate,
  deletePlatformMenuTemplate,
  createPlatformIngredient,
  updatePlatformIngredient,
  deletePlatformIngredient
} from '../api/multiSchool';
import {
  DISH_CATEGORY_LABELS_VI,
  REGION_LABELS_VI,
  REGION_OPTIONS_VI,
  SEASON_LABELS_VI,
  TARGET_AGE_LABELS_VI,
  ALLERGEN_LABELS_VI,
  computeDishNutritionClient,
  summarizeDayNutrition,
  summarizeWeekNutrition
} from '../utils/nutritionAnalytics';
import {
  DIETARY_REGIME_OPTIONS,
  DIETARY_REGIME_SHORT_LABELS_VI,
  EXTENDED_AGE_GROUP_OPTIONS,
  evaluateClientDayCompatibility
} from '../utils/nutritionScienceEngine';
import { formatUnitVi, useModalIsolation } from '../utils/nutritionHelpers';
import { matchesVietnameseKeyword } from '../utils/vietnameseSearch';
import '../styles/nutritionAccessibleUi.css';

const stripLeadingEmoji = (text = '') =>
  String(text || '').replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*/u, '');

const DAY_DEFS = [
  { key: 'monday', label: 'Thứ Hai' },
  { key: 'tuesday', label: 'Thứ Ba' },
  { key: 'wednesday', label: 'Thứ Tư' },
  { key: 'thursday', label: 'Thứ Năm' },
  { key: 'friday', label: 'Thứ Sáu' }
];

const MEAL_SLOTS = [
  { key: 'breakfast', label: 'Bữa sáng', cats: ['main_course', 'snack', 'beverage'] },
  { key: 'morningSnack', label: 'Phụ sáng (9h)', cats: ['beverage', 'snack', 'dessert'] },
  { key: 'mainDishes', label: 'Trưa: Món chính & Cơm', cats: ['main_course'] },
  { key: 'stirFryDishes', label: 'Trưa: Rau củ xào / Luộc', cats: ['stir_fry', 'side_dish'] },
  { key: 'soupDishes', label: 'Trưa: Canh / Súp', cats: ['soup'] },
  { key: 'desserts', label: 'Trưa: Tráng miệng', cats: ['dessert', 'snack'] },
  { key: 'afternoonSnack', label: 'Bữa xế chiều', cats: ['snack', 'beverage', 'main_course'] }
];

const INGREDIENT_CATEGORIES_VI = {
  dry_grain: 'Lương thực & Hạt',
  meat: 'Thịt & Trứng',
  seafood: 'Thủy hải sản',
  dairy: 'Sữa & Chế phẩm sữa',
  vegetable: 'Rau củ tươi',
  fruit: 'Trái cây chín',
  spice: 'Dầu ăn & Gia vị',
  other: 'Nhóm khác'
};

const DISH_PAGE_SIZE = 12;
const ING_PAGE_SIZE = 15;

const INPUT_STYLE = {
  width: '100%',
  minHeight: 42,
  padding: '9px 12px',
  borderRadius: 10,
  border: '1.5px solid #94A3B8',
  background: '#FFFFFF',
  color: '#0F172A',
  fontSize: 15,
  fontWeight: 500
};

const SELECT_STYLE = {
  ...INPUT_STYLE,
  paddingRight: 32
};

const createEmptyTemplatePlan = () =>
  Object.fromEntries(
    DAY_DEFS.map(({ key }) => [
      key,
      {
        breakfast: [],
        morningSnack: [],
        mainDishes: [],
        stirFryDishes: [],
        soupDishes: [],
        desserts: [],
        afternoonSnack: []
      }
    ])
  );

const extractTemplatePlanIds = (tpl) => {
  const plan = createEmptyTemplatePlan();
  for (const day of tpl?.days || []) {
    if (!plan[day.dayOfWeek]) continue;
    const idsOf = (arr) => (Array.isArray(arr) ? arr.map((i) => String(i?.dishId || i)).filter(Boolean) : []);
    plan[day.dayOfWeek] = {
      breakfast: idsOf(day.breakfast?.items),
      morningSnack: idsOf(day.morningSnack?.items),
      mainDishes: idsOf(day.lunch?.mainDishes),
      stirFryDishes: idsOf(day.lunch?.stirFryDishes),
      soupDishes: idsOf(day.lunch?.soupDishes),
      desserts: idsOf(day.lunch?.desserts),
      afternoonSnack: idsOf(day.afternoonSnack?.items)
    };
  }
  return plan;
};

const emptyDishForm = () => ({
  name: '',
  category: 'main_course',
  ageGroup: ['all'],
  servingSizeGram: 180,
  nutritionSourceMode: 'auto_from_ingredients',
  calories: 0,
  protein: 0,
  fat: 0,
  carbs: 0,
  allergens: [],
  suitableDietModes: ['balanced'],
  nutritionQualityNote: '',
  prepInstructions: '',
  recipe: '',
  foodSafetyNote: '',
  ingredients: []
});

const emptyIngredientForm = () => ({
  name: '',
  category: 'meat',
  unit: 'g',
  caloriesPer100g: 120,
  proteinPer100g: 18,
  fatPer100g: 4,
  carbsPer100g: 0,
  standardPrice: 0,
  allergens: []
});

export default function SuperAdminNutritionLibraryPanel() {
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState('dishes'); // 'dishes' | 'templates' | 'ingredients'
  const [dishes, setDishes] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [ingredients, setIngredients] = useState([]);
  const [legalDocs, setLegalDocs] = useState([]);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [banner, setBanner] = useState(null);
  const [modalError, setModalError] = useState('');

  // Bộ lọc & phân trang
  const [dishCategoryFilter, setDishCategoryFilter] = useState('all');
  const [dishRegionFilter, setDishRegionFilter] = useState('all_regions');
  const [dishAllergySafeOnly, setDishAllergySafeOnly] = useState(false);
  const [dishSearch, setDishSearch] = useState('');
  const [dishPage, setDishPage] = useState(1);
  const [tplAgeFilter, setTplAgeFilter] = useState('all');
  const [tplScheduleFilter, setTplScheduleFilter] = useState('all');
  const [ingSearch, setIngSearch] = useState('');
  const [ingPage, setIngPage] = useState(1);

  // Modal Món ăn Chuẩn
  const [dishModalOpen, setDishModalOpen] = useState(false);
  const [editingDish, setEditingDish] = useState(null);
  const [dishForm, setDishForm] = useState(emptyDishForm);
  const [savingDish, setSavingDish] = useState(false);

  // Modal Bộ Thực đơn Tuần Mẫu
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState(null);
  const [tplForm, setTplForm] = useState({
    name: '',
    targetAgeGroup: 'preschool',
    dietaryRegime: 'balanced',
    season: 'spring_summer',
    description: '',
    nutritionGoalNote: '',
    isDefault: true,
    plan: createEmptyTemplatePlan()
  });
  const [activePlanDay, setActivePlanDay] = useState('monday');
  const [tplDishSearch, setTplDishSearch] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);
  const [autoGeneratingTpl, setAutoGeneratingTpl] = useState(false);

  // Modal Chi tiết Khoa học & Cách nấu Món ăn — Nút chữ (i)
  const [detailDish, setDetailDish] = useState(null);

  // Modal Nguyên liệu 100g
  const [ingModalOpen, setIngModalOpen] = useState(false);
  const [editingIng, setEditingIng] = useState(null);
  const [ingForm, setIngForm] = useState(emptyIngredientForm);
  const [savingIng, setSavingIng] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null); // Modal xác nhận xóa trong ứng dụng thay window.confirm (M-07)
  const [confirmBusy, setConfirmBusy] = useState(false);

  const anyModalOpen = dishModalOpen || tplModalOpen || ingModalOpen;
  const anySaving = savingDish || savingTpl || savingIng;

  const closeActiveModal = useCallback(() => {
    if (anySaving) return;
    setModalError('');
    if (dishModalOpen) setDishModalOpen(false);
    else if (tplModalOpen) setTplModalOpen(false);
    else if (ingModalOpen) setIngModalOpen(false);
  }, [anySaving, dishModalOpen, tplModalOpen, ingModalOpen]);

  useModalIsolation(anyModalOpen, closeActiveModal, anySaving);

  const loadLibrary = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getPlatformNutritionLibrary();
      const payload = res.data?.data || {};
      setDishes(payload.dishes || []);
      setTemplates(payload.templates || []);
      setIngredients(payload.ingredients || []);
      setLegalDocs(payload.legalDocuments || []);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err.response?.data?.message || 'Không thể tải Kho Món ăn & Thực đơn Mẫu của hệ thống'
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLibrary();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadLibrary]);

  const dishById = useMemo(
    () => new Map(dishes.map((d) => [String(d._id), d])),
    [dishes]
  );

  const filteredDishes = useMemo(() => {
    return dishes.filter((d) => {
      if (dishCategoryFilter !== 'all' && d.category !== dishCategoryFilter) return false;
      if (dishRegionFilter !== 'all_regions' && d.region !== dishRegionFilter && d.region !== 'all_regions') return false;
      if (dishAllergySafeOnly && !d.isAllergyAlternative) return false;
      if (!matchesVietnameseKeyword(dishSearch, [d.name, d.code])) {
        return false;
      }
      return true;
    });
  }, [dishes, dishCategoryFilter, dishRegionFilter, dishAllergySafeOnly, dishSearch]);

  const totalDishPages = Math.max(1, Math.ceil(filteredDishes.length / DISH_PAGE_SIZE));
  const safeDishPage = Math.min(dishPage, totalDishPages);
  const pagedDishes = useMemo(() => {
    const start = (safeDishPage - 1) * DISH_PAGE_SIZE;
    return filteredDishes.slice(start, start + DISH_PAGE_SIZE);
  }, [filteredDishes, safeDishPage]);

  // Sắp xếp 12 Bộ Thực đơn Tuần Mẫu đúng thứ tự số học 1..12 thay vì thứ tự ngẫu nhiên (M-05)
  const filteredTemplates = useMemo(() => {
    const extractOrder = (tpl) => {
      const mName = String(tpl?.name || '').match(/(?:số|mẫu|tuần|#)\s*(\d+)/i) || String(tpl?.name || '').match(/^(\d+)\b/);
      if (mName) return Number(mName[1]);
      const mCode = String(tpl?.code || '').match(/(\d+)/);
      return mCode ? Number(mCode[1]) : 9999;
    };
    return templates
      .filter((t) => {
        if (tplAgeFilter !== 'all' && t.targetAgeGroup !== tplAgeFilter) return false;
        if (tplScheduleFilter !== 'all' && (t.mealScheduleMode || 'full_boarding_breakfast') !== tplScheduleFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const diff = extractOrder(a) - extractOrder(b);
        if (diff !== 0) return diff;
        return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
      });
  }, [templates, tplAgeFilter, tplScheduleFilter]);

  const filteredIngredients = useMemo(() => {
    return ingredients.filter((ing) => matchesVietnameseKeyword(ingSearch, [ing.name, ing.code]));
  }, [ingredients, ingSearch]);

  const totalIngPages = Math.max(1, Math.ceil(filteredIngredients.length / ING_PAGE_SIZE));
  const safeIngPage = Math.min(ingPage, totalIngPages);
  const pagedIngredients = useMemo(() => {
    const start = (safeIngPage - 1) * ING_PAGE_SIZE;
    return filteredIngredients.slice(start, start + ING_PAGE_SIZE);
  }, [filteredIngredients, safeIngPage]);

  // Tính nhẩm tự động dinh dưỡng trong Modal Món ăn Chuẩn
  const liveDishComputed = useMemo(
    () => computeDishNutritionClient(dishForm.ingredients, ingredients),
    [dishForm.ingredients, ingredients]
  );

  const effectiveDishPreviewNutrition = useMemo(() => {
    if (dishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishComputed.rows.length > 0) {
      return liveDishComputed;
    }
    return {
      calories: Number(dishForm.calories) || 0,
      protein: Number(dishForm.protein) || 0,
      fat: Number(dishForm.fat) || 0,
      carbs: Number(dishForm.carbs) || 0
    };
  }, [dishForm.nutritionSourceMode, dishForm.calories, dishForm.protein, dishForm.fat, dishForm.carbs, liveDishComputed]);

  // Tính nhẩm trực tiếp dinh dưỡng của Bộ Thực đơn Tuần Mẫu đang soạn
  const liveTemplateDaysPreview = useMemo(() => {
    return DAY_DEFS.map(({ key }) => {
      const slot = tplForm.plan[key] || {};
      const toItems = (ids = []) => ids.map((id) => ({ dishId: id }));
      return {
        dayOfWeek: key,
        breakfast: { items: toItems(slot.breakfast) },
        morningSnack: { items: toItems(slot.morningSnack) },
        lunch: {
          mainDishes: toItems(slot.mainDishes),
          stirFryDishes: toItems(slot.stirFryDishes),
          soupDishes: toItems(slot.soupDishes),
          desserts: toItems(slot.desserts)
        },
        afternoonSnack: { items: toItems(slot.afternoonSnack) }
      };
    });
  }, [tplForm.plan]);

  const liveDaySummariesByKey = useMemo(() => {
    const map = {};
    for (const dayObj of liveTemplateDaysPreview) {
      map[dayObj.dayOfWeek] = summarizeDayNutrition(dayObj, dishById);
    }
    return map;
  }, [liveTemplateDaysPreview, dishById]);

  const liveActiveDayNutrition = liveDaySummariesByKey[activePlanDay] || { calories: 0, protein: 0, fat: 0, carbs: 0 };

  const liveWeekAvgNutrition = useMemo(
    () => summarizeWeekNutrition(liveTemplateDaysPreview, dishById),
    [liveTemplateDaysPreview, dishById]
  );

  // Kiểm tra tương kỵ thực phẩm & an toàn lứa tuổi trực tiếp cho cả tuần & ngày đang chọn
  const liveTemplateCompatibility = useMemo(() => {
    const byDay = {};
    const hardBlocks = [];
    const cautions = [];
    for (const { key, label } of DAY_DEFS) {
      const rep = evaluateClientDayCompatibility(tplForm.plan[key] || {}, dishById, tplForm.targetAgeGroup);
      byDay[key] = rep;
      rep.hardBlocks.forEach((b) => hardBlocks.push({ ...b, dayKey: key, dayLabel: label }));
      rep.cautions.forEach((c) => cautions.push({ ...c, dayKey: key, dayLabel: label }));
    }
    return { byDay, hardBlocks, cautions, valid: hardBlocks.length === 0 };
  }, [tplForm.plan, tplForm.targetAgeGroup, dishById]);

  const handleReseed = async () => {
    try {
      setLoading(true);
      const res = await reseedPlatformNutritionDefaults();
      setBanner({ type: 'success', text: res.data?.message || 'Đã đồng bộ bộ mẫu chuẩn thành công' });
      await loadLibrary();
    } catch (err) {
      setBanner({ type: 'error', text: err.response?.data?.message || 'Không thể đồng bộ bộ mẫu' });
      setLoading(false);
    }
  };

  // --- Handlers Món ăn Chuẩn ---
  const openCreateDish = () => {
    setModalError('');
    setEditingDish(null);
    setDishForm(emptyDishForm());
    setDishModalOpen(true);
  };

  const openEditDish = (dish) => {
    setModalError('');
    setEditingDish(dish);
    setDishForm({
      name: dish.name || '',
      category: dish.category || 'main_course',
      ageGroup: Array.isArray(dish.ageGroup) && dish.ageGroup.length ? dish.ageGroup : ['all'],
      servingSizeGram: dish.servingSizeGram || 180,
      nutritionSourceMode: dish.nutritionSourceMode || (dish.ingredients?.length ? 'auto_from_ingredients' : 'manual'),
      calories: dish.calories || 0,
      protein: dish.protein || 0,
      fat: dish.fat || 0,
      carbs: dish.carbs || 0,
      allergens: dish.allergens || [],
      suitableDietModes: Array.isArray(dish.suitableDietModes) && dish.suitableDietModes.length ? dish.suitableDietModes : ['balanced'],
      nutritionQualityNote: dish.nutritionQualityNote || '',
      prepInstructions: dish.prepInstructions || '',
      recipe: dish.recipe || '',
      foodSafetyNote: dish.foodSafetyNote || '',
      ingredients: (dish.ingredients || []).map((i) => ({
        ingredientId: String(i.ingredientId || ''),
        quantity: i.quantity || 30,
        unit: i.unit || 'g'
      }))
    });
    setDishModalOpen(true);
  };

  const handleAddIngredientRow = () => {
    const selectedIds = new Set(dishForm.ingredients.map((r) => String(r.ingredientId)));
    const nextAvail = ingredients.find((i) => !selectedIds.has(String(i._id)));
    if (!nextAvail) {
      setModalError('Tất cả nguyên liệu trong danh mục chuẩn đã được thêm vào món này.');
      return;
    }
    setModalError('');
    setDishForm((p) => ({
      ...p,
      ingredients: [
        ...p.ingredients,
        { ingredientId: String(nextAvail._id), quantity: 30, unit: nextAvail.unit || 'g' }
      ]
    }));
  };

  const toggleDishAllergen = (alCode) => {
    setDishForm((p) => {
      const exists = p.allergens.includes(alCode);
      return {
        ...p,
        allergens: exists ? p.allergens.filter((x) => x !== alCode) : [...p.allergens, alCode]
      };
    });
  };

  const handleSaveDish = async (e) => {
    e.preventDefault();
    setModalError('');
    if (!String(dishForm.name || '').trim()) {
      setModalError('Vui lòng nhập tên món ăn chuẩn.');
      return;
    }
    // NOTE: Tên món phải có chữ cái (chặn tên chỉ gồm số/ký tự như "123") và tối đa 120 ký tự.
    if (!/\p{L}/u.test(String(dishForm.name)) || String(dishForm.name).trim().length > 120) {
      setModalError('Tên món ăn phải có chữ cái và không quá 120 ký tự (ví dụ: "Cháo thịt bằm bí đỏ").');
      return;
    }
    if (dishForm.nutritionSourceMode === 'auto_from_ingredients' && dishForm.ingredients.length === 0) {
      setModalError('Hãy thêm ít nhất 1 nguyên liệu định lượng hoặc chuyển sang chế độ "Nhập / Chỉnh tay Kcal – P – L – G".');
      return;
    }
    const isAuto = dishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishComputed.rows.length > 0;
    if (!isAuto) {
      const serving = Number(dishForm.servingSizeGram);
      const cal = Number(dishForm.calories) || 0;
      const p = Number(dishForm.protein) || 0;
      const l = Number(dishForm.fat) || 0;
      const g = Number(dishForm.carbs) || 0;
      if (!Number.isFinite(serving) || serving < 5 || serving > 800) {
        setModalError('Khẩu phần 1 bé mầm non phải từ 5g đến 800g. Vui lòng kiểm tra lại định lượng.');
        return;
      }
      if ([cal, p, l, g].some((v) => v < 0)) {
        setModalError('Năng lượng, Đạm, Béo, Tinh bột không được là số âm.');
        return;
      }
      if (p + l + g > serving) {
        setModalError(`Tổng Đạm + Béo + Tinh bột (${(p + l + g).toFixed(1)}g) không thể lớn hơn khẩu phần (${serving}g).`);
        return;
      }
      const expectedKcal = Math.round(p * 4 + l * 9 + g * 4);
      if (expectedKcal >= 40 && (cal < Math.floor(expectedKcal * 0.55) || cal > Math.ceil(expectedKcal * 1.65))) {
        setModalError(
          `Năng lượng (${cal} Kcal) không khớp với Đạm/Béo/Tinh bột đã nhập (ước tính ~${expectedKcal} Kcal theo 4P + 9L + 4G). Vui lòng kiểm tra lại.`
        );
        return;
      }
    }
    try {
      setSavingDish(true);
      const payload = {
        ...dishForm,
        name: String(dishForm.name || '').trim(),
        servingSizeGram: isAuto
          ? liveDishComputed.servingSizeGram
          : Math.max(5, Number(dishForm.servingSizeGram) || 150)
      };
      if (editingDish) {
        const res = await updatePlatformDish(editingDish._id, payload);
        setBanner({ type: 'success', text: res.data?.message || 'Đã cập nhật món ăn chuẩn' });
      } else {
        const res = await createPlatformDish(payload);
        setBanner({ type: 'success', text: res.data?.message || 'Đã thêm món ăn chuẩn' });
      }
      setDishModalOpen(false);
      await loadLibrary();
    } catch (err) {
      setModalError(err.response?.data?.message || 'Không thể lưu món ăn chuẩn, vui lòng kiểm tra lại định lượng.');
    } finally {
      setSavingDish(false);
    }
  };

  const handleDeleteDish = (dish) => {
    setConfirmAction({
      title: `Gỡ món "${dish.name}" khỏi Kho Chuẩn Kindexa?`,
      description:
        'Nếu món đang được dùng trong Thực đơn Tuần Mẫu hoặc thực đơn của trường, hệ thống sẽ chuyển sang trạng thái ngừng hiển thị để bảo toàn dữ liệu cũ; ngược lại sẽ xóa hoàn toàn khỏi Kho Chuẩn.',
      confirmLabel: 'Xác nhận gỡ món',
      onConfirm: async () => {
        const res = await deletePlatformDish(dish._id);
        setBanner({ type: 'success', text: res.data?.message || 'Đã gỡ món khỏi Kho Chuẩn Kindexa' });
        await loadLibrary();
      }
    });
  };

  // --- Handlers Bộ Thực đơn Tuần Mẫu ---
  const openCreateTemplate = () => {
    setModalError('');
    setEditingTpl(null);
    setActivePlanDay('monday');
    setTplDishSearch('');
    setTplForm({
      name: '',
      targetAgeGroup: 'preschool',
      dietaryRegime: 'balanced',
      season: 'spring_summer',
      description: '',
      nutritionGoalNote: '',
      isDefault: true,
      plan: createEmptyTemplatePlan()
    });
    setTplModalOpen(true);
  };

  const openEditTemplate = (tpl) => {
    setModalError('');
    setEditingTpl(tpl);
    setActivePlanDay('monday');
    setTplDishSearch('');
    setTplForm({
      name: tpl.name || '',
      targetAgeGroup: tpl.targetAgeGroup || 'preschool',
      dietaryRegime: tpl.dietaryRegime || 'balanced',
      season: tpl.season || 'all_year',
      description: tpl.description || '',
      nutritionGoalNote: tpl.nutritionGoalNote || '',
      isDefault: Boolean(tpl.isDefault),
      plan: extractTemplatePlanIds(tpl)
    });
    setTplModalOpen(true);
  };

  const handleAutoGenerateTemplatePlan = async () => {
    try {
      setModalError('');
      setAutoGeneratingTpl(true);
      const res = await autoGeneratePlatformMenuTemplate({
        targetAgeGroup: tplForm.targetAgeGroup,
        dietaryRegime: tplForm.dietaryRegime || 'balanced',
        season: tplForm.season || 'all_year'
      });
      const generated = res.data?.data;
      if (generated?.planByIds) {
        const regimeInfo = DIETARY_REGIME_OPTIONS.find((r) => r.value === (tplForm.dietaryRegime || 'balanced'));
        setTplForm((prev) => ({
          ...prev,
          name:
            prev.name ||
            `Thực đơn ${TARGET_AGE_LABELS_VI[prev.targetAgeGroup] || 'Chuẩn'} — ${regimeInfo?.shortLabel || 'Cân đối'}`,
          description: prev.description || regimeInfo?.desc || '',
          nutritionGoalNote:
            `TB ~${generated.averageNutrition?.calories || 0} Kcal/ngày · Chế độ ${regimeInfo?.label || 'Cân đối'} · Sạch xung đột thực phẩm`,
          plan: generated.planByIds
        }));
      }
    } catch (err) {
      setModalError(err.response?.data?.message || 'Không thể tự động xếp thực đơn mẫu');
    } finally {
      setAutoGeneratingTpl(false);
    }
  };

  const toggleTemplateDish = (dayKey, slotKey, dishId) => {
    const idStr = String(dishId);
    setTplForm((prev) => {
      const currentList = prev.plan[dayKey]?.[slotKey] || [];
      const exists = currentList.includes(idStr);
      const nextList = exists ? currentList.filter((x) => x !== idStr) : [...currentList, idStr];
      return {
        ...prev,
        plan: {
          ...prev.plan,
          [dayKey]: {
            ...prev.plan[dayKey],
            [slotKey]: nextList
          }
        }
      };
    });
  };

  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    setModalError('');
    if (!String(tplForm.name || '').trim()) {
      setModalError('Vui lòng nhập tên Bộ Thực đơn Tuần Mẫu.');
      return;
    }
    if (liveWeekAvgNutrition.calories <= 0) {
      setModalError('Bộ Thực đơn Tuần Mẫu cần chọn món ăn cho ít nhất 1 ngày trước khi lưu.');
      return;
    }
    try {
      setSavingTpl(true);
      const daysPayload = DAY_DEFS.map(({ key }) => ({
        dayOfWeek: key,
        breakfast: tplForm.plan[key].breakfast,
        morningSnack: tplForm.plan[key].morningSnack,
        lunch: {
          mainDishes: tplForm.plan[key].mainDishes,
          stirFryDishes: tplForm.plan[key].stirFryDishes,
          soupDishes: tplForm.plan[key].soupDishes,
          desserts: tplForm.plan[key].desserts
        },
        afternoonSnack: tplForm.plan[key].afternoonSnack
      }));

      const payload = {
        name: String(tplForm.name || '').trim(),
        targetAgeGroup: tplForm.targetAgeGroup,
        dietaryRegime: tplForm.dietaryRegime || 'balanced',
        season: tplForm.season,
        description: tplForm.description,
        nutritionGoalNote: tplForm.nutritionGoalNote,
        isDefault: tplForm.isDefault,
        days: daysPayload
      };

      if (editingTpl) {
        const res = await updatePlatformMenuTemplate(editingTpl._id, payload);
        setBanner({ type: 'success', text: res.data?.message || 'Đã cập nhật Bộ Thực đơn Mẫu' });
      } else {
        const res = await createPlatformMenuTemplate(payload);
        setBanner({ type: 'success', text: res.data?.message || 'Đã tạo Bộ Thực đơn Mẫu mới' });
      }
      setTplModalOpen(false);
      await loadLibrary();
    } catch (err) {
      setModalError(err.response?.data?.message || 'Không thể lưu Bộ Thực đơn Mẫu');
    } finally {
      setSavingTpl(false);
    }
  };

  const handleDeleteTemplate = (tpl) => {
    setConfirmAction({
      title: `Ngừng hiển thị Bộ Thực đơn Mẫu "${tpl.name}"?`,
      description: 'Bộ thực đơn tuần mẫu này sẽ không còn xuất hiện trong danh sách gợi ý cho các trường mới, dữ liệu tuần cũ đã áp dụng vẫn được giữ nguyên.',
      confirmLabel: 'Xác nhận ngừng hiển thị',
      onConfirm: async () => {
        const res = await deletePlatformMenuTemplate(tpl._id);
        setBanner({ type: 'success', text: res.data?.message || 'Đã ngừng áp dụng Bộ Thực đơn Mẫu' });
        await loadLibrary();
      }
    });
  };

  // --- Handlers Nguyên liệu 100g ---
  const openCreateIng = () => {
    setModalError('');
    setEditingIng(null);
    setIngForm(emptyIngredientForm());
    setIngModalOpen(true);
  };

  const openEditIng = (ing) => {
    setModalError('');
    setEditingIng(ing);
    setIngForm({
      name: ing.name || '',
      category: ing.category || 'meat',
      unit: ing.unit || 'g',
      caloriesPer100g: ing.caloriesPer100g || 0,
      proteinPer100g: ing.proteinPer100g || 0,
      fatPer100g: ing.fatPer100g || 0,
      carbsPer100g: ing.carbsPer100g || 0,
      standardPrice: ing.standardPrice || 0,
      allergens: ing.allergens || []
    });
    setIngModalOpen(true);
  };

  const toggleIngAllergen = (alCode) => {
    setIngForm((p) => {
      const exists = (p.allergens || []).includes(alCode);
      return {
        ...p,
        allergens: exists ? p.allergens.filter((x) => x !== alCode) : [...(p.allergens || []), alCode]
      };
    });
  };

  const handleSaveIng = async (e) => {
    e.preventDefault();
    setModalError('');
    if (!String(ingForm.name || '').trim()) {
      setModalError('Vui lòng nhập tên nguyên liệu chuẩn.');
      return;
    }
    if (!/\p{L}/u.test(String(ingForm.name)) || String(ingForm.name).trim().length > 120) {
      setModalError('Tên nguyên liệu phải có chữ cái và không quá 120 ký tự.');
      return;
    }
    if ([ingForm.caloriesPer100g, ingForm.proteinPer100g, ingForm.fatPer100g, ingForm.carbsPer100g].some((v) => Number(v) < 0)) {
      setModalError('Giá trị dinh dưỡng không được là số âm.');
      return;
    }
    const cal = Number(ingForm.caloriesPer100g) || 0;
    const p = Number(ingForm.proteinPer100g) || 0;
    const l = Number(ingForm.fatPer100g) || 0;
    const g = Number(ingForm.carbsPer100g) || 0;
    if (cal > 900) {
      setModalError('Năng lượng trên 100g thực phẩm không thể vượt quá 900 Kcal.');
      return;
    }
    if (p + l + g > 100) {
      setModalError(`Tổng Đạm + Béo + Tinh bột (${(p + l + g).toFixed(1)}g) không thể vượt quá 100g trên 100g thực phẩm.`);
      return;
    }
    const expectedKcal = Math.round(p * 4 + l * 9 + g * 4);
    if (expectedKcal >= 40 && (cal < Math.floor(expectedKcal * 0.55) || cal > Math.ceil(expectedKcal * 1.65))) {
      setModalError(
        `Năng lượng (${cal} Kcal/100g) không khớp với Đạm/Béo/Tinh bột (ước tính ~${expectedKcal} Kcal theo 4P + 9L + 4G). Vui lòng kiểm tra lại.`
      );
      return;
    }
    try {
      setSavingIng(true);
      if (editingIng) {
        const res = await updatePlatformIngredient(editingIng._id, ingForm);
        setBanner({ type: 'success', text: res.data?.message || 'Đã cập nhật nguyên liệu chuẩn' });
      } else {
        const res = await createPlatformIngredient(ingForm);
        setBanner({ type: 'success', text: res.data?.message || 'Đã thêm nguyên liệu chuẩn' });
      }
      setIngModalOpen(false);
      await loadLibrary();
    } catch (err) {
      setModalError(err.response?.data?.message || 'Không thể lưu nguyên liệu chuẩn');
    } finally {
      setSavingIng(false);
    }
  };

  const handleDeleteIng = (ing) => {
    setConfirmAction({
      title: `Xóa nguyên liệu "${ing.name}" (${ing.code})?`,
      description:
        'Nếu nguyên liệu chưa gắn với món ăn hay kho trường nào, hệ thống sẽ xóa hoàn toàn khỏi Bảng 100g; nếu đang được sử dụng sẽ chuyển sang ngừng dùng để bảo toàn công thức.',
      confirmLabel: 'Xác nhận xóa nguyên liệu',
      onConfirm: async () => {
        const res = await deletePlatformIngredient(ing._id);
        setBanner({ type: 'success', text: res.data?.message || 'Đã cập nhật nguyên liệu chuẩn' });
        await loadLibrary();
      }
    });
  };

  const autoDetectedAllergenSet = useMemo(
    () => new Set(liveDishComputed.allergens || []),
    [liveDishComputed.allergens]
  );

  return (
    <div>
      {banner && (
        <div
          className={banner.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
          role={banner.type === 'error' ? 'alert' : 'status'}
          style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Đóng thông báo"
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700, color: 'inherit', padding: '2px 6px' }}
          >
            ✕
          </button>
        </div>
      )}

      {/* 4 THẺ KPI TỔNG QUAN KHO MÓN ĂN & THỰC ĐƠN MẪU — hiện Skeleton khi đang tải để tránh hiện "0 món ăn" giả [P2-3] */}
      {loading && dishes.length === 0 ? (
        <div style={{ marginBottom: 18 }}>
          <SkeletonState label="Đang tải Kho Món ăn Chuẩn & Thực đơn Tuần Mẫu..." cards={4} rows={3} />
        </div>
      ) : (
        <div className="classroom-summary-grid" style={{ marginBottom: 18 }}>
          <article>
            <span className="summary-badge green"><Icon name="utensils" size={21} /></span>
            <div>
              <small>KHO MÓN ĂN CHUẨN KINDEXA</small>
              <strong>{dishes.length} món ăn dùng chung</strong>
            </div>
          </article>
          <article>
            <span className="summary-badge amber"><Icon name="calendar" size={21} /></span>
            <div>
              <small>THỰC ĐƠN TUẦN MẪU MẶC ĐỊNH</small>
              <strong>{templates.length} bộ thực đơn chuẩn</strong>
            </div>
          </article>
          <article>
            <span className="summary-badge purple"><Icon name="activity" size={21} /></span>
            <div>
              <small>BẢNG DINH DƯỠNG 100G</small>
              <strong>{ingredients.length} nguyên liệu gốc</strong>
            </div>
          </article>
          <article
            style={{ cursor: 'pointer' }}
            onClick={() => setLegalModalOpen(true)}
            title={`Bấm xem chi tiết ${legalDocs.length || NUTRITION_LEGAL_DOCUMENTS_CLIENT.length} Văn bản quy phạm pháp luật`}
          >
            <span><Icon name="shieldCheck" size={21} /></span>
            <div>
              <small>CĂN CỨ PHÁP LÝ NHÀ NƯỚC</small>
              <strong style={{ color: '#1E6A34', textDecoration: 'underline' }}>
                {legalDocs.length || NUTRITION_LEGAL_DOCUMENTS_CLIENT.length} Văn bản Bộ GD&amp;ĐT · Bộ Y tế
              </strong>
            </div>
          </article>
        </div>
      )}

      {/* THANH HEADER MỚI: TÁCH BẠCH RÕ VÙNG CHUYỂN MỤC (TABS) VÀ CỤM NÚT THAO TÁC (ACTIONS) */}
      <section className="na-header-shell" aria-label="Điều hướng và công cụ Kho Món ăn & Thực đơn Mẫu">
        <div className="na-header-bar">
          {/* Vùng 1: Thanh Tab Điều hướng Danh mục */}
          <div className="na-tab-strip" role="tablist" aria-label="Các danh mục dinh dưỡng chuẩn">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'dishes'}
              className={`na-tab-btn ${subTab === 'dishes' ? 'is-active' : ''}`}
              onClick={() => setSubTab('dishes')}
            >
              <Icon name="utensils" size={18} />
              <span>Kho Món ăn Chuẩn</span>
              {(!loading || dishes.length > 0) && <span className="na-tab-count">{dishes.length}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'templates'}
              className={`na-tab-btn ${subTab === 'templates' ? 'is-active' : ''}`}
              onClick={() => setSubTab('templates')}
            >
              <Icon name="calendar" size={18} />
              <span>Thực đơn Tuần Mẫu</span>
              {(!loading || templates.length > 0) && <span className="na-tab-count">{templates.length}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'ingredients'}
              className={`na-tab-btn ${subTab === 'ingredients' ? 'is-active' : ''}`}
              onClick={() => setSubTab('ingredients')}
            >
              <Icon name="leaf" size={18} />
              <span>Bảng Nguyên liệu 100g</span>
              <span className="na-tab-count">{ingredients.length}</span>
            </button>
          </div>

          {/* Vùng 2: Cụm Công cụ Pháp lý, Đồng bộ & Thao tác Thêm mới */}
          <div className="na-action-group">
            <button
              type="button"
              className="na-btn na-btn-legal"
              onClick={() => setLegalModalOpen(true)}
            >
              <Icon name="scale" size={17} />
              <span>Căn cứ Pháp lý ({legalDocs.length || 8})</span>
            </button>
            <button
              type="button"
              className="na-btn na-btn-outline"
              onClick={handleReseed}
              disabled={loading}
            >
              <Icon name="refresh" size={17} />
              <span>Đồng bộ mẫu</span>
            </button>

            <span className="na-action-divider" aria-hidden="true" />

            {subTab === 'dishes' && (
              <>
                <button
                  type="button"
                  className="na-btn na-btn-outline"
                  onClick={() => {
                    setSubTab('templates');
                    openCreateTemplate();
                  }}
                >
                  <Icon name="sparkles" size={17} />
                  <span>Xếp Thực đơn Tự động</span>
                </button>
                <button type="button" className="na-btn na-btn-primary" onClick={openCreateDish}>
                  <Icon name="plus" size={18} />
                  <span>Thêm Món ăn Chuẩn</span>
                </button>
              </>
            )}
            {subTab === 'templates' && (
              <button type="button" className="na-btn na-btn-primary" onClick={openCreateTemplate}>
                <Icon name="plus" size={18} />
                <span>Tạo Thực đơn Tuần Mẫu</span>
              </button>
            )}
            {subTab === 'ingredients' && (
              <button type="button" className="na-btn na-btn-primary" onClick={openCreateIng}>
                <Icon name="plus" size={18} />
                <span>Thêm Nguyên liệu 100g</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {loading ? (
        <section className="content-card" style={{ padding: 36, textAlign: 'center', color: '#0F172A', fontSize: 16, fontWeight: 700 }}>
          Đang tải Kho Món ăn &amp; Thực đơn Mẫu chuẩn toàn hệ thống...
        </section>
      ) : subTab === 'dishes' ? (
        /* ==============================================================
           TAB 1: KHO MÓN ĂN CHUẨN TOÀN HỆ THỐNG (PHÂN TRANG 12 MÓN / TRANG)
           ============================================================== */
        <section className="content-card" style={{ padding: '20px 22px', background: '#FFFFFF', border: '1.5px solid #CBD5E1' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {[
                ['all', 'Tất cả nhóm'],
                ['main_course', 'Món chính / Sáng / Trưa'],
                ['stir_fry', 'Rau củ xào / Luộc'],
                ['side_dish', 'Món ăn kèm / Phụ trưa'],
                ['soup', 'Canh / Súp'],
                ['snack', 'Bữa phụ / Xế'],
                ['dessert', 'Tráng miệng'],
                ['beverage', 'Sữa & Thức uống']
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setDishCategoryFilter(key);
                    setDishPage(1);
                  }}
                  style={{
                    minHeight: 40,
                    padding: '7px 14px',
                    borderRadius: 999,
                    border: dishCategoryFilter === key ? '2px solid #15803D' : '1.5px solid #94A3B8',
                    background: dishCategoryFilter === key ? '#15803D' : '#FFFFFF',
                    color: dishCategoryFilter === key ? '#FFFFFF' : '#0F172A',
                    fontWeight: 700,
                    fontSize: 14,
                    cursor: 'pointer'
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                aria-label="Lọc theo vùng miền ẩm thực"
                value={dishRegionFilter}
                onChange={(e) => {
                  setDishRegionFilter(e.target.value);
                  setDishPage(1);
                }}
                style={{
                  minHeight: 42,
                  padding: '7px 30px 7px 12px',
                  borderRadius: 10,
                  border: '1.5px solid #94A3B8',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: 14.5,
                  fontWeight: 700
                }}
              >
                {REGION_OPTIONS_VI.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  setDishAllergySafeOnly((v) => !v);
                  setDishPage(1);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 42,
                  padding: '8px 13px',
                  borderRadius: 10,
                  border: dishAllergySafeOnly ? '2px solid #15803D' : '1.5px solid #94A3B8',
                  background: dishAllergySafeOnly ? '#DCFCE7' : '#FFFFFF',
                  color: dishAllergySafeOnly ? '#14532D' : '#0F172A',
                  fontWeight: 700,
                  fontSize: 14.5,
                  cursor: 'pointer'
                }}
              >
                <Icon name="shieldCheck" size={17} />
                <span>Khay thay thế dị ứng</span>
              </button>

              <input
                type="search"
                placeholder="Tìm tên món ăn hoặc mã HN_..."
                value={dishSearch}
                onChange={(e) => {
                  setDishSearch(e.target.value);
                  setDishPage(1);
                }}
                style={{
                  minWidth: 250,
                  minHeight: 42,
                  padding: '8px 13px',
                  borderRadius: 10,
                  border: '1.5px solid #94A3B8',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: 15
                }}
              />
            </div>
          </div>

          {filteredDishes.length === 0 ? (
            <div className="finance-empty-box" style={{ padding: '28px 20px', textAlign: 'center' }}>
              <strong style={{ fontSize: 16, color: '#0F172A' }}>Không tìm thấy món ăn chuẩn phù hợp bộ lọc</strong>
              <p style={{ margin: '6px 0 0', color: '#334155', fontSize: 14.5 }}>Hãy thử đổi nhóm bữa ăn hoặc xóa từ khóa tìm kiếm.</p>
            </div>
          ) : (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
                  gap: 16
                }}
              >
                {pagedDishes.map((dish) => (
                  <article key={dish._id} className="na-dish-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
                          <span className="na-badge na-badge-green">
                            {dish.code || 'KHO CHUẨN'}
                          </span>
                          <span className="na-badge na-badge-amber">
                            {DISH_CATEGORY_LABELS_VI[dish.category] || dish.category}
                          </span>
                          <span className="na-badge na-badge-slate">
                            {dish.servingSizeGram || 150}g/suất
                          </span>
                          {dish.region && dish.region !== 'all_regions' && (
                            <span className="na-badge na-badge-blue">
                              {REGION_LABELS_VI[dish.region] || dish.region}
                            </span>
                          )}
                          <DishAllergyBadges dish={dish} />
                        </div>
                        <h3 style={{ margin: 0, fontSize: 17.5, fontWeight: 800, color: '#0F172A', lineHeight: 1.35 }}>
                          {dish.name}
                        </h3>
                      </div>

                      <button
                        type="button"
                        onClick={() => setDetailDish(dish)}
                        title="Xem chi tiết cách nấu chuẩn mầm non, độ tuổi & các món kỵ kết hợp"
                        aria-label={`Xem chi tiết món ${dish.name}`}
                        style={{
                          width: 38,
                          height: 38,
                          borderRadius: 10,
                          border: '1.5px solid #15803D',
                          background: '#F0FDF4',
                          color: '#14532D',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          flexShrink: 0
                        }}
                      >
                        <Icon name="info" size={20} />
                      </button>
                    </div>

                    <NutritionBalanceWidget variant="compact" mode="dish" nutrition={dish} />

                    {dish.nutritionQualityNote && (
                      <p style={{ margin: 0, fontSize: 14, color: '#1E293B', lineHeight: 1.5, fontWeight: 500 }}>
                        {stripLeadingEmoji(dish.nutritionQualityNote)}
                      </p>
                    )}

                    {dish.ingredients?.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {dish.ingredients.map((ing, idx) => (
                          <span
                            key={`${ing.ingredientId}-${idx}`}
                            style={{
                              fontSize: 13.5,
                              padding: '4px 9px',
                              borderRadius: 8,
                              background: '#F8FAFC',
                              border: '1px solid #CBD5E1',
                              color: '#0F172A'
                            }}
                          >
                            {ing.ingredientName}: <strong>{ing.quantity}{formatUnitVi(ing.unit, ing.ingredientName)}</strong>
                          </span>
                        ))}
                      </div>
                    )}

                    {dish.allergens?.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ fontSize: 13.5, fontWeight: 800, color: '#991B1B' }}>Lưu ý dị ứng:</span>
                        {dish.allergens.map((al) => (
                          <span key={al} className="na-badge na-badge-red">
                            {ALLERGEN_LABELS_VI[al] || al}
                          </span>
                        ))}
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 'auto', paddingTop: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="na-btn na-btn-legal"
                        style={{ minHeight: 38, padding: '6px 12px', fontSize: 13.5 }}
                        onClick={() => setDetailDish(dish)}
                      >
                        <Icon name="info" size={16} /> Cách nấu &amp; Kỵ món
                      </button>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className="na-btn na-btn-outline"
                          style={{ minHeight: 38, padding: '6px 12px', fontSize: 13.5 }}
                          onClick={() => openEditDish(dish)}
                        >
                          <Icon name="edit" size={15} /> Chỉnh sửa
                        </button>
                        <button
                          type="button"
                          className="na-btn na-btn-danger-outline"
                          style={{ minHeight: 38, padding: '6px 12px', fontSize: 13.5 }}
                          onClick={() => handleDeleteDish(dish)}
                        >
                          <Icon name="trash" size={15} /> Gỡ
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>

              {totalDishPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 20, paddingTop: 14, borderTop: '1px solid #CBD5E1' }}>
                  <span style={{ fontSize: 14.5, color: '#1E293B', fontWeight: 700 }}>
                    Hiển thị {(safeDishPage - 1) * DISH_PAGE_SIZE + 1}–{Math.min(safeDishPage * DISH_PAGE_SIZE, filteredDishes.length)} trên tổng {filteredDishes.length} món chuẩn
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button
                      type="button"
                      className="na-btn na-btn-outline"
                      disabled={safeDishPage <= 1}
                      onClick={() => setDishPage((p) => Math.max(1, p - 1))}
                    >
                      <Icon name="chevronLeft" size={16} /> Trang trước
                    </button>
                    <span style={{ fontSize: 14.5, fontWeight: 800, color: '#0F172A', padding: '0 8px' }}>
                      Trang {safeDishPage} / {totalDishPages}
                    </span>
                    <button
                      type="button"
                      className="na-btn na-btn-outline"
                      disabled={safeDishPage >= totalDishPages}
                      onClick={() => setDishPage((p) => Math.min(totalDishPages, p + 1))}
                    >
                      Trang sau <Icon name="chevronRight" size={16} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      ) : subTab === 'templates' ? (
        /* ==============================================================
           TAB 2: BỘ THỰC ĐƠN TUẦN MẪU MẶC ĐỊNH CHO CÁC TRƯỜNG
           ============================================================== */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {[
                ['all', 'Tất cả độ tuổi'],
                ['preschool', 'Khối Mẫu giáo (3 – 6 tuổi)'],
                ['nursery', 'Khối Nhà trẻ (18 – 36 tháng)'],
                ['infant', 'Lớp Mầm Cháo (6 – 18 tháng)']
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTplAgeFilter(key)}
                  style={{
                    minHeight: 40,
                    padding: '7px 14px',
                    borderRadius: 999,
                    border: tplAgeFilter === key ? '2px solid #15803D' : '1.5px solid #94A3B8',
                    background: tplAgeFilter === key ? '#15803D' : '#FFFFFF',
                    color: tplAgeFilter === key ? '#FFFFFF' : '#0F172A',
                    fontWeight: 700,
                    fontSize: 14,
                    cursor: 'pointer'
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {[
                ['all', 'Tất cả Khung Pháp lý'],
                ['full_boarding_breakfast', 'Bán trú cả ngày (Có ăn sáng)'],
                ['standard_moet', 'Chuẩn 01/VBHN-BGDĐT (Không ăn sáng)']
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTplScheduleFilter(key)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    minHeight: 40,
                    padding: '7px 13px',
                    borderRadius: 999,
                    border: tplScheduleFilter === key ? '2px solid #0F172A' : '1.5px solid #94A3B8',
                    background: tplScheduleFilter === key ? '#0F172A' : '#FFFFFF',
                    color: tplScheduleFilter === key ? '#FFFFFF' : '#0F172A',
                    fontWeight: 700,
                    fontSize: 13.5,
                    cursor: 'pointer'
                  }}
                >
                  <Icon name="scale" size={15} /> {label}
                </button>
              ))}
            </div>
          </div>

          {filteredTemplates.length === 0 ? (
            <section className="content-card" style={{ padding: 28, textAlign: 'center', color: '#1E293B', fontSize: 15 }}>
              Chưa có Bộ Thực đơn Tuần Mẫu nào thuộc nhóm độ tuổi đang chọn.
            </section>
          ) : (
            filteredTemplates.map((tpl) => (
              <section key={tpl._id} className="content-card" style={{ padding: '20px 22px', background: '#FFFFFF', border: '1.5px solid #CBD5E1' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap', marginBottom: 14 }}>
                  <div style={{ flex: '1 1 480px' }}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                      <span className="na-badge na-badge-green">
                        MẪU MẶC ĐỊNH · {tpl.code}
                      </span>
                      <span className="na-badge na-badge-amber">
                        {TARGET_AGE_LABELS_VI[tpl.targetAgeGroup] || tpl.targetAgeGroup}
                      </span>
                      <span className="na-badge na-badge-slate">
                        {SEASON_LABELS_VI[tpl.season] || tpl.season}
                      </span>
                      {tpl.dietaryRegime && (
                        <span className="na-badge na-badge-green">
                          {stripLeadingEmoji(DIETARY_REGIME_SHORT_LABELS_VI[tpl.dietaryRegime] || tpl.dietaryRegime)}
                        </span>
                      )}
                      {tpl.region && tpl.region !== 'all_regions' && (
                        <span className="na-badge na-badge-blue">
                          <Icon name="mapPin" size={14} /> {REGION_LABELS_VI[tpl.region] || tpl.region}
                        </span>
                      )}
                      <span className="na-badge na-badge-amber">
                        <Icon name="scale" size={14} />{' '}
                        {tpl.mealScheduleMode === 'standard_moet'
                          ? 'Chuẩn 01/VBHN-BGDĐT (Trưa + Phụ)'
                          : 'Bán trú Cả ngày (Có ăn sáng)'}
                      </span>
                    </div>
                    <h2 style={{ margin: '0 0 6px', fontSize: 20, fontWeight: 800, color: '#0F172A' }}>{tpl.name}</h2>
                    <p style={{ margin: 0, fontSize: 15, color: '#1E293B', lineHeight: 1.55 }}>{tpl.description}</p>
                    {tpl.nutritionGoalNote && (
                      <p style={{ margin: '6px 0 0', fontSize: 14.5, color: '#14532D', fontWeight: 700 }}>
                        Mục tiêu: {stripLeadingEmoji(tpl.nutritionGoalNote)}
                      </p>
                    )}
                    {tpl.legalCitationSummary && (
                      <p style={{ margin: '4px 0 0', fontSize: 14, color: '#0F172A', fontWeight: 700 }}>
                        Căn cứ pháp lý: {tpl.legalCitationSummary}
                      </p>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button type="button" className="na-btn na-btn-outline" onClick={() => openEditTemplate(tpl)}>
                      <Icon name="edit" size={16} /> Chỉnh sửa Thực đơn Mẫu
                    </button>
                    <button
                      type="button"
                      className="na-btn na-btn-danger-outline"
                      onClick={() => handleDeleteTemplate(tpl)}
                    >
                      <Icon name="trash" size={16} /> Ngừng áp dụng
                    </button>
                  </div>
                </div>

                <div style={{ marginBottom: 14 }}>
                  <NutritionBalanceWidget
                    nutrition={tpl.averageNutrition}
                    targetGroup={tpl.targetAgeGroup}
                    mealScheduleMode={tpl.mealScheduleMode || 'full_boarding_breakfast'}
                    onOpenLegalReference={() => setLegalModalOpen(true)}
                    title="TRUNG BÌNH DINH DƯỠNG MỖI NGÀY TRONG TUẦN"
                  />
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))',
                    gap: 12
                  }}
                >
                  {DAY_DEFS.map(({ key, label }) => {
                    const day = (tpl.days || []).find((d) => d.dayOfWeek === key) || {};
                    const joinNames = (arr = []) => arr.map((x) => x.dishName).filter(Boolean).join(', ') || '—';
                    return (
                      <div
                        key={key}
                        style={{
                          background: '#F8FAFC',
                          border: '1.5px solid #CBD5E1',
                          borderRadius: 12,
                          padding: '12px 14px',
                          fontSize: 14
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingBottom: 6, borderBottom: '1px solid #CBD5E1' }}>
                          <strong style={{ color: '#0F172A', fontSize: 15 }}>{label}</strong>
                          <span style={{ fontWeight: 800, color: '#14532D', fontSize: 14.5 }}>{day.totalCalories || 0} Kcal</span>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, color: '#0F172A', lineHeight: 1.5 }}>
                          <div><strong>Sáng:</strong> {joinNames(day.breakfast?.items)}</div>
                          <div><strong>Phụ 9h:</strong> {joinNames(day.morningSnack?.items)}</div>
                          <div>
                            <strong>Trưa:</strong>{' '}
                            {[
                              ...((day.lunch?.mainDishes || []).map((x) => x.dishName)),
                              ...((day.lunch?.stirFryDishes || []).map((x) => x.dishName)),
                              ...((day.lunch?.soupDishes || []).map((x) => x.dishName)),
                              ...((day.lunch?.desserts || []).map((x) => x.dishName))
                            ].filter(Boolean).join(' · ') || '—'}
                          </div>
                          <div><strong>Xế:</strong> {joinNames(day.afternoonSnack?.items)}</div>
                        </div>
                        <div style={{ marginTop: 10, paddingTop: 7, borderTop: '1px dashed #CBD5E1', fontSize: 13, color: '#1E293B', fontWeight: 700 }}>
                          Đạm {day.totalProtein || 0}g · Béo {day.totalFat || 0}g · Bột {day.totalCarbs || 0}g
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      ) : (
        /* ==============================================================
           TAB 3: BẢNG NGUYÊN LIỆU DINH DƯỠNG CHUẨN (TRÊN 100G) — PHÂN TRANG 15 DÒNG
           ============================================================== */
        <section className="content-card" style={{ padding: '20px 22px', background: '#FFFFFF', border: '1.5px solid #CBD5E1' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
                Bảng Thành phần Thực phẩm Việt Nam Chuẩn (trên 100g phần ăn được — Bộ Y tế 2017)
              </h2>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 4, fontSize: 14, color: '#14532D', fontWeight: 700 }}>
                <Icon name="scale" size={16} />
                <span>Căn cứ: Bảng Thành phần Thực phẩm Việt Nam — Viện Dinh dưỡng Quốc gia, Bộ Y tế (cập nhật 2017). Có tính Tỷ lệ thải bỏ (%) khi đi chợ.</span>
              </div>
            </div>
            <input
              type="search"
              placeholder="Tìm nguyên liệu (cá hồi, gạo, bí đỏ...)"
              value={ingSearch}
              onChange={(e) => {
                setIngSearch(e.target.value);
                setIngPage(1);
              }}
              style={{
                minWidth: 260,
                minHeight: 42,
                padding: '8px 13px',
                borderRadius: 10,
                border: '1.5px solid #94A3B8',
                background: '#FFFFFF',
                color: '#0F172A',
                fontSize: 15
              }}
            />
          </div>

          {filteredIngredients.length === 0 ? (
            <div className="finance-empty-box" style={{ padding: '26px 20px', textAlign: 'center' }}>
              <strong style={{ fontSize: 16, color: '#0F172A' }}>Không tìm thấy nguyên liệu chuẩn phù hợp</strong>
            </div>
          ) : (
            <>
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table" style={{ width: '100%', fontSize: 14.5 }}>
                  <thead>
                    <tr>
                      <th>Mã chuẩn</th>
                      <th>Tên nguyên liệu</th>
                      <th>Nhóm thực phẩm</th>
                      <th>% Thải bỏ</th>
                      <th>Kcal / 100g</th>
                      <th>Đạm · Béo · Bột</th>
                      <th>Canxi · Sắt · Xơ</th>
                      <th>Dị nguyên</th>
                      <th style={{ position: 'sticky', right: 0, background: '#FAF2DD', zIndex: 2, boxShadow: '-4px 0 8px rgba(15, 23, 42, 0.06)' }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedIngredients.map((ing) => (
                      <tr key={ing._id}>
                        <td><code style={{ fontSize: 13.5, fontWeight: 700, color: '#0F172A' }}>{ing.code}</code></td>
                        <td>
                          <strong style={{ fontSize: 15, color: '#0F172A' }}>{ing.name}</strong>
                          <div style={{ fontSize: 13, color: '#334155', fontWeight: 600 }}>
                            ĐVT: {formatUnitVi(ing.unit, ing.name)} · {ing.legalSourceCode ? 'Bộ Y tế 2017' : 'Chuẩn'}
                          </div>
                        </td>
                        <td style={{ color: '#0F172A', fontWeight: 600 }}>{INGREDIENT_CATEGORIES_VI[ing.category] || ing.category}</td>
                        <td><strong style={{ color: '#0F172A' }}>{ing.refusePct ? `${ing.refusePct}%` : '0%'}</strong></td>
                        <td><strong style={{ color: '#14532D', fontSize: 15 }}>{ing.caloriesPer100g || 0} Kcal</strong></td>
                        <td style={{ whiteSpace: 'nowrap', color: '#0F172A', fontWeight: 600 }}>
                          P {ing.proteinPer100g || 0}g · L {ing.fatPer100g || 0}g · G {ing.carbsPer100g || 0}g
                        </td>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 14, color: '#1E293B' }}>
                          Ca {ing.calciumMgPer100g || 0}mg · Fe {ing.ironMgPer100g || 0}mg · Xơ {ing.fiberPer100g || 0}g
                        </td>
                        <td style={{ fontWeight: 600, color: (ing.allergens || []).length > 0 ? '#991B1B' : '#14532D' }}>
                          {(ing.allergens || []).length > 0
                            ? ing.allergens.map((al) => ALLERGEN_LABELS_VI[al] || al).join(', ')
                            : 'An toàn'}
                        </td>
                        <td style={{ position: 'sticky', right: 0, background: '#FFFFFF', zIndex: 1, boxShadow: '-4px 0 8px rgba(15, 23, 42, 0.06)' }}>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              type="button"
                              className="na-btn na-btn-outline"
                              style={{ minHeight: 36, padding: '5px 11px', fontSize: 13.5 }}
                              onClick={() => openEditIng(ing)}
                            >
                              Sửa
                            </button>
                            <button
                              type="button"
                              className="na-btn na-btn-danger-outline"
                              style={{ minHeight: 36, padding: '5px 11px', fontSize: 13.5 }}
                              onClick={() => handleDeleteIng(ing)}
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

              {totalIngPages > 1 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 18, paddingTop: 14, borderTop: '1px solid #CBD5E1' }}>
                  <span style={{ fontSize: 14.5, color: '#1E293B', fontWeight: 700 }}>
                    Hiển thị {(safeIngPage - 1) * ING_PAGE_SIZE + 1}–{Math.min(safeIngPage * ING_PAGE_SIZE, filteredIngredients.length)} / {filteredIngredients.length} nguyên liệu chuẩn
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button
                      type="button"
                      className="na-btn na-btn-outline"
                      disabled={safeIngPage <= 1}
                      onClick={() => setIngPage((p) => Math.max(1, p - 1))}
                    >
                      <Icon name="chevronLeft" size={16} /> Trang trước
                    </button>
                    <span style={{ fontSize: 14.5, fontWeight: 800, color: '#0F172A', padding: '0 8px' }}>
                      Trang {safeIngPage} / {totalIngPages}
                    </span>
                    <button
                      type="button"
                      className="na-btn na-btn-outline"
                      disabled={safeIngPage >= totalIngPages}
                      onClick={() => setIngPage((p) => Math.min(totalIngPages, p + 1))}
                    >
                      Trang sau <Icon name="chevronRight" size={16} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* =====================================================================
          MODAL 1: THÊM / SỬA MÓN ĂN CHUẨN KINDEXA (STICKY HEADER & FOOTER)
         ===================================================================== */}
      {dishModalOpen &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !savingDish) {
                setModalError('');
                setDishModalOpen(false);
              }
            }}
          >
            <form
              className="content-card student-form"
              role="dialog"
              aria-modal="true"
              aria-label="Cập nhật món ăn chuẩn hệ thống"
              onSubmit={handleSaveDish}
              style={{
                maxWidth: 840,
                width: '95%',
                maxHeight: 'min(90dvh, 880px)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                padding: 0
              }}
            >
              {/* HEADER CỐ ĐỊNH */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '18px 24px 14px',
                  borderBottom: '1px solid #E5D8B4',
                  background: '#FFFDF8',
                  flexShrink: 0
                }}
              >
                <div>
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#1E6A34', textTransform: 'uppercase' }}>
                    KHO MÓN ĂN CHUẨN TOÀN HỆ THỐNG
                  </span>
                  <h2 style={{ margin: '2px 0 0', color: '#21365A', fontSize: 19 }}>
                    {editingDish ? `Chỉnh sửa món chuẩn: ${editingDish.name}` : 'Thêm Món ăn Chuẩn mới vào Kho Kindexa'}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng hộp thoại"
                  disabled={savingDish}
                  onClick={() => {
                    setModalError('');
                    setDishModalOpen(false);
                  }}
                >
                  ✕
                </button>
              </div>

              {/* BODY CUỘN MƯỢT */}
              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                {modalError && (
                  <div className="form-error" role="alert" style={{ margin: 0 }}>
                    {modalError}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
                  <div style={{ gridColumn: 'span 2', minWidth: 0 }}>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Tên món ăn chuẩn *</label>
                    <input
                      type="text"
                      required
                      value={dishForm.name}
                      onChange={(e) => setDishForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="VD: Cháo cá hồi bí đỏ phô mai"
                      style={INPUT_STYLE}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Nhóm bữa ăn *</label>
                    <select
                      value={dishForm.category}
                      onChange={(e) => setDishForm((p) => ({ ...p, category: e.target.value }))}
                      style={SELECT_STYLE}
                    >
                      {Object.entries(DISH_CATEGORY_LABELS_VI).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>
                      Khẩu phần 1 bé (g) {dishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishComputed.rows.length > 0 ? '(tự cộng)' : ''}
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={800}
                      readOnly={dishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishComputed.rows.length > 0}
                      value={
                        dishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishComputed.rows.length > 0
                          ? liveDishComputed.servingSizeGram
                          : dishForm.servingSizeGram
                      }
                      onChange={(e) => setDishForm((p) => ({ ...p, servingSizeGram: Number(e.target.value) || 100 }))}
                      style={{
                        ...INPUT_STYLE,
                        background:
                          dishForm.nutritionSourceMode === 'auto_from_ingredients' && liveDishComputed.rows.length > 0
                            ? '#F5EED8'
                            : '#FFFDF9'
                      }}
                    />
                  </div>
                </div>

                {/* CHẾ ĐỘ TÍNH HÀM LƯỢNG DINH DƯỠNG */}
                <div style={{ background: '#FAF2DD', border: '1px solid #E2D4AA', borderRadius: 12, padding: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                    <strong style={{ fontSize: 13, color: '#21365A' }}>Phương thức tính Hàm lượng Dinh dưỡng (trên 1 suất trẻ):</strong>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => setDishForm((p) => ({ ...p, nutritionSourceMode: 'auto_from_ingredients' }))}
                        style={{
                          padding: '5px 11px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                          border: dishForm.nutritionSourceMode === 'auto_from_ingredients' ? '1.5px solid #237B3D' : '1px solid #D8CA9E',
                          background: dishForm.nutritionSourceMode === 'auto_from_ingredients' ? '#E6F5D0' : '#FFFDF8',
                          color: '#1E6A34',
                          cursor: 'pointer'
                        }}
                      >
                        Tự động tính từ định lượng nguyên liệu
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDishForm((p) => ({
                            ...p,
                            nutritionSourceMode: 'manual',
                            calories: liveDishComputed.rows.length > 0 ? liveDishComputed.calories : p.calories,
                            protein: liveDishComputed.rows.length > 0 ? liveDishComputed.protein : p.protein,
                            fat: liveDishComputed.rows.length > 0 ? liveDishComputed.fat : p.fat,
                            carbs: liveDishComputed.rows.length > 0 ? liveDishComputed.carbs : p.carbs
                          }))
                        }
                        style={{
                          padding: '5px 11px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                          border: dishForm.nutritionSourceMode === 'manual' ? '1.5px solid #237B3D' : '1px solid #D8CA9E',
                          background: dishForm.nutritionSourceMode === 'manual' ? '#E6F5D0' : '#FFFDF8',
                          color: '#21365A',
                          cursor: 'pointer'
                        }}
                      >
                        Nhập / Chỉnh tay Kcal – P – L – G
                      </button>
                    </div>
                  </div>

                  {/* BẢNG ĐỊNH LƯỢNG NGUYÊN LIỆU 1 SUẤT (CHỐNG TRÙNG LẶP NGUYÊN LIỆU) */}
                  <div style={{ marginBottom: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#465B43' }}>
                        Thành phần nguyên liệu cho 1 suất ăn của bé ({dishForm.ingredients.length} nguyên liệu):
                      </span>
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        disabled={dishForm.ingredients.length >= ingredients.length}
                        onClick={handleAddIngredientRow}
                      >
                        + Thêm dòng nguyên liệu
                      </button>
                    </div>

                    {dishForm.ingredients.length === 0 ? (
                      <div style={{ fontSize: 12, color: '#5C6F56', padding: '8px 10px', borderRadius: 8, background: '#FFFDF8', border: '1px dashed #D8CA9E' }}>
                        Bấm <strong>&ldquo;+ Thêm dòng nguyên liệu&rdquo;</strong> để hệ thống tự nhân Kcal, Đạm, Béo, Tinh bột theo Bảng Dinh dưỡng 100g.
                      </div>
                    ) : (
                      dishForm.ingredients.map((row, idx) => {
                        const matchedRow = liveDishComputed.rows.find((r) => r.rowIndex === idx);
                        const usedByOthers = new Set(
                          dishForm.ingredients
                            .filter((_, i) => i !== idx)
                            .map((r) => String(r.ingredientId))
                        );
                        return (
                          <div
                            key={`${row.ingredientId}-${idx}`}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'minmax(180px, 2.2fr) minmax(80px, 0.9fr) auto minmax(140px, 1.5fr) auto',
                              gap: 8,
                              alignItems: 'center',
                              marginBottom: 6
                            }}
                          >
                            <select
                              value={row.ingredientId}
                              onChange={(e) => {
                                const nextIng = ingredients.find((i) => String(i._id) === e.target.value);
                                setDishForm((p) => {
                                  const next = [...p.ingredients];
                                  next[idx] = { ...next[idx], ingredientId: e.target.value, unit: nextIng?.unit || 'g' };
                                  return { ...p, ingredients: next };
                                });
                              }}
                              style={{ ...SELECT_STYLE, minHeight: 34, padding: '6px 30px 6px 9px', fontSize: 12.5 }}
                            >
                              {ingredients.map((ing) => (
                                <option key={ing._id} value={ing._id} disabled={usedByOthers.has(String(ing._id))}>
                                  {ing.name} ({ing.caloriesPer100g} Kcal/100g)
                                </option>
                              ))}
                            </select>
                            <input
                              type="number"
                              step="0.1"
                              min="0.1"
                              value={row.quantity}
                              onChange={(e) =>
                                setDishForm((p) => {
                                  const next = [...p.ingredients];
                                  next[idx] = { ...next[idx], quantity: Number(e.target.value) };
                                  return { ...p, ingredients: next };
                                })
                              }
                              style={{ ...INPUT_STYLE, minHeight: 34, padding: '6px 9px', fontSize: 12.5 }}
                            />
                            <span style={{ fontSize: 12, fontWeight: 700, color: '#58677E', minWidth: 28 }}>
                              {formatUnitVi(row.unit, matchedRow?.ingredientName)}
                            </span>
                            <span style={{ fontSize: 11.5, color: '#1E6A34', fontWeight: 600 }}>
                              {matchedRow ? `${matchedRow.calories} Kcal · P ${matchedRow.protein}g · L ${matchedRow.fat}g · G ${matchedRow.carbs}g` : '—'}
                            </span>
                            <button
                              type="button"
                              aria-label="Xóa dòng nguyên liệu"
                              onClick={() =>
                                setDishForm((p) => ({
                                  ...p,
                                  ingredients: p.ingredients.filter((_, i) => i !== idx)
                                }))
                              }
                              style={{ background: 'none', border: 'none', color: '#B91C1C', cursor: 'pointer', fontWeight: 800, padding: '4px 6px' }}
                            >
                              ✕
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {dishForm.nutritionSourceMode === 'manual' && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, marginTop: 8 }}>
                      {[
                        ['calories', 'Năng lượng (Kcal)'],
                        ['protein', 'Chất đạm P (g)'],
                        ['fat', 'Chất béo L (g)'],
                        ['carbs', 'Tinh bột G (g)']
                      ].map(([field, label]) => (
                        <div key={field}>
                          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 3 }}>{label}</label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            value={dishForm[field]}
                            onChange={(e) => setDishForm((p) => ({ ...p, [field]: Number(e.target.value) || 0 }))}
                            style={{ ...INPUT_STYLE, minHeight: 34, padding: '6px 9px' }}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <NutritionBalanceWidget
                  mode="dish"
                  nutrition={effectiveDishPreviewNutrition}
                  title="BIỂU ĐỒ HÀM LƯỢNG DINH DƯỠNG 1 KHẨU PHẦN BÉ"
                />

                {/* CẢNH BÁO DỊ NGUYÊN TRỰC QUAN */}
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6, color: '#21365A' }}>
                    Cảnh báo dị nguyên thực phẩm (tự động nhận diện từ nguyên liệu &amp; chọn bổ sung):
                  </label>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {Object.entries(ALLERGEN_LABELS_VI).map(([code, label]) => {
                      const isAuto = dishForm.nutritionSourceMode === 'auto_from_ingredients' && autoDetectedAllergenSet.has(code);
                      const isChecked = isAuto || dishForm.allergens.includes(code);
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => {
                            if (!isAuto) toggleDishAllergen(code);
                          }}
                          style={{
                            padding: '4px 10px',
                            borderRadius: 999,
                            fontSize: 11.5,
                            fontWeight: isChecked ? 700 : 500,
                            border: isChecked ? '1.5px solid #DC2626' : '1px solid #D8CA9E',
                            background: isChecked ? '#FEE2E2' : '#FFFDF8',
                            color: isChecked ? '#991B1B' : '#475569',
                            cursor: isAuto ? 'default' : 'pointer'
                          }}
                        >
                          {isChecked ? '✓ ' : ''}{label}{isAuto ? ' (tự động)' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Điểm nhấn dinh dưỡng (hiển thị cho Trường &amp; Phụ huynh)</label>
                    <textarea
                      rows={2}
                      value={dishForm.nutritionQualityNote}
                      onChange={(e) => setDishForm((p) => ({ ...p, nutritionQualityNote: e.target.value }))}
                      placeholder="VD: Giàu DHA, Canxi và Beta-Carotene tự nhiên..."
                      style={{ ...INPUT_STYLE, minHeight: 62 }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Quy cách sơ chế &amp; cách nấu chuẩn mầm non</label>
                    <textarea
                      rows={2}
                      value={dishForm.recipe}
                      onChange={(e) => setDishForm((p) => ({ ...p, recipe: e.target.value }))}
                      placeholder="VD: Cá hồi lọc sạch xương 100%, ninh nhừ cháo tỷ lệ 1:8..."
                      style={{ ...INPUT_STYLE, minHeight: 62 }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Hướng dẫn sơ chế sạch / khử tanh (Tùy chọn)</label>
                    <input
                      type="text"
                      value={dishForm.prepInstructions}
                      onChange={(e) => setDishForm((p) => ({ ...p, prepInstructions: e.target.value }))}
                      placeholder="Để trống hệ thống sẽ tự sinh hướng dẫn chuẩn VSATTP..."
                      style={INPUT_STYLE}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Lưu ý kiểm thực &amp; phòng ngộ độc (Tùy chọn)</label>
                    <input
                      type="text"
                      value={dishForm.foodSafetyNote}
                      onChange={(e) => setDishForm((p) => ({ ...p, foodSafetyNote: e.target.value }))}
                      placeholder="VD: Kiểm tra kỹ khoai tây không mọc mầm / trứng chín 100%..."
                      style={INPUT_STYLE}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6, color: '#21365A' }}>
                    Chế độ dinh dưỡng phù hợp (phục vụ thuật toán Tự động xếp thực đơn):
                  </label>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {DIETARY_REGIME_OPTIONS.map((opt) => {
                      const picked = (dishForm.suitableDietModes || []).includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setDishForm((p) => {
                              const cur = p.suitableDietModes || [];
                              const next = cur.includes(opt.value)
                                ? cur.filter((x) => x !== opt.value)
                                : [...cur, opt.value];
                              return { ...p, suitableDietModes: next.length ? next : ['balanced'] };
                            })
                          }
                          style={{
                            padding: '4px 10px',
                            borderRadius: 999,
                            fontSize: 11.5,
                            fontWeight: picked ? 700 : 500,
                            border: picked ? '1.5px solid #237B3D' : '1px solid #D8CA9E',
                            background: picked ? '#E6F5D0' : '#FFFDF8',
                            color: picked ? '#1E6A34' : '#475569',
                            cursor: 'pointer'
                          }}
                        >
                          {picked ? '✓ ' : ''}{opt.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* FOOTER CỐ ĐỊNH */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  alignItems: 'center',
                  gap: 10,
                  padding: '13px 24px',
                  borderTop: '1px solid #E5D8B4',
                  background: '#FAF3DF',
                  flexShrink: 0
                }}
              >
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={savingDish}
                  onClick={() => {
                    setModalError('');
                    setDishModalOpen(false);
                  }}
                >
                  Hủy bỏ
                </button>
                <button type="submit" className="button button-primary" disabled={savingDish}>
                  {savingDish ? 'Đang lưu...' : editingDish ? '✓ Lưu cập nhật Món chuẩn' : '✓ Thêm vào Kho Món ăn Chuẩn'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* =====================================================================
          MODAL 2: TẠO / CHỈNH SỬA BỘ THỰC ĐƠN TUẦN MẪU MẶC ĐỊNH (STICKY HEADER & FOOTER)
         ===================================================================== */}
      {tplModalOpen &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !savingTpl) {
                setModalError('');
                setTplModalOpen(false);
              }
            }}
          >
            <form
              className="content-card student-form"
              role="dialog"
              aria-modal="true"
              aria-label="Thiết kế Bộ Thực đơn Tuần Mẫu Mặc định"
              onSubmit={handleSaveTemplate}
              style={{
                maxWidth: 980,
                width: '96%',
                maxHeight: 'min(92dvh, 900px)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                padding: 0
              }}
            >
              {/* HEADER CỐ ĐỊNH */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '18px 24px 14px',
                  borderBottom: '1px solid #E5D8B4',
                  background: '#FFFDF8',
                  flexShrink: 0
                }}
              >
                <div>
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#1E6A34' }}>BỘ THỰC ĐƠN MẶC ĐỊNH TOÀN HỆ THỐNG</span>
                  <h2 style={{ margin: '2px 0 0', color: '#21365A', fontSize: 19 }}>
                    {editingTpl ? `Chỉnh sửa: ${editingTpl.name}` : 'Thiết kế Bộ Thực đơn Tuần Mẫu Mặc định'}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng hộp thoại"
                  disabled={savingTpl}
                  onClick={() => {
                    setModalError('');
                    setTplModalOpen(false);
                  }}
                >
                  ✕
                </button>
              </div>

              {/* BODY CUỘN MƯỢT */}
              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 13 }}>
                {modalError && (
                  <div className="form-error" role="alert" style={{ margin: 0 }}>
                    {modalError}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 12 }}>
                  <div style={{ minWidth: 0 }}>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Tên Bộ Thực đơn Tuần Mẫu *</label>
                    <input
                      type="text"
                      required
                      value={tplForm.name}
                      onChange={(e) => setTplForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="VD: Thực đơn Mẫu giáo Chuẩn Xuân – Hè"
                      style={INPUT_STYLE}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Độ tuổi khoa học</label>
                    <select
                      value={tplForm.targetAgeGroup}
                      onChange={(e) => setTplForm((p) => ({ ...p, targetAgeGroup: e.target.value }))}
                      style={SELECT_STYLE}
                    >
                      {EXTENDED_AGE_GROUP_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Chế độ dinh dưỡng</label>
                    <select
                      value={tplForm.dietaryRegime || 'balanced'}
                      onChange={(e) => setTplForm((p) => ({ ...p, dietaryRegime: e.target.value }))}
                      style={SELECT_STYLE}
                    >
                      {DIETARY_REGIME_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Mùa thực đơn</label>
                    <select
                      value={tplForm.season}
                      onChange={(e) => setTplForm((p) => ({ ...p, season: e.target.value }))}
                      style={SELECT_STYLE}
                    >
                      <option value="spring_summer">Mùa Xuân – Hè</option>
                      <option value="autumn_winter">Mùa Thu – Đông</option>
                      <option value="all_year">Quanh năm</option>
                    </select>
                  </div>
                </div>

                {/* THANH TỰ ĐỘNG XẾP THỰC ĐƠN NGẪU NHIÊN HỢP LÝ (CHUẨN KHOA HỌC & SẠCH XUNG ĐỘT) */}
                <div
                  style={{
                    background: 'linear-gradient(180deg, #F4FBE8 0%, #EBF7D8 100%)',
                    border: '1.5px solid #BCE096',
                    borderRadius: 12,
                    padding: '12px 15px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap'
                  }}
                >
                  <div style={{ flex: '1 1 420px' }}>
                    <strong style={{ fontSize: 15, color: '#14532D', display: 'flex', alignItems: 'center', gap: 7 }}>
                      <Icon name="sparkles" size={17} />
                      <span>Tự động xếp thực đơn ngẫu nhiên hợp lý (Chuẩn Dinh dưỡng Nhi khoa &amp; 0 Tương kỵ)</span>
                    </strong>
                    <span style={{ fontSize: 14, color: '#1E293B', lineHeight: 1.5, display: 'block', marginTop: 3 }}>
                      Tự động chọn món 5 ngày theo đúng <strong>Độ tuổi + Chế độ dinh dưỡng + Mùa</strong> đang chọn ở trên, xoay vòng đạm không trùng lặp và loại trừ 100% cặp món kỵ nhau.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="na-btn na-btn-primary"
                    disabled={autoGeneratingTpl || savingTpl}
                    onClick={handleAutoGenerateTemplatePlan}
                  >
                    <Icon name="sparkles" size={17} />
                    <span>{autoGeneratingTpl ? 'Đang tính toán...' : 'Tự động chọn món hợp lý (Đổi phương án)'}</span>
                  </button>
                </div>

                {/* CẢNH BÁO TƯƠNG KỴ THỰC PHẨM / NGỘ ĐỘC TRỰC TIẾP TRONG LÚC XẾP MÓN */}
                {(liveTemplateCompatibility.hardBlocks.length > 0 || liveTemplateCompatibility.cautions.length > 0) && (
                  <div
                    style={{
                      padding: '11px 14px',
                      borderRadius: 12,
                      background: liveTemplateCompatibility.hardBlocks.length > 0 ? '#FEF2F2' : '#FFFBEB',
                      border: `1.5px solid ${liveTemplateCompatibility.hardBlocks.length > 0 ? '#FCA5A5' : '#FCD34D'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5
                    }}
                  >
                    <strong style={{ fontSize: 12.8, color: liveTemplateCompatibility.hardBlocks.length > 0 ? '#991B1B' : '#92400E' }}>
                      {liveTemplateCompatibility.hardBlocks.length > 0
                        ? `Phát hiện ${liveTemplateCompatibility.hardBlocks.length} xung đột kỵ thực phẩm / độ tuổi cần đổi món trước khi lưu:`
                        : `Lưu ý cân chỉnh tiêu hóa & hấp thu vi chất (${liveTemplateCompatibility.cautions.length} mục):`}
                    </strong>
                    {liveTemplateCompatibility.hardBlocks.map((item, idx) => (
                      <div key={`hb-${idx}`} style={{ fontSize: 12.2, color: '#991B1B', fontWeight: 600 }}>
                        • <strong>[{item.dayLabel}]</strong> {item.message}
                      </div>
                    ))}
                    {liveTemplateCompatibility.cautions.slice(0, 4).map((item, idx) => (
                      <div key={`ct-${idx}`} style={{ fontSize: 12, color: '#92400E' }}>
                        • <strong>[{item.dayLabel}]</strong> {item.message}
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
                  <input
                    type="text"
                    value={tplForm.description}
                    onChange={(e) => setTplForm((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Mô tả ngắn định hướng thực đơn..."
                    style={INPUT_STYLE}
                  />
                  <input
                    type="text"
                    value={tplForm.nutritionGoalNote}
                    onChange={(e) => setTplForm((p) => ({ ...p, nutritionGoalNote: e.target.value }))}
                    placeholder="Mục tiêu dinh dưỡng (VD: Đạt 780–860 Kcal/ngày, giàu DHA & Canxi)"
                    style={INPUT_STYLE}
                  />
                </div>

                <NutritionBalanceWidget
                  nutrition={liveWeekAvgNutrition}
                  targetGroup={tplForm.targetAgeGroup}
                  title="TỔNG HỢP TRUNG BÌNH CẢ TUẦN ĐANG THIẾT KẾ"
                />

                {/* TAB THỨ HAI -> THỨ SÁU + TÌM NHANH MÓN */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flex: '1 1 520px' }}>
                    {DAY_DEFS.map(({ key, label }) => {
                      const dayPreview = liveDaySummariesByKey[key] || { calories: 0 };
                      const active = activePlanDay === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setActivePlanDay(key)}
                          style={{
                            flex: '1 1 110px',
                            padding: '8px 10px',
                            borderRadius: 10,
                            border: active ? '2px solid #237B3D' : '1px solid #DFD1A7',
                            background: active ? '#E6F5D0' : '#FFFDF8',
                            color: '#21365A',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          <div>{label}</div>
                          <small style={{ color: '#1E6A34', fontWeight: 800 }}>{dayPreview.calories} Kcal</small>
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="search"
                    value={tplDishSearch}
                    onChange={(e) => setTplDishSearch(e.target.value)}
                    placeholder="Tìm nhanh món trong kho..."
                    style={{ ...INPUT_STYLE, width: 220, flex: '0 1 220px' }}
                  />
                </div>

                <NutritionBalanceWidget
                  variant="compact"
                  nutrition={liveActiveDayNutrition}
                  targetGroup={tplForm.targetAgeGroup}
                />

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {MEAL_SLOTS.map((slot) => {
                    const q = tplDishSearch.trim().toLocaleLowerCase('vi-VN');
                    const selectedIds = tplForm.plan[activePlanDay]?.[slot.key] || [];
                    const candidates = dishes.filter(
                      (d) =>
                        slot.cats.includes(d.category) &&
                        (!q || selectedIds.includes(String(d._id)) || String(d.name || '').toLocaleLowerCase('vi-VN').includes(q))
                    );
                    return (
                      <div
                        key={slot.key}
                        style={{
                          background: '#FFFDF8',
                          border: '1px solid #E4D8B4',
                          borderRadius: 10,
                          padding: '10px 12px'
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: 12.5, color: '#21365A', marginBottom: 6 }}>
                          {slot.label} ({selectedIds.length} món đã chọn)
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {candidates.map((dish) => {
                            const picked = selectedIds.includes(String(dish._id));
                            return (
                              <div
                                key={dish._id}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  borderRadius: 999,
                                  border: picked ? '1.5px solid #237B3D' : '1px solid #DFD1A7',
                                  background: picked ? '#237B3D' : '#FAF3E0',
                                  overflow: 'hidden'
                                }}
                              >
                                <button
                                  type="button"
                                  onClick={() => toggleTemplateDish(activePlanDay, slot.key, dish._id)}
                                  style={{
                                    padding: '5px 8px 5px 10px',
                                    border: 'none',
                                    background: 'transparent',
                                    fontSize: 12,
                                    fontWeight: picked ? 700 : 500,
                                    color: picked ? '#FFFFFF' : '#21365A',
                                    cursor: 'pointer'
                                  }}
                                >
                                  {picked ? '✓ ' : '+ '}{dish.name} ({dish.calories} Kcal)
                                </button>
                                <button
                                  type="button"
                                  title={`Xem cách nấu & món kỵ của ${dish.name}`}
                                  onClick={() => setDetailDish(dish)}
                                  style={{
                                    padding: '5px 8px 5px 5px',
                                    border: 'none',
                                    borderLeft: picked ? '1px solid rgba(255,255,255,0.28)' : '1px solid #DFD1A7',
                                    background: 'transparent',
                                    color: picked ? '#E6F5D0' : '#1E6A34',
                                    fontWeight: 900,
                                    fontFamily: 'Georgia, serif',
                                    fontStyle: 'italic',
                                    fontSize: 12,
                                    cursor: 'pointer'
                                  }}
                                >
                                  i
                                </button>
                              </div>
                            );
                          })}
                          {candidates.length === 0 && (
                            <small style={{ color: '#58677E' }}>Không có món khớp từ khóa tìm kiếm.</small>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* FOOTER CỐ ĐỊNH */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                  padding: '13px 24px',
                  borderTop: '1px solid #E5D8B4',
                  background: '#FAF3DF',
                  flexShrink: 0
                }}
              >
                <span style={{ fontSize: 12.5, color: '#1E6A34', fontWeight: 700 }}>
                  Trung bình tuần: {liveWeekAvgNutrition.calories} Kcal/ngày ({liveWeekAvgNutrition.activeDaysCount}/5 ngày có món)
                </span>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={savingTpl}
                    onClick={() => {
                      setModalError('');
                      setTplModalOpen(false);
                    }}
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={savingTpl || liveTemplateCompatibility.hardBlocks.length > 0}
                  >
                    {savingTpl ? 'Đang lưu...' : '✓ Lưu Bộ Thực đơn Tuần Mẫu'}
                  </button>
                </div>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* =====================================================================
          MODAL 3: THÊM / SỬA NGUYÊN LIỆU DINH DƯỠNG CHUẨN (TRÊN 100G)
         ===================================================================== */}
      {ingModalOpen &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !savingIng) {
                setModalError('');
                setIngModalOpen(false);
              }
            }}
          >
            <form
              className="content-card student-form"
              role="dialog"
              aria-modal="true"
              aria-label="Cập nhật nguyên liệu dinh dưỡng chuẩn 100g"
              onSubmit={handleSaveIng}
              style={{
                maxWidth: 600,
                width: '94%',
                maxHeight: 'min(90dvh, 760px)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                padding: 0
              }}
            >
              {/* HEADER CỐ ĐỊNH */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '18px 24px 14px',
                  borderBottom: '1px solid #E5D8B4',
                  background: '#FFFDF8',
                  flexShrink: 0
                }}
              >
                <div>
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#1E6A34' }}>BẢNG DINH DƯỠNG 100G CHUẨN HỆ THỐNG</span>
                  <h2 style={{ margin: '2px 0 0', color: '#21365A', fontSize: 18 }}>
                    {editingIng ? `Cập nhật nguyên liệu: ${editingIng.name}` : 'Thêm Nguyên liệu Dinh dưỡng Chuẩn (trên 100g)'}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng hộp thoại"
                  disabled={savingIng}
                  onClick={() => {
                    setModalError('');
                    setIngModalOpen(false);
                  }}
                >
                  ✕
                </button>
              </div>

              {/* BODY CUỘN MƯỢT */}
              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 13 }}>
                {modalError && (
                  <div className="form-error" role="alert" style={{ margin: 0 }}>
                    {modalError}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.2fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Tên nguyên liệu *</label>
                    <input
                      type="text"
                      required
                      value={ingForm.name}
                      onChange={(e) => setIngForm((p) => ({ ...p, name: e.target.value }))}
                      style={INPUT_STYLE}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Nhóm</label>
                    <select
                      value={ingForm.category}
                      onChange={(e) => setIngForm((p) => ({ ...p, category: e.target.value }))}
                      style={SELECT_STYLE}
                    >
                      {Object.entries(INGREDIENT_CATEGORIES_VI).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Đơn vị</label>
                    <select
                      value={ingForm.unit}
                      onChange={(e) => setIngForm((p) => ({ ...p, unit: e.target.value }))}
                      style={SELECT_STYLE}
                    >
                      <option value="g">g</option>
                      <option value="ml">ml</option>
                      <option value="piece">quả / cái</option>
                      <option value="box">hộp</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 10 }}>
                  {[
                    ['caloriesPer100g', 'Kcal / 100g'],
                    ['proteinPer100g', 'Đạm P (g)'],
                    ['fatPer100g', 'Béo L (g)'],
                    ['carbsPer100g', 'Bột G (g)'],
                    ['standardPrice', 'Giá chuẩn (k-đ/kg)']
                  ].map(([f, lbl]) => (
                    <div key={f}>
                      <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>{lbl}</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={ingForm[f]}
                        onChange={(e) => setIngForm((p) => ({ ...p, [f]: Number(e.target.value) || 0 }))}
                        style={INPUT_STYLE}
                      />
                    </div>
                  ))}
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    Dị nguyên gắn kèm nguyên liệu (nếu có):
                  </label>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {Object.entries(ALLERGEN_LABELS_VI).map(([code, label]) => {
                      const checked = (ingForm.allergens || []).includes(code);
                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => toggleIngAllergen(code)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: 999,
                            fontSize: 11.5,
                            fontWeight: checked ? 700 : 500,
                            border: checked ? '1.5px solid #DC2626' : '1px solid #D8CA9E',
                            background: checked ? '#FEE2E2' : '#FFFDF8',
                            color: checked ? '#991B1B' : '#475569',
                            cursor: 'pointer'
                          }}
                        >
                          {checked ? '✓ ' : ''}{label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* FOOTER CỐ ĐỊNH */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  alignItems: 'center',
                  gap: 10,
                  padding: '13px 24px',
                  borderTop: '1px solid #E5D8B4',
                  background: '#FAF3DF',
                  flexShrink: 0
                }}
              >
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={savingIng}
                  onClick={() => {
                    setModalError('');
                    setIngModalOpen(false);
                  }}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={savingIng}>
                  {savingIng ? 'Đang lưu...' : '✓ Lưu nguyên liệu chuẩn'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
      {/* MODAL CHI TIẾT KHOA HỌC, CÁCH NẤU & TƯƠNG KỴ MÓN ĂN — NÚT (i) */}
      <DishScientificDetailModal
        dish={detailDish}
        isOpen={Boolean(detailDish)}
        onClose={() => setDetailDish(null)}
        allDishes={dishes}
        masterIngredients={ingredients}
        onEditDish={(target) => openEditDish(target)}
      />
      <NutritionLegalReferenceModal
        isOpen={legalModalOpen}
        onClose={() => setLegalModalOpen(false)}
        customLegalDocs={legalDocs}
      />

      {/* MODAL XÁC NHẬN GỠ / XÓA TRONG ỨNG DỤNG THAY window.confirm (M-07) */}
      {confirmAction &&
        createPortal(
          <div className="account-modal-backdrop" role="presentation" style={{ zIndex: 1300 }}>
            <div
              className="account-modal-card"
              role="alertdialog"
              aria-modal="true"
              style={{ width: 'min(520px, 94vw)', padding: 0, overflow: 'hidden' }}
            >
              <div style={{ padding: '18px 22px', borderBottom: '1px solid #FECACA', background: '#FEF2F2', display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ color: '#DC2626', display: 'inline-flex' }}>
                  <Icon name="alertCircle" size={22} />
                </span>
                <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 800, color: '#991B1B' }}>
                  {confirmAction.title}
                </h3>
              </div>
              <div style={{ padding: '18px 22px', fontSize: 14.5, lineHeight: 1.55, color: '#1E293B' }}>
                {confirmAction.description}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '14px 22px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC' }}>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={confirmBusy}
                  onClick={() => setConfirmAction(null)}
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  className="button button-danger"
                  disabled={confirmBusy}
                  onClick={async () => {
                    setConfirmBusy(true);
                    try {
                      await confirmAction.onConfirm();
                      setConfirmAction(null);
                    } catch (err) {
                      setBanner({
                        type: 'error',
                        text: err.response?.data?.message || 'Thao tác không thành công, vui lòng thử lại.'
                      });
                      setConfirmAction(null);
                    } finally {
                      setConfirmBusy(false);
                    }
                  }}
                >
                  {confirmBusy ? 'Đang xử lý...' : confirmAction.confirmLabel || 'Xác nhận'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
