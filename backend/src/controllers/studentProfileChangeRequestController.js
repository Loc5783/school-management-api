const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const { formatChildLabel } = require('../utils/childNameFormatter');
const Student = require('../models/zone3_school/Student');
const Classroom = require('../models/zone3_school/Classroom');
const User = require('../models/zone1_system/User');
const Employee = require('../models/zone2_hr/Employee');
const StudentProfileChangeRequest = require('../models/zone3_school/StudentProfileChangeRequest');
const Notification = require('../models/zone1_system/Notification');
const AuditLog = require('../models/zone1_system/AuditLog');
const { NON_SECURITY_GUARD_POSITION_SET } = require('../middlewares/subRoleAccessMiddleware');
const { canAccessStudent, isParent } = require('../services/studentAccessService');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
  MAIN_CAMPUS_CODE,
  getReqCampusContext,
  resolveEffectiveReadCampus,
  assertCampusWriteAccess,
  getScopedClassroomIds
} = require('../services/campusScopeService');
const { runStudentTransaction } = require('../services/studentCoreService');
const { cascadeStudentRename } = require('../services/schoolEntityCascadeService');
const { isValidObjectId } = require('../utils/idValidation');
const {
  normalizeEthnicity,
  normalizeBloodType,
  normalizePickerRelation,
  normalizeVehicleType
} = require('../constants/preschoolEnums');
const {
  normalizeAllergiesDeclaration,
  normalizeMedicalDeclaration,
  normalizeDietaryDeclaration
} = require('../utils/healthDeclarationNormalizer');

const PARENT_CHANGE_FIELDS = new Set(['fullName', 'birthDate', 'gender', 'address', 'nationality', 'ethnicity', 'birthPlace', 'healthInsuranceCode', 'bloodType', 'allergies', 'dietaryRestrictions', 'dietaryNote', 'foodTexture', 'disease', 'healthDeclarations', 'emergencyContact', 'authorizedPickers']);
const VALID_DIETARY_RESTRICTIONS = new Set(['vegetarian', 'vegetarian_lunar', 'no_pork', 'no_beef', 'no_seafood', 'no_allium', 'low_sugar_no_spicy', 'g6pd_deficiency']);
const VALID_FOOD_TEXTURES = new Set(['regular', 'soft_rice', 'porridge_pureed']);
const actorName = (user) => user?.profile?.fullName || user?.username || 'Người dùng';
const error = (message, status = 400) => Object.assign(new Error(message), { status });

