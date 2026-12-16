/**
 * @fileoverview Hộp thoại Thiết lập Định mức Lương & Phụ cấp Hợp đồng dành riêng cho Kế toán (`AccountantSalaryConfigModal.jsx`).
 * Giúp bộ phận Kế toán tự chủ hoàn toàn việc đặt mức lương cơ bản, phụ cấp chức vụ, ăn trưa và công chuẩn
 * trước khi bấm "Tổng hợp bảng lương tháng" mà không cần đi qua màn hình Hồ sơ HR.
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../../components/Icon';
import {
  getPayrollSalaryConfigs,
  updatePayrollSalaryConfig,
  resolveTimesheetApiError
} from '../api/timesheetApi';

const money = (v) => `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(v) || 0))} đ`;

export default function AccountantSalaryConfigModal({ open, canEdit = false, onClose, onSaved }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    baseSalary: 0,
    positionAllowance: 0,
    lunchAllowance: 0,
    standardWorkDays: 26
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadList = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getPayrollSalaryConfigs();
      setItems(res.data?.data || []);
    } catch (err) {
      setError(resolveTimesheetApiError(err, 'Không thể tải danh sách định mức lương.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    const t = window.setTimeout(() => {
      setEditing(null);
      void loadList();
    }, 0);
    return () => window.clearTimeout(t);
  }, [open]);

  if (!open) return null;

  const startEdit = (emp) => {
    setEditing(emp);
    setForm({
      baseSalary: emp.salaryConfig?.baseSalary || 0,
      positionAllowance: emp.salaryConfig?.positionAllowance || 0,
      lunchAllowance: emp.salaryConfig?.lunchAllowance || 0,
      standardWorkDays: emp.salaryConfig?.standardWorkDays || 26
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!editing || saving) return;
    setSaving(true);
    setError('');
    try {
      await updatePayrollSalaryConfig(editing._id, {
        baseSalary: Number(form.baseSalary) || 0,
        positionAllowance: Number(form.positionAllowance) || 0,
        lunchAllowance: Number(form.lunchAllowance) || 0,
        standardWorkDays: Number(form.standardWorkDays) || 26
      });
      setEditing(null);
      await loadList();
      if (onSaved) onSaved();
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể cập nhật định mức lương.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop" role="presentation">
      <section className="kx-ts-modal-card kx-ts-salary-modal" role="dialog" aria-modal="true">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
          <div>
            <p className="card-kicker" style={{ margin: 0, color: '#18622D', fontWeight: 800 }}>
              NGHIỆP VỤ KẾ TOÁN TIỀN LƯƠNG
            </p>
            <h3 style={{ margin: '4px 0', color: '#13261C' }}>
              Định mức Lương cơ bản &amp; Phụ cấp Hợp đồng ({items.length} nhân sự)
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: '#3B4E44' }}>
              Kế toán thiết lập mức lương hợp đồng tại đây để hệ thống tự động nhân với số công thực tế từ Bảng chấm công của HR.
            </p>
          </div>
          <button type="button" className="button button-secondary button-sm" onClick={onClose}>
            <Icon name="close" size={16} /> Đóng
          </button>
        </div>

        {error && <div className="form-error" style={{ marginBottom: 10 }}>{error}</div>}

        {editing && canEdit && (
          <form
            onSubmit={handleSave}
            style={{
              padding: 14,
              marginBottom: 14,
              borderRadius: 14,
              background: '#F3EAD0',
              border: '1.5px solid #CEBB8E',
              display: 'grid',
              gap: 10
            }}
          >
            <strong style={{ color: '#14532D', fontSize: 13.5 }}>
              Đang cập nhật định mức lương: {editing.fullName} (Mã NV: {editing.employeeCode})
            </strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 10 }}>
              <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
                Lương cơ bản tháng (VNĐ) *
                <input
                  type="number"
                  min="0"
                  step="50000"
                  required
                  value={form.baseSalary}
                  onChange={(e) => setForm({ ...form, baseSalary: e.target.value })}
                />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
                Phụ cấp chức vụ (VNĐ)
                <input
                  type="number"
                  min="0"
                  step="50000"
                  value={form.positionAllowance}
                  onChange={(e) => setForm({ ...form, positionAllowance: e.target.value })}
                />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
                Phụ cấp ăn trưa tháng (VNĐ)
                <input
                  type="number"
                  min="0"
                  step="50000"
                  value={form.lunchAllowance}
                  onChange={(e) => setForm({ ...form, lunchAllowance: e.target.value })}
                />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 700 }}>
                Ngày công chuẩn
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={form.standardWorkDays}
                  onChange={(e) => setForm({ ...form, standardWorkDays: e.target.value })}
                />
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="button button-secondary button-sm" onClick={() => setEditing(null)} disabled={saving}>
                Hủy
              </button>
              <button type="submit" className="button button-primary button-sm" disabled={saving}>
                {saving ? 'Đang lưu...' : 'Lưu định mức lương'}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <p style={{ padding: 20, textAlign: 'center', fontWeight: 700 }}>Đang tải danh sách nhân sự...</p>
        ) : (
          <div style={{ overflowX: 'auto', maxHeight: '56vh' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Mã NV</th>
                  <th>Họ tên &amp; Bộ phận</th>
                  <th>Lương cơ bản</th>
                  <th>Phụ cấp (CV + Ăn)</th>
                  <th>Công chuẩn</th>
                  {canEdit && <th style={{ textAlign: 'right' }}>Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((emp) => {
                  const base = emp.salaryConfig?.baseSalary || 0;
                  const allow = (emp.salaryConfig?.positionAllowance || 0) + (emp.salaryConfig?.lunchAllowance || 0);
                  return (
                    <tr key={emp._id}>
                      <td><strong>{emp.employeeCode}</strong></td>
                      <td>
                        <strong>{emp.fullName}</strong>
                        <small style={{ display: 'block' }}>{emp.departmentName || emp.campus}</small>
                      </td>
                      <td>
                        {base > 0 ? (
                          <strong style={{ color: '#14532D' }}>{money(base)}</strong>
                        ) : (
                          <span className="kx-ts-pill amber">Chưa đặt lương</span>
                        )}
                      </td>
                      <td>{money(allow)}</td>
                      <td>{emp.salaryConfig?.standardWorkDays || 26} công</td>
                      {canEdit && (
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="button button-secondary button-sm"
                            onClick={() => startEdit(emp)}
                          >
                            Thiết lập lương
                          </button>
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
    </div>,
    document.body
  );
}
