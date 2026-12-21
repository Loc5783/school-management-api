const mongoose = require('mongoose');
const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const Tenant = require('../models/zone1_system/Tenant');
const User = require('../models/zone1_system/User');
const { resolveValidTenantCampus } = require('../constants/preschoolEnums');
const {
  applyClassroomListScope,
  canAccessClassroom,
  getTeacherClassroomIds,
  hasSchoolWideReadAccess
} = require('../services/schoolDataAccessService');
const { buildTenantFilter } = require('../services/tenantFilterService');
const Employee = require('../models/zone2_hr/Employee');
const StaffHandover = require('../models/zone2_hr/StaffHandover');
const Asset = require('../models/zone6_procurement/Asset');
const credentialService = require('../services/credentialService');
const { summarizeClassroomStaffAssignment } = require('../utils/auditNaturalLanguage');
const { runSafeTransaction } = require('../utils/safeTransaction');
const { cascadeClassroomRename, cleanupOnClassroomArchive } = require('../services/schoolEntityCascadeService');
const {
  getReqCampusContext,
  resolveEffectiveReadCampus,
  buildCampusMongoCondition,
  mergeFilterWithCampus,
  assertCampusWriteAccess,
  assertCampusResourceQuota,
  recordMatchesCampus
} = require('../services/campusScopeService');

/**
 * Đảm bảo `req.tenant` đã được nạp đầy đủ danh sách `campuses` trong các luồng gọi trực tiếp không qua `schoolAuthMiddleware`.
 */
const ensureReqTenantLoaded = async (req, tenantId) => {
  if (!req.tenant && tenantId && mongoose.isValidObjectId(tenantId)) {
    const tenantDoc = await Tenant.findById(tenantId).select('name campuses quotas').lean();
    if (tenantDoc) {
      req.tenant = tenantDoc;
      req.campusContext = null;
    }
  }
};

const editableFields = ['name', 'fullName', 'campus', 'campusCode', 'subject', 'ageGroup', 'maxSize', 'schoolYear'];
const VALID_AGE_GROUPS = ['6-12m', '1-2', '2-3', '3-4', '4-5', '5-6'];
const DEFAULT_CAMPUS = 'Cơ sở chính';
const activeStudentStatuses = ['enrolled', 'temporarily_absent', 'pending_admission'];
const homeroomIndexPromises = new Map();
const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const error = (message, statusCode) => Object.assign(new Error(message), { statusCode });
const isId = (value) => mongoose.isValidObjectId(value);
const pick = (body = {}) => Object.fromEntries(editableFields.filter((key) => Object.hasOwn(body, key)).map((key) => [key, body[key]]));
const validate = (data) => {
  const cleanName = String(data.name || '').trim();
  if (!cleanName || cleanName.length > 80) throw error('Tên lớp học là bắt buộc và tối đa 80 ký tự', 422);
  if (cleanName.includes('"')) throw error('Tên lớp học không được chứa dấu ngoặc kép (")', 422);
  if (data.fullName != null && String(data.fullName).trim().length > 160) throw error('Tên đầy đủ của lớp tối đa 160 ký tự', 422);
  if (!VALID_AGE_GROUPS.includes(data.ageGroup)) throw error('Độ tuổi lớp không hợp lệ', 422);
  if (!Number.isInteger(Number(data.maxSize)) || Number(data.maxSize) < 1 || Number(data.maxSize) > 60) throw error('Sĩ số tối đa phải từ 1 đến 60', 422);
  const yearMatch = String(data.schoolYear || '').trim().match(/^(\d{4})-(\d{4})$/);
  if (!yearMatch || Number(yearMatch[2]) !== Number(yearMatch[1]) + 1) {
    throw error('Năm học phải theo dạng YYYY-YYYY liên tiếp (ví dụ: 2026-2027)', 422);
  }
  if (String(data.subject || '').trim().length > 120) throw error('Môn học không được vượt quá 120 ký tự', 422);
  if (String(data.campus || '').trim().length > 120) throw error('Tên phân hiệu / cơ sở không được vượt quá 120 ký tự', 422);
};
/**
 * Thông báo trùng MÃ LỚP (trường `name` trên form là "Mã lớp", còn "Tên lớp" là `fullName` và được phép trùng).
 * @param {string} classCode
 * @param {string} campus
 * @param {string} schoolYear
 */
const buildDuplicateClassCodeMessage = (classCode, campus, schoolYear) =>
  `Mã lớp "${classCode}" đã tồn tại tại ${campus || DEFAULT_CAMPUS} trong năm học ${schoolYear}. Vui lòng nhập mã lớp khác (VD: ${classCode}-A, ${classCode}-B).`;