const VALID_BLOOD_TYPES = new Set(['', 'A', 'B', 'AB', 'O', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);

const cleanChanges = (body = {}) => {
  const changes = Object.fromEntries(Object.entries(body || {}).filter(([key]) => PARENT_CHANGE_FIELDS.has(key)));
  if (!Object.keys(changes).length) throw error('Không có thông tin hồ sơ hợp lệ để gửi duyệt');
  if (changes.fullName != null && (!String(changes.fullName).trim() || String(changes.fullName).trim().length > 120)) throw error('Họ và tên không hợp lệ');
  if (changes.birthDate) {
    const parsedBirth = new Date(changes.birthDate);
    const minPreschoolBirth = new Date();
    minPreschoolBirth.setFullYear(minPreschoolBirth.getFullYear() - 9);
    if (Number.isNaN(parsedBirth.getTime()) || parsedBirth > new Date() || parsedBirth < minPreschoolBirth) {
      throw error('Ngày sinh không hợp lệ đối với độ tuổi mầm non');
    }
  }
  if (changes.gender && !['male', 'female'].includes(changes.gender)) throw error('Giới tính không hợp lệ');
  if (changes.ethnicity != null) {
    changes.ethnicity = normalizeEthnicity(changes.ethnicity);
  }
  if (changes.bloodType != null) {
    const rawBlood = String(changes.bloodType).replace(/^nhóm(\s+máu)?\s+/i, '').trim().toUpperCase();
    if (!VALID_BLOOD_TYPES.has(rawBlood)) throw error('Nhóm máu không hợp lệ');
    changes.bloodType = normalizeBloodType(rawBlood);
  }
  if (changes.healthInsuranceCode != null) {
    changes.healthInsuranceCode = String(changes.healthInsuranceCode).trim().toUpperCase().slice(0, 30);
  }
  if (changes.allergies != null) {
    if (!Array.isArray(changes.allergies)) throw error('Danh sách dị ứng không hợp lệ');
    const normAllergy = normalizeAllergiesDeclaration(changes.allergies, {
      declaredStatus: changes.healthDeclarations?.allergyStatus
    });
    changes.allergies = normAllergy.allergies;
    changes.healthDeclarations = {
      ...(changes.healthDeclarations || {}),
      allergyStatus: normAllergy.status
    };
  }
  if (changes.disease != null) {
    const normMedical = normalizeMedicalDeclaration(changes.disease, {
      declaredStatus: changes.healthDeclarations?.medicalStatus
    });
    changes.disease = normMedical.disease;
    changes.healthDeclarations = {
      ...(changes.healthDeclarations || {}),
      medicalStatus: normMedical.status
    };
  }
  if (changes.dietaryRestrictions != null) {
    if (!Array.isArray(changes.dietaryRestrictions)) throw error('Chế độ ăn kiêng không hợp lệ');
    changes.dietaryRestrictions = [...new Set(changes.dietaryRestrictions.map((x) => String(x || '').trim()).filter((x) => VALID_DIETARY_RESTRICTIONS.has(x)))];
  }
  if (changes.dietaryNote != null) {
    changes.dietaryNote = normalizeDietaryDeclaration({ dietaryNote: changes.dietaryNote }).dietaryNote;
  }
  if (changes.foodTexture != null) {
    const tex = String(changes.foodTexture || '').trim();
    if (!VALID_FOOD_TEXTURES.has(tex)) throw error('Độ mềm thức ăn không hợp lệ');
    changes.foodTexture = tex;
  }
  if (changes.emergencyContact && typeof changes.emergencyContact === 'object') {
    changes.emergencyContact = {
      name: String(changes.emergencyContact.name || '').trim(),
      phone: String(changes.emergencyContact.phone || '').trim(),
      relationship: changes.emergencyContact.relationship
        ? normalizePickerRelation(changes.emergencyContact.relationship)
        : ''
    };
  }
  if (changes.authorizedPickers != null && (!Array.isArray(changes.authorizedPickers) || changes.authorizedPickers.length > 10 || changes.authorizedPickers.some((item) => !String(item?.fullName || '').trim()))) throw error('Danh sách người được phép đón không hợp lệ');
  const isValidPickerPhoto = (val) => {
    const s = String(val || '').trim();
    if (!s) return true;
    if (/^https?:\/\//i.test(s) && s.length <= 1000) return true;
    return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]{20,140000}$/i.test(s);
  };
  if (changes.authorizedPickers?.some((item) => !isValidPickerPhoto(item.photoURL) || String(item.vehicleType || '').length > 80 || String(item.vehiclePlate || '').length > 20)) throw error('Ảnh hoặc thông tin phương tiện người đón không hợp lệ');
  if (Array.isArray(changes.authorizedPickers)) {
    changes.authorizedPickers = changes.authorizedPickers.map((item) => ({
      ...item,
      fullName: String(item.fullName || '').trim(),
      phone: String(item.phone || '').trim(),
      relationship: normalizePickerRelation(item.relationship),
      vehicleType: normalizeVehicleType(item.vehicleType),
      vehiclePlate: String(item.vehiclePlate || '').trim().toUpperCase().slice(0, 20),
      isActive: item.isActive !== false
    }));
  }
  return changes;
};

const writeAudit = (req, action, target, before, after, reason = '', session = null) => {
  const tenantId = req.tenantId || req.user?.tenantId;
  return AuditLog.create([{
    ...(tenantId ? { tenantId } : {}),
    actorId: req.user._id,
    actorUsername: req.user.username,
    action,
    targetType: 'StudentProfileChangeRequest',
    targetId: target._id,
    before,
    after,
    reason
  }], session ? { session } : undefined);
};

const createRequest = async (req, res) => {
  try {
    const { studentId, changes } = req.body || {};
    if (!isValidObjectId(studentId)) throw error('ID học sinh không hợp lệ');
    const tenantId = req.tenantId || req.user?.tenantId;
    const tenantFilter = buildTenantFilter(req, { failClosed: true });
    const student = await Student.findOne({ _id: studentId, ...tenantFilter });
    if (!student) throw error('Không tìm thấy học sinh', 404);
    if (!['enrolled', 'temporarily_absent', 'pending_admission'].includes(student.status)) {
      throw error('Không thể gửi yêu cầu cập nhật cho hồ sơ học sinh đã thôi học hoặc tốt nghiệp', 409);
    }
    if (!isParent(req.user) || !canAccessStudent(req.user, student, req)) throw error('Bạn chỉ được gửi yêu cầu cho con đã liên kết', 403);
    if (await StudentProfileChangeRequest.exists({ studentId: student._id, status: 'pending', ...tenantFilter })) throw error('Hồ sơ này đang có một yêu cầu cập nhật chờ duyệt', 409);
    const normalizedChanges = cleanChanges(changes);
    const studentPlain = student.toObject();
    const previousValues = Object.fromEntries(
      Object.keys(normalizedChanges).map((fieldKey) => [fieldKey, studentPlain[fieldKey] ?? null])
    );
    const request = await StudentProfileChangeRequest.create({
      ...(tenantId ? { tenantId } : {}),
      studentId: student._id,
      studentName: student.fullName,
      classroomId: student.classroomId,
      className: student.className || '',
      requesterId: req.user._id,
      requesterName: actorName(req.user),
      changes: normalizedChanges,
      previousValues,
      baseUpdatedAt: student.updatedAt
    });
    await writeAudit(req, 'STUDENT_PROFILE_CHANGE_REQUESTED', request, {}, { fields: Object.keys(request.changes) });

    // Thông báo cho Ban Giám hiệu, Quản trị trường và Nhân sự/Tuyển sinh (HR) khi Phụ huynh gửi yêu cầu sửa hồ sơ học sinh
    try {
      const reviewers = await User.find({
        ...tenantFilter,
        role: { $in: ['admin', 'principal', 'hr'] },
        status: 'active',
        _id: { $ne: req.user._id }
      }).select('_id').lean();
      if (reviewers.length > 0) {
        await Notification.insertMany(
          reviewers.map((reviewer) => ({
            ...(tenantId ? { tenantId } : {}),
            recipientId: reviewer._id,
            title: `Yêu cầu cập nhật hồ sơ ${formatChildLabel(student.fullName)}`,
            message: `Phụ huynh (${request.requesterName}) vừa gửi yêu cầu cập nhật thông tin hồ sơ của ${formatChildLabel(student.fullName)}${student.className ? ` (${student.className})` : ''}.`,
            type: 'info',
            link: '/students',
            createdBy: req.user._id,
            metadata: { profileChangeRequestId: request._id, studentId: student._id }
          }))
        );
      }
    } catch (notifErr) {
      logUnexpectedControllerError('Không thể gửi thông báo yêu cầu sửa hồ sơ học sinh tới BGH/HR:', notifErr.message);
    }

    return res.status(201).json({ success: true, message: 'Đã gửi yêu cầu cập nhật hồ sơ. Nhà trường sẽ phê duyệt trước khi áp dụng.', data: request });
  } catch (err) {
    const status = err.status || err.statusCode || (err.name === 'ValidationError' ? 422 : 500);
    return res.status(status).json({ success: false, message: status === 422 ? 'Dữ liệu hồ sơ gửi duyệt không hợp lệ' : (err.message || 'Không thể gửi yêu cầu cập nhật') });
  }
};

const listRequests = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req);
    const filter = req.user.role === 'parent' ? { requesterId: req.user._id, ...tenantFilter } : { ...tenantFilter };
    if (req.user.role !== 'parent') {
      const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
      if (scopedClassIds !== null) {
        const targetCampus = resolveEffectiveReadCampus(req);
        filter.classroomId = targetCampus?.code === MAIN_CAMPUS_CODE
          ? { $in: [...scopedClassIds, null] }
          : { $in: scopedClassIds };
      }
    }
    if (req.query.studentId) {
      if (!isValidObjectId(req.query.studentId)) throw error('ID học sinh không hợp lệ');
      if (req.user.role === 'parent' && !canAccessStudent(req.user, req.query.studentId, req)) {
        throw error('Bạn không có quyền xem yêu cầu của học sinh này', 403);
      }
      if (req.user.role !== 'parent' && getReqCampusContext(req).isBranchLocked) {
        const stDoc = await Student.findOne({ _id: req.query.studentId, ...tenantFilter }).select('classroomId').lean();
        if (stDoc) {
          if (!stDoc.classroomId) {
            if (!getReqCampusContext(req).isMainCampus) {
              throw error('Tài khoản phân hiệu không có quyền xem yêu cầu của học sinh chưa xếp lớp thuộc Cơ sở chính', 403);
            }
          } else {
            const clsDoc = await Classroom.findOne({ _id: stDoc.classroomId, ...tenantFilter }).select('campus campusCode').lean();
            if (clsDoc) assertCampusWriteAccess(req, clsDoc.campusCode || clsDoc.campus);
          }
        }
      }
      filter.studentId = req.query.studentId;
    }
    if (req.query.status) { if (!['pending', 'approved', 'rejected', 'cancelled'].includes(req.query.status)) throw error('Trạng thái không hợp lệ'); filter.status = req.query.status; }
    const rawRows = await StudentProfileChangeRequest.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    // Với các bản ghi cũ chưa chụp sẵn previousValues, gom truy vấn 1 lượt bằng $in (tránh N+1) để đối chiếu Thông tin cũ vs Mới
    const missingStudentIds = [
      ...new Set(
        rawRows
          .filter((row) => !row.previousValues || Object.keys(row.previousValues).length === 0)
          .map((row) => String(row.studentId || ''))
          .filter(Boolean)
      )
    ];
    let fallbackStudentMap = new Map();
    if (missingStudentIds.length > 0) {
      const selectFields = [...PARENT_CHANGE_FIELDS].join(' ');
      const students = await Student.find({ _id: { $in: missingStudentIds }, ...tenantFilter })
        .select(selectFields)
        .lean();
      fallbackStudentMap = new Map(students.map((st) => [String(st._id), st]));
    }
    const data = rawRows.map((row) => {
      if (row.previousValues && Object.keys(row.previousValues).length > 0) return row;
      const st = fallbackStudentMap.get(String(row.studentId || ''));
      if (!st || !row.changes) return row;
      const previousValues = Object.fromEntries(
        Object.keys(row.changes).map((fieldKey) => [fieldKey, st[fieldKey] ?? null])
      );
      return { ...row, previousValues };
    });
    return res.json({ success: true, data });
  } catch (err) { return res.status(err.status || err.statusCode || 500).json({ success: false, message: err.message || 'Không thể tải yêu cầu cập nhật' }); }
};

