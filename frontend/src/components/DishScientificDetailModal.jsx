/**
 * @fileoverview Hộp thoại Hồ sơ Khoa học, Quy trình Chế biến Chuẩn Mầm non & Cảnh báo Tương kỵ Món ăn — Nút Chi tiết `(i)`.
 * Thiết kế độ tương phản cao (WCAG AAA), cỡ chữ lớn rõ nét (14.5px – 23px) & Vector SVG Icon đồng bộ
 * giúp Giáo viên, Cô nuôi bếp và Ban Giám hiệu lớn tuổi hoặc cận thị dễ dàng đọc rõ.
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
import '../styles/nutritionAccessibleUi.css';

const DETAIL_TABS = [
  { key: 'cooking', icon: 'utensils', label: 'Cách nấu & Độ thô' },
  { key: 'safety', icon: 'alertTriangle', label: 'Tương kỵ & An toàn' },
  { key: 'science', icon: 'flask', label: 'Vi chất & Pháp lý' },
  { key: 'calculator', icon: 'calculator', label: 'Quy đổi Đi chợ' }
];

const MODAL_TABLE_STYLE = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 14.5
};

const MODAL_TH_STYLE = {
  textAlign: 'left',
  padding: '11px 14px',
  background: '#F1F5F9',
  borderBottom: '2px solid #94A3B8',
  color: '#0F172A',
  fontWeight: 800,
  fontSize: 13.5,
  whiteSpace: 'nowrap'
};

const MODAL_TD_STYLE = {
  padding: '11px 14px',
  borderBottom: '1px solid #CBD5E1',
  color: '#0F172A',
  fontSize: 14.5,
  lineHeight: 1.5,
  verticalAlign: 'middle'
};

const stripLeadingEmoji = (text = '') =>
  String(text || '').replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*/u, '');