const respond = (res, err) => {
  if (err.name === 'ValidationError') {
    const firstMsg = Object.values(err.errors || {})[0]?.message;
    return res.status(422).json({ success: false, message: firstMsg || 'Dữ liệu lớp học không hợp lệ' });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ success: false, message: 'ID hoặc định dạng dữ liệu không hợp lệ' });
  }
  if (err.code === 11000) {
    // NOTE: Chỉ mục "Mã lớp" (field `name`) là duy nhất theo phân hiệu + năm học; "Tên lớp" (fullName) được phép trùng.
    if (err.keyPattern?.name) {
      return res.status(409).json({ success: false, field: 'name', message: 'Mã lớp này đã được dùng trong cùng phân hiệu và năm học. Vui lòng nhập mã lớp khác.' });
    }
    return res.status(409).json({ success: false, message: 'Thông tin lớp học hoặc phân công giáo viên bị trùng lặp' });
  }
  const status = err.statusCode || 500;
  return res.status(status).json({ success: false, message: status < 500 ? err.message : 'Lỗi máy chủ khi xử lý lớp học' });
};
const ensureHomeroomAssignmentIndex = (tenantId = null) => {
  const modeKey = tenantId ? 'saas' : 'legacy';
  if (!homeroomIndexPromises.has(modeKey)) {
    const promise = (tenantId
      ? Classroom.collection.createIndex(
        { tenantId: 1, schoolYear: 1, homeroomTeacherId: 1 },
        { name: 'tenantId_1_schoolYear_1_homeroomTeacherId_1_unique', unique: true, partialFilterExpression: { status: 'active', homeroomTeacherId: { $type: 'objectId' }, tenantId: { $type: 'objectId' } } }
      )
      : Classroom.collection.createIndex(
        { schoolYear: 1, homeroomTeacherId: 1 },
        { name: 'legacy_schoolYear_1_homeroomTeacherId_1_unique', unique: true, partialFilterExpression: { status: 'active', homeroomTeacherId: { $type: 'objectId' }, tenantId: null } }
      )
    ).catch((idxErr) => {
      homeroomIndexPromises.delete(modeKey);
      throw idxErr;
    });
    homeroomIndexPromises.set(modeKey, promise);
  }
  return homeroomIndexPromises.get(modeKey);
};

const createClassroom = async (req, res) => {
  try {
    const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
    const data = pick(body);
    data.name = String(data.name || '').replace(/\s+/g, ' ').trim();
    if (data.fullName != null) data.fullName = String(data.fullName).replace(/\s+/g, ' ').trim();
    data.subject = String(data.subject || '').trim();
    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;
    await ensureReqTenantLoaded(req, tenantId);

    // Bước 1: Kiểm tra quyền ghi vào phân hiệu mục tiêu và chuẩn hóa cặp campus + campusCode
    const rawRequestedCampus = Object.hasOwn(body, 'campusCode') && String(body.campusCode || '').trim()
      ? body.campusCode
      : body.campus;
    const validCampus = assertCampusWriteAccess(req, rawRequestedCampus);
    data.campus = validCampus.name;
    data.campusCode = validCampus.code;
    validate(data);

    // Bước 2: Kiểm tra hạn mức số lớp tối đa (`maxClassrooms`) của riêng phân hiệu này
    await assertCampusResourceQuota({
      tenant: req.tenant,
      tenantFilter,
      campusCodeOrName: validCampus.code,
      resource: 'classrooms',
      addCount: 1
    });

    // Bước 3: Kiểm tra trùng mã lớp trong cùng phân hiệu và năm học
    const duplicateCheckFilter = mergeFilterWithCampus(
      {
        name: { $regex: `^${escapeRegex(data.name)}$`, $options: 'i' },
        schoolYear: data.schoolYear,
        status: 'active',
        ...tenantFilter
      },
      buildCampusMongoCondition(validCampus.campus)
    );
    if (await Classroom.exists(duplicateCheckFilter)) {
      throw error(buildDuplicateClassCodeMessage(data.name, data.campus, data.schoolYear), 409);
    }
    const payload = { ...data, maxSize: Number(data.maxSize), statistics: { currentStudents: 0, male: 0, female: 0 } };
    if (tenantId) payload.tenantId = tenantId;
    const classroom = await Classroom.create(payload);
    res.status(201).json({ success: true, message: 'Tạo lớp học thành công', data: classroom });
  } catch (err) { logUnexpectedControllerError(err); respond(res, err); }
};

const getAllClassrooms = async (req, res) => {
  try {
    if (req.query.schoolYear !== undefined && typeof req.query.schoolYear !== 'string') {
      throw error('Tham số năm học không hợp lệ', 400);
    }
    if (req.query.campus !== undefined && typeof req.query.campus !== 'string') {
      throw error('Tham số phân hiệu không hợp lệ', 400);
    }
    if (req.query.campusCode !== undefined && typeof req.query.campusCode !== 'string') {
      throw error('Tham số mã phân hiệu không hợp lệ', 400);
    }
    const filter = req.query.includeArchived === 'true' ? {} : { status: 'active' };
    if (typeof req.query.schoolYear === 'string' && req.query.schoolYear.trim()) {
      filter.schoolYear = req.query.schoolYear.trim();
    }
    if (
      !hasSchoolWideReadAccess(req.user) &&
      req.user?.role !== 'teacher' &&
      req.user?.role !== 'hr' &&
      req.user?.role !== 'accountant'
    ) {
      throw error('Bạn không có quyền xem danh sách lớp học', 403);
    }
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const baseScopedFilter = req.user?.role === 'accountant'
      ? { ...filter, ...buildTenantFilter(req, { failClosed: true }) }
      : await applyClassroomListScope(req.user, filter, req);

    // Cách ly dữ liệu Đa Phân hiệu: tự động khóa phân hiệu con hoặc lọc theo ?campus=... cho Cơ sở chính
    const targetCampus = resolveEffectiveReadCampus(req);
    const scopedFilter = targetCampus
      ? mergeFilterWithCampus(baseScopedFilter, buildCampusMongoCondition(targetCampus))
      : baseScopedFilter;

    const classrooms = await Classroom.find(scopedFilter).sort({ status: 1, schoolYear: -1, campus: 1, name: 1 }).lean();
    res.json({ success: true, message: 'Lấy danh sách lớp học thành công', data: classrooms });
  } catch (err) { logUnexpectedControllerError(err); respond(res, err); }
};

