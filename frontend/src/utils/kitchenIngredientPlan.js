import { formatUnitVi } from './nutritionHelpers';

const normalizedId = (value) => String(value?._id || value || '');

const vnDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const toVnDateKey = (rawDate) => {
  if (!rawDate) return '';
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return '';
  return vnDateFormatter.format(parsed);
};

const normalizeIngredientNameKey = (name = '') =>
  String(name || '')
    .toLocaleLowerCase('vi-VN')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const baseQuantity = (quantity, unit) => {
  const amount = Number(quantity);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const rawUnit = String(unit || '').trim().toLowerCase();
  if (rawUnit === 'kg') return { amount: amount * 1000, unit: 'g' };
  if (rawUnit === 'l' || rawUnit === 'lit' || rawUnit === 'lít' || rawUnit === 'liter') {
    return { amount: amount * 1000, unit: 'ml' };
  }
  return { amount, unit: rawUnit || unit };
};

const menuItemsByMeal = (day) => {
  const meal = (value) => (value?.items?.length ? value.items : value?.dishId ? [value] : []);
  const lunch = (list, legacy) => (
    day.lunch?.[list]?.length ? day.lunch[list] : day.lunch?.[legacy]?.dishId ? [day.lunch[legacy]] : []
  );
  return [
    { mealKey: 'breakfast', items: meal(day.breakfast) },
    { mealKey: 'morningSnack', items: meal(day.morningSnack) },
    {
      mealKey: 'lunch',
      items: [
        ...lunch('mainDishes', 'mainDish'),
        ...lunch('stirFryDishes', 'stirFryDish'),
        ...lunch('soupDishes', 'soupDish'),
        ...lunch('desserts', 'dessert')
      ]
    },
    { mealKey: 'afternoonSnack', items: meal(day.afternoonSnack) },
    { mealKey: 'dinner', items: meal(day.dinner) }
  ];
};

/**
 * Tính tổng định lượng nguyên liệu cần dùng theo đúng số suất của TỪNG BỮA (hỗ trợ cả cắt suất lẻ từng bữa & dự trù đi chợ ngày tương lai).
 * Hỗ trợ khớp linh hoạt cả `ingredientId` riêng của trường LẪN tên nguyên liệu chuẩn từ Kho Món ăn Hoa Nắng.
 */
