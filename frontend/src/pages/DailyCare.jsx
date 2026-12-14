/**
 * Sổ Chăm Sóc Lớp & Thông Báo Phụ Huynh — Giao diện thông minh, chữ rõ nét, cảnh báo ổn định:
 * 1. Bộ chọn lớp trực quan bằng thẻ (hiển thị rõ Tên lớp, Khối tuổi, Sĩ số học sinh & trạng thái Đã ghi / Chưa ghi hôm nay).
 * 2. Tab Gửi Thông Báo Chung hỗ trợ chọn nhanh 1 lớp, nhiều lớp hoặc tất cả các lớp phụ trách trong 1 lần gửi,
 *    kèm thanh xem trước đối tượng nhận & cảnh báo sớm khi lớp chưa có học sinh / phụ huynh kích hoạt.
 * 3. Tự động nạp lại nội dung Sổ chăm sóc đã lưu trong ngày khi chuyển lớp/ngày để giáo viên chủ nhiệm & giáo viên phụ lớp
 *    bổ sung chung mà không bao giờ ghi đè mất dữ liệu của nhau.
 * 4. Khung thông báo & cảnh báo 4 mức (Thành công · Cảnh báo · Lỗi · Thông tin) cố định bố cục, tự cuộn tới tầm nhìn.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import AppShell from '../components/AppShell';
import Icon from '../components/Icon';
import StudentPagination from '../components/StudentPagination';
import { listStudents } from '../api/students';
import api from '../api/axiosConfig';
import { getStoredUser } from '../utils/storage';
import { toVietnamDateInput } from '../utils/dateHelpers';
import { formatAgeGroupLabel } from '../utils/preschoolOptions';

const getTodayYmd = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

const toReportDateKey = (report) => {
  if (report?.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(report.dateKey)) {
    return report.dateKey;
  }
  return toVietnamDateInput(report?.reportDate);
};

const formatDateVN = (ymdOrIso) => {
  if (!ymdOrIso) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(ymdOrIso))) {
    return String(ymdOrIso).split('-').reverse().join('/');
  }
  const d = new Date(ymdOrIso);
  return Number.isNaN(d.getTime()) ? String(ymdOrIso) : d.toLocaleDateString('vi-VN');
};

const createEmptyCare = (classroomId = '', reportDate = getTodayYmd()) => ({
  classroomId,
  reportDate,
  activities: '',
  meals: '',
  sleep: '',
  health: '',
  studentNotes: []
});

/**
 * Cấu hình huy hiệu phân loại Mức độ nghiêm trọng của sự cố / lưu ý học sinh tại lớp (GV-04).
 */
const INCIDENT_SEVERITY_OPTIONS = [
  {
    key: 'mild',
    label: 'Nhẹ',
    bg: '#DCFCE7',
    border: '#86EFAC',
    color: '#166534',
    dot: '#16A34A'
  },
  {
    key: 'medium',
    label: 'Trung bình',
    bg: '#FEF3C7',
    border: '#FCD34D',
    color: '#92400E',
    dot: '#D97706'
  },
  {
    key: 'severe',
    label: 'Nghiêm trọng',
    bg: '#FEE2E2',
    border: '#FCA5A5',
    color: '#991B1B',
    dot: '#DC2626'
  }
];

const SEVERITY_BY_KEY = Object.fromEntries(INCIDENT_SEVERITY_OPTIONS.map((item) => [item.key, item]));

const parseNoteWithSeverity = (rawNote = '') => {
  const raw = String(rawNote || '').trim();
  const match = raw.match(/^\[Mức độ:\s*(Nhẹ|Trung bình|Nghiêm trọng)\]\s*/i);
  if (match) {
    const labelLower = match[1].toLowerCase();
    const severity =
      labelLower === 'nghiêm trọng' ? 'severe' : labelLower === 'trung bình' ? 'medium' : 'mild';
    return {
      severity,
      note: raw.slice(match[0].length).trim()
    };
  }
  return { severity: 'mild', note: raw };
};

const serializeNoteWithSeverity = (severityKey, noteText) => {
  const cleaned = parseNoteWithSeverity(noteText).note;
  if (!cleaned) return '';
  const meta = SEVERITY_BY_KEY[severityKey] || SEVERITY_BY_KEY.mild;
  return `[Mức độ: ${meta.label}] ${cleaned}`.slice(0, 1000);
};

function IncidentSeverityBadge({ severity = 'mild' }) {
  const meta = SEVERITY_BY_KEY[severity] || SEVERITY_BY_KEY.mild;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '2px 9px',
        borderRadius: 999,
        background: meta.bg,
        border: `1px solid ${meta.border}`,
        color: meta.color,
        fontSize: 11.5,
        fontWeight: 800,
        lineHeight: 1.4,
        whiteSpace: 'nowrap'
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: meta.dot
        }}
      />
      <span>Mức độ: {meta.label}</span>
    </span>
  );
}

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

const QUICK_ANNOUNCEMENT_TEMPLATES = [
  {
    label: 'Dặn dò đồ dùng đầu tuần',
    title: 'Dặn dò chuẩn bị đồ dùng cá nhân đầu tuần cho các con',
    content:
      'Kính gửi Quý Phụ huynh, đầu tuần mới nhờ bố mẹ chuẩn bị đầy đủ quần áo dự phòng, khăn mặt và bình nước cá nhân ghi tên bé trong ba lô giúp cô nhé. Trân trọng cảm ơn Phụ huynh!'
  },
  {
    label: 'Giữ ấm khi giao mùa',
    title: 'Lưu ý giữ ấm sức khỏe cho các con khi thời tiết chuyển mùa',
    content:
      'Kính gửi Quý Phụ huynh, thời tiết sáng sớm và chiều muộn đang chuyển lạnh, nhờ bố mẹ mặc thêm áo khoác mỏng và gửi kèm 1–2 bộ đồ dài tay trong cặp cho các con ạ.'
  },
  {
    label: 'Lịch cân đo sức khỏe',
    title: 'Thông báo lịch cân đo & theo dõi sức khỏe định kỳ tại lớp',
    content:
      'Kính gửi Quý Phụ huynh, tuần này lớp sẽ tổ chức cân đo chiều cao, cân nặng định kỳ và cập nhật biểu đồ tăng trưởng trên Cổng Phụ huynh. Nhờ bố mẹ cho các con đi học đầy đủ, đúng giờ nhé ạ!'
  },
  {
    label: 'Hoạt động trải nghiệm lớp',
    title: 'Thông báo hoạt động trải nghiệm & vui chơi tập thể của lớp',
    content:
      'Kính gửi Quý Phụ huynh, lớp sẽ tổ chức hoạt động trải nghiệm kỹ năng cho các con. Nhờ bố mẹ cho bé mặc trang phục gọn gàng, thoải mái để con tham gia vui vẻ cùng các bạn nhé!'
  }
];

