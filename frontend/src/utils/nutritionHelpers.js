import { useEffect, useRef } from 'react';

/**
 * Việt hóa hoàn toàn đơn vị tính nguyên liệu & món ăn bán trú mầm non.
 * Ví dụ: `piece` với Trứng gà -> `quả`, với Bánh -> `cái`; `l` -> `lít`; `box` -> `hộp`.
 */
export const formatUnitVi = (unit, itemName = '') => {
  const raw = String(unit || '').trim().toLowerCase();
  if (!raw) return 'đơn vị';
  if (raw === 'piece' || raw === 'pcs') {
    return /trứng|chanh|cam|quýt|táo|lê|chuối|cà chua|ổi|xoài|bưởi|dừa|bí/i.test(String(itemName || ''))
      ? 'quả'
      : 'cái';
  }
  const map = {
    kg: 'kg',
    g: 'g',
    l: 'lít',
    liter: 'lít',
    ml: 'ml',
    box: 'hộp',
    can: 'lon',
    pack: 'gói',
    bottle: 'chai',
    quả: 'quả',
    cái: 'cái',
    lít: 'lít',
    hộp: 'hộp',
    lon: 'lon',
    gói: 'gói',
    chai: 'chai'
  };
  return map[raw] || unit;
};

/**
 * Chuẩn hóa khoảng trắng của tên món / nguyên liệu để hiển thị. KHÔNG đổi tên hay bỏ hậu tố:
 * giao diện phải hiển thị đúng dữ liệu đã lưu (đổi tên dữ liệu thử chỉ làm ở backend khi bật chế độ demo).
 */
export const cleanFoodLabel = (text = '') =>
  String(text || '')
    .replace(/\s{2,}/g, ' ')
    .trim();

export const ALLERGEN_LABELS_VI = {
  gluten: 'Gluten / Lúa mì',
  wheat: 'Lúa mì',
  crustacean: 'Tôm, cua',
  shrimp: 'Tôm',
  seafood: 'Hải sản',
  fish: 'Cá',
  egg: 'Trứng',
  milk: 'Sữa bò',
  dairy: 'Sữa & chế phẩm sữa',
  peanut: 'Đậu phộng (Lạc)',
  soy: 'Đậu nành',
  sesame: 'Mè (Vừng)',
  tree_nut: 'Hạt cây (Óc chó, hạnh nhân)',
  mollusc: 'Nhuyễn thể (Ngao, sò)'
};

export const STOCK_TIER_META = {
  abundant: {
    label: 'Còn nhiều (Dồi dào)',
    shortLabel: 'Còn nhiều',
    cls: 'tier-abundant',
    barColor: '#059669'
  },
  adequate: {
    label: 'Đủ dùng ổn định',
    shortLabel: 'Đủ dùng',
    cls: 'tier-adequate',
    barColor: '#237B3D'
  },
  warning: {
    label: 'Sắp hết / Cận hạn',
    shortLabel: 'Sắp hết',
    cls: 'tier-warning',
    barColor: '#d97706'
  },
  critical: {
    label: 'Đã cạn / Quá hạn',
    shortLabel: 'Khẩn cấp',
    cls: 'tier-critical',
    barColor: '#dc2626'
  }
};

export const STORAGE_TYPE_BADGE_META = {
  fresh: {
    key: 'fresh',
    label: 'Đồ tươi sống',
    shortLabel: 'Đồ tươi',
    bg: '#ECFDF5',
    color: '#065F46',
    border: '#A7F3D0'
  },
  chilled: {
    key: 'chilled',
    label: 'Đồ bảo quản mát',
    shortLabel: 'Đồ mát',
    bg: '#E0F2FE',
    color: '#075985',
    border: '#BAE6FD'
  },
  frozen: {
    key: 'frozen',
    label: 'Đồ cấp đông (-18°C)',
    shortLabel: 'Đông lạnh',
    bg: '#EEF2FF',
    color: '#3730A3',
    border: '#C7D2FE'
  },
  dry: {
    key: 'dry',
    label: 'Đồ khô & Gia vị',
    shortLabel: 'Đồ khô',
    bg: '#FEF3C7',
    color: '#92400E',
    border: '#FDE68A'
  }
};