const reviewRequest = async (req, res) => {
  try {
    const { decision, reviewNote = '' } = req.body || {};
    if (!['approved', 'rejected'].includes(decision)) throw error('Quyết định duyệt không hợp lệ');
    if (decision === 'rejected' && !String(reviewNote).trim()) throw error('Cần nhập lý do từ chối');
    if (!isValidObjectId(req.params.id)) throw error('ID yêu cầu không hợp lệ');
    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;

    const request = await runStudentTransaction(async (session) => {
      const reqDoc = await StudentProfileChangeRequest.findOne({ _id: req.params.id, ...tenantFilter }).session(session);
      if (!reqDoc) throw error('Không tìm thấy yêu cầu', 404);
      if (reqDoc.status !== 'pending') throw error('Yêu cầu này đã được xử lý', 409);
      const student = await Student.findOne({ _id: reqDoc.studentId, ...tenantFilter }).session(session);
      if (!student) throw error('Học sinh không còn tồn tại', 404);
      if (getReqCampusContext(req).isBranchLocked) {
        const targetClassId = student.classroomId || reqDoc.classroomId || null;
        if (!targetClassId) {
          if (!getReqCampusContext(req).isMainCampus) {
            throw error('Tài khoản phân hiệu không có quyền duyệt hồ sơ của học sinh chưa xếp lớp thuộc Cơ sở chính', 403);
          }
        } else {
          const clsDoc = await Classroom.findOne({ _id: targetClassId, ...tenantFilter })
            .select('campus campusCode')
            .session(session)
            .lean();
          if (clsDoc) {
            assertCampusWriteAccess(req, clsDoc.campusCode || clsDoc.campus);
          }
        }
      }
      const oldFullName = student.fullName;

      if (decision === 'approved') {
        if (student.updatedAt.getTime() !== new Date(reqDoc.baseUpdatedAt).getTime()) {
          throw error('Hồ sơ đã thay đổi sau khi gửi yêu cầu. Hãy kiểm tra lại trước khi duyệt.', 409);
        }
        const changes = cleanChanges(reqDoc.changes);
        if (Array.isArray(changes.authorizedPickers)) {
          const current = new Map((student.authorizedPickers || []).map((picker) => [String(picker._id), picker]));
          changes.authorizedPickers = changes.authorizedPickers.map((picker) => {
            const existing = current.get(String(picker._id || ''));
            return existing ? { ...picker, identityCard: existing.identityCard || '', photoURL: picker.photoURL || existing.photoURL || '' } : picker;
          });
        }
        student.set(changes);
        student.updatedBy = req.user._id;
        await student.save({ session });
        if (changes.fullName && student.fullName !== oldFullName) {
          reqDoc.studentName = student.fullName;
          await cascadeStudentRename({
            studentId: student._id,
            newFullName: student.fullName,
            tenantFilter,
            session
          });
        }
      }
      reqDoc.status = decision;
      reqDoc.reviewedBy = req.user._id;
      reqDoc.reviewerName = actorName(req.user);
      reqDoc.reviewNote = String(reviewNote).trim();
      reqDoc.reviewedAt = new Date();
      await reqDoc.save({ session });
      await writeAudit(
        req,
        decision === 'approved' ? 'STUDENT_PROFILE_CHANGE_APPROVED' : 'STUDENT_PROFILE_CHANGE_REJECTED',
        reqDoc,
        { status: 'pending' },
        { status: decision },
        reqDoc.reviewNote,
        session
      );
      return reqDoc;
    });

    // Thông báo cho toàn bộ tài khoản Phụ huynh liên kết với học sinh (bao gồm requesterId)
    const linkedParents = await User.find({
      ...tenantFilter,
      role: 'parent',
      status: 'active',
      $or: [
        { 'parentInfo.studentIds': request.studentId },
        { _id: request.requesterId }
      ]
    }).select('_id').lean();
    const parentIdSet = new Set(linkedParents.map((p) => String(p._id)));
    if (request.requesterId) parentIdSet.add(String(request.requesterId));

    if (parentIdSet.size > 0) {
      await Notification.insertMany(
        [...parentIdSet].map((pid) => ({
          ...(tenantId ? { tenantId } : {}),
          recipientId: pid,
          title: `Yêu cầu cập nhật hồ sơ ${decision === 'approved' ? 'đã được duyệt' : 'bị từ chối'}`,
          message: decision === 'approved' ? `Thông tin của ${request.studentName} đã được cập nhật.` : `Lý do: ${request.reviewNote}`,
          type: 'info',
          link: '/parent-portal',
          createdBy: req.user._id,
          metadata: { profileChangeRequestId: request._id, studentId: request.studentId }
        }))
      );
    }

    // Khi phê duyệt thay đổi liên quan Dị ứng/Chế độ ăn hoặc Người đón ủy quyền -> thông báo liên phòng ban cho Giáo viên lớp, Bếp và Bảo vệ cổng
    if (decision === 'approved' && request.changes && typeof request.changes === 'object') {
      try {
        const changedKeys = Object.keys(request.changes);
        const touchesDietOrAllergy = changedKeys.some((k) =>
          ['allergies', 'dietaryRestrictions', 'dietaryNote', 'foodTexture', 'disease'].includes(k)
        );
        const touchesAuthorizedPickers = changedKeys.includes('authorizedPickers');

        if (touchesDietOrAllergy || touchesAuthorizedPickers) {
          let classTeacherIds = [];
          if (request.classroomId) {
            const cls = await Classroom.findOne({ _id: request.classroomId, ...tenantFilter })
              .select('homeroomTeacherId teachers')
              .lean();
            const rawTeacherIds = [
              cls?.homeroomTeacherId,
              ...((cls?.teachers || []).map((t) => t?.teacherId))
            ].filter(Boolean);
            if (rawTeacherIds.length > 0) {
              const activeTeachers = await User.find({
                ...tenantFilter,
                _id: { $in: rawTeacherIds, $ne: req.user._id },
                status: 'active'
              }).select('_id').lean();
              classTeacherIds = activeTeachers.map((u) => String(u._id));
            }
          }

          const extraNotifs = [];

          if (touchesDietOrAllergy) {
            const chefs = await User.find({
              ...tenantFilter,
              role: 'chef',
              status: 'active',
              _id: { $ne: req.user._id }
            }).select('_id').lean();
            const dietRecipientIds = [...new Set([...classTeacherIds, ...chefs.map((c) => String(c._id))])];
            for (const uid of dietRecipientIds) {
              const isChef = chefs.some((c) => String(c._id) === uid);
              extraNotifs.push({
                ...(tenantId ? { tenantId } : {}),
                recipientId: uid,
                title: `Cập nhật dị ứng / chế độ ăn: ${request.studentName}`,
                message: `Hồ sơ dinh dưỡng/sức khỏe của ${formatChildLabel(request.studentName)}${request.className ? ` (${request.className})` : ''} vừa được phê duyệt cập nhật. Vui lòng kiểm tra trước giờ ăn.`,
                type: 'warning',
                link: isChef ? '/nutrition' : '/students',
                createdBy: req.user._id,
                metadata: { profileChangeRequestId: request._id, studentId: request.studentId, category: 'diet_allergy' }
              });
            }
          }

          if (touchesAuthorizedPickers) {
            const [guardUsers, nonSecEmployees] = await Promise.all([
              User.find({
                ...tenantFilter,
                role: 'guard',
                status: 'active',
                _id: { $ne: req.user._id }
              }).select('_id employeeInfo.position').lean(),
              Employee.find({
                ...tenantFilter,
                position: { $in: [...NON_SECURITY_GUARD_POSITION_SET] },
                userId: { $ne: null }
              }).select('userId').lean()
            ]);
            const nonSecUserIds = new Set(nonSecEmployees.map((e) => String(e.userId)));
            const securityGuardIds = guardUsers
              .filter((g) => {
                const pos = String(g.employeeInfo?.position || '').trim().toLowerCase();
                return !(pos && NON_SECURITY_GUARD_POSITION_SET.has(pos)) && !nonSecUserIds.has(String(g._id));
              })
              .map((g) => String(g._id));

            const pickerRecipientIds = [...new Set([...classTeacherIds, ...securityGuardIds])];
            for (const uid of pickerRecipientIds) {
              extraNotifs.push({
                ...(tenantId ? { tenantId } : {}),
                recipientId: uid,
                title: `Cập nhật người đón ủy quyền: ${request.studentName}`,
                message: `Danh sách người đón được ủy quyền của ${formatChildLabel(request.studentName)}${request.className ? ` (${request.className})` : ''} vừa được nhà trường phê duyệt cập nhật.`,
                type: 'info',
                link: '/pickups',
                createdBy: req.user._id,
                metadata: { profileChangeRequestId: request._id, studentId: request.studentId, category: 'authorized_pickers' }
              });
            }
          }

          if (extraNotifs.length > 0) {
            await Notification.insertMany(extraNotifs);
          }
        }
      } catch (notifErr) {
        logUnexpectedControllerError('Không thể gửi thông báo liên phòng ban sau khi duyệt hồ sơ học sinh:', notifErr.message);
      }
    }

    return res.json({ success: true, message: decision === 'approved' ? 'Đã duyệt và cập nhật hồ sơ học sinh' : 'Đã từ chối yêu cầu cập nhật', data: request });
  } catch (err) {
    const status = err.status || err.statusCode || (err.name === 'ValidationError' ? 422 : 500);
    return res.status(status).json({ success: false, message: status === 422 ? 'Dữ liệu hồ sơ không hợp lệ khi áp dụng cập nhật' : (err.message || 'Không thể xử lý yêu cầu') });
  }
};

module.exports = { createRequest, listRequests, reviewRequest };