const getClassroomById = async (req, res) => {
  try {
    if (!isId(req.params.id)) throw error('ID lớp học không hợp lệ', 400);
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const classroom = await Classroom.findOne({ _id: req.params.id, ...tenantFilter });
    if (!classroom) throw error('Không tìm thấy lớp học', 404);
    if (getReqCampusContext(req).isBranchLocked) {
      assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);
    }
    if (req.user?.role === 'teacher' && !await canAccessClassroom(req.user, classroom._id, req)) {
      throw error('Bạn không có quyền xem lớp học này', 403);
    }
    if (
      req.user?.role !== 'teacher' &&
      req.user?.role !== 'hr' &&
      req.user?.role !== 'accountant' &&
      !hasSchoolWideReadAccess(req.user)
    ) {
      throw error('Bạn không có quyền xem lớp học', 403);
    }
    res.json({ success: true, message: 'Lấy chi tiết lớp học thành công', data: classroom });
  } catch (err) { logUnexpectedControllerError(err); respond(res, err); }
};

const updateClassroom = async (req, res) => {
  try {
    if (!isId(req.params.id)) throw error('ID lớp học không hợp lệ', 400);
    const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? req.body : {};
    const tenantFilter = buildTenantFilter(req);
    const current = await Classroom.findOne({ _id: req.params.id, ...tenantFilter }); if (!current) throw error('Không tìm thấy lớp học', 404);
    if (current.status === 'archived') throw error('Không thể chỉnh sửa lớp học đã lưu trữ', 409);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId || current.tenantId);

    // Bước 1: Kiểm tra quyền thao tác trên phân hiệu hiện tại của lớp
    const currentValidCampus = assertCampusWriteAccess(req, current.campusCode || current.campus);

    // Bước 2: Nếu cập nhật phân hiệu của lớp, kiểm tra quyền ghi sang phân hiệu đích và hạn mức lớp/học sinh
    const hasCampusChangeInput = Object.hasOwn(body, 'campus') || Object.hasOwn(body, 'campusCode');
    const requestedTargetCampus = hasCampusChangeInput
      ? (Object.hasOwn(body, 'campusCode') && String(body.campusCode || '').trim() ? body.campusCode : body.campus)
      : (currentValidCampus.code || currentValidCampus.name);
    const validCampus = assertCampusWriteAccess(req, requestedTargetCampus);
    const isMovingToAnotherCampus = !recordMatchesCampus(validCampus.campus, current.campus, current.campusCode);

    if (isMovingToAnotherCampus && !getReqCampusContext(req).canTransferAcrossCampuses) {
      throw error('Chỉ Lãnh đạo / Nhân sự cấp Cơ sở chính mới có quyền chuyển lớp sang phân hiệu khác', 403);
    }

    const resolvedCampus = validCampus.name;
    const resolvedCampusCode = validCampus.code;
    const data = {
      ...pick(body),
      name: Object.hasOwn(body, 'name') ? String(body.name || '').trim() : current.name,
      campus: resolvedCampus,
      campusCode: resolvedCampusCode,
      subject: Object.hasOwn(body, 'subject') ? String(body.subject || '').trim() : current.subject || '',
      ageGroup: body.ageGroup || current.ageGroup,
      maxSize: Object.hasOwn(body, 'maxSize') ? Number(body.maxSize) : current.maxSize,
      schoolYear: body.schoolYear || current.schoolYear
    };
    validate(data);
    const currentHeadcount = Number(current.statistics?.currentStudents || 0);
    if (Number(data.maxSize) < currentHeadcount) {
      throw error(`Sĩ số tối đa (${data.maxSize}) không được nhỏ hơn số học sinh đang theo học trong lớp (${currentHeadcount})`, 422);
    }

    if (isMovingToAnotherCampus) {
      await assertCampusResourceQuota({
        tenant: req.tenant,
        tenantFilter,
        campusCodeOrName: validCampus.code,
        resource: 'classrooms',
        addCount: 1
      });
      if (currentHeadcount > 0) {
        await assertCampusResourceQuota({
          tenant: req.tenant,
          tenantFilter,
          campusCodeOrName: validCampus.code,
          resource: 'students',
          addCount: currentHeadcount
        });
      }
    }

    const duplicateCheckFilter = mergeFilterWithCampus(
      {
        _id: { $ne: current._id },
        name: { $regex: `^${escapeRegex(data.name)}$`, $options: 'i' },
        schoolYear: data.schoolYear,
        status: 'active',
        ...tenantFilter
      },
      buildCampusMongoCondition(validCampus.campus)
    );
    if (await Classroom.exists(duplicateCheckFilter)) {
      throw error(buildDuplicateClassCodeMessage(data.name, resolvedCampus, data.schoolYear), 409);
    }
    const classroom = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const updated = await Classroom.findOneAndUpdate(
        { _id: current._id, ...tenantFilter },
        { $set: data },
        { returnDocument: 'after', runValidators: true, ...(sessionOpt || {}) }
      );
      if (!updated) throw error('Không tìm thấy lớp học', 404);
      if (current.name !== data.name) {
        await cascadeClassroomRename({
          classroomId: current._id,
          newClassName: data.name,
          tenantFilter,
          session
        });
      }
      return updated;
    });
    res.json({ success: true, message: 'Cập nhật lớp học thành công', data: classroom });
  } catch (err) { logUnexpectedControllerError(err); respond(res, err); }
};

