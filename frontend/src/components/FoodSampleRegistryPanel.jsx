/**
 * Sổ Theo dõi Lưu và Hủy mẫu Thức ăn 24 giờ theo Biểu mẫu số 5 — Phụ lục Quyết định 1246/QĐ-BYT (31/03/2017) của Bộ Y tế
 * & Nghị định 115/2018/NĐ-CP (sửa đổi bởi Nghị định 124/2021/NĐ-CP).
 *
 * Quy chuẩn bắt buộc tại bếp ăn bán trú trường mầm non:
 * 1. Lưu mẫu riêng từng món ăn của bữa (kể cả món mặn, xào, canh, cơm/cháo, tráng miệng, sữa/bữa phụ & khay thay thế dị ứng).
 * 2. Định lượng tối thiểu: Thức ăn đặc/khô/rau/quả >= 100 gam (g); Thức ăn lỏng (canh, súp, cháo, sữa, nước) >= 150 ml.
 * 3. Dụng cụ có nắp đậy kín đã tiệt trùng, dán nhãn niêm phong có chữ ký người lấy mẫu & người chứng kiến, bảo quản tủ riêng 2°C – 8°C.
 * 4. Lưu tối thiểu đủ >= 24 giờ kể từ khi lấy mẫu xong; hết 24 giờ nếu không có nghi ngờ ngộ độc thực phẩm mới được hủy mẫu & ghi Sổ Mẫu số 5
 *    (cảnh báo đỏ nếu để tồn đọng quá 48 giờ trong tủ lưu mẫu chưa hủy vệ sinh hộp).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import DatePickerInput from './ui/DatePickerInput';
import { cleanFoodLabel, useModalIsolation } from '../utils/nutritionHelpers';
import { getStoredUser } from '../utils/storage';
import { getEmployees } from '../api/hr';
import {
  bulkCreateFoodSamples,
  bulkDisposeFoodSamples,
  createFoodSample,
  disposeFoodSample,
  getFoodSamples,
  getKitchenSafetyDay,
  getKitchenStaff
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

const STAFF_POSITION_LABELS_VI = {
  head_chef: 'Bếp trưởng',
  sous_chef: 'Phó bếp',
  chef: 'Đầu bếp chính',
  prep_cook: 'Nhân viên sơ chế / Nấu ăn',
  kitchen_helper: 'Phụ bếp / Cấp dưỡng',
  storekeeper: 'Thủ kho thực phẩm',
  dietitian: 'Nhân viên dinh dưỡng',
  cleaner: 'Tạp vụ / Vệ sinh bếp',
  principal: 'Hiệu trưởng',
  vice_principal: 'Phó Hiệu trưởng',
  general_supervisor: 'Quản lý chuyên môn',
  head_teacher: 'Quản lý chuyên môn',
  nurse: 'Nhân viên Y tế trường',
  admin: 'Quản trị trường',
  hr: 'Nhân sự (HR)',
  accountant: 'Kế toán bán trú',
  chief_accountant: 'Kế toán trưởng',
  teacher: 'Giáo viên'
};

/**
 * Chuẩn hóa chuỗi tiếng Việt bỏ dấu để tìm kiếm tức thì theo tên / chức vụ / mã nhân sự.
 */
const normalizeSearchVi = (text = '') =>
  String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

/**
 * Combobox thông minh chọn nhanh nhân sự Tổ Bếp / Y tế / Ban Giám hiệu,
 * kết hợp ô tìm kiếm lọc tức thì theo tên/chức vụ và vẫn cho phép gõ trực tiếp tên tùy chỉnh.
 */
function StaffPersonCombobox({
  label,
  required = false,
  value = '',
  onChange,
  options = [],
  placeholder = 'Chọn từ danh sách hoặc gõ trực tiếp họ tên...',
  includeRoleSuffix = false,
  disabled = false,
  wide = false
}) {
  const [open, setOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = normalizeSearchVi(quickQuery);
    if (!q) return options;
    return options.filter((opt) =>
      normalizeSearchVi(`${opt.fullName} ${opt.roleLabel || ''} ${opt.staffCode || ''}`).includes(q)
    );
  }, [options, quickQuery]);

  const formatChosenValue = (opt) => {
    if (!opt?.fullName) return '';
    if (!includeRoleSuffix || !opt.roleLabel || opt.fullName.includes('(')) {
      return opt.fullName;
    }
    return `${opt.fullName} (${opt.roleLabel})`;
  };

  return (
    <div
      ref={containerRef}
      className={wide ? 'form-wide' : undefined}
      style={{ position: 'relative', display: 'grid', gap: 6 }}
    >
      <span style={{ fontSize: 13.5, fontWeight: 700, color: '#0F172A' }}>
        {label}
        {required ? ' *' : ''}
      </span>

      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          type="text"
          required={required}
          disabled={disabled}
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          onFocus={() => {
            if (!disabled) {
              setQuickQuery('');
              setOpen(true);
            }
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChange(nextVal);
            setQuickQuery(nextVal);
            if (!open) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && open) {
              e.stopPropagation();
              setOpen(false);
            }
          }}
          style={{
            width: '100%',
            paddingRight: value ? 62 : 38,
            background: '#FAF3E0',
            color: '#1A2B3C',
            borderColor: open ? '#237B3D' : '#CEBB8E'
          }}
        />

        {value && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Xóa nhanh tên đang chọn"
            onClick={() => {
              onChange('');
              setQuickQuery('');
              setOpen(true);
            }}
            style={{
              position: 'absolute',
              right: 32,
              border: 'none',
              background: 'transparent',
              color: '#64748B',
              cursor: 'pointer',
              padding: '4px 6px',
              fontSize: 13,
              fontWeight: 700
            }}
          >
            ✕
          </button>
        )}

        <button
          type="button"
          disabled={disabled}
          aria-label="Mở danh sách nhân sự gợi ý"
          onClick={() => {
            setQuickQuery('');
            setOpen((prev) => !prev);
          }}
          style={{
            position: 'absolute',
            right: 6,
            border: 'none',
            background: '#EFFBD9',
            color: '#166534',
            borderRadius: 7,
            width: 26,
            height: 26,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            fontSize: 12,
            fontWeight: 800
          }}
        >
          {open ? '▴' : '▾'}
        </button>
      </div>

      {open && !disabled && (
        <div
          role="listbox"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 60,
            marginTop: 4,
            background: '#FFFFFF',
            border: '1.5px solid #BCE784',
            borderRadius: 12,
            boxShadow: '0 14px 32px rgba(15, 23, 42, 0.16)',
            overflow: 'hidden'
          }}
        >
          <div
            style={{
              padding: '8px 10px',
              background: '#FAF3DF',
              borderBottom: '1px solid #E5D8B4',
              display: 'flex',
              alignItems: 'center',
              gap: 8
            }}
          >
            <Icon name="search" size={14} />
            <input
              type="search"
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="Tìm nhanh theo tên, chức vụ (Bếp, Y tế, BGH)..."
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
              style={{
                width: '100%',
                minHeight: 32,
                padding: '4px 9px',
                fontSize: 12.5,
                borderRadius: 8,
                border: '1px solid #D8CA9E',
                background: '#FFFFFF',
                color: '#0F172A'
              }}
            />
          </div>

          <div style={{ maxHeight: 210, overflowY: 'auto', padding: 6, display: 'grid', gap: 3 }}>
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt) => {
                const formatted = formatChosenValue(opt);
                const isCurrent = String(value || '').trim() === formatted || String(value || '').trim() === opt.fullName;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="option"
                    aria-selected={isCurrent}
                    onClick={() => {
                      onChange(formatted);
                      setOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: isCurrent ? '1px solid #82D62E' : '1px solid transparent',
                      background: isCurrent ? '#EFFBD9' : '#FFFDF9',
                      color: '#0F172A',
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontSize: 13
                    }}
                  >
                    <div>
                      <strong style={{ color: '#0F172A', fontWeight: 800 }}>{opt.fullName}</strong>
                      {opt.staffCode ? (
                        <span style={{ marginLeft: 6, fontSize: 11.5, color: '#475569', fontWeight: 700 }}>
                          [{opt.staffCode}]
                        </span>
                      ) : null}
                    </div>
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 700,
                        background: opt.isCurrentUser ? '#DCFCE7' : '#F1F5F9',
                        color: opt.isCurrentUser ? '#166534' : '#334155',
                        border: opt.isCurrentUser ? '1px solid #86EFAC' : '1px solid #CBD5E1',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {opt.roleLabel}
                    </span>
                  </button>
                );
              })
            ) : (
              <div style={{ padding: '8px 10px', fontSize: 12.5, color: '#475569' }}>
                Không tìm thấy nhân sự khớp từ khóa. Bạn có thể gõ trực tiếp họ tên vào ô bên trên.
              </div>
            )}

            {String(value || '').trim() && (
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{
                  marginTop: 2,
                  padding: '7px 10px',
                  borderRadius: 8,
                  border: '1px dashed #9AE058',
                  background: '#F8FCF3',
                  color: '#166534',
                  fontSize: 12.5,
                  fontWeight: 700,
                  textAlign: 'left',
                  cursor: 'pointer'
                }}
              >
                ✓ Giữ tên đang nhập: &ldquo;{String(value).trim()}&rdquo;
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const LIQUID_DISH_KEYWORDS = [
  'canh',
  'súp',
  'sup',
  'cháo',
  'chao',
  'sữa',
  'sua',
  'nước',
  'nuoc',
  'chè',
  'che',
  'bún',
  'phở',
  'miến',
  'bánh canh'
];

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
    timeZone: 'Asia/Ho_Chi_Minh',
    hour12: false,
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

const createInitialSampleForm = (preset = {}, defaultActorName = '') => {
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
    storedByName: preset.storedByName ?? defaultActorName,
    witnessName: preset.witnessName || '',
    servingsCount: 30,
    isSterileContainer: true,
    notes: ''
  };
};