export default function DailyCare() {
  const currentUser = getStoredUser() || {};
  const canManageClassrooms = ['admin', 'principal', 'hr'].includes(currentUser.role);
  const [searchParams] = useSearchParams();
  const urlClassroomId = searchParams.get('classroomId') || '';

  const [activeMode, setActiveMode] = useState('care'); // 'care' | 'announcement'
  const [assignedClassrooms, setAssignedClassrooms] = useState([]);
  const [classStudents, setClassStudents] = useState([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [careReports, setCareReports] = useState([]);
  const [announcements, setAnnouncements] = useState([]);

  const [classSearch, setClassSearch] = useState('');
  const [historyScope, setHistoryScope] = useState('selected'); // 'selected' | 'all'

  const [care, setCare] = useState(() => createEmptyCare('', getTodayYmd()));
  const [loadedReportMeta, setLoadedReportMeta] = useState(null);
  const [notePage, setNotePage] = useState(1);

  const [selectedAnnouncementClassIds, setSelectedAnnouncementClassIds] = useState([]);
  const [announcement, setAnnouncement] = useState({
    title: '',
    content: ''
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pendingBroadcast, setPendingBroadcast] = useState(null);
  const [feedback, setFeedback] = useState(null); // { tone: 'success' | 'warning' | 'error' | 'info', title: '', message: '' }

  const feedbackRef = useRef(null);
  const studentFetchSeqRef = useRef(0);
  const reportFetchSeqRef = useRef(0);

  const showBanner = useCallback((tone, title, message) => {
    setFeedback({ tone, title, message });
    window.requestAnimationFrame(() => {
      feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, []);

  const classrooms = useMemo(
    () =>
      assignedClassrooms.map((cls) => ({
        id: String(cls._id),
        name: cls.name || 'Lớp học',
        fullName: cls.fullName || '',
        ageGroup: cls.ageGroup || '',
        campus: cls.campus || '',
        assignmentLabel: cls.assignmentLabel || '',
        studentCount: Number(cls.studentCount ?? cls.statistics?.currentStudents ?? 0),
        activeParentCount:
          typeof cls.activeParentCount === 'number' ? cls.activeParentCount : null
      })),
    [assignedClassrooms]
  );

  const filteredPickerClassrooms = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return classrooms;
    return classrooms.filter(
      (cls) =>
        cls.name.toLowerCase().includes(q) ||
        cls.fullName.toLowerCase().includes(q) ||
        cls.campus.toLowerCase().includes(q)
    );
  }, [classrooms, classSearch]);

  // Bản đồ tra nhanh Sổ chăm sóc theo (classroomId + dateKey) để tự nạp dữ liệu đã lưu
  const reportByClassAndDate = useMemo(() => {
    const map = new Map();
    for (const r of careReports) {
      const key = `${String(r.classroomId)}__${toReportDateKey(r)}`;
      if (!map.has(key)) {
        map.set(key, r);
      }
    }
    return map;
  }, [careReports]);

  const syncCareFormWithSavedReport = useCallback(
    async (targetClassId, targetDate, reportsSource = careReports) => {
      if (!targetClassId) return;
      const seq = ++reportFetchSeqRef.current;
      let matched = reportsSource.find(
        (r) => String(r.classroomId) === String(targetClassId) && toReportDateKey(r) === String(targetDate)
      );

      if (!matched && targetDate) {
        try {
          const exactRes = await api.get('/class-communication/care-reports', {
            params: { classroomId: targetClassId, dateKey: targetDate }
          });
          if (seq !== reportFetchSeqRef.current) return;
          matched = (exactRes.data?.data || [])[0] || null;
        } catch {
          if (seq !== reportFetchSeqRef.current) return;
        }
      }

      if (matched) {
        setCare({
          classroomId: String(targetClassId),
          reportDate: String(targetDate),
          activities: matched.activities || '',
          meals: matched.meals || '',
          sleep: matched.sleep || '',
          health: matched.health || '',
          studentNotes: Array.isArray(matched.studentNotes)
            ? matched.studentNotes.map((n) => {
                const parsed = parseNoteWithSeverity(n.note || '');
                return {
                  studentId: String(n.studentId),
                  severity: parsed.severity,
                  note: parsed.note
                };
              })
            : []
        });
        setLoadedReportMeta({
          recordedByName: matched.recordedByName || 'Giáo viên',
          sentAt: matched.sentAt || matched.updatedAt || matched.reportDate
        });
      } else {
        setCare(createEmptyCare(String(targetClassId), String(targetDate)));
        setLoadedReportMeta(null);
      }
      setNotePage(1);
    },
    [careReports]
  );

  const loadClassroomStudents = useCallback(async (classroomId) => {
    const seq = ++studentFetchSeqRef.current;
    await Promise.resolve();
    if (!classroomId) {
      if (seq === studentFetchSeqRef.current) {
        setClassStudents([]);
        setLoadingStudents(false);
      }
      return;
    }
    setLoadingStudents(true);
    try {
      const res = await listStudents({
        classroomId,
        limit: 100,
        sortBy: 'fullName',
        sortOrder: 'asc'
      });
      if (seq === studentFetchSeqRef.current) {
        const items = (res.data?.data || []).filter((s) => s.status !== 'withdrawn');
        setClassStudents(items);
      }
    } catch {
      if (seq === studentFetchSeqRef.current) {
        setClassStudents([]);
      }
    } finally {
      if (seq === studentFetchSeqRef.current) {
        setLoadingStudents(false);
      }
    }
  }, []);

  const load = useCallback(
    async (isManualRefresh = false) => {
      await Promise.resolve();
      setLoading(true);
      if (isManualRefresh) setFeedback(null);
      try {
        const [clsRes, careRes, announcementRes] = await Promise.all([
          api.get('/class-communication/classroom-targets').catch(() => api.get('/classrooms')),
          api.get('/class-communication/care-reports'),
          api.get('/class-communication/announcements')
        ]);

        const clsList = clsRes.data?.data || [];
        const careList = careRes.data?.data || [];
        const annList = announcementRes.data?.data || [];

        setAssignedClassrooms(clsList);
        setCareReports(careList);
        setAnnouncements(annList);

        const validIds = new Set(clsList.map((c) => String(c._id)));
        const preferredFromUrl = urlClassroomId && validIds.has(String(urlClassroomId)) ? String(urlClassroomId) : '';
        const firstId = preferredFromUrl || (clsList[0]?._id ? String(clsList[0]._id) : '');
        const todayYmd = getTodayYmd();

        setCare((curr) => {
          const chosenId = curr.classroomId && validIds.has(String(curr.classroomId)) ? String(curr.classroomId) : firstId;
          const chosenDate = curr.reportDate || todayYmd;
          if (chosenId) {
            const matched = careList.find(
              (r) => String(r.classroomId) === chosenId && toReportDateKey(r) === chosenDate
            );
            if (matched) {
              setLoadedReportMeta({
                recordedByName: matched.recordedByName || 'Giáo viên',
                sentAt: matched.sentAt || matched.updatedAt || matched.reportDate
              });
              return {
                classroomId: chosenId,
                reportDate: chosenDate,
                activities: matched.activities || '',
                meals: matched.meals || '',
                sleep: matched.sleep || '',
                health: matched.health || '',
                studentNotes: Array.isArray(matched.studentNotes)
                  ? matched.studentNotes.map((n) => {
                      const parsed = parseNoteWithSeverity(n.note || '');
                      return {
                        studentId: String(n.studentId),
                        severity: parsed.severity,
                        note: parsed.note
                      };
                    })
                  : []
              };
            }
          }
          setLoadedReportMeta(null);
          return createEmptyCare(chosenId, chosenDate);
        });

        setSelectedAnnouncementClassIds((prev) => {
          const kept = prev.filter((id) => validIds.has(String(id)));
          if (kept.length > 0) return kept;
          return firstId ? [firstId] : [];
        });

        if (isManualRefresh && clsList.length > 0) {
          showBanner('info', 'Đã làm mới dữ liệu', `Tải thành công ${clsList.length} lớp học đang phụ trách.`);
        }
      } catch (error) {
        showBanner(
          'error',
          'Không thể tải dữ liệu Sổ chăm sóc lớp',
          error.response?.data?.message || 'Vui lòng kiểm tra kết nối mạng và bấm Làm mới để thử lại.'
        );
      } finally {
        setLoading(false);
      }
    },
    [showBanner, urlClassroomId]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadClassroomStudents(care.classroomId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [care.classroomId, loadClassroomStudents]);

  const selectCareClassroom = (classroomId) => {
    const nextId = String(classroomId);
    void syncCareFormWithSavedReport(nextId, care.reportDate);
    // Nếu người dùng đang chọn 1 lớp đơn lẻ bên tab Thông báo thì đồng bộ theo cho thuận tiện
    setSelectedAnnouncementClassIds((prev) => (prev.length <= 1 ? [nextId] : prev));
  };

  const changeCareDate = (nextDate) => {
    if (!nextDate) return;
    void syncCareFormWithSavedReport(care.classroomId, nextDate);
  };

  const toggleAnnouncementClass = (classroomId) => {
    const cid = String(classroomId);
    setSelectedAnnouncementClassIds((prev) =>
      prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]
    );
  };

  const applyQuickPhrase = (field, text) => {
    setCare((curr) => {
      const existing = String(curr[field] || '').trim();
      const nextValue = existing ? `${existing} ${text}` : text;
      return { ...curr, [field]: nextValue.slice(0, 1000) };
    });
  };

  const applyAnnouncementTemplate = (tpl) => {
    setAnnouncement((curr) => ({
      title: tpl.title,
      content: curr.content.trim() ? curr.content : tpl.content
    }));
  };

  const addStudentNote = () => {
    setNotePage(Math.ceil((care.studentNotes.length + 1) / 10));
    const used = new Set(care.studentNotes.map((item) => String(item.studentId)));
    const student = classStudents.find((item) => !used.has(String(item._id)));
    if (student) {
      setCare((current) => ({
        ...current,
        studentNotes: [
          ...current.studentNotes,
          { studentId: String(student._id), severity: 'mild', note: '' }
        ]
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

  const activeCareClass = useMemo(
    () => classrooms.find((c) => c.id === String(care.classroomId)) || null,
    [classrooms, care.classroomId]
  );

  const selectedAnnouncementClasses = useMemo(
    () => classrooms.filter((c) => selectedAnnouncementClassIds.includes(c.id)),
    [classrooms, selectedAnnouncementClassIds]
  );

  const announcementSummary = useMemo(() => {
    const totalStudents = selectedAnnouncementClasses.reduce((sum, c) => sum + c.studentCount, 0);
    const hasParentStats = selectedAnnouncementClasses.every((c) => typeof c.activeParentCount === 'number');
    const totalActiveParents = hasParentStats
      ? selectedAnnouncementClasses.reduce((sum, c) => sum + (c.activeParentCount || 0), 0)
      : null;
    const emptyClasses = selectedAnnouncementClasses.filter((c) => c.studentCount === 0);
    return {
      count: selectedAnnouncementClasses.length,
      totalStudents,
      totalActiveParents,
      emptyClasses
    };
  }, [selectedAnnouncementClasses]);

  const filteredCareReports = useMemo(() => {
    if (historyScope === 'all' || !care.classroomId) return careReports;
    return careReports.filter((r) => String(r.classroomId) === String(care.classroomId));
  }, [careReports, historyScope, care.classroomId]);

  const filteredAnnouncements = useMemo(() => {
    if (historyScope === 'all' || selectedAnnouncementClassIds.length === 0) return announcements;
    const set = new Set(selectedAnnouncementClassIds.map(String));
    return announcements.filter((a) => set.has(String(a.classroomId)));
  }, [announcements, historyScope, selectedAnnouncementClassIds]);

  const currentNotePage = Math.min(notePage, Math.max(1, Math.ceil(care.studentNotes.length / 10)));
  const visibleStudentNotes = care.studentNotes
    .map((item, index) => ({ item, index }))
    .slice((currentNotePage - 1) * 10, currentNotePage * 10);

  const submitCare = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!care.classroomId) {
      showBanner('warning', 'Chưa chọn lớp phụ trách', 'Vui lòng chọn một lớp học ở thanh chọn lớp phía trên trước khi lưu sổ.');
      return;
    }

    const hasCommonContent = ['activities', 'meals', 'sleep', 'health'].some(
      (k) => String(care[k] || '').trim().length > 0
    );
    const validPrivateNotes = care.studentNotes.filter((n) => String(n.note || '').trim().length > 0);
    if (!hasCommonContent && validPrivateNotes.length === 0) {
      showBanner(
        'warning',
        'Sổ chăm sóc đang để trống',
        'Vui lòng chọn ít nhất một câu mẫu nhận xét chung hoặc nhập lưu ý riêng cho bé trước khi bấm Lưu.'
      );
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        ...care,
        studentNotes: care.studentNotes
          .filter((n) => String(n.note || '').trim().length > 0)
          .map((n) => ({
            studentId: n.studentId,
            note: serializeNoteWithSeverity(n.severity || 'mild', n.note)
          }))
      };
      const response = await api.put('/class-communication/care-reports', payload);
      const listRes = await api.get('/class-communication/care-reports');
      const nextList = listRes.data?.data || [];
      setCareReports(nextList);

      const savedReport = response.data?.data;
      if (savedReport) {
        setLoadedReportMeta({
          recordedByName: savedReport.recordedByName || 'Giáo viên',
          sentAt: savedReport.sentAt || new Date().toISOString()
        });
      }

      const meta = response.data?.meta || {};
      const notifiedParents = Number(meta.notifiedParentCount ?? -1);
      const studentCount = Number(meta.studentCount ?? activeCareClass?.studentCount ?? 0);

      if (studentCount === 0 || notifiedParents === 0) {
        showBanner(
          'warning',
          'Đã lưu Sổ chăm sóc lớp (Chưa có tài khoản Phụ huynh nhận tin đẩy)',
          response.data?.message ||
            'Nội dung sổ đã lưu an toàn cho lớp, nhưng lớp hiện chưa có học sinh hoặc tài khoản Phụ huynh đang hoạt động.'
        );
      } else {
        showBanner(
          'success',
          'Lưu & gửi Sổ chăm sóc thành công',
          response.data?.message || 'Đã lưu và gửi thông báo Sổ chăm sóc tới Phụ huynh trong lớp.'
        );
      }
    } catch (error) {
      showBanner(
        'error',
        'Không thể lưu Sổ chăm sóc lớp',
        error.response?.data?.message || 'Đã xảy ra lỗi khi kết nối máy chủ. Vui lòng thử lại.'
      );
    } finally {
      setSaving(false);
    }
  };

  const executeAnnouncementBroadcast = async (targetClassIds, cleanTitle, cleanContent) => {
    setPendingBroadcast(null);
    setSaving(true);
    setFeedback(null);
    try {
      const response = await api.post('/class-communication/announcements', {
        classroomId: targetClassIds[0],
        classroomIds: targetClassIds,
        title: cleanTitle,
        content: cleanContent
      });

      setAnnouncement({ title: '', content: '' });
      const listRes = await api.get('/class-communication/announcements');
      setAnnouncements(listRes.data?.data || []);

      const meta = response.data?.meta || {};
      const notifiedParents = Number(meta.notifiedParentCount ?? -1);
      const totalStudents = Number(meta.totalStudents ?? announcementSummary.totalStudents);

      if (totalStudents === 0 || notifiedParents === 0) {
        showBanner(
          'warning',
          'Đã đăng bảng tin lớp (Lưu ý số Phụ huynh nhận tin)',
          response.data?.message ||
            'Bảng tin đã được lưu cho lớp, tuy nhiên lớp hiện chưa có tài khoản Phụ huynh đang hoạt động để nhận chuông thông báo.'
        );
      } else {
        showBanner(
          'success',
          'Phát thông báo lớp thành công',
          response.data?.message || 'Đã gửi thông báo đến toàn bộ Phụ huynh của lớp đã chọn.'
        );
      }
    } catch (error) {
      showBanner(
        'error',
        'Không thể gửi thông báo lớp',
        error.response?.data?.message || 'Đã xảy ra lỗi khi phát thông báo. Vui lòng kiểm tra và thử lại.'
      );
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!pendingBroadcast) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !saving) setPendingBroadcast(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pendingBroadcast, saving]);

  const sendAnnouncement = async (event) => {
    event.preventDefault();
    if (saving) return;

    if (selectedAnnouncementClassIds.length === 0) {
      showBanner(
        'warning',
        'Chưa chọn lớp nhận thông báo',
        'Vui lòng chọn ít nhất 1 lớp nhận thông báo trước khi gửi.'
      );
      return;
    }

    const cleanTitle = announcement.title.trim();
    const cleanContent = announcement.content.trim();
    if (!cleanTitle || !cleanContent) {
      showBanner(
        'warning',
        'Thiếu tiêu đề hoặc nội dung',
        'Vui lòng nhập đủ Tiêu đề và Nội dung thông báo.'
      );
      return;
    }

    if (selectedAnnouncementClassIds.length >= 1) {
      setPendingBroadcast({
        classIds: [...selectedAnnouncementClassIds],
        classNames: selectedAnnouncementClasses.map((c) => c.name),
        totalStudents: announcementSummary.totalStudents,
        totalParents: announcementSummary.totalActiveParents,
        title: cleanTitle,
        content: cleanContent
      });
    }
  };

  return (
    <AppShell
      title="Sổ Chăm Sóc & Thông Báo Lớp"
      actions={
        <div className="classroom-actions">
          <button
            type="button"
            className="button button-secondary"
            disabled={loading || saving}
            onClick={() => void load(true)}
          >
            <Icon name="refresh" size={15} />
            Làm mới
          </button>
          <Link className="button button-soft-emerald" to="/attendance">
            <Icon name="attendance" size={16} />
            Điểm danh &amp; Trả trẻ
          </Link>
        </div>
      }
    >
      <div className="finance-workspace">
        {/* Khung Thông báo / Cảnh báo cố định, rõ nét, không giật trang */}
        {feedback && (
          <div
            ref={feedbackRef}
            className={`dc-feedback-box is-${feedback.tone}`}
            role={feedback.tone === 'error' || feedback.tone === 'warning' ? 'alert' : 'status'}
          >
            <div className="dc-feedback-icon" aria-hidden="true">
              <Icon
                name={
                  feedback.tone === 'success'
                    ? 'check'
                    : feedback.tone === 'info'
                      ? 'bell'
                      : 'alertCircle'
                }
                size={20}
              />
            </div>
            <div className="dc-feedback-copy">
              <strong>{feedback.title}</strong>
              <span>{feedback.message}</span>
            </div>
            <button
              type="button"
              className="dc-feedback-close"
              aria-label="Đóng thông báo"
              onClick={() => setFeedback(null)}
            >
              ✕
            </button>
          </div>
        )}

        {loading ? (
          <section className="content-card">
            <div className="inline-loader" style={{ fontSize: '15px' }}>
              <span className="loading-orb" />
              Đang tải danh sách lớp phụ trách và sổ chăm sóc...
            </div>
          </section>
        ) : !classrooms.length ? (
          <section className="teacher-unassigned-card">
            <div className="teacher-unassigned-icon">
              <Icon name="classes" size={28} />
            </div>
            <h3>
              {canManageClassrooms
                ? 'Nhà trường hiện chưa có lớp học nào đang hoạt động'
                : 'Tài khoản của bạn chưa được phân công phụ trách lớp học'}
            </h3>
            <p>
              {canManageClassrooms
                ? 'Hãy khởi tạo lớp học mới để bắt đầu ghi Sổ chăm sóc hằng ngày và gửi Thông báo chung tới Phụ huynh.'
                : 'Để ghi Sổ chăm sóc hằng ngày và gửi Thông báo cho Phụ huynh, vui lòng nhờ Quản trị trường gán bạn làm Giáo viên chủ nhiệm hoặc Giáo viên phụ lớp tại mục "Quản lý Khung Lớp học" (hoặc bộ phận HR phân công lớp).'}
            </p>
            <div className="classroom-actions" style={{ justifyContent: 'center', marginTop: 16 }}>
              <button type="button" className="button button-secondary" onClick={() => void load(true)}>
                <Icon name="refresh" size={16} />
                Kiểm tra lại phân công
              </button>
              {canManageClassrooms ? (
                <Link to="/classrooms" className="button button-primary">
                  <Icon name="classes" size={16} />
                  Mở Quản lý Lớp học
                </Link>
              ) : (
                <Link to="/profile?tab=schedule" className="button button-primary">
                  <Icon name="calendar" size={16} />
                  Xem Lịch phân công của tôi
                </Link>
              )}
            </div>
          </section>
        ) : (
          <>
            {/* Thanh 2 Tab lớn phân màu chức năng rõ ràng */}
            <div className="teacher-mode-tabs" role="tablist" aria-label="Chọn chức năng sổ lớp">
              <button
                type="button"
                role="tab"
                aria-selected={activeMode === 'care'}
                className={`teacher-mode-tab ${activeMode === 'care' ? 'active-emerald' : ''}`}
                onClick={() => setActiveMode('care')}
              >
                <Icon name="attendance" size={19} />
                <span>1. Nhật ký Ăn ngủ &amp; Sức khỏe</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeMode === 'announcement'}
                className={`teacher-mode-tab ${activeMode === 'announcement' ? 'active-blue' : ''}`}
                onClick={() => setActiveMode('announcement')}
              >
                <Icon name="bell" size={19} />
                <span>2. Thông báo Phụ huynh lớp</span>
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
                      <h2 style={{ fontSize: '19px', color: '#0f172a' }}>Tình hình sinh hoạt cả lớp trong ngày</h2>
                    </div>
                  </div>

                  {/* Bộ chọn Lớp & Ngày thông minh cho Sổ chăm sóc */}
                  <div className="dc-class-picker-card">
                    <div className="dc-picker-top">
                      <div>
                        <span className="dc-picker-label">
                          Chọn lớp ghi sổ ({classrooms.length} lớp phụ trách)
                        </span>
                        <small className="dc-picker-sub">
                          Chấm xanh báo hiệu lớp đã lưu sổ trong ngày {formatDateVN(care.reportDate)}
                        </small>
                      </div>

                      <div className="dc-date-inline">
                        <label htmlFor="dc-care-date">Ngày ghi sổ:</label>
                        <input
                          id="dc-care-date"
                          type="date"
                          max={getTodayYmd()}
                          value={care.reportDate}
                          onChange={(event) => changeCareDate(event.target.value)}
                          required
                        />
                      </div>
                    </div>

                    {classrooms.length > 5 && (
                      <input
                        type="search"
                        className="dc-class-search"
                        value={classSearch}
                        onChange={(e) => setClassSearch(e.target.value)}
                        placeholder="Tìm nhanh theo tên lớp (VD: MGB3A, Nhà trẻ...)"
                        aria-label="Tìm nhanh lớp học"
                      />
                    )}

                    <div className="dc-class-chip-grid" role="radiogroup" aria-label="Chọn lớp ghi sổ chăm sóc">
                      {filteredPickerClassrooms.map((cls) => {
                        const isSelected = cls.id === String(care.classroomId);
                        const hasReportForDate = reportByClassAndDate.has(`${cls.id}__${care.reportDate}`);
                        return (
                          <button
                            key={cls.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            className={`dc-class-chip ${isSelected ? 'is-selected-emerald' : ''}`}
                            onClick={() => selectCareClassroom(cls.id)}
                          >
                            <span
                              className={`dc-status-dot ${hasReportForDate ? 'is-done' : 'is-pending'}`}
                              aria-hidden="true"
                            />
                            <span className="dc-chip-main">
                              <strong>Lớp {cls.name}</strong>
                              <small>
                                {cls.studentCount} học sinh
                                {cls.ageGroup ? ` · ${formatAgeGroupLabel(cls.ageGroup)}` : ''}
                                {cls.assignmentLabel ? ` · ${cls.assignmentLabel}` : ''}
                              </small>
                            </span>
                            <span className={`dc-chip-tag ${hasReportForDate ? 'is-done' : ''}`}>
                              {hasReportForDate ? 'Đã ghi' : 'Chưa ghi'}
                            </span>
                          </button>
                        );
                      })}
                      {filteredPickerClassrooms.length === 0 && (
                        <small className="field-help">Không tìm thấy lớp khớp với từ khóa &ldquo;{classSearch}&rdquo;.</small>
                      )}
                    </div>

                    {/* Cảnh báo thông minh theo trạng thái thực tế của lớp đang chọn */}
                    {loadedReportMeta && (
                      <div className="dc-inline-alert is-info">
                        <span>
                          <strong>Đã có bản lưu ngày {formatDateVN(care.reportDate)}</strong> ({loadedReportMeta.recordedByName}). Bạn có thể bổ sung rồi bấm Lưu cập nhật.
                        </span>
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ minHeight: 32, padding: '0 10px', fontSize: 12.5 }}
                          onClick={() => {
                            setCare(createEmptyCare(care.classroomId, care.reportDate));
                            setLoadedReportMeta(null);
                          }}
                        >
                          Làm trắng
                        </button>
                      </div>
                    )}

                    {activeCareClass && activeCareClass.studentCount === 0 && !loadingStudents && classStudents.length === 0 && (
                      <div className="dc-inline-alert is-warning">
                        <span>
                          Lớp <strong>{activeCareClass.name}</strong> hiện chưa có học sinh đang theo học.
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="student-form-grid" style={{ marginTop: 14 }}>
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
                            Sự cố tại lớp &amp; Lưu ý riêng từng học sinh ({classStudents.length} bé — chỉ Phụ huynh bé đó thấy)
                          </strong>
                          <small style={{ fontSize: '13px', color: '#475569' }}>
                            Chọn mức độ nghiêm trọng (Nhẹ · Trung bình · Nghiêm trọng) để phân loại trực quan trong sổ theo dõi sự cố lớp.
                          </small>
                        </div>
                        <button
                          type="button"
                          className="button button-amber"
                          onClick={addStudentNote}
                          disabled={
                            loadingStudents ||
                            !classStudents.length ||
                            care.studentNotes.length >= classStudents.length
                          }
                        >
                          <Icon name="plus" size={16} />
                          {loadingStudents ? 'Đang tải HS...' : 'Thêm sự cố / lưu ý riêng'}
                        </button>
                      </div>

                      {care.studentNotes.length ? (
                        visibleStudentNotes.map(({ item, index }) => {
                          const currentSev = item.severity || 'mild';
                          return (
                            <div
                              key={`${item.studentId}-${index}`}
                              style={{
                                marginTop: 10,
                                padding: '10px 12px',
                                borderRadius: 10,
                                background: '#FFFFFF',
                                border: '1px solid #FDE68A',
                                display: 'grid',
                                gap: 8
                              }}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: 8
                                }}
                              >
                                <select
                                  value={item.studentId}
                                  onChange={(event) => updateStudentNote(index, 'studentId', event.target.value)}
                                  style={{ fontSize: '14px', fontWeight: 700, maxWidth: 260 }}
                                  aria-label="Chọn học sinh ghi nhận sự cố hoặc lưu ý"
                                >
                                  {classStudents.map((student) => (
                                    <option
                                      key={student._id}
                                      value={student._id}
                                      disabled={care.studentNotes.some(
                                        (note, noteIndex) =>
                                          noteIndex !== index && String(note.studentId) === String(student._id)
                                      )}
                                    >
                                      {student.fullName}
                                    </option>
                                  ))}
                                </select>

                                <div
                                  role="group"
                                  aria-label="Chọn mức độ nghiêm trọng"
                                  style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                                >
                                  <small style={{ fontWeight: 700, color: '#475569', fontSize: 12 }}>Mức độ:</small>
                                  {INCIDENT_SEVERITY_OPTIONS.map((sev) => {
                                    const active = currentSev === sev.key;
                                    return (
                                      <button
                                        key={sev.key}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => updateStudentNote(index, 'severity', sev.key)}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 5,
                                          padding: '4px 10px',
                                          borderRadius: 999,
                                          border: `1.5px solid ${active ? sev.dot : '#CBD5E1'}`,
                                          background: active ? sev.bg : '#F8FAFC',
                                          color: active ? sev.color : '#475569',
                                          fontWeight: active ? 800 : 600,
                                          fontSize: 12,
                                          cursor: 'pointer'
                                        }}
                                      >
                                        <span
                                          aria-hidden="true"
                                          style={{
                                            width: 7,
                                            height: 7,
                                            borderRadius: '50%',
                                            background: sev.dot
                                          }}
                                        />
                                        {sev.label}
                                      </button>
                                    );
                                  })}
                                  <button
                                    type="button"
                                    className="button button-danger"
                                    style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }}
                                    onClick={() => removeStudentNote(index)}
                                    aria-label="Xóa sự cố / lưu ý riêng này"
                                  >
                                    Xóa
                                  </button>
                                </div>
                              </div>

                              <textarea
                                rows="2"
                                value={item.note}
                                onChange={(event) => updateStudentNote(index, 'note', event.target.value)}
                                placeholder="Ví dụ: Con trượt chân trầy nhẹ đầu gối ở sân chơi, cô đã rửa sát khuẩn và theo dõi ổn định..."
                                maxLength="960"
                                required
                                style={{ fontSize: '14px', width: '100%' }}
                              />
                            </div>
                          );
                        })
                      ) : (
                        <p style={{ margin: '4px 0 0', fontSize: '14px', color: '#475569', fontWeight: 600 }}>
                          {classStudents.length > 0
                            ? 'Hôm nay chưa có sự cố tại lớp hay học sinh nào cần gắn lưu ý riêng.'
                            : 'Lớp hiện chưa có danh sách học sinh đang theo học để gắn lưu ý riêng.'}
                        </p>
                      )}
                      <StudentPagination total={care.studentNotes.length} page={currentNotePage} onChange={setNotePage} />
                    </div>

                    <div className="form-actions form-wide">
                      <button type="submit" className="button button-emerald" disabled={saving || !care.classroomId}>
                        <Icon name="check" size={18} />
                        {saving
                          ? 'Đang lưu & gửi...'
                          : loadedReportMeta
                            ? `Cập nhật & Gửi lại Sổ Lớp ${activeCareClass?.name || ''}`
                            : `Lưu & Gửi Sổ Chăm Sóc Lớp ${activeCareClass?.name || ''}`}
                      </button>
                    </div>
                  </div>
                </form>

                <CareHistory
                  reports={filteredCareReports}
                  totalAll={careReports.length}
                  activeClassName={activeCareClass?.name}
                  hasMultipleClasses={classrooms.length > 1}
                  historyScope={historyScope}
                  onChangeScope={setHistoryScope}
                />
              </section>
            ) : (
              <section
                className="daily-care-layout"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 480px), 1fr))',
                  gap: 18,
                  alignItems: 'start'
                }}
              >
                <form
                  className="content-card student-form"
                  style={{ display: 'grid', gap: 16 }}
                  onSubmit={sendAnnouncement}
                >
                  <div className="card-heading" style={{ marginBottom: 0 }}>
                    <div>
                      <p className="card-kicker" style={{ color: '#1B6B32', fontWeight: 800 }}>
                        BẢNG TIN &amp; DẶN DÒ PHỤ HUYNH
                      </p>
                      <h2 style={{ fontSize: '19px', color: '#0f172a', margin: '2px 0 0' }}>
                        Gửi thông báo chung tới Phụ huynh nhiều lớp
                      </h2>
                    </div>
                  </div>

                  {/* Bộ chọn Lớp gửi thông báo thông minh: Gọn thoáng trên màn hình laptop 1366px (GV-06) */}
                  <div
                    className="dc-class-picker-card is-blue"
                    style={{
                      padding: '14px 16px',
                      borderRadius: 14,
                      display: 'grid',
                      gap: 12
                    }}
                  >
                    <div
                      className="dc-picker-top"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        flexWrap: 'wrap',
                        gap: 10
                      }}
                    >
                      <div>
                        <span className="dc-picker-label" style={{ display: 'block', fontSize: 14, fontWeight: 800 }}>
                          1. Chọn lớp nhận thông báo ({selectedAnnouncementClassIds.length}/{classrooms.length} lớp đang chọn)
                        </span>
                        <small className="dc-picker-sub" style={{ display: 'block', marginTop: 2 }}>
                          {classrooms.length === 1
                            ? 'Đã tự động chọn lớp phụ trách của bạn'
                            : 'Chạm vào thẻ lớp để chọn một hoặc nhiều lớp nhận cùng một thông báo'}
                        </small>
                      </div>

                      {classrooms.length > 1 && (
                        <div
                          className="dc-quick-select-actions"
                          style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}
                        >
                          <button
                            type="button"
                            className="finance-filter-pill"
                            style={{ padding: '5px 11px', fontSize: 12.5, fontWeight: 700 }}
                            onClick={() => setSelectedAnnouncementClassIds(classrooms.map((c) => c.id))}
                          >
                            ✓ Chọn tất cả ({classrooms.length} lớp)
                          </button>
                          {care.classroomId && (
                            <button
                              type="button"
                              className="finance-filter-pill"
                              style={{ padding: '5px 11px', fontSize: 12.5, fontWeight: 700 }}
                              onClick={() => setSelectedAnnouncementClassIds([String(care.classroomId)])}
                            >
                              Chỉ lớp {activeCareClass?.name || 'đang xem'}
                            </button>
                          )}
                          {selectedAnnouncementClassIds.length > 0 && (
                            <button
                              type="button"
                              className="finance-filter-pill"
                              style={{ padding: '5px 11px', fontSize: 12.5 }}
                              onClick={() => setSelectedAnnouncementClassIds([])}
                            >
                              Bỏ chọn
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {classrooms.length > 5 && (
                      <input
                        type="search"
                        className="dc-class-search"
                        value={classSearch}
                        onChange={(e) => setClassSearch(e.target.value)}
                        placeholder="Tìm nhanh lớp cần gửi thông báo..."
                        aria-label="Tìm nhanh lớp gửi thông báo"
                      />
                    )}

                    <div
                      className="dc-class-chip-grid"
                      role="group"
                      aria-label="Danh sách lớp nhận thông báo"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))',
                        gap: 10
                      }}
                    >
                      {filteredPickerClassrooms.map((cls) => {
                        const checked = selectedAnnouncementClassIds.includes(cls.id);
                        const isSingleLocked = classrooms.length === 1;
                        return (
                          <button
                            key={cls.id}
                            type="button"
                            aria-pressed={checked}
                            className={`dc-class-chip ${checked ? 'is-selected-blue' : ''}`}
                            style={{
                              padding: '10px 12px',
                              borderRadius: 11,
                              minHeight: 54,
                              textAlign: 'left'
                            }}
                            onClick={() => {
                              if (!isSingleLocked) toggleAnnouncementClass(cls.id);
                            }}
                          >
                            <span className={`dc-check-box ${checked ? 'is-checked' : ''}`} aria-hidden="true">
                              {checked ? '✓' : ''}
                            </span>
                            <span className="dc-chip-main">
                              <strong>Lớp {cls.name}</strong>
                              <small>
                                {cls.studentCount} học sinh
                                {cls.ageGroup ? ` · ${formatAgeGroupLabel(cls.ageGroup)}` : ''}
                              </small>
                            </span>
                            {cls.studentCount === 0 && (
                              <span className="dc-chip-tag is-empty">0 HS</span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Thanh tóm tắt đối tượng nhận gọn gàng trước khi gửi */}
                    {announcementSummary.count === 0 ? (
                      <div className="dc-inline-alert is-error" style={{ margin: 0 }}>
                        <span>Hãy chọn ít nhất 1 lớp học ở trên để gửi thông báo.</span>
                      </div>
                    ) : (
                      <div
                        className={`dc-inline-alert ${
                          announcementSummary.totalStudents === 0 ||
                          announcementSummary.totalActiveParents === 0 ||
                          announcementSummary.emptyClasses.length > 0
                            ? 'is-warning'
                            : 'is-success'
                        }`}
                        style={{ margin: 0, padding: '10px 12px', borderRadius: 10 }}
                      >
                        <span>
                          <strong>Đối tượng nhận ({announcementSummary.count} lớp):</strong>{' '}
                          {selectedAnnouncementClasses.map((c) => c.name).join(', ')} ·{' '}
                          <strong>{announcementSummary.totalStudents} học sinh</strong>
                          {typeof announcementSummary.totalActiveParents === 'number' && (
                            <> · <strong>{announcementSummary.totalActiveParents} TK Phụ huynh</strong></>
                          )}
                          .
                        </span>
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'grid', gap: 14 }}>
                    <div>
                      <span style={{ display: 'block', fontSize: '13.5px', fontWeight: 800, color: '#165B2B', marginBottom: 8 }}>
                        2. Mẫu thông báo điền nhanh 1 chạm (bấm để tự điền tiêu đề &amp; gợi ý nội dung):
                      </span>
                      <div className="teacher-quick-chips" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 0 }}>
                        {QUICK_ANNOUNCEMENT_TEMPLATES.map((tpl) => (
                          <button
                            key={tpl.label}
                            type="button"
                            className="teacher-quick-chip"
                            style={{ padding: '6px 12px', fontSize: 12.5 }}
                            onClick={() => applyAnnouncementTemplate(tpl)}
                          >
                            + {tpl.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
                        <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <span>3. Tiêu đề thông báo *</span>
                          <small style={{ color: '#64748B', fontWeight: 600 }}>{announcement.title.length}/160</small>
                        </span>
                        <input
                          value={announcement.title}
                          onChange={(event) =>
                            setAnnouncement((curr) => ({
                              ...curr,
                              title: event.target.value
                            }))
                          }
                          placeholder="Ví dụ: Dặn dò mang thêm áo ấm và bình nước cá nhân tuần tới"
                          maxLength="160"
                          required
                          style={{ fontSize: '14.5px', minHeight: 44, marginTop: 6, width: '100%' }}
                        />
                      </label>
                    </div>

                    <label style={{ display: 'block', fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
                      <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span>4. Nội dung dặn dò chi tiết *</span>
                        <small style={{ color: '#64748B', fontWeight: 600 }}>{announcement.content.length}/2000</small>
                      </span>
                      <textarea
                        value={announcement.content}
                        onChange={(event) =>
                          setAnnouncement((curr) => ({
                            ...curr,
                            content: event.target.value
                          }))
                        }
                        placeholder="Nhập nội dung ngắn gọn, rõ ràng để Phụ huynh dễ nắm bắt..."
                        maxLength="2000"
                        rows="5"
                        required
                        style={{ fontSize: '14.5px', marginTop: 6, width: '100%', lineHeight: 1.55 }}
                      />
                    </label>

                    <div
                      className="form-actions"
                      style={{
                        display: 'flex',
                        justifyContent: 'flex-end',
                        flexWrap: 'wrap',
                        gap: 10,
                        paddingTop: 6,
                        borderTop: '1px solid #E2E8F0'
                      }}
                    >
                      {(announcement.title || announcement.content) && (
                        <button
                          type="button"
                          className="button button-secondary"
                          style={{ minHeight: 42, padding: '0 16px' }}
                          disabled={saving}
                          onClick={() => setAnnouncement({ title: '', content: '' })}
                        >
                          Xóa nội dung nháp
                        </button>
                      )}
                      <button
                        type="submit"
                        className="button button-primary"
                        style={{ minHeight: 42, padding: '0 18px', fontSize: '14.5px', fontWeight: 800 }}
                        disabled={saving || selectedAnnouncementClassIds.length === 0}
                      >
                        <Icon name="send" size={16} />
                        {saving
                          ? 'Đang gửi thông báo...'
                          : selectedAnnouncementClassIds.length > 1
                            ? `Phát thông báo tới ${selectedAnnouncementClassIds.length} lớp đã chọn`
                            : `Gửi thông báo đến Lớp ${selectedAnnouncementClasses[0]?.name || ''}`}
                      </button>
                    </div>
                  </div>
                </form>

                <section className="content-card">
                  <div className="card-heading" style={{ flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <p className="card-kicker">LỊCH SỬ ĐÃ PHÁT</p>
                      <h2 style={{ fontSize: '18px', color: '#0f172a' }}>
                        Thông báo gần đây ({filteredAnnouncements.length})
                      </h2>
                    </div>
                    {classrooms.length > 1 && (
                      <div className="dc-scope-toggle">
                        <button
                          type="button"
                          className={`finance-filter-pill ${historyScope === 'selected' ? 'is-active' : ''}`}
                          onClick={() => setHistoryScope('selected')}
                        >
                          Lớp đang chọn
                        </button>
                        <button
                          type="button"
                          className={`finance-filter-pill ${historyScope === 'all' ? 'is-active' : ''}`}
                          onClick={() => setHistoryScope('all')}
                        >
                          Tất cả ({announcements.length})
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="daily-care-history">
                    {filteredAnnouncements.length ? (
                      filteredAnnouncements.slice(0, 12).map((item) => (
                        <article key={item._id} className="dc-history-card">
                          <div className="dc-history-head">
                            <div>
                              {item.className && <span className="dc-history-class-badge">Lớp {item.className}</span>}
                              <strong style={{ fontSize: '15px', color: '#0f172a' }}>{item.title}</strong>
                            </div>
                            <small style={{ fontSize: '12.5px', color: '#475569', fontWeight: 700, whiteSpace: 'nowrap' }}>
                              {formatDateVN(item.publishedAt || item.createdAt)}
                            </small>
                          </div>
                          <p style={{ fontSize: '14px', color: '#1e293b', margin: '6px 0 8px', lineHeight: 1.55 }}>
                            {item.content}
                          </p>
                          <div className="dc-history-foot">
                            <small style={{ color: '#64748b', fontWeight: 600 }}>
                              Người gửi: {item.createdByName || 'Giáo viên'}
                            </small>
                            <button
                              type="button"
                              className="dc-reuse-btn"
                              onClick={() =>
                                setAnnouncement({
                                  title: item.title || '',
                                  content: item.content || ''
                                })
                              }
                            >
                              Dùng lại nội dung này
                            </button>
                          </div>
                        </article>
                      ))
                    ) : (
                      <div className="empty-state compact" style={{ fontSize: '14.5px', color: '#334155' }}>
                        Chưa có thông báo chung nào trong phạm vi lớp đang chọn.
                      </div>
                    )}
                  </div>
                </section>
              </section>
            )}
          </>
        )}
      </div>

      {/* Hộp thoại xác nhận trước khi phát thông báo lớp — render qua Portal, chuẩn thoáng cho laptop 1366px (GV-06) */}
      {pendingBroadcast &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dc-broadcast-confirm-title"
            onClick={() => !saving && setPendingBroadcast(null)}
            style={{ padding: '16px' }}
          >
            <div
              className="content-card"
              style={{
                width: 'min(580px, calc(100vw - 32px))',
                maxHeight: '88vh',
                overflowY: 'auto',
                background: '#FFFFFF',
                borderRadius: 18,
                padding: '22px 24px',
                boxShadow: '0 24px 60px rgba(15, 23, 42, 0.26)',
                display: 'grid',
                gap: 14
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 12,
                  paddingBottom: 12,
                  borderBottom: '1px solid #E2E8F0'
                }}
              >
                <div>
                  <p className="card-kicker" style={{ color: '#1B6B32', fontWeight: 800, margin: 0 }}>
                    XÁC NHẬN PHÁT THÔNG BÁO CHUNG
                  </p>
                  <h2 id="dc-broadcast-confirm-title" style={{ margin: '4px 0 0', fontSize: 18.5, color: '#0F172A' }}>
                    {pendingBroadcast.classIds.length === 1
                      ? `Gửi thông báo tới Lớp ${pendingBroadcast.classNames[0] || ''}?`
                      : `Gửi thông báo đồng loạt tới ${pendingBroadcast.classIds.length} lớp học?`}
                  </h2>
                </div>
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ minHeight: 34, padding: '0 12px', fontSize: 13 }}
                  aria-label="Đóng hộp thoại"
                  disabled={saving}
                  onClick={() => setPendingBroadcast(null)}
                >
                  Đóng
                </button>
              </div>

              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: '#F0FDF4',
                  border: '1px solid #BBF7D0',
                  display: 'grid',
                  gap: 8,
                  fontSize: 13.5,
                  color: '#14532D'
                }}
              >
                <div>
                  <strong>Đối tượng nhận ({pendingBroadcast.classIds.length} lớp):</strong>{' '}
                  <span>{pendingBroadcast.totalStudents} học sinh</span>
                  {typeof pendingBroadcast.totalParents === 'number' && (
                    <span> · <strong>{pendingBroadcast.totalParents} tài khoản Phụ huynh</strong> nhận thông báo</span>
                  )}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {pendingBroadcast.classNames.map((cName) => (
                    <span
                      key={cName}
                      style={{
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: '#FFFFFF',
                        border: '1px solid #86EFAC',
                        color: '#166534',
                        fontWeight: 700,
                        fontSize: 12
                      }}
                    >
                      Lớp {cName}
                    </span>
                  ))}
                </div>
              </div>

              <div
                style={{
                  padding: '14px 16px',
                  borderRadius: 12,
                  border: '1px solid #DFD3B6',
                  background: '#FFFDF7',
                  maxHeight: 240,
                  overflowY: 'auto'
                }}
              >
                <small style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#64748B', marginBottom: 4 }}>
                  XEM TRƯỚC NỘI DUNG GỬI PHỤ HUYNH:
                </small>
                <strong style={{ display: 'block', fontSize: 15, color: '#0f172a', marginBottom: 6 }}>
                  {pendingBroadcast.title}
                </strong>
                <p style={{ margin: 0, fontSize: 13.8, color: '#334155', lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>
                  {pendingBroadcast.content}
                </p>
              </div>

              <div
                className="form-actions"
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  flexWrap: 'wrap',
                  gap: 10,
                  paddingTop: 10,
                  borderTop: '1px solid #E2E8F0',
                  marginTop: 2
                }}
              >
                <button
                  type="button"
                  className="button button-secondary"
                  style={{ minHeight: 40, padding: '0 16px', fontWeight: 700 }}
                  disabled={saving}
                  onClick={() => setPendingBroadcast(null)}
                >
                  Quay lại chỉnh sửa
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  style={{ minHeight: 40, padding: '0 18px', fontWeight: 800 }}
                  disabled={saving}
                  onClick={() =>
                    void executeAnnouncementBroadcast(
                      pendingBroadcast.classIds,
                      pendingBroadcast.title,
                      pendingBroadcast.content
                    )
                  }
                >
                  <Icon name="send" size={16} />
                  {saving
                    ? 'Đang gửi...'
                    : pendingBroadcast.classIds.length === 1
                      ? `Xác nhận gửi Lớp ${pendingBroadcast.classNames[0] || ''}`
                      : `Xác nhận gửi ${pendingBroadcast.classIds.length} lớp`}
                </button>
              </div>
            </div>
          </div>,
          document.body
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

function CareHistory({
  reports,
  totalAll = 0,
  activeClassName = '',
  hasMultipleClasses = false,
  historyScope = 'selected',
  onChangeScope
}) {
  return (
    <section className="content-card">
      <div className="card-heading" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <p className="card-kicker">NHẬT KÝ ĐÃ LƯU</p>
          <h2 style={{ fontSize: '18px', color: '#0f172a' }}>
            Sổ chăm sóc {historyScope === 'selected' && activeClassName ? `Lớp ${activeClassName}` : 'gần đây'} ({reports.length})
          </h2>
        </div>
        {hasMultipleClasses && (
          <div className="dc-scope-toggle">
            <button
              type="button"
              className={`finance-filter-pill ${historyScope === 'selected' ? 'is-active' : ''}`}
              onClick={() => onChangeScope?.('selected')}
            >
              Lớp đang chọn
            </button>
            <button
              type="button"
              className={`finance-filter-pill ${historyScope === 'all' ? 'is-active' : ''}`}
              onClick={() => onChangeScope?.('all')}
            >
              Tất cả ({totalAll})
            </button>
          </div>
        )}
      </div>
      <div className="daily-care-history">
        {reports.length ? (
          reports.slice(0, 12).map((report) => (
            <article key={report._id} className="dc-history-card">
              <div className="dc-history-head">
                <strong style={{ fontSize: '15.5px', color: '#0f172a' }}>
                  Lớp {report.className} · {formatDateVN(toReportDateKey(report) || report.reportDate)}
                </strong>
                <small style={{ fontSize: '12.5px', color: '#475569', fontWeight: 700 }}>{report.recordedByName}</small>
              </div>
              {report.activities && (
                <p style={{ fontSize: '14px', color: '#1e293b', margin: '4px 0' }}>
                  <b>Hoạt động:</b> {report.activities}
                </p>
              )}
              {report.meals && (
                <p style={{ fontSize: '14px', color: '#1e293b', margin: '4px 0' }}>
                  <b>Ăn uống:</b> {report.meals}
                </p>
              )}
              {report.sleep && (
                <p style={{ fontSize: '14px', color: '#1e293b', margin: '4px 0' }}>
                  <b>Giấc ngủ:</b> {report.sleep}
                </p>
              )}
               {report.health && (
                 <p style={{ fontSize: '14px', color: '#1e293b', margin: '4px 0' }}>
                   <b>Sức khỏe:</b> {report.health}
                 </p>
               )}
               {report.studentNotes?.length > 0 && (
                 <div
                   className="care-private-summary"
                   style={{
                     background: '#FFFDF7',
                     border: '1px solid #FDE68A',
                     padding: '10px 12px',
                     borderRadius: 10,
                     marginTop: 8,
                     display: 'grid',
                     gap: 8
                   }}
                 >
                   <strong style={{ fontSize: '13px', color: '#92400E' }}>
                     Danh sách sự cố lớp &amp; lưu ý riêng ({report.studentNotes.length} học sinh):
                   </strong>
                   <div style={{ display: 'grid', gap: 6 }}>
                     {report.studentNotes.map((note, idx) => {
                       const parsed = parseNoteWithSeverity(note.note || '');
                       return (
                         <div
                           key={note._id || `${note.studentId}-${idx}`}
                           style={{
                             padding: '7px 10px',
                             borderRadius: 8,
                             background: '#FFFFFF',
                             border: '1px solid #E2E8F0',
                             display: 'grid',
                             gap: 4
                           }}
                         >
                           <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                             <strong style={{ fontSize: 13.5, color: '#0F172A' }}>
                               {note.studentName || 'Học sinh'}
                             </strong>
                             <IncidentSeverityBadge severity={parsed.severity} />
                           </div>
                           {parsed.note && (
                             <p style={{ margin: 0, fontSize: 13.2, color: '#334155', lineHeight: 1.45 }}>
                               {parsed.note}
                             </p>
                           )}
                         </div>
                       );
                     })}
                   </div>
                 </div>
               )}
            </article>
          ))
        ) : (
          <div className="empty-state compact" style={{ fontSize: '14.5px', color: '#334155' }}>
            Chưa có nhật ký chăm sóc lớp nào được lưu trong phạm vi đang chọn.
          </div>
        )}
      </div>
    </section>
  );
}
