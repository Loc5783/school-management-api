import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import api from '../api/axiosConfig';
import { confirmAction } from '../utils/confirmDialog';
import { formatPickerRelationLabel } from '../utils/preschoolOptions';
import {
  normalizeAllergiesDeclaration,
  normalizeMedicalDeclaration
} from '../utils/healthDeclarationNormalizer';

const labels = {
  fullName: 'Họ và tên',
  birthDate: 'Ngày sinh',
  gender: 'Giới tính',
  address: 'Địa chỉ cư trú',
  nationality: 'Quốc tịch',
  ethnicity: 'Dân tộc',
  birthPlace: 'Nơi sinh',
  healthInsuranceCode: 'Mã thẻ BHYT',
  bloodType: 'Nhóm máu',
  allergies: 'Dị ứng thực phẩm',
  dietaryRestrictions: 'Chế độ ăn kiêng',
  dietaryNote: 'Ghi chú ăn uống',
  foodTexture: 'Độ mềm thức ăn',
  disease: 'Bệnh lý lưu ý',
  emergencyContact: 'Liên hệ khẩn cấp',
  authorizedPickers: 'Người được phép đón'
};

const DIETARY_RESTRICTION_LABELS = {
  vegetarian: 'Ăn chay trường',
  vegetarian_lunar: 'Ăn chay ngày rằm / mồng một',
  no_pork: 'Kiêng thịt heo',
  no_beef: 'Kiêng thịt bò',
  no_seafood: 'Kiêng hải sản',
  no_allium: 'Kiêng hành tỏi',
  low_sugar_no_spicy: 'Ít đường / Không cay',
  g6pd_deficiency: 'Thiếu men G6PD (kiêng đậu tằm)'
};

const FOOD_TEXTURE_LABELS = {
  regular: 'Cơm / Thức ăn thường',
  soft_rice: 'Cơm mềm / Cắt nhỏ',
  porridge_pureed: 'Cháo / Xay nhuyễn'
};

const statusMap = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
  cancelled: 'Đã hủy'
};

const formatChangeValue = (key, value) => {
  if (value == null || value === '') return 'Chưa khai báo';
  if (key === 'gender') return value === 'male' ? 'Nam' : value === 'female' ? 'Nữ' : String(value);
  if (key === 'birthDate') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('vi-VN');
  }
  if (key === 'foodTexture') {
    return FOOD_TEXTURE_LABELS[value] || String(value);
  }
  if (key === 'dietaryRestrictions' && Array.isArray(value)) {
    if (!value.length) return 'Không ăn kiêng đặc biệt';
    return value.map((code) => DIETARY_RESTRICTION_LABELS[code] || String(code)).join(', ');
  }
  if (key === 'authorizedPickers' && Array.isArray(value)) {
    if (!value.length) return 'Không có người đón phụ';
    return value
      .map((p) => `${p.fullName || '—'}${p.relationship ? ` (${formatPickerRelationLabel(p.relationship)})` : ''}${p.phone ? ` · ${p.phone}` : ''}`)
      .join('; ');
  }
  if (key === 'allergies' && Array.isArray(value)) {
    const clean = normalizeAllergiesDeclaration(value).allergies;
    if (!clean.length) return 'Đã xác nhận không có dị ứng';
    const sevMap = { mild: 'nhẹ', moderate: 'vừa', severe: 'nặng', anaphylaxis: 'nguy cơ sốc phản vệ' };
    return clean
      .map((a) => {
        const detail = [a.note, sevMap[a.severity]].filter(Boolean).join(', ');
        return `${a.allergen || 'Dị ứng'}${detail ? ` (${detail})` : ''}`;
      })
      .join(', ');
  }
  if (key === 'disease' && typeof value === 'object') {
    const cleanDisease = normalizeMedicalDeclaration(value).disease;
    const parts = [
      cleanDisease.name,
      cleanDisease.description,
      cleanDisease.medication ? `Thuốc: ${cleanDisease.medication}` : '',
      cleanDisease.note
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Đã xác nhận không có bệnh lý đặc biệt';
  }
  if (key === 'emergencyContact' && typeof value === 'object') {
    return [value.name, formatPickerRelationLabel(value.relationship), value.phone].filter(Boolean).join(' · ') || 'Chưa khai báo';
  }
  if (Array.isArray(value)) {
    return value.length
      ? value.map((item) => (typeof item === 'object' ? JSON.stringify(item) : String(item))).join(', ')
      : 'Chưa khai báo';
  }
  if (typeof value === 'object') {
    return Object.entries(value)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `${k}: ${v}`)
      .join(' · ') || 'Chưa khai báo';
  }
  return String(value);
};

