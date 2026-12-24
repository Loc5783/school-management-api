'use strict';

/**
 * @fileoverview Bộ điều khiển Quản lý Đón & Trả trẻ (`pickupController.js`).
 * Hỗ trợ song song 2 luồng thực tế tại trường mầm non:
 * 1. Luồng Phụ huynh đăng ký trước trên cổng Phụ huynh / Bảo vệ xác thực OTP người đón lạ.
 * 2. Luồng Trả trẻ trực tiếp 1 chạm tại lớp (`getClassroomPickupRoster` & `directHandover`):
 *    Giáo viên/Bảo vệ chọn trực tiếp Bố/Mẹ/Người được ủy quyền từ hồ sơ học sinh đang có mặt
 *    mà không bắt buộc phụ huynh phải thao tác đặt lịch trước mỗi chiều.
 */

const mongoose = require('mongoose');
const crypto = require('crypto');
const { formatChildLabel } = require('../utils/childNameFormatter');
const PickupRecord = require('../models/zone3_school/PickupRecord');
const { publishCampusRealtimeEvent } = require('../services/realtimeCampusEventHubService');
const Student = require('../models/zone3_school/Student');
const Classroom = require('../models/zone3_school/Classroom');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const Notification = require('../models/zone1_system/Notification');
const StudentGateEvent = require('../models/zone3_school/StudentGateEvent');
const User = require('../models/zone1_system/User');
const Employee = require('../models/zone2_hr/Employee');
const PickupOtpChallenge = require('../models/zone3_school/PickupOtpChallenge');
const StudentProfileChangeRequest = require('../models/zone3_school/StudentProfileChangeRequest');
const { NON_SECURITY_GUARD_POSITION_SET } = require('../middlewares/subRoleAccessMiddleware');
const { normalizePickerRelation, normalizeVehicleType } = require('../constants/preschoolEnums');
const { canAccessStudent, getLinkedStudentIds, isParent } = require('../services/studentAccessService');
const { canAccessClassroom, getTeacherClassroomIds } = require('../services/schoolDataAccessService');
const { isValidObjectId } = require('../utils/idValidation');
const { buildTenantFilter, resolveTenantContext } = require('../services/tenantFilterService');
const {
  getReqCampusContext,
  resolveEffectiveReadCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus,
  assertCampusWriteAccess,
  getScopedClassroomIds,
  recordMatchesCampus
} = require('../services/campusScopeService');
const { runSafeTransaction } = require('../utils/safeTransaction');
const {
  DEFAULT_SCHOOL_TIMEZONE,
  createDateTime,
  getWorkDate,
  getWorkDateRange,
  isValidWorkDate
} = require('../utils/dateHelpers');
const {
  computePickupRosterSummary,
  validateMorningAttendanceBeforePickup,
  validateAdHocPickerInput,
  recordPickupSafetyAuditLogs
} = require('../services/pickupSafetyGuardService');

const PARENT_RELATIONSHIP_LABEL = {
  father: 'Bố',
  mother: 'Mẹ',
  guardian: 'Người giám hộ'
};

const STAFF_PICKUP_ROLES = ['teacher', 'guard', 'admin', 'principal'];

const resolveRequestTenantId = (req) => {
  const resolved = resolveTenantContext(req);
  if (resolved.isValid && resolved.isSaaS && resolved.tenantId) {
    return new mongoose.Types.ObjectId(String(resolved.tenantId));
  }
  return req.tenantId || req.user?.tenantId || null;
};

const today = () => getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
const actorName = (user) => user?.profile?.fullName || user?.username || 'Nhân viên nhà trường';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const createPickupCode = () => crypto.randomBytes(8).toString('hex').toUpperCase();
const PENDING_PICKER_NOTE_TAG = '[CHỜ DUYỆT - ĐỐI CHIẾU CCCD GỐC]';

/**
 * Tìm danh sách người nhận thông báo vận hành Đón/Trả trẻ gồm:
 * 1. Nhân viên Bảo vệ an ninh cổng đang hoạt động (loại trừ Y tế, Tạp vụ, Bảo trì, Lái xe mang `role: 'guard'`).
 * 2. Giáo viên chủ nhiệm / phụ trách trực tiếp của lớp học sinh đó.
 *
 * @param {object} tenantFilter
 * @param {import('mongoose').Types.ObjectId|string|null} classroomId
 * @param {import('mongoose').Types.ObjectId|string|null} excludeUserId
 * @returns {Promise<string[]>} Mảng User._id duy nhất
 */
const resolveSecurityGuardsAndClassTeachers = async (tenantFilter, classroomId, excludeUserId = null) => {
  const [guardUsers, nonSecurityEmployees, classroomDoc] = await Promise.all([
    User.find({ ...tenantFilter, role: 'guard', status: 'active' })
      .select('_id employeeInfo.position')
      .lean(),
    Employee.find({
      ...tenantFilter,
      position: { $in: [...NON_SECURITY_GUARD_POSITION_SET] },
      userId: { $ne: null }
    })
      .select('userId')
      .lean(),
    classroomId && isValidObjectId(classroomId)
      ? Classroom.findOne({ _id: classroomId, ...tenantFilter })
          .select('homeroomTeacherId teachers')
          .lean()
      : Promise.resolve(null)
  ]);

  const nonSecurityUserIds = new Set(nonSecurityEmployees.map((emp) => String(emp.userId)));
  const recipientIds = new Set();

  for (const g of guardUsers) {
    const pos = String(g.employeeInfo?.position || '').trim().toLowerCase();
    if (pos && NON_SECURITY_GUARD_POSITION_SET.has(pos)) continue;
    if (nonSecurityUserIds.has(String(g._id))) continue;
    recipientIds.add(String(g._id));
  }

  if (classroomDoc) {
    const rawTeacherIds = [
      classroomDoc.homeroomTeacherId,
      ...((classroomDoc.teachers || []).map((t) => t?.teacherId))
    ].filter(Boolean);
    if (rawTeacherIds.length > 0) {
      const activeTeachers = await User.find({
        ...tenantFilter,
        _id: { $in: rawTeacherIds },
        status: 'active'
      })
        .select('_id')
        .lean();
      for (const t of activeTeachers) {
        recipientIds.add(String(t._id));
      }
    }
  }

  if (excludeUserId) {
    recipientIds.delete(String(excludeUserId));
  }
  return [...recipientIds];
};

/**
 * Chuẩn hóa phản hồi lỗi cho phân hệ đón trả trẻ:
 * - `ValidationError` của Mongoose -> `422` kèm thông báo tiếng Việt rõ ràng
 * - Xung đột khóa duy nhất `11000` -> `409`
 */
const sendPickupError = (res, error, fallbackMessage, duplicateMessage = null) => {
  if (error?.code === 11000) {
    return res.status(409).json({
      success: false,
      message: duplicateMessage || 'Dữ liệu lượt đón trả bị trùng lặp trong ngày này'
    });
  }
  if (error?.name === 'ValidationError') {
    const firstMsg = Object.values(error.errors || {})[0]?.message;
    return res.status(422).json({
      success: false,
      message: firstMsg || 'Dữ liệu đón trả trẻ không đúng định dạng quy định'
    });
  }
  if (error?.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: 'Định dạng mã định danh hoặc tham số không hợp lệ'
    });
  }
  const status = error?.status || error?.statusCode || 500;
  return res.status(status).json({
    success: false,
    message: status < 500 ? (error?.message || fallbackMessage) : fallbackMessage
  });
};

const extractLast4 = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : digits;
};

const maskForGuard = (raw) => {
  const last4 = extractLast4(raw);
  return last4 ? `***${last4}` : '';
};

const sanitizePickerForRole = (picker, role) => {
  if (!picker) return picker;
  const base = typeof picker.toObject === 'function' ? picker.toObject() : { ...picker };
  if (role === 'guard') {
    base.phone = maskForGuard(base.phone);
    base.identityCardLast4 = maskForGuard(base.identityCardLast4 || base.identityCard);
    delete base.identityCard;
  }
  return base;
};

