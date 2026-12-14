/**
 * @fileoverview Thành phần Quản lý Tổ Bếp & Phân công Thành viên (dành cho Bếp trưởng, Hiệu trưởng, Admin, Tổng phụ trách).
 *
 * Chức năng:
 * - Quản lý danh sách thành viên Tổ bếp (Bếp trưởng, Phó bếp, Sơ chế, Thủ kho, Dinh dưỡng, Vệ sinh bếp).
 * - Phân công ca làm việc (Sáng / Chiều / Cả ngày) và đầu việc cụ thể hàng ngày.
 * - Theo dõi tự động hạn Giấy khám sức khỏe định kỳ và Chứng chỉ Tập huấn VSATTP (cảnh báo sắp hết hạn <= 30 ngày / quá hạn).
 * - Hỗ trợ Thêm mới, Chỉnh sửa phân công và Cập nhật trạng thái (Đang làm / Nghỉ phép / Đã nghỉ việc) kèm hộp xác nhận rõ ràng.
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import {
  createKitchenStaff,
  deleteKitchenStaff,
  syncKitchenStaffFromHr,
  updateKitchenStaff
} from '../api/nutrition';
import { confirmAction } from '../utils/confirmDialog';

const POSITION_OPTIONS = [
  { value: 'head_chef', label: 'Bếp trưởng' },
  { value: 'sous_chef', label: 'Phó bếp' },
  { value: 'prep_cook', label: 'Nhân viên sơ chế / Nấu ăn' },
  { value: 'storekeeper', label: 'Thủ kho thực phẩm' },
  { value: 'dietitian', label: 'Nhân viên dinh dưỡng' },
  { value: 'cleaner', label: 'Tạp vụ / Vệ sinh bếp' }
];

const SHIFT_OPTIONS = [
  { value: 'morning', label: 'Ca sáng (05:30 – 13:30)' },
  { value: 'afternoon', label: 'Ca chiều (10:30 – 17:30)' },
  { value: 'full_day', label: 'Cả ngày (06:00 – 16:30)' }
];

const STATUS_META = {
  active: { label: 'Đang làm việc', bg: '#ECFDF5', color: '#065F46', border: '#A7F3D0' },
  on_leave: { label: 'Đang nghỉ phép', bg: '#FFFBEB', color: '#92400E', border: '#FDE68A' },
  resigned: { label: 'Đã nghỉ việc', bg: '#F1F5F9', color: '#475569', border: '#CBD5E1' }
};

const QUICK_TASK_SUGGESTIONS = [
  'Tiếp nhận & kiểm tra thực phẩm sáng',
  'Sơ chế thịt cá & rau củ',
  'Nấu món chính & canh',
  'Chia khẩu phần & khay dị ứng riêng',
  'Lưu mẫu thức ăn 24h (QĐ 1246)',
  'Kiểm kho & xuất FEFO',
  'Vệ sinh dụng cụ & khu bếp'
];

const POSITION_LABEL_MAP = Object.fromEntries(POSITION_OPTIONS.map((p) => [p.value, p.label]));
const SHIFT_LABEL_MAP = Object.fromEntries(SHIFT_OPTIONS.map((s) => [s.value, s.label]));

const toDateInput = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

const formatDateVN = (val) => {
  if (!val) return 'Chưa cập nhật';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return 'Chưa cập nhật';
  return d.toLocaleDateString('vi-VN');
};

const getExpiryBadge = (expiryDate) => {
  if (!expiryDate) return { text: 'Chưa khai báo', tone: 'muted' };
  const diffDays = Math.ceil((new Date(expiryDate).getTime() - Date.now()) / 86400000);
  if (diffDays < 0) return { text: `Quá hạn ${Math.abs(diffDays)} ngày`, tone: 'danger' };
  if (diffDays <= 30) return { text: `Còn ${diffDays} ngày`, tone: 'warn' };
  return { text: `Hạn ${formatDateVN(expiryDate)}`, tone: 'ok' };
};

// Ưu tiên kết quả máy chủ tự tính (kitchenStaffComplianceService): thiếu số giấy / nơi khám = "Chưa có giấy tờ".
const COMPLIANCE_TONE = { missing: 'muted', expired: 'danger', expiring_soon: 'warn', valid: 'ok' };
const getComplianceBadge = (doc, fallbackExpiry) => {
  if (doc?.status) {
    return { text: doc.status === 'valid' ? `Hạn ${formatDateVN(fallbackExpiry)}` : doc.labelVi, tone: COMPLIANCE_TONE[doc.status] || 'muted' };
  }
  return getExpiryBadge(fallbackExpiry);
};

const createEmptyStaffForm = (existingCount = 0) => ({
  fullName: '',
  staffCode: `BEP-${String(existingCount + 1).padStart(2, '0')}`,
  phone: '',
  position: 'prep_cook',
  shift: 'full_day',
  status: 'active',
  assignedTasks: [],
  foodSafetyCertNumber: '',
  foodSafetyExpiryDate: '',
  healthCheckDate: '',
  healthCheckExpiryDate: '',
  healthCheckHospital: '',
  notes: ''
});

export default function KitchenTeamPanel({ staffList = [], canManage = true, onChanged }) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);
  const [form, setForm] = useState(() => createEmptyStaffForm(staffList.length));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const stats = useMemo(() => {
    const active = staffList.filter((s) => s.status === 'active').length;
    const onLeave = staffList.filter((s) => s.status === 'on_leave').length;
    const certAlerts = staffList.filter((s) => {
      if (s.status === 'resigned') return false;
      const fs = getComplianceBadge(s.compliance?.foodSafety, s.foodSafetyCert?.expiryDate);
      const hc = getComplianceBadge(s.compliance?.healthCheck, s.healthCheck?.expiryDate);
      return fs.tone !== 'ok' || hc.tone !== 'ok';
    }).length;
    return { total: staffList.length, active, onLeave, certAlerts };
  }, [staffList]);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return staffList.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(s.fullName || '').toLowerCase().includes(q) ||
        String(s.staffCode || '').toLowerCase().includes(q) ||
        String(s.phone || '').toLowerCase().includes(q) ||
        String(POSITION_LABEL_MAP[s.position] || '').toLowerCase().includes(q)
      );
    });
  }, [staffList, statusFilter, search]);

  const openCreateModal = () => {
    setEditingStaff(null);
    setForm(createEmptyStaffForm(staffList.length));
    setFeedback({ type: '', text: '' });
    setShowModal(true);
  };

  const openEditModal = (member) => {
    setEditingStaff(member);
    setForm({
      fullName: member.fullName || '',
      staffCode: member.staffCode || '',
      phone: member.phone || '',
      position: member.position || 'prep_cook',
      shift: member.shift || 'full_day',
      status: member.status || 'active',
      assignedTasks: Array.isArray(member.assignedTasks) ? member.assignedTasks : [],
      foodSafetyCertNumber: member.foodSafetyCert?.certNumber || '',
      foodSafetyExpiryDate: toDateInput(member.foodSafetyCert?.expiryDate),
      healthCheckDate: toDateInput(member.healthCheck?.checkDate),
      healthCheckExpiryDate: toDateInput(member.healthCheck?.expiryDate),
      healthCheckHospital: member.healthCheck?.hospital || '',
      notes: member.notes || ''
    });
    setFeedback({ type: '', text: '' });
    setShowModal(true);
  };

  const toggleTask = (taskLabel) => {
    setForm((prev) => {
      const exists = prev.assignedTasks.includes(taskLabel);
      return {
        ...prev,
        assignedTasks: exists
          ? prev.assignedTasks.filter((t) => t !== taskLabel)
          : [...prev.assignedTasks, taskLabel]
      };
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    const cleanName = form.fullName.trim();
    const cleanCode = form.staffCode.trim().toUpperCase();
    const cleanPhone = form.phone.trim();
    if (!cleanName || !cleanCode || !cleanPhone) {
      setFeedback({ type: 'error', text: 'Vui lòng nhập đầy đủ Họ tên, Mã nhân viên bếp và Số điện thoại.' });
      return;
    }

    const confirmed = await confirmAction(
      editingStaff
        ? `Xác nhận cập nhật thông tin & phân công của thành viên "${cleanName}" (${POSITION_LABEL_MAP[form.position] || form.position})?`
        : `Xác nhận thêm thành viên "${cleanName}" (${POSITION_LABEL_MAP[form.position] || form.position}) vào Tổ Bếp nhà trường?`
    );
    if (!confirmed) return;

    setSaving(true);
    setFeedback({ type: '', text: '' });
    try {
      const payload = {
        fullName: cleanName,
        staffCode: cleanCode,
        phone: cleanPhone,
        position: form.position,
        shift: form.shift,
        status: form.status,
        assignedTasks: form.assignedTasks,
        notes: form.notes.trim(),
        // Không gửi cờ "hợp lệ": máy chủ tự xác định từ số giấy, hạn, ngày khám và nơi khám.
        foodSafetyCert: {
          certNumber: form.foodSafetyCertNumber.trim(),
          expiryDate: form.foodSafetyExpiryDate || undefined
        },
        healthCheck: {
          checkDate: form.healthCheckDate || undefined,
          expiryDate: form.healthCheckExpiryDate || undefined,
          hospital: form.healthCheckHospital.trim()
        }
      };

      if (editingStaff) {
        await updateKitchenStaff(editingStaff._id, payload);
        setFeedback({ type: 'success', text: `Đã cập nhật phân công cho "${cleanName}".` });
      } else {
        await createKitchenStaff(payload);
        setFeedback({ type: 'success', text: `Đã thêm thành viên "${cleanName}" vào Tổ Bếp.` });
      }
      setShowModal(false);
      if (typeof onChanged === 'function') await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Không thể lưu thông tin thành viên bếp. Vui lòng kiểm tra lại.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatusToggle = async (member, nextStatus) => {
    const nextLabel = STATUS_META[nextStatus]?.label || nextStatus;
    const confirmed = await confirmAction(
      `Xác nhận chuyển trạng thái thành viên "${member.fullName}" sang "${nextLabel}"?`
    );
    if (!confirmed) return;

    setSaving(true);
    try {
      await updateKitchenStaff(member._id, { status: nextStatus });
      setFeedback({ type: 'success', text: `Đã cập nhật "${member.fullName}" → ${nextLabel}.` });
      if (typeof onChanged === 'function') await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Không thể cập nhật trạng thái thành viên bếp.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSyncFromHr = async () => {
    if (saving) return;
    const confirmed = await confirmAction(
      'Đồng bộ tự động danh sách nhân sự thuộc Bộ phận Bếp từ Hồ sơ Nhân sự Nhà trường vào Tổ Bếp?\n\n(Hệ thống chỉ thêm các nhân sự chưa có trong Tổ Bếp, không ghi đè phân công hiện tại).'
    );
    if (!confirmed) return;

    setSaving(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await syncKitchenStaffFromHr();
      setFeedback({
        type: 'success',
        text: res.data?.message || 'Đã đồng bộ nhân sự bếp từ Hồ sơ Nhà trường.'
      });
      if (typeof onChanged === 'function') await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Không thể đồng bộ nhân sự bếp từ Hồ sơ Nhà trường.'
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMember = async (member) => {
    if (saving) return;
    const confirmed = await confirmAction(
      `Xác nhận XÓA hồ sơ thành viên "${member.fullName}" (${member.staffCode}) khỏi Tổ Bếp?\n\nLưu ý: Nếu nhân viên nghỉ phép tạm thời, hãy dùng nút "Báo nghỉ phép" thay vì xóa.`
    );
    if (!confirmed) return;

    setSaving(true);
    setFeedback({ type: '', text: '' });
    try {
      await deleteKitchenStaff(member._id);
      setFeedback({ type: 'success', text: `Đã xóa hồ sơ "${member.fullName}" khỏi Tổ Bếp.` });
      if (typeof onChanged === 'function') await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.message || 'Không thể xóa hồ sơ thành viên bếp.'
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="content-card chef-team-card">
      <div className="chef-section-heading">
        <div>
          <p className="card-kicker">TỔ BẾP &amp; PHÂN CÔNG CA</p>
          <h2>Quản lý Thành viên Bếp ({stats.active}/{stats.total} đang làm)</h2>
          <p style={{ margin: '4px 0 0', fontSize: 14, color: '#334155' }}>
            Phân công vị trí, ca trực và theo dõi hạn Giấy khám sức khỏe, Chứng chỉ Tập huấn VSATTP của từng thành viên.
          </p>
        </div>
        {canManage && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="button button-secondary"
              onClick={handleSyncFromHr}
              disabled={saving}
            >
              <Icon name="refresh" size={15} />
              <span>Đồng bộ từ Nhân sự Trường</span>
            </button>
            <button type="button" className="button button-primary" onClick={openCreateModal} disabled={saving}>
              <Icon name="plus" size={16} />
              <span>Thêm thành viên bếp</span>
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
          {[
            ['all', `Tất cả (${stats.total})`],
            ['active', `Đang làm (${stats.active})`],
            ['on_leave', `Nghỉ phép (${stats.onLeave})`],
            ['resigned', 'Đã nghỉ việc']
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`chef-pill-btn ${statusFilter === key ? 'is-active' : ''}`}
              onClick={() => setStatusFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          type="search"
          className="chef-team-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tìm theo họ tên, mã bếp, số điện thoại..."
        />
      </div>

      {stats.certAlerts > 0 && (
        <div className="chef-attendance-note" role="status">
          <strong>Lưu ý VSATTP:</strong> Có <strong>{stats.certAlerts}</strong> thành viên bếp sắp hết hạn hoặc quá hạn Giấy khám sức khỏe / Chứng chỉ Tập huấn VSATTP. Vui lòng nhắc gia hạn kịp thời.
        </div>
      )}

      {filteredStaff.length === 0 ? (
        <div className="chef-team-empty">
          <strong>Chưa có thành viên Tổ Bếp nào phù hợp bộ lọc</strong>
          <p>Bấm nút &ldquo;Thêm thành viên bếp&rdquo; ở góc trên để khai báo Bếp trưởng, Phó bếp, Nhân viên sơ chế và phân công nhiệm vụ hàng ngày.</p>
        </div>
      ) : (
        <div className="chef-team-grid">
          {filteredStaff.map((member) => {
            const statusInfo = STATUS_META[member.status] || STATUS_META.active;
            const fsBadge = getComplianceBadge(member.compliance?.foodSafety, member.foodSafetyCert?.expiryDate);
            const hcBadge = getComplianceBadge(member.compliance?.healthCheck, member.healthCheck?.expiryDate);

            return (
              <article key={member._id} className="chef-member-card">
                <div className="chef-member-head">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong className="chef-member-name">{member.fullName}</strong>
                      <span className="chef-code-chip">{member.staffCode}</span>
                    </div>
                    <p className="chef-member-role">
                      {POSITION_LABEL_MAP[member.position] || member.position} · {member.phone}
                    </p>
                  </div>
                  <span
                    className="chef-status-badge"
                    style={{
                      background: statusInfo.bg,
                      color: statusInfo.color,
                      borderColor: statusInfo.border
                    }}
                  >
                    {statusInfo.label}
                  </span>
                </div>

                <div className="chef-member-meta">
                  <div>
                    <span>Ca trực:</span>
                    <strong>{SHIFT_LABEL_MAP[member.shift] || member.shift}</strong>
                  </div>
                  <div>
                    <span>Chứng chỉ VSATTP:</span>
                    <strong className={`cert-tone-${fsBadge.tone}`}>{fsBadge.text}</strong>
                  </div>
                  <div>
                    <span>Khám sức khỏe định kỳ:</span>
                    <strong className={`cert-tone-${hcBadge.tone}`}>{hcBadge.text}</strong>
                  </div>
                </div>

                {Array.isArray(member.assignedTasks) && member.assignedTasks.length > 0 && (
                  <div className="chef-task-chips">
                    {member.assignedTasks.map((t) => (
                      <span key={t} className="chef-task-chip">{t}</span>
                    ))}
                  </div>
                )}

                {member.notes && (
                  <p className="chef-member-note">Ghi chú: {member.notes}</p>
                )}

                {canManage && (
                  <div className="chef-member-actions">
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => openEditModal(member)}
                      disabled={saving}
                    >
                      <Icon name="edit" size={14} />
                      <span>Sửa phân công</span>
                    </button>
                    {member.status === 'active' ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => handleQuickStatusToggle(member, 'on_leave')}
                        disabled={saving}
                      >
                        Báo nghỉ phép
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => handleQuickStatusToggle(member, 'active')}
                        disabled={saving}
                      >
                        Quay lại làm việc
                      </button>
                    )}
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => handleDeleteMember(member)}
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
      )}

      {showModal &&
        createPortal(
          <div
            className="modal-backdrop account-modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !saving) setShowModal(false);
            }}
          >
            <div className="account-modal-card" role="dialog" aria-modal="true" style={{ maxWidth: 680 }}>
              <div className="account-modal-header">
                <div>
                  <p className="card-kicker">QUẢN LÝ TỔ BẾP</p>
                  <h2>{editingStaff ? `Cập nhật thành viên: ${editingStaff.fullName}` : 'Thêm thành viên Tổ Bếp mới'}</h2>
                </div>
                <button
                  type="button"
                  className="modal-close-btn"
                  onClick={() => setShowModal(false)}
                  disabled={saving}
                  aria-label="Đóng"
                >
                  <Icon name="close" size={20} />
                </button>
              </div>

              <form onSubmit={handleSave} style={{ padding: '18px 22px', display: 'grid', gap: 14 }}>
                <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                  <label>
                    <span className="field-label-inline">Họ và tên <span className="required-mark">*</span></span>
                    <input
                      required
                      value={form.fullName}
                      onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                      placeholder="VD: Nguyễn Thị Mai"
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Mã thành viên bếp <span className="required-mark">*</span></span>
                    <input
                      required
                      value={form.staffCode}
                      onChange={(e) => setForm((p) => ({ ...p, staffCode: e.target.value.toUpperCase() }))}
                      placeholder="VD: BEP-01"
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Số điện thoại <span className="required-mark">*</span></span>
                    <input
                      required
                      value={form.phone}
                      onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                      placeholder="VD: 0912345678"
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Vị trí trong Tổ Bếp <span className="required-mark">*</span></span>
                    <select
                      value={form.position}
                      onChange={(e) => setForm((p) => ({ ...p, position: e.target.value }))}
                    >
                      {POSITION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="field-label-inline">Ca làm việc</span>
                    <select
                      value={form.shift}
                      onChange={(e) => setForm((p) => ({ ...p, shift: e.target.value }))}
                    >
                      {SHIFT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="field-label-inline">Trạng thái</span>
                    <select
                      value={form.status}
                      onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                    >
                      <option value="active">Đang làm việc</option>
                      <option value="on_leave">Đang nghỉ phép</option>
                      <option value="resigned">Đã nghỉ việc</option>
                    </select>
                  </label>
                  <label>
                    <span className="field-label-inline">Số giấy xác nhận kiến thức ATTP</span>
                    <input
                      type="text"
                      maxLength={80}
                      placeholder="Để trống nếu chưa có giấy"
                      value={form.foodSafetyCertNumber}
                      onChange={(e) => setForm((p) => ({ ...p, foodSafetyCertNumber: e.target.value }))}
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Hạn Chứng chỉ VSATTP</span>
                    <input
                      type="date"
                      value={form.foodSafetyExpiryDate}
                      onChange={(e) => setForm((p) => ({ ...p, foodSafetyExpiryDate: e.target.value }))}
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Ngày khám sức khỏe</span>
                    <input
                      type="date"
                      value={form.healthCheckDate}
                      onChange={(e) => setForm((p) => ({ ...p, healthCheckDate: e.target.value }))}
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Nơi khám sức khỏe</span>
                    <input
                      type="text"
                      maxLength={160}
                      placeholder="VD: Trung tâm Y tế quận"
                      value={form.healthCheckHospital}
                      onChange={(e) => setForm((p) => ({ ...p, healthCheckHospital: e.target.value }))}
                    />
                  </label>
                  <label>
                    <span className="field-label-inline">Hạn khám sức khỏe lại</span>
                    <input
                      type="date"
                      value={form.healthCheckExpiryDate}
                      onChange={(e) => setForm((p) => ({ ...p, healthCheckExpiryDate: e.target.value }))}
                    />
                  </label>
                </div>

                <div>
                  <span className="field-label-inline" style={{ marginBottom: 8 }}>Phân công đầu việc hàng ngày</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {QUICK_TASK_SUGGESTIONS.map((task) => {
                      const active = form.assignedTasks.includes(task);
                      return (
                        <button
                          key={task}
                          type="button"
                          className={`chef-pill-btn ${active ? 'is-active' : ''}`}
                          onClick={() => toggleTask(task)}
                        >
                          {active ? '✓ ' : '+ '}{task}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label>
                  <span className="field-label-inline">Ghi chú phân công (không bắt buộc)</span>
                  <input
                    value={form.notes}
                    onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="VD: Phụ trách khay dị ứng tầng 1..."
                  />
                </label>

                <div className="form-actions" style={{ marginTop: 6 }}>
                  <button type="button" className="button button-secondary" onClick={() => setShowModal(false)} disabled={saving}>
                    Hủy
                  </button>
                  <button type="submit" className="button button-primary" disabled={saving}>
                    {saving ? 'Đang lưu...' : editingStaff ? 'Lưu thay đổi' : 'Thêm vào Tổ Bếp'}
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