// Kept separate from the general classroom update so a client cannot silently
// assign arbitrary accounts by posting a `teachers` array.
const assignHomeroomTeacher = async (req, res) => {
  try {
    await ensureHomeroomAssignmentIndex(req.tenantId || req.user?.tenantId);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    if (!isId(req.params.id)) throw error('ID lớp học không hợp lệ', 400);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const campusCtx = getReqCampusContext(req);

    const savedClassroom = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      // 1. Re-verify actor in transaction: must be active, within tenant, and be admin/principal/hr or Tổng phụ trách (head_teacher/youth_leader)
      const currentActor = await User.findOne({
        _id: req.user._id,
        status: 'active',
        ...tenantFilter
      }).session(session);
      let actorHasClassroomPerm = Boolean(currentActor && ['admin', 'principal', 'hr'].includes(currentActor.role));
      if (!actorHasClassroomPerm && currentActor && currentActor.role === 'teacher') {
        const directPos = String(currentActor.employeeInfo?.position || '').trim().toLowerCase();
        if (['head_teacher', 'youth_leader', 'general_supervisor'].includes(directPos)) {
          actorHasClassroomPerm = true;
        } else {
          const actorEmp = await Employee.findOne({
            userId: currentActor._id,
            status: 'active',
            ...tenantFilter
          }).select('position').session(session).lean();
          const empPos = String(actorEmp?.position || '').trim().toLowerCase();
          if (['head_teacher', 'youth_leader', 'general_supervisor'].includes(empPos)) {
            actorHasClassroomPerm = true;
          }
        }
      }
      if (!currentActor || !actorHasClassroomPerm) {
        throw error('Tài khoản thực hiện thao tác không còn quyền quản lý lớp học hoặc đã bị khóa/hạ quyền', 403);
      }

      const classroom = await Classroom.findOne({ _id: req.params.id, ...tenantFilter }).session(session);
      if (!classroom) throw error('Không tìm thấy lớp học', 404);
      if (classroom.status !== 'active') throw error('Không thể phân công giáo viên cho lớp đã lưu trữ', 409);
      const validClassCampus = assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);

      const before = classroom.toObject();
      const teacherId = req.body?.teacherId !== undefined ? req.body.teacherId : req.body?.homeroomTeacherId;
      if (teacherId !== null && teacherId !== undefined && teacherId !== '') {
        if (!isId(teacherId)) throw error('ID giáo viên không hợp lệ', 400);

        // 2. Hỗ trợ phân công cả Giáo viên đã có tài khoản User LẪN Hồ sơ Giáo viên chưa tạo tài khoản Web (userId: null)
        let teacher = await User.findOneAndUpdate(
          { _id: teacherId, role: 'teacher', status: 'active', ...tenantFilter },
          { $inc: { assignmentVersion: 1 } },
          { ...(session ? { session } : {}), returnDocument: 'after' }
        ).select('profile.fullName username role employeeInfo.position');

        let employee = null;
        let canonicalTeacherId = null;
        let canonicalTeacherName = '';

        if (teacher) {
          // 3. Re-verify linked Employee inside session with tenant scope
          const unscopedEmp = await Employee.findOne({ userId: teacher._id }).select('_id tenantId status').session(session);
          if (unscopedEmp) {
            const isSaaS = Boolean(req.tenantId);
            const sameTenant = isSaaS
              ? Boolean(unscopedEmp.tenantId && String(unscopedEmp.tenantId) === String(req.tenantId))
              : (unscopedEmp.tenantId === null || unscopedEmp.tenantId === undefined);
            if (!sameTenant) {
              throw error('Phát hiện liên kết hồ sơ nhân sự ngoại lai không hợp lệ', 409);
            }
          }
          employee = await Employee.findOne({ userId: teacher._id, ...tenantFilter }).session(session);
          if (employee && employee.status !== 'active') {
            throw error('Chỉ phân công giáo viên đang làm việc (active) và có tài khoản hợp lệ', 422);
          }
          if (isExcludedFromClassroomAssignment(teacher, employee)) {
            throw error('Ban Giám hiệu, Tổng phụ trách và Quản trị trường không trực tiếp chủ nhiệm lớp', 422);
          }
          canonicalTeacherId = teacher._id;
          canonicalTeacherName = teacher.profile?.fullName || employee?.fullName || teacher.username;
        } else {
          const directEmp = await Employee.findOne({ _id: teacherId, ...tenantFilter }).session(session);
          if (!directEmp || directEmp.status !== 'active') {
            throw error('Chỉ có thể chọn tài khoản giáo viên đang hoạt động hoặc hồ sơ giáo viên hợp lệ', 422);
          }
          if (isExcludedFromClassroomAssignment(null, directEmp)) {
            throw error('Ban Giám hiệu, Tổng phụ trách và Quản trị trường không trực tiếp chủ nhiệm lớp', 422);
          }
          if (directEmp.userId) {
            const linkedTeacherUser = await User.findOneAndUpdate(
              { _id: directEmp.userId, role: 'teacher', status: 'active', ...tenantFilter },
              { $inc: { assignmentVersion: 1 } },
              { ...(session ? { session } : {}), returnDocument: 'after' }
            ).select('profile.fullName username role employeeInfo.position');
            if (!linkedTeacherUser) {
              throw error('Tài khoản liên kết của nhân sự này không phải giáo viên đang hoạt động', 422);
            }
            if (isExcludedFromClassroomAssignment(linkedTeacherUser, directEmp)) {
              throw error('Ban Giám hiệu, Tổng phụ trách và Quản trị trường không trực tiếp chủ nhiệm lớp', 422);
            }
            employee = directEmp;
            canonicalTeacherId = linkedTeacherUser._id;
            canonicalTeacherName = linkedTeacherUser.profile?.fullName || directEmp.fullName || linkedTeacherUser.username;
          } else {
            const isTeachingProfile =
              directEmp.payrollRole === 'teacher' ||
              ['teacher', 'assistant_teacher'].includes(directEmp.position);
            if (!isTeachingProfile) {
              throw error('Chỉ có thể phân công nhân sự thuộc nhóm Giáo viên / Bảo mẫu đứng lớp', 422);
            }
            employee = directEmp;
            canonicalTeacherId = directEmp._id;
            canonicalTeacherName = directEmp.fullName;
          }
        }

        // 4. Business guards consistent with assignClassroomStaff + ràng buộc cùng phân hiệu khi tài khoản bị khóa phân hiệu
        if (
          campusCtx.isBranchLocked &&
          !recordMatchesCampus(
            validClassCampus.campus,
            employee?.campus || teacher?.employeeInfo?.campus,
            employee?.campusCode || teacher?.employeeInfo?.campusCode
          )
        ) {
          throw error(`Không thể phân công giáo viên thuộc phân hiệu khác vào lớp thuộc "${validClassCampus.name}"`, 403);
        }
        const hasResignationHandover = employee?._id
          ? await StaffHandover.exists({
              employeeId: employee._id,
              kind: 'resignation',
              status: 'scheduled',
              ...tenantFilter
            }).session(session)
          : false;
        if (hasResignationHandover) {
          throw error('Giáo viên đã hẹn nghỉ việc. Không thể phân công chủ nhiệm.', 409);
        }

        // NOTE: Mỗi giáo viên chỉ được làm GV Chủ nhiệm chính (homeroom) tối đa 1 lớp đang hoạt động/năm học;
        // giáo viên đang làm phụ lớp (support) ở lớp khác vẫn được phép bổ nhiệm làm chủ nhiệm lớp mới.
        const candidateMatchIds = [canonicalTeacherId, employee?._id].filter(Boolean);
        const alreadyAssignedOtherClass = await Classroom.findOne({
          _id: { $ne: classroom._id },
          schoolYear: classroom.schoolYear,
          status: 'active',
          $or: [
            { homeroomTeacherId: { $in: candidateMatchIds } },
            { teachers: { $elemMatch: { teacherId: { $in: candidateMatchIds }, role: 'homeroom' } } }
          ],
          ...tenantFilter
        }).session(session).select('name');
        if (alreadyAssignedOtherClass) {
          throw error(`Giáo viên này đang là chủ nhiệm lớp ${alreadyAssignedOtherClass.name} trong năm học ${classroom.schoolYear}`, 409);
        }

        classroom.teachers = (classroom.teachers || []).filter((assignment) =>
          assignment.role !== 'homeroom'
          && String(assignment.teacherId) !== String(canonicalTeacherId)
          && (!employee?._id || String(assignment.teacherId) !== String(employee._id))
        );
        classroom.teachers.push({
          teacherId: canonicalTeacherId,
          teacherName: canonicalTeacherName,
          role: 'homeroom',
          assignedAt: new Date()
        });
        classroom.homeroomTeacherId = canonicalTeacherId;

        // Khi cấp Toàn trường bổ nhiệm GVCN vào lớp thuộc một phân hiệu cụ thể, đồng bộ luôn phân hiệu của GVCN theo lớp chủ nhiệm
        if (!campusCtx.isBranchLocked && validClassCampus?.code) {
          await User.updateOne(
            { _id: canonicalTeacherId, ...tenantFilter },
            {
              $set: {
                campus: validClassCampus.name,
                campusCode: validClassCampus.code,
                'employeeInfo.campus': validClassCampus.name,
                'employeeInfo.campusCode': validClassCampus.code
              }
            },
            sessionOpt
          );
          if (employee?._id) {
            await Employee.updateOne(
              { _id: employee._id, ...tenantFilter },
              { $set: { campus: validClassCampus.name, campusCode: validClassCampus.code } },
              sessionOpt
            );
          }
        }
      } else {
        classroom.teachers = (classroom.teachers || []).filter((assignment) => assignment.role !== 'homeroom');
        classroom.homeroomTeacherId = null;
      }

      // Hỗ trợ phân công đồng thời Giáo viên phụ lớp / Bảo mẫu ngay tại màn Quản lý Lớp học (nếu gửi kèm supportTeacherIds)
      if (Array.isArray(req.body?.supportTeacherIds)) {
        const cleanSupportIds = [...new Set(
          req.body.supportTeacherIds
            .map((sid) => String(sid || '').trim())
            .filter((sid) => sid && sid !== String(classroom.homeroomTeacherId || ''))
        )];

        if (cleanSupportIds.some((sid) => !isId(sid))) {
          throw error('ID giáo viên phụ lớp không hợp lệ', 400);
        }

        const resolvedSupportMap = new Map();
        if (cleanSupportIds.length > 0) {
          const [supportUsers, supportEmployeesByUser, supportEmployeesById] = await Promise.all([
            User.find({
              _id: { $in: cleanSupportIds },
              role: 'teacher',
              status: 'active',
              ...tenantFilter
            })
              .select('_id profile.fullName username role employeeInfo.position employeeInfo.campus employeeInfo.campusCode')
              .session(session)
              .lean(),
            Employee.find({
              userId: { $in: cleanSupportIds },
              ...tenantFilter
            })
              .select('_id userId fullName position payrollRole campus campusCode status')
              .session(session)
              .lean(),
            Employee.find({
              _id: { $in: cleanSupportIds },
              status: 'active',
              ...tenantFilter
            })
              .select('_id userId fullName position payrollRole campus campusCode')
              .session(session)
              .lean()
          ]);

          const userById = new Map(supportUsers.map((u) => [String(u._id), u]));
          const empByUserId = new Map(supportEmployeesByUser.map((e) => [String(e.userId), e]));
          const empById = new Map(supportEmployeesById.map((e) => [String(e._id), e]));
          const involvedEmpIds = [];

          for (const sid of cleanSupportIds) {
            if (userById.has(sid)) {
              const u = userById.get(sid);
              const e = empByUserId.get(sid) || null;
              if (e && e.status !== 'active') {
                throw error('Giáo viên phụ lớp phải có hồ sơ nhân sự đang làm việc (active)', 422);
              }
              if (isExcludedFromClassroomAssignment(u, e)) {
                throw error('Ban Giám hiệu, Tổng phụ trách và Quản trị trường không trực tiếp phụ trách đứng lớp', 422);
              }
              if (
                campusCtx.isBranchLocked &&
                !recordMatchesCampus(validClassCampus.campus, e?.campus || u.employeeInfo?.campus, e?.campusCode || u.employeeInfo?.campusCode)
              ) {
                throw error(`Không thể phân công giáo viên phụ lớp thuộc phân hiệu khác vào lớp thuộc "${validClassCampus.name}"`, 403);
              }
              if (e?._id) involvedEmpIds.push(e._id);
              resolvedSupportMap.set(String(u._id), {
                teacherId: u._id,
                teacherName: u.profile?.fullName || e?.fullName || u.username
              });
            } else if (empById.has(sid)) {
              const e = empById.get(sid);
              if (isExcludedFromClassroomAssignment(null, e)) {
                throw error('Ban Giám hiệu, Tổng phụ trách và Quản trị trường không trực tiếp phụ trách đứng lớp', 422);
              }
              if (campusCtx.isBranchLocked && !recordMatchesCampus(validClassCampus.campus, e.campus, e.campusCode)) {
                throw error(`Không thể phân công giáo viên phụ lớp thuộc phân hiệu khác vào lớp thuộc "${validClassCampus.name}"`, 403);
              }
              if (e.userId) {
                const linkedU = await User.findOne({ _id: e.userId, role: 'teacher', status: 'active', ...tenantFilter })
                  .select('_id profile.fullName username role employeeInfo.position')
                  .session(session)
                  .lean();
                if (!linkedU) throw error('Tài khoản của giáo viên phụ lớp không hoạt động hợp lệ', 422);
                if (isExcludedFromClassroomAssignment(linkedU, e)) {
                  throw error('Ban Giám hiệu, Tổng phụ trách và Quản trị trường không trực tiếp phụ trách đứng lớp', 422);
                }
                involvedEmpIds.push(e._id);
                resolvedSupportMap.set(String(linkedU._id), {
                  teacherId: linkedU._id,
                  teacherName: linkedU.profile?.fullName || e.fullName || linkedU.username
                });
              } else {
                const isTeaching = e.payrollRole === 'teacher' || ['teacher', 'assistant_teacher'].includes(e.position);
                if (!isTeaching) throw error('Chỉ có thể chọn nhân sự Giáo viên / Bảo mẫu làm phụ lớp', 422);
                involvedEmpIds.push(e._id);
                resolvedSupportMap.set(String(e._id), {
                  teacherId: e._id,
                  teacherName: e.fullName
                });
              }
            } else {
              throw error('Chỉ có thể chọn giáo viên phụ lớp đang hoạt động hợp lệ', 422);
            }
          }

          if (involvedEmpIds.length > 0) {
            const hasSupportResign = await StaffHandover.exists({
              employeeId: { $in: involvedEmpIds },
              kind: 'resignation',
              status: 'scheduled',
              ...tenantFilter
            }).session(session);
            if (hasSupportResign) {
              throw error('Không thể phân công giáo viên phụ lớp đã có lịch hẹn nghỉ việc', 409);
            }
          }
        }

        const resolvedSupportIds = [...resolvedSupportMap.keys()].filter(
          (tid) => tid !== String(classroom.homeroomTeacherId || '')
        );
        const preservedNonSupport = (classroom.teachers || []).filter(
          (entry) => entry.role !== 'support' && !resolvedSupportIds.includes(String(entry.teacherId))
        );
        const supportEntries = resolvedSupportIds.map((tid) => {
          const item = resolvedSupportMap.get(tid);
          return {
            teacherId: item.teacherId,
            teacherName: item.teacherName,
            role: 'support',
            assignedAt: new Date()
          };
        });
        classroom.teachers = [...preservedNonSupport, ...supportEntries];
      }

      await classroom.save(sessionOpt);

      // 5. Audit log inside the SAME transaction session (ghi rõ lớp nào, từ giáo viên nào sang giáo viên nào) [P3-7]
      const afterObj = classroom.toObject();
      const assignmentSummary = summarizeClassroomStaffAssignment(before, afterObj);
      await credentialService.audit(
        currentActor,
        'CLASSROOM_STAFF_ASSIGNED',
        'Classroom',
        classroom._id,
        before,
        afterObj,
        session,
        assignmentSummary
      );

      return classroom;
    });

    const supportCount = (savedClassroom.teachers || []).filter((t) => t.role === 'support').length;
    const hasHomeroom = Boolean(savedClassroom.homeroomTeacherId);
    const summaryMsg = hasHomeroom
      ? (supportCount > 0
          ? `Đã lưu phân công lớp ${savedClassroom.name}: 1 GV chủ nhiệm & ${supportCount} GV phụ lớp.`
          : `Đã phân công giáo viên chủ nhiệm cho lớp ${savedClassroom.name}.`)
      : (supportCount > 0
          ? `Đã lưu phân công ${supportCount} giáo viên phụ lớp cho lớp ${savedClassroom.name} (chưa gán GVCN).`
          : `Đã gỡ phân công giáo viên của lớp ${savedClassroom.name}.`);

    res.json({
      success: true,
      message: summaryMsg,
      data: savedClassroom
    });
  } catch (err) {
    if (err.name === 'InvalidTenantContextError' || err.statusCode === 403) {
      return res.status(err.statusCode || 403).json({ success: false, message: err.message });
    }
    if (err.code === 11000 && err.keyPattern?.homeroomTeacherId) return res.status(409).json({ success: false, message: 'Giáo viên này đã được phân công chủ nhiệm một lớp khác trong năm học này' });
    respond(res, err);
  }
};