const buildParentPickerDirectory = (student, pendingPickers = []) => {
  const directory = [];
  const seen = new Set();

  for (let idx = 0; idx < (student?.parents || []).length; idx += 1) {
    const parent = student.parents[idx];
    const fullName = String(parent?.fullName || '').trim();
    if (!fullName) continue;
    const phone = String(parent?.phone || '').trim();
    const dedupKey = `${fullName.toLowerCase()}|${phone.replace(/\D/g, '').slice(-4)}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    directory.push({
      optionValue: `parent:${idx}`,
      pickerId: '',
      fullName,
      phone,
      relationship: PARENT_RELATIONSHIP_LABEL[parent.relationship] || parent.relationship || 'Phụ huynh',
      identityCardLast4: '',
      photoURL: '',
      vehicleType: '',
      vehiclePlate: '',
      isPendingApproval: false,
      source: 'parent'
    });
  }

  for (const picker of student?.authorizedPickers || []) {
    if (!picker || picker.isActive === false || !String(picker.fullName || '').trim()) continue;
    const fullName = String(picker.fullName).trim();
    const phone = String(picker.phone || '').trim();
    const dedupKey = `${fullName.toLowerCase()}|${phone.replace(/\D/g, '').slice(-4)}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    directory.push({
      optionValue: String(picker._id),
      pickerId: String(picker._id),
      fullName,
      phone,
      relationship: picker.relationship || 'Người được ủy quyền',
      identityCardLast4: extractLast4(picker.identityCard),
      photoURL: picker.photoURL || '',
      vehicleType: picker.vehicleType || '',
      vehiclePlate: picker.vehiclePlate || '',
      isPendingApproval: false,
      source: 'approved'
    });
  }

  for (let idx = 0; idx < (pendingPickers || []).length; idx += 1) {
    const pending = pendingPickers[idx];
    if (!pending || pending.isActive === false || !String(pending.fullName || '').trim()) continue;
    const fullName = String(pending.fullName).trim();
    const phone = String(pending.phone || '').trim();
    const dedupKey = `${fullName.toLowerCase()}|${phone.replace(/\D/g, '').slice(-4)}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    const stableId = pending._id ? String(pending._id) : String(idx);
    directory.push({
      optionValue: `pending:${stableId}`,
      pickerId: isValidObjectId(stableId) ? stableId : '',
      fullName,
      phone,
      relationship: pending.relationship || 'Người thân',
      identityCardLast4: extractLast4(pending.identityCard),
      photoURL: pending.photoURL || '',
      vehicleType: pending.vehicleType || '',
      vehiclePlate: pending.vehiclePlate || '',
      isPendingApproval: true,
      source: 'pending'
    });
  }

  return directory;
};

const accessStudent = async (user, student, req = null) => {
  if (isParent(user)) return canAccessStudent(user, student?._id || student, req);

  if (req && getReqCampusContext(req).isBranchLocked) {
    const campusCtx = getReqCampusContext(req);
    const tenantFilter = buildTenantFilter(req);
    let targetClassroomId = student?.classroomId || null;
    if (!targetClassroomId && (student?._id || isValidObjectId(student))) {
      const stDoc = await Student.findOne({ _id: student?._id || student, ...tenantFilter })
        .select('classroomId')
        .lean();
      targetClassroomId = stDoc?.classroomId || null;
    }
    if (!targetClassroomId) {
      if (!campusCtx.isMainCampus) return false;
    } else {
      const clsDoc = await Classroom.findOne({ _id: targetClassroomId, ...tenantFilter })
        .select('campus campusCode')
        .lean();
      if (!clsDoc || !recordMatchesCampus(campusCtx.targetCampus, clsDoc.campus, clsDoc.campusCode)) {
        return false;
      }
    }
  }

  if (user?.role === 'teacher') return canAccessClassroom(user, student?.classroomId, req || user);
  if (['guard', 'admin', 'principal'].includes(user?.role)) {
    const resolved = resolveTenantContext(req || user);
    return Boolean(resolved.isValid);
  }
  return false;
};

const loadStudent = async (studentId, tenantFilter = {}) => {
  if (!isValidObjectId(studentId)) throw fail('ID học sinh không hợp lệ');
  const student = await Student.findOne({ ...tenantFilter, _id: studentId })
    .select('tenantId studentCode fullName classroomId currentClassName className authorizedPickers parents status')
    .lean();
  if (!student) throw fail('Không tìm thấy học sinh', 404);
  return student;
};

/**
 * Chuẩn hóa danh sách người đón gợi ý từ `authorizedPickers` + `parents` của học sinh
 * để giáo viên chọn nhanh 1 chạm ngay trên màn hình trả trẻ buổi chiều.
 *
 * @param {Object} student
 * @returns {Array<{ key: string, pickerId: string, fullName: string, phone: string, relationship: string }>}
 */
const buildStudentPickerOptions = (student) => {
  const options = [];
  const seenKeys = new Set();

  const activePickers = Array.isArray(student?.authorizedPickers)
    ? student.authorizedPickers.filter((item) => item && item.isActive !== false && String(item.fullName || '').trim())
    : [];

  for (const picker of activePickers) {
    const fullName = String(picker.fullName || '').trim();
    const phone = String(picker.phone || '').trim();
    const dedupKey = `${fullName.toLowerCase()}|${phone}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    options.push({
      key: String(picker._id || dedupKey),
      pickerId: picker._id ? String(picker._id) : '',
      fullName,
      phone,
      relationship: String(picker.relationship || 'Người được ủy quyền').trim()
    });
  }

  const parents = Array.isArray(student?.parents) ? student.parents : [];
  for (let idx = 0; idx < parents.length; idx += 1) {
    const parent = parents[idx];
    const fullName = String(parent?.fullName || '').trim();
    if (!fullName) continue;
    const phone = String(parent?.phone || '').trim();
    const dedupKey = `${fullName.toLowerCase()}|${phone}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    options.push({
      key: `parent-${idx}-${phone || fullName}`,
      pickerId: '',
      fullName,
      phone,
      relationship: PARENT_RELATIONSHIP_LABEL[parent.relationship] || parent.relationship || 'Phụ huynh'
    });
  }

  return options;
};

/**
 * Trả danh sách lớp hoạt động được phép xem để Giáo viên / Bảo vệ / BGH chọn lớp trả trẻ nhanh
 * (tránh lỗi 403 khi Bảo vệ gọi sang /api/classrooms của phân hệ quản lý lớp).
 */
const listPickupClassrooms = async (req, res) => {
  try {
    if (!STAFF_PICKUP_ROLES.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền xem danh sách lớp trả trẻ' });
    }
    const tenantFilter = buildTenantFilter(req);
    let filter = { ...tenantFilter, status: 'active' };
    if (req.user.role === 'teacher') {
      const teacherClassIds = await getTeacherClassroomIds(req.user, req);
      filter._id = { $in: teacherClassIds };
    }
    const targetCampus = resolveEffectiveReadCampus(req);
    if (targetCampus) {
      filter = mergeFilterWithCampus(filter, buildCampusMongoCondition(targetCampus));
    }
    const classrooms = await Classroom.find(filter)
      .select('_id name fullName campus campusCode ageGroup statistics')
      .sort({ campus: 1, name: 1 })
      .lean();
    return res.json({ success: true, data: classrooms });
  } catch (error) {
    return sendPickupError(res, error, 'Không thể tải danh sách lớp trả trẻ');
  }
};

const listPickupRecords = async (req, res) => {
  try {
    const pickupDate = req.query.pickupDate || today();
    if (!isValidWorkDate(pickupDate)) return res.status(400).json({ success: false, message: 'Ngày đón không hợp lệ' });
    const tenantFilter = buildTenantFilter(req);
    const filter = { ...tenantFilter, pickupDate };
    let scopedClassIds = null;

    if (isParent(req.user)) {
      filter.studentId = { $in: getLinkedStudentIds(req.user) };
    } else if (req.user.role === 'teacher') {
      const [teacherIds, campusIds] = await Promise.all([
        getTeacherClassroomIds(req.user, req),
        getScopedClassroomIds(req, tenantFilter)
      ]);
      scopedClassIds = campusIds;
      const scopedSet = campusIds ? new Set(campusIds.map(String)) : null;
      filter.classroomId = {
        $in: scopedSet ? teacherIds.filter((id) => scopedSet.has(String(id))) : teacherIds
      };
    } else if (['guard', 'admin', 'principal'].includes(req.user.role)) {
      scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
      if (scopedClassIds !== null) {
        filter.classroomId = { $in: scopedClassIds };
      }
    } else {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền xem lịch đón trẻ' });
    }

    if (req.query.studentId) {
      if (!isValidObjectId(req.query.studentId)) return res.status(400).json({ success: false, message: 'ID học sinh không hợp lệ' });
      if (isParent(req.user) && !canAccessStudent(req.user, req.query.studentId, req)) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền xem lịch đón của học sinh này' });
      }
      if (!isParent(req.user) && getReqCampusContext(req).isBranchLocked) {
        const stCheck = await Student.findOne({ _id: req.query.studentId, ...tenantFilter }).select('_id classroomId').lean();
        if (stCheck && !(await accessStudent(req.user, stCheck, req))) {
          return res.status(403).json({ success: false, message: 'Bạn không có quyền xem lịch đón của học sinh thuộc phân hiệu khác' });
        }
      }
      filter.studentId = req.query.studentId;
    }
    if (req.query.classroomId) {
      if (!isValidObjectId(req.query.classroomId)) return res.status(400).json({ success: false, message: 'ID lớp không hợp lệ' });
      if (req.user.role === 'teacher') {
        const teacherClassIds = await getTeacherClassroomIds(req.user, req);
        if (!teacherClassIds.map(String).includes(String(req.query.classroomId))) {
          return res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập lớp học này' });
        }
      }
      if (!isParent(req.user) && getReqCampusContext(req).isBranchLocked) {
        const clsCheck = await Classroom.findOne({ _id: req.query.classroomId, ...tenantFilter })
          .select('campus campusCode')
          .lean();
        if (clsCheck) {
          assertCampusWriteAccess(req, clsCheck.campusCode || clsCheck.campus);
        }
      }
      if (!isParent(req.user) && scopedClassIds !== null && !scopedClassIds.some((id) => String(id) === String(req.query.classroomId))) {
        filter.classroomId = { $in: [] };
      } else {
        filter.classroomId = req.query.classroomId;
      }
    }
    const records = await PickupRecord.find(filter).sort({ expectedPickupTime: 1, createdAt: -1 }).lean();
    const recordStudentIds = [...new Set(records.map((r) => String(r.studentId)).filter(Boolean))];
    if (isParent(req.user) && req.query.studentId && !recordStudentIds.includes(String(req.query.studentId))) {
      recordStudentIds.push(String(req.query.studentId));
    }

    const [studentDocs, pendingRequests] = recordStudentIds.length
      ? await Promise.all([
          Student.find({ ...tenantFilter, _id: { $in: recordStudentIds } })
            .select('_id parents authorizedPickers')
            .lean(),
          StudentProfileChangeRequest.find({
            ...tenantFilter,
            studentId: { $in: recordStudentIds },
            status: 'pending'
          })
            .select('studentId changes.authorizedPickers')
            .lean()
        ])
      : [[], []];

    const studentById = new Map(studentDocs.map((s) => [String(s._id), s]));
    const pendingByStudentId = new Map(
      pendingRequests.map((r) => [
        String(r.studentId),
        Array.isArray(r.changes?.authorizedPickers) ? r.changes.authorizedPickers : []
      ])
    );

    const data = records.map((record) => {
      const { pickupCode, ...safeRecord } = record;
      const st = studentById.get(String(record.studentId));
      const isApprovedInStudent =
        record.authorizationMethod === 'otp' ||
        Boolean(
          st?.authorizedPickers?.some(
            (p) => p.isActive !== false && String(p._id) === String(record.picker?.pickerId)
          ) ||
            st?.parents?.some(
              (p) =>
                String(p.fullName || '').trim().toLowerCase() ===
                String(record.picker?.fullName || '').trim().toLowerCase()
            )
        );
      const isPendingPickerApproval =
        !isApprovedInStudent || String(record.note || '').includes('[CHỜ DUYỆT');

      const formatted = {
        ...safeRecord,
        picker: sanitizePickerForRole(safeRecord.picker, req.user.role),
        isPendingPickerApproval
      };
      return isParent(req.user)
        ? { ...formatted, pickupQrPayload: pickupCode ? `PICKUP:${pickupCode}` : '' }
        : formatted;
    });

    if (isParent(req.user) && req.query.studentId) {
      const targetSid = String(req.query.studentId);
      const stDoc = studentById.get(targetSid);
      const pendingPickers = pendingByStudentId.get(targetSid) || [];
      return res.json({
        success: true,
        data,
        pendingAuthorizedPickers: pendingPickers,
        pickerDirectory: stDoc ? buildParentPickerDirectory(stDoc, pendingPickers) : []
      });
    }

    return res.json({ success: true, data });
  } catch (error) {
    return sendPickupError(res, error, 'Không thể tải lịch đón trẻ');
  }
};

/**
 * Lấy danh sách học sinh của lớp kèm trạng thái điểm danh buổi sáng, danh sách Bố/Mẹ/Người đón
 * và trạng thái đã trả trẻ trong ngày để Giáo viên/Bảo vệ thao tác trả trẻ 1 chạm.
 */
const getClassroomPickupRoster = async (req, res) => {
  try {
    const { classroomId } = req.params;
    if (!isValidObjectId(classroomId)) {
      return res.status(400).json({ success: false, message: 'ID lớp học không hợp lệ' });
    }
    const pickupDate = req.query.pickupDate || today();
    if (!isValidWorkDate(pickupDate)) {
      return res.status(400).json({ success: false, message: 'Ngày đón không hợp lệ' });
    }
    if (!STAFF_PICKUP_ROLES.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền xem danh sách trả trẻ của lớp' });
    }
    if (req.user.role === 'teacher' && !(await canAccessClassroom(req.user, classroomId, req))) {
      return res.status(403).json({ success: false, message: 'Bạn không được phân công phụ trách lớp học này' });
    }

    const tenantFilter = buildTenantFilter(req);
    const { start, end } = getWorkDateRange(pickupDate, DEFAULT_SCHOOL_TIMEZONE);

    // Chạy song song 5 truy vấn chỉ đọc (.lean() + .select()) tránh N+1
    const [classroom, students, attendances, pickupRecords, gateDepartures] = await Promise.all([
      Classroom.findOne({ ...tenantFilter, _id: classroomId }).select('_id name fullName campus campusCode').lean(),
      Student.find({ ...tenantFilter, classroomId, status: 'enrolled' })
        .select('_id studentCode fullName classroomId currentClassName className parents authorizedPickers')
        .sort({ fullName: 1 })
        .lean(),
      StudentAttendance.find({
        ...tenantFilter,
        classroomId,
        $or: [
          { attendanceDateKey: pickupDate },
          { attendDate: { $gte: start, $lt: end } }
        ]
      })
        .select('studentId status checkInTime checkOutTime pickerName')
        .lean(),
      PickupRecord.find({
        ...tenantFilter,
        classroomId,
        pickupDate,
        status: { $in: ['scheduled', 'confirmed'] }
      })
        .select('_id studentId status expectedPickupTime picker confirmedAt confirmedByName note authorizationMethod')
        .sort({ createdAt: -1 })
        .lean(),
      StudentGateEvent.find({
        ...tenantFilter,
        classroomId,
        gateDate: pickupDate,
        direction: 'departure'
      })
        .select('studentId occurredAt recordedByName note pickupRecordId')
        .lean()
    ]);

    if (!classroom) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy lớp học' });
    }
    if (getReqCampusContext(req).isBranchLocked) {
      assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);
    }

    const attendanceMap = new Map(attendances.map((item) => [String(item.studentId), item]));
    const gateDepartureMap = new Map(gateDepartures.map((item) => [String(item.studentId), item]));
    const scheduledByStudent = new Map();
    const confirmedByStudent = new Map();

    for (const rec of pickupRecords) {
      const sid = String(rec.studentId);
      if (rec.status === 'confirmed' && !confirmedByStudent.has(sid)) {
        confirmedByStudent.set(sid, rec);
      } else if (rec.status === 'scheduled' && !scheduledByStudent.has(sid)) {
        scheduledByStudent.set(sid, rec);
      }
    }

    let presentCount = 0;
    let departedCount = 0;

    const roster = students.map((student) => {
      const sid = String(student._id);
      const att = attendanceMap.get(sid) || null;
      const attendanceStatus = att?.status || 'unmarked';
      const isPresentToday = attendanceStatus === 'present' || attendanceStatus === 'late';
      if (isPresentToday) presentCount += 1;

      const confirmedPickup = confirmedByStudent.get(sid) || null;
      const scheduledPickup = scheduledByStudent.get(sid) || null;
      const gateDeparture = gateDepartureMap.get(sid) || null;
      const departed = Boolean(confirmedPickup || gateDeparture || att?.checkOutTime);
      if (departed) departedCount += 1;

      const rawPickerOptions = buildStudentPickerOptions(student);
      const pickerOptions =
        req.user.role === 'guard'
          ? rawPickerOptions.map((opt) => ({
              ...opt,
              phone: maskForGuard(opt.phone)
            }))
          : rawPickerOptions;
      const safeScheduledPickup =
        req.user.role === 'guard' && scheduledPickup
          ? { ...scheduledPickup, picker: sanitizePickerForRole(scheduledPickup.picker, 'guard') }
          : scheduledPickup;
      const safeConfirmedPickup =
        req.user.role === 'guard' && confirmedPickup
          ? { ...confirmedPickup, picker: sanitizePickerForRole(confirmedPickup.picker, 'guard') }
          : confirmedPickup;

      return {
        studentId: student._id,
        studentCode: student.studentCode,
        fullName: student.fullName,
        className: classroom.name,
        attendanceStatus,
        isPresentToday,
        checkInTime: att?.checkInTime || null,
        pickerOptions,
        scheduledPickup: safeScheduledPickup,
        confirmedPickup: safeConfirmedPickup,
        confirmedPickupId: confirmedPickup?._id || gateDeparture?.pickupRecordId || null,
        departed,
        departedAt: confirmedPickup?.confirmedAt || gateDeparture?.occurredAt || att?.checkOutTime || null,
        departedPickerName: confirmedPickup?.picker?.fullName || att?.pickerName || '',
        departedRelationship: confirmedPickup?.picker?.relationship || '',
        departedConfirmedBy: confirmedPickup?.confirmedByName || gateDeparture?.recordedByName || ''
      };
    });

    return res.json({
      success: true,
      data: {
        classroom,
        pickupDate,
        summary: computePickupRosterSummary(roster),
        roster
      }
    });
  } catch (error) {
    return sendPickupError(res, error, 'Không thể tải danh sách trả trẻ của lớp');
  }
};

/**
 * Xác nhận trả trẻ trực tiếp tại lớp (1 chạm) mà không cần phụ huynh phải đặt lịch trước trên web.
 * Đồng bộ nguyên tử trong 1 MongoDB Transaction:
 * - Ghi nhận/cập nhật `PickupRecord` (`confirmed`)
 * - Ghi sự kiện cổng `StudentGateEvent` (`departure`)
 * - Cập nhật `checkOutTime` & `pickerName` trên `StudentAttendance` hôm nay (nếu có)
 * - Gửi thông báo tức thời tới tất cả tài khoản Phụ huynh đã liên kết với bé
 */
const directHandover = async (req, res) => {
  try {
    if (req.user?.role === 'guard') {
      return res.status(403).json({
        success: false,
        message: 'Bảo vệ bắt buộc xác thực Mã QR hoặc Mã OTP hợp lệ trước khi cho trẻ rời trường.'
      });
    }
    const {
      studentId,
      pickupDate = today(),
      pickerKey = '',
      pickerId = '',
      pickerFullName = '',
      pickerPhone = '',
      pickerRelationship = '',
      note = ''
    } = req.body || {};

    if (!isValidObjectId(studentId)) throw fail('ID học sinh không hợp lệ');
    if (!isValidWorkDate(pickupDate) || pickupDate !== today()) {
      throw fail('Chỉ xác nhận bàn giao trả trẻ trong đúng ngày hôm nay', 409);
    }
    if (note !== undefined && note !== null && typeof note !== 'string') {
      throw fail('Ghi chú bàn giao phải là chuỗi ký tự hợp lệ');
    }
    const cleanNote = typeof note === 'string' ? note.trim() : '';
    if (cleanNote.length > 500) throw fail('Ghi chú bàn giao tối đa 500 ký tự');

    const handoverRecord = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const tenantFilter = buildTenantFilter(req);
      const tenantId = resolveRequestTenantId(req);

      const student = await Student.findOne({ ...tenantFilter, _id: studentId })
        .select('studentCode fullName classroomId currentClassName className parents authorizedPickers status')
        .session(session);
      if (!student || student.status !== 'enrolled') {
        throw fail('Học sinh không tồn tại hoặc không còn đang theo học', 404);
      }
      if (!student.classroomId) {
        throw fail('Học sinh chưa được phân lớp nên chưa thể tạo lượt đón trả.', 409);
      }
      if (!(await accessStudent(req.user, student, req)) || !STAFF_PICKUP_ROLES.includes(req.user.role)) {
        throw fail('Bạn không có quyền xác nhận trả trẻ cho học sinh này', 403);
      }

      const existingDeparture = await StudentGateEvent.findOne({
        ...tenantFilter,
        studentId: student._id,
        gateDate: pickupDate,
        direction: 'departure'
      }).session(session);
      if (existingDeparture) {
        throw fail('Học sinh đã được xác nhận đón về trước đó trong ngày hôm nay', 409);
      }

      // [P0-5] Bắt buộc trẻ phải có điểm danh có mặt sáng nay (hoặc ghi nhận qua cổng đến trường);
      // nếu chưa điểm danh / đang ghi vắng mặt thì API chặn 409 trừ khi có bổ sung điểm danh kèm lý do hợp lệ.
      const { start, end } = getWorkDateRange(pickupDate, DEFAULT_SCHOOL_TIMEZONE);
      const [todayAttendance, arrivalGateEvent] = await Promise.all([
        StudentAttendance.findOne({
          ...tenantFilter,
          studentId: student._id,
          $or: [
            { attendanceDateKey: pickupDate },
            { attendDate: { $gte: start, $lt: end } }
          ]
        })
          .select('status checkInTime note')
          .session(session)
          .lean(),
        StudentGateEvent.exists({
          ...tenantFilter,
          studentId: student._id,
          gateDate: pickupDate,
          direction: 'arrival'
        }).session(session)
      ]);

      const supplementaryCheck = validateMorningAttendanceBeforePickup({
        todayAttendance,
        hasArrivalGateEvent: Boolean(arrivalGateEvent),
        supplementaryAttendance: req.body?.supplementaryAttendance || null
      });

      // Bước 1: Xác định thông tin người đón từ danh sách Bố/Mẹ/Ủy quyền, lịch đặt trước hoặc "Nhập người đón khác"
      const options = buildStudentPickerOptions(student);
      const scheduledRecord = await PickupRecord.findOne({
        ...tenantFilter,
        studentId: student._id,
        pickupDate,
        status: 'scheduled'
      }).session(session);

      const explicitAdHoc =
        req.body?.isAdHocPicker === true ||
        String(pickerKey).trim() === '__CUSTOM__' ||
        String(pickerKey).trim() === '__custom__';

      let chosen = null;
      let adHocPickerData = null;

      if (!explicitAdHoc) {
        if (pickerId && isValidObjectId(pickerId)) {
          chosen = options.find((opt) => opt.pickerId === String(pickerId)) || null;
        }
        if (!chosen && pickerKey) {
          chosen = options.find((opt) => opt.key === String(pickerKey)) || null;
        }
        if (!chosen && pickerFullName) {
          const cleanLookupName = String(pickerFullName).trim().toLowerCase();
          chosen = options.find((opt) => opt.fullName.toLowerCase() === cleanLookupName) || null;
        }
      }

      if (!chosen && (explicitAdHoc || pickerFullName)) {
        adHocPickerData = validateAdHocPickerInput(
          {
            ...req.body,
            pickerFullName,
            pickerPhone,
            pickerRelationship
          },
          req.user
        );
        chosen = {
          pickerId: '',
          fullName: adHocPickerData.fullName,
          phone: adHocPickerData.phone,
          relationship: adHocPickerData.relationship,
          isAdHoc: true
        };
      }
      if (!chosen && scheduledRecord?.picker?.fullName) {
        chosen = {
          pickerId: scheduledRecord.picker.pickerId ? String(scheduledRecord.picker.pickerId) : '',
          fullName: scheduledRecord.picker.fullName,
          phone: scheduledRecord.picker.phone || '',
          relationship: scheduledRecord.picker.relationship || 'Phụ huynh',
          preserveScheduledPicker: true
        };
      }
      if (!chosen && options.length > 0) {
        chosen = options[0];
      }
      if (!chosen) {
        throw fail('Vui lòng chọn hoặc nhập họ tên người đón trẻ');
      }

      const resolvedPickerObjectId = isValidObjectId(chosen.pickerId)
        ? new mongoose.Types.ObjectId(chosen.pickerId)
        : new mongoose.Types.ObjectId();

      const now = new Date();
      const staffDisplayName = actorName(req.user);

      // Bước 2: Tìm các tài khoản phụ huynh liên kết với học sinh để gửi thông báo
      const parentUsers = await User.find({
        ...tenantFilter,
        role: 'parent',
        status: 'active',
        'parentInfo.studentIds': student._id
      })
        .select('_id')
        .session(session)
        .lean();

      const resolvedClassName = String(student.currentClassName || student.className || '').trim() || 'Lớp học';
      const resolvedStudentCode = String(student.studentCode || '').trim() || 'HS';

      const effectiveNote = adHocPickerData
        ? [
            cleanNote,
            `[Xác thực PH - ${adHocPickerData.parentVerification.methodLabel}]: ${adHocPickerData.parentVerification.note}`
          ]
            .filter(Boolean)
            .join(' | ')
            .slice(0, 500)
        : cleanNote;

      // Bước 3: Nếu phụ huynh đã đặt lịch trước hôm nay thì cập nhật bản ghi đó (thay mới hoàn toàn picker nếu đổi người đón), ngược lại tạo mới
      let savedRecord = null;
      if (scheduledRecord) {
        if (!chosen.preserveScheduledPicker) {
          scheduledRecord.authorizationMethod = adHocPickerData ? 'parent_verified_adhoc' : 'registered';
          scheduledRecord.picker = {
            pickerId: resolvedPickerObjectId,
            fullName: chosen.fullName,
            phone: chosen.phone || '',
            relationship: chosen.relationship || 'Phụ huynh'
          };
          if (adHocPickerData) {
            scheduledRecord.parentVerification = adHocPickerData.parentVerification;
          }
        }
        scheduledRecord.classroomId = scheduledRecord.classroomId || student.classroomId;
        scheduledRecord.className = String(scheduledRecord.className || '').trim() || resolvedClassName;
        scheduledRecord.status = 'confirmed';
        scheduledRecord.confirmedBy = req.user._id;
        scheduledRecord.confirmedByName = staffDisplayName;
        scheduledRecord.confirmedAt = now;
        scheduledRecord.confirmationNote = effectiveNote;
        await scheduledRecord.save(sessionOpt);
        savedRecord = scheduledRecord;
      } else {
        const [created] = await PickupRecord.create(
          [
            {
              ...(tenantId ? { tenantId } : {}),
              studentId: student._id,
              studentName: student.fullName,
              classroomId: student.classroomId,
              className: resolvedClassName,
              requesterId: parentUsers[0]?._id || req.user._id,
              requesterName: chosen.fullName,
              pickupDate,
              expectedPickupTime: '',
              note: effectiveNote,
              pickupCode: createPickupCode(),
              authorizationMethod: adHocPickerData ? 'parent_verified_adhoc' : 'registered',
              ...(adHocPickerData ? { parentVerification: adHocPickerData.parentVerification } : {}),
              picker: {
                pickerId: resolvedPickerObjectId,
                fullName: chosen.fullName,
                phone: chosen.phone || '',
                relationship: chosen.relationship || 'Phụ huynh'
              },
              status: 'confirmed',
              confirmedBy: req.user._id,
              confirmedByName: staffDisplayName,
              confirmedAt: now,
              confirmationNote: effectiveNote
            }
          ],
          sessionOpt
        );
        savedRecord = created;
      }

      // Bước 4: Lưu nhật ký cổng ra trường & đồng bộ giờ về vào bảng điểm danh trong ngày
      await StudentGateEvent.create(
        [
          {
            ...(tenantId ? { tenantId } : {}),
            studentId: student._id,
            studentName: student.fullName,
            studentCode: resolvedStudentCode,
            classroomId: student.classroomId,
            className: String(savedRecord.className || '').trim() || resolvedClassName,
            gateDate: pickupDate,
            direction: 'departure',
            occurredAt: now,
            method: 'pickup',
            note: cleanNote,
            pickupRecordId: savedRecord._id,
            recordedBy: req.user._id,
            recordedByName: staffDisplayName
          }
        ],
        sessionOpt
      );

      const skipAfternoonSnack = Boolean(req.body?.skipAfternoonSnack);
      const resolvedPickerLabel = `${chosen.fullName}${chosen.relationship ? ` (${chosen.relationship})` : ''}`;
      const supplementaryNote = supplementaryCheck.requiresSupplementaryWrite
        ? `[Bổ sung điểm danh]: ${supplementaryCheck.reason}`
        : '';

      if (todayAttendance) {
        const attSet = {
          checkOutTime: now,
          pickerName: resolvedPickerLabel,
          ...(skipAfternoonSnack ? { skipAfternoonSnack: true } : {})
        };
        if (supplementaryCheck.requiresSupplementaryWrite) {
          attSet.status = supplementaryCheck.nextStatus;
          attSet.checkInTime =
            todayAttendance.checkInTime ||
            createDateTime(pickupDate, supplementaryCheck.checkInClock || '07:45', DEFAULT_SCHOOL_TIMEZONE);
          attSet.note = [todayAttendance.note, supplementaryNote].filter(Boolean).join(' | ').slice(0, 500);
        }
        await StudentAttendance.updateOne({ _id: todayAttendance._id }, { $set: attSet }, sessionOpt);
      } else if (student.classroomId) {
        const resolvedCheckInClock = supplementaryCheck.checkInClock || '07:45';
        await StudentAttendance.findOneAndUpdate(
          {
            ...tenantFilter,
            studentId: student._id,
            $or: [{ attendanceDateKey: pickupDate }, { attendDate: { $gte: start, $lt: end } }]
          },
          {
            $set: {
              status: supplementaryCheck.nextStatus || 'present',
              checkOutTime: now,
              pickerName: resolvedPickerLabel,
              recordedBy: req.user._id,
              recordedByName: staffDisplayName,
              ...(supplementaryNote ? { note: supplementaryNote.slice(0, 500) } : {}),
              ...(skipAfternoonSnack ? { skipAfternoonSnack: true } : {})
            },
            $setOnInsert: {
              ...(tenantId ? { tenantId } : {}),
              studentId: student._id,
              studentName: student.fullName,
              classroomId: student.classroomId,
              className: student.currentClassName || student.className || 'Chưa phân lớp',
              attendDate: start,
              attendanceDateKey: pickupDate,
              checkInTime: createDateTime(pickupDate, resolvedCheckInClock, DEFAULT_SCHOOL_TIMEZONE),
              attendanceMethod: 'manual'
            }
          },
          { upsert: true, setDefaultsOnInsert: true, ...(sessionOpt || {}) }
        );
      }

      await recordPickupSafetyAuditLogs({
        tenantId,
        actorUser: req.user,
        student,
        pickupRecord: savedRecord,
        supplementaryCheck,
        adHocPickerData,
        sessionOpt
      });

      // Bước 5: Gửi thông báo cho toàn bộ tài khoản Phụ huynh của bé (cả Bố & Mẹ)
      if (parentUsers.length > 0) {
        const timeStr = now.toLocaleTimeString('vi-VN', {
          timeZone: DEFAULT_SCHOOL_TIMEZONE,
          hour: '2-digit',
          minute: '2-digit'
        });
        await Notification.insertMany(
          parentUsers.map((parentUser) => ({
            ...(tenantId ? { tenantId } : {}),
            recipientId: parentUser._id,
            title: `Đã đón bé: ${student.fullName}`,
            message: `${chosen.fullName}${chosen.relationship ? ` (${chosen.relationship})` : ''} đã đón ${formatChildLabel(student.fullName)} lúc ${timeStr}.`,
            type: 'attendance',
            link: '/pickups',
            createdBy: req.user._id,
            metadata: { pickupRecordId: savedRecord._id, studentId: student._id }
          })),
          sessionOpt
        );
      }

      return savedRecord;
    });

    if (Boolean(req.body?.skipAfternoonSnack)) {
      const outerTenantFilter = buildTenantFilter(req);
      const outerTenantId = resolveRequestTenantId(req);
      if (outerTenantId) {
        publishCampusRealtimeEvent(outerTenantId, {
          type: 'KITCHEN_SERVING_SYNC',
          category: 'KITCHEN_SERVING_SYNC',
          tone: 'info',
          title: 'Giảm suất ăn xế chiều',
          message: `${formatChildLabel(handoverRecord.studentName, { capitalizePrefix: true })} được đón về sớm và cắt suất ăn xế chiều.`
        });
      }
      const chefs = await User.find({ ...outerTenantFilter, role: 'chef', status: 'active' }).select('_id').lean();
      if (chefs.length > 0) {
        await Notification.insertMany(
          chefs.map((c) => ({
            ...(outerTenantId ? { tenantId: outerTenantId } : {}),
            recipientId: c._id,
            title: `Cắt suất xế chiều (Đón trẻ về sớm): ${handoverRecord.className || 'Lớp học'}`,
            message: `${formatChildLabel(handoverRecord.studentName, { capitalizePrefix: true })} (${handoverRecord.className || 'Lớp'}) đã về sớm và giáo viên tích cắt suất ăn xế chiều hôm nay.`,
            type: 'info',
            link: '/kitchen',
            createdBy: req.user._id
          }))
        ).catch(() => {});
      }
    }

    return res.status(201).json({
      success: true,
      message: `Đã xác nhận trả ${formatChildLabel(handoverRecord.studentName)} cho ${handoverRecord.picker.fullName}`,
      data: handoverRecord
    });
  } catch (error) {
    return sendPickupError(res, error, 'Không thể xác nhận trả trẻ', 'Học sinh đã được bàn giao trong ngày hôm nay');
  }
};

const saveParentAuthorizedPickers = async (req, res) => {
  const { studentId, authorizedPickers } = req.body || {};
  if (!isValidObjectId(studentId)) throw fail('ID học sinh không hợp lệ');
  if (!Array.isArray(authorizedPickers) || authorizedPickers.length > 10) {
    throw fail('Danh sách người đón ủy quyền không hợp lệ (tối đa 10 người)');
  }
  const tenantFilter = buildTenantFilter(req);
  const tenantId = resolveRequestTenantId(req);
  const student = await Student.findOne({ ...tenantFilter, _id: studentId });
  if (!student) throw fail('Không tìm thấy học sinh', 404);
  const canUpdateAuthorizedPickers = req.user?.role === 'admin'
    ? await accessStudent(req.user, student, req)
    : (isParent(req.user) && (await accessStudent(req.user, student, req)));
  if (!canUpdateAuthorizedPickers) {
    throw fail('Bạn chỉ được cập nhật người đón cho con đã liên kết', 403);
  }
  if (!['enrolled', 'temporarily_absent', 'pending_admission'].includes(student.status)) {
    throw fail('Hồ sơ học sinh không còn ở trạng thái cho phép cập nhật người đón', 409);
  }

  const existingById = new Map((student.authorizedPickers || []).map((p) => [String(p._id), p]));
  const normalizedPickers = authorizedPickers.map((item, idx) => {
    const fullName = String(item?.fullName || '').trim();
    if (!fullName || fullName.length > 120) {
      throw fail(`Vui lòng nhập họ tên hợp lệ cho người đón thứ ${idx + 1}`);
    }
    const phone = String(item?.phone || '').trim();
    if (phone && (!/^[0-9+().\s-]{8,20}$/.test(phone) || phone.replace(/\D/g, '').length < 8)) {
      throw fail(`Số điện thoại của "${fullName}" không hợp lệ (cần 8–15 chữ số)`);
    }
    const existingDoc = item?._id && existingById.get(String(item._id));
    const rawIdCard = String(item?.identityCard ?? existingDoc?.identityCard ?? '').replace(/\s+/g, '').trim();
    if (rawIdCard && !/^(\d{4}|\d{9}|\d{12})$/.test(rawIdCard)) {
      throw fail(`Số CCCD của "${fullName}" phải gồm 9 số, 12 số hoặc 4 số cuối`);
    }
    const photoURL = String(item?.photoURL || '').trim();
    if (photoURL && (!/^https?:\/\//i.test(photoURL) || photoURL.length > 1000)) {
      throw fail(`Đường dẫn ảnh nhận diện của "${fullName}" phải bắt đầu bằng http:// hoặc https://`);
    }
    const resolvedId = isValidObjectId(item?._id)
      ? new mongoose.Types.ObjectId(String(item._id))
      : new mongoose.Types.ObjectId();

    return {
      _id: resolvedId,
      fullName,
      phone,
      relationship: normalizePickerRelation(item?.relationship || 'Người thân'),
      identityCard: rawIdCard,
      photoURL,
      vehicleType: normalizeVehicleType(item?.vehicleType || ''),
      vehiclePlate: String(item?.vehiclePlate || '').trim().toUpperCase().slice(0, 20),
      isActive: item?.isActive !== false
    };
  });

  const existingPending = await StudentProfileChangeRequest.findOne({
    ...tenantFilter,
    studentId: student._id,
    status: 'pending'
  });

  let savedRequest;
  if (existingPending) {
    existingPending.changes = {
      ...(existingPending.changes || {}),
      authorizedPickers: normalizedPickers
    };
    existingPending.baseUpdatedAt = student.updatedAt;
    existingPending.markModified('changes');
    savedRequest = await existingPending.save();
  } else {
    savedRequest = await StudentProfileChangeRequest.create({
      ...(tenantId ? { tenantId } : {}),
      studentId: student._id,
      studentName: student.fullName,
      classroomId: student.classroomId,
      className: student.currentClassName || student.className || '',
      requesterId: req.user._id,
      requesterName: actorName(req.user),
      changes: { authorizedPickers: normalizedPickers },
      baseUpdatedAt: student.updatedAt
    });
  }

  return res.status(201).json({
    success: true,
    message: 'Đã lưu và gửi nhà trường phê duyệt người đón. Bạn có thể chọn người đón này để tạo Mã QR ngay hôm nay.',
    data: {
      requestId: savedRequest._id,
      authorizedPickers: normalizedPickers,
      pickerDirectory: buildParentPickerDirectory(student.toObject(), normalizedPickers)
    }
  });
};

