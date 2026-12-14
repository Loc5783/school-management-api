import { useCallback, useEffect, useMemo, useState } from 'react';
import { confirmAction } from '../utils/confirmDialog';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import {
  createSupplier,
  deleteSupplier,
  getSuppliers,
  updateSupplier
} from '../api/nutrition';
import { useModalIsolation } from '../utils/nutritionHelpers';
import '../styles/kitchenSupplyChain.css';

const SUPPLIER_CATEGORIES = [
  { code: 'meat', label: 'Thịt gia súc, gia cầm' },
  { code: 'seafood', label: 'Thủy hải sản (Cá, tôm...)' },
  { code: 'vegetable', label: 'Rau củ tươi' },
  { code: 'fruit', label: 'Trái cây tráng miệng' },
  { code: 'dairy', label: 'Sữa & Chế phẩm sữa' },
  { code: 'dry_grain', label: 'Gạo, mì, bún khô, ngũ cốc' },
  { code: 'spice', label: 'Gia vị, dầu ăn, nước mắm' },
  { code: 'equipment', label: 'Dụng cụ & Vật tư bếp' },
  { code: 'other', label: 'Mặt hàng khác' }
];

const STATUS_LABELS_VI = {
  active: 'Đang hợp tác',
  suspended: 'Tạm đình chỉ VSATTP',
  inactive: 'Ngừng hợp tác'
};

const toDateInput = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

const formatDateVi = (val) => {
  const ymd = toDateInput(val);
  return ymd ? ymd.split('-').reverse().join('/') : '—';
};

const addMonthsToDateYmd = (baseYmd, monthsToAdd) => {
  const base = baseYmd ? new Date(`${baseYmd}T00:00:00.000Z`) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  base.setUTCMonth(base.getUTCMonth() + monthsToAdd);
  return base.toISOString().slice(0, 10);
};

const createEmptySupplierForm = () => {
  const todayYmd = new Date().toISOString().slice(0, 10);
  return {
    code: `NCC-${String(Date.now()).slice(-4)}`,
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    taxCode: '',
    address: '',
    categories: ['meat', 'vegetable'],
    rating: 5,
    status: 'active',
    note: '',
    foodSafetyCert: {
      certNumber: '',
      issuingAuthority: '',
      issuedDate: todayYmd,
      expiryDate: addMonthsToDateYmd(todayYmd, 36),
      isValid: true
    }
  };
};

