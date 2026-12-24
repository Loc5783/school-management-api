const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const Student = require('../models/zone3_school/Student');
const Classroom = require('../models/zone3_school/Classroom');
const mongoose = require('mongoose');
const User = require('../models/zone1_system/User');
const AuditLog = require('../models/zone1_system/AuditLog');
const Notification = require('../models/zone1_system/Notification');
const PickupRecord = require('../models/zone3_school/PickupRecord');
const StudentGateEvent = require('../models/zone3_school/StudentGateEvent');
const SchoolVisitor = require('../models/zone3_school/SchoolVisitor');
const SecurityIncident = require('../models/zone3_school/SecurityIncident');
const GuardShiftHandover = require('../models/zone3_school/GuardShiftHandover');
const PickupOtpChallenge = require('../models/zone3_school/PickupOtpChallenge');
const SupplierDelivery = require('../models/zone3_school/SupplierDelivery');
const GuardEmergencyMode = require('../models/zone3_school/GuardEmergencyMode');
const StudentProfileChangeRequest = require('../models/zone3_school/StudentProfileChangeRequest');
const PurchaseOrder = require('../models/zone6_procurement/PurchaseOrder');
const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
const KitchenDayClosing = require('../models/zone5_nutrition/KitchenDayClosing');
const Tenant = require('../models/zone1_system/Tenant');
const Employee = require('../models/zone2_hr/Employee');
const { NON_SECURITY_GUARD_POSITION_SET } = require('../middlewares/subRoleAccessMiddleware');
const crypto = require('crypto');
const { isValidObjectId } = require('../utils/idValidation');
const { buildVietnameseSearchRegex } = require('../utils/vietnameseSearch');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
  MAIN_CAMPUS_CODE,
  MAIN_CAMPUS_DEFAULT_NAME,
  findCampusInTenant,
  recordMatchesCampus,
  resolveUserCampusContext,
  getReqCampusContext,
  resolveEffectiveReadCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus,
  assertCampusWriteAccess,
  getScopedClassroomIds
} = require('../services/campusScopeService');
const {
  canAccessClassroom,
  getTeacherClassroomIds,
  hasSchoolWideReadAccessAsync
} = require('../services/schoolDataAccessService');
const { runSafeTransaction } = require('../utils/safeTransaction');
const {
  DEFAULT_SCHOOL_TIMEZONE,
  createDateTime,
  getWorkDate,
  getWorkDateRange,
  isValidWorkDate
} = require('../utils/dateHelpers');
const {
  resolveEventDateAndTime,
  computeFingerprint,
  computeFingerprintV1,
  computeFingerprintV2,
  canonicalGatePayload,
  canonicalGatePayloadV1,
  canonicalGatePayloadV2,
  canonicalVisitorPayload,
  canonicalVisitorPayloadV1,
  canonicalVisitorPayloadV2,
  canonicalIncidentPayload,
  canonicalIncidentPayloadV1,
  canonicalIncidentPayloadV2,
  canonicalDeliveryPayload,
  canonicalDeliveryPayloadV1,
  canonicalDeliveryPayloadV2,
  canonicalGateFromDoc,
  canonicalGateFromDocV1,
  canonicalGateFromDocV2,
  canonicalVisitorFromDoc,
  canonicalVisitorFromDocV1,
  canonicalVisitorFromDocV2,
  canonicalIncidentFromDoc,
  canonicalIncidentFromDocV1,
  canonicalIncidentFromDocV2,
  canonicalDeliveryFromDoc,
  canonicalDeliveryFromDocV1,
  canonicalDeliveryFromDocV2,
  verifyIdempotency
} = require('../utils/idempotencyHelper');

const today = () => getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
const actorName = (user) => user?.profile?.fullName || user?.username || 'Nhân viên trực cổng';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const sendError = (res, error, fallback) => {
  const isValidation = error?.name === 'ValidationError';
  const status = error?.status || error?.statusCode || (error?.name === 'CastError' || isValidation ? 400 : 500);
  const validationDetail = isValidation
    ? Object.values(error.errors || {}).map((item) => item?.message).filter(Boolean).join('; ')
    : '';
  const message = error?.name === 'CastError'
    ? 'Định dạng mã định danh hoặc tham số truy vấn không hợp lệ'
    : isValidation
      ? (validationDetail || 'Dữ liệu đầu vào không đúng định dạng quy định')
      : (status < 500 ? (error?.message || fallback) : (fallback || 'Không thể xử lý yêu cầu trực cổng'));
  return res.status(status).json({ success: false, message });
};
const isValidGuardPhone = (rawPhone) => {
  const value = String(rawPhone || '').trim();
  if (!value) return true;
  if (!/^[0-9+().\s-]{8,20}$/.test(value)) return false;
  const digits = value.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
};
const clean = (value, max = 500) => String(value || '').trim().slice(0, max);
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const REMINDER_INTERVAL_MS = 15 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const hashOtp = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const createPickupCode = () => crypto.randomBytes(8).toString('hex').toUpperCase();
const parseOccurredAt = (value) => {
  if (!value) return new Date();
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || getWorkDate(date, DEFAULT_SCHOOL_TIMEZONE) !== today()) throw fail('Dữ liệu ngoại tuyến chỉ được đồng bộ trong đúng ngày phát sinh');
  return date;
};

/**
 * Đảm bảo `req.tenant` đã được nạp đầy đủ cấu hình `campuses` trước khi kiểm tra phân hiệu
 * (hỗ trợ cả luồng gọi trực tiếp controller trong test không đi qua `schoolAuthMiddleware`).
 */
const ensureReqTenantLoaded = async (req, tenantId) => {
  if (!req || req.tenant || !tenantId || !isValidObjectId(tenantId)) return req?.tenant || null;
  const tenantDoc = await Tenant.findById(tenantId)
    .select('name code status subscriptionPlan quotas campuses config')
    .lean();
  if (tenantDoc) {
    req.tenant = tenantDoc;
    req.campusContext = null;
  }
  return tenantDoc;
};

/**
 * Chuẩn hóa thông tin phân hiệu (`code`, `name`) từ hồ sơ lớp học.
 */
const resolveClassroomCampusInfo = (req, classroom) => {
  const matched = findCampusInTenant(req?.tenant, classroom?.campusCode || classroom?.campus);
  if (matched) return { code: matched.code, name: matched.name, campus: matched };
  const fallbackCode = String(classroom?.campusCode || MAIN_CAMPUS_CODE).trim().toUpperCase() || MAIN_CAMPUS_CODE;
  const fallbackName = String(classroom?.campus || MAIN_CAMPUS_DEFAULT_NAME).trim() || MAIN_CAMPUS_DEFAULT_NAME;
  return {
    code: fallbackCode,
    name: fallbackName,
    campus: { code: fallbackCode, name: fallbackName }
  };
};

/**
 * Xây dựng bộ lọc kiểm tra chốt sổ Bếp (`KitchenDayClosing`) cô lập theo từng phân hiệu:
 * - Cơ sở chính (`CS-CHINH`): khớp cả bản ghi kế thừa chưa gắn `campusCode` (`''` hoặc `null`).
 * - Phân hiệu con: chỉ khớp đúng `campusCode` của phân hiệu đó, tránh khóa chéo điểm danh cổng phân hiệu khác.
 */
const buildKitchenDayClosingFilter = (tenantFilter, dateKey, clsCampusCode) => {
  const normalizedCode = String(clsCampusCode || MAIN_CAMPUS_CODE).trim().toUpperCase() || MAIN_CAMPUS_CODE;
  if (normalizedCode === MAIN_CAMPUS_CODE) {
    return {
      ...tenantFilter,
      dateKey,
      isClosed: { $ne: false },
      $or: [{ campusCode: MAIN_CAMPUS_CODE }, { campusCode: { $in: ['', null] } }]
    };
  }
  return {
    ...tenantFilter,
    dateKey,
    isClosed: { $ne: false },
    campusCode: normalizedCode
  };
};

/**
 * Kiểm tra quyền thao tác trực cổng trên lớp học của học sinh khi tài khoản bị khóa theo phân hiệu.
 */
const assertGuardClassroomCampusAccess = async (req, classroomId, tenantFilter = {}) => {
  const classroom = classroomId
    ? await Classroom.findOne({ _id: classroomId, ...tenantFilter }).select('_id className campus campusCode').lean()
    : null;
  const ctx = getReqCampusContext(req);
  if (ctx.isBranchLocked) {
    if (!classroom) {
      if (ctx.campusCode !== MAIN_CAMPUS_CODE) {
        throw fail(`Tài khoản thuộc "${ctx.campusName}" không có quyền thao tác học sinh ngoài phân hiệu.`, 403);
      }
    } else {
      assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);
    }
  }
  return {
    classroom,
    campusInfo: resolveClassroomCampusInfo(req, classroom)
  };
};

/**
 * Kiểm tra quyền ghi/cập nhật trên một bản ghi trực cổng có gắn `campus` / `campusCode`.
 */
const assertGuardRecordCampusAccess = (req, record) => {
  if (!getReqCampusContext(req).isBranchLocked) return;
  assertCampusWriteAccess(req, record?.campusCode || record?.campus || MAIN_CAMPUS_CODE);
};

const notifyParents = async (studentId, title, message, actorId, metadata = {}, tenantFilter = {}, tenantId = null) => {
  const parents = await User.find({ role: 'parent', status: 'active', 'parentInfo.studentIds': studentId, ...tenantFilter }).select('_id').lean();
  if (!parents.length) return;
  await Notification.insertMany(parents.map((parent) => ({ ...(tenantId ? { tenantId } : {}), recipientId: parent._id, title, message, type: 'attendance', link: '/parent-portal', createdBy: actorId, metadata: { studentId, ...metadata } })));
};

const notifyManagers = async (title, message, actorId, metadata = {}, session = null, tenantFilter = {}, tenantId = null, targetCampus = null, tenantDoc = null) => {
  const managers = await User.find({ role: { $in: ['admin', 'principal'] }, status: 'active', ...tenantFilter })
    .select('_id role campusScope employeeInfo.campus employeeInfo.campusCode employeeInfo.position')
    .lean();
  if (!managers.length) return;

  let eligibleManagers = managers;
  if (targetCampus) {
    const managerIds = managers.map((m) => m._id);
    const linkedEmployees = await Employee.find({ userId: { $in: managerIds }, ...tenantFilter })
      .select('userId campus campusCode position')
      .lean();
    const empByUserId = new Map(linkedEmployees.map((emp) => [String(emp.userId), emp]));
    // Chỉ thông báo cho Lãnh đạo cấp Cơ sở chính (campusScope = 'all') và Quản lý đúng phân hiệu phát sinh sự cố
    eligibleManagers = managers.filter((manager) => {
      const mCtx = resolveUserCampusContext(manager, tenantDoc, empByUserId.get(String(manager._id)) || null);
      if (!mCtx.isBranchLocked) return true;
      return recordMatchesCampus(targetCampus, mCtx.campusName, mCtx.campusCode);
    });
  }

  if (!eligibleManagers.length) return;
  await Notification.insertMany(eligibleManagers.map((manager) => ({ ...(tenantId ? { tenantId } : {}), recipientId: manager._id, title, message, type: 'warning', link: '/guard', createdBy: actorId, metadata: { ...metadata, priority: 'high' } })), session ? { session } : {});
};

const getGateState = async (gateDate, tenantFilter = {}, scopedClassIds = null) => {
  if (Array.isArray(scopedClassIds) && scopedClassIds.length === 0) {
    return { events: [], latest: [], inside: [], presentAttendances: [] };
  }
  const StudentAttendance = require('../models/zone3_school/StudentAttendance');
  const { start, end } = getWorkDateRange(gateDate, DEFAULT_SCHOOL_TIMEZONE);
  const classScopeFilter = Array.isArray(scopedClassIds)
    ? {
        classroomId: {
          $in: scopedClassIds.map((id) => (id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(String(id))))
        }
      }
    : {};
  const [events, grouped, presentAttendances] = await Promise.all([
    StudentGateEvent.find({ ...tenantFilter, gateDate, ...classScopeFilter }).sort({ occurredAt: -1 }).limit(500).lean(),
    StudentGateEvent.aggregate([
      { $match: { ...tenantFilter, gateDate, ...classScopeFilter } },
      { $sort: { occurredAt: -1, _id: -1 } },
      { $group: { _id: '$studentId', event: { $first: '$$ROOT' } } }
    ]),
    StudentAttendance.find({
      ...tenantFilter,
      ...classScopeFilter,
      status: { $in: ['present', 'late'] },
      $or: [{ attendanceDateKey: gateDate }, { attendDate: { $gte: start, $lt: end } }]
    }).select('studentId studentName classroomId className checkInTime checkOutTime').lean()
  ]);
  const latestByStudent = new Map(grouped.map((entry) => [String(entry._id), entry.event]));
  for (const att of presentAttendances) {
    const sid = String(att.studentId);
    if (!latestByStudent.has(sid) && !att.checkOutTime) {
      latestByStudent.set(sid, {
        studentId: att.studentId,
        studentName: att.studentName,
        classroomId: att.classroomId,
        className: att.className || '',
        gateDate,
        direction: 'arrival',
        occurredAt: att.checkInTime || start,
        method: 'attendance'
      });
    }
  }
  const latest = [...latestByStudent.values()];
  return { events, latest, inside: latest.filter((event) => event.direction === 'arrival'), presentAttendances };
};