export default function StudentProfileChangeRequests({ embedded = false }) {
  const [requests, setRequests] = useState([]);
  const [filter, setFilter] = useState('pending');
  const [notes, setNotes] = useState({});
  const [state, setState] = useState({ loading: true, saving: '', error: '', success: '' });

  const load = useCallback(async () => {
    try {
      setState((old) => ({ ...old, loading: true, error: '' }));
      const response = await api.get('/student-profile-change-requests', { params: filter ? { status: filter } : {} });
      setRequests(response.data.data || []);
      setState((old) => ({ ...old, loading: false }));
    } catch (error) {
      setState({ loading: false, saving: '', success: '', error: error.response?.data?.message || 'Không thể tải yêu cầu cập nhật.' });
    }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  const review = async (request, decision) => {
    const id = request?._id;
    if (!id || state.saving) return;
    const cleanNote = String(notes[id] || '').trim();
    if (decision === 'rejected' && cleanNote.length < 5) {
      setState((old) => ({
        ...old,
        error: 'Vui lòng nhập lý do từ chối tối thiểu 5 ký tự để phụ huynh nắm rõ.',
        success: ''
      }));
      return;
    }
    const studentLabel = request?.studentName || 'học sinh';
    const confirmMsg =
      decision === 'approved'
        ? `Xác nhận DUYỆT và áp dụng các thông tin cập nhật vào hồ sơ chính thức của ${studentLabel}?`
        : `Xác nhận TỪ CHỐI yêu cầu cập nhật hồ sơ của ${studentLabel}?`;
    if (!(await confirmAction(confirmMsg))) return;

    try {
      setState((old) => ({ ...old, saving: id, error: '', success: '' }));
      await api.patch(`/student-profile-change-requests/${id}/review`, { decision, reviewNote: cleanNote });
      await load();
      setState((old) => ({
        ...old,
        saving: '',
        success: decision === 'approved' ? 'Đã duyệt và áp dụng thay đổi vào hồ sơ học sinh.' : 'Đã từ chối yêu cầu cập nhật.'
      }));
    } catch (error) {
      setState((old) => ({ ...old, saving: '', error: error.response?.data?.message || 'Không thể xử lý yêu cầu.', success: '' }));
    }
  };

  const content = (
    <>
      {state.error && <div className="form-error">{state.error}</div>}
      {state.success && <div className="timekeeping-notice success">{state.success}</div>}
      <section className="content-card profile-request-page">
        <div className="card-heading">
          <div>
            <p className="card-kicker">QUY TRÌNH PHÊ DUYỆT</p>
            <h2>Yêu cầu cập nhật hồ sơ từ phụ huynh</h2>
          </div>
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="pending">Chờ duyệt</option>
            <option value="approved">Đã duyệt</option>
            <option value="rejected">Đã từ chối</option>
            <option value="">Tất cả</option>
          </select>
        </div>

        {state.loading ? (
          <div className="inline-loader"><span className="loading-orb" />Đang tải yêu cầu...</div>
        ) : requests.length ? (
          <div className="profile-request-list">
            {requests.map((request) => (
              <article key={request._id}>
                <header>
                  <div>
                    <span className="student-avatar">{request.studentName?.charAt(0) || 'B'}</span>
                    <div>
                      {request.studentId ? (
                        <Link to={`/students/${request.studentId}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                          <strong>{request.studentName} ↗</strong>
                        </Link>
                      ) : (
                        <strong>{request.studentName}</strong>
                      )}
                      <small>
                        {request.className || 'Chưa xếp lớp'} · Phụ huynh gửi: {request.requesterName}
                        {request.createdAt ? ` · Ngày gửi: ${new Date(request.createdAt).toLocaleDateString('vi-VN')}` : ''}
                      </small>
                    </div>
                  </div>
                  <span className={`student-status ${request.status === 'approved' ? 'enrolled' : request.status === 'pending' ? 'temporarily_absent' : 'withdrawn'}`}>
                    {statusMap[request.status] || request.status}
                  </span>
                </header>

                <div className="profile-request-fields" style={{ display: 'grid', gap: 10 }}>
                  {Object.entries(request.changes || {}).map(([key, value]) => {
                    const hasPrevious = request.previousValues && Object.prototype.hasOwnProperty.call(request.previousValues, key);
                    return (
                      <div
                        key={key}
                        style={{
                          border: '1px solid #e2e8f0',
                          borderRadius: 10,
                          padding: '10px 12px',
                          background: '#f8fafc',
                          display: 'grid',
                          gap: 6
                        }}
                      >
                        <strong style={{ fontSize: 13.5, color: '#0f172a' }}>{labels[key] || key}</strong>
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                            gap: 8,
                            fontSize: 13.5
                          }}
                        >
                          <div style={{ background: '#fff', border: '1px dashed #cbd5e1', borderRadius: 8, padding: '8px 10px' }}>
                            <small style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#64748b', marginBottom: 3 }}>
                              THÔNG TIN HIỆN TẠI (CŨ)
                            </small>
                            <span style={{ color: '#475569' }}>
                              {hasPrevious ? formatChangeValue(key, request.previousValues[key]) : 'Chưa ghi nhận bản chụp cũ'}
                            </span>
                          </div>
                          <div style={{ background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 8, padding: '8px 10px' }}>
                            <small style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#15803d', marginBottom: 3 }}>
                              PHỤ HUYNH ĐỀ NGHỊ CẬP NHẬT (MỚI)
                            </small>
                            <span style={{ color: '#14532d', fontWeight: 600 }}>{formatChangeValue(key, value)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {request.status === 'pending' ? (
                  <footer>
                    <textarea
                      value={notes[request._id] || ''}
                      onChange={(event) => setNotes({ ...notes, [request._id]: event.target.value })}
                      placeholder="Ghi chú duyệt hoặc lý do từ chối (bắt buộc tối thiểu 5 ký tự khi từ chối)"
                      maxLength={500}
                    />
                    <div>
                      <button
                        type="button"
                        className="button button-danger"
                        disabled={Boolean(state.saving)}
                        onClick={() => review(request, 'rejected')}
                      >
                        {state.saving === request._id ? 'Đang xử lý...' : 'Từ chối'}
                      </button>
                      <button
                        type="button"
                        className="button button-primary"
                        disabled={Boolean(state.saving)}
                        onClick={() => review(request, 'approved')}
                      >
                        {state.saving === request._id ? 'Đang xử lý...' : 'Duyệt thay đổi'}
                      </button>
                    </div>
                  </footer>
                ) : (
                  <footer className="profile-request-review">
                    <Icon name={request.status === 'approved' ? 'check' : 'alertCircle'} size={15} />
                    <span>
                      {request.reviewerName || 'Nhà trường'} · {request.reviewedAt ? new Date(request.reviewedAt).toLocaleDateString('vi-VN') : '—'}
                      {request.reviewNote ? ` · ${request.reviewNote}` : ''}
                    </span>
                  </footer>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-state compact">Không có yêu cầu cập nhật nào phù hợp.</div>
        )}
      </section>
    </>
  );

  return embedded ? (
    content
  ) : (
    <AppShell title="Duyệt cập nhật hồ sơ" subtitle="Phụ huynh gửi yêu cầu thay đổi thông tin; dữ liệu hồ sơ chính thức chỉ áp dụng sau khi Ban Giám Hiệu phê duyệt.">
      {content}
    </AppShell>
  );
}