const createPickupRecord = async (req, res) => {
  try {
    if (req.body?.mode === 'save_authorized_pickers' || Array.isArray(req.body?.authorizedPickers)) {
      return await saveParentAuthorizedPickers(req, res);
    }

    const { studentId, pickerId, pickupDate = today(), expectedPickupTime = '', note = '' } = req.body || {};
    if (typeof pickupDate !== 'string' || !isValidWorkDate(pickupDate) || pickupDate < today()) {
      throw fail('Chỉ có thể đăng ký đón trẻ từ hôm nay trở đi');
    }
    if (pickerId === undefined || pickerId === null || (typeof pickerId !== 'string' && typeof pickerId !== 'number')) {
      throw fail('Vui lòng chọn người đón trẻ trong danh sách');
    }
    const rawPickerKey = String(pickerId).trim();
    if (!rawPickerKey) throw fail('Vui lòng chọn người đón trẻ trong danh sách');
    if (expectedPickupTime !== undefined && expectedPickupTime !== null && typeof expectedPickupTime !== 'string') {
      throw fail('Giờ dự kiến phải là chuỗi định dạng HH:mm');
    }
    const cleanExpectedPickupTime = typeof expectedPickupTime === 'string' ? expectedPickupTime.trim() : '';
    if (cleanExpectedPickupTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(cleanExpectedPickupTime)) {
      throw fail('Giờ dự kiến phải có dạng HH:mm');
    }
    if (note !== undefined && note !== null && typeof note !== 'string') {
      throw fail('Ghi chú phải là chuỗi ký tự hợp lệ');
    }
    const cleanNoteText = typeof note === 'string' ? note.trim() : '';
    if (cleanNoteText.length > 500) throw fail('Ghi chú tối đa 500 ký tự');

    const tenantFilter = buildTenantFilter(req);
    const tenantId = resolveRequestTenantId(req);
    const student = await loadStudent(studentId, tenantFilter);
    const canRegisterPickup = req.user?.role === 'admin'
      ? await accessStudent(req.user, student, req)
      : (isParent(req.user) && (await accessStudent(req.user, student, req)));
    if (!canRegisterPickup) throw fail('Bạn chỉ được đăng ký đón cho con đã liên kết', 403);
    if (student.status !== 'enrolled') throw fail('Chỉ có thể đăng ký đón cho học sinh đang theo học', 409);
    if (!student.classroomId) throw fail('Học sinh chưa được phân lớp nên chưa thể tạo lượt đón trả.', 409);

    let resolvedPicker = null;
    let isPendingPickerApproval = false;

    if (rawPickerKey.startsWith('parent:')) {
      const parentIdx = Number(rawPickerKey.slice(7));
      const parentItem = Number.isInteger(parentIdx) ? student.parents?.[parentIdx] : null;
      if (parentItem && String(parentItem.fullName || '').trim()) {
        resolvedPicker = {
          _id: new mongoose.Types.ObjectId(),
          fullName: String(parentItem.fullName).trim(),
          phone: String(parentItem.phone || '').trim(),
          relationship: PARENT_RELATIONSHIP_LABEL[parentItem.relationship] || parentItem.relationship || 'Phụ huynh',
          identityCard: '',
          photoURL: '',
          vehicleType: '',
          vehiclePlate: ''
        };
      }
    } else if (isValidObjectId(rawPickerKey)) {
      const approved = student.authorizedPickers?.find(
        (item) => String(item._id) === rawPickerKey && item.isActive !== false
      );
      if (approved) {
        resolvedPicker = approved;
      }
    }

    if (!resolvedPicker) {
      const pendingKey = rawPickerKey.startsWith('pending:') ? rawPickerKey.slice(8) : rawPickerKey;
      const pendingReq = await StudentProfileChangeRequest.findOne({
        ...tenantFilter,
        studentId: student._id,
        status: 'pending'
      })
        .select('changes.authorizedPickers')
        .lean();
      const pendingList = Array.isArray(pendingReq?.changes?.authorizedPickers)
        ? pendingReq.changes.authorizedPickers
        : [];
      const matchedPending = pendingList.find(
        (item, idx) =>
          item &&
          item.isActive !== false &&
          (String(item._id || '') === pendingKey || String(idx) === pendingKey)
      );
      if (matchedPending) {
        resolvedPicker = {
          ...matchedPending,
          _id: isValidObjectId(matchedPending._id)
            ? new mongoose.Types.ObjectId(String(matchedPending._id))
            : new mongoose.Types.ObjectId()
        };
        isPendingPickerApproval = true;
      }
    }

    if (!resolvedPicker) throw fail('Người đón đã chọn không hợp lệ hoặc không còn hiệu lực');

    const [existing, alreadyDeparted] = await Promise.all([
      PickupRecord.exists({ ...tenantFilter, studentId: student._id, pickupDate, status: { $in: ['scheduled', 'confirmed'] } }),
      StudentGateEvent.exists({ ...tenantFilter, studentId: student._id, gateDate: pickupDate, direction: 'departure' })
    ]);
    if (existing || alreadyDeparted) throw fail('Học sinh đã có lịch đón đang hiệu lực hoặc đã được đón về trong ngày này', 409);

    const finalNote = isPendingPickerApproval
      ? `${PENDING_PICKER_NOTE_TAG}${cleanNoteText ? ` ${cleanNoteText}` : ''}`.slice(0, 500)
      : cleanNoteText;
    const identityLast4 = extractLast4(resolvedPicker.identityCard);
    const resolvedClassName = String(student.currentClassName || student.className || '').trim() || 'Lớp học';

    const item = await PickupRecord.create({
      ...(tenantId ? { tenantId } : {}),
      studentId: student._id,
      studentName: student.fullName,
      classroomId: student.classroomId,
      className: resolvedClassName,
      requesterId: req.user._id,
      requesterName: actorName(req.user),
      pickupDate,
      expectedPickupTime: cleanExpectedPickupTime,
      note: finalNote,
      pickupCode: createPickupCode(),
      picker: {
        pickerId: resolvedPicker._id,
        fullName: resolvedPicker.fullName,
        phone: resolvedPicker.phone || '',
        relationship: resolvedPicker.relationship || '',
        identityCardLast4: identityLast4,
        photoURL: resolvedPicker.photoURL || '',
        vehicleType: resolvedPicker.vehicleType || '',
        vehiclePlate: resolvedPicker.vehiclePlate || ''
      }
    });
    const pickupStaffRecipientIds = await resolveSecurityGuardsAndClassTeachers(
      tenantFilter,
      student.classroomId,
      req.user._id
    );
    if (pickupStaffRecipientIds.length) {
      await Notification.insertMany(
        pickupStaffRecipientIds.map((recipientId) => ({
          ...(tenantId ? { tenantId } : {}),
          recipientId,
          title: `Lịch đón mới: ${student.fullName}`,
          message: `${resolvedPicker.fullName}${isPendingPickerApproval ? ' (Người đón mới chờ duyệt — đối chiếu CCCD gốc)' : ''} dự kiến đón trẻ lúc ${cleanExpectedPickupTime || 'chưa xác định giờ'}.`,
          type: 'info',
          link: '/pickups',
          createdBy: req.user._id,
          metadata: { pickupRecordId: item._id, studentId: student._id }
        }))
      );
    }
    const data = item.toObject();
    delete data.pickupCode;
    data.pickupQrPayload = `PICKUP:${item.pickupCode}`;
    data.isPendingPickerApproval = isPendingPickerApproval;
    return res.status(201).json({
      success: true,
      message: isPendingPickerApproval
        ? 'Đã tạo Mã QR đón trẻ. Lưu ý: Người đón mới đang chờ duyệt nên bắt buộc mang CCCD gốc để đối chiếu tại cổng.'
        : 'Đã đăng ký người đón trẻ và sinh Mã QR bàn giao.',
      data
    });
  } catch (error) {
    return sendPickupError(res, error, 'Không thể đăng ký đón trẻ');
  }
};

