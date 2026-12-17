import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon';
import {
  createSuperAdminSchoolCampus,
  deleteSuperAdminSchoolCampus,
  getSuperAdminSchoolCampuses,
  setSuperAdminSchoolCampusLock,
  updateSuperAdminSchoolCampus
} from '../api/multiSchool';
import { confirmAction } from '../utils/confirmDialog';
import { notify } from '../utils/toast';

const MIN_REASON_LENGTH = 5;
const MAX_REASON_LENGTH = 300;
const MAX_CAMPUS_QUOTA = 100;

const EMPTY_CREATE_FORM = {
  name: '',
  code: '',
  address: '',
  phone: '',
  maxClassrooms: 20,
  maxStudents: 0,
  maxStaff: 0
};

const statusOf = (campus) => {
  if (campus.platformLocked) return { label: 'Bị khóa', color: '#b91c1c', bg: '#fee2e2' };
  if (!campus.isActive) return { label: 'Trường tạm ngưng', color: '#92400e', bg: '#fef3c7' };
  return { label: 'Hoạt động', color: '#166534', bg: '#dcfce7' };
};

/**
 * Tab "Phân hiệu" trong modal Cấu hình trường (CHỈ SuperAdmin):
 * - Đặt tổng số phân hiệu tối đa được phép.
 * - Khởi tạo Phân hiệu mới, chỉnh sửa Hạn mức riêng từng phân hiệu (Lớp / Học sinh / Nhân sự),
 *   Khóa / Mở khóa và Xóa phân hiệu trống.
 */