export const STORAGE_GROUP_OPTIONS_VI = [
  {
    code: 'fresh_meat_seafood',
    storageType: 'fresh',
    label: 'Thịt, Cá, Tôm, Hải sản, Đậu phụ & Bún tươi (Lưu tối đa 1 ngày)',
    maxStorageDays: 1,
    hardCapDays: 2,
    temp: '0°C – 4°C (Nhập sáng dùng trong ngày)',
    defaultLocation: 'Kho mát thực phẩm tươi (0–4°C)',
    rule: 'Nhập sáng có kiểm thực Bước 1, chế biến dùng hết trong ngày (tối đa không quá 24–48h ở 0–4°C). Quá hạn phải tiêu hủy ngay.'
  },
  {
    code: 'fresh_leafy_veg',
    storageType: 'fresh',
    label: 'Rau ăn lá, Rau thơm, Giá đỗ & Nấm tươi (Lưu tối đa 2 ngày)',
    maxStorageDays: 2,
    hardCapDays: 3,
    temp: '4°C – 8°C (Ngăn mát rau tươi)',
    defaultLocation: 'Kho mát rau củ tươi (4–8°C)',
    rule: 'Nhặt sạch lá dập úa trước khi bảo quản mát 4–8°C, lưu tối đa 1–2 ngày; héo nhớt phải loại bỏ ngay.'
  },
  {
    code: 'fresh_root_fruit',
    storageType: 'fresh',
    label: 'Củ quả vỏ cứng & Trái cây tươi (Lưu tối đa 7 ngày)',
    maxStorageDays: 7,
    hardCapDays: 14,
    temp: '6°C – 12°C hoặc giá thoáng cách sàn ≥ 15cm',
    defaultLocation: 'Kho mát rau củ tươi (4–8°C)',
    rule: 'Lưu tối đa 5–7 ngày. Củ mọc mầm (khoai tây mọc mầm độc tố Solanin), dập thối, mốc vỏ phải tiêu hủy ngay.'
  },
  {
    code: 'fresh_egg',
    storageType: 'fresh',
    label: 'Trứng gia cầm tươi (Lưu tối đa 10 ngày ở tủ mát)',
    maxStorageDays: 10,
    hardCapDays: 15,
    temp: '4°C – 8°C (Khay riêng chống nhiễm chéo)',
    defaultLocation: 'Kho mát thực phẩm tươi (0–4°C)',
    rule: 'Bảo quản khay riêng ở 4–8°C tối đa 7–10 ngày; trứng dập vỡ vỏ phải hủy bỏ.'
  },
  {
    code: 'chilled_dairy',
    storageType: 'chilled',
    label: 'Sữa thanh trùng, Sữa chua, Phô mai (Lưu tối đa 14 ngày lạnh)',
    maxStorageDays: 14,
    hardCapDays: 45,
    temp: '2°C – 6°C (Tủ mát sữa chuyên dụng)',
    defaultLocation: 'Tủ mát sữa & chế phẩm (2–6°C)',
    rule: 'Bảo quản liên tục 2–6°C theo HSD trên nhãn; mở nắp dùng hết ngay trong bữa, hộp phồng móp phải hủy.'
  },
  {
    code: 'frozen_food',
    storageType: 'frozen',
    label: 'Thực phẩm cấp đông sâu ≤ -18°C (Lưu tại bếp tối đa 30 ngày)',
    maxStorageDays: 30,
    hardCapDays: 90,
    temp: '≤ -18°C (Tủ đông chuyên dụng)',
    defaultLocation: 'Tủ đông thực phẩm (-18°C)',
    rule: 'Trữ đông ≤ -18°C có tem lô & HSD; rã đông xong bắt buộc chế biến hết trong ngày, nghiêm cấm cấp đông lại.'
  },
  {
    code: 'dry_grain_packaging',
    storageType: 'dry',
    label: 'Đồ khô: Gạo, Đậu hạt, Bún/Miến khô, Sữa bột/UHT (Lưu tối đa 90 ngày)',
    maxStorageDays: 90,
    hardCapDays: 365,
    temp: '15°C – 25°C · Độ ẩm < 70% · Kệ cách sàn ≥ 15cm',
    defaultLocation: 'Kho khô thoáng mát (Kệ cách sàn ≥ 15cm)',
    rule: 'Kê trên giá cách sàn ≥ 15cm, cách tường ≥ 20cm, cách trần ≥ 50cm; xuất theo FEFO. Tiêu hủy ngay khi ẩm mốc, mối mọt.'
  },
  {
    code: 'dry_spice_oil',
    storageType: 'dry',
    label: 'Gia vị, Dầu ăn, Nước mắm đóng chai (Lưu tối đa 180 ngày)',
    maxStorageDays: 180,
    hardCapDays: 365,
    temp: '15°C – 25°C · Đậy kín nắp, tránh nắng',
    defaultLocation: 'Kho khô gia vị (Kệ kín nắp)',
    rule: 'Có nhãn mác nguồn gốc rõ ràng, ghi ngày mở nắp; tiêu hủy ngay khi quá hạn hoặc biến mùi/màu.'
  }
];

