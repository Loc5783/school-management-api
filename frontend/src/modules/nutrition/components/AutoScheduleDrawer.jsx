/**
 * @fileoverview Ngăn Xếp Lịch Thực Đơn Ngẫu Nhiên 5 Ngày Kết Hợp Món Riêng Của Trường (`AutoScheduleDrawer`).
 *
 * Hỗ trợ nhà trường:
 * - Bấm "+ Thêm món riêng của trường" ngay tại chỗ mà không cần đóng bảng lập thực đơn.
 * - Chọn rõ 4 chế độ kết hợp giữa Món riêng của trường và Kho chuẩn Bộ Y tế.
 * - Ghim các món đặc trưng của trường bắt buộc xuất hiện trong lịch tuần đang xếp ngẫu nhiên.
 * - Hiển thị thống kê minh bạch số bữa lấy từ Món riêng của trường vs Kho chuẩn sau mỗi lần xếp.
 */
import Icon from '../../../components/Icon';
import { REGION_OPTIONS_VI } from '../../../utils/nutritionAnalytics';
import { cleanFoodLabel } from '../../../utils/nutritionHelpers';
import {
  DIETARY_REGIME_OPTIONS,
  EXTENDED_AGE_GROUP_OPTIONS
} from '../../../utils/nutritionScienceEngine';
import '../styles/schoolMenuRandom.css';

const SOURCE_MODE_CARDS = [
  {
    key: 'prioritize_school',
    title: '★ Ưu tiên Món trường + Bù Kho chuẩn',
    hint: 'Đưa tối đa món riêng của trường vào lịch 5 ngày, tự bù món chuẩn cho bữa còn thiếu'
  },
  {
    key: 'blend_all',
    title: 'Trộn ngẫu nhiên Món trường & Kho chuẩn',
    hint: 'Quay ngẫu nhiên đa dạng giữa cả món của trường và 220 món Bộ Y tế'
  },
  {
    key: 'school_only',
    title: 'Tối đa Món riêng của trường',
    hint: 'Ưu tiên tuyệt đối món của trường ở mọi nhóm bữa đã có món'
  },
  {
    key: 'platform_only',
    title: 'Chỉ dùng Kho chuẩn Bộ Y tế',
    hint: 'Chỉ lấy từ 220 món chuẩn Viện Dinh dưỡng Quốc gia'
  }
];