const formatVnd = (n) =>
  `${new Intl.NumberFormat('vi-VN').format(Math.max(0, Math.round(Number(n) || 0)))} đ`;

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

  const currentDishKey = dish?._id || dish?.code || null;
  const activeTab = dishState.dishId === currentDishKey ? dishState.activeTab : 'cooking';
  const servingsText =
    dishState.dishId === currentDishKey ? dishState.servingsText : String(defaultServings);
  const parsedServings = Math.max(
    1,
    Math.min(2000, Math.round(Number(servingsText) || defaultServings))
  );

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

  const enriched = useMemo(() => (dish ? ensureClientDishScientific(dish) : null), [dish]);

  const catalogConflicts = useMemo(
    () => (enriched ? findConflictingDishesInCatalog(enriched, allDishes) : []),
    [enriched, allDishes]
  );

  const scaledCalculator = useMemo(
    () =>
      enriched
        ? calculateScaledIngredientsForServings(enriched, parsedServings, masterIngredients)
        : null,
    [enriched, parsedServings, masterIngredients]
  );

  if (!isOpen || !enriched) return null;

  const incompatibilities =
    Array.isArray(enriched.incompatibilities) && enriched.incompatibilities.length > 0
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
          maxWidth: 920,
          width: '96%',
          maxHeight: 'min(92dvh, 900px)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: 0,
          borderRadius: 18,
          border: '1.5px solid #94A3B8',
          background: '#FFFFFF'
        }}
      >
        {/* STICKY HEADER */}
        <div
          style={{
            padding: '20px 24px 16px',
            borderBottom: '1.5px solid #CBD5E1',
            background: '#F8FAFC',
            flexShrink: 0
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
                <span className={`na-badge ${enriched.isSystemTemplate ? 'na-badge-green' : 'na-badge-blue'}`}>
                  <Icon name={enriched.isSystemTemplate ? 'shieldCheck' : 'building'} size={15} />
                  {enriched.isSystemTemplate
                    ? `KHO CHUẨN · ${enriched.code || 'HN'}`
                    : 'MÓN RIÊNG NHÀ TRƯỜNG'}
                </span>
                <span className="na-badge na-badge-amber">
                  {DISH_CATEGORY_LABELS_VI[enriched.category] || enriched.category}
                </span>
                <span className="na-badge na-badge-slate">
                  Khẩu phần ăn được: {enriched.servingSizeGram || 150}g
                  {enriched.grossPurchaseGram > (enriched.servingSizeGram || 0)
                    ? ` (Mua chợ ~${enriched.grossPurchaseGram}g)`
                    : ''}
                </span>
                {enriched.region && (
                  <span className="na-badge na-badge-blue">
                    <Icon name="mapPin" size={14} />
                    {REGION_LABELS_VI[enriched.region] || enriched.region}
                  </span>
                )}
                {enriched.isAllergyAlternative && (
                  <span className="na-badge na-badge-green">
                    <Icon name="shieldCheck" size={14} />
                    Khay An toàn Thay thế Dị ứng
                  </span>
                )}
                <span className="na-badge na-badge-slate">
                  {enriched.primaryProteinGroup === 'none' && (!dish?.ingredients || dish.ingredients.length === 0)
                ? 'Chưa phân nhóm nguyên liệu (nhập tay)'
                : stripLeadingEmoji(PROTEIN_GROUP_LABELS_VI[enriched.primaryProteinGroup] || 'Cân đối thực vật')}
                </span>
              </div>

              <h2 style={{ margin: 0, fontSize: 23, fontWeight: 800, color: '#0F172A', lineHeight: 1.3 }}>
                {enriched.name}
              </h2>

              {enriched.nutritionQualityNote && (
                <p
                  style={{
                    margin: '7px 0 0',
                    fontSize: 15,
                    color: '#1E293B',
                    fontWeight: 500,
                    lineHeight: 1.5,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8
                  }}
                >
                  <Icon name="info" size={18} />
                  <span>{stripLeadingEmoji(enriched.nutritionQualityNote)}</span>
                </p>
              )}
            </div>

            <button
              type="button"
              className="na-btn na-btn-outline"
              aria-label="Đóng chi tiết món ăn"
              onClick={onClose}
              style={{ minWidth: 44, padding: '8px 12px', flexShrink: 0 }}
            >
              <Icon name="close" size={20} />
            </button>
          </div>

          {/* THANH CHUYỂN TAB CHI TIẾT — GỌN 1 HÀNG 4 CỘT RÕ RÀNG */}
          <div className="na-modal-tabs" role="tablist" aria-label="Các mục thông tin chi tiết món ăn">
            {DETAIL_TABS.map((t) => {
              const active = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(t.key)}
                  className={`na-modal-tab ${active ? 'is-active' : ''}`}
                >
                  <Icon name={t.icon} size={17} />
                  <span>{t.label}</span>
                  {t.key === 'safety' && (incompatibilities.length > 0 || catalogConflicts.length > 0) && (
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 999,
                        fontSize: 12.5,
                        fontWeight: 800,
                        background: active ? '#FFFFFF' : hardConflictCount > 0 ? '#FEE2E2' : '#FEF3C7',
                        color: active ? '#14532D' : hardConflictCount > 0 ? '#991B1B' : '#78350F'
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
            padding: '20px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16
          }}
        >
          <NutritionBalanceWidget variant="compact" mode="dish" nutrition={enriched} />

          {activeTab === 'cooking' && (
            <>
              {/* KHỐI 1: SƠ CHẾ & KIỂM THỰC ĐẦU VÀO */}
              <div
                style={{
                  background: '#F0FDF4',
                  border: '1.5px solid #86EFAC',
                  borderRadius: 14,
                  padding: '16px 18px'
                }}
              >
                <div style={{ fontSize: 14.5, fontWeight: 800, color: '#14532D', textTransform: 'uppercase', marginBottom: 8 }}>
                  1. Sơ chế sạch &amp; Kiểm thực đầu vào (Khu Sống riêng biệt)
                </div>
                <p style={{ margin: 0, fontSize: 15, color: '#0F172A', lineHeight: 1.6 }}>
                  {enriched.prepInstructions ||
                    enriched.recipe ||
                    'Rửa sạch nguyên liệu dưới vòi nước chảy, phân loại dao thớt sống – chín theo quy trình bếp ăn một chiều.'}
                </p>
                {enriched.foodSafetyNote && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: '10px 13px',
                      borderRadius: 10,
                      background: '#FEF3C7',
                      border: '1px solid #F59E0B',
                      color: '#78350F',
                      fontSize: 14.5,
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8
                    }}
                  >
                    <Icon name="shieldCheck" size={18} />
                    <span>{stripLeadingEmoji(enriched.foodSafetyNote)}</span>
                  </div>
                )}
              </div>

              {/* KHỐI 2: CÁC BƯỚC CHẾ BIẾN CHI TIẾT */}
              <div
                style={{
                  background: '#FFFFFF',
                  border: '1.5px solid #CBD5E1',
                  borderRadius: 14,
                  padding: '16px 18px'
                }}
              >
                <div style={{ fontSize: 14.5, fontWeight: 800, color: '#0F172A', textTransform: 'uppercase', marginBottom: 12 }}>
                  2. Quy trình chế biến từng bước chuẩn Bếp Mầm non
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {(enriched.cookingSteps?.length > 0
                    ? enriched.cookingSteps
                    : [
                        enriched.recipe ||
                          'Chế biến chín kỹ hoàn toàn ở nhiệt độ tâm thực phẩm >= 75°C, nêm nhạt vừa ăn cho trẻ mầm non.'
                      ]
                  ).map((stepText, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        gap: 12,
                        alignItems: 'flex-start',
                        padding: '12px 14px',
                        borderRadius: 10,
                        background: '#F8FAFC',
                        border: '1px solid #CBD5E1'
                      }}
                    >
                      <span
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 999,
                          background: '#15803D',
                          color: '#FFFFFF',
                          fontSize: 14.5,
                          fontWeight: 800,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}
                      >
                        {idx + 1}
                      </span>
                      <span style={{ fontSize: 15, color: '#0F172A', lineHeight: 1.6, fontWeight: 500 }}>
                        {stepText}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* KHỐI 3: ĐỘ THÔ / KÍCH THƯỚC CẮT THEO 3 LỨA TUỔI */}
              <div
                style={{
                  background: '#FFFFFF',
                  border: '1.5px solid #CBD5E1',
                  borderRadius: 14,
                  padding: '16px 18px'
                }}
              >
                <div style={{ fontSize: 14.5, fontWeight: 800, color: '#0F172A', textTransform: 'uppercase', marginBottom: 12 }}>
                  3. Điều chỉnh Độ thô &amp; Kết cấu theo Lứa tuổi (Phòng hóc nghẹn)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
                  {[
                    ['Mầm cháo / Nhũ nhi (6–18 tháng)', enriched.textureByAge?.infant],
                    ['Khối Nhà trẻ (18–36 tháng)', enriched.textureByAge?.nursery],
                    ['Khối Mẫu giáo (3–6 tuổi)', enriched.textureByAge?.preschool]
                  ].map(([title, desc]) => {
                    const isRestricted = /^CHỐNG CHỈ ĐỊNH/i.test(stripLeadingEmoji(desc || ''));
                    const cleanDesc = stripLeadingEmoji(
                      desc || 'Chế biến chín mềm, cắt vừa miệng trẻ theo độ tuổi.'
                    );
                    return (
                      <div
                        key={title}
                        style={{
                          padding: '13px 14px',
                          borderRadius: 12,
                          background: isRestricted ? '#FEF2F2' : '#F8FAFC',
                          border: `1.5px solid ${isRestricted ? '#FCA5A5' : '#CBD5E1'}`
                        }}
                      >
                        <strong
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 7,
                            fontSize: 14.5,
                            color: isRestricted ? '#991B1B' : '#14532D',
                            marginBottom: 6
                          }}
                        >
                          <Icon name={isRestricted ? 'ban' : 'users'} size={17} />
                          <span>{title}</span>
                        </strong>
                        <span style={{ display: 'block', fontSize: 14.5, color: '#0F172A', lineHeight: 1.55 }}>
                          {cleanDesc}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* KHỐI 4: QUY CHUẨN LƯU MẪU 24H (QĐ 1246/QĐ-BYT) */}
              <div
                style={{
                  background: '#EFF6FF',
                  border: '1.5px solid #93C5FD',
                  borderRadius: 14,
                  padding: '14px 18px',
                  fontSize: 14.5,
                  color: '#1E3A8A',
                  lineHeight: 1.6,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10
                }}
              >
                <Icon name="flask" size={20} />
                <div>
                  <strong>Quy chuẩn Lưu mẫu Thức ăn 24h (Quyết định 1246/QĐ-BYT): </strong>
                  {enriched.sampleRetentionRule ||
                    'Lưu tối thiểu 100g (món đặc) hoặc 150ml (món lỏng) ở 2°C – 8°C đủ 24 giờ.'}
                </div>
              </div>
            </>
          )}

          {activeTab === 'safety' && (
            <>
              <div
                style={{
                  padding: '14px 18px',
                  borderRadius: 12,
                  background: '#FEF3C7',
                  border: '1.5px solid #F59E0B',
                  fontSize: 14.5,
                  color: '#78350F',
                  lineHeight: 1.6
                }}
              >
                <strong>Nguyên tắc Khoa học Nhi khoa &amp; VSATTP:</strong> Hệ thống phân tách rõ{' '}
                <strong style={{ color: '#991B1B' }}>Chặn cứng (Nguy cơ ngộ độc / Dị ứng cấp / Hóc nghẹn)</strong> và{' '}
                <strong style={{ color: '#92400E' }}>Lưu ý tiêu hóa (Kết tủa khó tiêu / Cạnh tranh hấp thu vi chất)</strong>.
                Khi dùng chức năng <em>Tự động xếp thực đơn</em>, hệ thống tự động loại bỏ hoàn toàn các cặp xung đột này.
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {incompatibilities.map((inc, idx) => {
                  const isHard = inc.severity === 'hard_block';
                  return (
                    <article
                      key={idx}
                      style={{
                        padding: '15px 18px',
                        borderRadius: 14,
                        background: isHard ? '#FEF2F2' : '#FFFBEB',
                        border: `1.5px solid ${isHard ? '#DC2626' : '#D97706'}`
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 15.5, color: isHard ? '#991B1B' : '#78350F' }}>
                          <Icon name={isHard ? 'ban' : 'alertTriangle'} size={18} />
                          <span>
                            {isHard ? 'KHÔNG KẾT HỢP CÙNG: ' : 'HẠN CHẾ DÙNG SÁT GIỜ VỚI: '}
                            {inc.targetLabel}
                          </span>
                        </strong>
                        <span className={`na-badge ${isHard ? 'na-badge-red' : 'na-badge-amber'}`}>
                          {isHard ? 'Chặn cứng khi xếp món' : 'Cảnh báo tiêu hóa / hấp thu'}
                        </span>
                      </div>
                      {inc.timingRule && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 14.5, fontWeight: 700, color: '#14532D', marginBottom: 6 }}>
                          <Icon name="clock" size={16} />
                          <span>Quy tắc an toàn: {inc.timingRule}</span>
                        </div>
                      )}
                      <div style={{ fontSize: 14.5, color: '#0F172A', lineHeight: 1.55 }}>
                        <strong>Cơ chế khoa học:</strong> {inc.reason}
                      </div>
                      {inc.symptomRisk && (
                        <div style={{ fontSize: 14.5, color: isHard ? '#991B1B' : '#78350F', marginTop: 6, fontWeight: 700 }}>
                          Biểu hiện nguy cơ ở trẻ: {inc.symptomRisk}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              <div
                style={{
                  background: '#FFFFFF',
                  border: '1.5px solid #CBD5E1',
                  borderRadius: 14,
                  padding: '16px 18px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14.5, fontWeight: 800, color: '#0F172A', textTransform: 'uppercase', marginBottom: 10 }}>
                  <Icon name="search" size={17} />
                  <span>Đối chiếu trực tiếp với các món trong Kho ({catalogConflicts.length} món cần tránh ghép chung bữa)</span>
                </div>
                {catalogConflicts.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 15, color: '#14532D', fontWeight: 700 }}>
                    Món ăn này rất lành tính — hiện không có xung đột trực tiếp với các món khác trong danh mục.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {catalogConflicts.map(({ dish: otherDish, severity, reason }) => (
                      <div
                        key={otherDish._id}
                        style={{
                          padding: '11px 14px',
                          borderRadius: 10,
                          background: severity === 'hard_block' ? '#FEF2F2' : '#FFFBEB',
                          border: `1px solid ${severity === 'hard_block' ? '#FCA5A5' : '#FCD34D'}`,
                          fontSize: 14.5
                        }}
                      >
                        <div style={{ fontWeight: 800, color: severity === 'hard_block' ? '#991B1B' : '#78350F' }}>
                          {severity === 'hard_block' ? 'Tránh xếp cùng bữa:' : 'Cần giãn cách giờ:'} {otherDish.name}{' '}
                          <span style={{ fontWeight: 600 }}>
                            ({DISH_CATEGORY_LABELS_VI[otherDish.category] || otherDish.category})
                          </span>
                        </div>
                        <div style={{ color: '#1E293B', marginTop: 4, lineHeight: 1.5 }}>{reason}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'science' && (
            <>
              <div
                style={{
                  background: '#F0FDF4',
                  border: '1.5px solid #86EFAC',
                  borderRadius: 14,
                  padding: '16px 18px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                  <div style={{ fontSize: 14.5, fontWeight: 800, color: '#14532D', textTransform: 'uppercase' }}>
                    Hàm lượng Vi chất &amp; Chất xơ trên 1 Suất Trẻ (Bảng TPTP Việt Nam — Bộ Y tế 2017)
                  </div>
                  <button
                    type="button"
                    className="na-btn na-btn-legal"
                    onClick={() => setLegalModalOpen(true)}
                    style={{ minHeight: 38, padding: '6px 12px', fontSize: 13.5 }}
                  >
                    <Icon name="scale" size={15} /> Xem Bảng Định mức Pháp lý
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 10 }}>
                  {[
                    { label: 'Canxi (Ca)', val: `${enriched.calciumMg || 0} mg`, sub: 'Xương & răng' },
                    { label: 'Sắt (Fe)', val: `${enriched.ironMg || 0} mg`, sub: 'Tạo máu' },
                    { label: 'Kẽm (Zn)', val: `${enriched.zincMg || 0} mg`, sub: 'Vị giác & miễn dịch' },
                    { label: 'Vitamin A', val: `${enriched.vitaminAMcg || 0} mcg`, sub: 'Thị lực & niêm mạc' },
                    { label: 'Vitamin C', val: `${enriched.vitaminCMg || 0} mg`, sub: 'Tăng hấp thu Sắt' },
                    { label: 'Vitamin D', val: `${enriched.vitaminDMcg || 0} mcg`, sub: 'Hấp thu Canxi' },
                    { label: 'Chất xơ', val: `${enriched.fiber || 0} g`, sub: 'Ngừa táo bón' },
                    { label: 'Natri tự nhiên', val: `${enriched.sodiumMg || 0} mg`, sub: 'Kiểm soát nhạt' }
                  ].map((item) => (
                    <div
                      key={item.label}
                      style={{
                        background: '#FFFFFF',
                        border: '1px solid #86EFAC',
                        borderRadius: 10,
                        padding: '10px 12px'
                      }}
                    >
                      <div style={{ fontSize: 13.5, color: '#1E293B', fontWeight: 700 }}>{item.label}</div>
                      <div style={{ fontSize: 18, fontWeight: 800, color: '#14532D', marginTop: 3 }}>{item.val}</div>
                      <div style={{ fontSize: 13, color: '#334155', fontWeight: 500 }}>{item.sub}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div
                style={{
                  background: '#F8FAFC',
                  border: '1.5px solid #CBD5E1',
                  borderRadius: 14,
                  padding: '16px 18px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14.5, fontWeight: 800, color: '#0F172A', textTransform: 'uppercase', marginBottom: 8 }}>
                  <Icon name="scale" size={17} />
                  <span>Căn cứ Văn bản Quy phạm Pháp luật &amp; Tiêu chuẩn Áp dụng</span>
                </div>
                <div style={{ fontSize: 14.5, color: '#0F172A', fontWeight: 700, marginBottom: 10, lineHeight: 1.5 }}>
                  {enriched.legalCitationSummary ||
                    'VBHN 01/VBHN-BGDĐT (TT 51/2020/TT-BGDĐT), Bảng TPTP Việt Nam (Bộ Y tế 2017) & QĐ 1246/QĐ-BYT'}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(Array.isArray(enriched.legalBasisCodes) && enriched.legalBasisCodes.length > 0
                    ? enriched.legalBasisCodes
                    : ['VBHN_01_2021_BGDDT', 'TT_51_2020_BGDDT', 'BANG_TPTP_VN_2017_BYT', 'QD_1246_2017_BYT']
                  ).map((code) => {
                    const doc = NUTRITION_LEGAL_DOCUMENTS_CLIENT.find((d) => d.code === code);
                    return (
                      <span key={code} className="na-badge na-badge-slate">
                        {doc ? `${doc.documentNumber} (${doc.issuingAuthority})` : code}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
                <div style={{ background: '#F8FAFC', border: '1.5px solid #CBD5E1', borderRadius: 14, padding: '16px 18px' }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#14532D', textTransform: 'uppercase', marginBottom: 10 }}>
                    Vi chất dinh dưỡng chủ đạo
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {(enriched.micronutrientHighlights?.length > 0
                      ? enriched.micronutrientHighlights
                      : ['Cân đối Đạm – Béo – Tinh bột thiết yếu']
                    ).map((m, idx) => (
                      <span key={idx} className="na-badge na-badge-green">
                        <Icon name="check" size={14} /> {m}
                      </span>
                    ))}
                  </div>
                </div>

                <div style={{ background: '#F8FAFC', border: '1.5px solid #CBD5E1', borderRadius: 14, padding: '16px 18px' }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#0F172A', textTransform: 'uppercase', marginBottom: 10 }}>
                    Chế độ dinh dưỡng khuyên dùng
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {(enriched.suitableDietModes?.length > 0 ? enriched.suitableDietModes : ['balanced']).map(
                      (mode) => (
                        <span key={mode} className="na-badge na-badge-slate">
                          {stripLeadingEmoji(DIETARY_REGIME_SHORT_LABELS_VI[mode] || mode)}
                        </span>
                      )
                    )}
                  </div>
                </div>
              </div>

              <div style={{ background: '#FFFFFF', border: '1.5px solid #CBD5E1', borderRadius: 14, padding: '16px 18px' }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: '#0F172A', textTransform: 'uppercase', marginBottom: 10 }}>
                  Độ tuổi phù hợp &amp; Cảnh báo Dị nguyên Bắt buộc
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                  {(enriched.ageGroup?.length ? enriched.ageGroup : ['all']).map((ag) => (
                    <span key={ag} className="na-badge na-badge-amber">
                      Độ tuổi: {DISH_AGE_TAG_LABELS_VI[ag] || ag}
                    </span>
                  ))}
                </div>
                {enriched.allergens?.length > 0 ? (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <strong style={{ fontSize: 14.5, color: '#991B1B' }}>
                      Dị nguyên cần tách khay riêng nếu trẻ bị dị ứng:
                    </strong>
                    {enriched.allergens.map((al) => (
                      <span key={al} className="na-badge na-badge-red">
                        {ALLERGEN_LABELS_VI[al] || al}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 14.5, color: '#14532D', fontWeight: 700 }}>
                    Không chứa 10 nhóm dị nguyên phổ biến — phù hợp chọn làm món thay thế an toàn cho trẻ dị ứng.
                  </div>
                )}
              </div>

              {enriched.ingredients?.length > 0 && (
                <div style={{ overflowX: 'auto', borderRadius: 12, border: '1.5px solid #CBD5E1', background: '#FFFFFF' }}>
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
                          <td style={MODAL_TD_STYLE}>
                            <strong>{ing.ingredientName}</strong>
                          </td>
                          <td style={MODAL_TD_STYLE}>
                            {ing.quantity} {formatUnitVi(ing.unit, ing.ingredientName)}
                          </td>
                          <td style={MODAL_TD_STYLE}>{ing.refusePct ? `${ing.refusePct}%` : '0%'}</td>
                          <td style={MODAL_TD_STYLE}>
                            <strong>{ing.calories || 0} Kcal</strong>
                          </td>
                          <td style={MODAL_TD_STYLE}>
                            P {ing.protein || 0}g · L {ing.fat || 0}g · G {ing.carbs || 0}g
                          </td>
                          <td style={MODAL_TD_STYLE}>
                            Ca {ing.calciumMg || 0}mg · Fe {ing.ironMg || 0}mg
                          </td>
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
                background: '#FFFFFF',
                border: '1.5px solid #CBD5E1',
                borderRadius: 14,
                padding: '18px 20px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 16 }}>
                <div>
                  <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 16.5, color: '#0F172A' }}>
                    <Icon name="calculator" size={19} />
                    <span>Tính nhanh Định lượng Xuất kho / Đi chợ</span>
                  </strong>
                  <div style={{ fontSize: 14, color: '#334155', marginTop: 2 }}>
                    Chọn hoặc nhập sĩ số thực tế để tự động quy đổi từ gram/ml sang kg/lít chuẩn nhà bếp.
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {[25, 35, 50, 100, 200].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setServingsText(String(preset))}
                      style={{
                        minHeight: 38,
                        padding: '6px 12px',
                        borderRadius: 999,
                        fontSize: 14,
                        fontWeight: 700,
                        border: parsedServings === preset ? '2px solid #15803D' : '1px solid #94A3B8',
                        background: parsedServings === preset ? '#DCFCE7' : '#FFFFFF',
                        color: parsedServings === preset ? '#14532D' : '#0F172A',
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
                      width: 94,
                      minHeight: 40,
                      padding: '6px 10px',
                      borderRadius: 10,
                      border: '2px solid #15803D',
                      fontSize: 15,
                      fontWeight: 800,
                      color: '#0F172A',
                      textAlign: 'center'
                    }}
                  />
                </div>
              </div>

              {scaledCalculator.rows.length === 0 ? (
                <p style={{ margin: 0, fontSize: 15, color: '#334155' }}>
                  Món ăn này đang nhập Kcal thủ công, chưa khai báo định lượng nguyên liệu chi tiết để quy đổi đi chợ.
                </p>
              ) : (
                <>
                  <div style={{ overflowX: 'auto', borderRadius: 12, border: '1.5px solid #CBD5E1', background: '#FFFFFF' }}>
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
                            <td style={MODAL_TD_STYLE}>
                              <strong>{r.ingredientName}</strong>
                            </td>
                            <td style={MODAL_TD_STYLE}>
                              {r.perChildQty} {formatUnitVi(r.unit, r.ingredientName)}
                            </td>
                            <td style={MODAL_TD_STYLE}>{r.scaledDisplay}</td>
                            <td style={MODAL_TD_STYLE}>{r.refusePct > 0 ? `${r.refusePct}%` : '0%'}</td>
                            <td style={MODAL_TD_STYLE}>
                              <strong style={{ color: '#14532D' }}>{r.grossPurchaseDisplay}</strong>
                            </td>
                            <td style={MODAL_TD_STYLE}>
                              {r.estimatedCostVnd > 0 ? formatVnd(r.estimatedCostVnd) : 'Theo giá nhập kho'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {scaledCalculator.estimatedTotalCostVnd > 0 && (
                    <div
                      style={{
                        marginTop: 14,
                        padding: '12px 16px',
                        borderRadius: 10,
                        background: '#F0FDF4',
                        border: '1.5px solid #86EFAC',
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 10,
                        fontSize: 15,
                        color: '#14532D',
                        fontWeight: 800
                      }}
                    >
                      <span>
                        Chi phí nguyên liệu tham khảo / 1 suất: ~{formatVnd(scaledCalculator.estimatedPerChildCostVnd)}
                      </span>
                      <span>
                        Tổng dự kiến ({scaledCalculator.servingsCount} suất): ~{formatVnd(scaledCalculator.estimatedTotalCostVnd)}
                      </span>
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
            padding: '14px 24px',
            borderTop: '1.5px solid #CBD5E1',
            background: '#F8FAFC',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            flexShrink: 0
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13.5, color: '#1E293B', fontWeight: 700 }}>
            <Icon name="scale" size={16} />
            <span>VBHN 01/VBHN-BGDĐT · TT 51/2020/TT-BGDĐT · Bảng TPTP Bộ Y tế 2017 · QĐ 1246/QĐ-BYT</span>
          </span>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="na-btn na-btn-legal"
              onClick={() => setLegalModalOpen(true)}
            >
              <Icon name="scale" size={16} /> Căn cứ Pháp lý
            </button>
            {onEditDish && (
              <button
                type="button"
                className="na-btn na-btn-outline"
                onClick={() => {
                  const target = dish;
                  onClose?.();
                  onEditDish(target);
                }}
              >
                <Icon name="edit" size={16} /> Chỉnh sửa món này
              </button>
            )}
            <button type="button" className="na-btn na-btn-primary" onClick={onClose}>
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
