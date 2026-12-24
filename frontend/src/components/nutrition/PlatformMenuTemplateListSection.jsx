import Icon from '../Icon';
import NutritionBalanceWidget from '../NutritionBalanceWidget';
import {
  REGION_LABELS_VI,
  SEASON_LABELS_VI,
  TARGET_AGE_LABELS_VI
} from '../../utils/nutritionAnalytics';
import { DIETARY_REGIME_SHORT_LABELS_VI } from '../../utils/nutritionScienceEngine';

const DAY_DEFS = [
  { key: 'monday', label: 'Thứ Hai' },
  { key: 'tuesday', label: 'Thứ Ba' },
  { key: 'wednesday', label: 'Thứ Tư' },
  { key: 'thursday', label: 'Thứ Năm' },
  { key: 'friday', label: 'Thứ Sáu' }
];

const stripLeadingEmoji = (text = '') =>
  String(text || '').replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*/u, '');

/**
 * Danh sách Bộ Thực đơn Tuần Mẫu cấp Hệ thống (SuperAdmin) hỗ trợ lọc theo Độ tuổi,
 * Trạng thái áp dụng (`Đang áp dụng` / `Đã ngừng áp dụng`), Khung pháp lý và cụm nút
 * `Chỉnh sửa` · `Ngừng áp dụng` / `Áp dụng lại` · `Xóa` tách biệt rõ ràng (khắc phục NUT-07).
 *
 * @param {Object} props
 * @param {Array<Object>} props.templates - Toàn bộ danh sách thực đơn mẫu (`active` + `inactive`).
 * @param {Array<Object>} props.filteredTemplates - Danh sách đã lọc và sắp xếp.
 * @param {string} props.tplAgeFilter - Bộ lọc nhóm tuổi.
 * @param {Function} props.onChangeAgeFilter - Đổi nhóm tuổi.
 * @param {string} props.tplStatusFilter - Bộ lọc trạng thái (`all` | `active` | `inactive`).
 * @param {Function} props.onChangeStatusFilter - Đổi bộ lọc trạng thái.
 * @param {string} props.tplScheduleFilter - Bộ lọc khung bữa ăn pháp lý.
 * @param {Function} props.onChangeScheduleFilter - Đổi bộ lọc khung pháp lý.
 * @param {Function} props.onEditTemplate - Mở hộp thoại chỉnh sửa thực đơn mẫu.
 * @param {Function} props.onToggleStatus - Ngừng áp dụng / Áp dụng lại thực đơn mẫu.
 * @param {Function} props.onDeleteTemplate - Xóa vĩnh viễn thực đơn mẫu tùy chỉnh.
 * @param {Function} props.onOpenLegalReference - Mở hộp thoại căn cứ pháp lý.
 */