/**
 * Hoàn tác bàn giao trẻ khi Giáo viên / Bảo vệ bấm nhầm học sinh hoặc chọn nhầm người đón trong ngày hôm nay.
 * Xóa nguyên tử sự kiện rời cổng `StudentGateEvent`, trả `StudentAttendance.checkOutTime` về rỗng
 * và đánh dấu hủy `PickupRecord` để có thể thao tác trả trẻ lại đúng người.
 */
const undoHandover = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) throw fail('ID bàn giao không hợp lệ');
    const rawReason = req.body?.reason;
    if (rawReason !== undefined && rawReason !== null && typeof rawReason !== 'string') {
      throw fail('Lý do hoàn tác phải là chuỗi ký tự hợp lệ');
    }
    const reason = (typeof rawReason === 'string' && rawReason.trim())
      ? rawReason.trim().slice(0, 500)
      : 'Hoàn tác do bấm nhầm tại lớp';

    const reverted = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const tenantFilter = buildTenantFilter(req);

      const record = await PickupRecord.findOne({ ...tenantFilter, _id: req.params.id }).session(session);
      if (!record) throw fail('Không tìm thấy bản ghi bàn giao trẻ', 404);
      if (
        !(await accessStudent(req.user, { _id: record.studentId, classroomId: record.classroomId }, req)) ||
        !STAFF_PICKUP_ROLES.includes(req.user.role)
      ) {
        throw fail('Bạn không có quyền hoàn tác bàn giao của lớp này', 403);
      }
      if (record.pickupDate !== today()) {
        throw fail('Chỉ được phép hoàn tác bàn giao nhầm ngay trong ngày hôm nay', 409);
      }
      if (record.status !== 'confirmed') {
        throw fail('Bản ghi này chưa ở trạng thái đã bàn giao nên không thể hoàn tác', 409);
      }

      // Nếu lịch đón do phụ huynh đặt trước hoặc OTP trong ngày, khôi phục về 'scheduled' để không mất mã QR của phụ huynh
      const wasPreScheduled = Boolean(record.expectedPickupTime || record.authorizationMethod === 'otp');
      if (wasPreScheduled) {
        record.status = 'scheduled';
        record.confirmedAt = null;
        record.confirmedBy = null;
        record.confirmedByName = '';
        record.confirmationNote = '';
      } else {
        record.status = 'cancelled';
        record.cancelledAt = new Date();
        record.cancellationReason = reason;
      }
      await record.save(sessionOpt);

      await StudentGateEvent.deleteOne(
        {
          ...tenantFilter,
          studentId: record.studentId,
          gateDate: record.pickupDate,
          direction: 'departure'
        },
        sessionOpt
      );

      const { start, end } = getWorkDateRange(record.pickupDate, DEFAULT_SCHOOL_TIMEZONE);
      await StudentAttendance.updateOne(
        {
          ...tenantFilter,
          studentId: record.studentId,
          $or: [
            { attendanceDateKey: record.pickupDate },
            { attendDate: { $gte: start, $lt: end } }
          ]
        },
        { $set: { checkOutTime: null, pickerName: '' } },
        sessionOpt
      );

      // Gửi thông báo đính chính ngay cho phụ huynh để tránh hiểu nhầm bé đã rời trường
      const tenantId = resolveRequestTenantId(req);
      const parentUsers = await User.find({
        ...tenantFilter,
        role: 'parent',
        status: 'active',
        'parentInfo.studentIds': record.studentId
      })
        .select('_id')
        .session(session)
        .lean();

      if (parentUsers.length > 0) {
        await Notification.insertMany(
          parentUsers.map((parentUser) => ({
            ...(tenantId ? { tenantId } : {}),
            recipientId: parentUser._id,
            title: `Đính chính trạng thái đón bé: ${record.studentName}`,
            message: `Nhà trường vừa hoàn tác thao tác xác nhận trả trẻ nhầm của ${formatChildLabel(record.studentName)}. Bé hiện vẫn đang ở lớp an toàn.`,
            type: 'warning',
            link: '/pickups',
            createdBy: req.user._id,
            metadata: { pickupRecordId: record._id, studentId: record.studentId, undoHandover: true }
          })),
          sessionOpt
        );
      }

      return record;
    });

    return res.json({
      success: true,
      message: `Đã hoàn tác bàn giao của ${formatChildLabel(reverted.studentName)}. Bạn có thể chọn lại người đón chính xác.`,
      data: reverted
    });
  } catch (error) {
    return sendPickupError(res, error, 'Không thể hoàn tác bàn giao trẻ');
  }
};

