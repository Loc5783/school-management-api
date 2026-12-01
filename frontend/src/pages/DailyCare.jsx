/**
 * Sổ Chăm Sóc Lớp & Thông Báo Phụ Huynh — Giao diện tối ưu cho Giáo viên (chữ rõ nét, phân màu chức năng):
 * - Tách gọn 2 chế độ bằng thanh Tab phân màu lớn:
 *   (1) Ghi Sổ Chăm Sóc Hằng Ngày (Ăn · Ngủ · Hoạt động · Sức khỏe + Lưu ý riêng từng bé)
 *   (2) Gửi Thông Báo Chung Cho Cả Lớp
 * - Hỗ trợ Gợi ý điền nhanh 1 chạm giúp giáo viên lớn tuổi / mắt cận thao tác cực nhanh trên điện thoại & máy tính.
 * - Xử lý đồng nhất trạng thái khi giáo viên chưa được phân công lớp (không hiển thị form rỗng gây nhầm lẫn).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import StudentPagination from '../components/StudentPagination';
import { listStudents } from '../api/students';
import api from '../api/axiosConfig';

const getTodayYmd = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const createEmptyCare = (classroomId = '') => ({
  classroomId,
  reportDate: getTodayYmd(),
  activities: '',
  meals: '',
  sleep: '',
  health: '',
  studentNotes: []
});

const QUICK_CARE_TEMPLATES = {
  activities: [
    'Cả lớp tham gia học tập hào hứng, ngoan ngoãn và đoàn kết cùng bạn.',
    'Các con tập thể dục sáng đều, hào hứng với giờ tạo hình và góc vui chơi.',
    'Tham gia tích cực hoạt động ngoài trời, rèn kỹ năng tự cất đồ chơi gọn gàng.'
  ],
  meals: [
    'Các con ăn ngon miệng, hết suất bữa sáng, bữa trưa và uống sữa xế đầy đủ.',
    'Đa số các con tự xúc ăn giỏi, thích món canh và tráng miệng hôm nay.'
  ],
  sleep: [
    'Cả lớp ngủ trưa đúng giờ (11h30 – 14h00), giấc ngủ sâu và ngoan.',
    'Các con tự giác lên giường, ngủ đủ giấc và dậy tỉnh táo.'
  ],
  health: [
    'Sức khỏe cả lớp ổn định, vệ sinh cá nhân và rửa tay sạch sẽ trước khi ăn.',
    'Thời tiết chuyển mùa, cô đã nhắc các con uống nước ấm đầy đủ trong ngày.'
  ]
};

const QUICK_ANNOUNCEMENT_TITLES = [
  'Dặn dò chuẩn bị đồ dùng đầu tuần cho các con',
  'Thông báo lịch cân đo sức khỏe định kỳ của lớp',
  'Thông báo hoạt động trải nghiệm / sự kiện tại lớp'
];

export default function DailyCare() {
  const [activeMode, setActiveMode] = useState('care'); // 'care' | 'announcement'
  const [assignedClassrooms, setAssignedClassrooms] = useState([]);
  const [students, setStudents] = useState([]);
  const [careReports, setCareReports] = useState([]);
  const [announcements, setAnnouncements] = useState([]);

  const [care, setCare] = useState(() => createEmptyCare(''));
  const [notePage, setNotePage] = useState(1);

  const [announcement, setAnnouncement] = useState({
    classroomId: '',
    title: '',
    content: ''
  });

  const [state, setState] = useState({
    loading: true,
    saving: false,
    error: '',
    success: ''
  });

  const classrooms = useMemo(() => {
    if (assignedClassrooms.length > 0) {
      return assignedClassrooms.map((cls) => ({
        id: String(cls._id),
        name: cls.name
      }));
    }
    return [
      ...new Map(
        students
          .filter((s) => s.classroomId)
          .map((student) => [String(student.classroomId), student.currentClassName || student.className || 'Lớp học'])
      ).entries()
    ].map(([id, name]) => ({ id, name }));
  }, [assignedClassrooms, students]);

  const classStudents = useMemo(
    () => students.filter((student) => String(student.classroomId) === String(care.classroomId)),
    [students, care.classroomId]
  );

  const currentNotePage = Math.min(notePage, Math.max(1, Math.ceil(care.studentNotes.length / 10)));
  const visibleStudentNotes = care.studentNotes
    .map((item, index) => ({ item, index }))
    .slice((currentNotePage - 1) * 10, currentNotePage * 10);

  const load = useCallback(async () => {
    try {
      const [clsRes, studentRes, careRes, announcementRes] = await Promise.all([
        api.get('/classrooms').catch(() => ({ data: { data: [] } })),
        listStudents({ status: 'enrolled', limit: 100, sortBy: 'fullName' }),
        api.get('/class-communication/care-reports'),
        api.get('/class-communication/announcements')
      ]);

      const clsList = clsRes.data?.data || [];
      const studentItems = studentRes.data?.data || [];
      const defaultClassId = clsList[0]?._id || studentItems[0]?.classroomId || '';

      setAssignedClassrooms(clsList);
      setStudents(studentItems);
      setCare((current) => ({
        ...current,
        classroomId: current.classroomId || String(defaultClassId)
      }));
      setAnnouncement((current) => ({
        ...current,
        classroomId: current.classroomId || String(defaultClassId)
      }));
      setCareReports(careRes.data?.data || []);
      setAnnouncements(announcementRes.data?.data || []);
      setState((current) => ({ ...current, loading: false, error: '' }));
    } catch (error) {
      setState({
        loading: false,
        saving: false,
        success: '',
        error: error.response?.data?.message || 'Không thể tải dữ liệu sổ chăm sóc lớp.'
      });
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const setClassroom = (classroomId) => {
    setNotePage(1);
    setCare((current) => ({ ...current, classroomId, studentNotes: [] }));
  };

  const applyQuickPhrase = (field, text) => {
    setCare((curr) => {
      const existing = String(curr[field] || '').trim();
      const nextValue = existing ? `${existing} ${text}` : text;
      return { ...curr, [field]: nextValue.slice(0, 1000) };
    });
  };

  const addStudentNote = () => {
    setNotePage(Math.ceil((care.studentNotes.length + 1) / 10));
    const used = new Set(care.studentNotes.map((item) => item.studentId));
    const student = classStudents.find((item) => !used.has(item._id));
    if (student) {
      setCare((current) => ({
        ...current,
        studentNotes: [...current.studentNotes, { studentId: student._id, note: '' }]
      }));
    }
  };

  const updateStudentNote = (index, field, value) =>
    setCare((current) => ({
      ...current,
      studentNotes: current.studentNotes.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [field]: value } : item
      )
    }));

  const removeStudentNote = (index) =>
    setCare((current) => ({
      ...current,
      studentNotes: current.studentNotes.filter((_, itemIndex) => itemIndex !== index)
    }));

  const submitCare = async (event) => {
    event.preventDefault();
    if (state.saving) return;
    setState((current) => ({ ...current, saving: true, error: '', success: '' }));
    try {
      const response = await api.put('/class-communication/care-reports', care);
      setCare((current) => ({
        ...createEmptyCare(current.classroomId),
        reportDate: current.reportDate
      }));
      const list = await api.get('/class-communication/care-reports');
      setCareReports(list.data?.data || []);
      setState((current) => ({
        ...current,
        saving: false,
        success: response.data?.message || 'Đã lưu và gửi Sổ chăm sóc cho Phụ huynh lớp.'
      }));
    } catch (error) {
      setState((current) => ({
        ...current,
        saving: false,
        error: error.response?.data?.message || 'Không thể lưu sổ chăm sóc lớp.'
      }));
    }
  };

  const sendAnnouncement = async (event) => {
    event.preventDefault();
    if (state.saving) return;
    setState((current) => ({ ...current, saving: true, error: '', success: '' }));
    try {
      const response = await api.post('/class-communication/announcements', announcement);
      setAnnouncement((current) => ({ ...current, title: '', content: '' }));
      const list = await api.get('/class-communication/announcements');
      setAnnouncements(list.data?.data || []);
      setState((current) => ({
        ...current,
        saving: false,
        success: response.data?.message || 'Đã phát thông báo chung đến toàn bộ Phụ huynh trong lớp.'
      }));
    } catch (error) {
      setState((current) => ({
        ...current,
        saving: false,
        error: error.response?.data?.message || 'Không thể gửi thông báo lớp.'
      }));
    }
  };

  return (
    <AppShell
      title="Sổ Chăm Sóc Lớp & Thông Báo Phụ Huynh"
      subtitle="Ghi nhận tình hình ăn - ngủ - sức khỏe một lần cho cả lớp (có mẫu chọn nhanh 1 chạm) và gửi dặn dò tới Phụ huynh."
      actions={
        <Link className="button button-soft-emerald" to="/attendance">
          <Icon name="attendance" size={17} />
          Mở Điểm danh &amp; Trả trẻ
        </Link>
      }
    >
      {state.error && (
        <div className="form-error" role="alert" style={{ fontSize: '14.5px', fontWeight: 700, marginBottom: 14 }}>
          {state.error}
        </div>
      )}
      {state.success && (
        <div className="notice notice-success" role="status" style={{ fontSize: '14.5px', fontWeight: 700, marginBottom: 14 }}>
          <Icon name="check" size={18} />
          {state.success}
        </div>
      )}

      {state.loading ? (
        <section className="content-card">
          <div className="inline-loader" style={{ fontSize: '15px' }}>
            <span className="loading-orb" />
            Đang tải danh sách lớp và sổ chăm sóc...
          </div>
        </section>
      ) : !classrooms.length ? (
        <section className="teacher-unassigned-card">
          <Icon name="classes" size={32} />
          <h3>Tài khoản của bạn chưa được phân công phụ trách lớp học</h3>
          <p>
            Để ghi Sổ chăm sóc hằng ngày và gửi Thông báo cho Phụ huynh, vui lòng nhờ Ban Giám hiệu hoặc bộ phận Nhân sự (HR) gán lớp chủ nhiệm / phụ trách cho tài khoản của bạn.
          </p>
        </section>
      ) : (
        <>
          {/* Thanh 2 Tab lớn, chữ đậm, phân màu rõ ràng cho Giáo viên */}
          <div className="teacher-mode-tabs" role="tablist" aria-label="Chọn chức năng sổ lớp">
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'care'}
              className={`teacher-mode-tab ${activeMode === 'care' ? 'active-emerald' : ''}`}
              onClick={() => setActiveMode('care')}
            >
              <Icon name="attendance" size={19} />
              <span>1. Ghi Sổ Chăm Sóc Hằng Ngày ({careReports.length} bản đã lưu)</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeMode === 'announcement'}
              className={`teacher-mode-tab ${activeMode === 'announcement' ? 'active-blue' : ''}`}
              onClick={() => setActiveMode('announcement')}
            >
              <Icon name="bell" size={19} />
              <span>2. Gửi Thông Báo Chung Cả Lớp ({announcements.length} tin đã gửi)</span>
            </button>
          </div>

          {activeMode === 'care' ? (
            <section className="daily-care-layout">
              <form className="content-card student-form" onSubmit={submitCare}>
                <div className="card-heading">
                  <div>
                    <p className="card-kicker" style={{ color: '#047857', fontWeight: 800 }}>
                      SỔ BÉ NGOAN &amp; CHĂM SÓC HẰNG NGÀY
                    </p>
                    <h2 style={{ fontSize: '20px', color: '#0f172a' }}>Tình hình sinh hoạt cả lớp trong ngày</h2>
                    <p style={{ fontSize: '14.5px', color: '#334155' }}>
                      Bấm vào các <strong>câu mẫu màu xanh</strong> bên dưới để điền nhanh, sau đó chỉ cần gắn thêm các bé cần dặn dò riêng.
                    </p>
                  </div>
                </div>

                <div className="student-form-grid">
                  <label style={{ fontSize: '14.5px', fontWeight: 700, color: '#0f172a' }}>
                    Lớp phụ trách
                    <select
                      value={care.classroomId}
                      onChange={(event) => setClassroom(event.target.value)}
                      required
                      style={{ fontSize: '15px', fontWeight: 700, minHeight: 44 }}
                    >
                      {classrooms.map((item) => (
                        <option key={item.id} value={item.id}>
                          Lớp {item.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label style={{ fontSize: '14.5px', fontWeight: 700, color: '#0f172a' }}>
                    Ngày ghi sổ
                    <input
                      type="date"
                      max={getTodayYmd()}
                      value={care.reportDate}
                      onChange={(event) => setCare({ ...care, reportDate: event.target.value })}
                      required
                      style={{ fontSize: '15px', fontWeight: 700, minHeight: 44 }}
                    />
                  </label>

                  <CareField
                    label="1. Hoạt động học tập & vui chơi"
                    value={care.activities}
                    placeholder="Ghi nhận hoạt động học, vui chơi và tâm trạng chung của các con..."
                    presets={QUICK_CARE_TEMPLATES.activities}
                    onSelectPreset={(text) => applyQuickPhrase('activities', text)}
                    onChange={(value) => setCare({ ...care, activities: value })}
                  />

                  <CareField
                    label="2. Bữa ăn bán trú trong ngày"
                    value={care.meals}
                    placeholder="Tình hình ăn sáng, ăn trưa, uống sữa xế của cả lớp..."
                    presets={QUICK_CARE_TEMPLATES.meals}
                    onSelectPreset={(text) => applyQuickPhrase('meals', text)}
                    onChange={(value) => setCare({ ...care, meals: value })}
                  />

                  <CareField
                    label="3. Giấc ngủ trưa"
                    value={care.sleep}
                    placeholder="Khung giờ ngủ trưa và giấc ngủ của các con..."
                    presets={QUICK_CARE_TEMPLATES.sleep}
                    onSelectPreset={(text) => applyQuickPhrase('sleep', text)}
                    onChange={(value) => setCare({ ...care, sleep: value })}
                  />

                  <CareField
                    label="4. Sức khỏe & Vệ sinh"
                    value={care.health}
                    placeholder="Sức khỏe chung, vệ sinh rửa tay và lưu ý thời tiết..."
                    presets={QUICK_CARE_TEMPLATES.health}
                    onSelectPreset={(text) => applyQuickPhrase('health', text)}
                    onChange={(value) => setCare({ ...care, health: value })}
                  />

                  <div
                    className="care-note-builder form-wide"
                    style={{
                      padding: '14px 16px',
                      borderRadius: 12,
                      background: '#fffbeb',
                      border: '1.5px solid #fcd34d'
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                        flexWrap: 'wrap',
                        marginBottom: 8
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: '15px', color: '#92400e', display: 'block' }}>
                          Lưu ý riêng cho từng học sinh (chỉ Phụ huynh của bé đó nhìn thấy)
                        </strong>
                        <small style={{ fontSize: '13px', color: '#475569' }}>
                          Dùng khi bé biếng ăn, ho sổ mũi, té xước nhẹ hoặc cần dặn Phụ huynh theo dõi thêm tối nay.
                        </small>
                      </div>
                      <button
                        type="button"
                        className="button button-amber"
                        onClick={addStudentNote}
                        disabled={!classStudents.length || care.studentNotes.length >= classStudents.length}
                      >
                        <Icon name="plus" size={16} />
                        Gắn lưu ý riêng cho bé
                      </button>
                    </div>

                    {care.studentNotes.length ? (
                      visibleStudentNotes.map(({ item, index }) => (
                        <div className="care-note-row" key={`${item.studentId}-${index}`} style={{ marginTop: 8 }}>
                          <select
                            value={item.studentId}
                            onChange={(event) => updateStudentNote(index, 'studentId', event.target.value)}
                            style={{ fontSize: '14.5px', fontWeight: 700 }}
                          >
                            {classStudents.map((student) => (
                              <option
                                key={student._id}
                                value={student._id}
                                disabled={care.studentNotes.some(
                                  (note, noteIndex) => noteIndex !== index && note.studentId === student._id
                                )}
                              >
                                {student.fullName}
                              </option>
                            ))}
                          </select>
                          <textarea
                            rows="2"
                            value={item.note}
                            onChange={(event) => updateStudentNote(index, 'note', event.target.value)}
                            placeholder="Ví dụ: Trưa nay con hơi ho nhẹ, cô đã cho uống nước ấm; tối bố mẹ theo dõi thêm giúp cô ạ."
                            maxLength="1000"
                            required
                            style={{ fontSize: '14.5px' }}
                          />
                          <button
                            type="button"
                            className="button button-danger"
                            style={{ minHeight: 36, padding: '0 10px' }}
                            onClick={() => removeStudentNote(index)}
                            aria-label="Xóa lưu ý riêng này"
                            title="Xóa dòng này"
                          >
                            Xóa
                          </button>
                        </div>
                      ))
                    ) : (
                      <p style={{ margin: '4px 0 0', fontSize: '14px', color: '#475569', fontWeight: 600 }}>
                        Hôm nay chưa có học sinh nào cần gắn lưu ý riêng.
                      </p>
                    )}
                    <StudentPagination total={care.studentNotes.length} page={currentNotePage} onChange={setNotePage} />
                  </div>

                  <div className="form-actions form-wide">
                    <button type="submit" className="button button-emerald" disabled={state.saving}>
                      <Icon name="check" size={18} />
                      {state.saving ? 'Đang lưu & gửi...' : 'Lưu & Gửi Sổ Chăm Sóc Cho Phụ Huynh'}
                    </button>
                  </div>
                </div>
              </form>

              <CareHistory reports={careReports} />
            </section>
          ) : (
            <section className="daily-care-layout">
              <form className="content-card student-form" onSubmit={sendAnnouncement}>
                <div className="card-heading">
                  <div>
                    <p className="card-kicker" style={{ color: '#1d4ed8', fontWeight: 800 }}>
                      BẢNG TIN PHỤ HUYNH LỚP
                    </p>
                    <h2 style={{ fontSize: '20px', color: '#0f172a' }}>Gửi thông báo &amp; dặn dò chung cả lớp</h2>
                    <p style={{ fontSize: '14.5px', color: '#334155' }}>
                      Thông báo sẽ gửi ngay lên Cổng Phụ huynh của toàn bộ các bé đang học tại lớp được chọn.
                    </p>
                  </div>
                </div>

                <div className="student-form-grid">
                  <label className="form-wide" style={{ fontSize: '14.5px', fontWeight: 700, color: '#0f172a' }}>
                    Chọn lớp gửi thông báo
                    <select
                      value={announcement.classroomId}
                      onChange={(event) =>
                        setAnnouncement({
                          ...announcement,
                          classroomId: event.target.value
                        })
                      }
                      required
                      style={{ fontSize: '15px', fontWeight: 700, minHeight: 44 }}
                    >
                      {classrooms.map((item) => (
                        <option key={item.id} value={item.id}>
                          Lớp {item.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="form-wide">
                    <label style={{ display: 'block', fontSize: '14.5px', fontWeight: 700, color: '#0f172a' }}>
                      Tiêu đề thông báo *
                      <input
                        value={announcement.title}
                        onChange={(event) =>
                          setAnnouncement({
                            ...announcement,
                            title: event.target.value
                          })
                        }
                        placeholder="Ví dụ: Dặn dò mang thêm áo ấm và bình nước cá nhân tuần tới"
                        maxLength="160"
                        required
                        style={{ fontSize: '15px', minHeight: 44 }}
                      />
                    </label>
                    <div className="teacher-quick-chips">
                      {QUICK_ANNOUNCEMENT_TITLES.map((sampleTitle) => (
                        <button
                          key={sampleTitle}
                          type="button"
                          className="teacher-quick-chip"
                          onClick={() => setAnnouncement((curr) => ({ ...curr, title: sampleTitle }))}
                        >
                          + {sampleTitle}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="form-wide" style={{ fontSize: '14.5px', fontWeight: 700, color: '#0f172a' }}>
                    Nội dung dặn dò chi tiết *
                    <textarea
                      value={announcement.content}
                      onChange={(event) =>
                        setAnnouncement({
                          ...announcement,
                          content: event.target.value
                        })
                      }
                      placeholder="Nhập nội dung ngắn gọn, rõ ràng để phụ huynh dễ nắm bắt..."
                      maxLength="2000"
                      rows="5"
                      required
                      style={{ fontSize: '15px' }}
                    />
                  </label>

                  <div className="form-actions form-wide">
                    <button type="submit" className="button button-primary" style={{ minHeight: 44, fontSize: '15px', fontWeight: 800 }} disabled={state.saving}>
                      <Icon name="send" size={17} />
                      {state.saving ? 'Đang gửi thông báo...' : 'Gửi Thông Báo Đến Toàn Lớp'}
                    </button>
                  </div>
                </div>
              </form>

              <section className="content-card">
                <div className="card-heading">
                  <div>
                    <p className="card-kicker">LỊCH SỬ ĐÃ PHÁT</p>
                    <h2 style={{ fontSize: '18px', color: '#0f172a' }}>Thông báo gần đây ({announcements.length})</h2>
                  </div>
                </div>
                <div className="daily-care-history">
                  {announcements.length ? (
                    announcements.slice(0, 10).map((item) => (
                      <article key={item._id} style={{ border: '1px solid #cbd5e1', borderRadius: 12, padding: 14 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <strong style={{ fontSize: '15px', color: '#0f172a' }}>{item.title}</strong>
                          <small style={{ fontSize: '13px', color: '#334155', fontWeight: 700 }}>
                            {new Date(item.publishedAt).toLocaleDateString('vi-VN')}
                          </small>
                        </div>
                        <p style={{ fontSize: '14.5px', color: '#1e293b', marginTop: 6 }}>{item.content}</p>
                      </article>
                    ))
                  ) : (
                    <div className="empty-state compact" style={{ fontSize: '14.5px', color: '#334155' }}>
                      Lớp chưa gửi thông báo chung nào.
                    </div>
                  )}
                </div>
              </section>
            </section>
          )}
        </>
      )}
    </AppShell>
  );
}

function CareField({ label, value, placeholder, presets = [], onSelectPreset, onChange }) {
  return (
    <div className="form-wide">
      <label style={{ display: 'block', fontSize: '14.5px', fontWeight: 800, color: '#0f172a' }}>
        {label}
        <textarea
          rows="2"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          maxLength="1000"
          style={{ fontSize: '15px', color: '#0f172a', marginTop: 6 }}
        />
      </label>
      {presets.length > 0 && (
        <div className="teacher-quick-chips">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              className="teacher-quick-chip"
              onClick={() => onSelectPreset(preset)}
            >
              + {preset}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CareHistory({ reports }) {
  return (
    <section className="content-card">
      <div className="card-heading">
        <div>
          <p className="card-kicker">NHẬT KÝ ĐÃ LƯU</p>
          <h2 style={{ fontSize: '18px', color: '#0f172a' }}>Sổ chăm sóc gần đây ({reports.length})</h2>
        </div>
      </div>
      <div className="daily-care-history">
        {reports.length ? (
          reports.slice(0, 10).map((report) => (
            <article key={report._id} style={{ border: '1px solid #cbd5e1', borderRadius: 12, padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: '15.5px', color: '#0f172a' }}>
                  Lớp {report.className} · {new Date(report.reportDate).toLocaleDateString('vi-VN')}
                </strong>
                <small style={{ fontSize: '13px', color: '#334155', fontWeight: 700 }}>{report.recordedByName}</small>
              </div>
              {report.activities && (
                <p style={{ fontSize: '14px', color: '#1e293b' }}>
                  <b>Hoạt động:</b> {report.activities}
                </p>
              )}
              {report.meals && (
                <p style={{ fontSize: '14px', color: '#1e293b' }}>
                  <b>Ăn uống:</b> {report.meals}
                </p>
              )}
              {report.sleep && (
                <p style={{ fontSize: '14px', color: '#1e293b' }}>
                  <b>Giấc ngủ:</b> {report.sleep}
                </p>
              )}
              {report.health && (
                <p style={{ fontSize: '14px', color: '#1e293b' }}>
                  <b>Sức khỏe:</b> {report.health}
                </p>
              )}
              {report.studentNotes?.length > 0 && (
                <p
                  className="care-private-summary"
                  style={{
                    fontSize: '13.5px',
                    fontWeight: 700,
                    color: '#92400e',
                    background: '#fffbeb',
                    padding: '6px 10px',
                    borderRadius: 8
                  }}
                >
                  <b>Lưu ý riêng ({report.studentNotes.length} bé):</b>{' '}
                  {report.studentNotes.map((note) => note.studentName).join(', ')}
                </p>
              )}
            </article>
          ))
        ) : (
          <div className="empty-state compact" style={{ fontSize: '14.5px', color: '#334155' }}>
            Chưa có nhật ký chăm sóc lớp nào được lưu.
          </div>
        )}
      </div>
    </section>
  );
}