export const buildKitchenIngredientPlan = ({ classes = [], menus = [], dishes = [], inventory = [], date, dayOfWeek }) => {
  const todayKey = vnDateFormatter.format(new Date());
  const isFutureDate = Boolean(date && date > todayKey);
  const menuByClass = new Map(
    menus.filter((menu) => menu.status === 'published').map((menu) => [normalizedId(menu.classroomId), menu])
  );
  const dishById = new Map(dishes.map((dish) => [normalizedId(dish._id), dish]));
  const dishByName = new Map(
    dishes.map((dish) => [String(dish.name || '').trim().toLocaleLowerCase('vi-VN'), dish])
  );
  const required = new Map();
  const missingRecipes = new Set();
  const missingMenus = [];

  classes.forEach((classroom) => {
    const fallbackClassServings = isFutureDate
      ? (classroom.projectedServings ?? classroom.recommendedServings ?? 0)
      : (classroom.recommendedServings ?? 0);
    const hasAnyMealServings = classroom.mealBreakdown
      ? Object.values(classroom.mealBreakdown).some(
          (m) => ((isFutureDate ? m?.projectedServings : m?.kitchenServings) || 0) > 0
        )
      : fallbackClassServings > 0;
    if (!hasAnyMealServings) return;

    const menu = menuByClass.get(normalizedId(classroom.classroomId));
    const day = menu?.days?.find((entry) => entry.dayOfWeek === dayOfWeek);
    if (!day) {
      missingMenus.push(classroom.className);
      return;
    }

    menuItemsByMeal(day).forEach(({ mealKey, items }) => {
      const mealInfo = classroom.mealBreakdown?.[mealKey];
      const mealServings = mealInfo
        ? Number((isFutureDate ? mealInfo.projectedServings : mealInfo.kitchenServings) ?? 0)
        : Number(fallbackClassServings || 0);
      if (!(mealServings > 0)) return;

      items.forEach((item) => {
        const dish = dishById.get(normalizedId(item.dishId))
          || dishByName.get(String(item.dishName || '').trim().toLocaleLowerCase('vi-VN'));
        const name = item.dishName || dish?.name || 'Món chưa xác định';
        if (!dish?.ingredients?.length) {
          missingRecipes.add(name);
          return;
        }
        dish.ingredients.forEach((ingredient) => {
          const ingredientId = normalizedId(ingredient.ingredientId);
          const nameKey = normalizeIngredientNameKey(ingredient.ingredientName);
          const converted = baseQuantity(ingredient.quantity, ingredient.unit);
          if ((!ingredientId && !nameKey) || !converted || converted.amount <= 0 || !converted.unit) {
            missingRecipes.add(`${name} — nguyên liệu chưa có mã/định lượng`);
            return;
          }
          // Gom nhóm theo mã hoặc tên chuẩn hóa để không tách đôi nguyên liệu kho chuẩn và kho trường
          const groupKey = `${nameKey || ingredientId}:${converted.unit}`;
          const current = required.get(groupKey) || {
            key: groupKey,
            ingredientId,
            nameKey,
            ingredientName: ingredient.ingredientName || 'Nguyên liệu',
            unit: converted.unit,
            required: 0
          };
          current.required += converted.amount * mealServings;
          required.set(groupKey, current);
        });
      });
    });
  });

  const availableById = new Map();
  const availableByName = new Map();
  const stockUnits = new Map();

  inventory
    .filter(
      (lot) =>
        Number(lot.quantity) > 0 &&
        ['available', 'near_expiry'].includes(lot.status) &&
        lot.expiryDate &&
        toVnDateKey(lot.expiryDate) >= date
    )
    .forEach((lot) => {
      const ingredientId = normalizedId(lot.ingredientId);
      const lotName = lot.ingredientName || lot.ingredientId?.name || '';
      const nameKey = normalizeIngredientNameKey(lotName);
      const converted = baseQuantity(lot.quantity, lot.unit);
      if (!converted) return;

      if (ingredientId) {
        const idKey = `${ingredientId}:${converted.unit}`;
        availableById.set(idKey, (availableById.get(idKey) || 0) + converted.amount);
        if (!stockUnits.has(ingredientId)) stockUnits.set(ingredientId, new Set());
        stockUnits.get(ingredientId).add(converted.unit);
      }
      if (nameKey) {
        const nKey = `${nameKey}:${converted.unit}`;
        availableByName.set(nKey, (availableByName.get(nKey) || 0) + converted.amount);
      }
    });

  const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const resolveAvailableForItem = (item) => {
    const byIdExact = item.ingredientId ? availableById.get(`${item.ingredientId}:${item.unit}`) : undefined;
    if (byIdExact !== undefined) return byIdExact;

    if (item.nameKey) {
      const byNameExact = availableByName.get(`${item.nameKey}:${item.unit}`);
      if (byNameExact !== undefined) return byNameExact;

      // Đối chiếu gần đúng theo ranh giới từ (chỉ áp dụng khi cụm từ >= 5 ký tự để tránh khớp nhầm "gạo" vs "gạo nếp")
      let fuzzySum = 0;
      for (const [k, qty] of availableByName.entries()) {
        const sepIdx = k.lastIndexOf(':');
        if (sepIdx <= 0) continue;
        const lotNameKey = k.slice(0, sepIdx);
        const lotUnit = k.slice(sepIdx + 1);
        if (lotUnit !== item.unit || !lotNameKey) continue;
        const shorter = item.nameKey.length <= lotNameKey.length ? item.nameKey : lotNameKey;
        const longer = item.nameKey.length <= lotNameKey.length ? lotNameKey : item.nameKey;
        if (shorter.length >= 5) {
          const boundaryPattern = new RegExp(`(^|\\s|/)${escapeRegex(shorter)}($|\\s|/)`, 'i');
          if (boundaryPattern.test(longer)) {
            fuzzySum += qty;
          }
        }
      }
      if (fuzzySum > 0) return fuzzySum;
    }
    return 0;
  };

  const computedRows = [...required.values()]
    .map((item) => {
      const avail = resolveAvailableForItem(item);
      return {
        ...item,
        available: avail,
        shortage: Math.max(0, item.required - avail)
      };
    })
    .sort((left, right) => left.ingredientName.localeCompare(right.ingredientName, 'vi'));

  return {
    rows: computedRows,
    missingRecipes: [...missingRecipes].sort((left, right) => left.localeCompare(right, 'vi')),
    missingMenus,
    incompatibleStockUnits: computedRows
      .filter((item) => item.available === 0 && item.ingredientId && stockUnits.has(item.ingredientId))
      .map(
        (item) => `${item.ingredientName}: công thức ${formatUnitVi(item.unit, item.ingredientName)}, kho ${[...stockUnits.get(item.ingredientId)].map((u) => formatUnitVi(u, item.ingredientName)).join('/')}`
      )
  };
};

export const displayIngredientQuantity = (amount, unit, ingredientName = '') => {
  const num = Number(amount) || 0;
  if (unit === 'g' && num >= 1000) return `${Number((num / 1000).toFixed(3)).toLocaleString('vi-VN')} kg`;
  if (unit === 'ml' && num >= 1000) return `${Number((num / 1000).toFixed(3)).toLocaleString('vi-VN')} lít`;
  return `${Number(num.toFixed(3)).toLocaleString('vi-VN')} ${formatUnitVi(unit, ingredientName)}`;
};