export default function PlatformMenuTemplateListSection({
  templates = [],
  filteredTemplates = [],
  tplAgeFilter,
  onChangeAgeFilter,
  tplStatusFilter,
  onChangeStatusFilter,
  tplScheduleFilter,
  onChangeScheduleFilter,
  onEditTemplate,
  onToggleStatus,
  onDeleteTemplate,
  onOpenLegalReference
}) {
  const activeCount = templates.filter((t) => (t.status || 'active') !== 'inactive').length;
  const inactiveCount = templates.filter((t) => t.status === 'inactive').length;

  return (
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
              onClick={() => onChangeAgeFilter(key)}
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

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {[
            ['all', `Tất cả trạng thái (${templates.length})`],
            ['active', `Đang áp dụng (${activeCount})`],
            ['inactive', `Đã ngừng áp dụng (${inactiveCount})`]
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onChangeStatusFilter(key)}
              style={{
                minHeight: 38,
                padding: '6px 13px',
                borderRadius: 999,
                border:
                  tplStatusFilter === key
                    ? key === 'inactive'
                      ? '2px solid #B45309'
                      : '2px solid #15803D'
                    : '1.5px solid #CBD5E1',
                background:
                  tplStatusFilter === key
                    ? key === 'inactive'
                      ? '#FEF3C7'
                      : '#DCFCE7'
                    : '#FFFFFF',
                color:
                  tplStatusFilter === key
                    ? key === 'inactive'
                      ? '#78350F'
                      : '#14532D'
                    : '#334155',
                fontWeight: 700,
                fontSize: 13.5,
                cursor: 'pointer'
              }}
            >
              {label}
            </button>
          ))}

          {[
            ['all', 'Tất cả Khung Pháp lý'],
            ['full_boarding_breakfast', 'Bán trú cả ngày (Có ăn sáng)'],
            ['standard_moet', 'Chuẩn 01/VBHN-BGDĐT (Không ăn sáng)']
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onChangeScheduleFilter(key)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                minHeight: 38,
                padding: '6px 12px',
                borderRadius: 999,
                border: tplScheduleFilter === key ? '2px solid #0F172A' : '1.5px solid #94A3B8',
                background: tplScheduleFilter === key ? '#0F172A' : '#FFFFFF',
                color: tplScheduleFilter === key ? '#FFFFFF' : '#0F172A',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer'
              }}
            >
              <Icon name="scale" size={14} /> {label}
            </button>
          ))}
        </div>
      </div>

      {filteredTemplates.length === 0 ? (
        <section className="content-card" style={{ padding: 28, textAlign: 'center', color: '#1E293B', fontSize: 15 }}>
          Chưa có Bộ Thực đơn Tuần Mẫu nào khớp bộ lọc đang chọn.
        </section>
      ) : (
        filteredTemplates.map((tpl) => {
          const isInactive = tpl.status === 'inactive';
          return (
            <section
              key={tpl._id}
              className="content-card"
              style={{
                padding: '20px 22px',
                background: isInactive ? '#FAF8F3' : '#FFFFFF',
                border: isInactive ? '1.5px dashed #D97706' : '1.5px solid #CBD5E1',
                opacity: isInactive ? 0.94 : 1
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap', marginBottom: 14 }}>
                <div style={{ flex: '1 1 460px' }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                    <span className={`na-badge ${isInactive ? 'na-badge-slate' : 'na-badge-green'}`}>
                      {tpl.isBuiltinSystemTemplate ? 'MẪU CHUẨN HỆ THỐNG' : 'MẪU TÙY CHỈNH'} · {tpl.code}
                    </span>
                    {isInactive ? (
                      <span className="na-badge na-badge-amber">
                        <Icon name="ban" size={13} /> Đã ngừng áp dụng (Ẩn khỏi gợi ý trường)
                      </span>
                    ) : (
                      <span className="na-badge na-badge-green">
                        <Icon name="checkCircle" size={13} /> Đang áp dụng cho các trường
                      </span>
                    )}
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

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button type="button" className="na-btn na-btn-outline" onClick={() => onEditTemplate(tpl)}>
                    <Icon name="edit" size={16} /> Chỉnh sửa Thực đơn Mẫu
                  </button>

                  {isInactive ? (
                    <button
                      type="button"
                      className="na-btn na-btn-legal"
                      onClick={() => onToggleStatus(tpl, 'active')}
                    >
                      <Icon name="checkCircle" size={16} /> Áp dụng lại
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="na-btn na-btn-amber-outline"
                      onClick={() => onToggleStatus(tpl, 'inactive')}
                    >
                      <Icon name="ban" size={16} /> Ngừng áp dụng
                    </button>
                  )}

                  {!tpl.isBuiltinSystemTemplate && (
                    <button
                      type="button"
                      className="na-btn na-btn-danger-outline"
                      onClick={() => onDeleteTemplate(tpl)}
                    >
                      <Icon name="trash" size={16} /> Xóa
                    </button>
                  )}
                </div>
              </div>

              <div style={{ marginBottom: 14 }}>
                <NutritionBalanceWidget
                  nutrition={tpl.averageNutrition}
                  targetGroup={tpl.targetAgeGroup}
                  mealScheduleMode={tpl.mealScheduleMode || 'full_boarding_breakfast'}
                  onOpenLegalReference={onOpenLegalReference}
                  title="TRUNG BÌNH DINH DƯỠNG MỖI NGÀY TRONG TUẦN"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: 12 }}>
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
          );
        })
      )}
    </div>
  );
}
