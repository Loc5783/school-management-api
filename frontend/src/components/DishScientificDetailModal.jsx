/**
 * @fileoverview Hộp thoại Hồ sơ Khoa học, Quy trình Chế biến Chuẩn Mầm non & Cảnh báo Tương kỵ Món ăn — Nút `(i)`.
 *
 * Hiển thị chi tiết 4 khía cạnh chuyên sâu khi bấm biểu tượng `(i)` ở góc thẻ món ăn:
 * 1. Hồ sơ Khoa học Dinh dưỡng, Vi chất nổi bật, Độ tuổi & Chế độ ăn phù hợp.
 * 2. Kỹ thuật Sơ chế, Quy trình Nấu 4 bước bếp một chiều, Độ thô theo 3 lứa tuổi & Quy chuẩn Lưu mẫu 24h (QĐ 1246/QĐ-BYT).
 * 3. Hồ sơ An toàn VSATTP & Tương kỵ Thực phẩm (Liệt kê rõ ăn chung với món/nhóm thực phẩm nào có nguy cơ ngộ độc,
 *    kết tủa đạm hoặc cản trở hấp thu vi chất ở trẻ nhỏ + Đối chiếu trực tiếp các món đang có trong Kho).
 * 4. Bộ Quy đổi Định lượng Đi chợ thông minh & Dự tính chi phí nguyên liệu cho N suất học sinh.
 */

import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import NutritionBalanceWidget from './NutritionBalanceWidget';
import NutritionLegalReferenceModal from './NutritionLegalReferenceModal';
import {
  ALLERGEN_LABELS_VI,
  DISH_CATEGORY_LABELS_VI,
  NUTRITION_LEGAL_DOCUMENTS_CLIENT,
  REGION_LABELS_VI
} from '../utils/nutritionAnalytics';
import { formatUnitVi, useModalIsolation } from '../utils/nutritionHelpers';
import {
  DIETARY_REGIME_SHORT_LABELS_VI,
  DISH_AGE_TAG_LABELS_VI,
  PROTEIN_GROUP_LABELS_VI,
  calculateScaledIngredientsForServings,
  ensureClientDishScientific,
  findConflictingDishesInCatalog
} from '../utils/nutritionScienceEngine';

const DETAIL_TABS = [
  { key: 'cooking', label: '👩‍🍳 Cách nấu & Độ thô theo tuổi' },
  { key: 'safety', label: '⚠️ Kỵ thực phẩm & Phòng ngộ độc' },
  { key: 'science', label: '🧬 Vi chất & Căn cứ Pháp lý' },
  { key: 'calculator', label: '🧮 Quy đổi đi chợ & Thải bỏ' }
];

const MODAL_TABLE_STYLE = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 13
};

const MODAL_TH_STYLE = {
  textAlign: 'left',
  padding: '9px 12px',
  background: '#FAF3DF',
  borderBottom: '1.5px solid #DFD1A7',
  color: '#21365A',
  fontWeight: 800,
  fontSize: 12,
  whiteSpace: 'nowrap'
};

const MODAL_TD_STYLE = {
  padding: '9px 12px',
  borderBottom: '1px solid #EDE2C4',
  color: '#334155',
  verticalAlign: 'middle'
};

const formatVnd = (n) => `${new Intl.NumberFormat('vi-VN').format(Math.max(0, Math.round(Number(n) || 0)))} đ`;