const deleteClassroom = async (req, res) => {
  try {
    if (!isId(req.params.id)) throw error('ID lớp học không hợp lệ', 400);
    const tenantFilter = buildTenantFilter(req);
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const classroom = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const target = await Classroom.findOne({ _id: req.params.id, ...tenantFilter }).session(session || null);
      if (!target) throw error('Không tìm thấy lớp học', 404);
      assertCampusWriteAccess(req, target.campusCode || target.campus);
      if (await Student.exists({ classroomId: target._id, status: { $in: activeStudentStatuses }, ...tenantFilter }).session(session || null)) {
        throw error('Không thể lưu trữ lớp còn học sinh đang theo học, tạm nghỉ hoặc chờ tiếp nhận', 409);
      }
      if (
        await Asset.exists({
          ...tenantFilter,
          classroomId: target._id,
          status: { $in: ['active', 'maintenance'] }
        }).session(session || null)
      ) {
        throw error('Không thể lưu trữ lớp học đang còn tài sản/thiết bị đang sử dụng hoặc bảo trì. Vui lòng thu hồi hoặc điều chuyển tài sản trước khi đóng lớp.', 409);
      }
      const removedTeacherIds = [
        ...(target.homeroomTeacherId ? [target.homeroomTeacherId] : []),
        ...((target.teachers || []).map((t) => t?.teacherId).filter(Boolean))
      ];
      target.status = 'archived';
      target.homeroomTeacherId = null;
      target.teachers = [];
      await target.save(sessionOpt);
      await cleanupOnClassroomArchive({
        classroomId: target._id,
        removedTeacherIds,
        tenantFilter,
        session
      });
      return target;
    });
    res.json({ success: true, message: 'Đã lưu trữ lớp học', data: classroom });
  } catch (err) { logUnexpectedControllerError('Lưu trữ lớp học', err); respond(res, err); }
};

