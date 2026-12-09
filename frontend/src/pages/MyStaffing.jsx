import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import api from '../api/axiosConfig';

const getTodayYmd = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const formatDateVN = (ymd) => {
  if (!ymd) return '—';
  const [y, m, d] = String(ymd).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};

export default function MyStaffing({ embedded = false, onOpenLeave = null }) {
  const [date, setDate] = useState(getTodayYmd);
  const [data, setData] = useState({ classrooms: [], duties: [] });
  const [state, setState] = useState({ loading: true, error: '' });

  useEffect(() => {
    let alive = true;
    api
      .get('/hr/my-staffing', { params: { date } })
      .then((response) => {
        if (!alive) return;
        const resData = response.data?.data || response.data || {};
        setData({
          classrooms: Array.isArray(resData.classrooms) ? resData.classrooms : [],
          duties: Array.isArray(resData.duties) ? resData.duties : []
        });
        setState({ loading: false, error: '' });
      })
      .catch((error) => {
        if (!alive) return;
        setState({
          loading: false,
          error: error.response?.data?.message || error.message || 'Không thể tải lịch phân công.'
        });
      });
    return () => {
      alive = false;
    };
  }, [date]);

  const classrooms = data?.classrooms || [];
  const duties = data?.duties || [];
  const todayStr = getTodayYmd();

  const content = (
    <div style={{ display: 'grid', gap: 18 }}>
      <section className="content-card staffing-heading">
        <div>
          <p className="card-kicker" style={{ color: '#1B6B32', fontWeight: 800 }}>
            LỊCH TRỰC &amp; ĐỨNG LỚP CÁ NHÂN
          </p>
          <h2 style={{ fontSize: '20px', color: '#0f172a' }}>Phân công ngày {formatDateVN(date)}</h2>
          <p style={{ fontSize: '14.5px', color: '#334155' }}>
            Lịch đứng lớp, ca trực và người dạy thay được cập nhật trực tiếp từ Ban Giám hiệu / Nhân sự.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          {embedded && onOpenLeave && (
            <button type="button" className="button button-secondary" onClick={onOpenLeave}>
              <Icon name="calendar" size={16} />
              Xin nghỉ phép cá nhân
            </button>
          )}
          <button
            type="button"
            className={`button ${date === todayStr ? 'button-primary' : 'button-secondary'}`}
            onClick={() => {
              if (date !== todayStr) {
                setDate(todayStr);
                setState((old) => ({ ...old, loading: true }));
              }
            }}
          >
            Hôm nay
          </button>
          <label style={{ display: 'grid', gap: 5, fontSize: '13.5px', fontWeight: 700, color: '#1B2A38' }}>
            <span>Chọn ngày xem</span>
            <input
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setState((old) => ({ ...old, loading: true }));
              }}
              style={{ fontSize: '14.5px', minHeight: 42, padding: '0 12px' }}
            />
          </label>
        </div>
      </section>

      {state.error && <div className="form-error" style={{ fontSize: '14.5px' }}>{state.error}</div>}

      {state.loading ? (
        <div className="inline-loader" style={{ fontSize: '15px' }}>
          <span className="loading-orb" />
          Đang tải lịch phân công...
        </div>
      ) : (
        <div className="staffing-my-grid">
          {classrooms.map((item) => (
            <article
              className="content-card"
              key={item._id}
              style={{ border: '1.5px solid #9AE058', background: '#FAF3DF' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <p className="card-kicker" style={{ color: '#1B6B32', fontWeight: 800 }}>
                  LỚP PHỤ TRÁCH
                </p>
                <span
                  style={{
                    background: item.isCovering ? '#fef3c7' : '#ecfdf5',
                    color: item.isCovering ? '#92400e' : '#065f46',
                    border: `1px solid ${item.isCovering ? '#fbbf24' : '#34d399'}`,
                    fontSize: '12.5px',
                    fontWeight: 800,
                    padding: '3px 10px',
                    borderRadius: '999px'
                  }}
                >
                  {item.isCovering ? 'Phân công dạy thay' : 'Phụ trách chính'}
                </span>
              </div>

              <h3 style={{ fontSize: '20px', color: '#0f172a', margin: '6px 0' }}>Lớp {item.name}</h3>
              <p style={{ fontSize: '14.5px', color: '#1e293b', fontWeight: 600 }}>
                {item.schoolDay ? '✓ Có lịch học hôm nay' : 'Lớp nghỉ ngày này'} · Có mặt{' '}
                <strong>
                  {item.presentTeachers}/{item.requiredTeachers}
                </strong>{' '}
                giáo viên
              </p>
              <small style={{ display: 'block', fontSize: '13.5px', color: '#334155', marginTop: 4 }}>
                Giáo viên lớp:{' '}
                <b>
                  {(item.assigned || [])
                    .map((entry) => `${entry.name}${entry.absent ? ' (nghỉ phép)' : ''}`)
                    .join(', ') || 'Chưa cập nhật'}
                </b>
              </small>
              {item.replacements && item.replacements.length > 0 && (
                <p style={{ marginTop: '8px', color: '#1B6B32', fontWeight: 700, fontSize: '14px' }}>
                  Giáo viên dạy thay: {item.replacements.map((entry) => entry.name).join(', ')}
                </p>
              )}

              <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Link className="button button-emerald" to={`/attendance/class/${item._id}`}>
                  <Icon name="attendance" size={16} />
                  Mở Điểm danh lớp
                </Link>
                <Link className="button button-soft-blue" to="/daily-care">
                  Ghi Sổ chăm sóc
                </Link>
              </div>
            </article>
          ))}

          {duties.map((item) => (
            <article className="content-card" key={item._id} style={{ border: '1.5px solid #DFD3B6' }}>
              <p className="card-kicker" style={{ fontWeight: 800 }}>
                {item.role === 'chef' ? 'CA TRỰC BẾP' : 'CA TRỰC CỔNG'}
              </p>
              <h3 style={{ fontSize: '19px', color: '#0f172a' }}>{item.name}</h3>
              <p style={{ fontSize: '15px', fontWeight: 700, color: '#1B6B32' }}>
                {item.startTime} – {item.endTime}
                {item.endTime < item.startTime ? ' (+1 ngày)' : ''}
              </p>
              <small style={{ fontSize: '14px', color: '#334155' }}>
                Phân công chính: <strong>{item.employeeName || '—'}</strong>
              </small>
              {item.replacement && (
                <p style={{ marginTop: '6px', color: '#1B6B32', fontSize: '14px' }}>
                  Người trực thay: <strong>{item.replacement.name}</strong>
                </p>
              )}
              {item.uncovered && (
                <p className="staffing-uncovered" style={{ marginTop: '6px', color: '#b91c1c', fontWeight: 700 }}>
                  Ca này hiện chưa có người trực.
                </p>
              )}
            </article>
          ))}

          {!classrooms.length && !duties.length && !state.error && (
            <section className="teacher-unassigned-card" style={{ gridColumn: '1 / -1' }}>
              <Icon name="calendar" size={30} />
              <h3>Chưa có lịch phân công đứng lớp trong ngày {formatDateVN(date)}</h3>
              <p>
                Nếu tài khoản vừa mới được cấp, vui lòng nhờ bộ phận Nhân sự (HR) hoặc Ban Giám hiệu phân công lớp phụ trách cho bạn.
              </p>
            </section>
          )}
        </div>
      )}
    </div>
  );

  if (embedded) return content;

  return (
    <AppShell
      title="Lịch Phân Công Của Tôi"
      subtitle="Xem rõ lớp phụ trách chính, lịch dạy thay và ca trực theo từng ngày."
      actions={
        <Link className="button button-soft-amber" to="/profile?tab=leave">
          <Icon name="calendar" size={17} />
          Xin nghỉ phép cá nhân
        </Link>
      }
    >
      {content}
    </AppShell>
  );
}
