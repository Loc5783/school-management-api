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
 * Kiểm tra ứng viên giáo viên có khớp từ khóa tìm kiếm tiếng Việt không dấu hay không.
 * @param {string} keyword
 * @param {object} teacher
 * @returns {boolean}
 */
export const matchTeacherCandidateSearch = (keyword, teacher) =>
  matchesVietnameseKeyword(keyword, [
    teacher?.profile?.fullName,
    teacher?.username,
    teacher?.employeeCode,
    POSITION_LABELS[teacher?.position],
    teacher?.campus
  ]);

/**
 * Trích xuất thông tin giáo viên chủ nhiệm hoặc giáo viên phụ đã ngừng hoạt động nhưng vẫn còn lưu vết trên lớp.
 * @param {object} params
 * @param {object} params.classroom
 * @param {object} params.teacherAssignment
 * @param {object|undefined} params.selectedHomeroom
 * @param {Set<string>} params.activeTeacherIdSet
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