const confirmPickupRecord = async (req, res) => {
  try {
    const { confirmationNote = '', photoCompared = false, vehicleCompared = false } = req.body || {};
    if (!isValidObjectId(req.params.id)) throw fail('ID lịch đón không hợp lệ');
    if (confirmationNote !== undefined && confirmationNote !== null && typeof confirmationNote !== 'string') {
      throw fail('Ghi chú xác nhận phải là chuỗi ký tự hợp lệ');
    }
    if (typeof confirmationNote === 'string' && confirmationNote.trim().length > 500) {
      throw fail('Ghi chú xác nhận tối đa 500 ký tự');
    }
    const result = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const tenantFilter = buildTenantFilter(req);
      const tenantId = resolveRequestTenantId(req);
      const record = await PickupRecord.findOne({ ...tenantFilter, _id: req.params.id }).session(session);
      if (!record) throw fail('Không tìm thấy lịch đón trẻ', 404);
      if (!await accessStudent(req.user, { _id: record.studentId, classroomId: record.classroomId }, req) || !['teacher', 'guard', 'admin', 'principal'].includes(req.user.role)) throw fail('Bạn không có quyền xác nhận bàn giao này', 403);
      if (record.status === 'confirmed') return { record, repeated: true };
      if (record.status !== 'scheduled') throw fail('Lịch đón trẻ này không còn hiệu lực', 409);
      if (record.pickupDate !== today()) throw fail('Chỉ xác nhận bàn giao trong đúng ngày đã đăng ký', 409);
      const student = await Student.findOne({ ...tenantFilter, _id: record.studentId })
        .select('studentCode classroomId currentClassName className parents authorizedPickers status')
        .session(session);
      if (!student || student.status !== 'enrolled') throw fail('Học sinh không còn đang theo học', 409);
      const resolvedClassroomId = record.classroomId || student.classroomId;
      if (!resolvedClassroomId) {
        throw fail('Học sinh chưa được phân lớp nên chưa thể tạo lượt đón trả.', 409);
      }
      if (record.authorizationMethod === 'otp') {
        const challenge = await PickupOtpChallenge.findOne({ ...tenantFilter, _id: record.otpChallengeId, status: 'verified', pickupRecordId: record._id }).session(session);
        if (!challenge) throw fail('Xác nhận OTP của người đón không còn hiệu lực', 409);
      } else {
        const inAuthorized = student.authorizedPickers?.some(
          (picker) => String(picker._id) === String(record.picker.pickerId) && picker.isActive !== false
        );
        const inParents = student.parents?.some(
          (p) =>
            String(p.fullName || '').trim().toLowerCase() ===
            String(record.picker?.fullName || '').trim().toLowerCase()
        );
        let inPendingRequest = false;
        if (!inAuthorized && !inParents) {
          const pendingReq = await StudentProfileChangeRequest.findOne({
            ...tenantFilter,
            studentId: record.studentId,
            status: 'pending'
          })
            .select('changes.authorizedPickers')
            .session(session)
            .lean();
          inPendingRequest = Boolean(
            pendingReq?.changes?.authorizedPickers?.some(
              (p) =>
                p &&
                p.isActive !== false &&
                (String(p._id || '') === String(record.picker.pickerId) ||
                  String(p.fullName || '').trim().toLowerCase() ===
                    String(record.picker?.fullName || '').trim().toLowerCase())
            )
          );
        }
        if (!inAuthorized && !inParents && !inPendingRequest) {
          throw fail('Người đón đã bị gỡ hoặc ngừng ủy quyền. Hãy liên hệ phụ huynh xác nhận lại.', 409);
        }
      }
      if (req.user.role === 'guard' && req.body?.identityVerified !== true) throw fail('Vui lòng xác nhận đã đối chiếu người đón trước khi bàn giao');
      if (record.picker.photoURL && photoCompared !== true) throw fail('Vui lòng đối chiếu ảnh người đón trước khi bàn giao');
      if (record.picker.vehiclePlate && vehicleCompared !== true) throw fail('Vui lòng đối chiếu phương tiện và biển số trước khi bàn giao');
      const departure = await StudentGateEvent.findOne({ ...tenantFilter, studentId: record.studentId, gateDate: record.pickupDate, direction: 'departure' }).session(session);
      if (departure) throw fail('Học sinh đã được ghi nhận rời trường trong ngày này', 409);
      const { start, end } = getWorkDateRange(record.pickupDate, DEFAULT_SCHOOL_TIMEZONE);
      const [todayAtt, arrivalGateEvt] = await Promise.all([
        StudentAttendance.findOne({
          ...tenantFilter,
          studentId: record.studentId,
          $or: [{ attendanceDateKey: record.pickupDate }, { attendDate: { $gte: start, $lt: end } }]
        })
          .select('status checkInTime note')
          .session(session),
        StudentGateEvent.exists({
          ...tenantFilter,
          studentId: record.studentId,
          gateDate: record.pickupDate,
          direction: 'arrival'
        }).session(session)
      ]);
      const confirmSupplementaryCheck = validateMorningAttendanceBeforePickup({
        todayAttendance: todayAtt,
        hasArrivalGateEvent: Boolean(arrivalGateEvt),
        supplementaryAttendance: req.body?.supplementaryAttendance || null
      });
      const resolvedClassName = String(record.className || student.currentClassName || student.className || '').trim() || 'Lớp học';
      const resolvedStudentCode = String(student.studentCode || '').trim() || 'HS';
      record.classroomId = resolvedClassroomId;
      record.className = resolvedClassName;
      record.status = 'confirmed'; record.confirmedBy = req.user._id; record.confirmedByName = actorName(req.user); record.confirmedAt = new Date(); record.confirmationNote = typeof confirmationNote === 'string' ? confirmationNote.trim() : ''; record.photoCompared = photoCompared === true; record.vehicleCompared = vehicleCompared === true;
      await record.save(sessionOpt);
      await StudentGateEvent.create([{ ...(tenantId ? { tenantId } : {}), studentId: record.studentId, studentName: record.studentName, studentCode: resolvedStudentCode, classroomId: resolvedClassroomId, className: resolvedClassName, gateDate: record.pickupDate, direction: 'departure', occurredAt: record.confirmedAt, method: 'pickup', note: record.confirmationNote, pickupRecordId: record._id, recordedBy: req.user._id, recordedByName: actorName(req.user) }], sessionOpt);
      const confirmPickerLabel = `${record.picker.fullName}${record.picker.relationship ? ` (${record.picker.relationship})` : ''}`;
      const confirmSupNote = confirmSupplementaryCheck.requiresSupplementaryWrite
        ? `[Bổ sung điểm danh]: ${confirmSupplementaryCheck.reason}`
        : '';
      if (todayAtt) {
        const confirmAttSet = {
          checkOutTime: record.confirmedAt,
          pickerName: confirmPickerLabel
        };
        if (confirmSupplementaryCheck.requiresSupplementaryWrite) {
          confirmAttSet.status = confirmSupplementaryCheck.nextStatus;
          confirmAttSet.checkInTime =
            todayAtt.checkInTime ||
            createDateTime(record.pickupDate, confirmSupplementaryCheck.checkInClock || '07:45', DEFAULT_SCHOOL_TIMEZONE);
          confirmAttSet.note = [todayAtt.note, confirmSupNote].filter(Boolean).join(' | ').slice(0, 500);
        }
        await StudentAttendance.updateOne({ _id: todayAtt._id }, { $set: confirmAttSet }, sessionOpt);
      } else if (record.classroomId) {
        const resolvedClock = confirmSupplementaryCheck.checkInClock || '07:45';
        await StudentAttendance.findOneAndUpdate(
          {
            ...tenantFilter,
            studentId: record.studentId,
            $or: [{ attendanceDateKey: record.pickupDate }, { attendDate: { $gte: start, $lt: end } }]
          },
          {
            $set: {
              status: confirmSupplementaryCheck.nextStatus || 'present',
              checkOutTime: record.confirmedAt,
              pickerName: confirmPickerLabel,
              recordedBy: req.user._id,
              recordedByName: actorName(req.user),
              ...(confirmSupNote ? { note: confirmSupNote.slice(0, 500) } : {})
            },
            $setOnInsert: {
              ...(tenantId ? { tenantId } : {}),
              studentId: record.studentId,
              studentName: record.studentName,
              classroomId: record.classroomId,
              className: record.className || 'Chưa phân lớp',
              attendDate: start,
              attendanceDateKey: record.pickupDate,
              checkInTime: createDateTime(record.pickupDate, resolvedClock, DEFAULT_SCHOOL_TIMEZONE),
              attendanceMethod: 'manual'
            }
          },
          { upsert: true, setDefaultsOnInsert: true, ...(sessionOpt || {}) }
        );
      }
      await recordPickupSafetyAuditLogs({
        tenantId,
        actorUser: req.user,
        student: { ...student.toObject(), fullName: record.studentName },
        pickupRecord: record,
        supplementaryCheck: confirmSupplementaryCheck,
        adHocPickerData: null,
        sessionOpt
      });
      const linkedParents = await User.find({
        ...tenantFilter,
        role: 'parent',
        status: 'active',
        $or: [
          { 'parentInfo.studentIds': record.studentId },
          ...(record.requesterId ? [{ _id: record.requesterId }] : [])
        ]
      }).select('_id').session(session).lean();
      const parentRecipientIds = [...new Set([
        ...linkedParents.map((p) => String(p._id)),
        ...(record.requesterId ? [String(record.requesterId)] : [])
      ])];
      if (parentRecipientIds.length > 0) {
        const timeLabel = record.confirmedAt.toLocaleTimeString('vi-VN', { timeZone: DEFAULT_SCHOOL_TIMEZONE, hour: '2-digit', minute: '2-digit' });
        await Notification.insertMany(
          parentRecipientIds.map((recipientId) => ({
            ...(tenantId ? { tenantId } : {}),
            recipientId,
            title: `Đã xác nhận đón trẻ: ${record.studentName}`,
            message: `${record.picker.fullName} đã đón ${record.studentName} lúc ${timeLabel}.`,
            type: 'info',
            link: '/pickups',
            createdBy: req.user._id,
            metadata: { pickupRecordId: record._id, studentId: record.studentId }
          })),
          sessionOpt
        );
      }
      return { record, repeated: false };
    });
    const safeOut = typeof result.record?.toObject === 'function' ? result.record.toObject() : { ...result.record };
    delete safeOut.pickupCode;
    if (req.user?.role === 'guard' && safeOut.picker) {
      safeOut.picker = sanitizePickerForRole(safeOut.picker, 'guard');
    }
    return res.json({ success: true, message: result.repeated ? 'Lịch đón trẻ đã được xác nhận trước đó' : 'Đã xác nhận bàn giao trẻ', data: safeOut });
  } catch (error) {
    return sendPickupError(res, error, 'Không thể xác nhận bàn giao trẻ', 'Học sinh đã được bàn giao trong ngày này');
  }
};