export default function SuperAdminCampusQuotaPanel({
  school,
  maxCampuses,
  onMaxCampusesChange,
  disabled = false,
  onCampusesChanged
}) {
  const [state, setState] = useState({
    loading: true,
    error: '',
    campuses: [],
    activeCount: 0,
    schoolQuotas: null
  });
  const [lockingId, setLockingId] = useState('');
  const [lockReason, setLockReason] = useState('');
  const [busyId, setBusyId] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState('');
  const [editForm, setEditForm] = useState(EMPTY_CREATE_FORM);

  const loadCampuses = useCallback(async () => {
    if (!school?._id) return;
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const res = await getSuperAdminSchoolCampuses(school._id);
      const data = res.data?.data || {};
      setState({
        loading: false,
        error: '',
        campuses: data.campuses || [],
        activeCount: data.activeCount || 0,
        schoolQuotas: data.schoolQuotas || school?.quotas || null
      });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: err.response?.data?.message || 'Chưa tải được danh sách phân hiệu.'
      }));
    }
  }, [school?._id, school?.quotas]);

  useEffect(() => {
    loadCampuses();
  }, [loadCampuses]);

  const quota = Number(maxCampuses);
  const isQuotaValid = Number.isInteger(quota) && quota >= 1 && quota <= MAX_CAMPUS_QUOTA;
  const needToLock = isQuotaValid ? Math.max(0, state.activeCount - quota) : 0;
  const remainingSlots = isQuotaValid ? Math.max(0, quota - state.activeCount) : 0;

  const applyResult = (data, message) => {
    setState((prev) => ({
      loading: false,
      error: '',
      campuses: data.campuses || [],
      activeCount: data.activeCount ?? prev.activeCount,
      schoolQuotas: data.schoolQuotas || prev.schoolQuotas
    }));
    if (message) notify.success(message);
    onCampusesChanged?.(data);
  };

  const handleCreateCampus = async () => {
    const cleanName = createForm.name.trim();
    if (!cleanName) {
      notify.warning('Vui lòng nhập Tên phân hiệu.');
      return;
    }
    if (creating) return;
    setCreating(true);
    try {
      const shouldAutoExpand = isQuotaValid && state.activeCount >= quota;
      const res = await createSuperAdminSchoolCampus(school._id, {
        name: cleanName,
        code: createForm.code.trim().toUpperCase() || undefined,
        address: createForm.address.trim(),
        phone: createForm.phone.trim(),
        maxClassrooms: Number(createForm.maxClassrooms) || 20,
        maxStudents: Math.max(0, Number(createForm.maxStudents) || 0),
        maxStaff: Math.max(0, Number(createForm.maxStaff) || 0),
        autoExpandQuota: shouldAutoExpand
      });
      const nextData = res.data?.data || {};
      if (nextData.schoolQuotas?.maxCampuses && Number(nextData.schoolQuotas.maxCampuses) > quota) {
        onMaxCampusesChange?.(nextData.schoolQuotas.maxCampuses);
      }
      setShowCreate(false);
      setCreateForm(EMPTY_CREATE_FORM);
      applyResult(nextData, res.data?.message || `Đã tạo phân hiệu "${cleanName}".`);
    } catch (err) {
      notify.error(err.response?.data?.message || 'Không thể tạo phân hiệu mới.');
    } finally {
      setCreating(false);
    }
  };

  const startEditCampus = (cp) => {
    setLockingId('');
    setEditingId(cp._id || cp.code);
    setEditForm({
      name: cp.name || '',
      code: cp.code || '',
      address: cp.address || '',
      phone: cp.phone || '',
      maxClassrooms: cp.maxClassrooms || 20,
      maxStudents: cp.maxStudents || 0,
      maxStaff: cp.maxStaff || 0
    });
  };

  const handleSaveEditCampus = async (cp) => {
    const cleanName = editForm.name.trim();
    if (!cleanName) {
      notify.warning('Tên phân hiệu không được để trống.');
      return;
    }
    const targetKey = cp._id || cp.code;
    if (busyId) return;
    setBusyId(targetKey);
    try {
      const res = await updateSuperAdminSchoolCampus(school._id, targetKey, {
        name: cleanName,
        address: editForm.address.trim(),
        phone: editForm.phone.trim(),
        maxClassrooms: Math.max(1, Number(editForm.maxClassrooms) || 20),
        maxStudents: Math.max(0, Number(editForm.maxStudents) || 0),
        maxStaff: Math.max(0, Number(editForm.maxStaff) || 0)
      });
      setEditingId('');
      applyResult(res.data?.data || {}, res.data?.message || `Đã cập nhật phân hiệu "${cleanName}".`);
    } catch (err) {
      notify.error(err.response?.data?.message || 'Không thể lưu hạn mức phân hiệu.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteCampus = async (cp) => {
    const targetKey = cp._id || cp.code;
    if (busyId || String(cp.code || '').toUpperCase() === 'CS-CHINH') return;
    const ok = await confirmAction({
      title: 'Xóa phân hiệu trống?',
      message: `Xác nhận xóa vĩnh viễn phân hiệu "${cp.name}" (${cp.code})? Chỉ xóa được khi chưa có lớp, học sinh và nhân sự.`,
      confirmText: 'Xóa phân hiệu',
      tone: 'danger'
    });
    if (!ok) return;
    setBusyId(targetKey);
    try {
      const res = await deleteSuperAdminSchoolCampus(school._id, targetKey);
      applyResult(res.data?.data || {}, res.data?.message || `Đã xóa phân hiệu "${cp.name}".`);
    } catch (err) {
      notify.error(err.response?.data?.message || 'Không thể xóa phân hiệu này.');
    } finally {
      setBusyId('');
    }
  };

  const submitLock = async (campus) => {
    const reason = lockReason.trim();
    if (reason.length < MIN_REASON_LENGTH) {
      notify.warning(`Vui lòng nhập lý do khóa (tối thiểu ${MIN_REASON_LENGTH} ký tự).`);
      return;
    }
    if (busyId) return;
    setBusyId(campus._id);
    try {
      const res = await setSuperAdminSchoolCampusLock(school._id, campus._id, { locked: true, reason });
      setLockingId('');
      setLockReason('');
      applyResult(res.data?.data || {}, res.data?.message || `Đã khóa phân hiệu "${campus.name}".`);
    } catch (err) {
      notify.error(err.response?.data?.message || 'Không thể khóa phân hiệu.');
    } finally {
      setBusyId('');
    }
  };

  const submitUnlock = async (campus) => {
    if (busyId) return;
    if (isQuotaValid && remainingSlots <= 0) {
      notify.warning(`Đã dùng đủ ${quota}/${quota} phân hiệu. Hãy tăng "Số phân hiệu tối đa" trước.`);
      return;
    }
    const ok = await confirmAction({
      title: 'Mở khóa phân hiệu?',
      message: `Mở khóa "${campus.name}". Tài khoản thuộc phân hiệu này sẽ đăng nhập lại được ngay.`,
      confirmText: 'Mở khóa',
      tone: 'warning'
    });
    if (!ok) return;
    setBusyId(campus._id);
    try {
      const res = await setSuperAdminSchoolCampusLock(school._id, campus._id, { locked: false });
      applyResult(res.data?.data || {}, res.data?.message || `Đã mở khóa phân hiệu "${campus.name}".`);
    } catch (err) {
      notify.error(err.response?.data?.message || 'Không thể mở khóa phân hiệu.');
    } finally {
      setBusyId('');
    }
  };

  const schoolMaxStudents = state.schoolQuotas?.maxStudents || school?.quotas?.maxStudents || 800;
  const schoolMaxStaff = state.schoolQuotas?.maxStaff || school?.quotas?.maxStaff || 200;

  return (
    <div className="sa-tab-body-stack">
      <div className="sa-form-section-card">
        <div className="sa-form-section-head">
          <strong>Hạn mức Phân hiệu của Trường</strong>
          {!disabled && (
            <button
              type="button"
              className="button button-primary"
              style={{ padding: '6px 12px', fontSize: 13 }}
              onClick={() => {
                setShowCreate((v) => !v);
                setEditingId('');
              }}
            >
              <Icon name={showCreate ? 'close' : 'plus'} size={14} />
              {showCreate ? 'Đóng khung tạo' : '+ Tạo Phân hiệu'}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
          <label style={{ flex: '0 1 200px', margin: 0 }}>
            Số phân hiệu tối đa *
            <input
              type="number"
              min={1}
              max={MAX_CAMPUS_QUOTA}
              step={1}
              disabled={disabled}
              value={maxCampuses}
              onChange={(e) => onMaxCampusesChange(e.target.value)}
              style={{ fontSize: 15, fontWeight: 700 }}
            />
          </label>
          <div style={{ fontSize: 13.5, color: '#1f2937', lineHeight: 1.5, paddingBottom: 6 }}>
            Hoạt động: <strong>{state.activeCount}</strong>
            {isQuotaValid && <> / <strong>{quota}</strong> · Còn trống: <strong>{remainingSlots}</strong></>}
            {' · '}Tổng trần trường: <strong>{schoolMaxStudents} HS</strong> · <strong>{schoolMaxStaff} NS</strong>
          </div>
        </div>

        {needToLock > 0 && (
          <div
            role="status"
            style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, border: '1px solid #fcd34d', background: '#fffbeb', color: '#92400e', fontSize: 13.5 }}
          >
            <strong>Cần khóa bớt {needToLock} phân hiệu</strong> trước khi giảm hạn mức xuống {quota}.
          </div>
        )}

        {showCreate && (
          <div
            style={{
              marginTop: 12,
              padding: '12px 14px',
              borderRadius: 12,
              border: '1.5px solid #BCE784',
              background: '#F8FEF1',
              display: 'grid',
              gap: 10
            }}
          >
            <strong style={{ fontSize: 14, color: '#14532D' }}>Mở nhanh Phân hiệu trực thuộc mới</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              <label style={{ margin: 0 }}>
                Tên phân hiệu *
                <input
                  autoFocus
                  value={createForm.name}
                  onChange={(e) => setCreateForm((c) => ({ ...c, name: e.target.value }))}
                  placeholder="VD: Cơ sở 2 - Mỹ Đình"
                />
              </label>
              <label style={{ margin: 0 }}>
                Địa chỉ cơ sở (tùy chọn)
                <input
                  value={createForm.address}
                  onChange={(e) => setCreateForm((c) => ({ ...c, address: e.target.value }))}
                  placeholder="Số nhà, đường, quận (có thể bổ sung sau)"
                />
              </label>
            </div>

            <details style={{ padding: '7px 10px', borderRadius: 9, border: '1px dashed #CBD5E1', background: '#FFFFFF' }}>
              <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 700, color: '#334155' }}>
                Tùy chỉnh mã, SĐT hoặc hạn mức riêng (Mặc định ổn định: 20 lớp · Chung trần HS/NS trường)
              </summary>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 10, marginTop: 9 }}>
                <label style={{ margin: 0 }}>
                  Mã phân hiệu (tự sinh)
                  <input
                    value={createForm.code}
                    maxLength={24}
                    onChange={(e) => setCreateForm((c) => ({ ...c, code: e.target.value.toUpperCase() }))}
                    placeholder="VD: CS2-MY-DINH"
                  />
                </label>
                <label style={{ margin: 0 }}>
                  Số điện thoại cơ sở
                  <input
                    value={createForm.phone}
                    onChange={(e) => setCreateForm((c) => ({ ...c, phone: e.target.value }))}
                    placeholder="VD: 0243 999 8686"
                  />
                </label>
                <label style={{ margin: 0 }}>
                  Số lớp tối đa
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={createForm.maxClassrooms}
                    onChange={(e) => setCreateForm((c) => ({ ...c, maxClassrooms: e.target.value }))}
                  />
                </label>
                <label style={{ margin: 0 }}>
                  Trần HS (0 = chung)
                  <input
                    type="number"
                    min={0}
                    max={schoolMaxStudents}
                    value={createForm.maxStudents}
                    onChange={(e) => setCreateForm((c) => ({ ...c, maxStudents: e.target.value }))}
                  />
                </label>
                <label style={{ margin: 0 }}>
                  Trần NS (0 = chung)
                  <input
                    type="number"
                    min={0}
                    max={schoolMaxStaff}
                    value={createForm.maxStaff}
                    onChange={(e) => setCreateForm((c) => ({ ...c, maxStaff: e.target.value }))}
                  />
                </label>
              </div>
            </details>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <small style={{ color: '#166534', fontWeight: 600 }}>
                {isQuotaValid && state.activeCount >= quota
                  ? `* Đang đạt ${state.activeCount}/${quota} cơ sở — bấm tạo sẽ tự nâng trần lên ${state.activeCount + 1} cơ sở.`
                  : '* Chỉ cần nhập Tên phân hiệu để khởi tạo ngay.'}
              </small>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={creating}
                  onClick={() => setShowCreate(false)}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  disabled={creating}
                  onClick={handleCreateCampus}
                >
                  <Icon name="check" size={14} /> {creating ? 'Đang tạo…' : '+ Mở Phân hiệu'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="sa-form-section-card">
        <div className="sa-form-section-head">
          <strong>Danh sách Phân hiệu ({state.campuses.length})</strong>
          <button type="button" className="sa-link-inline-btn" data-no-progress="true" onClick={loadCampuses} disabled={state.loading}>
            <Icon name="refresh" size={13} /> Tải lại
          </button>
        </div>

        {state.loading && <p style={{ fontSize: 14, color: '#475569' }}>Đang tải danh sách phân hiệu…</p>}
        {!state.loading && state.error && (
          <div className="form-error" role="alert" data-toast="off" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
            <span>{state.error}</span>
            <button type="button" className="button button-secondary" onClick={loadCampuses}>Thử lại</button>
          </div>
        )}

        {!state.loading && !state.error && (
          <div style={{ display: 'grid', gap: 10 }}>
            {state.campuses.map((campus) => {
              const st = statusOf(campus);
              const keyId = campus._id || campus.code;
              const isLockingThis = lockingId && lockingId === campus._id;
              const isEditingThis = editingId && editingId === keyId;
              const isBusy = busyId === keyId || busyId === campus._id;
              const isMain = String(campus.code || '').toUpperCase() === 'CS-CHINH';
              const isEmpty =
                !isMain &&
                (campus.classroomCount || 0) === 0 &&
                (campus.studentCount || 0) === 0 &&
                (campus.staffCount || 0) === 0;

              return (
                <div key={keyId} style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '11px 14px', background: '#fff' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center' }}>
                        <strong style={{ fontSize: 15, color: '#0f172a' }}>{campus.name}</strong>
                        {campus.code && <code style={{ fontSize: 12 }}>{campus.code}</code>}
                        <span style={{ padding: '2px 9px', borderRadius: 999, fontSize: 12, fontWeight: 800, color: st.color, background: st.bg }}>
                          {st.label}
                        </span>
                      </div>
                      <small style={{ display: 'block', marginTop: 4, fontSize: 12.8, color: '#334155' }}>
                        Lớp: <strong>{campus.classroomCount || 0}/{campus.maxClassrooms || 20}</strong>
                        {' · '}HS: <strong>{campus.studentCount || 0}{campus.maxStudents > 0 ? `/${campus.maxStudents}` : ''}</strong>
                        {' · '}NS: <strong>{campus.staffCount || 0}{campus.maxStaff > 0 ? `/${campus.maxStaff}` : ''}</strong>
                        {campus.campusAdmin ? ` · Admin PH: @${campus.campusAdmin.username}` : ''}
                        {campus.vicePrincipal ? ` · Phó PT: @${campus.vicePrincipal.username}` : ''}
                      </small>
                      {campus.platformLocked && campus.platformLockReason && (
                        <small style={{ display: 'block', marginTop: 3, fontSize: 12.5, color: '#b91c1c', fontWeight: 600 }}>
                          Lý do khóa: {campus.platformLockReason}
                        </small>
                      )}
                    </div>

                    {!disabled && !isLockingThis && !isEditingThis && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ padding: '5px 10px', fontSize: 12.5 }}
                          disabled={Boolean(busyId)}
                          onClick={() => startEditCampus(campus)}
                        >
                          <Icon name="edit" size={13} /> Hạn mức &amp; Sửa
                        </button>
                        {Boolean(campus._id) && (
                          campus.platformLocked || !campus.isActive ? (
                            <button
                              type="button"
                              className="button button-primary"
                              style={{ padding: '5px 10px', fontSize: 12.5 }}
                              disabled={isBusy}
                              onClick={() => submitUnlock(campus)}
                            >
                              <Icon name="unlock" size={14} /> Mở khóa
                            </button>
                          ) : !isMain ? (
                            <button
                              type="button"
                              className="button button-danger"
                              style={{ padding: '5px 10px', fontSize: 12.5 }}
                              disabled={Boolean(busyId)}
                              onClick={() => {
                                setLockingId(campus._id);
                                setLockReason('');
                              }}
                            >
                              <Icon name="lock" size={14} /> Khóa
                            </button>
                          ) : null
                        )}
                        {isEmpty && (
                          <button
                            type="button"
                            className="button button-danger"
                            style={{ padding: '5px 10px', fontSize: 12.5 }}
                            disabled={Boolean(busyId)}
                            onClick={() => handleDeleteCampus(campus)}
                          >
                            Xóa
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {isEditingThis && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px dashed #cbd5e1', display: 'grid', gap: 8 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                        <label style={{ margin: 0 }}>
                          Tên phân hiệu *
                          <input
                            value={editForm.name}
                            onChange={(e) => setEditForm((c) => ({ ...c, name: e.target.value }))}
                          />
                        </label>
                        <label style={{ margin: 0 }}>
                          Số lớp tối đa
                          <input
                            type="number"
                            min={Math.max(1, campus.classroomCount || 1)}
                            max={200}
                            value={editForm.maxClassrooms}
                            onChange={(e) => setEditForm((c) => ({ ...c, maxClassrooms: e.target.value }))}
                          />
                        </label>
                        <label style={{ margin: 0 }}>
                          Hạn mức HS (0 = chung)
                          <input
                            type="number"
                            min={0}
                            max={schoolMaxStudents}
                            value={editForm.maxStudents}
                            onChange={(e) => setEditForm((c) => ({ ...c, maxStudents: e.target.value }))}
                          />
                        </label>
                        <label style={{ margin: 0 }}>
                          Hạn mức NS (0 = chung)
                          <input
                            type="number"
                            min={0}
                            max={schoolMaxStaff}
                            value={editForm.maxStaff}
                            onChange={(e) => setEditForm((c) => ({ ...c, maxStaff: e.target.value }))}
                          />
                        </label>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                        <label style={{ margin: 0 }}>
                          Điện thoại cơ sở
                          <input
                            value={editForm.phone}
                            onChange={(e) => setEditForm((c) => ({ ...c, phone: e.target.value }))}
                          />
                        </label>
                        <label style={{ margin: 0 }}>
                          Địa chỉ cơ sở
                          <input
                            value={editForm.address}
                            onChange={(e) => setEditForm((c) => ({ ...c, address: e.target.value }))}
                          />
                        </label>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={isBusy}
                          onClick={() => setEditingId('')}
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          className="button button-primary"
                          disabled={isBusy}
                          onClick={() => handleSaveEditCampus(campus)}
                        >
                          {isBusy ? 'Đang lưu…' : 'Lưu hạn mức'}
                        </button>
                      </div>
                    </div>
                  )}

                  {isLockingThis && (
                    <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                      <label style={{ margin: 0 }}>
                        Lý do khóa phân hiệu *
                        <input
                          autoFocus
                          maxLength={MAX_REASON_LENGTH}
                          value={lockReason}
                          placeholder="VD: Giảm gói cấp phép phân hiệu"
                          onChange={(e) => setLockReason(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              submitLock(campus);
                            }
                          }}
                        />
                      </label>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        <button type="button" className="button button-secondary" disabled={isBusy} onClick={() => setLockingId('')}>
                          Hủy
                        </button>
                        <button
                          type="button"
                          className="button button-danger"
                          disabled={isBusy || lockReason.trim().length < MIN_REASON_LENGTH}
                          onClick={() => submitLock(campus)}
                        >
                          {isBusy ? 'Đang khóa…' : `Xác nhận khóa "${campus.name}"`}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
