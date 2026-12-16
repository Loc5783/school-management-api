import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import AccountStatusBadge from '../../../components/AccountStatusBadge';
import Icon from '../../../components/Icon';
import { POSITION_LABELS } from '../../../utils/roleWorkspaceConfig';
import {
  DEFAULT_CAMPUS,
  extractStaleTeacherEntries,
  matchTeacherCandidateSearch,
  normalizeCampusKey
} from '../utils/teacherCandidateFilters';

/**
 * Hộp thoại phân công 1 Giáo viên Chủ nhiệm chính & Không giới hạn Giáo viên Phụ lớp / Bảo mẫu / GV Bộ môn.
 * Tự động lọc ưu tiên nhân sự đúng Phân hiệu của lớp và cảnh báo minh bạch các lớp đang đứng.
 */
export default function ClassroomTeacherAssignModal({
  teacherAssignment,
  setTeacherAssignment,
  teacherAccounts,
  activeTeacherIdSet,
  isBranchLocked,
  assigningTeacher,
  error,
  onClose,
  onSubmit
}) {
  const [homeroomDropdownOpen, setHomeroomDropdownOpen] = useState(false);
  const [homeroomSearch, setHomeroomSearch] = useState('');
  const [supportSearch, setSupportSearch] = useState('');
  const [showCrossCampus, setShowCrossCampus] = useState(false);

  const classroom = teacherAssignment?.classroom;
  const classCampusName = classroom?.campus || DEFAULT_CAMPUS;
  const classCampusKey = normalizeCampusKey(classCampusName);

  const campusScopedTeachers = useMemo(() => {
    if (!classroom) return [];
    if (!isBranchLocked && showCrossCampus) return teacherAccounts;
    return teacherAccounts.filter((t) => {
      const tid = String(t._id);
      const isPicked =
        tid === String(teacherAssignment?.teacherId || '') ||
        (teacherAssignment?.supportTeacherIds || []).includes(tid);
      return isPicked || normalizeCampusKey(t.campus) === classCampusKey;
    });
  }, [classroom, teacherAccounts, isBranchLocked, showCrossCampus, classCampusKey, teacherAssignment]);

  const otherCampusCount = useMemo(
    () => teacherAccounts.filter((t) => normalizeCampusKey(t.campus) !== classCampusKey).length,
    [teacherAccounts, classCampusKey]
  );

  if (!teacherAssignment || !classroom) return null;

  const selectedHomeroom = teacherAccounts.find(
    (t) => String(t._id) === String(teacherAssignment.teacherId || '')
  );
  const { staleHomeroomInfo, staleSupportEntries } = extractStaleTeacherEntries({
    classroom,
    teacherAssignment,
    selectedHomeroom,
    activeTeacherIdSet
  });

  const filteredHomeroomOptions = campusScopedTeachers.filter((t) =>
    matchTeacherCandidateSearch(homeroomSearch, t)
  );
  const filteredSupportOptions = campusScopedTeachers
    .filter((t) => String(t._id) !== String(teacherAssignment.teacherId || ''))
    .filter((t) => matchTeacherCandidateSearch(supportSearch, t));

  const supportIds = teacherAssignment.supportTeacherIds || [];
  const toggleSupport = (tid) => {
    const checked = supportIds.includes(tid);
    setTeacherAssignment((curr) => ({
      ...curr,
      supportTeacherIds: checked
        ? (curr.supportTeacherIds || []).filter((x) => x !== tid)
        : [...(curr.supportTeacherIds || []), tid]
    }));
  };

  return createPortal(
    <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !assigningTeacher) onClose(); }}>
      <form className="content-card classroom-form classroom-modal" style={{ width: 'min(680px, 96vw)' }} onSubmit={onSubmit}>
        <div className="card-heading">
          <div>
            <p className="card-kicker">PHÂN CÔNG ĐỘI NGŨ ĐỨNG LỚP · {classCampusName.toUpperCase()}</p>
            <h2>{classroom.name}{classroom.fullName ? ` — ${classroom.fullName}` : ''}</h2>
            <p>1 Giáo viên Chủ nhiệm chính (cố định 1 lớp/năm học) + Nhiều Giáo viên phụ / Bảo mẫu / GV Bộ môn.</p>
          </div>
          <button className="button button-secondary" type="button" onClick={onClose} disabled={assigningTeacher}>Đóng</button>
        </div>

        {error && <div className="form-error classroom-modal-error" role="alert">{error}</div>}

        {!isBranchLocked && otherCampusCount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '9px 13px', borderRadius: 10, background: '#FAF4E4', border: '1px solid #E5D7B8', fontSize: 13 }}>
            <span>Đang hiển thị giáo viên thuộc <strong>{classCampusName}</strong>{showCrossCampus ? ` và ${otherCampusCount} giáo viên cơ sở khác` : ''}.</span>
            <button type="button" className="button button-secondary button-sm" onClick={() => setShowCrossCampus((v) => !v)}>
              {showCrossCampus ? 'Chỉ hiện cùng cơ sở' : `+ Điều động liên cơ sở (${otherCampusCount})`}
            </button>
          </div>
        )}

        {/* 1. GIÁO VIÊN CHỦ NHIỆM CHÍNH */}
        <div style={{ marginTop: 12, marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong style={{ fontSize: 14, color: '#143321' }}>1. Giáo viên Chủ nhiệm chính (Tối đa 1 người)</strong>
            {(selectedHomeroom || staleHomeroomInfo) && (
              <button
                type="button"
                className="button button-danger button-sm"
                onClick={() => {
                  setTeacherAssignment((curr) => ({ ...curr, teacherId: '' }));
                  setHomeroomDropdownOpen(false);
                }}
              >
                Gỡ GVCN
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setHomeroomDropdownOpen((open) => !open)}
            style={{
              width: '100%', minHeight: 50, padding: '10px 14px', borderRadius: 12,
              border: homeroomDropdownOpen ? '2px solid #1E6F36' : '1.5px solid #CEBB8E',
              background: '#FAF3E0', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              gap: 10, cursor: 'pointer', textAlign: 'left'
            }}
          >
            {selectedHomeroom ? (
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0F172A' }}>
                  {selectedHomeroom.profile?.fullName || selectedHomeroom.username}
                </div>
                <div style={{ fontSize: 12.5, color: '#475569' }}>
                  {POSITION_LABELS[selectedHomeroom.position] || 'Giáo viên'} · {selectedHomeroom.campus || DEFAULT_CAMPUS} ·{' '}
                  {selectedHomeroom.hasAccount === false ? `Mã NV: ${selectedHomeroom.employeeCode}` : `@${selectedHomeroom.username}`}
                </div>
              </div>
            ) : staleHomeroomInfo ? (
              <div style={{ color: '#991B1B', fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span>{staleHomeroomInfo.name}</span>
                <AccountStatusBadge status={staleHomeroomInfo.status} compact />
                <span>— Hãy chọn GVCN mới hoặc bấm Gỡ GVCN</span>
              </div>
            ) : (
              <span style={{ fontSize: 14, color: '#64748B', fontWeight: 600 }}>-- Bấm chọn 1 Giáo viên chủ nhiệm chính --</span>
            )}
            <Icon name={homeroomDropdownOpen ? 'chevronUp' : 'chevronDown'} size={18} />
          </button>

          {homeroomDropdownOpen && (
            <div style={{ marginTop: 6, borderRadius: 12, border: '1.5px solid #CEBB8E', background: '#FFFBF0', boxShadow: '0 12px 28px rgba(20, 51, 33, 0.12)', overflow: 'hidden' }}>
              <div style={{ padding: '8px 12px', borderBottom: '1px solid #EAE2CE', background: '#FAF4E4', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Icon name="search" size={16} />
                <input
                  type="text"
                  autoFocus
                  value={homeroomSearch}
                  onChange={(e) => setHomeroomSearch(e.target.value)}
                  placeholder="Tìm GV chủ nhiệm theo tên, mã NV, @username..."
                  style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: 14, minHeight: 34, padding: 0 }}
                />
              </div>
              <div style={{ maxHeight: 220, overflowY: 'auto', padding: 6, display: 'grid', gap: 4 }}>
                <button
                  type="button"
                  onClick={() => { setTeacherAssignment((curr) => ({ ...curr, teacherId: '' })); setHomeroomDropdownOpen(false); }}
                  style={{ padding: '8px 12px', borderRadius: 9, border: 'none', background: !teacherAssignment.teacherId ? '#F3EFE2' : 'transparent', textAlign: 'left', fontWeight: 600, fontSize: 13 }}
                >
                  — Để trống (Chưa phân công GV chủ nhiệm) —
                </button>
                {filteredHomeroomOptions.map((teacher) => {
                  const tid = String(teacher._id);
                  const isSelected = tid === String(teacherAssignment.teacherId || '');
                  const busyHomeroom =
                    teacher.currentHomeroomClass && String(teacher.currentHomeroomClass._id) !== String(classroom._id)
                      ? teacher.currentHomeroomClass
                      : null;
                  const otherSupports = (teacher.currentSupportClasses || []).filter((c) => String(c._id) !== String(classroom._id));
                  return (
                    <button
                      key={tid}
                      type="button"
                      disabled={Boolean(busyHomeroom)}
                      onClick={() => {
                        if (busyHomeroom) return;
                        setTeacherAssignment((curr) => ({
                          ...curr,
                          teacherId: tid,
                          supportTeacherIds: (curr.supportTeacherIds || []).filter((id) => id !== tid)
                        }));
                        setHomeroomDropdownOpen(false);
                      }}
                      style={{
                        padding: '9px 12px', borderRadius: 10, textAlign: 'left',
                        border: isSelected ? '1.5px solid #1E6F36' : '1px solid transparent',
                        background: isSelected ? '#EAF7DC' : busyHomeroom ? '#F8F6F0' : 'transparent',
                        opacity: busyHomeroom ? 0.62 : 1,
                        cursor: busyHomeroom ? 'not-allowed' : 'pointer',
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0F172A' }}>
                          {teacher.profile?.fullName || teacher.username}
                        </div>
                        <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                          <strong style={{ color: '#1E6F36' }}>{POSITION_LABELS[teacher.position] || 'Giáo viên'}</strong>
                          {' · '}{teacher.campus || DEFAULT_CAMPUS}
                          {busyHomeroom && (
                            <span style={{ color: '#B45309', fontWeight: 700 }}> · Đã CN lớp {busyHomeroom.name}</span>
                          )}
                          {!busyHomeroom && otherSupports.length > 0 && (
                            <span style={{ color: '#25633B', fontWeight: 600 }}> · Đang phụ {otherSupports.length} lớp ({otherSupports.map((c) => c.name).join(', ')})</span>
                          )}
                        </div>
                      </div>
                      {isSelected && <Icon name="check" size={18} />}
                    </button>
                  );
                })}
                {filteredHomeroomOptions.length === 0 && (
                  <div style={{ padding: 14, textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                    Không tìm thấy giáo viên phù hợp trong cơ sở này.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 2. GIÁO VIÊN PHỤ LỚP / BẢO MẪU / GV BỘ MÔN */}
        <div style={{ padding: '14px 16px', borderRadius: 14, background: '#FAF4E4', border: '1px solid #E2D5B5' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <div>
              <strong style={{ fontSize: 14, color: '#143321' }}>
                2. Giáo viên phụ lớp / Bảo mẫu / GV Bộ môn ({supportIds.length} đã chọn)
              </strong>
              <small style={{ display: 'block', fontSize: 12, color: '#5C5340', marginTop: 2 }}>
                Có thể chọn nhiều giáo viên phụ; 1 giáo viên phụ/bộ môn được hỗ trợ nhiều lớp.
              </small>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#FAF3E0', border: '1.5px solid #CEBB8E', borderRadius: 9, padding: '4px 10px' }}>
              <Icon name="search" size={14} />
              <input
                type="text"
                value={supportSearch}
                onChange={(e) => setSupportSearch(e.target.value)}
                placeholder="Tìm GV phụ / Bảo mẫu..."
                style={{ border: 'none', outline: 'none', fontSize: 13, width: 175, minHeight: 30, padding: 0, background: 'transparent' }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 8, maxHeight: 210, overflowY: 'auto', paddingRight: 2 }}>
            {staleSupportEntries.map((stale) => (
              <button
                key={stale.id}
                type="button"
                onClick={() => toggleSupport(stale.id)}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: '9px 12px', borderRadius: 10, border: '1.5px solid #DC2626', background: '#FEF2F2', color: '#991B1B', fontSize: 13, fontWeight: 700 }}
              >
                <span>{stale.name}</span>
                <span>× Gỡ</span>
              </button>
            ))}
            {filteredSupportOptions.map((teacher) => {
              const tid = String(teacher._id);
              const checked = supportIds.includes(tid);
              const busyHomeroom =
                teacher.currentHomeroomClass && String(teacher.currentHomeroomClass._id) !== String(classroom._id)
                  ? teacher.currentHomeroomClass
                  : null;
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() => toggleSupport(tid)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', minHeight: 46,
                    borderRadius: 10, textAlign: 'left', cursor: 'pointer',
                    border: checked ? '1.5px solid #1E6F36' : '1.5px solid #CEBB8E',
                    background: checked ? '#EAF7DC' : '#FAF3E0',
                    color: checked ? '#143321' : '#1E293B'
                  }}
                >
                  <Icon name={checked ? 'check' : 'plus'} size={15} />
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <strong style={{ display: 'block', fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {teacher.profile?.fullName || teacher.username}
                    </strong>
                    <small style={{ display: 'block', fontSize: 11.5, opacity: 0.85 }}>
                      {POSITION_LABELS[teacher.position] || 'Giáo viên'}
                      {busyHomeroom ? ` · CN ${busyHomeroom.name}` : ` · ${teacher.campus || DEFAULT_CAMPUS}`}
                    </small>
                  </span>
                </button>
              );
            })}
            {filteredSupportOptions.length === 0 && (
              <small className="field-help" style={{ gridColumn: '1 / -1', margin: 0 }}>
                Không có thêm giáo viên phụ lớp nào khớp bộ lọc hiện tại.
              </small>
            )}
          </div>
        </div>

        <div className="form-actions" style={{ marginTop: 16 }}>
          <button className="button button-secondary" type="button" onClick={onClose} disabled={assigningTeacher}>
            Hủy
          </button>
          <button className="button button-primary" disabled={assigningTeacher}>
            {assigningTeacher
              ? 'Đang lưu...'
              : `Lưu phân công (${teacherAssignment.teacherId ? '1 GVCN' : '0 GVCN'} · ${supportIds.length} GV phụ)`}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
