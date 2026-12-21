'use strict';

/**
 * @fileoverview [P3-11] Dịch vụ tra cứu hàng loạt tên Giáo viên chủ nhiệm (GVCN) cho danh sách lớp học.
 * Đảm bảo chỉ dùng 1 truy vấn `$in` duy nhất (triệt tiêu N+1), cách ly chặt theo `tenantFilter`,
 * và dùng để hiển thị đúng tên GVCN phụ trách lớp trên thẻ Sổ chăm sóc thay vì nhãn chung "Ban Giám hiệu".
 */

const mongoose = require('mongoose');
const User = require('../models/zone1_system/User');

/**
 * Rút trích `userId` và `teacherName` dự phòng của Giáo viên chủ nhiệm trên một bản ghi `Classroom`.
 *
 * @param {object} cls Bản ghi lớp học (`.lean()`)
 * @returns {{ homeroomId: string, fallbackName: string }}
 */
function pickHomeroomCandidate(cls) {
  const teacherEntries = Array.isArray(cls?.teachers) ? cls.teachers : [];
  const homeroomEntry = teacherEntries.find((entry) => entry && entry.role === 'homeroom') || null;
  const rawId = cls?.homeroomTeacherId || homeroomEntry?.teacherId || null;
  const homeroomId = rawId && mongoose.Types.ObjectId.isValid(String(rawId)) ? String(rawId) : '';
  const fallbackName = String(homeroomEntry?.teacherName || '').trim();
  return { homeroomId, fallbackName };
}

/**
 * Tạo bản đồ `classroomId -> homeroomTeacherName` cho danh sách lớp học trong cùng trường.
 *
 * @param {Array<object>} classrooms Danh sách lớp học (`.lean()`)
 * @param {object} [tenantFilter={}] Bộ lọc cách ly `tenantId` từ `buildTenantFilter(req)`
 * @returns {Promise<Map<string, string>>} Bản đồ `String(cls._id) -> Tên GVCN` (chuỗi rỗng nếu chưa phân công)
 */
async function resolveHomeroomTeacherNamesByClass(classrooms = [], tenantFilter = {}) {
  const result = new Map();
  if (!Array.isArray(classrooms) || classrooms.length === 0) {
    return result;
  }

  const candidateByClass = new Map();
  const uniqueUserIds = new Set();

  for (const cls of classrooms) {
    const cid = String(cls?._id || '');
    if (!cid) continue;
    const candidate = pickHomeroomCandidate(cls);
    candidateByClass.set(cid, candidate);
    if (candidate.homeroomId) {
      uniqueUserIds.add(candidate.homeroomId);
    }
  }

  const userNameById = new Map();
  if (uniqueUserIds.size > 0) {
    const users = await User.find({
      _id: { $in: [...uniqueUserIds] },
      ...tenantFilter
    })
      .select('_id username profile.fullName status')
      .lean();

    for (const u of users) {
      const displayName = String(u?.profile?.fullName || u?.username || '').trim();
      if (displayName) {
        userNameById.set(String(u._id), displayName);
      }
    }
  }

  for (const [cid, candidate] of candidateByClass.entries()) {
    const resolvedName =
      (candidate.homeroomId ? userNameById.get(candidate.homeroomId) : '') ||
      candidate.fallbackName ||
      '';
    result.set(cid, resolvedName);
  }

  return result;
}

module.exports = {
  pickHomeroomCandidate,
  resolveHomeroomTeacherNamesByClass
};