export const DISPOSAL_REASON_OPTIONS_VI = [
  { code: 'expired_shelf_life', label: 'Quá hạn lưu kho quy định / Hết hạn sử dụng trên nhãn' },
  { code: 'sensory_spoilage', label: 'Biến đổi cảm quan (Ôi thiu, dập úa, ẩm mốc, mối mọt, mùi lạ)' },
  { code: 'damaged_packaging', label: 'Rách hở bao bì, phồng hộp, mất tem nhãn truy xuất' },
  { code: 'cold_chain_breach', label: 'Sự cố mất nhiệt độ tủ bảo quản / Đã rã đông dư cuối ngày' },
  { code: 'step1_rejected_return', label: 'Loại bỏ / Trả nhà cung cấp ngay tại Bước 1 Kiểm thực đầu vào' }
];

export const DISPOSAL_METHOD_OPTIONS_VI = [
  'Biến tính & bàn giao thu gom rác hữu cơ/sinh học theo quy định vệ sinh môi trường',
  'Niêm phong biệt trữ & tiêu hủy dưới sự giám sát của Y tế / Ban Giám hiệu',
  'Lập biên bản trả lại nhà cung cấp (có chữ ký đối chứng)'
];

export const inferClientIngredientStoragePolicy = (ingredient = {}, storageMode = '') => {
  if (storageMode === 'frozen') {
    return STORAGE_GROUP_OPTIONS_VI.find((g) => g.code === 'frozen_food');
  }
  if (ingredient?.storageGroup) {
    const found = STORAGE_GROUP_OPTIONS_VI.find((g) => g.code === ingredient.storageGroup);
    if (found) {
      return {
        ...found,
        maxStorageDays: Number(ingredient.maxStorageDays) || found.maxStorageDays
      };
    }
  }
  const name = String(ingredient?.name || '').toLowerCase();
  const cat = String(ingredient?.category || '').toLowerCase();
  if (/đông lạnh|cấp đông/.test(name)) return STORAGE_GROUP_OPTIONS_VI[5];
  if (/trứng/.test(name)) return STORAGE_GROUP_OPTIONS_VI[3];
  if (/khô\b|miến|mộc nhĩ|đậu xanh|đậu đỏ|đậu đen|hạt sen khô|yến mạch|bột |gạo |nếp |sữa bột/.test(name)) {
    return STORAGE_GROUP_OPTIONS_VI[6];
  }
  if (/đậu phụ|đậu hũ|bún tươi|phở tươi|giò sống/.test(name) || cat === 'meat' || cat === 'seafood') {
    return STORAGE_GROUP_OPTIONS_VI[0];
  }
  if (cat === 'dairy') {
    return /sữa hộp|tiệt trùng|uht|sữa bột/.test(name) ? STORAGE_GROUP_OPTIONS_VI[6] : STORAGE_GROUP_OPTIONS_VI[4];
  }
  if (cat === 'vegetable') {
    return /bí đỏ|bí xanh|cà rốt|khoai|su hào|củ cải|su su|hành tây|củ dền|ngô ngọt|cà chua/.test(name)
      ? STORAGE_GROUP_OPTIONS_VI[2]
      : STORAGE_GROUP_OPTIONS_VI[1];
  }
  if (cat === 'fruit') return STORAGE_GROUP_OPTIONS_VI[2];
  if (cat === 'spice') {
    return /hành lá|rau mùi|ngò|thì là|tía tô/.test(name) ? STORAGE_GROUP_OPTIONS_VI[1] : STORAGE_GROUP_OPTIONS_VI[7];
  }
  return STORAGE_GROUP_OPTIONS_VI[6];
};

