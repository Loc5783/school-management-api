const mongoose = require('mongoose');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const User = require('../models/zone1_system/User');
const {
  applyClassroomListScope,
  canAccessClassroom,
  getTeacherClassroomIds,
  hasSchoolWideReadAccess
} = require('../services/schoolDataAccessService');
const { buildTenantFilter } = require('../services/tenantFilterService');
const Employee = require('../models/zone2_hr/Employee');
const StaffHandover = require('../models/zone2_hr/StaffHandover');
const credentialService = require('../services/credentialService');
const { runSafeTransaction } = require('../utils/safeTransaction');
const { cascadeClassroomRename, cleanupOnClassroomArchive } = require('../services/schoolEntityCascadeService');

const editableFields = ['name', 'fullName', 'campus', 'subject', 'ageGroup', 'maxSize', 'schoolYear'];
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
const respond = (res, err) => {
  if (err.name === 'ValidationError') {
    const firstMsg = Object.values(err.errors || {})[0]?.message;
    return res.status(422).json({ success: false, message: firstMsg || 'Dữ liệu lớp học không hợp lệ' });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ success: false, message: 'ID hoặc định dạng dữ liệu không hợp lệ' });
  }
  if (err.code === 11000) {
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
    const data = pick(req.body);
    data.name = String(data.name || '').replace(/\s+/g, ' ').trim();
    if (data.fullName != null) data.fullName = String(data.fullName).replace(/\s+/g, ' ').trim();
    data.campus = String(data.campus || '').replace(/\s+/g, ' ').trim() || DEFAULT_CAMPUS;
    data.subject = String(data.subject || '').trim();
    validate(data);
    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;
    const duplicateCampusCondition = data.campus === DEFAULT_CAMPUS
      ? { $or: [{ campus: DEFAULT_CAMPUS }, { campus: { $exists: false } }, { campus: '' }] }
      : { campus: { $regex: `^${escapeRegex(data.campus)}$`, $options: 'i' } };
    if (await Classroom.exists({ name: { $regex: `^${escapeRegex(data.name)}$`, $options: 'i' }, schoolYear: data.schoolYear, status: 'active', ...duplicateCampusCondition, ...tenantFilter })) {
      throw error('Tên lớp đã tồn tại trong cùng phân hiệu và năm học này', 409);
    }
    const payload = { ...data, maxSize: Number(data.maxSize), statistics: { currentStudents: 0, male: 0, female: 0 } };
    if (tenantId) payload.tenantId = tenantId;
    const classroom = await Classroom.create(payload);
    res.status(201).json({ success: true, message: 'Tạo lớp học thành công', data: classroom });
  } catch (err) { console.error(err); respond(res, err); }
};

const getAllClassrooms = async (req, res) => {
  try {
    if (req.query.schoolYear !== undefined && typeof req.query.schoolYear !== 'string') {
      throw error('Tham số năm học không hợp lệ', 400);
    }
    if (req.query.campus !== undefined && typeof req.query.campus !== 'string') {
      throw error('Tham số phân hiệu không hợp lệ', 400);
    }
    const filter = req.query.includeArchived === 'true' ? {} : { status: 'active' };
    if (typeof req.query.schoolYear === 'string' && req.query.schoolYear.trim()) {
      filter.schoolYear = req.query.schoolYear.trim();
    }
    if (typeof req.query.campus === 'string' && req.query.campus.trim()) {
      const requestedCampus = req.query.campus.trim();
      if (requestedCampus === DEFAULT_CAMPUS) {
        filter.$or = [{ campus: DEFAULT_CAMPUS }, { campus: { $exists: false } }, { campus: '' }];
      } else {
        filter.campus = requestedCampus;
      }
    }
    if (!hasSchoolWideReadAccess(req.user) && req.user?.role !== 'teacher' && req.user?.role !== 'hr') {
      throw error('Bạn không có quyền xem danh sách lớp học', 403);
    }
    const scopedFilter = await applyClassroomListScope(req.user, filter, req);
    const classrooms = await Classroom.find(scopedFilter).sort({ status: 1, schoolYear: -1, campus: 1, name: 1 });
    res.json({ success: true, message: 'Lấy danh sách lớp học thành công', data: classrooms });
  } catch (err) { console.error(err); respond(res, err); }
};

