/**
 * @fileoverview Thành phần Quản lý Thiết bị Bếp, Nhật ký Vệ sinh / Bảo dưỡng & Đề xuất Mua sắm Bếp.
 *
 * Nghiệp vụ cốt lõi (QĐ 1246/QĐ-BYT & Luật ATTP):
 * - Quản lý các thiết bị bắt buộc trong bếp bán trú mầm non: Tủ lưu mẫu chuyên dụng (2–8°C),
 *   Tủ đông/mát thực phẩm, Tủ sấy tiệt trùng khay bát, Máy lọc nước uống, Bếp/Tủ hấp công nghiệp.
 * - Ghi nhận nhật ký vệ sinh / khử trùng / bảo dưỡng định kỳ cho từng thiết bị.
 * - Cho phép Bếp trưởng lập & theo dõi Phiếu Đề xuất Mua sắm / Sửa chữa Bếp trực tiếp (hoạt động độc lập
 *   ngay cả khi trường chưa mua gói mở rộng Cơ sở vật chất `/assets`).
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import CurrencyInput from './ui/CurrencyInput';
import DatePickerInput from './ui/DatePickerInput';
import { formatVietnamDate } from '../utils/dateHelpers';
import {
  approveKitchenRequest,
  createEquipment,
  createKitchenRequest,
  deleteEquipment,
  logEquipmentMaintenance,
  updateEquipment
} from '../api/nutrition';
import { confirmAction } from '../utils/confirmDialog';

const CATEGORY_OPTIONS = [
  { value: 'cooling_freezer', label: 'Tủ lưu mẫu 2–8°C / Tủ đông – mát' },
  { value: 'sanitization', label: 'Tủ sấy tiệt trùng khay bát' },
  { value: 'cooking', label: 'Bếp nấu / Tủ hấp công nghiệp' },
  { value: 'water_filter', label: 'Hệ thống lọc nước uống' },
  { value: 'processing', label: 'Máy sơ chế / Xay cắt thực phẩm' },
  { value: 'storage', label: 'Kệ inox / Tủ kho thực phẩm khô' },
  { value: 'other', label: 'Dụng cụ bếp khác' }
];

const CONDITION_META = {
  good: { label: 'Hoạt động tốt', bg: '#ECFDF5', color: '#065F46', border: '#A7F3D0' },
  maintenance_needed: { label: 'Cần bảo dưỡng', bg: '#FFFBEB', color: '#92400E', border: '#FDE68A' },
  repairing: { label: 'Đang sửa chữa', bg: '#EFF6FF', color: '#1E40AF', border: '#BFDBFE' },
  broken: { label: 'Hỏng / Ngừng dùng', bg: '#FEF2F2', color: '#991B1B', border: '#FECACA' }
};

const REQUEST_TYPE_OPTIONS = [
  { value: 'equipment_new', label: 'Mua sắm thiết bị / dụng cụ bếp mới' },
  { value: 'equipment_repair', label: 'Sửa chữa / bảo dưỡng thiết bị bếp' },
  { value: 'ingredient_purchase', label: 'Mua bổ sung gia vị / vật tư tiêu hao bếp' },
  { value: 'other', label: 'Đề xuất vận hành bếp khác' }
];

const CATEGORY_LABEL_MAP = Object.fromEntries(CATEGORY_OPTIONS.map((c) => [c.value, c.label]));
const REQUEST_TYPE_LABEL_MAP = Object.fromEntries(REQUEST_TYPE_OPTIONS.map((t) => [t.value, t.label]));

const formatDateVN = (val) => formatVietnamDate(val, 'Chưa ghi nhận');

const toDateInput = (val) => {
  if (!val) return '';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

const createEmptyEquipmentForm = (existingCount = 0) => ({
  name: '',
  code: `TB-BEP-${String(existingCount + 1).padStart(2, '0')}`,
  category: 'cooling_freezer',
  condition: 'good',
  location: 'Khu bếp chính',
  manufacturer: '',
  nextMaintenanceDate: '',
  notes: ''
});

const createEmptyRequestForm = () => ({
  requestCode: `DX-BEP-${Date.now().toString().slice(-6)}`,
  requestType: 'equipment_new',
  priority: 'medium',
  title: '',
  neededByDate: '',
  items: [{ name: '', quantity: 1, unit: 'cái', estimatedCost: 0 }]
});

export default function KitchenEquipmentPanel({
  equipments = [],
  requests = [],
  canManage = true,
  canApproveRequest = false,
  onChanged
}) {
  const [subTab, setSubTab] = useState('equipment'); // 'equipment' | 'requests'
  const [conditionFilter, setConditionFilter] = useState('all');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Modals
  const [showEqModal, setShowEqModal] = useState(false);
  const [editingEq, setEditingEq] = useState(null);
  const [eqForm, setEqForm] = useState(() => createEmptyEquipmentForm(equipments.length));

  const [maintTarget, setMaintTarget] = useState(null);
  const [maintForm, setMaintForm] = useState({
    description: 'Vệ sinh khử trùng & kiểm tra vận hành định kỳ',
    newCondition: 'good',
    cost: 0,
    technician: '',
    markSanitizedToday: true,
    nextMaintenanceDate: ''
  });

  const [showReqModal, setShowReqModal] = useState(false);
  const [reqForm, setReqForm] = useState(createEmptyRequestForm);

  const stats = useMemo(() => {
    const good = equipments.filter((e) => e.condition === 'good').length;
    const attention = equipments.filter((e) => e.condition !== 'good').length;
    const pendingReq = requests.filter((r) => r.status === 'pending').length;
    return { totalEq: equipments.length, good, attention, totalReq: requests.length, pendingReq };
  }, [equipments, requests]);

  const filteredEquipments = useMemo(() => {
    if (conditionFilter === 'all') return equipments;
    if (conditionFilter === 'attention') return equipments.filter((e) => e.condition !== 'good');
    return equipments.filter((e) => e.condition === conditionFilter);
  }, [equipments, conditionFilter]);

  const openCreateEq = () => {
    setEditingEq(null);
    setEqForm(createEmptyEquipmentForm(equipments.length));
    setFeedback({ type: '', text: '' });
    setShowEqModal(true);
  };

  const openEditEq = (eq) => {
    setEditingEq(eq);
    setEqForm({
      name: eq.name || '',
      code: eq.code || '',
      category: eq.category || 'other',
      condition: eq.condition || 'good',
      location: eq.location || 'Khu bếp chính',
      manufacturer: eq.manufacturer || '',
      nextMaintenanceDate: toDateInput(eq.nextMaintenanceDate),
      notes: eq.notes || ''
    });
    setFeedback({ type: '', text: '' });
    setShowEqModal(true);
  };

  const handleSaveEquipment = async (e) => {
    e.preventDefault();
    if (saving) return;
    const cleanName = eqForm.name.trim();
    const cleanCode = eqForm.code.trim().toUpperCase();
    if (!cleanName || !cleanCode) {
      setFeedback({ type: 'error', text: 'Vui lòng nhập Tên thiết bị và Mã thiết bị bếp.' });
      return;
    }

    const ok = await confirmAction(
      editingEq
        ? `Xác nhận cập nhật thiết bị bếp "${cleanName}" (${cleanCode})?`
        : `Xác nhận thêm thiết bị "${cleanName}" (${cleanCode}) vào danh mục Thiết bị Bếp?`
    );
    if (!ok) return;

    setSaving(true);
    try {
      const payload = {
        name: cleanName,
        code: cleanCode,
        category: eqForm.category,
        condition: eqForm.condition,
        location: eqForm.location.trim() || 'Khu bếp chính',
        manufacturer: eqForm.manufacturer.trim(),
        nextMaintenanceDate: eqForm.nextMaintenanceDate || undefined,
        notes: eqForm.notes.trim()
      };
      if (editingEq) {
        await updateEquipment(editingEq._id, payload);
        setFeedback({ type: 'success', text: `Đã cập nhật thiết bị "${cleanName}".` });
      } else {
        await createEquipment(payload);
        setFeedback({ type: 'success', text: `Đã thêm thiết bị "${cleanName}" vào bếp.` });
      }
      setShowEqModal(false);
      if (typeof onChanged === 'function') await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Không thể lưu thiết bị bếp. Vui lòng thử lại.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEquipment = async (eq) => {
    if (saving) return;
    const ok = await confirmAction(
      `Xác nhận XÓA thiết bị "${eq.name}" (${eq.code}) khỏi danh mục Thiết bị Bếp?`
    );
    if (!ok) return;

    setSaving(true);
    try {
      await deleteEquipment(eq._id);
      setFeedback({ type: 'success', text: `Đã xóa thiết bị "${eq.name}".` });
      if (typeof onChanged === 'function') await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Không thể xóa thiết bị bếp.'
      });
    } finally {
      setSaving(false);
    }
  };

  const openMaintenanceModal = (eq) => {
    setMaintTarget(eq);
    setMaintForm({
      description: 'Vệ sinh khử trùng & kiểm tra nhiệt độ / vận hành định kỳ',
      newCondition: eq.condition === 'broken' ? 'repairing' : 'good',
      cost: 0,
      technician: '',
      markSanitizedToday: true,
      nextMaintenanceDate: toDateInput(eq.nextMaintenanceDate)
    });
  };

  const handleSaveMaintenance = async (e) => {
    e.preventDefault();
    if (saving || !maintTarget) return;
    const ok = await confirmAction(
      `Xác nhận lưu nhật ký vệ sinh / bảo dưỡng cho thiết bị "${maintTarget.name}"?`
    );
    if (!ok) return;

    setSaving(true);
    try {
      await logEquipmentMaintenance(maintTarget._id, maintForm);
      setFeedback({ type: 'success', text: `Đã ghi sổ vệ sinh / bảo dưỡng thiết bị "${maintTarget.name}".` });
      setMaintTarget(null);
      if (typeof onChanged === 'function') await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Không thể lưu nhật ký bảo dưỡng thiết bị.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRequest = async (e) => {
    e.preventDefault();
    if (saving) return;
    const validItems = reqForm.items
      .map((it) => ({
        name: String(it.name || '').trim(),
        quantity: Math.max(1, Number(it.quantity) || 1),
        unit: String(it.unit || 'cái').trim() || 'cái',
        estimatedCost: Math.max(0, Number(it.estimatedCost) || 0)
      }))
      .filter((it) => it.name);

    if (!reqForm.title.trim() || validItems.length === 0) {
      setFeedback({ type: 'error', text: 'Vui lòng nhập tiêu đề đề xuất và ít nhất 1 hạng mục cần mua/sửa.' });
      return;
    }

    const totalCost = validItems.reduce((sum, it) => sum + it.estimatedCost, 0);
    const ok = await confirmAction(
      `Xác nhận gửi Phiếu Đề xuất Bếp "${reqForm.title.trim()}" (${validItems.length} hạng mục · Dự toán ${totalCost.toLocaleString('vi-VN')} đ) lên Ban Giám hiệu / Kế toán?`
    );
    if (!ok) return;

    setSaving(true);
    try {
      await createKitchenRequest({
        requestCode: reqForm.requestCode,
        requestType: reqForm.requestType,
        priority: reqForm.priority,
        title: reqForm.title.trim(),
        neededByDate: reqForm.neededByDate || undefined,
        items: validItems
      });
      setFeedback({ type: 'success', text: 'Đã gửi phiếu đề xuất mua sắm / sửa chữa bếp thành công.' });
      setShowReqModal(false);
      setReqForm(createEmptyRequestForm());
      if (typeof onChanged === 'function') await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Không thể gửi phiếu đề xuất bếp.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReviewRequest = async (reqItem, decision) => {
    if (saving) return;
    const isApprove = decision === 'approved';
    const ok = await confirmAction(
      isApprove
        ? `Xác nhận PHÊ DUYỆT phiếu đề xuất bếp "${reqItem.title}" (${Number(reqItem.totalEstimatedCost || 0).toLocaleString('vi-VN')} đ)?`
        : `Xác nhận TỪ CHỐI phiếu đề xuất bếp "${reqItem.title}"?`
    );
    if (!ok) return;

    setSaving(true);
    try {
      await approveKitchenRequest(reqItem._id, {
        status: decision,
        approvalNotes: isApprove ? 'Đã duyệt thực hiện theo đề xuất Bếp' : 'Chưa phê duyệt đợt này'
      });
      setFeedback({
        type: 'success',
        text: isApprove ? `Đã duyệt phiếu "${reqItem.title}".` : `Đã từ chối phiếu "${reqItem.title}".`
      });
      if (typeof onChanged === 'function') await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Không thể xử lý phê duyệt phiếu đề xuất.'
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="content-card chef-team-card">
      <div className="chef-section-heading">
        <div>
          <p className="card-kicker">THIẾT BỊ BẾP, VỆ SINH KHỬ TRÙNG &amp; ĐỀ XUẤT MUA SẮM</p>
          <h2>Quản lý Thiết bị Bếp &amp; Phiếu Đề xuất ({stats.totalEq} thiết bị · {stats.pendingReq} đề xuất chờ duyệt)</h2>
          <p style={{ margin: '4px 0 0', fontSize: 14, color: '#334155' }}>
            Theo dõi tình trạng Tủ lưu mẫu 2–8°C, Tủ đông, Tủ sấy khay bát, ghi nhật ký vệ sinh định kỳ và gửi đề xuất mua sắm / sửa chữa trực tiếp lên Ban Giám hiệu.
          </p>
        </div>
        {canManage && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="button button-secondary" onClick={() => { setReqForm(createEmptyRequestForm()); setShowReqModal(true); }}>
              <Icon name="plus" size={15} />
              <span>Gửi đề xuất mua / sửa</span>
            </button>
            <button type="button" className="button button-primary" onClick={openCreateEq}>
              <Icon name="plus" size={15} />
              <span>Thêm thiết bị bếp</span>
            </button>
          </div>
        )}
      </div>

      {feedback.text && (
        <div
          className={feedback.type === 'error' ? 'form-error' : 'timekeeping-notice success'}
          role={feedback.type === 'error' ? 'alert' : 'status'}
        >
          {feedback.text}
        </div>
      )}

      <div className="chef-team-toolbar">
        <div className="chef-team-pills">
          <button
            type="button"
            className={`chef-pill-btn ${subTab === 'equipment' ? 'is-active' : ''}`}
            onClick={() => setSubTab('equipment')}
          >
            Thiết bị &amp; Tủ lưu mẫu ({stats.totalEq})
          </button>
          <button
            type="button"
            className={`chef-pill-btn ${subTab === 'requests' ? 'is-active' : ''}`}
            onClick={() => setSubTab('requests')}
          >
            Phiếu đề xuất mua sắm / sửa chữa ({stats.totalReq})
          </button>
        </div>

        {subTab === 'equipment' && (
          <div className="chef-team-pills">
            {[
              ['all', `Tất cả (${stats.totalEq})`],
              ['good', `Tốt (${stats.good})`],
              ['attention', `Cần bảo trì / Hỏng (${stats.attention})`]
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`chef-pill-btn ${conditionFilter === key ? 'is-active' : ''}`}
                onClick={() => setConditionFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {subTab === 'equipment' && (
        filteredEquipments.length === 0 ? (
          <div className="chef-team-empty">
            <strong>Chưa có thiết bị bếp nào trong danh mục</strong>
            <p>
              Hãy bấm &ldquo;Thêm thiết bị bếp&rdquo; để khai báo Tủ lưu mẫu thức ăn 2–8°C, Tủ đông thực phẩm, Tủ sấy tiệt trùng khay bát và ghi sổ vệ sinh định kỳ theo chuẩn VSATTP.
            </p>
          </div>
        ) : (
          <div className="chef-team-grid">
            {filteredEquipments.map((eq) => {
              const cond = CONDITION_META[eq.condition] || CONDITION_META.good;
              const lastLog = Array.isArray(eq.maintenanceLogs) && eq.maintenanceLogs.length > 0
                ? eq.maintenanceLogs[eq.maintenanceLogs.length - 1]
                : null;
              return (
                <article key={eq._id} className="chef-member-card">
                  <div className="chef-member-head">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong className="chef-member-name">{eq.name}</strong>
                        <span className="chef-code-chip">{eq.code}</span>
                      </div>
                      <p className="chef-member-role">
                        {CATEGORY_LABEL_MAP[eq.category] || eq.category} · {eq.location || 'Khu bếp chính'}
                      </p>
                    </div>
                    <span
                      className="chef-status-badge"
                      style={{ background: cond.bg, color: cond.color, borderColor: cond.border }}
                    >
                      {cond.label}
                    </span>
                  </div>

                  <div className="chef-member-meta">
                    <div>
                      <span>Vệ sinh / khử trùng gần nhất:</span>
                      <strong>{formatDateVN(eq.lastSanitizedDate || lastLog?.maintenanceDate)}</strong>
                    </div>
                    <div>
                      <span>Lịch bảo dưỡng tiếp theo:</span>
                      <strong>{formatDateVN(eq.nextMaintenanceDate)}</strong>
                    </div>
                    <div>
                      <span>Số lần ghi sổ bảo trì:</span>
                      <strong>{eq.maintenanceLogs?.length || 0} lần</strong>
                    </div>
                  </div>

                  {lastLog && (
                    <p className="chef-member-note">
                      Gần nhất ({formatDateVN(lastLog.maintenanceDate)}): {lastLog.description}
                      {lastLog.previousNextMaintenanceDate &&
                        lastLog.nextMaintenanceDate &&
                        formatDateVN(lastLog.previousNextMaintenanceDate) !== formatDateVN(lastLog.nextMaintenanceDate) && (
                          <> · Dời lịch bảo dưỡng {formatDateVN(lastLog.previousNextMaintenanceDate)} → {formatDateVN(lastLog.nextMaintenanceDate)}</>
                        )}
                    </p>
                  )}

                  {canManage && (
                    <div className="chef-member-actions">
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => openMaintenanceModal(eq)}
                        disabled={saving}
                      >
                        Ghi vệ sinh / bảo trì
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => openEditEq(eq)}
                        disabled={saving}
                      >
                        Sửa
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => handleDeleteEquipment(eq)}
                        disabled={saving}
                      >
                        Xóa
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )
      )}

      {subTab === 'requests' && (
        requests.length === 0 ? (
          <div className="chef-team-empty">
            <strong>Chưa có phiếu đề xuất mua sắm / sửa chữa nào từ nhà bếp</strong>
            <p>Khi cần mua thêm khay chia ăn, hộp lưu mẫu tiệt trùng hoặc gọi thợ bảo dưỡng tủ đông, hãy bấm &ldquo;Gửi đề xuất mua / sửa&rdquo; ở góc trên.</p>
          </div>
        ) : (
          <div className="chef-ingredient-table-wrap">
            <table className="chef-ingredient-table">
              <thead>
                <tr>
                  <th>Mã &amp; Nội dung đề xuất</th>
                  <th>Loại đề xuất</th>
                  <th>Chi tiết hạng mục</th>
                  <th>Tổng dự toán</th>
                  <th>Trạng thái</th>
                  {canApproveRequest && <th>Phê duyệt</th>}
                </tr>
              </thead>
              <tbody>
                {requests.map((req) => (
                  <tr key={req._id}>
                    <td>
                      <strong>{req.title}</strong>
                      <div style={{ fontSize: 12.5, color: '#475569' }}>
                        {req.requestCode} · Người lập: {req.requestedByName || 'Bếp'}
                      </div>
                    </td>
                    <td>{REQUEST_TYPE_LABEL_MAP[req.requestType] || req.requestType}</td>
                    <td>
                      {(req.items || []).map((i) => `${i.name} (${i.quantity} ${i.unit || 'cái'})`).join(', ') || '—'}
                    </td>
                    <td>
                      <strong>{Number(req.totalEstimatedCost || 0).toLocaleString('vi-VN')} đ</strong>
                    </td>
                    <td>
                      <span
                        className="chef-status-badge"
                        style={
                          req.status === 'approved'
                            ? { background: '#ECFDF5', color: '#065F46', borderColor: '#A7F3D0' }
                            : req.status === 'rejected'
                              ? { background: '#FEF2F2', color: '#991B1B', borderColor: '#FECACA' }
                              : { background: '#FFFBEB', color: '#92400E', borderColor: '#FDE68A' }
                        }
                      >
                        {req.status === 'approved' ? 'Đã duyệt' : req.status === 'rejected' ? 'Từ chối' : 'Chờ BGH duyệt'}
                      </span>
                    </td>
                    {canApproveRequest && (
                      <td>
                        {req.status === 'pending' ? (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="button button-primary"
                              disabled={saving}
                              onClick={() => handleReviewRequest(req, 'approved')}
                            >
                              Duyệt
                            </button>
                            <button
                              type="button"
                              className="button button-secondary"
                              disabled={saving}
                              onClick={() => handleReviewRequest(req, 'rejected')}
                            >
                              Từ chối
                            </button>
                          </div>
                        ) : (
                          <small>{req.approvalNotes || 'Đã xử lý'}</small>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {/* Modal Thêm / Sửa Thiết bị Bếp */}
      {showEqModal &&
        createPortal(
          <div
            className="modal-backdrop account-modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !saving) setShowEqModal(false);
            }}
          >
            <div className="account-modal-card" role="dialog" aria-modal="true" style={{ maxWidth: 640 }}>
              <div className="account-modal-header">
                <div>
                  <p className="card-kicker">DANH MỤC THIẾT BỊ BẾP BÁN TRÚ</p>
                  <h2>{editingEq ? `Cập nhật thiết bị: ${editingEq.name}` : 'Thêm Thiết bị Bếp mới'}</h2>
                </div>
                <button type="button" className="modal-close-btn" onClick={() => setShowEqModal(false)} aria-label="Đóng">
                  <Icon name="close" size={20} />
                </button>
              </div>
              <form onSubmit={handleSaveEquipment} style={{ padding: '18px 22px', display: 'grid', gap: 14 }}>
                <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                  <label>
                    <span className="field-label-inline">Tên thiết bị bếp *</span>
                    <input
                      required
                      value={eqForm.name}
                      onChange={(e) => setEqForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="VD: Tủ lưu mẫu chuyên dụng 01 (2–8°C)"
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Mã thiết bị *</span>
                    <input
                      required
                      value={eqForm.code}
                      onChange={(e) => setEqForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                      placeholder="VD: TB-BEP-01"
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Nhóm thiết bị</span>
                    <select
                      value={eqForm.category}
                      onChange={(e) => setEqForm((p) => ({ ...p, category: e.target.value }))}
                    >
                      {CATEGORY_OPTIONS.map((c) => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="field-label-inline">Tình trạng hiện tại</span>
                    <select
                      value={eqForm.condition}
                      onChange={(e) => setEqForm((p) => ({ ...p, condition: e.target.value }))}
                    >
                      {Object.entries(CONDITION_META).map(([k, m]) => (
                        <option key={k} value={k}>{m.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="field-label-inline">Vị trí đặt thiết bị</span>
                    <input
                      value={eqForm.location}
                      onChange={(e) => setEqForm((p) => ({ ...p, location: e.target.value }))}
                      placeholder="VD: Khu chia suất / Khu kho mát"
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Lịch bảo dưỡng kế tiếp</span>
                    <DatePickerInput
                      value={eqForm.nextMaintenanceDate}
                      onChange={(e) => setEqForm((p) => ({ ...p, nextMaintenanceDate: e.target.value }))}
                    />
                  </label>
                </div>
                <label>
                  <span className="field-label-inline">Ghi chú kỹ thuật / thông số</span>
                  <input
                    value={eqForm.notes}
                    onChange={(e) => setEqForm((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="VD: Duy trì nhiệt độ ổn định 4°C, xả tuyết cuối tuần..."
                  />
                </label>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <button type="button" className="button button-secondary" onClick={() => setShowEqModal(false)} disabled={saving}>
                    Hủy
                  </button>
                  <button type="submit" className="button button-primary" disabled={saving}>
                    {saving ? 'Đang lưu...' : editingEq ? 'Lưu cập nhật' : 'Thêm thiết bị'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Modal Ghi nhật ký Vệ sinh / Bảo dưỡng */}
      {maintTarget &&
        createPortal(
          <div
            className="modal-backdrop account-modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !saving) setMaintTarget(null);
            }}
          >
            <div className="account-modal-card" role="dialog" aria-modal="true" style={{ maxWidth: 560 }}>
              <div className="account-modal-header">
                <div>
                  <p className="card-kicker">SỔ VỆ SINH &amp; BẢO DƯỠNG THIẾT BỊ BẾP</p>
                  <h2>{maintTarget.name} ({maintTarget.code})</h2>
                </div>
                <button type="button" className="modal-close-btn" onClick={() => setMaintTarget(null)} aria-label="Đóng">
                  <Icon name="close" size={20} />
                </button>
              </div>
              <form onSubmit={handleSaveMaintenance} style={{ padding: '18px 22px', display: 'grid', gap: 14 }}>
                <label>
                  <span className="field-label-inline">Nội dung vệ sinh / khử trùng / sửa chữa *</span>
                  <textarea
                    rows={3}
                    required
                    value={maintForm.description}
                    onChange={(e) => setMaintForm((p) => ({ ...p, description: e.target.value }))}
                  />
                </label>
                <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <label>
                    <span className="field-label-inline">Tình trạng sau kiểm tra</span>
                    <select
                      value={maintForm.newCondition}
                      onChange={(e) => setMaintForm((p) => ({ ...p, newCondition: e.target.value }))}
                    >
                      {Object.entries(CONDITION_META).map(([k, m]) => (
                        <option key={k} value={k}>{m.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="field-label-inline">Chi phí phát sinh (VNĐ)</span>
                    <input
                      type="number"
                      min="0"
                      value={maintForm.cost}
                      onChange={(e) => setMaintForm((p) => ({ ...p, cost: Number(e.target.value) }))}
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Người thực hiện</span>
                    <input
                      value={maintForm.technician}
                      onChange={(e) => setMaintForm((p) => ({ ...p, technician: e.target.value }))}
                      placeholder="VD: Tổ Bếp / Kỹ thuật viên"
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Hẹn lịch bảo dưỡng tiếp</span>
                    <DatePickerInput
                      value={maintForm.nextMaintenanceDate}
                      onChange={(e) => setMaintForm((p) => ({ ...p, nextMaintenanceDate: e.target.value }))}
                    />
                  </label>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={maintForm.markSanitizedToday}
                    onChange={(e) => setMaintForm((p) => ({ ...p, markSanitizedToday: e.target.checked }))}
                  />
                  Cập nhật ngày vệ sinh khử trùng gần nhất là hôm nay
                </label>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <button type="button" className="button button-secondary" onClick={() => setMaintTarget(null)} disabled={saving}>
                    Hủy
                  </button>
                  <button type="submit" className="button button-primary" disabled={saving}>
                    {saving ? 'Đang lưu...' : 'Lưu nhật ký'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Modal Gửi Phiếu Đề xuất Mua sắm / Sửa chữa Bếp */}
      {showReqModal &&
        createPortal(
          <div
            className="modal-backdrop account-modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !saving) setShowReqModal(false);
            }}
          >
            <div className="account-modal-card" role="dialog" aria-modal="true" style={{ maxWidth: 660 }}>
              <div className="account-modal-header">
                <div>
                  <p className="card-kicker">PHIẾU ĐỀ XUẤT NHÀ BẾP</p>
                  <h2>Đề xuất Mua sắm / Sửa chữa Thiết bị &amp; Dụng cụ Bếp</h2>
                </div>
                <button type="button" className="modal-close-btn" onClick={() => setShowReqModal(false)} aria-label="Đóng">
                  <Icon name="close" size={20} />
                </button>
              </div>
              <form onSubmit={handleCreateRequest} style={{ padding: '18px 22px', display: 'grid', gap: 14 }}>
                <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                  <label>
                    <span className="field-label-inline">Tiêu đề đề xuất *</span>
                    <input
                      required
                      value={reqForm.title}
                      onChange={(e) => setReqForm((p) => ({ ...p, title: e.target.value }))}
                      placeholder="VD: Mua bổ sung 30 hộp inox lưu mẫu 24h có nắp kín"
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Nhóm đề xuất</span>
                    <select
                      value={reqForm.requestType}
                      onChange={(e) => setReqForm((p) => ({ ...p, requestType: e.target.value }))}
                    >
                      {REQUEST_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 14 }}>Danh sách hạng mục đề xuất</strong>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() =>
                        setReqForm((p) => ({
                          ...p,
                          items: [...p.items, { name: '', quantity: 1, unit: 'cái', estimatedCost: 0 }]
                        }))
                      }
                    >
                      + Thêm dòng
                    </button>
                  </div>
                  {reqForm.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="kitchen-req-item-row"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(160px, 2fr) 76px 76px 130px auto',
                        gap: 8,
                        alignItems: 'center'
                      }}
                    >
                      <input
                        required
                        placeholder="Tên vật tư / thiết bị"
                        value={item.name}
                        onChange={(e) =>
                          setReqForm((p) => ({
                            ...p,
                            items: p.items.map((cur, i) => (i === idx ? { ...cur, name: e.target.value } : cur))
                          }))
                        }
                      />
                      <input
                        type="number"
                        min="1"
                        placeholder="SL"
                        value={item.quantity}
                        onChange={(e) =>
                          setReqForm((p) => ({
                            ...p,
                            items: p.items.map((cur, i) => (i === idx ? { ...cur, quantity: e.target.value } : cur))
                          }))
                        }
                      />
                      <input
                        placeholder="ĐVT"
                        value={item.unit}
                        onChange={(e) =>
                          setReqForm((p) => ({
                            ...p,
                            items: p.items.map((cur, i) => (i === idx ? { ...cur, unit: e.target.value } : cur))
                          }))
                        }
                      />
                      <CurrencyInput
                        min={0}
                        placeholder="Dự toán (đ)"
                        value={item.estimatedCost}
                        onChange={(e) =>
                          setReqForm((p) => ({
                            ...p,
                            items: p.items.map((cur, i) => (i === idx ? { ...cur, estimatedCost: e.target.value } : cur))
                          }))
                        }
                      />
                      {reqForm.items.length > 1 && (
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() =>
                            setReqForm((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))
                          }
                        >
                          Xóa
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <button type="button" className="button button-secondary" onClick={() => setShowReqModal(false)} disabled={saving}>
                    Hủy
                  </button>
                  <button type="submit" className="button button-primary" disabled={saving}>
                    {saving ? 'Đang gửi...' : 'Gửi phiếu đề xuất'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}