export const computeSuggestedExpiryYmd = (daysFromToday = 7) => {
  const now = new Date();
  now.setDate(now.getDate() + Math.max(0, Number(daysFromToday) || 0));
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const formatShelfCountdownVi = (lot = {}) => {
  if (lot.status === 'disposed') {
    return { text: 'Đã lập biên bản tiêu hủy', color: '#64748B', bg: '#F1F5F9' };
  }
  if (lot.quantity <= 0 || lot.status === 'depleted') {
    return { text: 'Đã xuất hết', color: '#475569', bg: '#F8FAFC' };
  }
  const targetDate = lot.mustDisposeDate || lot.expiryDate;
  const days = typeof lot.daysRemaining === 'number'
    ? lot.daysRemaining
    : targetDate
      ? Math.floor((new Date(targetDate).getTime() - new Date(new Date().toDateString()).getTime()) / 86400000)
      : 0;

  if (days < 0 || lot.status === 'expired' || lot.mustDisposeNow) {
    return {
      text: `Quá hạn ${Math.abs(days) || 1} ngày — BẮT BUỘC TIÊU HỦY NGAY`,
      color: '#991B1B',
      bg: '#FEE2E2',
      urgent: true
    };
  }
  if (days === 0 || lot.disposeDueToday) {
    return {
      text: 'Hết hạn cuối hôm nay — Dùng trong ngày hoặc tiêu hủy',
      color: '#9A3412',
      bg: '#FFEDD5',
      urgent: true
    };
  }
  if (days <= 3) {
    return {
      text: `Còn ${days} ngày (Ưu tiên xuất trước FEFO)`,
      color: '#92400E',
      bg: '#FEF3C7'
    };
  }
  return {
    text: `Còn ${days} ngày an toàn`,
    color: '#065F46',
    bg: '#ECFDF5'
  };
};

/**
 * Mở cửa sổ in Biên bản Kiểm tra & Tiêu hủy Thực phẩm không bảo đảm ATTP (theo Luật ATTP 55/2010/QH12 & QĐ 1246/QĐ-BYT).
 */
export const openPrintDisposalMinutesWindow = (spoilageRows = [], schoolTitle = 'Trường Mầm non Bán trú') => {
  if (typeof window === 'undefined') return;
  const win = window.open('', '_blank', 'width=980,height=760');
  if (!win) return;
  const esc = (s) =>
    String(s ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  const todayStr = new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
  const rowsHtml = spoilageRows
    .map(
      (tx, idx) => `
      <tr>
        <td style="text-align:center">${idx + 1}</td>
        <td>${esc(new Date(tx.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }))}</td>
        <td><strong>${esc(cleanFoodLabel(tx.ingredientName))}</strong><br/><small>Mã lô: ${esc(tx.batchNumber || '—')}</small></td>
        <td style="text-align:center"><strong>${Math.abs(Number(tx.quantity) || 0)} ${esc(formatUnitVi(tx.unit, tx.ingredientName))}</strong></td>
        <td>${esc(tx.storageLocation || '—')}</td>
        <td>${esc(tx.reason || '—')}</td>
        <td>${esc(tx.disposalMethod || 'Biến tính & xử lý vệ sinh môi trường')}</td>
        <td>Bếp: ${esc(tx.performedByName || '—')}${tx.witnessName ? `<br/>Chứng kiến: ${esc(tx.witnessName)}` : ''}</td>
      </tr>`
    )
    .join('');

  win.document.write(`<!doctype html>
  <html lang="vi">
    <head>
      <meta charset="utf-8" />
      <title>Biên bản Tiêu hủy Thực phẩm Kho Bán trú</title>
      <style>
        body { font-family: "Times New Roman", serif; padding: 24px 32px; color: #111; line-height: 1.45; }
        .hdr { display: flex; justify-content: space-between; text-align: center; margin-bottom: 16px; }
        h1 { font-size: 18px; text-align: center; text-transform: uppercase; margin: 10px 0 4px; }
        .sub { text-align: center; font-size: 13px; margin-bottom: 14px; font-style: italic; }
        table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 10px; }
        th, td { border: 1px solid #222; padding: 6px 8px; vertical-align: top; }
        th { background: #f3f4f6; text-align: center; }
        .sigs { display: grid; grid-template-columns: repeat(3, 1fr); text-align: center; margin-top: 28px; font-size: 13px; }
      </style>
    </head>
    <body>
      <div class="hdr">
        <div><strong>${esc(schoolTitle)}</strong><br/>BỘ PHẬN BẾP ĂN BÁN TRÚ</div>
        <div><strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong><br/>Độc lập - Tự do - Hạnh phúc</div>
      </div>
      <h1>SỔ / BIÊN BẢN KIỂM TRA &amp; TIÊU HỦY THỰC PHẨM QUÁ HẠN, HƯ HỎNG</h1>
      <div class="sub">Căn cứ Luật An toàn thực phẩm số 55/2010/QH12, Nghị định 115/2018/NĐ-CP &amp; Quyết định 1246/QĐ-BYT của Bộ Y tế · Ngày in: ${esc(todayStr)}</div>
      <table>
        <thead>
          <tr>
            <th>STT</th>
            <th>Thời gian hủy</th>
            <th>Tên thực phẩm &amp; Mã lô</th>
            <th>Khối lượng hủy</th>
            <th>Khu vực kho</th>
            <th>Nguyên nhân phải tiêu hủy</th>
            <th>Biện pháp xử lý / tiêu hủy</th>
            <th>Người thực hiện &amp; Chứng kiến</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="8" style="text-align:center">Chưa phát sinh lô thực phẩm nào phải tiêu hủy.</td></tr>'}
        </tbody>
      </table>
      <div class="sigs">
        <div><strong>PHỤ TRÁCH KHO / BẾP TRƯỞNG</strong><br/><em>(Ký, ghi rõ họ tên)</em></div>
        <div><strong>NHÂN VIÊN Y TẾ CHỨNG KIẾN</strong><br/><em>(Ký, ghi rõ họ tên)</em></div>
        <div><strong>XÁC NHẬN CỦA HIỆU TRƯỞNG</strong><br/><em>(Ký tên, đóng dấu)</em></div>
      </div>
      <script>window.onload = function(){ window.print(); };</script>
    </body>
  </html>`);
  win.document.close();
};

let activeModalLockCount = 0;
let savedBodyOverflow = '';
const activeModalStack = [];

/**
 * Hook cô lập tương tác bên trong Modal:
 * - Khóa cuộn `document.body` theo bộ đếm tham chiếu an toàn (hỗ trợ cả modal lồng nhau, VD mở nút `(i)` trên trình lập thực đơn)
 * - Quản lý ngăn xếp `activeModalStack` để phím `Esc` chỉ đóng đúng hộp thoại đang nằm trên cùng (không đóng nhầm hộp thoại cha phía dưới)
 * - Bẫy tiêu điểm bàn phím `Tab / Shift+Tab` trong hộp thoại đang mở trên cùng
 */
export function useModalIsolation(isOpen, onClose, disabledClose = false) {
  const onCloseRef = useRef(onClose);
  const disabledCloseRef = useRef(disabledClose);

  useEffect(() => {
    onCloseRef.current = onClose;
    disabledCloseRef.current = disabledClose;
  }, [onClose, disabledClose]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const modalToken = Symbol('modal-layer');
    activeModalStack.push(modalToken);

    if (activeModalLockCount === 0 && typeof document !== 'undefined') {
      savedBodyOverflow = document.body.style.overflow || '';
      document.body.style.overflow = 'hidden';
    }
    activeModalLockCount += 1;

    const handleKeyDown = (event) => {
      // Chỉ lớp modal mở sau cùng (trên đỉnh ngăn xếp) mới xử lý phím Escape & Tab
      const isTopmostModal = activeModalStack[activeModalStack.length - 1] === modalToken;
      if (!isTopmostModal) return;

      if (event.key === 'Escape' && !disabledCloseRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        onCloseRef.current?.();
        return;
      }

      if (event.key === 'Tab') {
        const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
        const activeDialog = dialogs.length ? dialogs[dialogs.length - 1] : null;
        if (!activeDialog) return;

        const focusables = activeDialog.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      const idx = activeModalStack.lastIndexOf(modalToken);
      if (idx !== -1) activeModalStack.splice(idx, 1);
      activeModalLockCount = Math.max(0, activeModalLockCount - 1);
      if (activeModalLockCount === 0 && typeof document !== 'undefined') {
        document.body.style.overflow = savedBodyOverflow;
      }
    };
  }, [isOpen]);
}