const getDashboard = async (req, res) => {
  try {
    const gateDate = req.query.date || today();
    if (!isValidWorkDate(gateDate)) throw fail('Ngày trực không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const targetCampus = resolveEffectiveReadCampus(req);
    const campusCond = buildCampusMongoCondition(targetCampus);
    const visitorsFilter = mergeFilterWithCampus(
      gateDate === today()
        ? { ...tenantFilter, $or: [{ visitDate: gateDate }, { status: 'inside' }] }
        : { ...tenantFilter, visitDate: gateDate },
      campusCond
    );
    const incidentsFilter = mergeFilterWithCampus({ ...tenantFilter, status: { $ne: 'closed' } }, campusCond);
    const handoversFilter = mergeFilterWithCampus(
      gateDate === today()
        ? { ...tenantFilter, $or: [{ handoverDate: gateDate }, { receiverId: req.user._id, status: 'pending' }] }
        : { ...tenantFilter, handoverDate: gateDate },
      campusCond
    );

    const isGuard = req.user.role === 'guard';
    if (isGuard) {
      const [visitors, incidents, handovers] = await Promise.all([
        SchoolVisitor.find(visitorsFilter).sort({ checkInAt: -1 }).lean(),
        SecurityIncident.find(incidentsFilter).sort({ createdAt: -1 }).lean(),
        GuardShiftHandover.find(handoversFilter).select('-childrenSnapshot -childrenRemaining').sort({ handedOverAt: -1 }).limit(5).lean()
      ]);
      return res.json({
        success: true,
        data: {
          date: gateDate,
          summary: {
            visitorsInside: visitors.filter((item) => item.status === 'inside').length,
            openIncidents: incidents.length
          },
          visitorsInside: visitors.filter((item) => item.status === 'inside').slice(0, 12),
          incidents: incidents.slice(0, 10),
          priorityIncidents: incidents.filter((item) => ['serious', 'emergency'].includes(item.severity) && !item.acknowledgedAt),
          handovers
        }
      });
    }
    const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
    const classScopeFilter = scopedClassIds !== null ? { classroomId: { $in: scopedClassIds } } : {};
    const enrolledFilter = scopedClassIds !== null
      ? {
          ...tenantFilter,
          status: 'enrolled',
          classroomId: { $in: targetCampus?.code === MAIN_CAMPUS_CODE ? [...scopedClassIds, null] : scopedClassIds }
        }
      : { ...tenantFilter, status: 'enrolled' };
    const [{ events, inside, presentAttendances }, enrolled, pickups, visitors, incidents, handovers] = await Promise.all([
      getGateState(gateDate, tenantFilter, scopedClassIds),
      Student.countDocuments(enrolledFilter),
      PickupRecord.find({ ...tenantFilter, pickupDate: gateDate, ...classScopeFilter }).sort({ expectedPickupTime: 1, createdAt: -1 }).lean(),
      SchoolVisitor.find(visitorsFilter).sort({ checkInAt: -1 }).lean(),
      SecurityIncident.find(incidentsFilter).sort({ createdAt: -1 }).lean(),
      GuardShiftHandover.find(handoversFilter).sort({ handedOverAt: -1 }).limit(5).lean()
    ]);
    const arrivalIds = new Set([
      ...events.filter((event) => event.direction === 'arrival').map((event) => String(event.studentId)),
      ...(presentAttendances || []).map((att) => String(att.studentId))
    ]);
    const departureIds = new Set([
      ...events.filter((event) => event.direction === 'departure').map((event) => String(event.studentId)),
      ...(presentAttendances || []).filter((att) => Boolean(att.checkOutTime)).map((att) => String(att.studentId))
    ]);
    return res.json({
      success: true,
      data: {
        date: gateDate,
        summary: {
          enrolled,
          arrived: arrivalIds.size,
          departed: departureIds.size,
          remaining: inside.length,
          pickupPending: pickups.filter((item) => item.status === 'scheduled').length,
          pickupCompleted: pickups.filter((item) => item.status === 'confirmed').length,
          visitorsInside: visitors.filter((item) => item.status === 'inside').length,
          openIncidents: incidents.length
        },
        studentsInside: inside,
        recentGateEvents: events.slice(0, 12),
        pendingPickups: pickups.filter((item) => item.status === 'scheduled').slice(0, 12),
        visitorsInside: visitors.filter((item) => item.status === 'inside').slice(0, 12),
        incidents: incidents.slice(0, 10),
        priorityIncidents: incidents.filter((item) => ['serious', 'emergency'].includes(item.severity) && !item.acknowledgedAt),
        handovers
      }
    });
  } catch (error) { return sendError(res, error, 'Không thể tải tổng quan trực cổng'); }
};

const PARENT_RELATION_LABELS = {
  father: 'Bố',
  mother: 'Mẹ',
  guardian: 'Người giám hộ'
};

const extractLast4Digits = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : digits;
};

