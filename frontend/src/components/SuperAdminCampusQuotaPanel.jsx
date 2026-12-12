import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon';
import { getSuperAdminSchoolCampuses, setSuperAdminSchoolCampusLock } from '../api/multiSchool';
import { confirmAction } from '../utils/confirmDialog';
import { notify } from '../utils/toast';

const MIN_REASON_LENGTH = 5;
const MAX_REASON_LENGTH = 300;
const MAX_CAMPUS_QUOTA = 100;

const statusOf = (campus) => {
  if (campus.platformLocked) return { label: 'Bị khóa', color: '#b91c1c', bg: '#fee2e2' };
  if (!campus.isActive) return { label: 'Trường tự ngưng', color: '#92400e', bg: '#fef3c7' };
  return { label: 'Đang hoạt động', color: '#166534', bg: '#dcfce7' };
};

/**
 * Tab "Phân hiệu" trong modal Cấu hình trường (SuperAdmin):
 * - Đặt số phân hiệu tối đa được phép.
 * - Xem từng phân hiệu (nhân sự, lớp) và Khóa / Mở khóa ngay.
 *
 * Quy tắc hiển thị khi GIẢM hạn mức: nếu số phân hiệu đang hoạt động > hạn mức mới, hiện cảnh báo
 * "cần khóa bớt N phân hiệu" — backend cũng chặn lưu cho tới khi khóa đủ.
 *
 * @param {object} props
 * @param {object} props.school - Trường đang cấu hình (cần `_id`).
 * @param {number|string} props.maxCampuses - Giá trị hạn mức đang nhập trên form.
 * @param {(value: string) => void} props.onMaxCampusesChange
 * @param {boolean} [props.disabled]
 * @param {(data: { campuses: object[], activeCount: number }) => void} [props.onCampusesChanged]
 */