const getClassroomById = async (req, res) => {
  try {
    if (!isId(req.params.id)) throw error('ID lớp học không hợp lệ', 400);
    const tenantFilter = buildTenantFilter(req);
    const classroom = await Classroom.findOne({ _id: req.params.id, ...tenantFilter });
    if (!classroom) throw error('Không tìm thấy lớp học', 404);
    if (req.user?.role === 'teacher' && !await canAccessClassroom(req.user, classroom._id, req)) {
      throw error('Bạn không có quyền xem lớp học này', 403);
    }
    if (req.user?.role !== 'teacher' && req.user?.role !== 'hr' && !hasSchoolWideReadAccess(req.user)) {
      throw error('Bạn không có quyền xem lớp học', 403);
    }
    res.json({ success: true, message: 'Lấy chi tiết lớp học thành công', data: classroom });
  } catch (err) { console.error(err); respond(res, err); }
};

const updateClassroom = async (req, res) => {
  try {
    if (!isId(req.params.id)) throw error('ID lớp học không hợp lệ', 400);
    const tenantFilter = buildTenantFilter(req);
    const current = await Classroom.findOne({ _id: req.params.id, ...tenantFilter }); if (!current) throw error('Không tìm thấy lớp học', 404);
    if (current.status === 'archived') throw error('Không thể chỉnh sửa lớp học đã lưu trữ', 409);
    const resolvedCampus = Object.hasOwn(req.body, 'campus')
      ? (String(req.body.campus || '').trim() || DEFAULT_CAMPUS)
      : (current.campus || DEFAULT_CAMPUS);
    const data = {
      ...pick(req.body),
      name: Object.hasOwn(req.body, 'name') ? String(req.body.name || '').trim() : current.name,
      campus: resolvedCampus,
      subject: Object.hasOwn(req.body, 'subject') ? String(req.body.subject || '').trim() : current.subject || '',
      ageGroup: req.body.ageGroup || current.ageGroup,
      maxSize: Object.hasOwn(req.body, 'maxSize') ? Number(req.body.maxSize) : current.maxSize,
      schoolYear: req.body.schoolYear || current.schoolYear
    };
    validate(data);
    const currentHeadcount = Number(current.statistics?.currentStudents || 0);
    if (Number(data.maxSize) < currentHeadcount) {
      throw error(`Sĩ số tối đa (${data.maxSize}) không được nhỏ hơn số học sinh đang theo học trong lớp (${currentHeadcount})`, 422);
    }
    const duplicateCampusCondition = resolvedCampus === DEFAULT_CAMPUS
      ? { $or: [{ campus: DEFAULT_CAMPUS }, { campus: { $exists: false } }, { campus: '' }] }
      : { campus: { $regex: `^${escapeRegex(resolvedCampus)}$`, $options: 'i' } };
    if (await Classroom.exists({ _id: { $ne: current._id }, name: { $regex: `^${escapeRegex(data.name)}$`, $options: 'i' }, schoolYear: data.schoolYear, status: 'active', ...duplicateCampusCondition, ...tenantFilter })) {
      throw error('Tên lớp đã tồn tại trong cùng phân hiệu và năm học này', 409);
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
  } catch (err) { console.error(err); respond(res, err); }
};

// Kept separate from the general classroom update so a client cannot silently
// assign arbitrary accounts by posting a `teachers` array.
const assignHomeroomTeacher = async (req, res) => {
  try {
    await ensureHomeroomAssignmentIndex(req.tenantId || req.user?.tenantId);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    if (!isId(req.params.id)) throw error('ID lớp học không hợp lệ', 400);

    const savedClassroom = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      // 1. Re-verify actor in transaction: must be active, within tenant, and have role in ['admin', 'principal', 'hr']
      const currentActor = await User.findOne({
        _id: req.user._id,
        role: { $in: ['admin', 'principal', 'hr'] },
        status: 'active',
        ...tenantFilter
      }).session(session);
      if (!currentActor) {
        throw error('Tài khoản thực hiện thao tác không còn quyền quản lý lớp học hoặc đã bị khóa/hạ quyền', 403);
      }

      const classroom = await Classroom.findOne({ _id: req.params.id, ...tenantFilter }).session(session);
      if (!classroom) throw error('Không tìm thấy lớp học', 404);
      if (classroom.status !== 'active') throw error('Không thể phân công giáo viên cho lớp đã lưu trữ', 409);

      const before = classroom.toObject();
      const teacherId = req.body?.teacherId !== undefined ? req.body.teacherId : req.body?.homeroomTeacherId;
      if (teacherId !== null && teacherId !== undefined && teacherId !== '') {
        if (!isId(teacherId)) throw error('ID giáo viên không hợp lệ', 400);

        // 2. Atomic conditional touch on teacher User coordinates with concurrent role updates
        const teacher = await User.findOneAndUpdate(
          { _id: teacherId, role: 'teacher', status: 'active', ...tenantFilter },
          { $inc: { assignmentVersion: 1 } },
          { ...(session ? { session } : {}), returnDocument: 'after' }
        ).select('profile.fullName username');

        if (!teacher) throw error('Chỉ có thể chọn tài khoản giáo viên đang hoạt động', 422);

        // 3. Re-verify linked Employee inside session with tenant scope
        const unscopedEmp = await Employee.findOne({ userId: teacher._id }).select('_id tenantId status').session(session);
        if (unscopedEmp) {
          const isSaaS = Boolean(req.tenantId);
          let sameTenant = false;
          if (isSaaS) {
            sameTenant = Boolean(unscopedEmp.tenantId && String(unscopedEmp.tenantId) === String(req.tenantId));
          } else {
            sameTenant = unscopedEmp.tenantId === null || unscopedEmp.tenantId === undefined;
          }
          if (!sameTenant) {
            throw error('Phát hiện liên kết hồ sơ nhân sự ngoại lai không hợp lệ', 409);
          }
        }

        const employee = await Employee.findOne({ userId: teacher._id, ...tenantFilter }).session(session);
        if (!employee || employee.status !== 'active') {
          throw error('Chỉ phân công giáo viên đang làm việc (active) và có tài khoản hợp lệ', 422);
        }

        // 4. Business guards consistent with assignClassroomStaff
        const hasResignationHandover = await StaffHandover.exists({
          employeeId: employee._id,
          kind: 'resignation',
          status: 'scheduled',
          ...tenantFilter
        }).session(session);
        if (hasResignationHandover) {
          throw error('Giáo viên đã hẹn nghỉ việc. Không thể phân công chủ nhiệm.', 409);
        }

        const alreadyAssignedOtherClass = await Classroom.findOne({
          _id: { $ne: classroom._id },
          schoolYear: classroom.schoolYear,
          status: 'active',
          $or: [
            { homeroomTeacherId: teacher._id },
            { teachers: { $elemMatch: { teacherId: teacher._id, role: { $in: ['homeroom', 'support'] } } } }
          ],
          ...tenantFilter
        }).session(session).select('name');
        if (alreadyAssignedOtherClass) {
          throw error(`Giáo viên này đang phụ trách lớp ${alreadyAssignedOtherClass.name} trong năm học ${classroom.schoolYear}`, 409);
        }

        classroom.teachers = (classroom.teachers || []).filter((assignment) =>
          assignment.role !== 'homeroom' && String(assignment.teacherId) !== String(teacher._id)
        );
        classroom.teachers.push({
          teacherId: teacher._id,
          teacherName: teacher.profile?.fullName || teacher.username,
          role: 'homeroom',
          assignedAt: new Date()
        });
        classroom.homeroomTeacherId = teacher._id;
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

        const supportUsers = cleanSupportIds.length
          ? await User.find({
            _id: { $in: cleanSupportIds },
            role: 'teacher',
            status: 'active',
            ...tenantFilter
          })
            .select('_id profile.fullName username')
            .session(session)
            .lean()
          : [];

        if (supportUsers.length !== cleanSupportIds.length) {
          throw error('Chỉ có thể chọn tài khoản giáo viên phụ lớp đang hoạt động', 422);
        }

        if (cleanSupportIds.length > 0) {
          const activeEmps = await Employee.find({
            userId: { $in: cleanSupportIds },
            status: 'active',
            ...tenantFilter
          })
            .select('_id userId')
            .session(session)
            .lean();

          const uniqueEmpUserIds = new Set(activeEmps.map((e) => String(e.userId)));
          if (uniqueEmpUserIds.size !== cleanSupportIds.length) {
            throw error('Giáo viên phụ lớp phải có hồ sơ nhân sự đang làm việc (active)', 422);
          }

          const hasSupportResign = await StaffHandover.exists({
            employeeId: { $in: activeEmps.map((e) => e._id) },
            kind: 'resignation',
            status: 'scheduled',
            ...tenantFilter
          }).session(session);
          if (hasSupportResign) {
            throw error('Không thể phân công giáo viên phụ lớp đã có lịch hẹn nghỉ việc', 409);
          }
        }

        const supportUserMap = new Map(supportUsers.map((u) => [String(u._id), u]));
        const preservedNonSupport = (classroom.teachers || []).filter(
          (entry) => entry.role !== 'support' && !cleanSupportIds.includes(String(entry.teacherId))
        );
        const supportEntries = cleanSupportIds.map((sid) => {
          const u = supportUserMap.get(sid);
          return {
            teacherId: u._id,
            teacherName: u.profile?.fullName || u.username,
            role: 'support',
            assignedAt: new Date()
          };
        });
        classroom.teachers = [...preservedNonSupport, ...supportEntries];
      }

      await classroom.save(sessionOpt);

      // 5. Audit log inside the SAME transaction session
      await credentialService.audit(
        currentActor,
        'CLASSROOM_STAFF_ASSIGNED',
        'Classroom',
        classroom._id,
        before,
        classroom.toObject(),
        session
      );

      return classroom;
    });

    res.json({
      success: true,
      message: req.body?.teacherId ? 'Đã phân công giáo viên chủ nhiệm.' : 'Đã bỏ phân công giáo viên chủ nhiệm.',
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
    const classroom = await runSafeTransaction(async (session) => {
      const sessionOpt = session ? { session } : undefined;
      const target = await Classroom.findOne({ _id: req.params.id, ...tenantFilter }).session(session || null);
      if (!target) throw error('Không tìm thấy lớp học', 404);
      if (await Student.exists({ classroomId: target._id, status: { $in: activeStudentStatuses }, ...tenantFilter }).session(session || null)) {
        throw error('Không thể lưu trữ lớp còn học sinh đang theo học, tạm nghỉ hoặc chờ tiếp nhận', 409);
      }
      target.status = 'archived';
      target.homeroomTeacherId = null;
      target.teachers = [];
      await target.save(sessionOpt);
      await cleanupOnClassroomArchive({ classroomId: target._id, tenantFilter, session });
      return target;
    });
    res.json({ success: true, message: 'Đã lưu trữ lớp học', data: classroom });
  } catch (err) { console.error(err); respond(res, err); }
};

/**
 * Lấy danh sách Giáo viên đang hoạt động trong trường để gán Giáo viên chủ nhiệm cho lớp học
 * ngay trong phân hệ cốt lõi `classrooms` (hoạt động độc lập ngay cả khi trường chưa mua Add-on `hr`).
 */
const listTeacherCandidates = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const [teachers, activeEmployees] = await Promise.all([
      User.find({ ...tenantFilter, role: 'teacher', status: 'active' })
        .select('_id username role status profile.fullName employeeInfo.position employeeInfo.campus')
        .sort({ 'profile.fullName': 1, username: 1 })
        .lean(),
      Employee.find({ ...tenantFilter, userId: { $ne: null }, status: { $ne: 'resigned' } })
        .select('userId employeeCode position campus')
        .lean()
    ]);

    const empByUserId = new Map(activeEmployees.map((emp) => [String(emp.userId), emp]));
    const data = teachers
      .filter((t) => empByUserId.has(String(t._id)))
      .map((t) => {
        const emp = empByUserId.get(String(t._id));
        return {
          _id: t._id,
          username: t.username,
          role: t.role,
          status: t.status,
          profile: { fullName: t.profile?.fullName || t.username },
          employeeCode: emp?.employeeCode || '',
          campus: emp?.campus || t.employeeInfo?.campus || ''
        };
      });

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
