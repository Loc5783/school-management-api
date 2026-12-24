/**
 * Bộ phân giải món ăn an toàn theo cơ địa dị ứng của riêng từng bé trên Cổng Phụ huynh (`BUG-05`).
 *
 * Mục đích nghiệp vụ:
 * - Khi nhà trường dùng thực đơn chung toàn trường có cấu hình món thay thế (`allergySubstitutions`)
 *   hoặc cảnh báo khay riêng của bé (`myChildAllergyTrays`), Phụ huynh xem `/parent-dashboard` và
 *   `/parent-portal?tab=menu` phải thấy đúng món khay riêng an toàn của con mình (ví dụ:
 *   `"Cơm mềm & Thịt heo viên hầm củ quả (Khay riêng thay Tôm sú rim)"`) thay vì hiện món chứa chất gây dị ứng.
 */

import { cleanFoodLabel } from '../../utils/nutritionHelpers';
import { getEffectiveStudentAllergies } from '../../utils/healthDeclarationNormalizer';
import { resolveAllergenGroups } from '../../utils/allergenFormatter';

const normalizeDishKey = (value) =>
  cleanFoodLabel(String(value || ''))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Trích xuất tập mã nhóm dị ứng chuẩn của học sinh (ví dụ `Set(['crustacean', 'mollusc', 'milk'])`).
 *
 * @param {object} student - Hồ sơ học sinh của phụ huynh
 * @returns {Set<string>}
 */
export const extractStudentAllergenCodeSet = (student) => {
  const effective = getEffectiveStudentAllergies(student);
  const codes = new Set();
  for (const entry of effective) {
    const rawAllergen = String(entry?.allergen || '').trim();
    const rawNote = String(entry?.note || '').trim();
    for (const code of resolveAllergenGroups(rawAllergen)) codes.add(code);
    for (const code of resolveAllergenGroups(rawNote)) codes.add(code);
  }
  return codes;
};

/**
 * Tìm món thay thế an toàn cho một món ăn cụ thể trong thực đơn nếu bé bị dị ứng với món đó.
 *
 * @param {{
 *   item: { dishId?: string, dishName?: string, name?: string },
 *   dayOfWeek?: string,
 *   mealType?: string,
 *   studentId?: string,
 *   studentAllergenCodes: Set<string>,
 *   menuDoc: object | null
 * }} params
 * @returns {{ originalName: string, replacementName: string | null }}
 */
const resolveSafeDishItemForChild = ({
  item,
  dayOfWeek = '',
  mealType = '',
  studentId = '',
  studentAllergenCodes,
  menuDoc
}) => {
  const originalName = cleanFoodLabel(item?.dishName || item?.name || '');
  if (!originalName || !menuDoc) {
    return { originalName, replacementName: null };
  }

  const itemDishId = item?.dishId ? String(item.dishId) : '';
  const itemKey = normalizeDishKey(originalName);

  // Bước 1: Ưu tiên khớp chính xác cảnh báo khay riêng đã được máy chủ đối chiếu nguyên liệu cho bé
  const myTrays = Array.isArray(menuDoc.myChildAllergyTrays) ? menuDoc.myChildAllergyTrays : [];
  const matchedTray = myTrays.find((w) => {
    if (studentId && w.studentId && String(w.studentId) !== String(studentId)) return false;
    if (dayOfWeek && w.dayOfWeek && String(w.dayOfWeek).toLowerCase() !== String(dayOfWeek).toLowerCase()) {
      return false;
    }
    if (mealType && w.mealType && String(w.mealType) !== String(mealType)) return false;
    if (itemDishId && w.dishId && String(w.dishId) === itemDishId) return true;
    return normalizeDishKey(w.dishName) === itemKey;
  });

  if (matchedTray?.replacementDishName) {
    return {
      originalName,
      replacementName: cleanFoodLabel(matchedTray.replacementDishName)
    };
  }

  // Bước 2: Đối chiếu bảng cấu hình món thay thế chung (`allergySubstitutions`) theo nhóm dị ứng của bé
  if (studentAllergenCodes.size > 0 && Array.isArray(menuDoc.allergySubstitutions)) {
    const matchedSub = menuDoc.allergySubstitutions.find((sub) => {
      if (!sub?.replacementDishName) return false;
      const subCode = String(sub.allergen || '').trim().toLowerCase();
      const codeMatches =
        !subCode ||
        studentAllergenCodes.has(subCode) ||
        resolveAllergenGroups(subCode).some((c) => studentAllergenCodes.has(c));
      if (!codeMatches) return false;
      if (itemDishId && sub.dishId && String(sub.dishId) === itemDishId) return true;
      return sub.dishName && normalizeDishKey(sub.dishName) === itemKey;
    });

    if (matchedSub?.replacementDishName) {
      return {
        originalName,
        replacementName: cleanFoodLabel(matchedSub.replacementDishName)
      };
    }
  }

  return { originalName, replacementName: null };
};

/**
 * Định dạng danh sách món của một bữa ăn cho Phụ huynh, tự động thế món khay riêng nếu bé dị ứng.
 *
 * @param {{
 *   items: Array<object>,
 *   student: object | null,
 *   menuDoc: object | null,
 *   dayOfWeek?: string,
 *   mealType?: string
 * }} params
 * @returns {{ text: string, substitutions: Array<{ originalName: string, replacementName: string }> }}
 */
export const formatParentSafeMealItems = ({
  items = [],
  student = null,
  menuDoc = null,
  dayOfWeek = '',
  mealType = ''
}) => {
  const studentAllergenCodes = extractStudentAllergenCodeSet(student);
  const studentId = student?._id ? String(student._id) : '';
  const substitutions = [];
  const labels = [];

  for (const item of items) {
    const { originalName, replacementName } = resolveSafeDishItemForChild({
      item,
      dayOfWeek,
      mealType,
      studentId,
      studentAllergenCodes,
      menuDoc
    });
    if (!originalName) continue;
    if (replacementName && normalizeDishKey(replacementName) !== normalizeDishKey(originalName)) {
      substitutions.push({ originalName, replacementName });
      labels.push(`${replacementName} (Khay riêng thay ${originalName})`);
    } else {
      labels.push(originalName);
    }
  }

  return {
    text: labels.join(', '),
    substitutions
  };
};

/**
 * Gom danh sách món bữa trưa chuẩn và định dạng theo khay an toàn của bé.
 */
export const formatParentSafeLunch = ({ lunch = {}, student = null, menuDoc = null, dayOfWeek = '' }) => {
  const l = lunch || {};
  const rawItems = [
    ...(l.mainDishes || (l.mainDish?.dishName ? [l.mainDish] : [])),
    ...(l.stirFryDishes || (l.stirFryDish?.dishName ? [l.stirFryDish] : [])),
    ...(l.soupDishes || (l.soupDish?.dishName ? [l.soupDish] : [])),
    ...(l.desserts || (l.dessert?.dishName ? [l.dessert] : []))
  ];
  return formatParentSafeMealItems({
    items: rawItems,
    student,
    menuDoc,
    dayOfWeek,
    mealType: 'lunch'
  });
};
