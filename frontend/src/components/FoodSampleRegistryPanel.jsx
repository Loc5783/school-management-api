/**
 * Sổ Lưu mẫu Thực phẩm 24 giờ & Giám sát An toàn Thực phẩm theo Quyết định 1246/QĐ-BYT của Bộ Y tế Việt Nam.
 * - Quy chuẩn bắt buộc tại bếp ăn bán trú mầm non (>= 30 suất ăn):
 *   1. Thức ăn đặc >= 100g, thức ăn lỏng >= 150ml.
 *   2. Dụng cụ có nắp kín đã tiệt trùng, dán tem niêm phong, bảo quản riêng ở 2°C - 8°C.
 *   3. Lưu tối thiểu đủ 24 giờ kể từ khi lấy mẫu; chỉ được hủy mẫu thường khi đủ >= 24 giờ và không có sự cố.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { cleanFoodLabel, useModalIsolation } from '../utils/nutritionHelpers';
import {
  createFoodSample,
  disposeFoodSample,
  getFoodSamples,
  getKitchenSafetyDay
} from '../api/nutrition';

const MEAL_LABELS = {
  breakfast: 'Bữa sáng (07:30)',
  morningSnack: 'Phụ sáng (09:00)',
  lunch: 'Bữa trưa chính (10:45)',
  afternoonSnack: 'Xế chiều (14:30)',
  dinner: 'Bữa chiều tối'
};

const SAMPLE_STATUS_META = {
  stored: { label: 'Đang lưu tủ 2–8°C', cls: 'is-approved' },
  disposed_normal: { label: 'Đã hủy an toàn (sau 24h)', cls: 'is-paid' },
  investigating: { label: 'Đang niêm phong kiểm tra', cls: 'is-unpaid' },
  sent_to_lab: { label: 'Đã gửi xét nghiệm ATTP', cls: 'is-partial' }
};

const LIQUID_DISH_KEYWORDS = ['canh', 'súp', 'sup', 'cháo', 'chao', 'sữa', 'sua', 'nước', 'nuoc', 'chè', 'che', 'bún', 'phở'];

const guessUnitForDish = (dishName = '') => {
  const lower = String(dishName).toLowerCase();
  const isLiquid = LIQUID_DISH_KEYWORDS.some((kw) => lower.includes(kw));
  return isLiquid ? { unit: 'ml', minWeight: 150 } : { unit: 'g', minWeight: 100 };
};

const getVietnamTodayStr = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const formatDateTimeVN = (val) => {
  if (!val) return '—';
  return new Date(val).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
};

const buildSampleCode = (mealType = 'lunch') => {
  const dateCompact = getVietnamTodayStr().replaceAll('-', '');
  const prefix = { breakfast: 'BS', morningSnack: 'PS', lunch: 'BT', afternoonSnack: 'XC' }[mealType] || 'MAU';
  const suffix = String(Date.now()).slice(-4);
  return `MAU-${dateCompact}-${prefix}-${suffix}`;
};

const createInitialSampleForm = (preset = {}) => {
  const mealType = preset.mealType || 'lunch';
  const dishName = preset.dishName || '';
  const guessed = guessUnitForDish(dishName);
  const unit = preset.sampleUnit || guessed.unit;
  return {
    sampleCode: buildSampleCode(mealType),
    mealDate: getVietnamTodayStr(),
    mealType,
    dishName,
    sampleUnit: unit,
    sampleWeightGram: preset.sampleWeightGram || (unit === 'ml' ? 150 : 100),
    storageTemperature: 4,
    storageFridge: 'Tủ lưu mẫu chuyên dụng 01',
    sealCode: `NP-${getVietnamTodayStr().replaceAll('-', '')}-${String(Date.now()).slice(-3)}`,
    witnessName: '',
    servingsCount: 30,
    isSterileContainer: true,
    notes: ''
  };
};

export default function FoodSampleRegistryPanel({ canManageSamples = false, onFeedback }) {
  const [samples, setSamples] = useState([]);
  const [safetyToday, setSafetyToday] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'stored' | 'ready_dispose' | 'disposed_normal'
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [sampleForm, setSampleForm] = useState(() => createInitialSampleForm());
  const [disposeTarget, setDisposeTarget] = useState(null);
  const [disposeForm, setDisposeForm] = useState({ status: 'disposed_normal', notes: 'Đủ 24 giờ, cảm quan mẫu bình thường, không có sự cố ATTP' });
  const [nowTs, setNowTs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowTs(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useModalIsolation(
    showCreateModal || Boolean(disposeTarget),
    () => {
      if (submitting) return;
      if (showCreateModal) setShowCreateModal(false);
      if (disposeTarget) setDisposeTarget(null);
    },
    submitting
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const todayKey = getVietnamTodayStr();
      const [samplesRes, safetyRes] = await Promise.all([
        getFoodSamples(dateFilter ? { date: dateFilter } : {}),
        getKitchenSafetyDay(todayKey).catch(() => ({ data: { data: null } }))
      ]);
      setSamples(samplesRes.data?.data || []);
      setSafetyToday(safetyRes.data?.data || null);
    } catch (err) {
      onFeedback?.('error', err.response?.data?.message || 'Không thể tải sổ lưu mẫu thực phẩm 24h.');
    } finally {
      setLoading(false);
    }
  }, [dateFilter, onFeedback]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  // Tính danh sách các món trong thực đơn hôm nay cần lưu mẫu và trạng thái đã lưu hay chưa
  const todayExpectedSummary = useMemo(() => {
    const expectedObj = safetyToday?.expected || {};
    const todaySamples = safetyToday?.samples || [];
    const storedKeySet = new Set(
      todaySamples
        .filter((s) => s.status !== 'disposed_normal')
        .map((s) => `${s.mealType}:${String(s.dishName || '').trim().toLocaleLowerCase('vi')}`)
    );

    const items = [];
    for (const mealType of ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack']) {
      for (const dishName of expectedObj[mealType] || []) {
        const key = `${mealType}:${String(dishName).trim().toLocaleLowerCase('vi')}`;
        items.push({
          mealType,
          dishName,
          isStored: storedKeySet.has(key)
        });
      }
    }
    return {
      all: items,
      missing: items.filter((i) => !i.isStored),
      storedCount: items.filter((i) => i.isStored).length,
      totalCount: items.length
    };
  }, [safetyToday]);

  const enrichedSamples = useMemo(
    () =>
      samples.map((item) => {
        const storedTime = new Date(item.storedAt || item.createdAt).getTime();
        const unlockTime = storedTime + 24 * 60 * 60 * 1000;
        const hoursElapsed = Math.max(0, (nowTs - storedTime) / (3600 * 1000));
        const isReadyToDispose = item.status === 'stored' && nowTs >= unlockTime;
        const remainingHours = Math.max(0, Math.ceil((unlockTime - nowTs) / (3600 * 1000)));
        return {
          ...item,
          unlockTime,
          hoursElapsed,
          isReadyToDispose,
          remainingHours
        };
      }),
    [samples, nowTs]
  );

  const storedCount = useMemo(
    () => enrichedSamples.filter((s) => s.status === 'stored').length,
    [enrichedSamples]
  );
  const readyDisposeCount = useMemo(
    () => enrichedSamples.filter((s) => s.isReadyToDispose).length,
    [enrichedSamples]
  );
  const disposedNormalCount = useMemo(
    () => enrichedSamples.filter((s) => s.status === 'disposed_normal').length,
    [enrichedSamples]
  );

  const visibleSamples = useMemo(() => {
    if (statusFilter === 'stored') return enrichedSamples.filter((s) => s.status === 'stored');
    if (statusFilter === 'ready_dispose') return enrichedSamples.filter((s) => s.isReadyToDispose);
    if (statusFilter === 'disposed_normal') return enrichedSamples.filter((s) => s.status === 'disposed_normal');
    return enrichedSamples;
  }, [enrichedSamples, statusFilter]);

  const openQuickSampleModal = (preset = {}) => {
    setSampleForm(createInitialSampleForm(preset));
    setShowCreateModal(true);
  };

  const handleSubmitSample = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await createFoodSample({
        ...sampleForm,
        sampleWeightGram: Number(sampleForm.sampleWeightGram),
        storageTemperature: Number(sampleForm.storageTemperature),
        servingsCount: Number(sampleForm.servingsCount) || 30
      });
      onFeedback?.('success', res.data?.message || `Đã niêm phong lưu mẫu 24h món "${sampleForm.dishName}".`);
      setShowCreateModal(false);
      await loadData();
    } catch (err) {
      onFeedback?.('error', err.response?.data?.message || 'Không thể lưu mẫu thức ăn.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDispose = async (event) => {
    event.preventDefault();
    if (!disposeTarget || submitting) return;
    setSubmitting(true);
    try {
      const res = await disposeFoodSample(disposeTarget._id, disposeForm);
      onFeedback?.('success', res.data?.message || 'Đã cập nhật trạng thái mẫu lưu.');
      setDisposeTarget(null);
      await loadData();
    } catch (err) {
      onFeedback?.('error', err.response?.data?.message || 'Không thể hủy mẫu lưu.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="nt-stack">
      {/* Khung Quy định Pháp luật Việt Nam (Quyết định 1246/QĐ-BYT) ngắn gọn, nhìn 2 giây hiểu ngay */}
      <section className="nt-law-banner" aria-label="Quy chuẩn lưu mẫu thức ăn theo Quyết định 1246/QĐ-BYT">
        <div className="nt-law-title">
          <Icon name="shield" size={20} />
          <div>
            <strong>Chuẩn Lưu mẫu Thực phẩm Bắt buộc — Quyết định 1246/QĐ-BYT (Bộ Y tế Việt Nam)</strong>
            <span>Áp dụng cho mọi bữa ăn bán trú tại trường mầm non để truy xuất an toàn thực phẩm</span>
          </div>
        </div>
        <div className="nt-law-rules">
          <span><strong>Định lượng:</strong> Đặc ≥ 100g · Lỏng ≥ 150ml</span>
          <span><strong>Bảo quản:</strong> Tủ riêng 2°C – 8°C</span>
          <span><strong>Thời gian lưu:</strong> Đủ ≥ 24 giờ</span>
          <span><strong>Niêm phong:</strong> Hộp tiệt trùng + Tem ký nhận</span>
        </div>
      </section>

      {/* 4 Thẻ chỉ số trọng tâm */}
      <section className="nt-kpi-grid">
        <button
          type="button"
          className={`nt-kpi-card ${statusFilter === 'stored' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'stored' ? 'all' : 'stored')}
        >
          <span className="nt-kpi-label">Đang lưu trong tủ (2–8°C)</span>
          <strong className="nt-kpi-val">{storedCount} mẫu</strong>
          <small>Đang trong thời gian niêm phong bảo quản</small>
        </button>

        <button
          type="button"
          className={`nt-kpi-card ${readyDisposeCount > 0 ? 'is-warning' : ''} ${statusFilter === 'ready_dispose' ? 'is-active' : ''
            }`}
          onClick={() => setStatusFilter(statusFilter === 'ready_dispose' ? 'all' : 'ready_dispose')}
        >
          <span className="nt-kpi-label">Đã đủ ≥ 24 giờ (Chờ hủy)</span>
          <strong className="nt-kpi-val text-amber">{readyDisposeCount} mẫu</strong>
          <small>{readyDisposeCount > 0 ? 'Đã đủ thời gian hủy mẫu theo luật' : 'Chưa có mẫu đến hạn hủy'}</small>
        </button>

        <div className="nt-kpi-card" style={{ cursor: 'default' }}>
          <span className="nt-kpi-label">Tiến độ lưu mẫu hôm nay</span>
          <strong className="nt-kpi-val text-emerald">
            {todayExpectedSummary.storedCount} / {todayExpectedSummary.totalCount} món
          </strong>
          <small>
            {todayExpectedSummary.totalCount === 0
              ? 'Chưa có thực đơn công bố hôm nay'
              : todayExpectedSummary.missing.length === 0
                ? 'Đã lưu đủ 100% món ăn hôm nay'
                : `Còn ${todayExpectedSummary.missing.length} món cần lấy mẫu`}
          </small>
        </div>

        <button
          type="button"
          className={`nt-kpi-card ${statusFilter === 'disposed_normal' ? 'is-active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'disposed_normal' ? 'all' : 'disposed_normal')}
        >
          <span className="nt-kpi-label">Đã hủy an toàn sau 24h</span>
          <strong className="nt-kpi-val">{disposedNormalCount} mẫu</strong>
          <small>Lưu vết đầy đủ giờ hủy & người hủy</small>
        </button>
      </section>

      {/* Khối Gợi ý lấy mẫu nhanh 1 chạm cho Trưởng bếp / Phó bếp từ Thực đơn hôm nay */}
      {canManageSamples && todayExpectedSummary.missing.length > 0 && (
        <section className="nt-quick-sample-box">
          <div className="nt-quick-sample-head">
            <div>
              <strong>Món ăn hôm nay chưa lấy mẫu lưu ({todayExpectedSummary.missing.length} món)</strong>
              <span>Bấm trực tiếp vào từng món bên dưới để mở phiếu niêm phong lưu mẫu 24h (lấy mẫu trước khi chia về lớp):</span>
            </div>
          </div>
          <div className="nt-quick-sample-chips">
            {todayExpectedSummary.missing.map((item) => (
              <button
                key={`${item.mealType}-${item.dishName}`}
                type="button"
                className="nt-quick-dish-btn"
                onClick={() => openQuickSampleModal({ mealType: item.mealType, dishName: item.dishName })}
              >
                <Icon name="plus" size={15} />
                <span>
                  <strong>{item.dishName}</strong>
                  <small>{MEAL_LABELS[item.mealType] || item.mealType}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Bảng Sổ Lưu mẫu Thực phẩm 24h chính thức */}
      <section className="finance-panel">
        <div className="finance-panel-header">
          <div className="finance-panel-title">
            <p className="card-kicker">SỔ THEO DÕI LƯU MẪU & HỦY MẪU THỨC ĂN (MẪU PHỤ LỤC 2 - QĐ 1246/QĐ-BYT)</p>
            <h2>Danh sách mẫu thực phẩm lưu trữ & đối chứng 24 giờ</h2>
          </div>
          <div className="classroom-actions">
            <input
              type="date"
              aria-label="Lọc theo ngày bữa ăn"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              style={{ minHeight: '40px' }}
            />
            {dateFilter && (
              <button type="button" className="button button-secondary" onClick={() => setDateFilter('')}>
                Xem tất cả ngày
              </button>
            )}
            <button type="button" className="button button-secondary" onClick={loadData} disabled={loading}>
              <Icon name="refresh" size={16} />
              Làm mới
            </button>
            {canManageSamples && (
              <button type="button" className="button button-primary" onClick={() => openQuickSampleModal()}>
                <Icon name="plus" size={16} />
                Ghi nhận mẫu lưu 24h
              </button>
            )}
          </div>
        </div>

        <div className="finance-subfilter-bar">
          <div className="finance-pill-group" role="group" aria-label="Lọc trạng thái mẫu lưu">
            {[
              ['all', `Tất cả mẫu (${enrichedSamples.length})`],
              ['stored', `Đang bảo quản (${storedCount})`],
              ['ready_dispose', `Đã đủ ≥ 24h chờ hủy (${readyDisposeCount})`],
              ['disposed_normal', `Đã hủy an toàn (${disposedNormalCount})`]
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`finance-filter-pill ${statusFilter === key ? 'is-active' : ''}`}
                onClick={() => setStatusFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="inline-loader">
            <span className="loading-orb" />
            Đang tải sổ lưu mẫu thực phẩm 24h...
          </div>
        ) : visibleSamples.length === 0 ? (
          <div className="finance-empty-box">
            <strong>Chưa có bản ghi mẫu lưu thực phẩm nào trong bộ lọc này</strong>
            <p>
              {canManageSamples
                ? 'Hãy bấm "Ghi nhận mẫu lưu 24h" trước khi chia thức ăn về các lớp để đảm bảo tuân thủ Quyết định 1246/QĐ-BYT.'
                : 'Khi bộ phận Bếp niêm phong và lưu mẫu thức ăn hàng ngày, toàn bộ thông tin nhiệt độ, định lượng và giờ hủy sẽ hiển thị tại đây.'}
            </p>
          </div>
        ) : (
          <div className="finance-table-wrap">
            <table className="finance-table">
              <thead>
                <tr>
                  <th>Mã mẫu & Tem niêm phong</th>
                  <th>Món ăn & Bữa ăn</th>
                  <th>Định lượng & Tủ lạnh</th>
                  <th>Giờ lấy mẫu & Mốc đủ 24h</th>
                  <th>Người lưu / Chứng kiến</th>
                  <th>Trạng thái pháp lý</th>
                  {canManageSamples && <th>Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {visibleSamples.map((sample) => {
                  const statusMeta = SAMPLE_STATUS_META[sample.status] || { label: sample.status, cls: 'is-cancelled' };
                  return (
                    <tr key={sample._id}>
                      <td>
                        <div className="finance-student-cell">
                          <strong>{sample.sampleCode}</strong>
                          <span>
                            {sample.sealCode ? `Tem: ${sample.sealCode}` : 'Hộp tiệt trùng nắp kín'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="finance-student-cell">
                          <strong>{cleanFoodLabel(sample.dishName)}</strong>
                          <span>{MEAL_LABELS[sample.mealType] || sample.mealType}</span>
                        </div>
                      </td>
                      <td>
                        <div className="finance-student-cell">
                          <strong>
                            {sample.sampleWeightGram} {sample.sampleUnit || 'g'} · {sample.storageTemperature}°C
                          </strong>
                          <span>{sample.storageFridge || 'Tủ lưu mẫu chuyên dụng'}</span>
                        </div>
                      </td>
                      <td>
                        <div className="finance-student-cell">
                          <strong>Lưu: {formatDateTimeVN(sample.storedAt)}</strong>
                          <span>
                            {sample.status === 'disposed_normal' || sample.status === 'sent_to_lab'
                              ? `Hủy/Xử lý: ${formatDateTimeVN(sample.disposedAt)}`
                              : sample.isReadyToDispose
                                ? '✓ Đã lưu đủ ≥ 24 giờ'
                                : `Mở hủy sau: ${formatDateTimeVN(sample.unlockTime)} (còn ~${sample.remainingHours}h)`}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="finance-student-cell">
                          <strong>Bếp: {sample.storedByName || '—'}</strong>
                          <span>
                            {sample.witnessName
                              ? `Chứng kiến: ${sample.witnessName}`
                              : sample.disposedByName
                                ? `Người hủy: ${sample.disposedByName}`
                                : 'Đã kiểm cảm quan đạt'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <span
                          className={`finance-badge ${sample.isReadyToDispose ? 'is-partial' : statusMeta.cls
                            }`}
                        >
                          {sample.isReadyToDispose ? 'Đủ 24h · Chờ hủy mẫu' : statusMeta.label}
                        </span>
                      </td>
                      {canManageSamples && (
                        <td>
                          {sample.status === 'stored' ? (
                            <div className="classroom-actions">
                              <button
                                type="button"
                                className={`button ${sample.isReadyToDispose ? 'button-approve-solid' : 'button-secondary'}`}
                                disabled={!sample.isReadyToDispose}
                                title={
                                  sample.isReadyToDispose
                                    ? 'Đã đủ 24 giờ, bấm để ghi nhận hủy mẫu an toàn'
                                    : 'Theo QĐ 1246/QĐ-BYT, chỉ được hủy mẫu bình thường sau đủ 24 giờ lưu'
                                }
                                onClick={() => {
                                  setDisposeTarget(sample);
                                  setDisposeForm({
                                    status: 'disposed_normal',
                                    notes: 'Đủ 24 giờ, mẫu bình thường, hủy mẫu an toàn theo quy định'
                                  });
                                }}
                              >
                                {sample.isReadyToDispose ? 'Hủy mẫu (Đủ 24h)' : `Chờ đủ 24h (${sample.remainingHours}h)`}
                              </button>
                              <button
                                type="button"
                                className="button button-danger"
                                onClick={() => {
                                  setDisposeTarget(sample);
                                  setDisposeForm({
                                    status: 'investigating',
                                    notes: ''
                                  });
                                }}
                              >
                                Sự cố ATTP
                              </button>
                            </div>
                          ) : sample.status === 'investigating' ? (
                            <button
                              type="button"
                              className="button button-primary"
                              onClick={() => {
                                setDisposeTarget(sample);
                                setDisposeForm({
                                  status: 'sent_to_lab',
                                  notes: 'Bàn giao mẫu niêm phong cho cơ quan y tế kiểm nghiệm'
                                });
                              }}
                            >
                              Gửi xét nghiệm
                            </button>
                          ) : (
                            <span style={{ color: '#475569', fontSize: '13px', fontWeight: 600 }}>Hoàn tất</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* MODAL GHI NHẬN LƯU MẪU 24H TINH GỌN, ĐÚNG PHÁP LUẬT */}
      {showCreateModal &&
        createPortal(
          <div className="modal-backdrop" role="presentation">
            <form
              className="content-card student-form"
              style={{ width: 'min(660px, 100%)', maxHeight: '90dvh', overflowY: 'auto' }}
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSubmitSample}
            >
              <div className="card-heading" style={{ padding: '0 0 14px' }}>
                <div>
                  <p className="card-kicker">NIÊM PHONG MẪU THỨC ĂN · QUYẾT ĐỊNH 1246/QĐ-BYT</p>
                  <h2>Ghi nhận Lưu mẫu Thực phẩm 24 giờ</h2>
                  <p>Lấy mẫu ngay trước khi ăn; hộp đựng tiệt trùng, dán tem niêm phong và lưu ở 2°C – 8°C.</p>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng cửa sổ lưu mẫu"
                  disabled={submitting}
                  onClick={() => setShowCreateModal(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              {/* Chọn nhanh món từ thực đơn đã duyệt hôm nay nếu có */}
              {todayExpectedSummary.missing.length > 0 && (
                <div className="nt-modal-dish-picks">
                  <span>Chọn nhanh món hôm nay:</span>
                  <div>
                    {todayExpectedSummary.missing.map((item) => (
                      <button
                        key={`${item.mealType}-${item.dishName}`}
                        type="button"
                        className={`nt-chip ${sampleForm.dishName === item.dishName && sampleForm.mealType === item.mealType
                            ? 'is-selected'
                            : ''
                          }`}
                        onClick={() => {
                          const guessed = guessUnitForDish(item.dishName);
                          setSampleForm((prev) => ({
                            ...prev,
                            mealType: item.mealType,
                            dishName: item.dishName,
                            sampleUnit: guessed.unit,
                            sampleWeightGram: guessed.minWeight,
                            sampleCode: buildSampleCode(item.mealType)
                          }));
                        }}
                      >
                        {item.dishName} ({MEAL_LABELS[item.mealType]?.split(' ')[0] + ' ' + MEAL_LABELS[item.mealType]?.split(' ')[1]})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="student-form-grid">
                <label>
                  Bữa ăn lưu mẫu *
                  <select
                    value={sampleForm.mealType}
                    onChange={(e) =>
                      setSampleForm((prev) => ({
                        ...prev,
                        mealType: e.target.value,
                        sampleCode: buildSampleCode(e.target.value)
                      }))
                    }
                  >
                    <option value="breakfast">Bữa sáng (07:30)</option>
                    <option value="morningSnack">Phụ sáng (09:00)</option>
                    <option value="lunch">Bữa trưa chính (10:45)</option>
                    <option value="afternoonSnack">Xế chiều (14:30)</option>
                  </select>
                </label>

                <label>
                  Tên món ăn trong thực đơn *
                  <input
                    type="text"
                    required
                    placeholder="VD: Cháo gà / Canh bí đỏ..."
                    value={sampleForm.dishName}
                    onChange={(e) => {
                      const val = e.target.value;
                      const guessed = guessUnitForDish(val);
                      setSampleForm((prev) => ({
                        ...prev,
                        dishName: val,
                        sampleUnit: guessed.unit,
                        sampleWeightGram:
                          prev.sampleWeightGram === 100 || prev.sampleWeightGram === 150
                            ? guessed.minWeight
                            : prev.sampleWeightGram
                      }));
                    }}
                  />
                </label>

                <label>
                  Dạng thức ăn (Quy định định lượng) *
                  <select
                    value={sampleForm.sampleUnit}
                    onChange={(e) => {
                      const unit = e.target.value;
                      setSampleForm((prev) => ({
                        ...prev,
                        sampleUnit: unit,
                        sampleWeightGram: unit === 'ml' ? Math.max(150, prev.sampleWeightGram) : Math.max(100, prev.sampleWeightGram)
                      }));
                    }}
                  >
                    <option value="g">Thức ăn đặc — Tối thiểu ≥ 100 gram (g)</option>
                    <option value="ml">Thức ăn lỏng — Tối thiểu ≥ 150 mililit (ml)</option>
                  </select>
                </label>

                <label>
                  Định lượng mẫu thực tế ({sampleForm.sampleUnit}) *
                  <input
                    type="number"
                    required
                    min={sampleForm.sampleUnit === 'ml' ? 150 : 100}
                    step="5"
                    value={sampleForm.sampleWeightGram}
                    onChange={(e) => setSampleForm((prev) => ({ ...prev, sampleWeightGram: e.target.value }))}
                  />
                </label>

                <label>
                  Nhiệt độ tủ lưu mẫu (Chuẩn 2°C – 8°C) *
                  <input
                    type="number"
                    required
                    min="2"
                    max="8"
                    step="0.5"
                    value={sampleForm.storageTemperature}
                    onChange={(e) => setSampleForm((prev) => ({ ...prev, storageTemperature: e.target.value }))}
                  />
                </label>

                <label>
                  Tủ lạnh lưu mẫu chuyên dụng *
                  <select
                    value={sampleForm.storageFridge}
                    onChange={(e) => setSampleForm((prev) => ({ ...prev, storageFridge: e.target.value }))}
                  >
                    <option value="Tủ lưu mẫu chuyên dụng 01">Tủ lưu mẫu chuyên dụng 01</option>
                    <option value="Tủ lưu mẫu chuyên dụng 02">Tủ lưu mẫu chuyên dụng 02</option>
                    <option value="Ngăn mát tủ lưu mẫu Bếp chính">Ngăn mát tủ lưu mẫu Bếp chính</option>
                  </select>
                </label>

                <label>
                  Mã số mẫu / Mã tem niêm phong *
                  <input
                    type="text"
                    required
                    value={sampleForm.sampleCode}
                    onChange={(e) => setSampleForm((prev) => ({ ...prev, sampleCode: e.target.value }))}
                  />
                </label>

                <label>
                  Người chứng kiến niêm phong (Y tế / BGH)
                  <input
                    type="text"
                    placeholder="VD: Cô Nguyễn Thị Hoa (Y tế trường)"
                    value={sampleForm.witnessName}
                    onChange={(e) => setSampleForm((prev) => ({ ...prev, witnessName: e.target.value }))}
                  />
                </label>

                <label className="form-wide" style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={sampleForm.isSterileContainer}
                    onChange={(e) => setSampleForm((prev) => ({ ...prev, isSterileContainer: e.target.checked }))}
                    required
                  />
                  <span>
                    Xác nhận dụng cụ lưu mẫu có nắp đậy kín đã tiệt trùng, lấy mẫu trước khi ăn và dán tem niêm phong đầy đủ.
                  </span>
                </label>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setShowCreateModal(false)}
                >
                  Hủy bỏ
                </button>
                <button type="submit" className="button button-approve-solid" disabled={submitting}>
                  {submitting ? 'Đang lưu...' : 'Niêm phong & Ghi sổ lưu mẫu 24h'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* MODAL HỦY MẪU SAU 24H HOẶC NIÊM PHONG SỰ CỐ */}
      {disposeTarget &&
        createPortal(
          <div className="modal-backdrop" role="presentation">
            <form
              className="content-card student-form"
              style={{ width: 'min(520px, 100%)', maxHeight: '90dvh', overflowY: 'auto' }}
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleConfirmDispose}
            >
              <div className="card-heading" style={{ padding: '0 0 14px' }}>
                <div>
                  <p className="card-kicker">XỬ LÝ MẪU THỰC PHẨM LƯU TRỮ</p>
                  <h2>
                    {disposeForm.status === 'disposed_normal'
                      ? 'Xác nhận Hủy mẫu lưu sau 24 giờ'
                      : 'Niêm phong / Gửi xét nghiệm ATTP'}
                  </h2>
                  <p>
                    Mẫu: <strong>{cleanFoodLabel(disposeTarget.dishName)}</strong> ({disposeTarget.sampleCode})
                  </p>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng cửa sổ xử lý mẫu"
                  disabled={submitting}
                  onClick={() => setDisposeTarget(null)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <div className="student-form-grid">
                <label className="form-wide">
                  Hình thức xử lý
                  <select
                    value={disposeForm.status}
                    onChange={(e) => setDisposeForm((prev) => ({ ...prev, status: e.target.value }))}
                  >
                    {disposeTarget.isReadyToDispose && (
                      <option value="disposed_normal">Hủy mẫu bình thường (Đã lưu đủ ≥ 24 giờ, an toàn)</option>
                    )}
                    <option value="investigating">Giữ niêm phong phục vụ kiểm tra nghi ngờ sự cố ATTP</option>
                    <option value="sent_to_lab">Bàn giao mẫu đi kiểm nghiệm tại cơ quan Y tế</option>
                  </select>
                </label>

                <label className="form-wide">
                  Ghi chú biên bản xử lý *
                  <textarea
                    required
                    rows={3}
                    value={disposeForm.notes}
                    onChange={(e) => setDisposeForm((prev) => ({ ...prev, notes: e.target.value }))}
                    placeholder="Ghi rõ tình trạng mẫu khi hủy hoặc đơn vị tiếp nhận kiểm nghiệm..."
                  />
                </label>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setDisposeTarget(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className={`button ${disposeForm.status === 'disposed_normal' ? 'button-approve-solid' : 'button-danger'}`}
                  disabled={submitting}
                >
                  {submitting ? 'Đang lưu...' : 'Xác nhận ghi vào sổ'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}