export default function DishScientificDetailModal({
  dish,
  isOpen,
  onClose,
  allDishes = [],
  masterIngredients = [],
  onEditDish = null,
  defaultServings = 35
}) {
  const [dishState, setDishState] = useState({
    dishId: dish?._id || null,
    activeTab: 'cooking',
    servingsText: String(defaultServings)
  });
  const [legalModalOpen, setLegalModalOpen] = useState(false);

  // Tự động đưa về Tab 1 ("Cách nấu") mỗi khi người dùng mở sang một món ăn mới mà không dùng useEffect setState
  const currentDishKey = dish?._id || dish?.code || null;
  const activeTab = dishState.dishId === currentDishKey ? dishState.activeTab : 'cooking';
  const servingsText = dishState.dishId === currentDishKey ? dishState.servingsText : String(defaultServings);
  const parsedServings = Math.max(1, Math.min(2000, Math.round(Number(servingsText) || defaultServings)));

  const setActiveTab = (nextTab) => {
    setDishState({
      dishId: currentDishKey,
      activeTab: nextTab,
      servingsText
    });
  };

  const setServingsText = (nextVal) => {
    setDishState({
      dishId: currentDishKey,
      activeTab,
      servingsText: nextVal
    });
  };

  useModalIsolation(Boolean(isOpen && dish), onClose, false);

  const enriched = useMemo(
    () => (dish ? ensureClientDishScientific(dish) : null),
    [dish]
  );

  const catalogConflicts = useMemo(
    () => (enriched ? findConflictingDishesInCatalog(enriched, allDishes) : []),
    [enriched, allDishes]
  );

  const scaledCalculator = useMemo(
    () => (enriched ? calculateScaledIngredientsForServings(enriched, parsedServings, masterIngredients) : null),
    [enriched, parsedServings, masterIngredients]
  );

  if (!isOpen || !enriched) return null;

  const incompatibilities = Array.isArray(enriched.incompatibilities) && enriched.incompatibilities.length > 0
    ? enriched.incompatibilities
    : [];
  const hardConflictCount =
    incompatibilities.filter((i) => i.severity === 'hard_block').length +
    catalogConflicts.filter((c) => c.severity === 'hard_block').length;

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      style={{ zIndex: 1350 }}
      onMouseDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        className="content-card"
        role="dialog"
        aria-modal="true"
        aria-label={`Chi tiết khoa học & cách chế biến món ${enriched.name}`}
        style={{
          maxWidth: 860,
          width: '96%',
          maxHeight: 'min(92dvh, 880px)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: 0,
          borderRadius: 18,
          border: '1px solid #D8CA9E',
          background: '#FFFDF8'
        }}
      >
        {/* STICKY HEADER */}
        <div
          style={{
            padding: '18px 24px 14px',
            borderBottom: '1px solid #E5D8B4',
            background: 'linear-gradient(180deg, #FFFDF8 0%, #FAF3DF 100%)',
            flexShrink: 0
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '3px 10px',
                    borderRadius: 999,
                    background: enriched.isSystemTemplate ? '#E6F5D0' : '#E0F2FE',
                    color: enriched.isSystemTemplate ? '#1E6A34' : '#0369A1'
                  }}
                >
                  {enriched.isSystemTemplate ? `★ KHO CHUẨN · ${enriched.code || 'HN'}` : '🏠 MÓN RIÊNG NHÀ TRƯỜNG'}
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '3px 10px',
                    borderRadius: 999,
                    background: '#FFF2CC',
                    color: '#8A5300'
                  }}
                >
                  {DISH_CATEGORY_LABELS_VI[enriched.category] || enriched.category}
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '3px 10px',
                    borderRadius: 999,
                    background: '#FFFDF8',
                    border: '1px solid #DFD1A7',
                    color: '#21365A'
                  }}
                >
                  Khẩu phần ăn được: {enriched.servingSizeGram || 150}g
                  {enriched.grossPurchaseGram > (enriched.servingSizeGram || 0)
                    ? ` (Mua chợ ~${enriched.grossPurchaseGram}g)`
                    : ''}
                </span>
                {enriched.region && (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '3px 10px',
                      borderRadius: 999,
                      background: '#EFF6FF',
                      border: '1px solid #BFDBFE',
                      color: '#1D4ED8'
                    }}
                  >
                    📍 {REGION_LABELS_VI[enriched.region] || enriched.region}
                  </span>
                )}
                {enriched.isAllergyAlternative && (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      padding: '3px 10px',
                      borderRadius: 999,
                      background: '#DCFCE7',
                      border: '1px solid #86EFAC',
                      color: '#15803D'
                    }}
                  >
                    🛡️ Khay An toàn Thay thế Dị ứng
                  </span>
                )}
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '3px 10px',
                    borderRadius: 999,
                    background: '#F0FDF4',
                    border: '1px solid #BBF7D0',
                    color: '#166534'
                  }}
                >
                  {PROTEIN_GROUP_LABELS_VI[enriched.primaryProteinGroup] || 'Cân đối thực vật'}
                </span>
              </div>
              <h2 style={{ margin: 0, fontSize: 20, color: '#1F3422', lineHeight: 1.3 }}>
                {enriched.name}
              </h2>
              {enriched.nutritionQualityNote && (
                <p style={{ margin: '5px 0 0', fontSize: 13, color: '#465B43', lineHeight: 1.45 }}>
                  💡 {enriched.nutritionQualityNote}
                </p>
              )}
            </div>

            <button
              type="button"
              className="button button-secondary modal-close-btn"
              aria-label="Đóng chi tiết món ăn"
              onClick={onClose}
            >
              ✕
            </button>
          </div>

          {/* THANH CHUYỂN TAB CHI TIẾT */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
            {DETAIL_TABS.map((t) => {
              const active = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTab(t.key)}
                  style={{
                    padding: '7px 13px',
                    borderRadius: 999,
                    fontSize: 12.5,
                    fontWeight: active ? 800 : 600,
                    border: active ? '1.5px solid #237B3D' : '1px solid #DFD1A7',
                    background: active ? '#237B3D' : '#FFFDF8',
                    color: active ? '#FFFFFF' : '#21365A',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6
                  }}
                >
                  <span>{t.label}</span>
                  {t.key === 'safety' && (incompatibilities.length > 0 || catalogConflicts.length > 0) && (
                    <span
                      style={{
                        padding: '1px 7px',
                        borderRadius: 999,
                        fontSize: 10.5,
                        fontWeight: 800,
                        background: active ? '#FFF2CC' : hardConflictCount > 0 ? '#FEE2E2' : '#FEF3C7',
                        color: hardConflictCount > 0 ? '#991B1B' : '#92400E'
                      }}
                    >
                      {incompatibilities.length || catalogConflicts.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* SCROLLABLE BODY */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '18px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: 14
          }}
        >
          {/* LUÔN HIỂN THỊ THANH CÂN ĐỐI DINH DƯỠNG TÓM TẮT */}
          <NutritionBalanceWidget variant="compact" mode="dish" nutrition={enriched} />

          {activeTab === 'cooking' && (
            <>
              {/* KHỐI 1: SƠ CHẾ & KIỂM THỰC ĐẦU VÀO */}
              <div
                style={{
                  background: '#F4FBE8',
                  border: '1px solid #CBE5AE',
                  borderRadius: 14,
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800, color: '#1E6A34', textTransform: 'uppercase', marginBottom: 6 }}>
                  1. Sơ chế sạch &amp; Kiểm thực đầu vào (Khu Sống riêng biệt)
                </div>
                <p style={{ margin: 0, fontSize: 13.5, color: '#1F3422', lineHeight: 1.55 }}>
                  {enriched.prepInstructions || enriched.recipe || 'Rửa sạch nguyên liệu dưới vòi nước chảy, phân loại dao thớt sống – chín theo quy trình bếp ăn một chiều.'}
                </p>
                {enriched.foodSafetyNote && (
                  <div
                    style={{
                      marginTop: 8,
                      padding: '8px 11px',
                      borderRadius: 10,
                      background: '#FFFBEB',
                      border: '1px solid #FDE68A',
                      color: '#92400E',
                      fontSize: 12.5,
                      fontWeight: 600
                    }}
                  >
                    🛡️ {enriched.foodSafetyNote}
                  </div>
                )}
              </div>

              {/* KHỐI 2: CÁC BƯỚC CHẾ BIẾN CHI TIẾT */}
              <div
                style={{
                  background: '#FFFDF8',
                  border: '1px solid #E4D8B4',
                  borderRadius: 14,
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800, color: '#21365A', textTransform: 'uppercase', marginBottom: 10 }}>
                  2. Quy trình chế biến từng bước chuẩn Bếp Mầm non
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {(enriched.cookingSteps?.length > 0
                    ? enriched.cookingSteps
                    : [enriched.recipe || 'Chế biến chín kỹ hoàn toàn ở nhiệt độ tâm thực phẩm >= 75°C, nêm nhạt vừa ăn cho trẻ mầm non.']
                  ).map((stepText, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        gap: 10,
                        alignItems: 'flex-start',
                        padding: '9px 12px',
                        borderRadius: 10,
                        background: '#FAF3DF',
                        border: '1px solid #EAE0C2'
                      }}
                    >
                      <span
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 999,
                          background: '#237B3D',
                          color: '#FFFFFF',
                          fontSize: 12,
                          fontWeight: 800,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          marginTop: 1
                        }}
                      >
                        {idx + 1}
                      </span>
                      <span style={{ fontSize: 13.2, color: '#21365A', lineHeight: 1.5 }}>{stepText}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* KHỐI 3: ĐỘ THÔ / KÍCH THƯỚC CẮT THEO 3 LỨA TUỔI */}
              <div
                style={{
                  background: '#FFFDF8',
                  border: '1px solid #E4D8B4',
                  borderRadius: 14,
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800, color: '#21365A', textTransform: 'uppercase', marginBottom: 10 }}>
                  3. Điều chỉnh Độ thô &amp; Kết cấu theo Lứa tuổi (Phòng hóc nghẹn)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                  {[
                    ['🍼 Mầm cháo / Nhũ nhi (6–18 tháng)', enriched.textureByAge?.infant],
                    ['🥣 Khối Nhà trẻ (18–36 tháng)', enriched.textureByAge?.nursery],
                    ['🍱 Khối Mẫu giáo (3–6 tuổi)', enriched.textureByAge?.preschool]
                  ].map(([title, desc]) => (
                    <div
                      key={title}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 10,
                        background: /^⛔/.test(desc || '') ? '#FEF2F2' : '#FAF6E8',
                        border: `1px solid ${/^⛔/.test(desc || '') ? '#FECACA' : '#E5D9B6'}`
                      }}
                    >
                      <strong style={{ display: 'block', fontSize: 12.5, color: /^⛔/.test(desc || '') ? '#991B1B' : '#1E6A34', marginBottom: 4 }}>
                        {title}
                      </strong>
                      <span style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.45 }}>
                        {desc || 'Chế biến chín mềm, cắt vừa miệng trẻ theo độ tuổi.'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* KHỐI 4: QUY CHUẨN LƯU MẪU 24H (QĐ 1246/QĐ-BYT) */}
              <div
                style={{
                  background: '#EFF6FF',
                  border: '1px solid #BFDBFE',
                  borderRadius: 14,
                  padding: '12px 16px',
                  fontSize: 12.8,
                  color: '#1E3A8A',
                  lineHeight: 1.5
                }}
              >
                <strong>🧪 Quy chuẩn Lưu mẫu Thức ăn 24h (Quyết định 1246/QĐ-BYT): </strong>
                {enriched.sampleRetentionRule || 'Lưu tối thiểu 100g (món đặc) hoặc 150ml (món lỏng) ở 2°C – 8°C đủ 24 giờ.'}
              </div>
            </>
          )}

          {activeTab === 'safety' && (
            <>
              <div
                style={{
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: '#FFFBEB',
                  border: '1px solid #FDE68A',
                  fontSize: 13,
                  color: '#78350F',
                  lineHeight: 1.5
                }}
              >
                <strong>Nguyên tắc Khoa học Nhi khoa &amp; VSATTP:</strong> Hệ thống phân tách rõ{' '}
                <strong style={{ color: '#B91C1C' }}>⛔ Chặn cứng (Nguy cơ ngộ độc / Dị ứng cấp / Hóc nghẹn)</strong> và{' '}
                <strong style={{ color: '#B45309' }}>⚠️ Lưu ý tiêu hóa (Kết tủa khó tiêu / Cạnh tranh hấp thu vi chất)</strong>.
                Khi dùng chức năng <em>Tự động xếp thực đơn</em>, hệ thống tự động loại bỏ hoàn toàn các cặp xung đột này.
              </div>

              {/* DANH SÁCH NHÓM KỴ KẾT HỢP & CƠ CHẾ KHOA HỌC */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {incompatibilities.map((inc, idx) => {
                  const isHard = inc.severity === 'hard_block';
                  return (
                    <article
                      key={idx}
                      style={{
                        padding: '13px 16px',
                        borderRadius: 14,
                        background: isHard ? '#FEF2F2' : '#FFFDF6',
                        border: `1.5px solid ${isHard ? '#FCA5A5' : '#FCD34D'}`
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                        <strong style={{ fontSize: 14, color: isHard ? '#991B1B' : '#92400E' }}>
                          {isHard ? '⛔ KHÔNG KẾT HỢP CÙNG: ' : '⚠️ HẠN CHẾ DÙNG SÁT GIỜ VỚI: '}
                          {inc.targetLabel}
                        </strong>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 800,
                            padding: '2px 9px',
                            borderRadius: 999,
                            background: isHard ? '#DC2626' : '#F59E0B',
                            color: '#FFFFFF'
                          }}
                        >
                          {isHard ? 'Chặn cứng khi xếp món' : 'Cảnh báo tiêu hóa / hấp thu'}
                        </span>
                      </div>
                      {inc.timingRule && (
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: '#1E6A34', marginBottom: 4 }}>
                          ⏱ Quy tắc an toàn: {inc.timingRule}
                        </div>
                      )}
                      <div style={{ fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
                        <strong>Cơ chế khoa học:</strong> {inc.reason}
                      </div>
                      {inc.symptomRisk && (
                        <div style={{ fontSize: 12.5, color: isHard ? '#B91C1C' : '#92400E', marginTop: 4, fontWeight: 600 }}>
                          🩺 Biểu hiện nguy cơ ở trẻ: {inc.symptomRisk}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {/* ĐỐI CHIẾU ĐÍCH DANH CÁC MÓN TRONG KHO ĐANG KỴ VỚI MÓN NÀY */}
              <div
                style={{
                  background: '#FFFDF8',
                  border: '1px solid #E4D8B4',
                  borderRadius: 14,
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800, color: '#21365A', textTransform: 'uppercase', marginBottom: 8 }}>
                  🔍 Đối chiếu trực tiếp với các món đang có trong Kho ({catalogConflicts.length} món cần tránh ghép chung bữa)
                </div>
                {catalogConflicts.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 13, color: '#1E6A34', fontWeight: 600 }}>
                    ✓ Món ăn này rất lành tính — hiện không có xung đột trực tiếp với các món khác trong danh mục.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {catalogConflicts.map(({ dish: otherDish, severity, reason }) => (
                      <div
                        key={otherDish._id}
                        style={{
                          padding: '9px 12px',
                          borderRadius: 10,
                          background: severity === 'hard_block' ? '#FEF2F2' : '#FFFBEB',
                          border: `1px solid ${severity === 'hard_block' ? '#FECACA' : '#FDE68A'}`,
                          fontSize: 12.5
                        }}
                      >
                        <div style={{ fontWeight: 800, color: severity === 'hard_block' ? '#991B1B' : '#92400E' }}>
                          {severity === 'hard_block' ? '⛔ Tránh xếp cùng bữa:' : '⚠️ Cần giãn cách giờ:'} {otherDish.name}{' '}
                          <span style={{ fontWeight: 600, opacity: 0.85 }}>
                            ({DISH_CATEGORY_LABELS_VI[otherDish.category] || otherDish.category})
                          </span>
                        </div>
                        <div style={{ color: '#475569', marginTop: 2 }}>{reason}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'science' && (
            <>
              {/* BẢNG ĐỊNH LƯỢNG VI CHẤT THEO BẢNG THÀNH PHẦN THỰC PHẨM VIỆT NAM (BỘ Y TẾ 2017) */}
              <div
                style={{
                  background: '#F4FBE8',
                  border: '1px solid #CBE5AE',
                  borderRadius: 14,
                  padding: '14px 16px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#1E6A34', textTransform: 'uppercase' }}>
                    🔬 Hàm lượng Vi chất &amp; Chất xơ trên 1 Suất Trẻ (Bảng TPTP Việt Nam — Bộ Y tế 2017)
                  </div>
                  <button
                    type="button"
                    onClick={() => setLegalModalOpen(true)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 999,
                      border: '1px solid #237B3D',
                      background: '#FFFFFF',
                      color: '#1E6A34',
                      fontSize: 11.5,
                      fontWeight: 800,
                      cursor: 'pointer'
                    }}
                  >
                    ⚖️ Xem Bảng Định mức Pháp lý
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))', gap: 8 }}>
                  {[
                    { label: '🦴 Canxi (Ca)', val: `${enriched.calciumMg || 0} mg`, sub: 'Xương & răng' },
                    { label: '🩸 Sắt (Fe)', val: `${enriched.ironMg || 0} mg`, sub: 'Tạo máu' },
                    { label: '🛡️ Kẽm (Zn)', val: `${enriched.zincMg || 0} mg`, sub: 'Vị giác & miễn dịch' },
                    { label: '👁️ Vitamin A', val: `${enriched.vitaminAMcg || 0} mcg`, sub: 'Thị lực & niêm mạc' },
                    { label: '🍊 Vitamin C', val: `${enriched.vitaminCMg || 0} mg`, sub: 'Tăng hấp thu Sắt' },
                    { label: '☀️ Vitamin D', val: `${enriched.vitaminDMcg || 0} mcg`, sub: 'Hấp thu Canxi' },
                    { label: '🥬 Chất xơ', val: `${enriched.fiber || 0} g`, sub: 'Ngừa táo bón' },
                    { label: '🧂 Natri tự nhiên', val: `${enriched.sodiumMg || 0} mg`, sub: 'Kiểm soát nhạt' }
                  ].map((item) => (
                    <div
                      key={item.label}
                      style={{
                        background: '#FFFFFF',
                        border: '1px solid #D9EBC5',
                        borderRadius: 10,
                        padding: '8px 10px'
                      }}
                    >
                      <div style={{ fontSize: 11, color: '#4B5E47', fontWeight: 700 }}>{item.label}</div>
                      <div style={{ fontSize: 15, fontWeight: 800, color: '#1E6A34', marginTop: 2 }}>{item.val}</div>
                      <div style={{ fontSize: 10.5, color: '#64748B' }}>{item.sub}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* KHỐI CĂN CỨ VĂN BẢN PHÁP LÝ ÁP DỤNG CHO MÓN ĂN */}
              <div
                style={{
                  background: '#FFFDF6',
                  border: '1px solid #DFD1A7',
                  borderRadius: 14,
                  padding: '13px 16px'
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800, color: '#21365A', textTransform: 'uppercase', marginBottom: 6 }}>
                  ⚖️ Căn cứ Văn bản Quy phạm Pháp luật &amp; Tiêu chuẩn Áp dụng
                </div>
                <div style={{ fontSize: 12.5, color: '#1F3422', fontWeight: 700, marginBottom: 8 }}>
                  📜 {enriched.legalCitationSummary || 'VBHN 01/VBHN-BGDĐT (TT 51/2020/TT-BGDĐT), Bảng TPTP Việt Nam (Bộ Y tế 2017) & QĐ 1246/QĐ-BYT'}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(Array.isArray(enriched.legalBasisCodes) && enriched.legalBasisCodes.length > 0
                    ? enriched.legalBasisCodes
                    : ['VBHN_01_2021_BGDDT', 'TT_51_2020_BGDDT', 'BANG_TPTP_VN_2017_BYT', 'QD_1246_2017_BYT']
                  ).map((code) => {
                    const doc = NUTRITION_LEGAL_DOCUMENTS_CLIENT.find((d) => d.code === code);
                    return (
                      <span
                        key={code}
                        style={{
                          padding: '4px 10px',
                          borderRadius: 999,
                          background: '#FAF3DF',
                          border: '1px solid #DFD1A7',
                          color: '#21365A',
                          fontSize: 11.5,
                          fontWeight: 700
                        }}
                      >
                        {doc ? `${doc.documentNumber} (${doc.issuingAuthority})` : code}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 12 }}>
                <div
                  style={{
                    background: '#FAF6E8',
                    border: '1px solid #E5D9B6',
                    borderRadius: 14,
                    padding: '14px 16px'
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#1E6A34', textTransform: 'uppercase', marginBottom: 8 }}>
                    🌟 Vi chất dinh dưỡng chủ đạo
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(enriched.micronutrientHighlights?.length > 0
                      ? enriched.micronutrientHighlights
                      : ['Cân đối Đạm – Béo – Tinh bột thiết yếu']
                    ).map((m, idx) => (
                      <span
                        key={idx}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 999,
                          background: '#E6F5D0',
                          color: '#1E6A34',
                          fontSize: 12,
                          fontWeight: 700
                        }}
                      >
                        ✓ {m}
                      </span>
                    ))}
                  </div>
                </div>

                <div
                  style={{
                    background: '#FAF6E8',
                    border: '1px solid #E5D9B6',
                    borderRadius: 14,
                    padding: '14px 16px'
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#21365A', textTransform: 'uppercase', marginBottom: 8 }}>
                    🎯 Chế độ dinh dưỡng khuyên dùng
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(enriched.suitableDietModes?.length > 0 ? enriched.suitableDietModes : ['balanced']).map((mode) => (
                      <span
                        key={mode}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 999,
                          background: '#FFFDF8',
                          border: '1px solid #D8CA9E',
                          color: '#21365A',
                          fontSize: 12,
                          fontWeight: 700
                        }}
                      >
                        {DIETARY_REGIME_SHORT_LABELS_VI[mode] || mode}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div
                style={{
                  background: '#FFFDF8',
                  border: '1px solid #E4D8B4',
                  borderRadius: 14,
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 800, color: '#21365A', textTransform: 'uppercase', marginBottom: 8 }}>
                  👶 Độ tuổi phù hợp &amp; Cảnh báo Dị nguyên Bắt buộc
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                  {(enriched.ageGroup?.length ? enriched.ageGroup : ['all']).map((ag) => (
                    <span
                      key={ag}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 999,
                        background: '#FFF2CC',
                        color: '#8A5300',
                        fontSize: 12,
                        fontWeight: 700
                      }}
                    >
                      Độ tuổi: {DISH_AGE_TAG_LABELS_VI[ag] || ag}
                    </span>
                  ))}
                </div>
                {enriched.allergens?.length > 0 ? (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <strong style={{ fontSize: 12.5, color: '#B91C1C' }}>⚠ Dị nguyên cần tách khay riêng nếu trẻ bị dị ứng:</strong>
                    {enriched.allergens.map((al) => (
                      <span
                        key={al}
                        style={{
                          padding: '3px 10px',
                          borderRadius: 999,
                          background: '#FEE2E2',
                          color: '#991B1B',
                          fontSize: 12,
                          fontWeight: 800
                        }}
                      >
                        {ALLERGEN_LABELS_VI[al] || al}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 13, color: '#1E6A34', fontWeight: 700 }}>
                    ✓ Không chứa 10 nhóm dị nguyên phổ biến — rất phù hợp chọn làm món thay thế an toàn cho trẻ dị ứng!
                  </div>
                )}
              </div>

              {/* BẢNG THÀNH PHẦN NGUYÊN LIỆU TRÊN 1 SUẤT CHUẨN */}
              {enriched.ingredients?.length > 0 && (
                <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid #E4D8B4', background: '#FFFDF8' }}>
                  <table style={MODAL_TABLE_STYLE}>
                    <thead>
                      <tr>
                        <th style={MODAL_TH_STYLE}>Nguyên liệu (Chuẩn Bộ Y tế)</th>
                        <th style={MODAL_TH_STYLE}>Ăn được / 1 trẻ</th>
                        <th style={MODAL_TH_STYLE}>% Thải bỏ</th>
                        <th style={MODAL_TH_STYLE}>Năng lượng</th>
                        <th style={MODAL_TH_STYLE}>Đạm · Béo · Bột</th>
                        <th style={MODAL_TH_STYLE}>Canxi · Sắt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {enriched.ingredients.map((ing, idx) => (
                        <tr key={`${ing.ingredientId}-${idx}`}>
                          <td style={MODAL_TD_STYLE}><strong>{ing.ingredientName}</strong></td>
                          <td style={MODAL_TD_STYLE}>{ing.quantity} {formatUnitVi(ing.unit, ing.ingredientName)}</td>
                          <td style={MODAL_TD_STYLE}>{ing.refusePct ? `${ing.refusePct}%` : '0%'}</td>
                          <td style={MODAL_TD_STYLE}><strong>{ing.calories || 0} Kcal</strong></td>
                          <td style={MODAL_TD_STYLE}>P {ing.protein || 0}g · L {ing.fat || 0}g · G {ing.carbs || 0}g</td>
                          <td style={MODAL_TD_STYLE}>Ca {ing.calciumMg || 0}mg · Fe {ing.ironMg || 0}mg</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {activeTab === 'calculator' && scaledCalculator && (
            <div
              style={{
                background: '#FFFDF8',
                border: '1px solid #E4D8B4',
                borderRadius: 14,
                padding: '16px 18px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
                <div>
                  <strong style={{ fontSize: 15, color: '#21365A' }}>
                    🧮 Tính nhẩm nhanh Định lượng Xuất kho / Đi chợ
                  </strong>
                  <div style={{ fontSize: 12.5, color: '#58677E' }}>
                    Chọn hoặc nhập sĩ số thực tế để tự động quy đổi từ gram/ml sang kg/lít chuẩn nhà bếp.
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {[25, 35, 50, 100, 200].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setServingsText(String(preset))}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 700,
                        border: parsedServings === preset ? '1.5px solid #237B3D' : '1px solid #D8CA9E',
                        background: parsedServings === preset ? '#E6F5D0' : '#FFFDF8',
                        color: parsedServings === preset ? '#1E6A34' : '#21365A',
                        cursor: 'pointer'
                      }}
                    >
                      {preset} suất
                    </button>
                  ))}
                  <input
                    type="number"
                    min="1"
                    max="2000"
                    aria-label="Số suất học sinh cần tính"
                    value={servingsText}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        setServingsText('');
                        return;
                      }
                      const clamped = Math.max(1, Math.min(2000, Math.round(Number(raw) || 1)));
                      setServingsText(String(clamped));
                    }}
                    onBlur={() => {
                      if (!servingsText || Number(servingsText) < 1) {
                        setServingsText(String(defaultServings));
                      }
                    }}
                    style={{
                      width: 86,
                      padding: '6px 10px',
                      borderRadius: 10,
                      border: '1.5px solid #237B3D',
                      fontWeight: 800,
                      color: '#21365A',
                      textAlign: 'center'
                    }}
                  />
                </div>
              </div>

              {scaledCalculator.rows.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: '#58677E' }}>
                  Món ăn này đang nhập Kcal thủ công, chưa khai báo định lượng nguyên liệu chi tiết để quy đổi đi chợ.
                </p>
              ) : (
                <>
                  <div style={{ overflowX: 'auto', borderRadius: 12, border: '1px solid #E4D8B4', background: '#FFFDF8' }}>
                    <table style={MODAL_TABLE_STYLE}>
                      <thead>
                        <tr>
                          <th style={MODAL_TH_STYLE}>Nguyên liệu cần chuẩn bị</th>
                          <th style={MODAL_TH_STYLE}>Ăn được / 1 trẻ</th>
                          <th style={MODAL_TH_STYLE}>Sạch ăn được ({scaledCalculator.servingsCount} suất)</th>
                          <th style={MODAL_TH_STYLE}>% Thải bỏ (Bộ Y tế)</th>
                          <th style={MODAL_TH_STYLE}>Cần mua đi chợ (Gross)</th>
                          <th style={MODAL_TH_STYLE}>Chi phí dự kiến</th>
                        </tr>
                      </thead>
                      <tbody>
                        {scaledCalculator.rows.map((r, i) => (
                          <tr key={i}>
                            <td style={MODAL_TD_STYLE}><strong>{r.ingredientName}</strong></td>
                            <td style={MODAL_TD_STYLE}>{r.perChildQty} {formatUnitVi(r.unit, r.ingredientName)}</td>
                            <td style={MODAL_TD_STYLE}>{r.scaledDisplay}</td>
                            <td style={MODAL_TD_STYLE}>{r.refusePct > 0 ? `${r.refusePct}%` : '0%'}</td>
                            <td style={MODAL_TD_STYLE}><strong style={{ color: '#1E6A34' }}>{r.grossPurchaseDisplay}</strong></td>
                            <td style={MODAL_TD_STYLE}>{r.estimatedCostVnd > 0 ? formatVnd(r.estimatedCostVnd) : 'Theo giá nhập kho'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {scaledCalculator.estimatedTotalCostVnd > 0 && (
                    <div
                      style={{
                        marginTop: 12,
                        padding: '10px 14px',
                        borderRadius: 10,
                        background: '#F4FBE8',
                        border: '1px solid #CBE5AE',
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                        fontSize: 13,
                        color: '#1E6A34',
                        fontWeight: 700
                      }}
                    >
                      <span>Chi phí nguyên liệu tham khảo / 1 suất: ~{formatVnd(scaledCalculator.estimatedPerChildCostVnd)}</span>
                      <span>Tổng dự kiến ({scaledCalculator.servingsCount} suất): ~{formatVnd(scaledCalculator.estimatedTotalCostVnd)}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* STICKY FOOTER */}
        <div
          style={{
            padding: '12px 24px',
            borderTop: '1px solid #E5D8B4',
            background: '#FAF3DF',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            flexShrink: 0
          }}
        >
          <span style={{ fontSize: 12, color: '#465B43', fontWeight: 600 }}>
            ⚖️ VBHN 01/VBHN-BGDĐT · TT 51/2020/TT-BGDĐT · Bảng TPTP Bộ Y tế 2017 · QĐ 1246/QĐ-BYT
          </span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setLegalModalOpen(true)}
            >
              ⚖️ Căn cứ Pháp lý
            </button>
            {onEditDish && (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => {
                  const target = dish;
                  onClose?.();
                  onEditDish(target);
                }}
              >
                <Icon name="edit" size={14} /> Chỉnh sửa món này
              </button>
            )}
            <button type="button" className="button button-primary" onClick={onClose}>
              Đóng chi tiết
            </button>
          </div>
        </div>
        <NutritionLegalReferenceModal
          isOpen={legalModalOpen}
          onClose={() => setLegalModalOpen(false)}
        />
      </div>
    </div>,
    document.body
  );
}