const buildMaskedStudentPickers = (student, pendingPickers = []) => {
  const result = [];
  const seen = new Set();

  for (const picker of student?.authorizedPickers || []) {
    if (!picker || picker.isActive === false || !String(picker.fullName || '').trim()) continue;
    const name = String(picker.fullName).trim();
    const phoneLast4 = extractLast4Digits(picker.phone);
    const key = `${name.toLowerCase()}|${phoneLast4}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      _id: picker._id,
      fullName: name,
      relationship: picker.relationship || 'Người được ủy quyền',
      phoneLast4,
      identityCardLast4: extractLast4Digits(picker.identityCard),
      photoURL: picker.photoURL || '',
      vehicleType: picker.vehicleType || '',
      vehiclePlate: picker.vehiclePlate || '',
      isPendingApproval: false
    });
  }

  for (let idx = 0; idx < (student?.parents || []).length; idx += 1) {
    const parent = student.parents[idx];
    const name = String(parent?.fullName || '').trim();
    if (!name) continue;
    const phoneLast4 = extractLast4Digits(parent?.phone);
    const key = `${name.toLowerCase()}|${phoneLast4}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      _id: `parent-${idx}`,
      fullName: name,
      relationship: PARENT_RELATION_LABELS[parent.relationship] || parent.relationship || 'Phụ huynh',
      phoneLast4,
      identityCardLast4: '',
      photoURL: '',
      vehicleType: '',
      vehiclePlate: '',
      isPendingApproval: false
    });
  }

  for (const pending of pendingPickers || []) {
    if (!pending || pending.isActive === false || !String(pending.fullName || '').trim()) continue;
    const name = String(pending.fullName).trim();
    const phoneLast4 = extractLast4Digits(pending.phone);
    const key = `${name.toLowerCase()}|${phoneLast4}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      _id: pending._id || `pending-${name}`,
      fullName: name,
      relationship: pending.relationship || 'Người thân',
      phoneLast4,
      identityCardLast4: extractLast4Digits(pending.identityCard),
      photoURL: pending.photoURL || '',
      vehicleType: pending.vehicleType || '',
      vehiclePlate: pending.vehiclePlate || '',
      isPendingApproval: true
    });
  }

  return result;
};

const searchStudents = async (req, res) => {
  try {
    if (req.query.search !== undefined && typeof req.query.search !== 'string') {
      throw fail('Từ khóa tìm kiếm không hợp lệ');
    }
    if (req.query.page !== undefined && typeof req.query.page !== 'string' && typeof req.query.page !== 'number') {
      throw fail('Trang tìm kiếm không hợp lệ');
    }
    const query = clean(req.query.search, 80);
    const page = Number(req.query.page || 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw fail('Trang tìm kiếm không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const targetCampus = resolveEffectiveReadCampus(req);
    const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
    const filter = { ...tenantFilter, status: 'enrolled' };
    if (req.user?.role === 'teacher' && !(await hasSchoolWideReadAccessAsync(req.user, req))) {
      const teacherClassIds = await getTeacherClassroomIds(req.user, req);
      if (scopedClassIds !== null) {
        const scopedSet = new Set(scopedClassIds.map((id) => String(id)));
        filter.classroomId = { $in: teacherClassIds.filter((id) => scopedSet.has(String(id))) };
      } else {
        filter.classroomId = { $in: teacherClassIds };
      }
    } else if (scopedClassIds !== null) {
      // Học sinh chưa xếp lớp (classroomId = null) chỉ thuộc phạm vi Cơ sở chính
      filter.classroomId = {
        $in: targetCampus?.code === MAIN_CAMPUS_CODE ? [...scopedClassIds, null] : scopedClassIds
      };
    }
    if (query) {
      const vnPattern = buildVietnameseSearchRegex(query);
      const safeEscaped = escapeRegex(query);
      filter.$or = [
        ...(vnPattern
          ? [
              { fullName: { $regex: vnPattern, $options: 'i' } },
              { nickname: { $regex: vnPattern, $options: 'i' } }
            ]
          : []),
        { studentCode: { $regex: safeEscaped, $options: 'i' } },
        { attendanceCardId: query.toUpperCase() }
      ];
    }
    const total = await Student.countDocuments(filter);
    const students = await Student.find(filter)
      .select('fullName nickname studentCode avatar classroomId className parents authorizedPickers emergencyContact attendanceCardId')
      .sort({ fullName: 1, _id: 1 })
      .skip((page - 1) * 10)
      .limit(10)
      .lean();
    const studentIds = students.map((s) => s._id);
    const gateDateKey = isValidWorkDate(req.query.date) ? req.query.date : today();
    const { resolveUnifiedStudentGateStatusMap } = require('../services/guardGateAttendanceSyncService');
    const [pendingReqs, gateStatusMap] = await Promise.all([
      studentIds.length
        ? StudentProfileChangeRequest.find({
            ...tenantFilter,
            studentId: { $in: studentIds },
            status: 'pending'
          })
            .select('studentId changes.authorizedPickers')
            .lean()
        : Promise.resolve([]),
      resolveUnifiedStudentGateStatusMap({
        tenantFilter,
        studentIds,
        dateKey: gateDateKey
      })
    ]);
    const pendingMap = new Map(
      pendingReqs.map((r) => [String(r.studentId), Array.isArray(r.changes?.authorizedPickers) ? r.changes.authorizedPickers : []])
    );

    const data = students.map((student) => {
      const gateSync = gateStatusMap.get(String(student._id)) || {
        gateStatus: 'not_recorded',
        gateStatusLabel: 'Chưa vào trường',
        arrivedAt: null,
        departedAt: null,
        attendanceStatus: null
      };
      return {
        _id: student._id,
        fullName: student.fullName,
        studentCode: student.studentCode,
        avatar: student.avatar,
        classroomId: student.classroomId,
        className: student.className,
        gateStatus: gateSync.gateStatus,
        gateStatusLabel: gateSync.gateStatusLabel,
        arrivedAt: gateSync.arrivedAt,
        departedAt: gateSync.departedAt,
        attendanceStatus: gateSync.attendanceStatus,
        emergencyContact: student.emergencyContact?.phone
          ? {
              name: student.emergencyContact.name,
              relationship: student.emergencyContact.relationship,
              phoneLast4: extractLast4Digits(student.emergencyContact.phone)
            }
          : null,
        authorizedPickers: buildMaskedStudentPickers(student, pendingMap.get(String(student._id)) || [])
      };
    });
    return res.json({ success: true, data, pagination: { page, limit: 10, total, totalPages: Math.max(1, Math.ceil(total / 10)) } });
  } catch (error) { return sendError(res, error, 'Không thể tìm học sinh'); }
};

const listGateEvents = async (req, res) => {
  try {
    const gateDate = req.query.date || today();
    if (!isValidWorkDate(gateDate)) throw fail('Ngày trực không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
    const classScopeFilter = scopedClassIds !== null ? { classroomId: { $in: scopedClassIds } } : {};
    const data = await StudentGateEvent.find({ ...tenantFilter, gateDate, ...classScopeFilter }).sort({ occurredAt: -1 }).lean();
    return res.json({ success: true, data });
  } catch (error) { return sendError(res, error, 'Không thể tải nhật ký cổng'); }
};

const recordGateEvent = async (req, res) => {
  try {
    const { studentId, direction, note = '', method = 'manual', clientEventId = '', occurredAt } = req.body || {};
    if (!isValidObjectId(studentId)) throw fail('ID học sinh không hợp lệ');
    if (!['arrival', 'departure'].includes(direction)) throw fail('Chiều di chuyển không hợp lệ');
    if (direction === 'departure' && req.user.role === 'guard') throw fail('Bảo vệ phải xác nhận người đón tại mục Đón trẻ trước khi ghi nhận trẻ rời trường', 403);
    if (!['manual', 'card', 'qr', 'offline'].includes(method)) throw fail('Phương thức ghi nhận không hợp lệ');
    if (String(note).length > 500) throw fail('Ghi chú tối đa 500 ký tự');

    const { dateObj, normalizedOccurredAt, workDate: gateDate } = resolveEventDateAndTime(occurredAt);
    const canonicalPayloadV2 = canonicalGatePayloadV2({ studentId, direction, method, note, gateDate, occurredAt: normalizedOccurredAt });
    const canonicalPayloadV1 = canonicalGatePayloadV1({ studentId, direction, method, note, gateDate });
    const payloadFingerprint = computeFingerprintV2(canonicalPayloadV2);

    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;

    if (clientEventId) {
      const repeated = await StudentGateEvent.findOne({ clientEventId, ...tenantFilter }).lean();
      if (repeated) {
        const verify = verifyIdempotency({
          existingDoc: repeated,
          currentUserId: req.user._id,
          ownerField: 'recordedBy',
          incomingFingerprint: payloadFingerprint,
          incomingCanonicalV2: canonicalPayloadV2,
          incomingCanonicalV1: canonicalPayloadV1,
          incomingNormalizedOccurredAt: normalizedOccurredAt,
          canonicalFromDocV1Fn: canonicalGateFromDocV1,
          canonicalFromDocV2Fn: canonicalGateFromDocV2
        });
        if (verify.status === 'conflict') {
          return res.status(409).json({ success: false, message: verify.message });
        }
        return res.json({ success: true, repeated: true, message: 'Dữ liệu ngoại tuyến đã được đồng bộ trước đó', data: verify.doc });
      }
    }

    if (gateDate !== today()) {
      throw fail('Dữ liệu ngoại tuyến chỉ được đồng bộ trong đúng ngày phát sinh', 422);
    }

    await ensureReqTenantLoaded(req, tenantId);

    if (direction === 'arrival') {
      const closedPeriod = await AccountingPeriod.exists({ month: String(gateDate).slice(0, 7), status: 'closed', ...tenantFilter });
      if (closedPeriod) {
        throw fail(`Kỳ kế toán tháng ${String(gateDate).slice(0, 7)} đã khóa sổ nên không thể ghi nhận điểm danh qua cổng.`, 409);
      }
    }

    const StudentAttendance = require('../models/zone3_school/StudentAttendance');
    const { start: dayStart, end: dayEnd } = getWorkDateRange(gateDate, DEFAULT_SCHOOL_TIMEZONE);
    const student = await Student.findOne({ _id: studentId, status: 'enrolled', ...tenantFilter }).select('fullName studentCode classroomId className');
    if (!student) throw fail('Không tìm thấy học sinh đang theo học', 404);
    if (!student.classroomId) throw fail('Học sinh chưa được phân lớp nên chưa thể ghi nhận qua cổng', 409);

    // Kiểm tra cách ly phân hiệu của lớp học sinh và kiểm tra chốt sổ Bếp theo đúng phân hiệu lớp đó
    const { campusInfo: studentCampusInfo } = await assertGuardClassroomCampusAccess(req, student.classroomId, tenantFilter);
    if (direction === 'arrival') {
      const closedKitchenDay = await KitchenDayClosing.exists(
        buildKitchenDayClosingFilter(tenantFilter, gateDate, studentCampusInfo.code)
      );
      if (closedKitchenDay) {
        throw fail(`Sổ suất ăn Bếp ngày ${gateDate.split('-').reverse().join('/')} đã chốt nên không thể ghi nhận thêm điểm danh đến trường.`, 409);
      }
    }
    const opposite = direction === 'arrival' ? 'departure' : 'arrival';
    const oppositeEvent = await StudentGateEvent.exists({ studentId, gateDate, direction: opposite, ...tenantFilter });
    const todayAtt = await StudentAttendance.findOne({
      ...tenantFilter,
      studentId: student._id,
      $or: [{ attendanceDateKey: gateDate }, { attendDate: { $gte: dayStart, $lt: dayEnd } }]
    }).select('_id status checkInTime checkOutTime').lean();

    if (direction === 'arrival' && oppositeEvent) throw fail('Học sinh đã rời trường hôm nay, cần quản lý xác minh nếu quay lại', 409);
    if (direction === 'departure' && !oppositeEvent && !(todayAtt && ['present', 'late'].includes(todayAtt.status))) {
      throw fail('Chưa có ghi nhận học sinh vào trường hôm nay', 409);
    }
    const event = await StudentGateEvent.create({ ...(tenantId ? { tenantId } : {}), studentId: student._id, studentName: student.fullName, studentCode: String(student.studentCode || '').trim() || 'HS', classroomId: student.classroomId, className: student.className || 'Lớp học', gateDate, direction, occurredAt: dateObj, method, note: clean(note), ...(clientEventId ? { clientEventId: clean(clientEventId, 100), payloadFingerprint } : {}), recordedBy: req.user._id, recordedByName: actorName(req.user) });

    // Liên thông hai chiều giữa Quét cổng (GateEvent) và Điểm danh lớp / Bếp ăn (StudentAttendance)
    if (direction === 'arrival' && student.classroomId && (!todayAtt || !todayAtt.checkInTime)) {
      const attMethod = method === 'qr' ? 'qr' : (method === 'card' ? 'card' : 'manual');
      let lateCutoff = createDateTime(gateDate, '08:00', DEFAULT_SCHOOL_TIMEZONE);
      if (tenantId) {
        const tDoc = await Tenant.findById(tenantId).select('config').lean();
        const schoolSettings = tDoc?.config?.schoolSettings;
        if (schoolSettings?.standardCheckInTime && /^\d{2}:\d{2}$/.test(String(schoolSettings.standardCheckInTime))) {
          const baseStart = createDateTime(gateDate, String(schoolSettings.standardCheckInTime), DEFAULT_SCHOOL_TIMEZONE);
          const graceMin = Math.max(0, Math.min(180, Number(schoolSettings.lateGraceMinutes ?? 0) || 0));
          lateCutoff = new Date(baseStart.getTime() + graceMin * 60000);
        }
      }
      const arrivalStatus = dateObj.getTime() > lateCutoff.getTime() ? 'late' : 'present';
      await StudentAttendance.findOneAndUpdate(
        {
          ...(tenantId ? { tenantId } : {}),
          studentId: student._id,
          $or: [{ attendanceDateKey: gateDate }, { attendDate: { $gte: dayStart, $lt: dayEnd } }]
        },
        {
          $set: {
            status: arrivalStatus,
            checkInTime: dateObj,
            attendanceMethod: attMethod,
            recordedBy: req.user._id,
            recordedByName: actorName(req.user)
          },
          $setOnInsert: {
            ...(tenantId ? { tenantId } : {}),
            studentId: student._id,
            studentName: student.fullName,
            classroomId: student.classroomId,
            className: student.className || 'Chưa phân lớp',
            attendDate: dayStart,
            attendanceDateKey: gateDate
          }
        },
        { upsert: true, setDefaultsOnInsert: true }
      ).catch(() => {});
    } else if (direction === 'departure' && todayAtt) {
      await StudentAttendance.updateOne(
        { _id: todayAtt._id },
        { $set: { checkOutTime: dateObj } }
      ).catch(() => {});
    }
    await notifyParents(student._id, direction === 'arrival' ? `Đã vào trường: ${student.fullName}` : `Đã rời trường: ${student.fullName}`, direction === 'arrival' ? `${student.fullName} đã được ghi nhận qua cổng trường.` : `${student.fullName} đã được ghi nhận rời trường.`, req.user._id, { gateEventId: event._id, direction }, tenantFilter, tenantId);
    return res.status(201).json({ success: true, message: direction === 'arrival' ? 'Đã ghi nhận học sinh vào trường' : 'Đã ghi nhận học sinh rời trường', data: event });
  } catch (error) {
    if (error?.code === 11000) {
      const isClientEventConflict = error.keyPattern?.clientEventId || (error.message && error.message.includes('clientEventId'));
      if (req.body?.clientEventId && isClientEventConflict) {
        const tenantFilter = buildTenantFilter(req);
        const repeated = await StudentGateEvent.findOne({ clientEventId: req.body.clientEventId, ...tenantFilter }).lean();
        if (repeated) {
          const { normalizedOccurredAt, workDate: gateDate } = resolveEventDateAndTime(req.body.occurredAt);
          const canonicalPayloadV2 = canonicalGatePayloadV2({
            studentId: req.body.studentId,
            direction: req.body.direction,
            method: req.body.method,
            note: req.body.note,
            gateDate,
            occurredAt: normalizedOccurredAt
          });
          const canonicalPayloadV1 = canonicalGatePayloadV1({
            studentId: req.body.studentId,
            direction: req.body.direction,
            method: req.body.method,
            note: req.body.note,
            gateDate
          });
          const payloadFingerprint = computeFingerprintV2(canonicalPayloadV2);
          const verify = verifyIdempotency({
            existingDoc: repeated,
            currentUserId: req.user._id,
            ownerField: 'recordedBy',
            incomingFingerprint: payloadFingerprint,
            incomingCanonicalV2: canonicalPayloadV2,
            incomingCanonicalV1: canonicalPayloadV1,
            incomingNormalizedOccurredAt: normalizedOccurredAt,
            canonicalFromDocV1Fn: canonicalGateFromDocV1,
            canonicalFromDocV2Fn: canonicalGateFromDocV2
          });
          if (verify.status === 'conflict') {
            return res.status(409).json({ success: false, message: verify.message });
          }
          return res.json({ success: true, repeated: true, message: 'Dữ liệu ngoại tuyến đã được đồng bộ trước đó', data: verify.doc });
        }
      }
      return res.status(409).json({ success: false, message: 'Sự kiện này đã được ghi nhận trước đó' });
    }
    return sendError(res, error, 'Không thể ghi nhận qua cổng');
  }
};

const listVisitors = async (req, res) => {
  try {
    const visitDate = req.query.date || today();
    if (!isValidWorkDate(visitDate)) throw fail('Ngày không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const targetCampus = resolveEffectiveReadCampus(req);
    const baseFilter = visitDate === today()
      ? { ...tenantFilter, $or: [{ visitDate }, { status: 'inside' }] }
      : { ...tenantFilter, visitDate };
    const filter = mergeFilterWithCampus(baseFilter, buildCampusMongoCondition(targetCampus));
    const data = await SchoolVisitor.find(filter).sort({ checkInAt: -1 }).lean();
    return res.json({ success: true, data });
  } catch (error) { return sendError(res, error, 'Không thể tải danh sách khách'); }
};

const createVisitor = async (req, res) => {
  try {
    const { fullName, phone = '', organization = '', purpose, hostName, allowedArea = '', identityLast4 = '', vehiclePlate = '', badgeNumber = '', note = '', clientEventId = '', occurredAt } = req.body || {};
    if (!clean(fullName, 121) || !clean(purpose, 501) || !clean(hostName, 121)) throw fail('Họ tên khách, mục đích và người cần gặp là bắt buộc');
    if (phone && !isValidGuardPhone(phone)) throw fail('Số điện thoại không hợp lệ (cần từ 8–15 chữ số)');
    if (identityLast4 && !/^\d{4}$/.test(identityLast4)) throw fail('Chỉ nhập 4 số cuối giấy tờ');

    const { dateObj, normalizedOccurredAt, workDate: visitDate } = resolveEventDateAndTime(occurredAt);
    const canonicalPayloadV2 = canonicalVisitorPayloadV2({ fullName, phone, organization, purpose, hostName, allowedArea, identityLast4, vehiclePlate, badgeNumber, visitDate, occurredAt: normalizedOccurredAt, note });
    const canonicalPayloadV1 = canonicalVisitorPayloadV1({ fullName, phone, organization, purpose, hostName, allowedArea, identityLast4, vehiclePlate, badgeNumber, visitDate, note });
    const payloadFingerprint = computeFingerprintV2(canonicalPayloadV2);

    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;

    if (clientEventId) {
      const repeated = await SchoolVisitor.findOne({ clientEventId, ...tenantFilter }).lean();
      if (repeated) {
        const verify = verifyIdempotency({
          existingDoc: repeated,
          currentUserId: req.user._id,
          ownerField: 'recordedBy',
          incomingFingerprint: payloadFingerprint,
          incomingCanonicalV2: canonicalPayloadV2,
          incomingCanonicalV1: canonicalPayloadV1,
          incomingNormalizedOccurredAt: normalizedOccurredAt,
          canonicalFromDocV1Fn: canonicalVisitorFromDocV1,
          canonicalFromDocV2Fn: canonicalVisitorFromDocV2
        });
        if (verify.status === 'conflict') {
          return res.status(409).json({ success: false, message: verify.message });
        }
        return res.json({ success: true, repeated: true, message: 'Dữ liệu ngoại tuyến đã được đồng bộ trước đó', data: verify.doc });
      }
    }

    if (visitDate !== today()) {
      throw fail('Dữ liệu ngoại tuyến chỉ được đồng bộ trong đúng ngày phát sinh', 422);
    }

    await ensureReqTenantLoaded(req, tenantId);
    const validCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);

    const item = await SchoolVisitor.create({
      ...(tenantId ? { tenantId } : {}), campus: validCampus.name, campusCode: validCampus.code, fullName: clean(fullName, 120), phone: clean(phone, 20), organization: clean(organization, 160), purpose: clean(purpose, 500), hostName: clean(hostName, 120), allowedArea: clean(allowedArea, 160), identityLast4, vehiclePlate: clean(vehiclePlate, 20).toUpperCase(), badgeNumber: clean(badgeNumber, 30).toUpperCase(), visitDate, checkInAt: dateObj, note: clean(note), ...(clientEventId ? { clientEventId: clean(clientEventId, 100), payloadFingerprint } : {}), recordedBy: req.user._id, recordedByName: actorName(req.user) });
    return res.status(201).json({ success: true, message: 'Đã ghi nhận khách vào trường', data: item });
  } catch (error) {
    if (error?.code === 11000) {
      const isClientEventConflict = error.keyPattern?.clientEventId || (error.message && error.message.includes('clientEventId'));
      if (req.body?.clientEventId && isClientEventConflict) {
        const tenantFilter = buildTenantFilter(req);
        const repeated = await SchoolVisitor.findOne({ clientEventId: req.body.clientEventId, ...tenantFilter }).lean();
        if (repeated) {
          const { normalizedOccurredAt, workDate: visitDate } = resolveEventDateAndTime(req.body.occurredAt);
          const canonicalPayloadV2 = canonicalVisitorPayloadV2({
            fullName: req.body.fullName,
            phone: req.body.phone,
            organization: req.body.organization,
            purpose: req.body.purpose,
            hostName: req.body.hostName,
            allowedArea: req.body.allowedArea,
            identityLast4: req.body.identityLast4,
            vehiclePlate: req.body.vehiclePlate,
            badgeNumber: req.body.badgeNumber,
            visitDate,
            occurredAt: normalizedOccurredAt,
            note: req.body.note
          });
          const canonicalPayloadV1 = canonicalVisitorPayloadV1({
            fullName: req.body.fullName,
            phone: req.body.phone,
            organization: req.body.organization,
            purpose: req.body.purpose,
            hostName: req.body.hostName,
            allowedArea: req.body.allowedArea,
            identityLast4: req.body.identityLast4,
            vehiclePlate: req.body.vehiclePlate,
            badgeNumber: req.body.badgeNumber,
            visitDate,
            note: req.body.note
          });
          const payloadFingerprint = computeFingerprintV2(canonicalPayloadV2);
          const verify = verifyIdempotency({
            existingDoc: repeated,
            currentUserId: req.user._id,
            ownerField: 'recordedBy',
            incomingFingerprint: payloadFingerprint,
            incomingCanonicalV2: canonicalPayloadV2,
            incomingCanonicalV1: canonicalPayloadV1,
            incomingNormalizedOccurredAt: normalizedOccurredAt,
            canonicalFromDocV1Fn: canonicalVisitorFromDocV1,
            canonicalFromDocV2Fn: canonicalVisitorFromDocV2
          });
          if (verify.status === 'conflict') {
            return res.status(409).json({ success: false, message: verify.message });
          }
          return res.json({ success: true, repeated: true, message: 'Dữ liệu ngoại tuyến đã được đồng bộ trước đó', data: verify.doc });
        }
      }
      return res.status(409).json({ success: false, message: 'Thông tin khách bị trùng khóa duy nhất' });
    }
    return sendError(res, error, 'Không thể ghi nhận khách');
  }
};

const checkoutVisitor = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) throw fail('ID lượt khách không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const item = await SchoolVisitor.findOne({ _id: req.params.id, ...tenantFilter });
    if (!item) throw fail('Không tìm thấy lượt khách', 404);
    assertGuardRecordCampusAccess(req, item);
    if (item.status === 'checked_out') return res.json({ success: true, message: 'Khách đã được ghi nhận rời trường trước đó', data: item });
    if (item.status !== 'inside') throw fail('Lượt khách này không thể xác nhận rời trường', 409);
    item.status = 'checked_out'; item.checkOutAt = new Date(); item.checkedOutBy = req.user._id; item.checkedOutByName = actorName(req.user); await item.save();
    return res.json({ success: true, message: 'Đã ghi nhận khách rời trường', data: item });
  } catch (error) { return sendError(res, error, 'Không thể xác nhận khách rời trường'); }
};

const listIncidents = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req);
    if (req.query.status && !['open', 'in_progress', 'handed_over', 'closed'].includes(req.query.status)) throw fail('Trạng thái sự cố không hợp lệ');
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const targetCampus = resolveEffectiveReadCampus(req);
    const baseFilter = req.query.status ? { ...tenantFilter, status: req.query.status } : { ...tenantFilter };
    const filter = mergeFilterWithCampus(baseFilter, buildCampusMongoCondition(targetCampus));
    const data = await SecurityIncident.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    return res.json({ success: true, data });
  } catch (error) { return sendError(res, error, 'Không thể tải sự cố'); }
};

const createIncident = async (req, res) => {
  try {
    const { category, severity = 'normal', location, description, actionTaken = '', studentId = null, clientEventId = '', occurredAt } = req.body || {};
    if (!['unauthorized_person', 'invalid_picker', 'child_safety', 'accident', 'lost_property', 'equipment', 'fire', 'traffic', 'other'].includes(category)) throw fail('Loại sự cố không hợp lệ');
    if (!['normal', 'serious', 'emergency'].includes(severity)) throw fail('Mức độ sự cố không hợp lệ');
    if (!clean(location, 161) || !clean(description, 2001)) throw fail('Vị trí và nội dung sự cố là bắt buộc');

    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;
    await ensureReqTenantLoaded(req, tenantId);

    let student = null;
    let validCampus = null;
    if (studentId) {
      if (!isValidObjectId(studentId)) throw fail('ID học sinh không hợp lệ');
      student = await Student.findOne({ _id: studentId, status: 'enrolled', ...tenantFilter }).select('fullName classroomId');
      if (!student) throw fail('Không tìm thấy học sinh', 404);
      if (student.classroomId) {
        const { classroom } = await assertGuardClassroomCampusAccess(req, student.classroomId, tenantFilter);
        validCampus = assertCampusWriteAccess(req, classroom?.campusCode || classroom?.campus);
      } else {
        validCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);
      }
    } else {
      validCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);
    }

    const { dateObj, normalizedOccurredAt, workDate: incidentDate } = resolveEventDateAndTime(occurredAt);
    const canonicalPayloadV2 = canonicalIncidentPayloadV2({ incidentDate, category, severity, location, description, actionTaken, studentId, occurredAt: normalizedOccurredAt });
    const canonicalPayloadV1 = canonicalIncidentPayloadV1({ incidentDate, category, severity, location, description, actionTaken, studentId });
    const payloadFingerprint = computeFingerprintV2(canonicalPayloadV2);

    if (clientEventId) {
      const repeated = await SecurityIncident.findOne({ clientEventId, ...tenantFilter }).lean();
      if (repeated) {
        const verify = verifyIdempotency({
          existingDoc: repeated,
          currentUserId: req.user._id,
          ownerField: 'reportedBy',
          incomingFingerprint: payloadFingerprint,
          incomingCanonicalV2: canonicalPayloadV2,
          incomingCanonicalV1: canonicalPayloadV1,
          incomingNormalizedOccurredAt: normalizedOccurredAt,
          canonicalFromDocV1Fn: canonicalIncidentFromDocV1,
          canonicalFromDocV2Fn: canonicalIncidentFromDocV2
        });
        if (verify.status === 'conflict') {
          return res.status(409).json({ success: false, message: verify.message });
        }
        return res.json({ success: true, repeated: true, message: 'Dữ liệu ngoại tuyến đã được đồng bộ trước đó', data: verify.doc });
      }
    }

    if (incidentDate !== today()) {
      throw fail('Dữ liệu ngoại tuyến chỉ được đồng bộ trong đúng ngày phát sinh', 422);
    }

    const item = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const [incident] = await SecurityIncident.create([{ ...(tenantId ? { tenantId } : {}), campus: validCampus.name, campusCode: validCampus.code, incidentDate, occurredAt: dateObj, category, severity, location: clean(location, 160), description: clean(description, 2000), actionTaken: clean(actionTaken, 1000), studentId: student?._id || null, studentName: student?.fullName || '', ...(clientEventId ? { clientEventId: clean(clientEventId, 100), payloadFingerprint } : {}), reportedBy: req.user._id, reportedByName: actorName(req.user), nextReminderAt: severity === 'normal' ? null : new Date(Date.now() + REMINDER_INTERVAL_MS) }], sessionOpt);
      if (severity !== 'normal') await notifyManagers(`Sự cố ${severity === 'emergency' ? 'khẩn cấp' : 'nghiêm trọng'} tại ${incident.location}`, incident.description, req.user._id, { incidentId: incident._id, severity, campusCode: validCampus.code }, session, tenantFilter, tenantId, validCampus.campus, req.tenant);
      return incident;
    });
    return res.status(201).json({ success: true, message: 'Đã ghi nhận sự cố và gửi cảnh báo phù hợp', data: item });
  } catch (error) {
    if (error?.code === 11000) {
      const isClientEventConflict = error.keyPattern?.clientEventId || (error.message && error.message.includes('clientEventId'));
      if (req.body?.clientEventId && isClientEventConflict) {
        const tenantFilter = buildTenantFilter(req);
        const repeated = await SecurityIncident.findOne({ clientEventId: req.body.clientEventId, ...tenantFilter }).lean();
        if (repeated) {
          const { normalizedOccurredAt, workDate: incidentDate } = resolveEventDateAndTime(req.body.occurredAt);
          const canonicalPayloadV2 = canonicalIncidentPayloadV2({
            incidentDate,
            category: req.body.category,
            severity: req.body.severity,
            location: req.body.location,
            description: req.body.description,
            actionTaken: req.body.actionTaken,
            studentId: req.body.studentId,
            occurredAt: normalizedOccurredAt
          });
          const canonicalPayloadV1 = canonicalIncidentPayloadV1({
            incidentDate,
            category: req.body.category,
            severity: req.body.severity,
            location: req.body.location,
            description: req.body.description,
            actionTaken: req.body.actionTaken,
            studentId: req.body.studentId
          });
          const payloadFingerprint = computeFingerprintV2(canonicalPayloadV2);
          const verify = verifyIdempotency({
            existingDoc: repeated,
            currentUserId: req.user._id,
            ownerField: 'reportedBy',
            incomingFingerprint: payloadFingerprint,
            incomingCanonicalV2: canonicalPayloadV2,
            incomingCanonicalV1: canonicalPayloadV1,
            incomingNormalizedOccurredAt: normalizedOccurredAt,
            canonicalFromDocV1Fn: canonicalIncidentFromDocV1,
            canonicalFromDocV2Fn: canonicalIncidentFromDocV2
          });
          if (verify.status === 'conflict') {
            return res.status(409).json({ success: false, message: verify.message });
          }
          return res.json({ success: true, repeated: true, message: 'Dữ liệu ngoại tuyến đã được đồng bộ trước đó', data: verify.doc });
        }
      }
      return res.status(409).json({ success: false, message: 'Sự cố bị trùng khóa duy nhất' });
    }
    return sendError(res, error, 'Không thể ghi nhận sự cố');
  }
};

const updateIncident = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) throw fail('ID sự cố không hợp lệ');
    const status = req.body?.status;
    const allowed = req.user.role === 'guard' ? ['in_progress', 'handed_over'] : ['in_progress', 'handed_over', 'closed'];
    if (!allowed.includes(status)) throw fail('Bạn không được chuyển sang trạng thái này', 403);
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const item = await SecurityIncident.findOne({ _id: req.params.id, ...tenantFilter });
    if (!item) throw fail('Không tìm thấy sự cố', 404);
    assertGuardRecordCampusAccess(req, item);
    if (item.status === 'closed') throw fail('Sự cố đã đóng, không thể thay đổi', 409);
    if (item.status === 'handed_over' && req.user.role === 'guard') throw fail('Sự cố đã bàn giao cho quản lý', 409);
    if (status === 'closed' && !clean(req.body?.resolutionNote, 1000)) throw fail('Vui lòng ghi kết quả xử lý trước khi đóng sự cố');
    if (status === 'closed' && ['serious', 'emergency'].includes(item.severity) && !item.acknowledgedAt) throw fail('Quản lý cần tiếp nhận cảnh báo trước khi đóng sự cố', 409);
    item.status = status; item.resolutionNote = clean(req.body?.resolutionNote, 1000);
    if (status === 'closed') { item.resolvedAt = new Date(); item.resolvedBy = req.user._id; item.resolvedByName = actorName(req.user); }
    await item.save();
    return res.json({ success: true, message: 'Đã cập nhật trạng thái sự cố', data: item });
  } catch (error) { return sendError(res, error, 'Không thể cập nhật sự cố'); }
};

const acknowledgeIncident = async (req, res) => {
  try {
    if (!['admin', 'principal'].includes(req.user.role)) throw fail('Chỉ quản lý được xác nhận tiếp nhận cảnh báo', 403);
    if (!isValidObjectId(req.params.id)) throw fail('ID sự cố không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const existing = await SecurityIncident.findOne({ _id: req.params.id, ...tenantFilter });
    if (!existing) throw fail('Không tìm thấy sự cố', 404);
    assertGuardRecordCampusAccess(req, existing);
    if (existing.acknowledgedAt) return res.json({ success: true, message: 'Cảnh báo đã được tiếp nhận', data: existing });
    const item = await SecurityIncident.findOneAndUpdate(
      { _id: req.params.id, severity: { $in: ['serious', 'emergency'] }, status: { $ne: 'closed' }, acknowledgedAt: null, ...tenantFilter },
      { $set: { acknowledgedAt: new Date(), acknowledgedBy: req.user._id, acknowledgedByName: actorName(req.user), nextReminderAt: null } },
      { returnDocument: 'after' }
    );
    if (item) return res.json({ success: true, message: 'Đã tiếp nhận cảnh báo sự cố', data: item });
    const reloaded = await SecurityIncident.findOne({ _id: req.params.id, ...tenantFilter });
    if (reloaded?.acknowledgedAt) return res.json({ success: true, message: 'Cảnh báo đã được tiếp nhận', data: reloaded });
    throw fail('Sự cố không còn chờ tiếp nhận', 409);
  } catch (error) { return sendError(res, error, 'Không thể tiếp nhận cảnh báo'); }
};

const addManagementInstruction = async (req, res) => {
  try {
    if (!['admin', 'principal'].includes(req.user.role)) throw fail('Chỉ ban giám hiệu/quản trị viên mới được ghi chỉ đạo', 403);
    if (!isValidObjectId(req.params.id)) throw fail('ID sự cố không hợp lệ');
    const note = clean(req.body?.note, 1000);
    if (!note) throw fail('Nội dung chỉ đạo không được để trống');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const item = await SecurityIncident.findOne({ _id: req.params.id, ...tenantFilter });
    if (!item) throw fail('Không tìm thấy sự cố', 404);
    assertGuardRecordCampusAccess(req, item);
    if (!item.managementNotes) item.managementNotes = [];
    item.managementNotes.push({
      authorId: req.user._id,
      authorName: actorName(req.user),
      authorRole: req.user.role,
      note,
      createdAt: new Date()
    });
    await item.save();
    return res.json({ success: true, message: 'Đã thêm chỉ đạo quản lý cho sự cố', data: item });
  } catch (error) { return sendError(res, error, 'Không thể ghi chỉ đạo quản lý'); }
};

const listReceivers = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const targetCampus = resolveEffectiveReadCampus(req);
    const [users, employees] = await Promise.all([
      User.find({ role: { $in: ['guard', 'admin', 'principal'] }, status: 'active', _id: { $ne: req.user._id }, ...tenantFilter })
        .select('_id username role campusScope profile.fullName employeeInfo.employeeId employeeInfo.position employeeInfo.campus employeeInfo.campusCode')
        .sort({ 'profile.fullName': 1, username: 1 })
        .lean(),
      Employee.find({ ...tenantFilter }).select('userId employeeCode status position campus campusCode').lean()
    ]);
    const resignedUserIds = new Set(employees.filter((emp) => emp.status === 'resigned' && emp.userId).map((emp) => String(emp.userId)));
    const resignedEmployeeCodes = new Set(
      employees
        .filter((emp) => emp.status === 'resigned')
        .map((emp) => String(emp.employeeCode || '').trim().toUpperCase())
        .filter(Boolean)
    );
    const empByUserId = new Map(
      employees.filter((emp) => emp.userId).map((emp) => [String(emp.userId), emp])
    );
    const activeReceivers = users.filter((item) => {
      if (resignedUserIds.has(String(item._id))) return false;
      const empCode = String(item.employeeInfo?.employeeId || '').trim().toUpperCase();
      if (empCode && resignedEmployeeCodes.has(empCode)) return false;
      const linkedEmp = empByUserId.get(String(item._id)) || null;
      if (item.role === 'guard') {
        const pos = String(item.employeeInfo?.position || linkedEmp?.position || '').trim().toLowerCase();
        if (pos && NON_SECURITY_GUARD_POSITION_SET.has(pos)) return false;
      }
      if (targetCampus) {
        const uCtx = resolveUserCampusContext(item, req.tenant, linkedEmp);
        // Cho phép người nhận ca cùng phân hiệu hoặc Quản trị/Hiệu trưởng cấp Cơ sở chính
        if (uCtx.isBranchLocked && !recordMatchesCampus(targetCampus, uCtx.campusName, uCtx.campusCode)) {
          return false;
        }
      }
      return true;
    });

    // Phân biệt rõ các tài khoản trùng họ tên + vai trò bằng (@username) để không xuất hiện 2 dòng y hệt nhau
    const nameRoleCounts = new Map();
    for (const item of activeReceivers) {
      const displayName = (item.profile?.fullName || item.username || '').trim();
      const key = `${displayName.toLowerCase()}::${item.role}`;
      nameRoleCounts.set(key, (nameRoleCounts.get(key) || 0) + 1);
    }

    return res.json({
      success: true,
      data: activeReceivers.map((item) => {
        const displayName = (item.profile?.fullName || item.username || '').trim();
        const key = `${displayName.toLowerCase()}::${item.role}`;
        const disambiguatedName = nameRoleCounts.get(key) > 1 && item.username
          ? `${displayName} (@${item.username})`
          : displayName;
        return {
          _id: item._id,
          name: disambiguatedName,
          fullName: disambiguatedName,
          username: item.username || '',
          role: item.role
        };
      })
    });
  } catch (error) { return sendError(res, error, 'Không thể tải người nhận ca'); }
};

const listHandovers = async (req, res) => {
  try {
    const handoverDate = req.query.date || today();
    if (!isValidWorkDate(handoverDate)) throw fail('Ngày bàn giao không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const targetCampus = resolveEffectiveReadCampus(req);
    const baseCondition = handoverDate === today()
      ? { ...tenantFilter, $or: [{ handoverDate }, { receiverId: req.user._id, status: 'pending' }] }
      : { ...tenantFilter, handoverDate };
    const filter = mergeFilterWithCampus(baseCondition, buildCampusMongoCondition(targetCampus));
    let query = GuardShiftHandover.find(filter).sort({ handedOverAt: -1 }).limit(50);
    if (req.user.role === 'guard') {
      query = query.select('-childrenSnapshot -childrenRemaining');
    }
    const data = await query.lean();
    return res.json({ success: true, data });
  } catch (error) { return sendError(res, error, 'Không thể tải lịch sử bàn giao'); }
};

const createHandover = async (req, res) => {
  try {
    const { shiftName, receiverId, keysAndEquipment = '', notes = '' } = req.body || {};
    if (!['morning', 'afternoon', 'evening'].includes(shiftName)) throw fail('Ca trực không hợp lệ');
    if (!isValidObjectId(receiverId)) throw fail('Vui lòng chọn tài khoản nhận bàn giao');
    if (String(receiverId) === String(req.user._id)) throw fail('Không thể tự nhận ca của mình');
    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;
    await ensureReqTenantLoaded(req, tenantId);
    const validCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);
    const [receiver, receiverEmp] = await Promise.all([
      User.findOne({ _id: receiverId, role: { $in: ['guard', 'admin', 'principal'] }, status: 'active', ...tenantFilter })
        .select('username profile.fullName role campusScope employeeInfo.campus employeeInfo.campusCode employeeInfo.position'),
      Employee.findOne({ userId: receiverId, ...tenantFilter }).select('status position campus campusCode').lean()
    ]);
    if (!receiver || receiverEmp?.status === 'resigned') throw fail('Tài khoản nhận bàn giao không còn hoạt động', 404);
    const receiverCtx = resolveUserCampusContext(receiver, req.tenant, receiverEmp);
    if (receiverCtx.isBranchLocked && !recordMatchesCampus(validCampus.campus, receiverCtx.campusName, receiverCtx.campusCode)) {
      throw fail('Tài khoản nhận bàn giao thuộc phân hiệu khác, không thể nhận ca trực cổng này', 403);
    }
    const campusCond = buildCampusMongoCondition(validCampus.campus);
    const isGuard = req.user.role === 'guard';
    const handoverClassIds = isGuard
      ? []
      : (await Classroom.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id').lean()).map((c) => c._id);
    const [inside, visitors, incidents] = await Promise.all([
      isGuard ? Promise.resolve([]) : getGateState(today(), tenantFilter, handoverClassIds).then((result) => result.inside),
      SchoolVisitor.find(mergeFilterWithCampus({ ...tenantFilter, status: 'inside' }, campusCond)).select('fullName hostName').lean(),
      SecurityIncident.find(mergeFilterWithCampus({ ...tenantFilter, status: { $ne: 'closed' } }, campusCond)).select('location description status').lean()
    ]);
    const item = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const [handover] = await GuardShiftHandover.create([{
        ...(tenantId ? { tenantId } : {}),
        campus: validCampus.name,
        campusCode: validCampus.code,
        handoverDate: today(),
        shiftName,
        receiverId: receiver._id,
        receiverName: receiver.profile?.fullName || receiver.username,
        childrenRemaining: isGuard ? 0 : inside.length,
        visitorsRemaining: visitors.length,
        openIncidents: incidents.length,
        childrenSnapshot: isGuard ? [] : inside.map((entry) => ({ studentId: entry.studentId, studentName: entry.studentName, className: entry.className })),
        visitorsSnapshot: visitors.map((entry) => ({ visitorId: entry._id, fullName: entry.fullName, hostName: entry.hostName })),
        incidentsSnapshot: incidents.map((entry) => ({ incidentId: entry._id, location: entry.location, description: entry.description, status: entry.status })),
        keysAndEquipment: clean(keysAndEquipment, 1000),
        notes: clean(notes, 2000),
        handedOverBy: req.user._id,
        handedOverByName: actorName(req.user)
      }], sessionOpt);
      await Notification.create([{
        ...(tenantId ? { tenantId } : {}),
        recipientId: receiver._id,
        title: 'Bạn có ca trực cần nhận bàn giao',
        message: `${actorName(req.user)} đã bàn giao ca ${shiftName}. Vui lòng kiểm tra khách và sự cố còn tồn.`,
        type: 'warning',
        link: '/guard',
        createdBy: req.user._id,
        metadata: { handoverId: handover._id, priority: 'high' }
      }], sessionOpt);
      return handover;
    });
    const safeData = isGuard ? (() => {
      const obj = typeof item.toObject === 'function' ? item.toObject() : { ...item };
      delete obj.childrenSnapshot;
      delete obj.childrenRemaining;
      return obj;
    })() : item;
    return res.status(201).json({ success: true, message: 'Đã lưu biên bản bàn giao ca', data: safeData });
  } catch (error) { return sendError(res, error, 'Không thể bàn giao ca'); }
};

const acceptHandover = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) throw fail('ID biên bản không hợp lệ');
    const note = String(req.body?.acceptanceNote || '').trim();
    if (note.length > 500) throw fail('Ghi chú tiếp nhận tối đa 500 ký tự');
    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;
    await ensureReqTenantLoaded(req, tenantId);
    const preCheck = await GuardShiftHandover.findOne({ _id: req.params.id, ...tenantFilter });
    if (!preCheck) throw fail('Không tìm thấy biên bản', 404);
    assertGuardRecordCampusAccess(req, preCheck);
    const item = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const accepted = await GuardShiftHandover.findOneAndUpdate(
        { _id: req.params.id, receiverId: req.user._id, status: 'pending', handedOverBy: { $ne: req.user._id }, ...tenantFilter },
        { $set: { status: 'accepted', acceptedAt: new Date(), acceptedBy: req.user._id, acceptanceNote: note } },
        { returnDocument: 'after', ...(session ? { session } : {}) }
      );
      if (accepted) await Notification.create([{ ...(tenantId ? { tenantId } : {}), recipientId: accepted.handedOverBy, title: 'Ca trực đã được tiếp nhận', message: `${actorName(req.user)} đã xác nhận nhận ca ${accepted.shiftName}.`, type: 'info', link: '/guard', createdBy: req.user._id, metadata: { handoverId: accepted._id } }], sessionOpt);
      return accepted;
    });
    const isGuard = req.user.role === 'guard';
    const safeData = (result) => {
      if (!result || !isGuard) return result;
      const obj = typeof result.toObject === 'function' ? result.toObject() : { ...result };
      delete obj.childrenSnapshot;
      delete obj.childrenRemaining;
      return obj;
    };
    if (item) {
      return res.json({ success: true, message: 'Đã xác nhận nhận ca trực', data: safeData(item) });
    }
    const existing = await GuardShiftHandover.findOne({ _id: req.params.id, ...tenantFilter });
    if (!existing) throw fail('Không tìm thấy biên bản', 404);
    if (existing.status === 'accepted') return res.json({ success: true, message: 'Ca trực đã được tiếp nhận', data: safeData(existing) });

    // Nếu tài khoản người nhận ca chỉ định (receiverId) đã bị khóa / nghỉ việc, cho phép Admin hoặc Hiệu trưởng tiếp nhận thay để không treo biên bản ca trực
    if (String(existing.receiverId) !== String(req.user._id)) {
      if (['admin', 'principal'].includes(req.user?.role) && existing.status === 'pending') {
        const [receiverUser, receiverEmp] = await Promise.all([
          User.findOne({ _id: existing.receiverId, ...tenantFilter }).select('status').lean(),
          Employee.findOne({ userId: existing.receiverId, ...tenantFilter }).select('status').lean()
        ]);
        const isReceiverRevoked = !receiverUser || receiverUser.status !== 'active' || receiverEmp?.status === 'resigned';
        if (isReceiverRevoked) {
          const fallbackNote = note || `Ban Giám hiệu / Quản trị tiếp nhận thay do tài khoản nhận ca (${existing.receiverName || 'nhân sự cũ'}) đã ngưng hoạt động`;
          const proxyAccepted = await runSafeTransaction(async (session) => {
            const sessionOpt = session ? { session } : undefined;
            const updated = await GuardShiftHandover.findOneAndUpdate(
              { _id: existing._id, status: 'pending', ...tenantFilter },
              { $set: { status: 'accepted', acceptedAt: new Date(), acceptedBy: req.user._id, acceptanceNote: fallbackNote } },
              { returnDocument: 'after', ...(session ? { session } : {}) }
            );
            if (updated && String(updated.handedOverBy) !== String(req.user._id)) {
              await Notification.create([{
                ...(tenantId ? { tenantId } : {}),
                recipientId: updated.handedOverBy,
                title: 'Ca trực đã được Ban quản lý tiếp nhận thay',
                message: `${actorName(req.user)} đã tiếp nhận thay biên bản bàn giao ca ${updated.shiftName} (tài khoản nhận ca cũ đã ngưng hoạt động).`,
                type: 'info',
                link: '/guard',
                createdBy: req.user._id,
                metadata: { handoverId: updated._id, proxyAccepted: true }
              }], sessionOpt);
            }
            return updated;
          });
          if (proxyAccepted) {
            return res.json({ success: true, message: 'Đã tiếp nhận thay biên bản bàn giao ca trực', data: safeData(proxyAccepted) });
          }
        }
      }
      throw fail('Bạn không phải người nhận ca được chỉ định', 403);
    }
    throw fail('Không thể nhận biên bản này', 409);
  } catch (error) { return sendError(res, error, 'Không thể xác nhận nhận ca'); }
};

const resolveQrCode = async (req, res) => {
  try {
    const rawCode = clean(req.body?.code, 120).toUpperCase();
    if (!rawCode) throw fail('Vui lòng quét hoặc nhập mã QR');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const pickupCode = rawCode.startsWith('PICKUP:') ? rawCode.slice(7) : rawCode;
    const pickup = await PickupRecord.findOne({ pickupCode, pickupDate: today(), status: 'scheduled', ...tenantFilter }).lean();
    if (pickup) {
      await assertGuardClassroomCampusAccess(req, pickup.classroomId, tenantFilter);
      const { pickupCode: hidden, ...safePickup } = pickup;
      const studentDoc = await Student.findOne({ _id: pickup.studentId, ...tenantFilter })
        .select('parents authorizedPickers')
        .lean();
      const isApprovedPicker =
        pickup.authorizationMethod === 'otp' ||
        Boolean(
          studentDoc?.authorizedPickers?.some(
            (p) => p.isActive !== false && String(p._id) === String(pickup.picker?.pickerId)
          ) ||
            studentDoc?.parents?.some(
              (p) =>
                String(p.fullName || '').trim().toLowerCase() ===
                String(pickup.picker?.fullName || '').trim().toLowerCase()
            )
        );
      const isPendingPickerApproval =
        !isApprovedPicker || String(pickup.note || '').includes('[CHỜ DUYỆT');
      if (req.user?.role === 'guard' && safePickup.picker) {
        const pLast4 = extractLast4Digits(safePickup.picker.phone);
        const idLast4 = extractLast4Digits(safePickup.picker.identityCardLast4);
        safePickup.picker = {
          ...safePickup.picker,
          phone: pLast4 ? `***${pLast4}` : '',
          identityCardLast4: idLast4 ? `***${idLast4}` : ''
        };
      }
      return res.json({
        success: true,
        data: {
          type: 'pickup',
          pickup: { ...safePickup, isPendingPickerApproval }
        }
      });
    }
    const studentCode = rawCode.startsWith('STUDENT:') ? rawCode.slice(8) : rawCode;
    const student = await Student.findOne({ status: 'enrolled', $or: [{ studentCode }, { attendanceCardId: studentCode }], ...tenantFilter })
      .select('fullName studentCode avatar classroomId className attendanceCardId parents authorizedPickers')
      .lean();
    if (!student) throw fail('Mã QR không hợp lệ hoặc không còn hiệu lực', 404);
    await assertGuardClassroomCampusAccess(req, student.classroomId, tenantFilter);
    const { resolveUnifiedStudentGateStatusMap } = require('../services/guardGateAttendanceSyncService');
    const [gateStatusMap, pendingReq] = await Promise.all([
      resolveUnifiedStudentGateStatusMap({
        tenantFilter,
        studentIds: [student._id],
        dateKey: today()
      }),
      StudentProfileChangeRequest.findOne({ studentId: student._id, status: 'pending', ...tenantFilter }).select('changes.authorizedPickers').lean()
    ]);
    const gateSync = gateStatusMap.get(String(student._id)) || {
      gateStatus: 'not_recorded',
      gateStatusLabel: 'Chưa vào trường',
      arrivedAt: null,
      departedAt: null,
      attendanceStatus: null
    };
    return res.json({
      success: true,
      data: {
        type: 'student',
        student: {
          _id: student._id,
          fullName: student.fullName,
          studentCode: student.studentCode,
          avatar: student.avatar,
          classroomId: student.classroomId,
          className: student.className,
          gateStatus: gateSync.gateStatus,
          gateStatusLabel: gateSync.gateStatusLabel,
          arrivedAt: gateSync.arrivedAt,
          departedAt: gateSync.departedAt,
          authorizedPickers: buildMaskedStudentPickers(student, pendingReq?.changes?.authorizedPickers || [])
        }
      }
    });
  } catch (error) { return sendError(res, error, 'Không thể đọc mã QR'); }
};

const requestPickupOtp = async (req, res) => {
  try {
    const { studentId, fullName, phone, relationship = '', identityCardLast4 = '', photoURL = '', vehicleType = '', vehiclePlate = '' } = req.body || {};
    if (!isValidObjectId(studentId)) throw fail('ID học sinh không hợp lệ');
    if (!clean(fullName, 121) || !/^[0-9+().\s-]{8,20}$/.test(String(phone || ''))) throw fail('Họ tên và số điện thoại người đón không hợp lệ');
    if (identityCardLast4 && !/^\d{4}$/.test(identityCardLast4)) throw fail('Giấy tờ chỉ nhập 4 số cuối');
    if (photoURL && !/^https?:\/\//i.test(photoURL)) throw fail('Ảnh người đón phải là đường dẫn http/https');
    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;
    await ensureReqTenantLoaded(req, tenantId);
    const student = await Student.findOne({ _id: studentId, status: 'enrolled', ...tenantFilter }).select('fullName classroomId className');
    if (!student) throw fail('Không tìm thấy học sinh đang theo học', 404);
    await assertGuardClassroomCampusAccess(req, student.classroomId, tenantFilter);
    if (req.user?.role === 'teacher' && !(await canAccessClassroom(req.user, student.classroomId, req))) {
      throw fail('Bạn chỉ được gửi OTP đón trả cho học sinh thuộc lớp mình phụ trách', 403);
    }
    const parents = await User.find({ role: 'parent', status: 'active', 'parentInfo.studentIds': student._id, ...tenantFilter }).select('_id profile.fullName').lean();
    if (!parents.length) throw fail('Học sinh chưa có tài khoản phụ huynh đang hoạt động để nhận OTP', 409);
    await PickupOtpChallenge.updateMany({ studentId: student._id, pickupDate: today(), status: 'pending', ...tenantFilter }, { $set: { status: 'cancelled' } });
    const otp = String(crypto.randomInt(100000, 1000000));
    const challenge = await PickupOtpChallenge.create({
      ...(tenantId ? { tenantId } : {}),
      studentId: student._id, studentName: student.fullName, classroomId: student.classroomId, className: student.className || '', pickupDate: today(),
      picker: { fullName: clean(fullName, 120), phone: clean(phone, 20), relationship: clean(relationship, 80), identityCardLast4, photoURL: clean(photoURL, 1000), vehicleType: clean(vehicleType, 80), vehiclePlate: clean(vehiclePlate, 20).toUpperCase() },
      codeHash: hashOtp(otp), expiresAt: new Date(Date.now() + OTP_TTL_MS), requestedBy: req.user._id, requestedByName: actorName(req.user)
    });
    await Notification.insertMany(parents.map((parent) => ({ ...(tenantId ? { tenantId } : {}), recipientId: parent._id, title: `Mã OTP đón ${student.fullName}`, message: `${fullName} đang chờ xác nhận đón trẻ. Mã OTP: ${otp}. Mã có hiệu lực 10 phút; chỉ cung cấp khi bạn đồng ý.`, type: 'warning', link: '/pickups', createdBy: req.user._id, metadata: { studentId: student._id, otpChallengeId: challenge._id, priority: 'high' } })));
    return res.status(201).json({ success: true, message: 'Đã gửi OTP tới tài khoản phụ huynh liên kết', data: { challengeId: challenge._id, expiresAt: challenge.expiresAt, phoneLast4: String(phone).replace(/\D/g, '').slice(-4) } });
  } catch (error) { return sendError(res, error, 'Không thể gửi OTP xác nhận'); }
};

const verifyPickupOtp = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id) || !/^\d{6}$/.test(String(req.body?.otp || ''))) throw fail('Mã OTP không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;
    await ensureReqTenantLoaded(req, tenantId);
    const candidate = await PickupOtpChallenge.findOne({ _id: req.params.id, ...tenantFilter }).select('+codeHash');
    if (!candidate) throw fail('Không tìm thấy yêu cầu OTP', 404);
    await assertGuardClassroomCampusAccess(req, candidate.classroomId, tenantFilter);
    if (candidate.pickupDate !== today()) throw fail('Yêu cầu OTP đã qua ngày hiệu lực', 409);
    const incomingHash = hashOtp(req.body.otp);
    if (candidate.status === 'verified' && candidate.pickupRecordId && candidate.codeHash === incomingHash) {
      const existingRecord = await PickupRecord.findOne({ _id: candidate.pickupRecordId, ...tenantFilter }).select('-pickupCode').lean();
      return res.json({ success: true, message: 'OTP đã được xác nhận trước đó', data: existingRecord });
    }
    if (candidate.status !== 'pending') throw fail('Yêu cầu OTP không còn hiệu lực', 409);
    if (candidate.expiresAt <= new Date()) { candidate.status = 'expired'; await candidate.save(); throw fail('Mã OTP đã hết hạn', 409); }
    if (candidate.codeHash !== incomingHash) {
      const bumped = await PickupOtpChallenge.findOneAndUpdate(
        { _id: candidate._id, status: 'pending', ...tenantFilter },
        { $inc: { attempts: 1 } },
        { returnDocument: 'after' }
      );
      const currentAttempts = bumped?.attempts ?? (candidate.attempts + 1);
      if (currentAttempts >= 5) {
        await PickupOtpChallenge.updateOne({ _id: candidate._id, ...tenantFilter }, { $set: { status: 'cancelled' } });
      }
      throw fail(currentAttempts >= 5 ? 'OTP sai quá 5 lần, yêu cầu đã bị khóa' : `OTP không đúng, còn ${Math.max(0, 5 - currentAttempts)} lần thử`, 422);
    }
    const item = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const challenge = await PickupOtpChallenge.findOne({ _id: req.params.id, status: 'pending', expiresAt: { $gt: new Date() }, codeHash: incomingHash, ...tenantFilter }).select('+codeHash').session(session);
      if (!challenge) throw fail('Yêu cầu OTP vừa được xử lý hoặc không còn hiệu lực', 409);
      if (await StudentGateEvent.exists({ studentId: challenge.studentId, gateDate: challenge.pickupDate, direction: 'departure', ...tenantFilter }).session(session)) {
        throw fail('Học sinh đã được bàn giao rời trường trong ngày hôm nay', 409);
      }
      if (await PickupRecord.exists({ studentId: challenge.studentId, pickupDate: challenge.pickupDate, status: { $in: ['scheduled', 'confirmed'] }, ...tenantFilter }).session(session)) throw fail('Học sinh đã có lịch đón đang hiệu lực trong ngày', 409);
      const parent = await User.findOne({ role: 'parent', status: 'active', 'parentInfo.studentIds': challenge.studentId, ...tenantFilter }).select('_id profile.fullName username').session(session);
      if (!parent) throw fail('Tài khoản phụ huynh không còn hoạt động', 409);
      const [record] = await PickupRecord.create([{ ...(tenantId ? { tenantId } : {}), studentId: challenge.studentId, studentName: challenge.studentName, classroomId: challenge.classroomId, className: challenge.className, requesterId: parent._id, requesterName: parent.profile?.fullName || parent.username, pickupDate: challenge.pickupDate, expectedPickupTime: '', note: 'Người đón thay được phụ huynh xác nhận bằng OTP tại cổng', authorizationMethod: 'otp', otpChallengeId: challenge._id, pickupCode: createPickupCode(), picker: { pickerId: challenge._id, ...challenge.picker.toObject() } }], sessionOpt);
      challenge.status = 'verified'; challenge.verifiedAt = new Date(); challenge.verifiedBy = req.user._id; challenge.pickupRecordId = record._id; await challenge.save(sessionOpt);
      await Notification.create([{ ...(tenantId ? { tenantId } : {}), recipientId: parent._id, title: `Đã xác nhận OTP đón ${challenge.studentName}`, message: `${challenge.picker.fullName} đã được xác nhận là người đón thay trong hôm nay.`, type: 'info', link: '/pickups', createdBy: req.user._id, metadata: { pickupRecordId: record._id, studentId: challenge.studentId } }], sessionOpt);
      return record;
    });
    const safeItem = item?.toObject ? item.toObject() : { ...(item || {}) };
    delete safeItem.pickupCode;
    return res.json({ success: true, message: 'OTP hợp lệ, đã tạo lịch bàn giao trong ngày', data: safeItem });
  } catch (error) { return sendError(res, error, 'Không thể xác nhận OTP'); }
};

const listSupplierDeliveries = async (req, res) => {
  try {
    const deliveryDate = req.query.date || today();
    if (!isValidWorkDate(deliveryDate)) throw fail('Ngày giao hàng không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const targetCampus = resolveEffectiveReadCampus(req);
    const baseFilter = deliveryDate === today()
      ? { ...tenantFilter, $or: [{ deliveryDate }, { status: 'inside' }] }
      : { ...tenantFilter, deliveryDate };
    const filter = mergeFilterWithCampus(baseFilter, buildCampusMongoCondition(targetCampus));
    const data = await SupplierDelivery.find(filter).sort({ checkInAt: -1 }).lean();
    return res.json({ success: true, data });
  } catch (error) { return sendError(res, error, 'Không thể tải sổ giao hàng'); }
};

const listExpectedDeliveries = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const targetCampus = resolveEffectiveReadCampus(req);
    const filter = mergeFilterWithCampus(
      { ...tenantFilter, status: 'ordered' },
      buildCampusMongoCondition(targetCampus, { includeGlobalEmpty: true })
    );
    const data = await PurchaseOrder.find(filter).select('_id orderCode supplierName expectedDelivery items').sort({ expectedDelivery: 1 }).limit(100).lean();
    return res.json({ success: true, data });
  } catch (error) { return sendError(res, error, 'Không thể tải đơn hàng đang chờ'); }
};

const createSupplierDelivery = async (req, res) => {
  try {
    const { purchaseOrderId = null, supplierName, driverName, phone = '', vehiclePlate = '', itemsDescription, recipientName, allowedArea = 'Khu vực giao nhận', note = '', clientEventId = '', occurredAt } = req.body || {};
    if (!clean(supplierName, 161) || !clean(driverName, 121) || !clean(itemsDescription, 1001) || !clean(recipientName, 121)) throw fail('Nhà cung cấp, người giao, hàng hóa và người nhận là bắt buộc');
    if (phone && !isValidGuardPhone(phone)) throw fail('Số điện thoại không hợp lệ (cần từ 8–15 chữ số)');

    const { dateObj, normalizedOccurredAt, workDate: deliveryDate } = resolveEventDateAndTime(occurredAt);
    const canonicalPayloadV2 = canonicalDeliveryPayloadV2({
      deliveryDate,
      occurredAt: normalizedOccurredAt,
      purchaseOrderId,
      supplierName,
      driverName,
      phone,
      vehiclePlate,
      itemsDescription,
      recipientName,
      allowedArea,
      note
    });
    const canonicalPayloadV1 = canonicalDeliveryPayloadV1({
      deliveryDate,
      purchaseOrderId,
      supplierName,
      driverName,
      phone,
      vehiclePlate,
      itemsDescription,
      recipientName,
      allowedArea,
      note
    });
    const payloadFingerprint = computeFingerprintV2(canonicalPayloadV2);

    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;

    if (clientEventId) {
      const repeated = await SupplierDelivery.findOne({ clientEventId, ...tenantFilter }).lean();
      if (repeated) {
        const verify = verifyIdempotency({
          existingDoc: repeated,
          currentUserId: req.user._id,
          ownerField: 'recordedBy',
          incomingFingerprint: payloadFingerprint,
          incomingCanonicalV2: canonicalPayloadV2,
          incomingCanonicalV1: canonicalPayloadV1,
          incomingNormalizedOccurredAt: normalizedOccurredAt,
          canonicalFromDocV1Fn: canonicalDeliveryFromDocV1,
          canonicalFromDocV2Fn: canonicalDeliveryFromDocV2
        });
        if (verify.status === 'conflict') {
          return res.status(409).json({ success: false, message: verify.message });
        }
        return res.json({ success: true, repeated: true, message: 'Dữ liệu ngoại tuyến đã được đồng bộ trước đó', data: verify.doc });
      }
    }

    if (deliveryDate !== today()) {
      throw fail('Dữ liệu ngoại tuyến chỉ được đồng bộ trong đúng ngày phát sinh', 422);
    }

    await ensureReqTenantLoaded(req, tenantId);
    const validCampus = assertCampusWriteAccess(req, req.body?.campusCode || req.body?.campus);

    let order = null;
    if (purchaseOrderId) { if (!isValidObjectId(purchaseOrderId)) throw fail('Mã đơn hàng không hợp lệ'); order = await PurchaseOrder.findOne({ _id: purchaseOrderId, status: 'ordered', ...tenantFilter }).select('orderCode supplierName'); if (!order) throw fail('Đơn hàng không còn ở trạng thái chờ giao', 409); }
    const item = await SupplierDelivery.create({ ...(tenantId ? { tenantId } : {}), campus: validCampus.name, campusCode: validCampus.code, deliveryDate, purchaseOrderId: order?._id || null, orderCode: order?.orderCode || '', supplierName: clean(supplierName || order?.supplierName, 160), driverName: clean(driverName, 120), phone: clean(phone, 20), vehiclePlate: clean(vehiclePlate, 20).toUpperCase(), itemsDescription: clean(itemsDescription, 1000), recipientName: clean(recipientName, 120), allowedArea: clean(allowedArea, 160), note: clean(note), checkInAt: dateObj, ...(clientEventId ? { clientEventId: clean(clientEventId, 100), payloadFingerprint } : {}), recordedBy: req.user._id, recordedByName: actorName(req.user) });

    // Thông báo liên phòng ban: Bảo vệ ghi nhận xe NCC vào giao hàng -> báo Bếp trưởng (chef, loại trừ phụ bếp) và Kế toán (accountant) cùng phân hiệu hoặc cấp Cơ sở chính
    try {
      const [recipients, staffEmployees] = await Promise.all([
        User.find({
          ...tenantFilter,
          role: { $in: ['chef', 'accountant'] },
          status: 'active',
          _id: { $ne: req.user._id }
        }).select('_id role campusScope employeeInfo.position employeeInfo.campus employeeInfo.campusCode').lean(),
        Employee.find({
          ...tenantFilter,
          userId: { $ne: null }
        }).select('userId position campus campusCode').lean()
      ]);
      const empByUserId = new Map(staffEmployees.map((e) => [String(e.userId), e]));
      const filteredRecipients = recipients.filter((u) => {
        const linkedEmp = empByUserId.get(String(u._id)) || null;
        if (u.role === 'chef') {
          const pos = String(u.employeeInfo?.position || linkedEmp?.position || '').trim().toLowerCase();
          if (pos === 'kitchen_helper') return false;
        }
        const uCtx = resolveUserCampusContext(u, req.tenant, linkedEmp);
        if (uCtx.isBranchLocked && !recordMatchesCampus(validCampus.campus, uCtx.campusName, uCtx.campusCode)) {
          return false;
        }
        return true;
      });
      if (filteredRecipients.length > 0) {
        const poLabel = item.orderCode ? ` (Đơn ${item.orderCode})` : '';
        await Notification.insertMany(
          filteredRecipients.map((user) => ({
            ...(tenantId ? { tenantId } : {}),
            recipientId: user._id,
            title: `Nhà cung cấp giao hàng tại cổng: ${item.supplierName}`,
            message: `Bảo vệ vừa ghi nhận ${item.supplierName}${poLabel} vào giao: ${item.itemsDescription.slice(0, 140)}. Người nhận: ${item.recipientName}.`,
            type: 'info',
            link: user.role === 'chef' ? '/nutrition' : '/facilities',
            createdBy: req.user._id,
            metadata: { supplierDeliveryId: item._id, purchaseOrderId: item.purchaseOrderId || null }
          }))
        );
      }
    } catch (notifErr) {
      logUnexpectedControllerError('Không thể gửi thông báo xe NCC giao hàng tới Bếp/Kế toán:', notifErr.message);
    }

    return res.status(201).json({ success: true, message: 'Đã ghi nhận nhà cung cấp vào giao hàng', data: item });
  } catch (error) {
    if (error?.code === 11000) {
      const isClientEventConflict = error.keyPattern?.clientEventId || (error.message && error.message.includes('clientEventId'));
      if (req.body?.clientEventId && isClientEventConflict) {
        const tenantFilter = buildTenantFilter(req);
        const repeated = await SupplierDelivery.findOne({ clientEventId: req.body.clientEventId, ...tenantFilter }).lean();
        if (repeated) {
          const { normalizedOccurredAt, workDate: deliveryDate } = resolveEventDateAndTime(req.body.occurredAt);
          const canonicalPayloadV2 = canonicalDeliveryPayloadV2({
            deliveryDate,
            occurredAt: normalizedOccurredAt,
            purchaseOrderId: req.body.purchaseOrderId,
            supplierName: req.body.supplierName,
            driverName: req.body.driverName,
            phone: req.body.phone,
            vehiclePlate: req.body.vehiclePlate,
            itemsDescription: req.body.itemsDescription,
            recipientName: req.body.recipientName,
            allowedArea: req.body.allowedArea,
            note: req.body.note
          });
          const canonicalPayloadV1 = canonicalDeliveryPayloadV1({
            deliveryDate,
            purchaseOrderId: req.body.purchaseOrderId,
            supplierName: req.body.supplierName,
            driverName: req.body.driverName,
            phone: req.body.phone,
            vehiclePlate: req.body.vehiclePlate,
            itemsDescription: req.body.itemsDescription,
            recipientName: req.body.recipientName,
            allowedArea: req.body.allowedArea,
            note: req.body.note
          });
          const payloadFingerprint = computeFingerprintV2(canonicalPayloadV2);
          const verify = verifyIdempotency({
            existingDoc: repeated,
            currentUserId: req.user._id,
            ownerField: 'recordedBy',
            incomingFingerprint: payloadFingerprint,
            incomingCanonicalV2: canonicalPayloadV2,
            incomingCanonicalV1: canonicalPayloadV1,
            incomingNormalizedOccurredAt: normalizedOccurredAt,
            canonicalFromDocV1Fn: canonicalDeliveryFromDocV1,
            canonicalFromDocV2Fn: canonicalDeliveryFromDocV2
          });
          if (verify.status === 'conflict') {
            return res.status(409).json({ success: false, message: verify.message });
          }
          return res.json({ success: true, repeated: true, message: 'Dữ liệu ngoại tuyến đã được đồng bộ trước đó', data: verify.doc });
        }
      }
      return res.status(409).json({ success: false, message: 'Lượt giao hàng bị trùng khóa duy nhất' });
    }
    return sendError(res, error, 'Không thể ghi nhận giao hàng');
  }
};

const checkoutSupplierDelivery = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) throw fail('ID lượt giao hàng không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const item = await SupplierDelivery.findOne({ _id: req.params.id, ...tenantFilter });
    if (!item) throw fail('Không tìm thấy lượt giao hàng', 404);
    assertGuardRecordCampusAccess(req, item);
    if (item.status === 'completed') return res.json({ success: true, message: 'Lượt giao hàng đã hoàn tất trước đó', data: item });
    item.status = 'completed'; item.checkOutAt = new Date(); item.checkedOutBy = req.user._id; item.checkedOutByName = actorName(req.user); await item.save();
    return res.json({ success: true, message: 'Đã ghi nhận xe giao hàng rời trường', data: item });
  } catch (error) { return sendError(res, error, 'Không thể hoàn tất giao hàng'); }
};

const getEmergencyMode = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req);
    return res.json({ success: true, data: await GuardEmergencyMode.findOne({ status: 'active', ...tenantFilter }).sort({ activatedAt: -1 }).lean() });
  }
  catch (error) { return sendError(res, error, 'Không thể tải trạng thái khẩn cấp'); }
};

const activateEmergencyMode = async (req, res) => {
  try {
    const { level, title, instructions } = req.body || {};
    if (!['security', 'fire', 'medical', 'evacuation', 'lockdown'].includes(level) || !clean(title, 161) || !clean(instructions, 2001)) throw fail('Vui lòng chọn loại, tiêu đề và hướng dẫn khẩn cấp');
    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;
    if (await GuardEmergencyMode.exists({ status: 'active', ...tenantFilter })) throw fail('Đang có một chế độ khẩn cấp hoạt động', 409);
    const item = await GuardEmergencyMode.create({ ...(tenantId ? { tenantId } : {}), level, title: clean(title, 160), instructions: clean(instructions, 2000), activatedBy: req.user._id, activatedByName: actorName(req.user) });
    const recipients = await User.find({ status: 'active', role: { $in: ['admin', 'principal', 'teacher', 'guard', 'hr'] }, ...tenantFilter }).select('_id').lean();
    if (recipients.length) await Notification.insertMany(recipients.filter((user) => String(user._id) !== String(req.user._id)).map((user) => ({ ...(tenantId ? { tenantId } : {}), recipientId: user._id, title: `KHẨN CẤP: ${item.title}`, message: item.instructions, type: 'warning', link: '/guard', createdBy: req.user._id, metadata: { emergencyModeId: item._id, priority: 'high' } })));
    return res.status(201).json({ success: true, message: 'Đã kích hoạt chế độ khẩn cấp và gửi cảnh báo', data: item });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ success: false, message: 'Đang có một chế độ khẩn cấp hoạt động' });
    return sendError(res, error, 'Không thể kích hoạt chế độ khẩn cấp');
  }
};

/**
 * Giải tỏa / kết thúc Chế độ Khẩn cấp Toàn trường (BV-07).
 * Cho phép Bảo vệ trực cổng (`guard`), Hiệu trưởng (`principal`), Quản trị trường (`admin`) và Tổng phụ trách.
 * Bắt buộc nhập lý do / biên bản xác nhận an toàn tối thiểu 5 ký tự và ghi nhận đầy đủ vào AuditLog.
 *
 * @param {import('express').Request} req - HTTP request chứa thông tin người dùng xác thực và tenantId.
 * @param {import('express').Response} res - HTTP response.
 */
const resolveEmergencyMode = async (req, res) => {
  try {
    const canResolve =
      ['guard', 'admin', 'principal', 'general_supervisor'].includes(req.user?.role) ||
      (await hasSchoolWideReadAccessAsync(req.user, req));
    if (!canResolve) {
      throw fail('Chỉ Bảo vệ trực cổng, Hiệu trưởng, Quản trị trường hoặc Tổng phụ trách được giải tỏa chế độ khẩn cấp', 403);
    }
    if (!isValidObjectId(req.params.id)) throw fail('ID tình huống khẩn cấp không hợp lệ');

    // NOTE: Tương thích ngược các tên trường client có thể gửi (resolutionNote, reason, note)
    const rawReason = req.body?.resolutionNote ?? req.body?.reason ?? req.body?.note ?? '';
    const note = clean(rawReason, 1000);
    if (!note || note.length < 5) {
      throw fail('Vui lòng nhập lý do / biên bản xác nhận an toàn tối thiểu 5 ký tự trước khi giải tỏa chế độ khẩn cấp', 422);
    }

    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId || null;
    const resolvedAt = new Date();
    const resolvedByName = actorName(req.user);

    const item = await GuardEmergencyMode.findOneAndUpdate(
      { _id: req.params.id, status: 'active', ...tenantFilter },
      {
        $set: {
          status: 'resolved',
          resolvedAt,
          resolvedBy: req.user._id,
          resolvedByName,
          resolutionNote: note
        }
      },
      { returnDocument: 'after' }
    );
    if (!item) throw fail('Tình huống không còn hoạt động', 409);

    // Ghi nhận AuditLog đầy đủ: người giải tỏa, vai trò, thời điểm, lý do xác nhận an toàn
    const effectiveTenantId = tenantId || item.tenantId || null;
    await AuditLog.create({
      ...(effectiveTenantId ? { tenantId: effectiveTenantId } : {}),
      actorId: req.user._id,
      actorUsername: String(req.user?.username || req.user?._id),
      actorName: resolvedByName,
      actorRole: String(req.user?.role || ''),
      action: 'SCHOOL_SYSTEM_SETTINGS_UPDATED',
      targetType: 'GuardEmergencyMode',
      targetId: item._id,
      before: {
        status: 'active',
        level: item.level,
        title: item.title,
        activatedAt: item.activatedAt,
        activatedByName: item.activatedByName
      },
      after: {
        event: 'EMERGENCY_MODE_RESOLVED',
        status: 'resolved',
        resolvedAt,
        resolvedBy: req.user._id,
        resolvedByName,
        resolvedByRole: String(req.user?.role || ''),
        resolutionNote: note
      },
      reason: note,
      occurredAt: resolvedAt
    });

    // Thông báo cho Ban Giám hiệu khi Bảo vệ trực cổng thực hiện giải tỏa báo động
    if (req.user?.role === 'guard') {
      await notifyManagers(
        `Đã giải tỏa khẩn cấp: ${item.title}`,
        `${resolvedByName} (Bảo vệ) đã xác nhận an toàn và giải tỏa báo động. Lý do: ${note}`,
        req.user._id,
        { emergencyModeId: item._id, action: 'resolved' },
        null,
        tenantFilter,
        effectiveTenantId
      ).catch(() => {});
    }

    return res.json({
      success: true,
      message: 'Đã giải tỏa chế độ khẩn cấp toàn trường an toàn',
      data: item
    });
  } catch (error) {
    return sendError(res, error, 'Không thể kết thúc chế độ khẩn cấp');
  }
};

const getGuardReport = async (req, res) => {
  try {
    const endDate = req.query.endDate || today();
    const startDate = req.query.startDate || endDate;
    if (!isValidWorkDate(startDate) || !isValidWorkDate(endDate) || startDate > endDate) throw fail('Khoảng ngày báo cáo không hợp lệ');
    const days = Math.floor((new Date(`${endDate}T00:00:00Z`) - new Date(`${startDate}T00:00:00Z`)) / 86400000) + 1;
    if (days > 92) throw fail('Báo cáo tối đa 92 ngày');
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const targetCampus = resolveEffectiveReadCampus(req);
    const campusCond = buildCampusMongoCondition(targetCampus);
    const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
    const classScopeFilter = scopedClassIds !== null ? { classroomId: { $in: scopedClassIds } } : {};
    const [gate, pickups, visitors, deliveries, incidents, handovers] = await Promise.all([
      StudentGateEvent.find({ ...tenantFilter, gateDate: { $gte: startDate, $lte: endDate }, ...classScopeFilter }).select('gateDate direction').lean(),
      PickupRecord.find({ ...tenantFilter, pickupDate: { $gte: startDate, $lte: endDate }, ...classScopeFilter }).select('pickupDate status authorizationMethod').lean(),
      SchoolVisitor.find(mergeFilterWithCampus({ ...tenantFilter, visitDate: { $gte: startDate, $lte: endDate } }, campusCond)).select('visitDate status').lean(),
      SupplierDelivery.find(mergeFilterWithCampus({ ...tenantFilter, deliveryDate: { $gte: startDate, $lte: endDate } }, campusCond)).select('deliveryDate status').lean(),
      SecurityIncident.find(mergeFilterWithCampus({ ...tenantFilter, incidentDate: { $gte: startDate, $lte: endDate } }, campusCond)).select('incidentDate severity status').lean(),
      GuardShiftHandover.find(mergeFilterWithCampus({ ...tenantFilter, handoverDate: { $gte: startDate, $lte: endDate } }, campusCond)).select('handoverDate status').lean()
    ]);
    const daily = new Map();
    const row = (date) => { if (!daily.has(date)) daily.set(date, { date, arrivals: 0, departures: 0, pickups: 0, visitors: 0, deliveries: 0, incidents: 0, handovers: 0 }); return daily.get(date); };
    gate.forEach((item) => { row(item.gateDate)[item.direction === 'arrival' ? 'arrivals' : 'departures'] += 1; });
    pickups.filter((item) => item.status === 'confirmed').forEach((item) => { row(item.pickupDate).pickups += 1; });
    visitors.forEach((item) => { row(item.visitDate).visitors += 1; }); deliveries.forEach((item) => { row(item.deliveryDate).deliveries += 1; }); incidents.forEach((item) => { row(item.incidentDate).incidents += 1; }); handovers.forEach((item) => { row(item.handoverDate).handovers += 1; });
    const totals = { arrivals: gate.filter((i) => i.direction === 'arrival').length, departures: gate.filter((i) => i.direction === 'departure').length, pickups: pickups.filter((i) => i.status === 'confirmed').length, otpPickups: pickups.filter((i) => i.authorizationMethod === 'otp').length, visitors: visitors.length, deliveries: deliveries.length, incidents: incidents.length, emergencyIncidents: incidents.filter((i) => i.severity === 'emergency').length, handovers: handovers.length };
    return res.json({ success: true, data: { startDate, endDate, totals, daily: [...daily.values()].sort((a, b) => b.date.localeCompare(a.date)) } });
  } catch (error) { return sendError(res, error, 'Không thể lập báo cáo cổng trường'); }
};

module.exports = { getDashboard, searchStudents, listGateEvents, recordGateEvent, listVisitors, createVisitor, checkoutVisitor, listIncidents, createIncident, updateIncident, acknowledgeIncident, addManagementInstruction, listHandovers, listReceivers, createHandover, acceptHandover, resolveQrCode, requestPickupOtp, verifyPickupOtp, listSupplierDeliveries, listExpectedDeliveries, createSupplierDelivery, checkoutSupplierDelivery, getEmergencyMode, activateEmergencyMode, resolveEmergencyMode, getGuardReport };