const cancelPickupRecord = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) throw fail('ID lịch đón không hợp lệ');
    const rawReason = req.body?.reason;
    if (rawReason !== undefined && rawReason !== null && typeof rawReason !== 'string') {
      throw fail('Lý do hủy lịch đón phải là chuỗi ký tự hợp lệ');
    }
    const reason = typeof rawReason === 'string' ? rawReason.trim() : '';
    if (reason.length > 500) {
      throw fail('Lý do hủy lịch đón tối đa 500 ký tự', 422);
    }
    const tenantFilter = buildTenantFilter(req);
    const tenantId = resolveRequestTenantId(req);
    const record = await PickupRecord.findOne({ ...tenantFilter, _id: req.params.id });
    if (!record) throw fail('Không tìm thấy lịch đón trẻ', 404);
    const isAdminActor =
      req.user?.role === 'admin' &&
      resolveTenantContext(req).isValid &&
      (await accessStudent(req.user, { _id: record.studentId, classroomId: record.classroomId }, req));
    const canCancel = isAdminActor || (isParent(req.user) && canAccessStudent(req.user, record.studentId, req));
    if (!canCancel) throw fail('Bạn không có quyền hủy lịch đón này', 403);
    if (record.status !== 'scheduled') throw fail('Chỉ có thể hủy lịch đang chờ bàn giao', 409);
    record.status = 'cancelled'; record.cancelledAt = new Date(); record.cancellationReason = reason;
    await record.save();
    const cancelRecipientIds = await resolveSecurityGuardsAndClassTeachers(
      tenantFilter,
      record.classroomId,
      req.user._id
    );
    if (cancelRecipientIds.length) {
      await Notification.insertMany(
        cancelRecipientIds.map((recipientId) => ({
          ...(tenantId ? { tenantId } : {}),
          recipientId,
          title: `Đã hủy lịch đón: ${record.studentName}`,
          message: `${record.requesterName} đã hủy lịch đón của ${record.studentName}.${reason ? ` Lý do: ${reason}` : ''}`,
          type: 'warning',
          link: '/pickups',
          createdBy: req.user._id,
          metadata: { pickupRecordId: record._id, studentId: record.studentId }
        }))
      );
    }
    return res.json({ success: true, message: 'Đã hủy lịch đón trẻ', data: record });
  } catch (error) {
    return sendPickupError(res, error, 'Không thể hủy lịch đón trẻ');
  }
};

module.exports = {
  listPickupClassrooms,
  listPickupRecords,
  getClassroomPickupRoster,
  directHandover,
  undoHandover,
  createPickupRecord,
  confirmPickupRecord,
  cancelPickupRecord
};