export default function AutoScheduleDrawer({
  schoolDishes = [],
  totalDishesCount = 0,
  dishSourceMode,
  setDishSourceMode,
  pinnedDishIds = [],
  onTogglePinDish,
  onPinAllSchoolDishes,
  onClearPinnedDishes,
  onOpenQuickAddDish,
  autoInventoryMode,
  setAutoInventoryMode,
  strictStockOnly,
  setStrictStockOnly,
  autoAgeGroup,
  setAutoAgeGroup,
  autoDietaryRegime,
  setAutoDietaryRegime,
  autoRegion,
  setAutoRegion,
  autoSeason,
  setAutoSeason,
  autoAllergyPolicy,
  setAutoAllergyPolicy,
  autoGenerating,
  submitting,
  autoGenError,
  lastAutoSummary,
  onRunAutoGenerate
}) {
  const pinnedSet = new Set(pinnedDishIds.map(String));

  return (
    <div className="wmb-drawer">
      {/* 1. THANH QUẢN LÝ & THÊM NHANH MÓN ĂN RIÊNG CỦA TRƯỜNG NGAY TRONG BỘ XẾP NGẪU NHIÊN */}
      <div className="smr-school-bar">
        <div className="smr-school-bar-info">
          <span className="smr-school-count-badge">
            ★ Món riêng của trường: {schoolDishes.length} món
          </span>
          <span>
            {schoolDishes.length === 0
              ? 'Trường chưa thêm món riêng nào. Bạn có thể bấm "+ Thêm món riêng của trường" để đưa ngay vào lịch ngẫu nhiên!'
              : 'Hệ thống sẽ tự động xoay vòng món riêng của trường vào các ngày Thứ Hai – Thứ Sáu và tránh lặp món.'}
          </span>
        </div>

        <button
          type="button"
          className="smr-add-school-btn"
          disabled={submitting || autoGenerating}
          onClick={onOpenQuickAddDish}
        >
          <Icon name="plus" size={14} />
          <span>Thêm món riêng của trường</span>
        </button>
      </div>

      {/* 2. CHỌN CƠ CHẾ KẾT HỢP NGUỒN MÓN ĂN KHI XẾP NGẪU NHIÊN */}
      <div className="smr-source-modes" role="radiogroup" aria-label="Cơ chế chọn nguồn món ăn khi xếp ngẫu nhiên">
        {SOURCE_MODE_CARDS.map((card) => {
          const active = dishSourceMode === card.key;
          return (
            <button
              key={card.key}
              type="button"
              role="radio"
              aria-checked={active}
              className={`smr-source-card ${active ? 'is-active' : ''}`}
              onClick={() => setDishSourceMode(card.key)}
            >
              <strong>{card.title}</strong>
              <small>{card.hint}</small>
            </button>
          );
        })}
      </div>

      {/* 3. GHIM CÁC MÓN RIÊNG CỦA TRƯỜNG BẮT BUỘC CÓ TRONG TUẦN NÀY (KHI TRƯỜNG ĐÃ CÓ MÓN RIÊNG) */}
      {schoolDishes.length > 0 && dishSourceMode !== 'platform_only' && (
        <div className="smr-pin-box">
          <div className="smr-pin-header">
            <span>
              <strong>Ghim món của trường bắt buộc xếp vào tuần này ({pinnedDishIds.length} món đã ghim):</strong>{' '}
              Bấm vào tên món để ghim/bỏ ghim (nếu không ghim, hệ thống vẫn tự bốc ngẫu nhiên từ {schoolDishes.length} món của trường).
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="wmb-pill" onClick={onPinAllSchoolDishes}>
                Ghim nhanh ({Math.min(10, schoolDishes.length)} món)
              </button>
              {pinnedDishIds.length > 0 && (
                <button type="button" className="wmb-pill" onClick={onClearPinnedDishes}>
                  Bỏ ghim
                </button>
              )}
            </div>
          </div>

          <div className="smr-pin-chips">
            {schoolDishes.map((dish) => {
              const idStr = String(dish._id);
              const isPinned = pinnedSet.has(idStr);
              return (
                <button
                  key={idStr}
                  type="button"
                  className={`smr-pin-chip ${isPinned ? 'is-pinned' : ''}`}
                  onClick={() => onTogglePinDish?.(idStr)}
                  title="Bấm để ghim hoặc bỏ ghim món riêng này vào lịch tuần đang xếp"
                >
                  <span>{isPinned ? '📌' : '+'}</span>
                  <span>{cleanFoodLabel(dish.name)}</span>
                  <small style={{ opacity: 0.8 }}>({dish.calories || 0} Kcal)</small>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. CẤU HÌNH KHOA HỌC DINH DƯỠNG & ĐỐI CHIẾU TỒN KHO FEFO */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <strong style={{ fontSize: 13, color: '#14532D' }}>
          Tiêu chí cân đối dinh dưỡng &amp; xoay vòng nhóm Đạm 5 ngày:
        </strong>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`wmb-pill ${autoInventoryMode === 'use_inventory' ? 'is-active' : ''}`}
            onClick={() => setAutoInventoryMode('use_inventory')}
          >
            Ưu tiên Tồn kho (FEFO)
          </button>
          <button
            type="button"
            className={`wmb-pill ${autoInventoryMode === 'ignore_inventory' ? 'is-active' : ''}`}
            onClick={() => setAutoInventoryMode('ignore_inventory')}
          >
            Tối ưu Dinh dưỡng (Không phụ thuộc kho)
          </button>
        </div>
      </div>

      <div className="wmb-auto-grid">
        <div className="wmb-auto-field">
          <label>Độ tuổi</label>
          <select className="wmb-select" style={{ width: '100%' }} value={autoAgeGroup} onChange={(e) => setAutoAgeGroup(e.target.value)}>
            <option value="auto">Theo khối lớp đang chọn</option>
            {EXTENDED_AGE_GROUP_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        <div className="wmb-auto-field">
          <label>Chế độ dinh dưỡng</label>
          <select className="wmb-select" style={{ width: '100%' }} value={autoDietaryRegime} onChange={(e) => setAutoDietaryRegime(e.target.value)}>
            {DIETARY_REGIME_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        <div className="wmb-auto-field">
          <label>Vùng miền</label>
          <select className="wmb-select" style={{ width: '100%' }} value={autoRegion} onChange={(e) => setAutoRegion(e.target.value)}>
            {REGION_OPTIONS_VI.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        <div className="wmb-auto-field">
          <label>Mùa &amp; Xử lý dị ứng</label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <select className="wmb-select" value={autoSeason} onChange={(e) => setAutoSeason(e.target.value)}>
              <option value="all_year">Quanh năm</option>
              <option value="spring_summer">Xuân–Hè</option>
              <option value="autumn_winter">Thu–Đông</option>
            </select>
            <select className="wmb-select" value={autoAllergyPolicy} onChange={(e) => setAutoAllergyPolicy(e.target.value)}>
              <option value="auto_substitute">Tách khay riêng</option>
              <option value="exclude_completely">Né dị nguyên</option>
            </select>
          </div>
        </div>

        <div style={{ display: 'grid', gap: 5 }}>
          {autoInventoryMode === 'use_inventory' && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#14532D' }}>
              <input type="checkbox" checked={strictStockOnly} onChange={(e) => setStrictStockOnly(e.target.checked)} />
              Chỉ lấy món đủ 100% kho
            </label>
          )}
          <button
            type="button"
            className="button button-primary"
            disabled={autoGenerating || submitting || totalDishesCount === 0}
            onClick={onRunAutoGenerate}
            style={{ width: '100%', justifyContent: 'center' }}
          >
            <Icon name="sparkles" size={14} />
            {autoGenerating ? 'Đang xếp lịch...' : 'Chạy xếp ngẫu nhiên 5 ngày'}
          </button>
        </div>
      </div>

      {lastAutoSummary && !autoGenError && (
        <div className="smr-result-banner" role="status">
          ✓ {lastAutoSummary}
        </div>
      )}
      {autoGenError && (
        <div className="form-error" style={{ marginTop: 8 }}>
          {autoGenError}
        </div>
      )}
    </div>
  );
}
