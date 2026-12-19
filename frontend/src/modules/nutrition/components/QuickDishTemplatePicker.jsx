/**
 * @fileoverview Khung tìm kiếm & chọn chép nhanh thông số từ toàn bộ Kho món chuẩn Bộ Y tế.
 * Hỗ trợ đồng thời:
 * - Gõ tìm không dấu hoặc có dấu trên 100% danh sách món chuẩn hệ thống (không bị cắt giới hạn 8 món).
 * - Chọn trực tiếp bằng danh sách thả xuống (`<select>`) lọc sẵn theo nhóm bữa đang mở.
 */
import { useMemo } from 'react';
import { cleanFoodLabel } from '../../../utils/nutritionHelpers';

const normalizeViText = (value = '') =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

/**
 * Hiển thị hộp chép nhanh thông số từ món chuẩn Bộ Y tế trong `QuickSchoolDishModal`.
 *
 * @param {object} props
 * @param {Array<object>} props.platformDishes Toàn bộ danh sách món ăn nạp vào Studio thực đơn
 * @param {string} props.quickCat Mã nhóm bữa phục vụ đang chọn
 * @param {string} props.sourceTemplateId ID món chuẩn đã chọn chép (nếu có)
 * @param {string} props.templateSearch Từ khóa người dùng đang gõ tìm kiếm
 * @param {(val: string) => void} props.onSearchChange Hàm cập nhật từ khóa tìm kiếm
 * @param {(dish: object) => void} props.onPickTemplate Hàm áp dụng thông số món chuẩn được chọn
 * @returns {JSX.Element}
 */
export default function QuickDishTemplatePicker({
  platformDishes = [],
  quickCat = 'main_course',
  sourceTemplateId = '',
  templateSearch = '',
  onSearchChange,
  onPickTemplate
}) {
  const systemTemplates = useMemo(
    () =>
      platformDishes
        .filter((d) => d && d.isSystemTemplate)
        .sort((a, b) => cleanFoodLabel(a.name).localeCompare(cleanFoodLabel(b.name), 'vi')),
    [platformDishes]
  );

  const categoryTemplates = useMemo(() => {
    const realCat = quickCat === 'main_course_breakfast' ? 'main_course' : quickCat;
    return systemTemplates.filter((d) => {
      if (d.category !== realCat) return false;
      if (quickCat === 'main_course_breakfast') {
        return /^(cháo|phở|bún|nui|súp|miến|mì |xôi|bánh)/i.test(cleanFoodLabel(d.name));
      }
      return true;
    });
  }, [systemTemplates, quickCat]);

  const matchingTemplates = useMemo(() => {
    const qNorm = normalizeViText(templateSearch);
    if (!qNorm) return [];
    return systemTemplates.filter((d) => normalizeViText(cleanFoodLabel(d.name)).includes(qNorm));
  }, [systemTemplates, templateSearch]);

  const dropdownPool = categoryTemplates.length > 0 ? categoryTemplates : systemTemplates;

  return (
    <div className="smr-template-box">
      <span style={{ fontSize: 12.2, fontWeight: 800, color: '#78350F' }}>
        Lấy nhanh thông số từ Kho món chuẩn Bộ Y tế ({systemTemplates.length} món) để tùy chỉnh riêng (tùy chọn):
      </span>

      <div className="smr-template-controls">
        <input
          type="search"
          value={templateSearch}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Gõ tìm có dấu hoặc không dấu (VD: ca hoi, suon non, canh cua)..."
        />
        <select
          value={sourceTemplateId}
          aria-label="Chọn trực tiếp món chuẩn Bộ Y tế"
          onChange={(e) => {
            const picked = systemTemplates.find((d) => String(d._id) === e.target.value);
            if (picked) onPickTemplate(picked);
          }}
        >
          <option value="">
            -- Chọn nhanh theo nhóm bữa ({dropdownPool.length} món) --
          </option>
          {dropdownPool.map((tpl) => (
            <option key={tpl._id} value={tpl._id}>
              {cleanFoodLabel(tpl.name)} ({tpl.calories} Kcal)
            </option>
          ))}
        </select>
      </div>

      {templateSearch.trim() && (
        <div className="smr-template-results">
          {matchingTemplates.length === 0 ? (
            <small style={{ color: '#78350F', fontWeight: 600 }}>
              Không có món chuẩn khớp từ khóa &ldquo;{templateSearch}&rdquo; — bạn có thể nhập trực tiếp tên món mới bên dưới.
            </small>
          ) : (
            matchingTemplates.map((tpl) => (
              <button
                key={tpl._id}
                type="button"
                className="smr-pin-chip"
                onClick={() => onPickTemplate(tpl)}
              >
                + Chép: {cleanFoodLabel(tpl.name)} ({tpl.calories} Kcal)
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