const EXCLUDED_CLASSROOM_TEACHER_POSITIONS = new Set([
  'principal',
  'vice_principal',
  'admin',
  'general_supervisor',
  'head_teacher',
  'youth_leader'
]);

const isExcludedFromClassroomAssignment = (userDoc, empDoc) => {
  const role = String(userDoc?.role || '').trim().toLowerCase();
  if (role === 'admin' || role === 'principal') return true;
  const userPos = String(userDoc?.employeeInfo?.position || '').trim().toLowerCase();
  const empPos = String(empDoc?.position || '').trim().toLowerCase();
  return EXCLUDED_CLASSROOM_TEACHER_POSITIONS.has(userPos) || EXCLUDED_CLASSROOM_TEACHER_POSITIONS.has(empPos);
};

/**
 * Lấy danh sách Giáo viên đang hoạt động trong trường để gán Giáo viên chủ nhiệm cho lớp học
 * ngay trong phân hệ cốt lõi `classrooms` (hoạt động độc lập ngay cả khi trường chưa mua Add-on `hr`).
 * NOTE: Tuyệt đối loại trừ Quản trị trường (`admin`) và Ban Giám hiệu (`principal`, `vice_principal`).
 */
const listTeacherCandidates = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    await ensureReqTenantLoaded(req, req.tenantId || req.user?.tenantId);
    const targetCampus = resolveEffectiveReadCampus(req);
    const employeeFilter = targetCampus
      ? mergeFilterWithCampus({ ...tenantFilter, status: 'active' }, buildCampusMongoCondition(targetCampus))
      : { ...tenantFilter, status: 'active' };

    const [teachers, allTenantEmployees, activeEmployees, activeClassrooms] = await Promise.all([
      User.find({ ...tenantFilter, role: 'teacher', status: 'active' })
        .select('_id username role status profile.fullName employeeInfo.position employeeInfo.campus employeeInfo.campusCode')
        .sort({ 'profile.fullName': 1, username: 1 })
        .lean(),
      Employee.find({ ...tenantFilter })
        .select('_id userId fullName employeeCode position payrollRole campus campusCode status')
        .lean(),
      Employee.find(employeeFilter)
        .select('_id userId fullName employeeCode position payrollRole campus campusCode status')
        .sort({ fullName: 1 })
        .lean(),
      Classroom.find({ ...tenantFilter, status: 'active' })
        .select('_id name fullName homeroomTeacherId teachers schoolYear campus campusCode')
        .lean()
    ]);

    const homeroomClassByTeacherId = new Map();
    const supportClassesByTeacherId = new Map();
    for (const c of activeClassrooms) {
      if (c.homeroomTeacherId) {
        homeroomClassByTeacherId.set(String(c.homeroomTeacherId), {
          _id: c._id,
          name: c.name,
          fullName: c.fullName,
          schoolYear: c.schoolYear,
          campus: c.campus || 'Cơ sở chính'
        });
      }
      for (const entry of c.teachers || []) {
        const tid = String(entry.teacherId || '');
        if (!tid) continue;
        if (entry.role === 'homeroom' && !homeroomClassByTeacherId.has(tid)) {
          homeroomClassByTeacherId.set(tid, {
            _id: c._id,
            name: c.name,
            fullName: c.fullName,
            schoolYear: c.schoolYear,
            campus: c.campus || 'Cơ sở chính'
          });
        } else if (entry.role === 'support') {
          if (!supportClassesByTeacherId.has(tid)) supportClassesByTeacherId.set(tid, []);
          supportClassesByTeacherId.get(tid).push({ _id: c._id, name: c.name, campus: c.campus || 'Cơ sở chính' });
        }
      }
    }

    const anyEmpByUserId = new Map(
      allTenantEmployees.filter((emp) => emp.userId).map((emp) => [String(emp.userId), emp])
    );
    const linkedCandidates = teachers
      .filter((t) => {
        const emp = anyEmpByUserId.get(String(t._id)) || null;
        if (emp && emp.status !== 'active') return false;
        if (isExcludedFromClassroomAssignment(t, emp)) return false;
        if (targetCampus) {
          const cName = emp?.campus || t.employeeInfo?.campus || 'Cơ sở chính';
          const cCode = emp?.campusCode || t.employeeInfo?.campusCode || '';
          if (!recordMatchesCampus(targetCampus, cName, cCode)) return false;
        }
        return true;
      })
      .map((t) => {
        const emp = anyEmpByUserId.get(String(t._id)) || null;
        return {
          _id: t._id,
          employeeId: emp?._id || null,
          hasAccount: true,
          username: t.username,
          role: t.role,
          status: t.status,
          profile: { fullName: t.profile?.fullName || emp?.fullName || t.username },
          employeeCode: emp?.employeeCode || '',
          position: emp?.position || t.employeeInfo?.position || 'teacher',
          campus: emp?.campus || t.employeeInfo?.campus || 'Cơ sở chính',
          campusCode: emp?.campusCode || t.employeeInfo?.campusCode || '',
          currentHomeroomClass: homeroomClassByTeacherId.get(String(t._id)) || null,
          currentSupportClasses: supportClassesByTeacherId.get(String(t._id)) || []
        };
      });

    const unlinkedCandidates = activeEmployees
      .filter(
        (emp) =>
          !emp.userId &&
          !isExcludedFromClassroomAssignment(null, emp) &&
          (emp.payrollRole === 'teacher' ||
            ['teacher', 'assistant_teacher'].includes(emp.position))
      )
      .map((emp) => ({
        _id: emp._id,
        employeeId: emp._id,
        hasAccount: false,
        username: emp.employeeCode,
        role: 'teacher',
        status: 'active',
        profile: { fullName: emp.fullName },
        employeeCode: emp.employeeCode || '',
        position: emp.position || 'teacher',
        campus: emp.campus || 'Cơ sở chính',
        campusCode: emp.campusCode || '',
        currentHomeroomClass: homeroomClassByTeacherId.get(String(emp._id)) || null,
        currentSupportClasses: supportClassesByTeacherId.get(String(emp._id)) || []
      }));

    const data = [...linkedCandidates, ...unlinkedCandidates];

    return res.json({ success: true, data });
  } catch (err) {
    respond(res, err);
  }
};

module.exports = {
  createClassroom,
  getAllClassrooms,
  getClassroomById,
  updateClassroom,
  assignHomeroomTeacher,
  deleteClassroom,
  listTeacherCandidates
};