const getComplianceBadgeStyle = (status) => {
  if (status === 'valid') {
    return { background: '#ECFDF5', color: '#047857', border: '1px solid #6EE7B7' };
  }
  if (status === 'expiring_soon') {
    return { background: '#FFFBEB', color: '#B45309', border: '1px solid #FCD34D' };
  }
  if (status === 'equipment_only') {
    return { background: '#F1F5F9', color: '#334155', border: '1px solid #CBD5E1' };
  }
  return { background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FCA5A5' };
};

/**
 * Bảng Quản lý Đối tác Nhà cung cấp Thực phẩm & Kiểm soát Pháp lý Giấy chứng nhận VSATTP (`UC-08`).
 * Tuân thủ Điều 35, 37 Luật ATTP 55/2010/QH12, Điều 8 TTLT 13/2016/TTLT-BYT-BGDĐT & Bước 1 QĐ 1246/QĐ-BYT.
 */
export default function SupplierPartnerPanel({ canManage = false, onFeedback, onSuppliersChanged }) {
  const [suppliers, setSuppliers] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    validCount: 0,
    expiringSoonCount: 0,
    blockedCount: 0
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchText, setSearchText] = useState('');
  const [complianceFilter, setComplianceFilter] = useState('all'); // 'all' | 'valid' | 'expiring_soon' | 'blocked'
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(createEmptySupplierForm);
  const [submitting, setSubmitting] = useState(false);

  const notify = useCallback(
    (type, text) => {
      if (typeof onFeedback === 'function') onFeedback(type, text);
    },
    [onFeedback]
  );

  const fetchSuppliers = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await getSuppliers();
      const list = res.data?.data || [];
      setSuppliers(list);
      setSummary(
        res.data?.summary || {
          total: list.length,
          validCount: list.filter((s) => s.vsattpCompliance?.complianceStatus === 'valid').length,
          expiringSoonCount: list.filter((s) => s.vsattpCompliance?.complianceStatus === 'expiring_soon').length,
          blockedCount: list.filter((s) => s.vsattpCompliance && !s.vsattpCompliance.isEligibleForImport).length
        }
      );
      if (typeof onSuppliersChanged === 'function') {
        onSuppliersChanged(list);
      }
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Không thể tải danh sách đối tác nhà cung cấp.');
    } finally {
      setLoading(false);
    }
  }, [onSuppliersChanged]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchSuppliers();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchSuppliers]);

  useModalIsolation(
    modalOpen,
    () => {
      if (!submitting) setModalOpen(false);
    },
    submitting
  );

  const filteredSuppliers = useMemo(() => {
    const q = searchText.trim().toLocaleLowerCase('vi-VN');
    return suppliers.filter((sup) => {
      const comp = sup.vsattpCompliance || {};
      if (complianceFilter === 'valid' && comp.complianceStatus !== 'valid') return false;
      if (complianceFilter === 'expiring_soon' && comp.complianceStatus !== 'expiring_soon') return false;
      if (complianceFilter === 'blocked' && comp.isEligibleForImport !== false) return false;
      if (categoryFilter !== 'all' && !(sup.categories || []).includes(categoryFilter)) return false;

      if (q) {
        const hay = [
          sup.code,
          sup.name,
          sup.phone,
          sup.contactPerson,
          sup.taxCode,
          sup.foodSafetyCert?.certNumber
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('vi-VN');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [suppliers, searchText, complianceFilter, categoryFilter]);

  const isEquipmentOnlyForm =
    form.categories.length > 0 && form.categories.every((c) => c === 'equipment');

  const openCreateModal = () => {
    setEditingId(null);
    setForm(createEmptySupplierForm());
    setModalOpen(true);
  };

  const openEditModal = (sup) => {
    setEditingId(sup._id);
    setForm({
      code: sup.code || '',
      name: sup.name || '',
      contactPerson: sup.contactPerson || '',
      phone: sup.phone || '',
      email: sup.email || '',
      taxCode: sup.taxCode || '',
      address: sup.address || '',
      categories: Array.isArray(sup.categories) && sup.categories.length ? sup.categories : ['other'],
      rating: Number(sup.rating) || 5,
      status: sup.status || 'active',
      note: sup.note || '',
      foodSafetyCert: {
        certNumber: sup.foodSafetyCert?.certNumber || '',
        issuingAuthority: sup.foodSafetyCert?.issuingAuthority || '',
        issuedDate: toDateInput(sup.foodSafetyCert?.issuedDate),
        expiryDate: toDateInput(sup.foodSafetyCert?.expiryDate),
        // Ô tick = "chưa bị thu hồi"; hiệu lực theo hạn do máy chủ tính
        isValid: !(sup.foodSafetyCert?.isRevoked ?? sup.foodSafetyCert?.isValid === false)
      }
    });
    setModalOpen(true);
  };

  const toggleCategory = (catCode) => {
    setForm((prev) => {
      const exists = prev.categories.includes(catCode);
      const nextCats = exists
        ? prev.categories.filter((c) => c !== catCode)
        : [...prev.categories, catCode];
      return { ...prev, categories: nextCats };
    });
  };

  const applyExpiryPresetMonths = (months) => {
    const baseDate = form.foodSafetyCert.issuedDate || new Date().toISOString().slice(0, 10);
    setForm((prev) => ({
      ...prev,
      foodSafetyCert: {
        ...prev.foodSafetyCert,
        issuedDate: baseDate,
        expiryDate: addMonthsToDateYmd(baseDate, months)
      }
    }));
  };

  const handleSaveSupplier = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!form.name.trim() || !form.code.trim() || !form.phone.trim()) {
      notify('error', 'Vui lòng nhập đủ Mã đối tác, Tên đơn vị cung cấp và Số điện thoại.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        phone: form.phone.trim(),
        rating: Number(form.rating) || 5,
        foodSafetyCert: {
          certNumber: form.foodSafetyCert.certNumber.trim(),
          issuingAuthority: form.foodSafetyCert.issuingAuthority.trim(),
          issuedDate: form.foodSafetyCert.issuedDate || null,
          expiryDate: form.foodSafetyCert.expiryDate || null,
          isRevoked: !form.foodSafetyCert.isValid
        }
      };

      if (editingId) {
        await updateSupplier(editingId, payload);
        notify('success', `Đã cập nhật hồ sơ đối tác "${payload.name}".`);
      } else {
        await createSupplier(payload);
        notify('success', `Đã thêm đối tác thực phẩm "${payload.name}".`);
      }
      setModalOpen(false);
      await fetchSuppliers();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Không thể lưu hồ sơ đối tác nhà cung cấp.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteOrDeactivate = async (sup) => {
    if (submitting) return;
    const confirmed = (await confirmAction(
      `Bạn có chắc muốn xóa hoặc ngừng hợp tác với đối tác "${sup.name}" (${sup.code})?`
    ));
    if (!confirmed) return;
    setSubmitting(true);
    try {
      const res = await deleteSupplier(sup._id);
      notify(
        res.data?.action === 'deactivated' ? 'warning' : 'success',
        res.data?.message || 'Đã cập nhật trạng thái đối tác.'
      );
      await fetchSuppliers();
    } catch (err) {
      notify('error', err.response?.data?.message || 'Không thể xóa đối tác nhà cung cấp.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="nt-tab-stack ksc-stack">
      {/* Khối thông điệp pháp lý ATTP */}
      <section className="ksc-legal-banner">
        <div>
          <strong>
            <Icon name="shieldCheck" size={19} />
            <span>Kiểm soát Pháp lý Đối tác Cung ứng Thực phẩm (Điều 35 Luật ATTP 55/2010/QH12 · Điều 8 TTLT 13/2016 · QĐ 1246/QĐ-BYT)</span>
          </strong>
          <p>
            Hệ thống tự động khóa nhập kho và khóa nghiệm thu thực phẩm đối với Nhà cung cấp chưa khai báo số Giấy chứng nhận VSATTP, GCN quá hạn, bị thu hồi hoặc đang tạm đình chỉ.
          </p>
        </div>
        {canManage && (
          <button type="button" className="button button-primary ksc-no-print" onClick={openCreateModal}>
            <Icon name="plus" size={16} /> Thêm Đối tác NCC
          </button>
        )}
      </section>

      {/* 4 Thẻ KPI Tổng quan Đối tác */}
      <section className="ksc-kpi-grid" aria-label="Tổng quan tuân thủ VSATTP của đối tác">
        <button
          type="button"
          className={`ksc-kpi-card ${complianceFilter === 'all' ? 'is-active' : ''}`}
          onClick={() => setComplianceFilter('all')}
        >
          <span className="ksc-kpi-label" style={{ color: '#64748B' }}>
            Tổng đối tác lưu hồ sơ
          </span>
          <div className="ksc-kpi-value" style={{ color: '#0F172A' }}>
            {summary.total} đơn vị
          </div>
          <small style={{ color: '#475569' }}>Truy xuất nguồn gốc hợp đồng cung ứng</small>
        </button>

        <button
          type="button"
          className={`ksc-kpi-card ksc-kpi-card--valid ${complianceFilter === 'valid' ? 'is-active' : ''}`}
          onClick={() => setComplianceFilter(complianceFilter === 'valid' ? 'all' : 'valid')}
        >
          <span className="ksc-kpi-label" style={{ color: '#047857' }}>
            Đạt chuẩn VSATTP
          </span>
          <div className="ksc-kpi-value" style={{ color: '#065F46' }}>
            {summary.validCount} đơn vị
          </div>
          <small style={{ color: '#047857' }}>Đủ điều kiện giao thực phẩm hàng ngày</small>
        </button>

        <button
          type="button"
          className={`ksc-kpi-card ksc-kpi-card--warning ${complianceFilter === 'expiring_soon' ? 'is-active' : ''}`}
          onClick={() => setComplianceFilter(complianceFilter === 'expiring_soon' ? 'all' : 'expiring_soon')}
        >
          <span className="ksc-kpi-label" style={{ color: '#B45309' }}>
            Sắp hết hạn GCN (≤ 30 ngày)
          </span>
          <div className="ksc-kpi-value" style={{ color: '#92400E' }}>
            {summary.expiringSoonCount} đơn vị
          </div>
          <small style={{ color: '#B45309' }}>Cần nhắc đối tác nộp bản gia hạn mới</small>
        </button>

        <button
          type="button"
          className={`ksc-kpi-card ksc-kpi-card--danger ${complianceFilter === 'blocked' ? 'is-active' : ''}`}
          onClick={() => setComplianceFilter(complianceFilter === 'blocked' ? 'all' : 'blocked')}
        >
          <span className="ksc-kpi-label" style={{ color: '#B91C1C' }}>
            Khóa nhập thực phẩm
          </span>
          <div className="ksc-kpi-value" style={{ color: '#991B1B' }}>
            {summary.blockedCount} đơn vị
          </div>
          <small style={{ color: '#B91C1C' }}>Thiếu GCN / Quá hạn / Đình chỉ / Vật tư</small>
        </button>
      </section>

      {/* Thanh tìm kiếm & lọc ngành hàng */}
      <section className="finance-card ksc-no-print" style={{ padding: '12px 16px' }}>
        <div className="ksc-toolbar">
          <div className="ksc-toolbar-filters">
            <input
              type="search"
              className="ksc-input ksc-search-input"
              aria-label="Tìm kiếm đối tác nhà cung cấp"
              placeholder="Tìm mã NCC, tên công ty, SĐT, mã số thuế, số GCN VSATTP..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
            <select
              className="ksc-select"
              aria-label="Lọc theo nhóm thực phẩm cung ứng"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">Tất cả nhóm hàng cung ứng</option>
              {SUPPLIER_CATEGORIES.map((cat) => (
                <option key={cat.code} value={cat.code}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => void fetchSuppliers()}
            disabled={loading}
          >
            <Icon name="refresh" size={15} /> Làm mới
          </button>
        </div>
      </section>

      {/* Bảng Danh sách Đối tác (Tự chuyển thành Thẻ cảm ứng trên Mobile / Tablet) */}
      <section className="finance-card">
        {loadError && (
          <div className="form-error" role="alert" style={{ margin: 16 }}>
            {loadError}
          </div>
        )}

        {loading ? (
          <div className="finance-empty-box">
            <strong>Đang tải danh sách đối tác &amp; đối chiếu hạn Giấy chứng nhận VSATTP...</strong>
          </div>
        ) : filteredSuppliers.length === 0 ? (
          <div className="finance-empty-box">
            <strong>Chưa có đối tác nhà cung cấp thực phẩm nào khớp bộ lọc</strong>
            <p>
              {canManage
                ? 'Hãy bấm "+ Thêm Đối tác NCC" để khai báo nhà cung cấp thịt, cá, rau sạch, sữa, gạo và số Giấy chứng nhận VSATTP.'
                : 'Danh sách nhà cung cấp sẽ hiển thị tại đây khi bộ phận Bếp khai báo.'}
            </p>
          </div>
        ) : (
          <div className="finance-table-wrap">
            <table className="finance-table ksc-responsive-table">
              <thead>
                <tr>
                  <th>Mã &amp; Tên Đối tác</th>
                  <th>Nhóm hàng cung ứng</th>
                  <th>Liên hệ &amp; Địa chỉ</th>
                  <th>Hồ sơ GCN VSATTP</th>
                  <th>Trạng thái Pháp lý ATTP</th>
                  {canManage && <th className="ksc-no-print">Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {filteredSuppliers.map((sup) => {
                  const comp = sup.vsattpCompliance || {};
                  const badgeStyle = getComplianceBadgeStyle(comp.complianceStatus);
                  return (
                    <tr key={sup._id}>
                      <td data-label="Mã & Tên Đối tác">
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 15, color: '#0F172A' }}>
                            [{sup.code}] {sup.name}
                          </div>
                          <div style={{ fontSize: 13.5, color: '#334155', marginTop: 3, fontWeight: 600 }}>
                            {sup.taxCode ? `MST: ${sup.taxCode} · ` : ''}
                            Đánh giá: {Math.max(1, Math.min(5, Number(sup.rating) || 5))}/5 sao ·{' '}
                            <span>{STATUS_LABELS_VI[sup.status] || sup.status}</span>
                          </div>
                        </div>
                      </td>
                      <td data-label="Nhóm hàng cung ứng">
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, maxWidth: 250 }}>
                          {(sup.categoryLabelsVi?.length
                            ? sup.categoryLabelsVi
                            : (sup.categories || []).map(
                                (c) => SUPPLIER_CATEGORIES.find((x) => x.code === c)?.label || c
                              )
                          ).map((label) => (
                            <span
                              key={label}
                              style={{
                                fontSize: 13,
                                padding: '3px 9px',
                                borderRadius: 999,
                                background: '#F1F5F9',
                                border: '1px solid #CBD5E1',
                                color: '#0F172A',
                                fontWeight: 700
                              }}
                            >
                              {label}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td data-label="Liên hệ & Địa chỉ" style={{ fontSize: 14.5, color: '#0F172A' }}>
                        <div>
                          <div>
                            <strong>{sup.phone}</strong>
                            {sup.contactPerson ? ` (${sup.contactPerson})` : ''}
                          </div>
                          {sup.address && (
                            <div style={{ fontSize: 13.5, color: '#334155', maxWidth: 230 }}>{sup.address}</div>
                          )}
                        </div>
                      </td>
                      <td data-label="Hồ sơ GCN VSATTP" style={{ fontSize: 14, color: '#0F172A' }}>
                        <div>
                          <div>
                            Số GCN: <strong>{sup.foodSafetyCert?.certNumber || 'Chưa khai báo'}</strong>
                          </div>
                          <div style={{ color: '#1E293B' }}>
                            Hạn: <strong>{formatDateVi(sup.foodSafetyCert?.expiryDate)}</strong>
                          </div>
                          {sup.foodSafetyCert?.issuingAuthority && (
                            <div style={{ color: '#334155', fontSize: 13 }}>
                              Nơi cấp: {sup.foodSafetyCert.issuingAuthority}
                            </div>
                          )}
                        </div>
                      </td>
                      <td data-label="Trạng thái ATTP">
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '5px 11px',
                            borderRadius: 999,
                            fontSize: 13.5,
                            fontWeight: 700,
                            ...badgeStyle
                          }}
                        >
                          <Icon name={comp.isEligibleForImport ? 'check' : 'ban'} size={14} />
                          <span>{comp.labelVi || 'Đang kiểm tra'}</span>
                        </span>
                      </td>
                      {canManage && (
                        <td data-label="Thao tác" className="ksc-no-print">
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '6px 11px', fontSize: 12.5 }}
                              onClick={() => openEditModal(sup)}
                            >
                              Sửa / Gia hạn
                            </button>
                            <button
                              type="button"
                              className="button button-secondary"
                              style={{ padding: '6px 11px', fontSize: 12.5, color: '#B91C1C' }}
                              disabled={submitting}
                              onClick={() => handleDeleteOrDeactivate(sup)}
                            >
                              Xóa / Ngừng
                            </button>
                          </div>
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

      {/* Modal Thêm / Cập nhật Đối tác Nhà cung cấp */}
      {modalOpen &&
        createPortal(
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !submitting) setModalOpen(false);
            }}
          >
            <form
              className="content-card student-form nt-compact-modal nt-modal-shell"
              role="dialog"
              aria-modal="true"
              aria-label={editingId ? 'Cập nhật đối tác nhà cung cấp' : 'Thêm đối tác nhà cung cấp thực phẩm'}
              onSubmit={handleSaveSupplier}
              style={{ maxWidth: 740 }}
            >
              <div className="card-heading nt-modal-header">
                <div>
                  <p className="card-kicker">HỒ SƠ ĐỐI TÁC THỰC PHẨM &amp; GIẤY CHỨNG NHẬN VSATTP</p>
                  <h2>{editingId ? 'Cập nhật Đối tác Nhà cung cấp' : 'Khai báo Đối tác Nhà cung cấp Mới'}</h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary modal-close-btn"
                  aria-label="Đóng"
                  disabled={submitting}
                  onClick={() => setModalOpen(false)}
                >
                  <Icon name="close" size={18} />
                </button>
              </div>

              <div className="nt-modal-body">
                <div className="form-grid">
                  <label>
                    Mã đối tác *
                    <input
                      type="text"
                      required
                      value={form.code}
                      onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                      placeholder="VD: NCC-THIT-01"
                    />
                  </label>

                  <label>
                    Tên doanh nghiệp / Hợp tác xã cung ứng *
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="VD: Công ty Thực phẩm Sạch An Tâm"
                    />
                  </label>

                  <label>
                    Số điện thoại đặt hàng *
                    <input
                      type="tel"
                      required
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="VD: 0904123456"
                    />
                  </label>

                  <label>
                    Người đại diện / Giao nhận
                    <input
                      type="text"
                      value={form.contactPerson}
                      onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                      placeholder="VD: Anh Nguyễn Văn Hùng"
                    />
                  </label>

                  <label>
                    Mã số thuế
                    <input
                      type="text"
                      value={form.taxCode}
                      onChange={(e) => setForm({ ...form, taxCode: e.target.value })}
                      placeholder="VD: 0109876543"
                    />
                  </label>

                  <label>
                    Trạng thái hợp tác &amp; đánh giá
                    <div style={{ display: 'flex', gap: 8 }}>
                      <select
                        value={form.status}
                        onChange={(e) => setForm({ ...form, status: e.target.value })}
                        style={{ flex: 2 }}
                      >
                        <option value="active">Đang hợp tác</option>
                        <option value="suspended">Tạm đình chỉ VSATTP</option>
                        <option value="inactive">Ngừng hợp tác</option>
                      </select>
                      <select
                        value={form.rating}
                        onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })}
                        style={{ flex: 1 }}
                      >
                        {[5, 4, 3, 2, 1].map((r) => (
                          <option key={r} value={r}>
                            {r} sao
                          </option>
                        ))}
                      </select>
                    </div>
                  </label>

                  <label className="full-width">
                    Địa chỉ cơ sở / Kho cung ứng
                    <input
                      type="text"
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      placeholder="Số nhà, đường, quận/huyện, tỉnh/thành phố"
                    />
                  </label>

                  <div className="full-width">
                    <span style={{ display: 'block', fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>
                      Nhóm hàng cung ứng (dùng để tự động gợi ý đúng NCC khi Bếp đi chợ theo ngày)
                    </span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {SUPPLIER_CATEGORIES.map((cat) => {
                        const checked = form.categories.includes(cat.code);
                        return (
                          <button
                            key={cat.code}
                            type="button"
                            onClick={() => toggleCategory(cat.code)}
                            style={{
                              minHeight: 36,
                              padding: '6px 12px',
                              borderRadius: 999,
                              fontSize: 12.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              border: checked ? '1.5px solid #059669' : '1px solid #CBD5E1',
                              background: checked ? '#ECFDF5' : '#FFFFFF',
                              color: checked ? '#065F46' : '#334155'
                            }}
                          >
                            {checked ? '✓ ' : '+ '}
                            {cat.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Khối Giấy chứng nhận VSATTP */}
                  <div
                    className="full-width"
                    style={{
                      padding: 14,
                      borderRadius: 12,
                      background: '#F8FAFC',
                      border: '1px solid #CBD5E1',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: 12
                    }}
                  >
                    <div style={{ gridColumn: '1 / -1' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: '#0F172A', fontSize: 15 }}>
                        <Icon name="fileText" size={18} />
                        <span>Hồ sơ Giấy chứng nhận Cơ sở Đủ điều kiện An toàn Thực phẩm (VSATTP)</span>
                      </div>
                      <small style={{ color: isEquipmentOnlyForm ? '#334155' : '#92400E', fontWeight: 700, fontSize: 13.5 }}>
                        {isEquipmentOnlyForm
                          ? 'Đối tác chỉ cung cấp dụng cụ/vật tư bếp: Không bắt buộc GCN VSATTP thực phẩm.'
                          : 'Theo Điều 35 & 37 Luật ATTP 55/2010/QH12: Bắt buộc nhập Số GCN VSATTP còn hiệu lực (thời hạn cấp chuẩn 3 năm) để mở khóa nhập thực phẩm.'}
                      </small>
                    </div>

                    <label>
                      Số Giấy chứng nhận VSATTP {!isEquipmentOnlyForm && '*'}
                      <input
                        type="text"
                        value={form.foodSafetyCert.certNumber}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            foodSafetyCert: { ...form.foodSafetyCert, certNumber: e.target.value }
                          })
                        }
                        placeholder="VD: 128/2026/ATTP-CNĐK"
                      />
                    </label>

                    <label>
                      Cơ quan cấp phép
                      <input
                        type="text"
                        value={form.foodSafetyCert.issuingAuthority}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            foodSafetyCert: { ...form.foodSafetyCert, issuingAuthority: e.target.value }
                          })
                        }
                        placeholder="VD: Chi cục ATVSTP / Sở Y tế"
                      />
                    </label>

                    <label>
                      Ngày cấp GCN
                      <input
                        type="date"
                        value={form.foodSafetyCert.issuedDate}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            foodSafetyCert: { ...form.foodSafetyCert, issuedDate: e.target.value }
                          })
                        }
                      />
                    </label>

                    <label>
                      Ngày hết hạn GCN (Quá ngày này tự động khóa nhập hàng)
                      <input
                        type="date"
                        value={form.foodSafetyCert.expiryDate}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            foodSafetyCert: { ...form.foodSafetyCert, expiryDate: e.target.value }
                          })
                        }
                      />
                      <div className="ksc-preset-chips">
                        <button type="button" className="ksc-preset-chip" onClick={() => applyExpiryPresetMonths(6)}>
                          +6 tháng
                        </button>
                        <button type="button" className="ksc-preset-chip" onClick={() => applyExpiryPresetMonths(12)}>
                          +1 năm
                        </button>
                        <button type="button" className="ksc-preset-chip" onClick={() => applyExpiryPresetMonths(36)}>
                          +3 năm (Chuẩn Luật ATTP)
                        </button>
                      </div>
                    </label>

                    <label
                      style={{
                        gridColumn: '1 / -1',
                        display: 'flex',
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={form.foodSafetyCert.isValid}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            foodSafetyCert: { ...form.foodSafetyCert, isValid: e.target.checked }
                          })
                        }
                        style={{ width: 18, height: 18 }}
                      />
                      <span>Giấy chứng nhận VSATTP đang còn hiệu lực pháp lý (Bỏ tích nếu bị cơ quan chức năng thu hồi)</span>
                    </label>
                  </div>

                  <label className="full-width">
                    Ghi chú hợp đồng / Khung giờ giao thực phẩm tươi buổi sáng
                    <input
                      type="text"
                      value={form.note}
                      onChange={(e) => setForm({ ...form, note: e.target.value })}
                      placeholder="VD: Giao thịt tươi & rau sạch trước 06:30 sáng hàng ngày, có xe lạnh chuyên dụng"
                    />
                  </label>
                </div>
              </div>

              <div className="form-actions nt-modal-footer">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={submitting}
                  onClick={() => setModalOpen(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? 'Đang lưu...' : editingId ? 'Lưu cập nhật hồ sơ' : 'Thêm đối tác NCC'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}