export default function SuperAdminCampusQuotaPanel({ school, maxCampuses, onMaxCampusesChange, disabled = false, onCampusesChanged }) {
  const [state, setState] = useState({ loading: true, error: '', campuses: [], activeCount: 0 });
  const [lockingId, setLockingId] = useState('');
  const [lockReason, setLockReason] = useState('');
  const [busyId, setBusyId] = useState('');

  const loadCampuses = useCallback(async () => {
    if (!school?._id) return;
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    try {
      const res = await getSuperAdminSchoolCampuses(school._id);
      const data = res.data?.data || {};
      setState({ loading: false, error: '', campuses: data.campuses || [], activeCount: data.activeCount || 0 });
    } catch (err) {
      setState((prev) => ({
        ...prev,
        loading: false,
        error: err.response?.data?.message || 'Chưa tải được danh sách phân hiệu. Bấm "Tải lại" để thử lại.'
      }));
    }
  }, [school?._id]);

  useEffect(() => {
    loadCampuses();
  }, [loadCampuses]);

  const quota = Number(maxCampuses);
  const isQuotaValid = Number.isInteger(quota) && quota >= 1 && quota <= MAX_CAMPUS_QUOTA;
  const needToLock = isQuotaValid ? Math.max(0, state.activeCount - quota) : 0;
  const remainingSlots = isQuotaValid ? Math.max(0, quota - state.activeCount) : 0;

  const applyResult = (data, message) => {
    setState({ loading: false, error: '', campuses: data.campuses || [], activeCount: data.activeCount || 0 });
    notify.success(message);
    onCampusesChanged?.(data);
  };

  const submitLock = async (campus) => {
    const reason = lockReason.trim();
    if (reason.length < MIN_REASON_LENGTH) {
      notify.warning(`Vui lòng nhập lý do khóa phân hiệu (tối thiểu ${MIN_REASON_LENGTH} ký tự).`);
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
      notify.error(err.response?.data?.message || 'Không thể khóa phân hiệu. Vui lòng thử lại.');
    } finally {
      setBusyId('');
    }
  };

  const submitUnlock = async (campus) => {
    if (busyId) return;
    if (isQuotaValid && remainingSlots <= 0) {
      notify.warning(`Đã dùng đủ ${quota}/${quota} phân hiệu. Hãy tăng "Số phân hiệu tối đa" và bấm Lưu cấu hình trước, hoặc khóa phân hiệu khác.`);
      return;
    }
    const ok = await confirmAction({
      title: 'Mở khóa phân hiệu?',
      message: `Mở khóa "${campus.name}". Nhân sự thuộc phân hiệu này sẽ đăng nhập lại được ngay.`,
      confirmText: 'Mở khóa',
      tone: 'warning'
    });
    if (!ok) return;
    setBusyId(campus._id);
    try {
      const res = await setSuperAdminSchoolCampusLock(school._id, campus._id, { locked: false });
      applyResult(res.data?.data || {}, res.data?.message || `Đã mở khóa phân hiệu "${campus.name}".`);
    } catch (err) {
      notify.error(err.response?.data?.message || 'Không thể mở khóa phân hiệu. Vui lòng thử lại.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="sa-tab-body-stack">
      <div className="sa-form-section-card">
        <div className="sa-form-section-head">
          <strong>Số phân hiệu được phép</strong>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
          <label style={{ flex: '0 1 220px' }}>
            Số phân hiệu tối đa *
            <input
              type="number"
              min={1}
              max={MAX_CAMPUS_QUOTA}
              step={1}
              disabled={disabled}
              value={maxCampuses}
              onChange={(e) => onMaxCampusesChange(e.target.value)}
              style={{ fontSize: 16, fontWeight: 700 }}
            />
          </label>
          <div style={{ fontSize: 15, color: '#1f2937', lineHeight: 1.5, paddingBottom: 6 }}>
            Đang hoạt động: <strong>{state.activeCount}</strong>
            {isQuotaValid && <> / <strong>{quota}</strong> · Còn trống: <strong>{remainingSlots}</strong></>}
          </div>
        </div>

        {!isQuotaValid && (
          <p style={{ margin: '10px 0 0', color: '#b91c1c', fontSize: 14.5, fontWeight: 700 }}>
            Nhập số nguyên từ 1 đến {MAX_CAMPUS_QUOTA}.
          </p>
        )}
        {needToLock > 0 && (
          <div
            role="status"
            style={{ marginTop: 12, padding: '12px 14px', borderRadius: 12, border: '1px solid #fcd34d', background: '#fffbeb', color: '#92400e', fontSize: 14.5, lineHeight: 1.55 }}
          >
            <strong>Cần khóa bớt {needToLock} phân hiệu</strong> trước khi giảm còn {quota}. Chọn phân hiệu ít dùng nhất bên dưới và bấm <strong>Khóa</strong>.
          </div>
        )}
      </div>

      <div className="sa-form-section-card">
        <div className="sa-form-section-head">
          <strong>Danh sách phân hiệu ({state.campuses.length})</strong>
          <button type="button" className="sa-link-inline-btn" data-no-progress="true" onClick={loadCampuses} disabled={state.loading}>
            <Icon name="refresh" size={13} /> Tải lại
          </button>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 13.5, color: '#475569', lineHeight: 1.5 }}>
          Khóa phân hiệu: nhân sự thuộc phân hiệu đó bị đăng xuất ngay. Admin trường và Hiệu trưởng vẫn vào được để chuyển lớp, nhân sự.
        </p>

        {state.loading && <p style={{ fontSize: 14.5, color: '#475569' }}>Đang tải danh sách phân hiệu…</p>}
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
              const isLockingThis = lockingId && lockingId === campus._id;
              const isBusy = busyId === campus._id;
              const canAct = Boolean(campus._id) && !disabled;
              return (
                <div key={campus._id || campus.code} style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '12px 14px', background: '#fff' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                        <strong style={{ fontSize: 15.5, color: '#0f172a' }}>{campus.name}</strong>
                        {campus.code && <code style={{ fontSize: 12.5 }}>{campus.code}</code>}
                        <span style={{ padding: '2px 10px', borderRadius: 999, fontSize: 13, fontWeight: 800, color: st.color, background: st.bg }}>{st.label}</span>
                      </div>
                      <small style={{ display: 'block', marginTop: 4, fontSize: 13.5, color: '#475569' }}>
                        {campus.staffCount} nhân sự · {campus.classroomCount} lớp{campus.address ? ` · ${campus.address}` : ''}
                      </small>
                      {campus.platformLocked && campus.platformLockReason && (
                        <small style={{ display: 'block', marginTop: 4, fontSize: 13.5, color: '#b91c1c', fontWeight: 600 }}>
                          Lý do khóa: {campus.platformLockReason}
                        </small>
                      )}
                    </div>
                    {canAct && !isLockingThis && (
                      campus.platformLocked || !campus.isActive ? (
                        <button type="button" className="button button-primary" disabled={isBusy} onClick={() => submitUnlock(campus)}>
                          <Icon name="unlock" size={15} /> {isBusy ? 'Đang mở…' : 'Mở khóa'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="button button-danger"
                          disabled={Boolean(busyId)}
                          onClick={() => {
                            setLockingId(campus._id);
                            setLockReason('');
                          }}
                        >
                          <Icon name="lock" size={15} /> Khóa
                        </button>
                      )
                    )}
                  </div>

                  {isLockingThis && (
                    <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                      <label style={{ margin: 0 }}>
                        Lý do khóa phân hiệu *
                        <input
                          autoFocus
                          maxLength={MAX_REASON_LENGTH}
                          value={lockReason}
                          placeholder="VD: Giảm gói cấp phép từ 3 xuống 2 phân hiệu"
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

