/**
 * Tab Quản lý & Xuất Phiếu bàn giao Tài khoản, Mật khẩu & Hướng dẫn đăng nhập.
 * - Lọc chính xác theo khoảng Ngày cấp (`Từ ngày` -> `Đến ngày`) để chỉ lấy các tài khoản mới cấp,
 *   không bị trộn lẫn với các tài khoản cũ trước đó.
 * - Mỗi phiếu có đầy đủ: Cổng đăng nhập + Mã QR, Mã phân hiệu trường, Tên đăng nhập, Mật khẩu khởi tạo,
 *   và 3 bước hướng dẫn trực quan để nhân sự / phụ huynh nhìn vào làm theo ngay.
 * - Hỗ trợ In hàng loạt ra giấy A4 (nhiều phiếu/trang), Sao chép gửi Zalo/Email và Đánh dấu đã bàn giao.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import QrCodeImage from './QrCodeImage';
import StudentPagination from './StudentPagination';
import {
  getAccountHandoverSlips,
  markHandoverSlipsDelivered,
  reissueAccountHandoverPassword
} from '../api/systemUsers';
import { POSITION_LABELS, getWorkspaceSummaryForAccount } from '../utils/roleWorkspaceConfig';

const getLocalYmd = (dateObj = new Date()) => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const shiftDaysYmd = (baseYmd, deltaDays) => {
  const d = new Date(`${baseYmd}T12:00:00`);
  d.setDate(d.getDate() + deltaDays);
  return getLocalYmd(d);
};

const formatDateTimeVN = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false
  }).formatToParts(d);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('hour')}:${get('minute')} ${get('day')}/${get('month')}/${get('year')}`;
};

const ISSUE_TYPE_LABELS = {
  new_account: 'Cấp mới',
  password_reset: 'Cấp lại mật khẩu',
  auto_parent: 'Tự cấp từ hồ sơ HS'
};

const buildRecipientSubtitle = (item) => {
  if (item.role === 'parent') {
    if (item.linkedStudents?.length > 0) {
      const childrenText = item.linkedStudents
        .map((s) => `${s.fullName}${s.className ? ` (${s.className})` : ''}`)
        .join(', ');
      return `Phụ huynh bé: ${childrenText}`;
    }
    return 'Phụ huynh học sinh';
  }
  const posLabel = POSITION_LABELS[item.position] || getWorkspaceSummaryForAccount(item)?.badgeLabel || 'Nhân sự nhà trường';
  return `${posLabel}${item.employeeCode ? ` · Mã NV: ${item.employeeCode}` : ''}`;
};

const buildHandoverCopyText = (item, loginUrl) => {
  const roleDesc = buildRecipientSubtitle(item);
  const pwdLine = item.hasInitialPassword
    ? `• Mật khẩu khởi tạo: ${item.initialPassword}`
    : item.passwordChangedByUser
      ? '• Mật khẩu: (Đã được người dùng tự đổi bảo mật)'
      : '• Mật khẩu: (Liên hệ quản trị trường nếu cần cấp lại)';

  return [
    `PHIẾU BÀN GIAO TÀI KHOẢN KINDEXA — ${(item.schoolName || 'NHÀ TRƯỜNG').toUpperCase()}`,
    `--------------------------------------------`,
    `• Người nhận: ${item.fullName}`,
    `• Vai trò: ${roleDesc}`,
    ...(item.schoolCode ? [`• Mã trường / Phân hiệu: ${item.schoolCode}`] : []),
    `• Tên tài khoản: ${item.username}`,
    ...(item.email ? [`• Email đăng nhập: ${item.email}`] : []),
    pwdLine,
    `• Đường dẫn đăng nhập: ${loginUrl}`,
    `--------------------------------------------`,
    `HƯỚNG DẪN ĐĂNG NHẬP & SỬ DỤNG (3 BƯỚC):`,
    `1. Mở trình duyệt điện thoại/máy tính truy cập: ${loginUrl}`,
    `2. Nhập Tên tài khoản (${item.username})${item.email ? ` hoặc Email (${item.email})` : ''} và Mật khẩu khởi tạo ở trên${item.schoolCode ? ` (Mã trường ${item.schoolCode} nếu hệ thống yêu cầu)` : ''}.`,
    `3. Sau khi vào hệ thống, bấm vào tên tài khoản góc phải trên -> chọn "Hồ sơ cá nhân" -> "Đổi mật khẩu" để đặt mật khẩu riêng.`
  ].join('\n');
};

export default function AccountHandoverTab({
  isAdmin = false,
  focusAccountId = '',
  refreshTrigger = 0,
  onFeedback
}) {
  const todayYmd = useMemo(() => getLocalYmd(), []);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [activePreset, setActivePreset] = useState('all'); // 'today' | '3d' | '7d' | 'month' | 'all' | 'custom'
  const [accountType, setAccountType] = useState('all'); // 'all' | 'staff' | 'parent'
  const [deliveryStatus, setDeliveryStatus] = useState('all'); // 'all' | 'undelivered' | 'delivered'
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 12, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(false);

  const [selectedIds, setSelectedIds] = useState([]);
  const [revealedIds, setRevealedIds] = useState(() => (focusAccountId ? [focusAccountId] : []));
  const [copiedId, setCopiedId] = useState('');
  const [printTargetItems, setPrintTargetItems] = useState([]);

  // Modal cấp lại mật khẩu bàn giao
  const [reissueTarget, setReissueTarget] = useState(null);
  const [reissueCustomPassword, setReissueCustomPassword] = useState('');

  const loginUrl = `${window.location.origin}/login`;

  const applyPreset = (presetKey) => {
    setActivePreset(presetKey);
    setPage(1);
    if (presetKey === 'today') {
      setFromDate(todayYmd);
      setToDate(todayYmd);
    } else if (presetKey === '3d') {
      setFromDate(shiftDaysYmd(todayYmd, -2));
      setToDate(todayYmd);
    } else if (presetKey === '7d') {
      setFromDate(shiftDaysYmd(todayYmd, -6));
      setToDate(todayYmd);
    } else if (presetKey === 'month') {
      setFromDate(`${todayYmd.slice(0, 8)}01`);
      setToDate(todayYmd);
    } else if (presetKey === 'all') {
      setFromDate('');
      setToDate('');
    }
  };

  const loadSlips = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        page,
        limit: 12,
        accountType: isAdmin ? accountType : 'staff',
        deliveryStatus,
        ...(fromDate ? { fromDate } : {}),
        ...(toDate ? { toDate } : {}),
        ...(appliedSearch ? { search: appliedSearch } : {})
      };
      const res = await getAccountHandoverSlips(params);
      const list = res.data?.data || [];
      setItems(list);
      setPagination(res.data?.pagination || { page: 1, limit: 12, total: 0, totalPages: 0 });
      setSelectedIds((prev) => prev.filter((id) => list.some((it) => it._id === id)));
    } catch (err) {
      onFeedback?.('error', err.response?.data?.message || 'Không thể tải danh sách phiếu bàn giao tài khoản.');
    } finally {
      setLoading(false);
    }
  }, [page, isAdmin, accountType, deliveryStatus, fromDate, toDate, appliedSearch, onFeedback]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSlips();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSlips, refreshTrigger]);

  // Dọn class in ấn sau khi đóng hộp thoại in trình duyệt
  useEffect(() => {
    const handleAfterPrint = () => {
      document.body.classList.remove('printing-handover-slips');
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('printing-handover-slips');
    };
  }, []);

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllCurrentPage = () => {
    const pageIds = items.map((it) => it._id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...pageIds])]);
    }
  };

  const toggleRevealPassword = (id) => {
    setRevealedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCopySlip = async (item) => {
    try {
      await navigator.clipboard.writeText(buildHandoverCopyText(item, loginUrl));
      setCopiedId(item._id);
      window.setTimeout(() => setCopiedId((cur) => (cur === item._id ? '' : cur)), 2200);
    } catch {
      onFeedback?.('error', 'Trình duyệt chặn quyền sao chép tự động.');
    }
  };

  const handleCopyBatch = async () => {
    const targetList = selectedIds.length > 0 ? items.filter((it) => selectedIds.includes(it._id)) : items;
    if (!targetList.length) return;
    const text = targetList.map((it) => buildHandoverCopyText(it, loginUrl)).join('\n\n============================================\n\n');
    try {
      await navigator.clipboard.writeText(text);
      onFeedback?.('success', `Đã sao chép nội dung ${targetList.length} phiếu bàn giao để gửi Zalo / Email.`);
    } catch {
      onFeedback?.('error', 'Không thể sao chép hàng loạt trên trình duyệt này.');
    }
  };

  const triggerPrintSlips = (slipsToPrint) => {
    if (!slipsToPrint.length) return;
    setPrintTargetItems(slipsToPrint);
    document.body.classList.add('printing-handover-slips');
    window.setTimeout(() => {
      window.print();
    }, 120);
  };

  const handleMarkDelivered = async (ids, delivered = true) => {
    if (!ids.length || busyAction) return;
    setBusyAction(true);
    try {
      const res = await markHandoverSlipsDelivered(ids, delivered);
      onFeedback?.('success', res.data?.message || 'Đã cập nhật trạng thái bàn giao.');
      setSelectedIds([]);
      await loadSlips();
    } catch (err) {
      onFeedback?.('error', err.response?.data?.message || 'Không thể cập nhật trạng thái bàn giao.');
    } finally {
      setBusyAction(false);
    }
  };

  const generateReadableRandomPwd = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    let pass = 'Kd@';
    for (let i = 0; i < 6; i += 1) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setReissueCustomPassword(pass);
  };

  const handleConfirmReissuePassword = async (e) => {
    e.preventDefault();
    if (!reissueTarget || busyAction) return;
    setBusyAction(true);
    try {
      const res = await reissueAccountHandoverPassword(reissueTarget._id, reissueCustomPassword.trim());
      const newSlip = res.data?.data;
      setReissueTarget(null);
      setReissueCustomPassword('');
      if (newSlip?._id) {
        setRevealedIds((prev) => [...new Set([...prev, newSlip._id])]);
      }
      onFeedback?.('success', res.data?.message || 'Đã cấp mật khẩu bàn giao mới.');
      await loadSlips();
    } catch (err) {
      onFeedback?.('error', err.response?.data?.message || 'Không thể cấp mật khẩu bàn giao mới.');
    } finally {
      setBusyAction(false);
    }
  };

  const allPageSelected = items.length > 0 && items.every((it) => selectedIds.includes(it._id));
  const targetPrintCount = selectedIds.length > 0 ? selectedIds.length : items.length;

  return (
    <div>
      {/* PHẦN HIỂN THỊ TRÊN MÀN HÌNH */}
      <div className="handover-screen-view">
        {/* Khung Bộ lọc Ngày cấp chuẩn xác (Từ ngày -> Đến ngày) */}
        <section className="handover-filter-card handover-no-print" aria-label="Bộ lọc ngày cấp tài khoản">
          <div className="handover-date-bar">
            <div className="handover-date-inputs">
              <label className="handover-date-field">
                <span>Cấp từ ngày</span>
                <input
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setActivePreset('custom');
                    setPage(1);
                  }}
                />
              </label>

              <label className="handover-date-field">
                <span>Đến ngày</span>
                <input
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setActivePreset('custom');
                    setPage(1);
                  }}
                />
              </label>

              <div className="handover-presets" role="group" aria-label="Chọn nhanh khoảng ngày cấp">
                {[
                  { key: 'today', label: 'Hôm nay' },
                  { key: '3d', label: '3 ngày qua' },
                  { key: '7d', label: '7 ngày qua' },
                  { key: 'month', label: 'Tháng này' },
                  { key: 'all', label: 'Tất cả thời gian' }
                ].map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    className={`handover-preset-btn ${activePreset === p.key ? 'is-active' : ''}`}
                    onClick={() => applyPreset(p.key)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <button type="button" className="button button-secondary" onClick={() => void loadSlips()} disabled={loading}>
              <Icon name="refresh" size={15} />
              Làm mới
            </button>
          </div>

          <div className="handover-filter-row-2">
            <div className="handover-presets">
              {isAdmin && (
                <label className="handover-date-field" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexDirection: 'row' }}>
                  <span>Đối tượng:</span>
                  <select
                    value={accountType}
                    onChange={(e) => {
                      setAccountType(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="all">Tất cả (Nhân sự &amp; Phụ huynh)</option>
                    <option value="staff">Chỉ Tài khoản Nhân sự</option>
                    <option value="parent">Chỉ Tài khoản Phụ huynh</option>
                  </select>
                </label>
              )}

              <label className="handover-date-field" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', flexDirection: 'row' }}>
                <span>Trạng thái giao phiếu:</span>
                <select
                  value={deliveryStatus}
                  onChange={(e) => {
                    setDeliveryStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">Tất cả ({pagination.total})</option>
                  <option value="undelivered">Chưa bàn giao</option>
                  <option value="delivered">Đã bàn giao</option>
                </select>
              </label>
            </div>

            <form
              style={{ display: 'flex', gap: '8px', flex: '1 1 280px', maxWidth: '420px' }}
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedSearch(searchInput.trim());
                setPage(1);
              }}
            >
              <input
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  if (!e.target.value.trim() && appliedSearch) {
                    setAppliedSearch('');
                    setPage(1);
                  }
                }}
                placeholder="Tìm theo tên, @username, SĐT, mã NV..."
                style={{
                  flex: 1,
                  minHeight: '42px',
                  padding: '0 13px',
                  border: '1.5px solid #94a3b8',
                  borderRadius: '10px',
                  fontSize: '14px'
                }}
              />
              <button type="submit" className="button button-secondary">
                Tìm
              </button>
            </form>
          </div>
        </section>

        {/* Thanh Thao tác Hàng loạt (In nhiều phiếu A4, Sao chép gửi Zalo, Đánh dấu đã giao) */}
        {items.length > 0 && (
          <section className="handover-bulk-bar handover-no-print">
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', fontWeight: 800, color: '#0f172a', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={allPageSelected}
                onChange={toggleSelectAllCurrentPage}
              />
              <span>
                {selectedIds.length > 0
                  ? `Đã chọn ${selectedIds.length} phiếu bàn giao`
                  : `Chọn tất cả trang này (${items.length} phiếu · Tổng lọc: ${pagination.total})`}
              </span>
            </label>

            <div className="classroom-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={handleCopyBatch}
              >
                <Icon name="copy" size={15} />
                Sao chép {targetPrintCount} phiếu gửi Zalo
              </button>

              {selectedIds.length > 0 && (
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={busyAction}
                  onClick={() => handleMarkDelivered(selectedIds, true)}
                >
                  <Icon name="check" size={15} />
                  Đánh dấu đã bàn giao ({selectedIds.length})
                </button>
              )}

              <button
                type="button"
                className="button button-primary"
                onClick={() =>
                  triggerPrintSlips(
                    selectedIds.length > 0 ? items.filter((it) => selectedIds.includes(it._id)) : items
                  )
                }
              >
                In {targetPrintCount} Phiếu bàn giao (A4)
              </button>
            </div>
          </section>
        )}

        {loading ? (
          <div className="inline-loader">Đang tải danh sách phiếu bàn giao theo ngày cấp...</div>
        ) : items.length === 0 ? (
          <div className="content-card" style={{ textAlign: 'center', padding: '42px 24px' }}>
            <h3 style={{ margin: '0 0 8px', color: '#0f172a' }}>
              Không có tài khoản nào được cấp trong khoảng ngày đang chọn
            </h3>
            <p style={{ margin: '0 0 16px', color: '#475569', fontSize: '14px' }}>
              {activePreset === 'today'
                ? 'Hôm nay chưa có tài khoản mới nào được cấp hoặc cấp lại mật khẩu. Bạn có thể bấm "7 ngày qua" hoặc chọn khoảng ngày trước đó.'
                : 'Hãy điều chỉnh bộ lọc "Cấp từ ngày – Đến ngày" hoặc đối tượng tài khoản để tra cứu.'}
            </p>
            {activePreset === 'today' && (
              <button type="button" className="button button-secondary" onClick={() => applyPreset('7d')}>
                Xem các tài khoản cấp trong 7 ngày qua
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="handover-slips-grid">
              {items.map((item) => {
                const isSelected = selectedIds.includes(item._id);
                const isRevealed = revealedIds.includes(item._id);
                const isDelivered = Boolean(item.deliveredAt);
                const isHighlighted = focusAccountId && String(item._id) === String(focusAccountId);

                return (
                  <article
                    key={item._id}
                    className={`handover-slip-card ${isSelected || isHighlighted ? 'is-selected' : ''} ${
                      isDelivered ? 'is-delivered' : ''
                    }`}
                  >
                    <header className="handover-slip-top">
                      <div className="handover-slip-school">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(item._id)}
                          aria-label={`Chọn phiếu ${item.fullName}`}
                        />
                        <div>
                          <strong>PHIẾU BÀN GIAO TÀI KHOẢN — {item.schoolName}</strong>
                          <small>
                            Ngày cấp: {formatDateTimeVN(item.issuedAt)} ·{' '}
                            {ISSUE_TYPE_LABELS[item.issueType] || 'Cấp tài khoản'}
                          </small>
                        </div>
                      </div>

                      <span className={`handover-badge ${isDelivered ? 'delivered' : 'pending'}`}>
                        {isDelivered
                          ? `✓ Đã giao bởi ${item.deliveredByName || 'Nhà trường'} · ${formatDateTimeVN(item.deliveredAt)}`
                          : 'Chờ bàn giao'}
                      </span>
                    </header>

                    <div className="handover-person-box">
                      <h3>{item.fullName}</h3>
                      <div className="handover-person-sub">{buildRecipientSubtitle(item)}</div>
                      {(item.phone || item.email) && (
                        <div className="handover-person-extra">
                          {item.phone ? `SĐT: ${item.phone}` : ''}
                          {item.phone && item.email ? ' · ' : ''}
                          {item.email ? `Email: ${item.email}` : ''}
                        </div>
                      )}
                    </div>

                    {/* Khung thông tin đăng nhập + QR */}
                    <div className="handover-cred-panel">
                      <div className="handover-cred-rows">
                        <div className="handover-cred-row">
                          <span>Cổng đăng nhập:</span>
                          <strong>{loginUrl}</strong>
                        </div>
                        {item.schoolCode && (
                          <div className="handover-cred-row">
                            <span>Mã trường:</span>
                            <code className="handover-cred-code">{item.schoolCode}</code>
                          </div>
                        )}
                        <div className="handover-cred-row">
                          <span>Tên đăng nhập:</span>
                          <code className="handover-cred-code">{item.username}</code>
                        </div>
                        <div className="handover-cred-row">
                          <span>Mật khẩu khởi tạo:</span>
                          {item.hasInitialPassword ? (
                            <>
                              <code className="handover-cred-code is-pwd">
                                {isRevealed ? item.initialPassword : '••••••••'}
                              </code>
                              <button
                                type="button"
                                className="button button-secondary"
                                style={{ minHeight: '28px', padding: '0 9px', fontSize: '12px' }}
                                onClick={() => toggleRevealPassword(item._id)}
                              >
                                {isRevealed ? 'Ẩn' : 'Hiện'}
                              </button>
                            </>
                          ) : item.passwordChangedByUser ? (
                            <strong style={{ color: '#065f46', fontSize: '13px' }}>
                              Đã tự đổi mật khẩu riêng
                            </strong>
                          ) : (
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ minHeight: '30px', padding: '0 10px', fontSize: '12px' }}
                              onClick={() => {
                                setReissueTarget(item);
                                setReissueCustomPassword('');
                              }}
                            >
                              Cấp mật khẩu bàn giao mới
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="handover-qr-frame">
                        <QrCodeImage value={loginUrl} size={72} label="Mã QR cổng đăng nhập" />
                        <small>Quét mở cổng</small>
                      </div>
                    </div>

                    {/* Hướng dẫn 3 bước để người nhận nhìn vào làm theo ngay */}
                    <div className="handover-guide-steps">
                      <strong>Hướng dẫn đăng nhập lần đầu (làm theo 3 bước):</strong>
                      <ol>
                        <li>Quét mã QR góc phải hoặc mở trình duyệt vào đường dẫn đăng nhập ở trên.</li>
                        <li>
                          Nhập Tên tài khoản <b>{item.username}</b>
                          {item.email ? <> (hoặc Email <b>{item.email}</b>)</> : null} và Mật khẩu khởi tạo.
                        </li>
                        <li>
                          Vào mục <b>Hồ sơ cá nhân → Đổi mật khẩu</b> ngay sau lần đầu đăng nhập để bảo mật.
                        </li>
                      </ol>
                    </div>

                    <footer className="handover-slip-actions">
                      <div className="classroom-actions">
                        <button
                          type="button"
                          className="button button-primary"
                          onClick={() => handleCopySlip(item)}
                        >
                          <Icon name="copy" size={14} />
                          {copiedId === item._id ? 'Đã sao chép!' : 'Sao chép gửi Zalo'}
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => triggerPrintSlips([item])}
                        >
                          In phiếu
                        </button>
                      </div>

                      <div className="classroom-actions">
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => {
                            setReissueTarget(item);
                            setReissueCustomPassword('');
                          }}
                        >
                          Đặt lại MK
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={busyAction}
                          onClick={() => handleMarkDelivered([item._id], !isDelivered)}
                        >
                          {isDelivered ? 'Hoàn tác giao' : '✓ Đã giao'}
                        </button>
                      </div>
                    </footer>
                  </article>
                );
              })}
            </div>

            <div style={{ marginTop: '18px' }}>
              <StudentPagination
                total={pagination.total}
                page={pagination.page}
                pageSize={pagination.limit}
                onChange={setPage}
                itemLabel="phiếu bàn giao"
              />
            </div>
          </>
        )}
      </div>

      {/* BẢN IN A4 CHUYÊN DỤNG (CHỈ HIỂN THỊ KHI BẤM IN PHIẾU) */}
      <div className="handover-print-sheet" aria-hidden="true">
        {printTargetItems.map((item) => (
          <section key={`print-${item._id}`} className="handover-print-item">
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #cbd5e1', paddingBottom: '8px', marginBottom: '10px' }}>
              <div>
                <strong style={{ fontSize: '15px', textTransform: 'uppercase' }}>
                  PHIẾU BÀN GIAO TÀI KHOẢN &amp; HƯỚNG DẪN ĐĂNG NHẬP — {item.schoolName}
                </strong>
                <div style={{ fontSize: '12.5px', color: '#334155', marginTop: '2px' }}>
                  Ngày cấp: {formatDateTimeVN(item.issuedAt)} · Người nhận: <strong>{item.fullName}</strong> ({buildRecipientSubtitle(item)})
                </div>
              </div>
              {item.schoolCode && (
                <div style={{ fontSize: '13px', fontWeight: 800 }}>Mã trường: {item.schoolCode}</div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', marginBottom: '10px' }}>
              <div style={{ display: 'grid', gap: '5px', fontSize: '13.5px' }}>
                <div>• Đường dẫn đăng nhập: <strong>{loginUrl}</strong></div>
                {item.schoolCode && <div>• Mã trường / Phân hiệu: <strong>{item.schoolCode}</strong></div>}
                <div>• Tên tài khoản: <strong>{item.username}</strong></div>
                {item.email && <div>• Email đăng nhập: <strong>{item.email}</strong></div>}
                <div>
                  • Mật khẩu khởi tạo:{' '}
                  <strong>
                    {item.hasInitialPassword
                      ? item.initialPassword
                      : item.passwordChangedByUser
                        ? '(Người dùng đã tự đổi mật khẩu riêng)'
                        : '(Liên hệ quản trị trường cấp mới)'}
                  </strong>
                </div>
              </div>
              <div style={{ textAlign: 'center', border: '1px solid #DFD3B6', borderRadius: '8px', padding: '6px' }}>
                <QrCodeImage value={loginUrl} size={68} label="QR đăng nhập" />
                <div style={{ fontSize: '10px', marginTop: '2px' }}>Quét mã đăng nhập</div>
              </div>
            </div>

            <div style={{ fontSize: '12.5px', background: '#FAF3DF', border: '1px solid #DFD3B6', borderRadius: '8px', padding: '8px 12px' }}>
              <strong>Hướng dẫn 3 bước thực hiện dành cho người nhận:</strong>
              <ol style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                <li>Quét mã QR bên trên bằng điện thoại hoặc truy cập đường dẫn <strong>{loginUrl}</strong>.</li>
                <li>Nhập Tên tài khoản (hoặc Email đăng nhập) và Mật khẩu khởi tạo được in trên phiếu này.</li>
                <li>Sau khi đăng nhập thành công, vào mục <strong>Hồ sơ cá nhân → Đổi mật khẩu</strong> để đặt mật khẩu riêng bảo mật.</li>
              </ol>
            </div>
          </section>
        ))}
      </div>

      {/* Modal Cấp mới / Đặt lại mật khẩu bàn giao */}
      {reissueTarget &&
        createPortal(
          <div className="modal-backdrop">
            <form
              className="content-card student-form"
              style={{ width: 'min(520px, 100%)' }}
              onSubmit={handleConfirmReissuePassword}
            >
              <div className="card-heading" style={{ padding: '0 0 12px' }}>
                <div>
                  <p className="card-kicker">CẤP LẠI THÔNG TIN ĐĂNG NHẬP</p>
                  <h2>Xuất mật khẩu bàn giao mới</h2>
                </div>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setReissueTarget(null)}
                  aria-label="Đóng"
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <p style={{ margin: '0 0 14px', fontSize: '14px', color: '#334155' }}>
                Tài khoản: <strong>{reissueTarget.fullName}</strong> (<code>@{reissueTarget.username}</code>)
              </p>

              <div className="form-grid">
                <label className="full-width">
                  <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span>
                      {reissueTarget.role === 'parent'
                        ? 'Mật khẩu mới (để trống tự đặt mặc định 12345678)'
                        : 'Mật khẩu bàn giao mới (để trống hệ thống tự sinh mạnh)'}
                    </span>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {reissueTarget.role === 'parent' && (
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ minHeight: '28px', padding: '0 10px', fontSize: '12px' }}
                          onClick={() => setReissueCustomPassword('12345678')}
                        >
                          Đặt 12345678
                        </button>
                      )}
                      <button
                        type="button"
                        className="button button-secondary"
                        style={{ minHeight: '28px', padding: '0 10px', fontSize: '12px' }}
                        onClick={generateReadableRandomPwd}
                      >
                        Tạo mật khẩu ngẫu nhiên
                      </button>
                    </div>
                  </span>
                  <input
                    type="text"
                    minLength={reissueTarget.role === 'parent' ? 6 : 8}
                    maxLength={72}
                    value={reissueCustomPassword}
                    onChange={(e) => setReissueCustomPassword(e.target.value)}
                    placeholder={
                      reissueTarget.role === 'parent'
                        ? 'Để trống đặt về mặc định 12345678 hoặc nhập từ 6 ký tự'
                        : 'Để trống tự tạo dạng Kd@xxxxxx hoặc nhập >= 8 ký tự'
                    }
                  />
                </label>
              </div>

              <div className="form-actions">
                <button type="button" className="button button-secondary" onClick={() => setReissueTarget(null)}>
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={busyAction}>
                  {busyAction ? 'Đang cấp...' : 'Xác nhận & Tạo phiếu bàn giao'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}