/**
 * Mở cửa sổ in Sổ Theo dõi Lưu và Hủy mẫu Thức ăn chuẩn Biểu mẫu số 5 — Phụ lục Quyết định 1246/QĐ-BYT.
 */
const openPrintForm5Window = (rows = []) => {
  if (typeof window === 'undefined') return;
  const win = window.open('', '_blank', 'width=1060,height=780');
  if (!win) return;
  const esc = (s) =>
    String(s ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');

  const trs = rows
    .map(
      (s, i) => `
      <tr>
        <td style="text-align:center">${i + 1}</td>
        <td><strong>${esc(cleanFoodLabel(s.dishName))}</strong><br/><small>Mã: ${esc(s.sampleCode)}${s.sealCode ? ` · Tem: ${esc(s.sealCode)}` : ''}</small></td>
        <td>${esc(MEAL_LABELS[s.mealType] || s.mealType)}<br/><small>${Number(s.servingsCount || 30)} suất</small></td>
        <td style="text-align:center"><strong>${Number(s.sampleWeightGram)} ${esc(s.sampleUnit || 'g')}</strong></td>
        <td style="text-align:center">${Number(s.storageTemperature)}°C<br/><small>${esc(s.storageFridge || 'Tủ lưu mẫu')}</small></td>
        <td>${esc(formatDateTimeVN(s.storedAt))}</td>
        <td>Bếp: ${esc(s.storedByName || '—')}${s.witnessName ? `<br/>CK: ${esc(s.witnessName)}` : ''}</td>
        <td>${s.disposedAt ? esc(formatDateTimeVN(s.disposedAt)) : '<em>Đang bảo quản</em>'}</td>
        <td>${s.disposedByName ? `Hủy: ${esc(s.disposedByName)}` : '—'}${s.disposeWitnessName ? `<br/>CK: ${esc(s.disposeWitnessName)}` : ''}</td>
        <td>${esc(s.notes || SAMPLE_STATUS_META[s.status]?.label || '')}</td>
      </tr>`
    )
    .join('');

  win.document.write(`<!doctype html>
  <html lang="vi">
    <head>
      <meta charset="utf-8" />
      <title>Mẫu số 5 - Sổ Theo dõi Lưu và Hủy mẫu Thức ăn (QĐ 1246/QĐ-BYT)</title>
      <style>
        body { font-family: "Times New Roman", serif; padding: 20px 28px; color: #111; line-height: 1.4; }
        .top { display: flex; justify-content: space-between; text-align: center; font-size: 13px; }
        h1 { font-size: 17px; text-align: center; text-transform: uppercase; margin: 12px 0 4px; }
        .sub { text-align: center; font-size: 12.5px; font-style: italic; margin-bottom: 12px; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; }
        th, td { border: 1px solid #222; padding: 5px 6px; vertical-align: top; }
        th { background: #f3f4f6; text-align: center; }
        .sigs { display: grid; grid-template-columns: repeat(3, 1fr); text-align: center; margin-top: 26px; font-size: 13px; }
      </style>
    </head>
    <body>
      <div class="top">
        <div><strong>TRƯỜNG MẦM NON BÁN TRÚ</strong><br/>BỘ PHẬN BẾP &amp; Y TẾ HỌC ĐƯỜNG</div>
        <div><strong>MẪU SỐ 5</strong><br/><em>(Ban hành kèm theo Quyết định số 1246/QĐ-BYT ngày 31/03/2017 của Bộ Y tế)</em></div>
      </div>
      <h1>BIỂU MẪU THEO DÕI LƯU VÀ HỦY MẪU THỨC ĂN</h1>
      <div class="sub">Quy định: Mẫu đặc ≥ 100g, mẫu lỏng ≥ 150ml · Bảo quản lạnh 2°C – 8°C · Thời gian lưu tối thiểu đủ 24 giờ</div>
      <table>
        <thead>
          <tr>
            <th>STT</th>
            <th>Tên mẫu thức ăn &amp; Mã niêm phong</th>
            <th>Bữa ăn &amp; Số suất</th>
            <th>Lượng mẫu (g/ml)</th>
            <th>Nhiệt độ &amp; Tủ lưu</th>
            <th>Thời gian lấy mẫu (Giờ, ngày)</th>
            <th>Người lấy mẫu &amp; Chứng kiến</th>
            <th>Thời gian hủy mẫu (Giờ, ngày)</th>
            <th>Người hủy mẫu &amp; Chứng kiến</th>
            <th>Ghi chú</th>
          </tr>
        </thead>
        <tbody>
          ${trs || '<tr><td colspan="10" style="text-align:center">Chưa có bản ghi mẫu lưu trong kỳ lọc.</td></tr>'}
        </tbody>
      </table>
      <div class="sigs">
        <div><strong>NGƯỜI LẤY / HỦY MẪU (BẾP)</strong><br/><em>(Ký, ghi rõ họ tên)</em></div>
        <div><strong>CÁN BỘ Y TẾ GIÁM SÁT</strong><br/><em>(Ký, ghi rõ họ tên)</em></div>
        <div><strong>XÁC NHẬN BAN GIÁM HIỆU</strong><br/><em>(Ký tên, đóng dấu)</em></div>
      </div>
      <script>window.onload = function(){ window.print(); };</script>
    </body>
  </html>`);
  win.document.close();
};

export default function FoodSampleRegistryPanel({ canManageSamples = false, onFeedback }) {
  const currentUser = useMemo(() => getStoredUser() || {}, []);
  const currentUserDisplayName = useMemo(
    () => String(currentUser?.profile?.fullName || currentUser?.fullName || currentUser?.username || '').trim(),
    [currentUser]
  );

  const [samples, setSamples] = useState([]);
  const [safetyToday, setSafetyToday] = useState(null);
  const [kitchenStaffList, setKitchenStaffList] = useState([]);
  const [schoolLeaderStaffList, setSchoolLeaderStaffList] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'stored' | 'ready_dispose' | 'overdue' | 'disposed_normal'
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [sampleForm, setSampleForm] = useState(() => createInitialSampleForm({}, currentUserDisplayName));

  const [showBulkCreateModal, setShowBulkCreateModal] = useState(false);
  const [bulkCreateForm, setBulkCreateForm] = useState(() => ({
    storageTemperature: 4,
    storageFridge: 'Tủ lưu mẫu chuyên dụng 01',
    storedByName: currentUserDisplayName,
    witnessName: '',
    servingsCount: 35,
    notes: 'Lấy mẫu trước khi chia suất ăn về các lớp theo QĐ 1246/QĐ-BYT'
  }));

  const [disposeTarget, setDisposeTarget] = useState(null);
  const [showBulkDisposeModal, setShowBulkDisposeModal] = useState(false);
  const [modalError, setModalError] = useState('');
  const [showSampleLawDetails, setShowSampleLawDetails] = useState(false);
  const [disposeForm, setDisposeForm] = useState(() => ({
    status: 'disposed_normal',
    disposedByName: currentUserDisplayName,
    disposeWitnessName: '',
    disposalMethod: 'Hủy bỏ vệ sinh & tiệt trùng lại hộp lưu mẫu theo Mẫu số 5 - QĐ 1246/QĐ-BYT',
    notes: 'Đủ 24 giờ, cảm quan mẫu bình thường, không có sự cố ATTP'
  }));
  const [nowTs, setNowTs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowTs(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useModalIsolation(
    showCreateModal || showBulkCreateModal || Boolean(disposeTarget) || showBulkDisposeModal,
    () => {
      if (submitting) return;
      setModalError('');
      if (showCreateModal) setShowCreateModal(false);
      else if (showBulkCreateModal) setShowBulkCreateModal(false);
      else if (disposeTarget) setDisposeTarget(null);
      else if (showBulkDisposeModal) setShowBulkDisposeModal(false);
    },
    submitting
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const todayKey = getVietnamTodayStr();
      const canQueryHrDirectory = ['admin', 'principal', 'hr'].includes(currentUser?.role);
      const [samplesRes, safetyRes, kitchenStaffRes, hrRes] = await Promise.all([
        getFoodSamples(dateFilter ? { date: dateFilter } : {}),
        getKitchenSafetyDay(todayKey).catch(() => ({ data: { data: null } })),
        getKitchenStaff().catch(() => ({ data: { data: [] } })),
        canQueryHrDirectory ? getEmployees().catch(() => ({ data: { data: [] } })) : Promise.resolve({ data: { data: [] } })
      ]);
      setSamples(samplesRes.data?.data || []);
      setSafetyToday(safetyRes.data?.data || null);
      setKitchenStaffList(kitchenStaffRes.data?.data || []);
      setSchoolLeaderStaffList(hrRes.data?.data || []);
    } catch (err) {
      onFeedback?.('error', err.response?.data?.message || 'Không thể tải sổ lưu mẫu thực phẩm 24h.');
    } finally {
      setLoading(false);
    }
  }, [dateFilter, onFeedback, currentUser?.role]);

  // Danh sách nhân sự gộp thông minh (Người đang đăng nhập + Tổ Bếp + BGH/Y tế + Lịch sử người đã ký sổ còn đang làm việc)
  const staffDirectoryOptions = useMemo(() => {
    const seen = new Set();
    const excludedNameKeys = new Set();
    const excludedCodeKeys = new Set();
    const list = [];

    const isStaffRecordInactive = (record) => {
      if (!record) return true;
      if (record.status === 'resigned' || record.status === 'inactive' || record.isActive === false) {
        return true;
      }
      const accountStatus = record.userId?.status || record.accountStatus || '';
      return ['inactive', 'suspended', 'locked'].includes(accountStatus);
    };

    for (const member of kitchenStaffList) {
      if (isStaffRecordInactive(member)) {
        const k = normalizeSearchVi(String(member?.fullName || '').split('(')[0].split('[')[0]);
        if (k) excludedNameKeys.add(k);
        const codeK = normalizeSearchVi(member?.staffCode || member?.employeeCode || '');
        if (codeK) excludedCodeKeys.add(codeK);
      }
    }

    for (const emp of schoolLeaderStaffList) {
      if (isStaffRecordInactive(emp)) {
        const k = normalizeSearchVi(String(emp?.fullName || '').split('(')[0].split('[')[0]);
        if (k) excludedNameKeys.add(k);
        const codeK = normalizeSearchVi(emp?.employeeCode || '');
        if (codeK) excludedCodeKeys.add(codeK);
      }
    }

    const pushPerson = ({ fullName, roleLabel, staffCode = '', isCurrentUser = false, keyPrefix = 'staff' }) => {
      const clean = String(fullName || '').trim();
      if (!clean) return;
      const baseNameKey = normalizeSearchVi(clean.split('(')[0].split('[')[0]);
      if (!baseNameKey || seen.has(baseNameKey)) return;
      if (!isCurrentUser && excludedNameKeys.has(baseNameKey)) return;
      const codeMatch = clean.match(/\[([^\]]+)\]/);
      const normalizedCode = normalizeSearchVi(staffCode || (codeMatch ? codeMatch[1] : ''));
      if (!isCurrentUser && normalizedCode && excludedCodeKeys.has(normalizedCode)) return;
      seen.add(baseNameKey);
      list.push({
        key: `${keyPrefix}-${baseNameKey}`,
        fullName: clean,
        roleLabel: roleLabel || 'Nhân sự trường',
        staffCode,
        isCurrentUser
      });
    };

    if (currentUserDisplayName) {
      const myPos = currentUser?.employeeInfo?.position || currentUser?.role || '';
      const myRoleLabel = STAFF_POSITION_LABELS_VI[myPos] || STAFF_POSITION_LABELS_VI[currentUser?.role] || 'Đang trực';
      pushPerson({
        fullName: currentUserDisplayName,
        roleLabel: `${myRoleLabel} · Đang đăng nhập`,
        staffCode: currentUser?.employeeInfo?.employeeId || '',
        isCurrentUser: true,
        keyPrefix: 'me'
      });
    }

    for (const member of kitchenStaffList) {
      if (isStaffRecordInactive(member)) continue;
      pushPerson({
        fullName: member.fullName,
        roleLabel: STAFF_POSITION_LABELS_VI[member.position] || 'Thành viên Tổ Bếp',
        staffCode: member.staffCode || '',
        keyPrefix: 'kitchen'
      });
    }

    const relevantDepts = new Set(['BOARD_OF_DIRECTORS', 'HEALTH_MEDICAL', 'BOARDING_KITCHEN']);
    const relevantPositions = new Set([
      'principal',
      'vice_principal',
      'general_supervisor',
      'head_teacher',
      'youth_leader',
      'nurse',
      'head_chef',
      'chef',
      'kitchen_helper',
      'admin'
    ]);
    for (const emp of schoolLeaderStaffList) {
      if (isStaffRecordInactive(emp)) continue;
      if (
        !relevantDepts.has(emp.departmentCode) &&
        !relevantPositions.has(emp.position) &&
        !['admin', 'principal', 'chef'].includes(emp?.userId?.role)
      ) {
        continue;
      }
      pushPerson({
        fullName: emp.fullName,
        roleLabel:
          STAFF_POSITION_LABELS_VI[emp.position] ||
          STAFF_POSITION_LABELS_VI[emp?.userId?.role] ||
          'Ban Giám hiệu / Y tế',
        staffCode: emp.employeeCode || '',
        keyPrefix: 'hr'
      });
    }

    for (const s of samples) {
      if (s?.storedByName) {
        pushPerson({ fullName: s.storedByName, roleLabel: 'Tổ Bếp (đã ký sổ)', keyPrefix: 'hist-store' });
      }
      if (s?.witnessName) {
        pushPerson({ fullName: s.witnessName, roleLabel: 'Người chứng kiến (đã ký sổ)', keyPrefix: 'hist-wit' });
      }
      if (s?.disposedByName) {
        pushPerson({ fullName: s.disposedByName, roleLabel: 'Người hủy mẫu (đã ký sổ)', keyPrefix: 'hist-disp' });
      }
      if (s?.disposeWitnessName) {
        pushPerson({
          fullName: s.disposeWitnessName,
          roleLabel: 'Chứng kiến hủy mẫu (đã ký sổ)',
          keyPrefix: 'hist-dispwit'
        });
      }
    }

    return list;
  }, [currentUserDisplayName, currentUser, kitchenStaffList, schoolLeaderStaffList, samples]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  // Tính danh sách tất cả món trong thực đơn công bố hôm nay (kể cả trước giờ chốt điểm danh + món thay thế dị ứng)
  const todayExpectedSummary = useMemo(() => {
    const expectedObj = safetyToday?.publishedExpected || safetyToday?.expected || {};
    const allergyDishes = safetyToday?.allergyTrayDishes || [];
    const todaySamples = safetyToday?.samples || [];
    const storedKeySet = new Set(
      todaySamples
        .filter((s) => s.status !== 'disposed_normal')
        .map((s) => `${s.mealType}:${String(s.dishName || '').trim().toLocaleLowerCase('vi')}`)
    );

    const seenKeys = new Set();
    const items = [];
    for (const mealType of ['breakfast', 'morningSnack', 'lunch', 'afternoonSnack']) {
      for (const dishName of expectedObj[mealType] || []) {
        const key = `${mealType}:${String(dishName).trim().toLocaleLowerCase('vi')}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        items.push({
          mealType,
          dishName,
          isAllergyTray: false,
          isStored: storedKeySet.has(key)
        });
      }
    }
    for (const rawPair of allergyDishes) {
      const [mealType, ...rest] = String(rawPair).split(':');
      const dishName = rest.join(':').trim();
      if (!dishName) continue;
      const key = `${mealType}:${dishName.toLocaleLowerCase('vi')}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      items.push({
        mealType,
        dishName,
        isAllergyTray: true,
        isStored: storedKeySet.has(key)
      });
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
        const overdueTime = storedTime + 48 * 60 * 60 * 1000;
        const hoursElapsed = Math.max(0, (nowTs - storedTime) / (3600 * 1000));
        const isReadyToDispose = item.status === 'stored' && nowTs >= unlockTime;
        const isOverdueDispose = item.status === 'stored' && nowTs >= overdueTime;
        const remainingHours = Math.max(0, Math.ceil((unlockTime - nowTs) / (3600 * 1000)));
        return {
          ...item,
          unlockTime,
          hoursElapsed,
          isReadyToDispose,
          isOverdueDispose,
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
  const overdueDisposeCount = useMemo(
    () => enrichedSamples.filter((s) => s.isOverdueDispose).length,
    [enrichedSamples]
  );
  const disposedNormalCount = useMemo(
    () => enrichedSamples.filter((s) => s.status === 'disposed_normal').length,
    [enrichedSamples]
  );

  const visibleSamples = useMemo(() => {
    if (statusFilter === 'stored') return enrichedSamples.filter((s) => s.status === 'stored');
    if (statusFilter === 'ready_dispose') return enrichedSamples.filter((s) => s.isReadyToDispose);
    if (statusFilter === 'overdue') return enrichedSamples.filter((s) => s.isOverdueDispose);
    if (statusFilter === 'disposed_normal') return enrichedSamples.filter((s) => s.status === 'disposed_normal');
    return enrichedSamples;
  }, [enrichedSamples, statusFilter]);

  const openQuickSampleModal = (preset = {}) => {
    setModalError('');
    setSampleForm(createInitialSampleForm(preset, currentUserDisplayName));
    setShowCreateModal(true);
  };

  const handleSubmitSample = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setModalError('');

    if (!String(sampleForm.dishName || '').trim()) {
      setModalError('Vui lòng nhập tên món ăn trong thực đơn cần lưu mẫu.');
      return;
    }
    if (!String(sampleForm.sampleCode || '').trim()) {
      setModalError('Vui lòng nhập mã số mẫu / mã tem niêm phong.');
      return;
    }
    const rawWeight = String(sampleForm.sampleWeightGram ?? '').trim();
    const weightNum = Number(rawWeight);
    const minRequiredWeight = sampleForm.sampleUnit === 'ml' ? 150 : 100;
    if (rawWeight === '' || !Number.isFinite(weightNum) || weightNum <= 0 || weightNum < minRequiredWeight) {
      setModalError(
        `Định lượng mẫu thực tế phải lớn hơn 0 và đạt tối thiểu ≥ ${minRequiredWeight} ${sampleForm.sampleUnit} theo QĐ 1246/QĐ-BYT.`
      );
      return;
    }
    const rawTemp = String(sampleForm.storageTemperature ?? '').trim();
    const tempNum = Number(rawTemp);
    if (rawTemp === '' || !Number.isFinite(tempNum) || tempNum < 2 || tempNum > 8) {
      setModalError('Nhiệt độ bảo quản tủ lưu mẫu phải nằm trong ngưỡng chuẩn từ 2°C đến 8°C.');
      return;
    }
    const rawServings = String(sampleForm.servingsCount ?? '').trim();
    const servingsNum = Number(rawServings);
    if (rawServings === '' || !Number.isFinite(servingsNum) || !Number.isInteger(servingsNum) || servingsNum <= 0) {
      setModalError('Số suất ăn phục vụ của bữa phải là số nguyên lớn hơn 0.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createFoodSample({
        ...sampleForm,
        storedByName: String(sampleForm.storedByName || currentUserDisplayName || '').trim(),
        witnessName: String(sampleForm.witnessName || '').trim(),
        sampleWeightGram: weightNum,
        storageTemperature: tempNum,
        servingsCount: servingsNum
      });
      onFeedback?.('success', res.data?.message || `Đã niêm phong lưu mẫu 24h món "${sampleForm.dishName}".`);
      setModalError('');
      setShowCreateModal(false);
      await loadData();
    } catch (err) {
      const errMsg = err.response?.data?.message || 'Không thể lưu mẫu thức ăn.';
      setModalError(errMsg);
      onFeedback?.('error', errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkCreateSamples = async (event) => {
    event.preventDefault();
    if (submitting || todayExpectedSummary.missing.length === 0) return;
    setModalError('');

    const rawTemp = String(bulkCreateForm.storageTemperature ?? '').trim();
    const tempNum = Number(rawTemp);
    if (rawTemp === '' || !Number.isFinite(tempNum) || tempNum < 2 || tempNum > 8) {
      setModalError('Nhiệt độ bảo quản tủ lưu mẫu phải nằm trong ngưỡng chuẩn từ 2°C đến 8°C.');
      return;
    }
    const rawServings = String(bulkCreateForm.servingsCount ?? '').trim();
    const servingsNum = Number(rawServings);
    if (rawServings === '' || !Number.isFinite(servingsNum) || !Number.isInteger(servingsNum) || servingsNum <= 0) {
      setModalError('Số suất ăn phục vụ phải là số nguyên lớn hơn 0.');
      return;
    }

    setSubmitting(true);
    try {
      const itemsPayload = todayExpectedSummary.missing.map((it) => {
        const guessed = guessUnitForDish(it.dishName);
        return {
          mealType: it.mealType,
          dishName: it.dishName,
          sampleUnit: guessed.unit,
          sampleWeightGram: guessed.minWeight
        };
      });
      const res = await bulkCreateFoodSamples({
        items: itemsPayload,
        storageTemperature: tempNum,
        storageFridge: bulkCreateForm.storageFridge,
        storedByName: String(bulkCreateForm.storedByName || currentUserDisplayName || '').trim(),
        witnessName: String(bulkCreateForm.witnessName || '').trim(),
        servingsCount: servingsNum,
        notes: bulkCreateForm.notes
      });
      onFeedback?.('success', res.data?.message || 'Đã niêm phong lưu mẫu 24h đồng loạt thành công.');
      setModalError('');
      setShowBulkCreateModal(false);
      await loadData();
    } catch (err) {
      const errMsg = err.response?.data?.message || 'Không thể lưu mẫu đồng loạt.';
      setModalError(errMsg);
      onFeedback?.('error', errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDispose = async (event) => {
    event.preventDefault();
    if ((!disposeTarget && !showBulkDisposeModal) || submitting) return;
    setModalError('');
    if (!String(disposeForm.notes || '').trim()) {
      setModalError('Vui lòng nhập ghi chú tình trạng mẫu khi hủy hoặc xử lý.');
      return;
    }
    setSubmitting(true);
    try {
      if (showBulkDisposeModal) {
        const res = await bulkDisposeFoodSamples({
          disposedByName: String(disposeForm.disposedByName || currentUserDisplayName || '').trim(),
          disposeWitnessName: String(disposeForm.disposeWitnessName || '').trim(),
          disposalMethod: disposeForm.disposalMethod,
          notes: disposeForm.notes
        });
        onFeedback?.('success', res.data?.message || 'Đã hủy đồng loạt các mẫu đủ ≥ 24 giờ.');
        setModalError('');
        setShowBulkDisposeModal(false);
      } else {
        const res = await disposeFoodSample(disposeTarget._id, {
          ...disposeForm,
          disposedByName: String(disposeForm.disposedByName || currentUserDisplayName || '').trim(),
          disposeWitnessName: String(disposeForm.disposeWitnessName || '').trim()
        });
        onFeedback?.('success', res.data?.message || 'Đã cập nhật trạng thái mẫu lưu.');
        setModalError('');
        setDisposeTarget(null);
      }
      await loadData();
    } catch (err) {
      const errMsg = err.response?.data?.message || 'Không thể xử lý hủy mẫu lưu.';
      setModalError(errMsg);
      onFeedback?.('error', errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="nt-stack">
      {/* Thanh tóm tắt Quy chuẩn Lưu mẫu gọn gàng (bấm mở chi tiết khi cần tra cứu QĐ 1246/QĐ-BYT) */}
      <section className="nt-law-banner" aria-label="Quy chuẩn lưu mẫu thức ăn theo Quyết định 1246/QĐ-BYT">
        <div className="nt-law-title" style={{ flex: '1 1 360px', alignItems: 'center' }}>
          <Icon name="shield" size={20} />
          <div>
            <strong>Chuẩn Lưu mẫu &amp; Hủy mẫu 24h — Quyết định 1246/QĐ-BYT (Biểu mẫu số 5)</strong>
            <span>Đặc ≥ 100g · Lỏng ≥ 150ml · Tủ riêng 2–8°C · Lưu đủ 24 giờ</span>
          </div>
        </div>
        <button
          type="button"
          className="button button-secondary"
          style={{ fontSize: 13, padding: '6px 14px' }}
          onClick={() => setShowSampleLawDetails((prev) => !prev)}
        >
          {showSampleLawDetails ? 'Thu gọn quy chuẩn' : 'Xem chi tiết quy chuẩn'}
        </button>
        {showSampleLawDetails && (
          <div className="nt-law-rules" style={{ width: '100%' }}>
            <span><strong>Định lượng:</strong> Đặc ≥ 100g · Lỏng ≥ 150ml</span>
            <span><strong>Bảo quản:</strong> Tủ riêng 2°C – 8°C</span>
            <span><strong>Thời gian lưu:</strong> Đủ ≥ 24 giờ</span>
            <span><strong>Hủy mẫu:</strong> Ghi Sổ Mẫu số 5 sau 24h (không để tồn &gt; 48h)</span>
          </div>
        )}
      </section>

      {/* Cảnh báo nếu có mẫu đã quá 48 giờ vẫn tồn đọng trong tủ lưu mẫu chưa hủy vệ sinh hộp */}
      {overdueDisposeCount > 0 && (
        <section
          style={{
            padding: '12px 16px',
            borderRadius: 12,
            background: '#FEF2F2',
            border: '1.5px solid #FCA5A5',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10
          }}
          role="alert"
        >
          <div>
            <strong style={{ color: '#991B1B', display: 'flex', alignItems: 'center', gap: 6, fontSize: 14.5 }}>
              <Icon name="alertTriangle" size={17} />
              <span>CẢNH BÁO TỦ LƯU MẪU: Có {overdueDisposeCount} hộp mẫu đã quá 48 giờ chưa được hủy &amp; tiệt trùng lại hộp!</span>
            </strong>
            <span style={{ fontSize: 13, color: '#7F1D1D' }}>
              Theo QĐ 1246/QĐ-BYT, sau đủ 24 giờ nếu không có sự cố ngộ độc thực phẩm thì phải hủy mẫu, ghi Sổ Mẫu số 5 và rửa sạch tiệt trùng dụng cụ tránh nhiễm chéo.
            </span>
          </div>
          {canManageSamples && (
            <button
              type="button"
              className="button button-danger"
              onClick={() => {
                setModalError('');
                setDisposeForm({
                  status: 'disposed_normal',
                  disposedByName: currentUserDisplayName,
                  disposeWitnessName: '',
                  disposalMethod: 'Hủy bỏ vệ sinh & tiệt trùng lại hộp lưu mẫu theo Mẫu số 5 - QĐ 1246/QĐ-BYT',
                  notes: 'Đã quá 24 giờ lưu không phát sinh sự cố ATTP; tiến hành hủy mẫu và tiệt trùng hộp'
                });
                setShowBulkDisposeModal(true);
              }}
            >
              <Icon name="check" size={15} />
              Hủy an toàn {readyDisposeCount} mẫu đã đủ ≥ 24h ngay
            </button>
          )}
        </section>
      )}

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
          className={`nt-kpi-card ${readyDisposeCount > 0 ? 'is-warning' : ''} ${
            statusFilter === 'ready_dispose' ? 'is-active' : ''
          }`}
          onClick={() => setStatusFilter(statusFilter === 'ready_dispose' ? 'all' : 'ready_dispose')}
        >
          <span className="nt-kpi-label">Đã đủ ≥ 24 giờ (Đến hạn hủy)</span>
          <strong className="nt-kpi-val text-amber">{readyDisposeCount} mẫu</strong>
          <small>{readyDisposeCount > 0 ? 'Được phép hủy mẫu & ghi Sổ Mẫu số 5' : 'Chưa có mẫu đến hạn hủy'}</small>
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
          <small>Lưu vết đầy đủ giờ hủy, người hủy &amp; chứng kiến</small>
        </button>
      </section>

      {/* Khối Gợi ý lấy mẫu nhanh 1 chạm + Nút Niêm phong đồng loạt cho Trưởng bếp / Phó bếp */}
      {canManageSamples && todayExpectedSummary.missing.length > 0 && (
        <section className="nt-quick-sample-box">
          <div className="nt-quick-sample-head" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <strong>Món ăn hôm nay chưa lấy mẫu lưu ({todayExpectedSummary.missing.length} món)</strong>
              <span>
                Bấm từng món để ghi lẻ hoặc bấm nút bên phải để niêm phong đồng loạt đủ bộ hộp mẫu hôm nay (tự động nhận diện Đặc ≥100g / Lỏng ≥150ml):
              </span>
            </div>
            <button
              type="button"
              className="button button-approve-solid"
              disabled={submitting}
              onClick={() => {
                setModalError('');
                setBulkCreateForm((prev) => ({
                  ...prev,
                  storedByName: prev.storedByName || currentUserDisplayName
                }));
                setShowBulkCreateModal(true);
              }}
            >
              <Icon name="clipboardCheck" size={15} />
              Niêm phong lưu mẫu đồng loạt ({todayExpectedSummary.missing.length} món)
            </button>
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
                  <strong>
                    {item.dishName}
                    {item.isAllergyTray ? ' [Khay dị ứng]' : ''}
                  </strong>
                  <small>{MEAL_LABELS[item.mealType] || item.mealType}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Bảng Sổ Lưu mẫu Thực phẩm 24h chính thức (Mẫu số 5 - QĐ 1246/QĐ-BYT) */}
      <section className="finance-panel">
        <div className="finance-panel-header">
          <div className="finance-panel-title">
            <p className="card-kicker">BIỂU MẪU SỐ 5 — SỔ THEO DÕI LƯU VÀ HỦY MẪU THỨC ĂN (QUYẾT ĐỊNH 1246/QĐ-BYT)</p>
            <h2>Danh sách mẫu thực phẩm lưu trữ &amp; đối chứng 24 giờ</h2>
          </div>
          <div className="classroom-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
            <DatePickerInput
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
            <button
              type="button"
              className="button button-secondary"
              onClick={() => openPrintForm5Window(visibleSamples)}
              title="In Sổ Theo dõi Lưu và Hủy mẫu thức ăn đúng chuẩn Mẫu số 5 - QĐ 1246/QĐ-BYT phục vụ thanh tra Y tế"
            >
              <Icon name="print" size={15} /> In Sổ Mẫu số 5
            </button>
            <button type="button" className="button button-secondary" onClick={loadData} disabled={loading}>
              <Icon name="refresh" size={16} />
              Làm mới
            </button>
            {canManageSamples && readyDisposeCount > 0 && (
              <button
                type="button"
                className="button button-approve-solid"
                onClick={() => {
                  setModalError('');
                  setDisposeForm({
                    status: 'disposed_normal',
                    disposedByName: currentUserDisplayName,
                    disposeWitnessName: '',
                    disposalMethod: 'Hủy bỏ vệ sinh & tiệt trùng lại hộp lưu mẫu theo Mẫu số 5 - QĐ 1246/QĐ-BYT',
                    notes: 'Đã lưu đủ ≥ 24 giờ, mẫu bình thường, không có sự cố ATTP; hủy mẫu an toàn'
                  });
                  setShowBulkDisposeModal(true);
                }}
              >
                <Icon name="check" size={15} /> Hủy đồng loạt ({readyDisposeCount} mẫu đủ 24h)
              </button>
            )}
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
              ...(overdueDisposeCount > 0 ? [['overdue', `Quá 48h chưa hủy (${overdueDisposeCount})`]] : []),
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
                ? 'Hãy bấm "Ghi nhận mẫu lưu 24h" hoặc "Niêm phong lưu mẫu đồng loạt" trước khi chia thức ăn về các lớp để tuân thủ Quyết định 1246/QĐ-BYT.'
                : 'Khi bộ phận Bếp niêm phong và lưu mẫu thức ăn hàng ngày, toàn bộ thông tin nhiệt độ, định lượng và giờ hủy sẽ hiển thị tại đây.'}
            </p>
          </div>
        ) : (
          <div className="finance-table-wrap">
            <table className="finance-table">
              <thead>
                <tr>
                  <th>Mã mẫu &amp; Tem niêm phong</th>
                  <th>Món ăn &amp; Bữa ăn</th>
                  <th>Định lượng &amp; Tủ lạnh</th>
                  <th>Giờ lấy mẫu &amp; Hạn hủy 24h</th>
                  <th>Người lưu / Hủy / Chứng kiến</th>
                  <th>Trạng thái pháp lý</th>
                  {canManageSamples && <th>Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {visibleSamples.map((sample) => {
                  const statusMeta = SAMPLE_STATUS_META[sample.status] || { label: sample.status, cls: 'is-cancelled' };
                  return (
                    <tr key={sample._id} style={sample.isOverdueDispose ? { background: '#FEF2F2' } : undefined}>
                      <td>
                        <div className="finance-student-cell">
                          <strong>{sample.sampleCode}</strong>
                          <span>{sample.sealCode ? `Tem: ${sample.sealCode}` : 'Hộp tiệt trùng nắp kín'}</span>
                        </div>
                      </td>
                      <td>
                        <div className="finance-student-cell">
                          <strong>{cleanFoodLabel(sample.dishName)}</strong>
                          <span>
                            {MEAL_LABELS[sample.mealType] || sample.mealType} · {sample.servingsCount || 30} suất
                          </span>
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
                              : sample.isOverdueDispose
                                ? 'Đã quá 48h — Cần hủy & tiệt trùng hộp ngay!'
                                : sample.isReadyToDispose
                                  ? '✓ Đã đủ ≥ 24 giờ — Đến hạn hủy mẫu'
                                  : `Được hủy từ: ${formatDateTimeVN(sample.unlockTime)} (còn ~${sample.remainingHours}h)`}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="finance-student-cell">
                          <strong>Bếp lưu: {sample.storedByName || '—'}</strong>
                          <span>
                            {sample.witnessName ? `CK lưu: ${sample.witnessName} · ` : ''}
                            {sample.disposedByName
                              ? `Người hủy: ${sample.disposedByName}${sample.disposeWitnessName ? ` (CK: ${sample.disposeWitnessName})` : ''}`
                              : 'Đã kiểm cảm quan đạt'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <span
                          className={`finance-badge ${
                            sample.isOverdueDispose
                              ? 'is-unpaid'
                              : sample.isReadyToDispose
                                ? 'is-partial'
                                : statusMeta.cls
                          }`}
                        >
                          {sample.isOverdueDispose
                            ? 'Quá 48h · Phải hủy ngay'
                            : sample.isReadyToDispose
                              ? 'Đủ 24h · Chờ hủy mẫu'
                              : statusMeta.label}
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
                                    ? 'Đã đủ 24 giờ, bấm để ghi nhận hủy mẫu an toàn vào Mẫu số 5'
                                    : 'Theo QĐ 1246/QĐ-BYT, nghiêm cấm hủy mẫu bình thường khi chưa đủ 24 giờ lưu'
                                }
                                onClick={() => {
                                  setModalError('');
                                  setDisposeTarget(sample);
                                  setDisposeForm({
                                    status: 'disposed_normal',
                                    disposedByName: currentUserDisplayName,
                                    disposeWitnessName: sample.witnessName || '',
                                    disposalMethod:
                                      'Hủy bỏ vệ sinh & tiệt trùng lại hộp lưu mẫu theo Mẫu số 5 - QĐ 1246/QĐ-BYT',
                                    notes: 'Đủ 24 giờ, mẫu bình thường, hủy mẫu an toàn theo quy định'
                                  });
                                }}
                              >
                                {sample.isReadyToDispose ? 'Hủy mẫu (Đủ 24h)' : `Khóa hủy (${sample.remainingHours}h)`}
                              </button>
                              <button
                                type="button"
                                className="button button-danger"
                                onClick={() => {
                                  setModalError('');
                                  setDisposeTarget(sample);
                                  setDisposeForm({
                                    status: 'investigating',
                                    disposedByName: currentUserDisplayName,
                                    disposeWitnessName: '',
                                    disposalMethod: '',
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
                                setModalError('');
                                setDisposeTarget(sample);
                                setDisposeForm({
                                  status: 'sent_to_lab',
                                  disposedByName: currentUserDisplayName,
                                  disposeWitnessName: '',
                                  disposalMethod: 'Bàn giao nguyên niêm phong cho cơ quan Y tế kiểm nghiệm',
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

      {/* MODAL 1: GHI NHẬN LƯU MẪU LẺ 24H ĐÚNG PHÁP LUẬT */}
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
                  <p className="card-kicker">NIÊM PHONG MẪU THỨC ĂN · BIỂU MẪU SỐ 5 (QĐ 1246/QĐ-BYT)</p>
                  <h2>Ghi nhận Lưu mẫu Thực phẩm 24 giờ</h2>
                  <p>Lấy mẫu ngay trước khi ăn; hộp đựng tiệt trùng, dán tem niêm phong và lưu ở 2°C – 8°C.</p>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng cửa sổ lưu mẫu"
                  disabled={submitting}
                  onClick={() => {
                    setModalError('');
                    setShowCreateModal(false);
                  }}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              {modalError && (
                <div className="form-error" role="alert" style={{ marginBottom: 12 }}>
                  {modalError}
                </div>
              )}

              {todayExpectedSummary.missing.length > 0 && (
                <div className="nt-modal-dish-picks">
                  <span>Chọn nhanh món hôm nay (kể cả cơm trắng đi kèm):</span>
                  <div>
                    {[...todayExpectedSummary.missing, { mealType: 'lunch', dishName: 'Cơm trắng' }].map((item) => (
                      <button
                        key={`${item.mealType}-${item.dishName}`}
                        type="button"
                        className={`nt-chip ${
                          sampleForm.dishName === item.dishName && sampleForm.mealType === item.mealType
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
                    placeholder="VD: Cháo gà / Canh bí đỏ / Cơm trắng..."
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
                        sampleWeightGram:
                          unit === 'ml' ? Math.max(150, prev.sampleWeightGram) : Math.max(100, prev.sampleWeightGram)
                      }));
                    }}
                  >
                    <option value="g">Thức ăn đặc / khô / rau / quả — Tối thiểu ≥ 100 gram (g)</option>
                    <option value="ml">Thức ăn lỏng (canh, súp, sữa...) — Tối thiểu ≥ 150 mililit (ml)</option>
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
                  Số suất ăn phục vụ của bữa *
                  <input
                    type="number"
                    min="1"
                    required
                    value={sampleForm.servingsCount}
                    onChange={(e) => setSampleForm((prev) => ({ ...prev, servingsCount: e.target.value }))}
                  />
                </label>

                <StaffPersonCombobox
                  label="Người lấy / lưu mẫu (Tổ Bếp)"
                  required
                  value={sampleForm.storedByName}
                  onChange={(val) => setSampleForm((prev) => ({ ...prev, storedByName: val }))}
                  options={staffDirectoryOptions}
                  placeholder="Chọn nhân sự Tổ Bếp hoặc nhập họ tên..."
                  disabled={submitting}
                />

                <StaffPersonCombobox
                  label="Người kiểm tra / chứng kiến niêm phong (Y tế / BGH)"
                  value={sampleForm.witnessName}
                  onChange={(val) => setSampleForm((prev) => ({ ...prev, witnessName: val }))}
                  options={staffDirectoryOptions}
                  includeRoleSuffix
                  placeholder="Chọn cán bộ Y tế / Ban Giám hiệu hoặc gõ trực tiếp..."
                  disabled={submitting}
                />

                <label className="form-wide" style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={sampleForm.isSterileContainer}
                    onChange={(e) => setSampleForm((prev) => ({ ...prev, isSterileContainer: e.target.checked }))}
                    required
                  />
                  <span>
                    Xác nhận dụng cụ lưu mẫu riêng biệt từng món có nắp đậy kín đã tiệt trùng, lấy mẫu trước khi ăn và dán tem niêm phong đầy đủ.
                  </span>
                </label>
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => {
                    setModalError('');
                    setShowCreateModal(false);
                  }}
                >
                  Hủy bỏ
                </button>
                <button type="submit" className="button button-approve-solid" disabled={submitting}>
                  {submitting ? 'Đang lưu...' : 'Niêm phong & Ghi Sổ Mẫu số 5'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* MODAL 2: NIÊM PHONG LƯU MẪU ĐỒNG LOẠT TẤT CẢ MÓN CHƯA LẤY HÔM NAY */}
      {showBulkCreateModal &&
        createPortal(
          <div className="modal-backdrop" role="presentation">
            <form
              className="content-card student-form"
              style={{ width: 'min(640px, 100%)', maxHeight: '90dvh', overflowY: 'auto' }}
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleBulkCreateSamples}
            >
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">NIÊM PHONG ĐỒNG LOẠT · BIỂU MẪU SỐ 5 (QĐ 1246/QĐ-BYT)</p>
                  <h2>Lưu mẫu 24h cho {todayExpectedSummary.missing.length} món ăn hôm nay</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  disabled={submitting}
                  onClick={() => {
                    setModalError('');
                    setShowBulkCreateModal(false);
                  }}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              {modalError && (
                <div className="form-error" role="alert" style={{ marginBottom: 12 }}>
                  {modalError}
                </div>
              )}

              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  background: '#F8FCF3',
                  border: '1px solid #CFE8B4',
                  marginBottom: 14,
                  fontSize: 13
                }}
              >
                <strong>Danh sách hộp mẫu sẽ cấp mã niêm phong riêng biệt:</strong>
                <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                  {todayExpectedSummary.missing.map((it) => {
                    const g = guessUnitForDish(it.dishName);
                    return (
                      <li key={`${it.mealType}-${it.dishName}`}>
                        <strong>{it.dishName}</strong> ({MEAL_LABELS[it.mealType]}) — Định lượng chuẩn:{' '}
                        <strong>
                          ≥ {g.minWeight} {g.unit}
                        </strong>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="student-form-grid">
                <label>
                  Nhiệt độ tủ lưu mẫu thực tế (2°C – 8°C) *
                  <input
                    type="number"
                    min="2"
                    max="8"
                    step="0.5"
                    required
                    value={bulkCreateForm.storageTemperature}
                    onChange={(e) =>
                      setBulkCreateForm((prev) => ({ ...prev, storageTemperature: e.target.value }))
                    }
                  />
                </label>
                <label>
                  Tủ lưu mẫu chuyên dụng *
                  <select
                    value={bulkCreateForm.storageFridge}
                    onChange={(e) => setBulkCreateForm((prev) => ({ ...prev, storageFridge: e.target.value }))}
                  >
                    <option value="Tủ lưu mẫu chuyên dụng 01">Tủ lưu mẫu chuyên dụng 01</option>
                    <option value="Tủ lưu mẫu chuyên dụng 02">Tủ lưu mẫu chuyên dụng 02</option>
                    <option value="Ngăn mát tủ lưu mẫu Bếp chính">Ngăn mát tủ lưu mẫu Bếp chính</option>
                  </select>
                </label>
                <label>
                  Số suất ăn phục vụ *
                  <input
                    type="number"
                    min="1"
                    required
                    value={bulkCreateForm.servingsCount}
                    onChange={(e) => setBulkCreateForm((prev) => ({ ...prev, servingsCount: e.target.value }))}
                  />
                </label>
                <StaffPersonCombobox
                  label="Người lấy / lưu mẫu (Tổ Bếp)"
                  required
                  value={bulkCreateForm.storedByName}
                  onChange={(val) => setBulkCreateForm((prev) => ({ ...prev, storedByName: val }))}
                  options={staffDirectoryOptions}
                  placeholder="Chọn nhân sự Tổ Bếp hoặc nhập họ tên..."
                  disabled={submitting}
                />
                <StaffPersonCombobox
                  wide
                  label="Người kiểm tra / chứng kiến niêm phong (Y tế / BGH)"
                  value={bulkCreateForm.witnessName}
                  onChange={(val) => setBulkCreateForm((prev) => ({ ...prev, witnessName: val }))}
                  options={staffDirectoryOptions}
                  includeRoleSuffix
                  placeholder="Chọn cán bộ Y tế / Ban Giám hiệu hoặc gõ trực tiếp..."
                  disabled={submitting}
                />
              </div>

              <div className="form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => {
                    setModalError('');
                    setShowBulkCreateModal(false);
                  }}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-approve-solid" disabled={submitting}>
                  <Icon name="clipboardCheck" size={15} />
                  {submitting ? 'Đang niêm phong...' : `Niêm phong đủ ${todayExpectedSummary.missing.length} hộp mẫu`}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* MODAL 3: HỦY MẪU SAU 24H (LẺ HOẶC ĐỒNG LOẠT) / NIÊM PHONG SỰ CỐ */}
      {(disposeTarget || showBulkDisposeModal) &&
        createPortal(
          <div className="modal-backdrop" role="presentation">
            <form
              className="content-card student-form"
              style={{ width: 'min(540px, 100%)', maxHeight: '90dvh', overflowY: 'auto' }}
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleConfirmDispose}
            >
              <div className="card-heading" style={{ padding: '0 0 14px' }}>
                <div>
                  <p className="card-kicker">XỬ LÝ &amp; GHI SỔ MẪU SỐ 5 · QUYẾT ĐỊNH 1246/QĐ-BYT</p>
                  <h2>
                    {showBulkDisposeModal
                      ? `Hủy an toàn đồng loạt ${readyDisposeCount} mẫu đã đủ ≥ 24 giờ`
                      : disposeForm.status === 'disposed_normal'
                        ? 'Xác nhận Hủy mẫu lưu sau 24 giờ'
                        : 'Niêm phong / Gửi xét nghiệm ATTP'}
                  </h2>
                  {disposeTarget && (
                    <p>
                      Mẫu: <strong>{cleanFoodLabel(disposeTarget.dishName)}</strong> ({disposeTarget.sampleCode})
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng cửa sổ xử lý mẫu"
                  disabled={submitting}
                  onClick={() => {
                    setModalError('');
                    setDisposeTarget(null);
                    setShowBulkDisposeModal(false);
                  }}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              {modalError && (
                <div className="form-error" role="alert" style={{ marginBottom: 12 }}>
                  {modalError}
                </div>
              )}

              <div className="student-form-grid">
                {!showBulkDisposeModal && disposeTarget && (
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
                )}

                <StaffPersonCombobox
                  wide
                  required
                  label="Người hủy / xử lý mẫu (Tổ Bếp)"
                  value={disposeForm.disposedByName}
                  onChange={(val) => setDisposeForm((prev) => ({ ...prev, disposedByName: val }))}
                  options={staffDirectoryOptions}
                  placeholder="Chọn nhân sự Tổ Bếp trực tiếp hủy mẫu..."
                  disabled={submitting}
                />

                <StaffPersonCombobox
                  wide
                  label="Người chứng kiến hủy mẫu (Nhân viên Y tế / BGH)"
                  value={disposeForm.disposeWitnessName}
                  onChange={(val) => setDisposeForm((prev) => ({ ...prev, disposeWitnessName: val }))}
                  options={staffDirectoryOptions}
                  includeRoleSuffix
                  placeholder="Chọn cán bộ Y tế / Ban Giám hiệu hoặc gõ trực tiếp..."
                  disabled={submitting}
                />

                <label className="form-wide">
                  Ghi chú tình trạng mẫu khi hủy / xử lý *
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
                  onClick={() => {
                    setModalError('');
                    setDisposeTarget(null);
                    setShowBulkDisposeModal(false);
                  }}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className={`button ${
                    showBulkDisposeModal || disposeForm.status === 'disposed_normal'
                      ? 'button-approve-solid'
                      : 'button-danger'
                  }`}
                  disabled={submitting}
                >
                  {submitting ? 'Đang ghi sổ...' : 'Xác nhận ghi vào Sổ Mẫu số 5'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}
