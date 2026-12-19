/**
 * @fileoverview Hộp thoại Quẹt / Gán Thẻ từ RFID (`attendanceCardId`) cho Học sinh mầm non.
 *
 * Hỗ trợ:
 * - Tự động đặt con trỏ (auto-focus) để nhân viên chỉ cần đặt thẻ từ của học sinh lên đầu đọc USB RFID
 *   (đầu đọc tự gõ mã UID thẻ + phím Enter) hoặc nhập tay mã in trên thẻ.
 * - Tùy chọn đẩy đồng bộ ngay mã thẻ xuống Máy chấm công Hikvision của phân hiệu.
 * - Hỗ trợ gỡ thẻ cũ khi học sinh làm mất thẻ để cấp thẻ mới an toàn.
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icon';
import { updateStudentAttendanceCard } from '../../api/timekeeping';

/**
 * Modal gán hoặc đổi thẻ từ điểm danh / đón trả cho học sinh.
 *
 * @param {Object} props - Thuộc tính điều khiển.
 * @param {Object|null} props.studentTarget - Đối tượng học sinh `{ subjectId, fullName, personCode, roleOrClassLabel, campus, attendanceCardId }`.
 * @param {boolean} [props.canSyncDevice=false] - Trường đã kết nối máy chấm công để đồng bộ ngay hay chưa.
 * @param {Function} props.onClose - Đóng hộp thoại.
 * @param {Function} [props.onSaved] - Callback sau khi lưu thành công `(updatedData, shouldPushToDevice) => Promise<void>|void`.
 */
export default function StudentRfidAssignModal({
  studentTarget,
  canSyncDevice = false,
  onClose,
  onSaved
}) {
  const inputRef = useRef(null);
  const [cardCode, setCardCode] = useState(() => String(studentTarget?.attendanceCardId || ''));
  const [pushImmediately, setPushImmediately] = useState(Boolean(canSyncDevice));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      }
    }, 40);
    return () => window.clearTimeout(timer);
  }, []);

  if (!studentTarget) return null;

  const targetStudentId = studentTarget.subjectId || studentTarget._id;

  const handleSaveCard = async (overrideCode = null) => {
    if (saving || !targetStudentId) return;
    const rawValue = overrideCode !== null ? overrideCode : cardCode;
    const cleanCard = String(rawValue || '').replace(/\s+/g, '').trim().toUpperCase();

    if (overrideCode === null && !cleanCard) {
      setError('Vui lòng đưa thẻ từ vào đầu đọc USB hoặc nhập mã số thẻ từ của học sinh.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await updateStudentAttendanceCard(targetStudentId, cleanCard);
      const updated = res.data?.data || { attendanceCardId: cleanCard };
      await onSaved?.(updated, Boolean(cleanCard && pushImmediately && canSyncDevice), res.data?.message);
      onClose?.();
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Không thể lưu mã thẻ từ cho học sinh.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="account-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose?.();
      }}
      style={{ zIndex: 2350 }}
    >
      <form
        className="account-modal-card student-form"
        style={{ width: 'min(490px, 95vw)', padding: '20px 22px' }}
        onSubmit={(e) => {
          e.preventDefault();
          void handleSaveCard(null);
        }}
      >
        <div
          className="card-heading"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
            flexWrap: 'nowrap',
            paddingBottom: 12,
            marginBottom: 14
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <p className="card-kicker" style={{ margin: 0 }}>
              THẺ TỪ ĐIỂM DANH &amp; ĐÓN TRẢ HỌC SINH
            </p>
            <h2 style={{ margin: '3px 0 4px', fontSize: 18 }}>
              {studentTarget.fullName}
            </h2>
            <p style={{ margin: 0, fontSize: 12.8, color: '#475569' }}>
              Mã HS: <strong>{studentTarget.personCode || studentTarget.studentCode || '—'}</strong>
              {studentTarget.roleOrClassLabel || studentTarget.currentClassName
                ? ` • Lớp ${studentTarget.roleOrClassLabel || studentTarget.currentClassName}`
                : ''}
            </p>
          </div>

          <button
            type="button"
            className="button button-secondary modal-close-btn"
            style={{ width: 36, height: 36, minHeight: 36, padding: 0, flexShrink: 0 }}
            disabled={saving}
            onClick={onClose}
            aria-label="Đóng"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div
          style={{
            padding: '10px 12px',
            borderRadius: 10,
            background: '#F4FBE9',
            border: '1px solid #C6E3B5',
            fontSize: 12.6,
            color: '#1E3A28',
            lineHeight: 1.5,
            marginBottom: 14
          }}
        >
          <strong>Hướng dẫn nhanh:</strong> Đặt thẻ từ của học sinh lên đầu đọc thẻ USB (mã sẽ tự điền và lưu ngay) hoặc gõ mã số in trên thẻ từ. Học sinh sử dụng <strong>Thẻ từ</strong> để quẹt điểm danh &amp; đón trả an toàn, không cần chụp khuôn mặt.
        </div>

        {error && (
          <div className="form-error" role="alert" style={{ marginBottom: 12 }}>
            {error}
          </div>
        )}

        <label style={{ display: 'block', fontWeight: 700, fontSize: 13.5, color: '#0f172a' }}>
          Mã thẻ từ RFID / Mifare *
          <input
            ref={inputRef}
            type="text"
            value={cardCode}
            maxLength={40}
            disabled={saving}
            onChange={(e) => {
              setCardCode(e.target.value.toUpperCase());
              if (error) setError('');
            }}
            placeholder="Đưa thẻ vào đầu đọc hoặc nhập mã (VD: 0008451923)"
            style={{ marginTop: 6, width: '100%', fontWeight: 700, letterSpacing: '0.03em' }}
          />
        </label>

        {canSyncDevice && (
          <label
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              marginTop: 12,
              fontSize: 12.8,
              fontWeight: 600,
              color: '#1E462A',
              cursor: 'pointer'
            }}
          >
            <input
              type="checkbox"
              checked={pushImmediately}
              onChange={(e) => setPushImmediately(e.target.checked)}
              style={{ width: 15, height: 15, minHeight: 15, margin: 0, accentColor: '#1F7337' }}
            />
            <span>Đồng bộ mã thẻ từ xuống Máy chấm công của phân hiệu ngay sau khi lưu</span>
          </label>
        )}

        <div
          className="form-actions"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginTop: 18,
            paddingTop: 14
          }}
        >
          <div>
            {studentTarget.attendanceCardId && (
              <button
                type="button"
                className="button button-secondary"
                disabled={saving}
                onClick={() => void handleSaveCard('')}
                style={{ color: '#be123c', borderColor: '#fecdd3', background: '#fff1f2', fontSize: 12.5 }}
              >
                Gỡ thẻ cũ
              </button>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="button button-secondary" disabled={saving} onClick={onClose}>
              Hủy
            </button>
            <button type="submit" className="button button-primary" disabled={saving}>
              <Icon name="card" size={15} />
              <span>{saving ? 'Đang lưu thẻ...' : 'Lưu mã thẻ từ'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
}
