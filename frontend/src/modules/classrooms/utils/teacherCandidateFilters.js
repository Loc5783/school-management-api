import { POSITION_LABELS } from '../../../utils/roleWorkspaceConfig';
import { matchesVietnameseKeyword } from '../../../utils/vietnameseSearch';

export const DEFAULT_CAMPUS = 'Cơ sở chính';

/**
 * Chuẩn hóa tên phân hiệu để đối chiếu không phân biệt chữ hoa/thường.
 * @param {string} name
 * @returns {string}
 */
export const normalizeCampusKey = (name) => String(name || DEFAULT_CAMPUS).trim().toLowerCase();

/**
 * Trả về nhãn chuyên môn gốc của nhân sự đứng lớp (tránh ghi cứng "Giáo viên chủ nhiệm"
 * cho mọi nhân sự có `position === 'teacher'` khi họ chưa chủ nhiệm hoặc đang làm GV phụ).
 * @param {object} teacher
 * @returns {{ label: string, isAssistant: boolean }}
 */
export const describeTeacherSpecialty = (teacher) => {
  const rawPos = String(teacher?.position || '').trim().toLowerCase();
  if (rawPos === 'assistant_teacher') {
    return { label: 'Bảo mẫu / GV phụ', isAssistant: true };
  }
  if (!rawPos || rawPos === 'teacher') {
    return { label: 'Giáo viên đứng lớp', isAssistant: false };
  }
  return {
    label: POSITION_LABELS[rawPos] || 'Giáo viên đứng lớp',
    isAssistant: false
  };
};

/**
 * Lấy chữ cái viết tắt (1–2 ký tự) hiển thị trên Avatar nhân sự.
 * @param {string} fullName
 * @returns {string}
 */
export const getTeacherInitials = (fullName) => {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
};

/**
 * Kiểm tra ứng viên giáo viên có khớp từ khóa tìm kiếm tiếng Việt không dấu hay không.
 * @param {string} keyword
 * @param {object} teacher
 * @returns {boolean}
 */
export const matchTeacherCandidateSearch = (keyword, teacher) => {
  const specialty = describeTeacherSpecialty(teacher);
  return matchesVietnameseKeyword(keyword, [
    teacher?.profile?.fullName,
    teacher?.username,
    teacher?.employeeCode,
    specialty.label,
    POSITION_LABELS[teacher?.position],
    teacher?.campus,
    teacher?.currentHomeroomClass?.name
  ]);
};

/**
 * Tổng hợp trạng thái phân công của một ứng viên đối với lớp đang mở hộp thoại.
 * Sắp xếp ưu tiên: (1) Đang chọn làm GVCN lớp này -> (2) Đang chọn làm GV phụ lớp này
 * -> (3) Giáo viên chưa vướng chủ nhiệm lớp khác -> (4) Giáo viên đã chủ nhiệm lớp khác.
 * @param {object} params
 * @param {object} params.teacher
 * @param {string} params.classroomId
 * @param {string} params.selectedHomeroomId
 * @param {Array<string>} params.supportIds
 * @returns {object}
 */
export const resolveCandidateAssignmentMeta = ({
  teacher,
  classroomId,
  selectedHomeroomId,
  supportIds = []
}) => {
  const tid = String(teacher?._id || '');
  const currentClassId = String(classroomId || '');
  const isCurrentHomeroom = Boolean(tid && tid === String(selectedHomeroomId || ''));
  const isCurrentSupport = Boolean(tid && !isCurrentHomeroom && supportIds.includes(tid));

  const otherHomeroomClass =
    teacher?.currentHomeroomClass && String(teacher.currentHomeroomClass._id) !== currentClassId
      ? teacher.currentHomeroomClass
      : null;

  const otherSupportClasses = (teacher?.currentSupportClasses || []).filter(
    (cls) => String(cls._id) !== currentClassId
  );

  const specialty = describeTeacherSpecialty(teacher);
  let priorityRank = 2;
  if (isCurrentHomeroom) priorityRank = 0;
  else if (isCurrentSupport) priorityRank = 1;
  else if (otherHomeroomClass) priorityRank = 4;
  else if (otherSupportClasses.length > 0) priorityRank = 3;

  return {
    tid,
    fullName: teacher?.profile?.fullName || teacher?.username || 'Giáo viên',
    identityCode:
      teacher?.hasAccount === false
        ? `Mã NV: ${teacher?.employeeCode || '—'}`
        : `@${teacher?.username || ''}`,
    specialtyLabel: specialty.label,
    isAssistant: specialty.isAssistant,
    isCurrentHomeroom,
    isCurrentSupport,
    otherHomeroomClass,
    otherSupportClasses,
    canBeHomeroom: !otherHomeroomClass,
    priorityRank
  };
};

/**
 * Trích xuất thông tin giáo viên chủ nhiệm hoặc giáo viên phụ đã ngừng hoạt động nhưng vẫn còn lưu vết trên lớp.
 * @param {object} params
 * @returns {{ staleHomeroomInfo: object|null, staleSupportEntries: Array<object> }}
 */
export const extractStaleTeacherEntries = ({
  classroom,
  teacherAssignment,
  selectedHomeroom,
  activeTeacherIdSet
}) => {
  const originalHomeroomEntry = classroom?.teachers?.find((a) => a.role === 'homeroom');
  const staleHomeroomInfo =
    teacherAssignment?.teacherId && !selectedHomeroom
      ? {
          id: String(teacherAssignment.teacherId),
          name:
            originalHomeroomEntry?.teacherName ||
            classroom?.homeroomTeacherId?.profile?.fullName ||
            classroom?.homeroomTeacherId?.username ||
            'Giáo viên không còn hoạt động',
          status:
            classroom?.homeroomTeacherId?.status ||
            originalHomeroomEntry?.teacherStatus ||
            originalHomeroomEntry?.status ||
            'inactive'
        }
      : null;

  const staleSupportEntries = (teacherAssignment?.supportTeacherIds || [])
    .filter((sid) => !activeTeacherIdSet.has(String(sid)))
    .map((sid) => {
      const matched = (classroom?.teachers || []).find(
        (a) => a.role === 'support' && String(a.teacherId?._id || a.teacherId || '') === String(sid)
      );
      return {
        id: String(sid),
        name: matched?.teacherName || 'Giáo viên không còn hoạt động',
        status: matched?.teacherId?.status || matched?.teacherStatus || matched?.status || 'inactive'
      };
    });

  return { staleHomeroomInfo, staleSupportEntries };
};
