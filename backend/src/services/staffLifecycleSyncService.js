'use strict';

/**
 * @fileoverview Dịch vụ đồng bộ toàn vẹn tham chiếu & vòng đời Nhân sự - Tài khoản (`User` <-> `Employee` <-> `KitchenStaff`).
 *
 * Đảm bảo khi Thêm / Sửa / Thu hồi / Nghỉ việc / Đổi vai trò / Đổi tên trên `User` hoặc `Employee`:
 * 1. Giải phóng an toàn phân công lớp học (`Classroom`), dạy thay (`StaffReplacement`), cắt/hủy ca trực (`StaffShift`)
 *    mà không làm mất căn cứ tính lương các ngày đầu tháng đã làm việc.
 * 2. Đóng các đơn `LeaveRequest` và `OvertimeRequest` đang chờ duyệt (`pending`) và cập nhật trạng thái `KitchenStaff`.
 * 3. Tự động đồng bộ nhân sự thuộc bộ phận Bếp (`head_chef`, `chef`, `kitchen_helper`, `KITCHEN`) sang `KitchenStaff`
 *    với trạng thái giấy tờ mặc định "Chưa có giấy tờ" (không tự động đánh dấu đạt ATTP/Khám sức khỏe).
 * 4. Vô hiệu hóa / đồng bộ ngược ánh xạ máy chấm công (`AttendanceDevicePersonMapping`) và `BiometricFaceProfile`.
 * 5. Đồng bộ hai chiều `Student.parents[].userId` <-> `User.parentInfo.studentIds`.
 */

const mongoose = require('mongoose');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const StaffShift = require('../models/zone2_hr/StaffShift');
const StaffReplacement = require('../models/zone2_hr/StaffReplacement');
const LeaveRequest = require('../models/zone2_hr/LeaveRequest');
const OvertimeRequest = require('../models/zone2_hr/OvertimeRequest');
const AttendanceDevicePersonMapping = require('../models/zone2_hr/AttendanceDevicePersonMapping');
const BiometricFaceProfile = require('../models/zone2_hr/BiometricFaceProfile');
const KitchenStaff = require('../models/zone5_nutrition/KitchenStaff');
const { addWorkDays, getWorkDate } = require('../utils/dateHelpers');

const KITCHEN_HR_POSITIONS = new Set(['head_chef', 'chef', 'kitchen_helper']);

/**
 * Gỡ bỏ đồng bộ các phân công vận hành đang mở khi tài khoản bị thu hồi, đổi vai trò hoặc nhân sự nghỉ việc.
 *
 * @param {object} params
 * @param {import('mongoose').Types.ObjectId|string|null} [params.userId]
 * @param {import('mongoose').Types.ObjectId|string|null} [params.employeeId]
 * @param {string} [params.employeeCode]
 * @param {object} [params.tenantFilter]
 * @param {import('mongoose').ClientSession|null} [params.session]
 * @param {boolean} [params.releaseClassrooms]
 * @param {boolean} [params.cancelFutureShifts]
 * @param {boolean} [params.deactivateDeviceMappings]
 * @param {boolean} [params.deactivateKitchenStaff]
 * @param {boolean} [params.closePendingRequests]
 */
const cleanupStaffOperationalAssignments = async ({
  userId = null,
  employeeId = null,
  employeeCode = '',
  tenantFilter = {},
  session = null,
  releaseClassrooms = true,
  cancelFutureShifts = true,
  deactivateDeviceMappings = false,
  deactivateKitchenStaff = undefined,
  closePendingRequests = undefined
} = {}) => {
  const sessionOpt = session ? { session } : undefined;
  const today = getWorkDate();
  const yesterday = addWorkDays(today, -1);
  const tasks = [];

  let resolvedUserId = userId && mongoose.isValidObjectId(userId) ? userId : null;
  let resolvedEmployeeId = employeeId && mongoose.isValidObjectId(employeeId) ? employeeId : null;
  let resolvedEmployeeCode = String(employeeCode || '').trim().toUpperCase();

  // Bổ sung thông tin chéo (employeeId <-> userId / employeeCode) bằng tối đa 1 truy vấn nhẹ nếu caller chỉ truyền 1 phía
  const shouldDeactivateKitchen =
    deactivateKitchenStaff !== undefined ? Boolean(deactivateKitchenStaff) : Boolean(cancelFutureShifts || deactivateDeviceMappings);
  const shouldClosePending =
    closePendingRequests !== undefined ? Boolean(closePendingRequests) : Boolean(cancelFutureShifts || deactivateDeviceMappings);

  if ((cancelFutureShifts || shouldDeactivateKitchen || shouldClosePending) && (resolvedEmployeeId || resolvedUserId)) {
    const Employee = require('../models/zone2_hr/Employee');
    if (resolvedEmployeeId && (!resolvedEmployeeCode || !resolvedUserId)) {
      const empDoc = await Employee.findOne({ _id: resolvedEmployeeId, ...tenantFilter })
        .select('_id userId employeeCode')
        .session(session || null)
        .lean();
      if (empDoc) {
        if (!resolvedUserId && empDoc.userId) resolvedUserId = empDoc.userId;
        if (!resolvedEmployeeCode && empDoc.employeeCode) {
          resolvedEmployeeCode = String(empDoc.employeeCode).trim().toUpperCase();
        }
      }
    } else if (!resolvedEmployeeId && resolvedUserId) {
      const empDoc = await Employee.findOne({ userId: resolvedUserId, ...tenantFilter })
        .select('_id employeeCode')
        .session(session || null)
        .lean();
      if (empDoc) {
        resolvedEmployeeId = empDoc._id;
        if (!resolvedEmployeeCode && empDoc.employeeCode) {
          resolvedEmployeeCode = String(empDoc.employeeCode).trim().toUpperCase();
        }
      }
    }
  }

  // Bước 1: Giải phóng phân công lớp học (chủ nhiệm & giáo viên phụ lớp)
  const targetTeacherIds = [resolvedUserId, resolvedEmployeeId].filter((id) => id && mongoose.isValidObjectId(id));
  if (releaseClassrooms && targetTeacherIds.length > 0) {
    tasks.push(
      Classroom.updateMany(
        { homeroomTeacherId: { $in: targetTeacherIds }, ...tenantFilter },
        { $set: { homeroomTeacherId: null } },
        sessionOpt
      ),
      Classroom.updateMany(
        { 'teachers.teacherId': { $in: targetTeacherIds }, ...tenantFilter },
        { $pull: { teachers: { teacherId: { $in: targetTeacherIds } } } },
        sessionOpt
      )
    );
  }

  // Bước 2: Cập nhật trạng thái thành viên Tổ Bếp sang inactive khi nghỉ việc / khóa tài khoản / rời bộ phận Bếp
  if (shouldDeactivateKitchen) {
    const kitchenOr = [
      ...(resolvedUserId ? [{ userId: resolvedUserId }] : []),
      ...(resolvedEmployeeCode ? [{ staffCode: resolvedEmployeeCode }] : [])
    ];
    if (kitchenOr.length > 0) {
      tasks.push(
        KitchenStaff.updateMany(
          {
            ...tenantFilter,
            $or: kitchenOr,
            status: { $ne: 'inactive' }
          },
          { $set: { status: 'inactive' } },
          sessionOpt
        )
      );
    }
  }

  // Bước 3: Tách 2 bước xử lý StaffShift để bảo toàn căn cứ tính lương các ngày đầu tháng đã làm việc:
  // (a) Ca tương lai (validFrom > today) -> chuyển status = 'cancelled'
  // (b) Ca đang hiệu lực (validFrom <= today <= validUntil) -> giữ status = 'active' nhưng cắt validUntil = yesterday
  if (cancelFutureShifts && resolvedEmployeeId) {
    tasks.push(
      StaffShift.updateMany(
        { employeeId: resolvedEmployeeId, status: 'active', validFrom: { $gt: today }, ...tenantFilter },
        { $set: { status: 'cancelled', cancelledAt: new Date() } },
        sessionOpt
      ),
      StaffShift.updateMany(
        {
          employeeId: resolvedEmployeeId,
          status: 'active',
          validFrom: { $lte: today },
          validUntil: { $gte: today },
          ...tenantFilter
        },
        { $set: { validUntil: yesterday } },
        sessionOpt
      ),
      StaffReplacement.updateMany(
        {
          $or: [{ absentEmployeeId: resolvedEmployeeId }, { replacementEmployeeId: resolvedEmployeeId }],
          status: 'active',
          date: { $gte: today },
          ...tenantFilter
        },
        { $set: { status: 'cancelled' } },
        sessionOpt
      )
    );
  }

  // Bước 4: Đóng các đơn xin nghỉ phép (LeaveRequest) và tăng ca (OvertimeRequest) đang ở trạng thái chờ duyệt ('pending')
  if (shouldClosePending) {
    const autoCloseNote = 'Tự động đóng đơn chờ duyệt do nhân sự nghỉ việc, thu hồi tài khoản hoặc thay đổi vai trò công tác';
    if (resolvedEmployeeId) {
      tasks.push(
        LeaveRequest.updateMany(
          { employeeId: resolvedEmployeeId, status: 'pending', ...tenantFilter },
          {
            $set: {
              status: 'rejected',
              approvedAt: new Date(),
              rejectionReason: autoCloseNote
            }
          },
          sessionOpt
        )
      );
    }
    const overtimeOr = [
      ...(resolvedEmployeeId ? [{ employeeId: resolvedEmployeeId }] : []),
      ...(resolvedUserId ? [{ userId: resolvedUserId }] : [])
    ];
    if (overtimeOr.length > 0) {
      tasks.push(
        OvertimeRequest.updateMany(
          { $or: overtimeOr, status: 'pending', ...tenantFilter },
          {
            $set: {
              status: 'cancelled',
              reviewedAt: new Date(),
              reviewNote: autoCloseNote
            }
          },
          sessionOpt
        )
      );
    }
  }

  // Bước 5: Vô hiệu hóa ánh xạ máy chấm công khuôn mặt khi thu hồi tài khoản / nghỉ việc
  if (deactivateDeviceMappings) {
    const orClauses = [];
    if (resolvedUserId) orClauses.push({ userId: resolvedUserId });
    if (resolvedEmployeeId) {
      orClauses.push({ subjectType: 'EMPLOYEE', subjectId: resolvedEmployeeId });
    }
    if (orClauses.length > 0) {
      tasks.push(
        AttendanceDevicePersonMapping.updateMany(
          { $or: orClauses, active: true, ...tenantFilter },
          { $set: { active: false } },
          sessionOpt
        )
      );
    }
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
};

/**
 * Tự động đồng bộ hồ sơ `Employee` thuộc bộ phận Bếp (`head_chef`, `chef`, `kitchen_helper` hoặc `departmentCode === 'KITCHEN'`)
 * sang danh sách Tổ Bếp (`KitchenStaff`).
 * // NOTE: Hồ sơ mới tạo mặc định là "Chưa có giấy tờ" (`foodSafetyCert.isValid = false`, `healthCheck.result = ''`),
 * tuyệt đối không tự động tích đạt ATTP hoặc khám sức khỏe khi chưa có hồ sơ thực tế.
 *
 * @param {object} employee - Bản ghi Employee vừa tạo hoặc cập nhật.
 * @param {object|null} [user] - Bản ghi User liên kết (nếu có).
 * @param {object} [options]
 * @param {object} [options.tenantFilter]
 * @param {import('mongoose').ClientSession|null} [options.session]
 * @param {string} [options.previousEmployeeCode]
 * @returns {Promise<object|null>}
 */
const syncEmployeeToKitchenStaffIfApplicable = async (employee, user = null, options = {}) => {
  if (!employee) return null;
  const { tenantFilter = {}, session = null, previousEmployeeCode = '' } = options;
  const sessionOpt = session ? { session } : undefined;

  const rawTenantId =
    employee.tenantId ||
    user?.tenantId ||
    (tenantFilter.tenantId && mongoose.isValidObjectId(tenantFilter.tenantId) ? tenantFilter.tenantId : null);
  const effectiveTenantFilter =
    Object.keys(tenantFilter).length > 0
      ? tenantFilter
      : rawTenantId
        ? { tenantId: rawTenantId }
        : { tenantId: null };

  const linkedUserId =
    (user?._id && mongoose.isValidObjectId(user._id) ? user._id : null) ||
    (employee.userId?._id && mongoose.isValidObjectId(employee.userId._id)
      ? employee.userId._id
      : mongoose.isValidObjectId(employee.userId)
        ? employee.userId
        : null);

  const cleanCode = String(employee.employeeCode || '').trim().toUpperCase();
  const prevCode = String(previousEmployeeCode || '').trim().toUpperCase();
  const isKitchenMember = Boolean(
    KITCHEN_HR_POSITIONS.has(employee.position) ||
      employee.departmentCode === 'KITCHEN' ||
      user?.role === 'chef'
  );

  const lookupOr = [
    ...(linkedUserId ? [{ userId: linkedUserId }] : []),
    ...(cleanCode ? [{ staffCode: cleanCode }] : []),
    ...(prevCode && prevCode !== cleanCode ? [{ staffCode: prevCode }] : [])
  ];

  const existing =
    lookupOr.length > 0
      ? await KitchenStaff.findOne({ ...effectiveTenantFilter, $or: lookupOr }).session(session || null)
      : null;

  // Nếu nhân sự được điều chuyển rời khỏi bộ phận Bếp, đánh dấu ngừng hoạt động trên Tổ Bếp
  if (!isKitchenMember) {
    if (existing && existing.status !== 'inactive') {
      await KitchenStaff.updateOne(
        { _id: existing._id, ...effectiveTenantFilter },
        { $set: { status: 'inactive' } },
        sessionOpt
      );
    }
    return null;
  }

  const safeFullName = String(employee.fullName || user?.profile?.fullName || existing?.fullName || 'Nhân viên Bếp').trim();
  const safePhone = String(employee.phone || user?.profile?.phone || existing?.phone || '').trim() || 'Chưa cập nhật';

  if (employee.status === 'resigned' || user?.status === 'inactive') {
    if (existing) {
      await KitchenStaff.updateOne(
        { _id: existing._id, ...effectiveTenantFilter },
        {
          $set: {
            fullName: safeFullName,
            phone: safePhone,
            status: 'inactive',
            ...(linkedUserId ? { userId: linkedUserId } : {})
          }
        },
        sessionOpt
      );
    }
    return existing;
  }

  // Ánh xạ chức danh HR -> chức danh Tổ Bếp (KitchenStaff enum)
  let mappedPosition = 'prep_cook';
  if (employee.position === 'head_chef') {
    mappedPosition = 'head_chef';
  } else if (employee.position === 'cleaner') {
    mappedPosition = 'cleaner';
  } else if (employee.position === 'chef') {
    if (existing && ['head_chef', 'sous_chef'].includes(existing.position)) {
      mappedPosition = existing.position;
    } else {
      const hasOtherHeadChef = await KitchenStaff.exists({
        ...effectiveTenantFilter,
        position: 'head_chef',
        status: 'active',
        ...(existing ? { _id: { $ne: existing._id } } : {})
      }).session(session || null);
      mappedPosition = hasOtherHeadChef ? 'sous_chef' : 'head_chef';
    }
  } else if (existing && ['storekeeper', 'dietitian', 'cleaner'].includes(existing.position)) {
    mappedPosition = existing.position;
  }

  const mappedStatus = employee.status === 'on_leave' ? 'on_leave' : 'active';

  if (existing) {
    let nextStaffCode = existing.staffCode;
    if (cleanCode && cleanCode !== existing.staffCode) {
      const codeCollision = await KitchenStaff.exists({
        ...effectiveTenantFilter,
        staffCode: cleanCode,
        _id: { $ne: existing._id }
      }).session(session || null);
      if (!codeCollision) {
        nextStaffCode = cleanCode;
      }
    }

    const updated = await KitchenStaff.findOneAndUpdate(
      { _id: existing._id, ...effectiveTenantFilter },
      {
        $set: {
          fullName: safeFullName,
          phone: safePhone,
          position: mappedPosition,
          status: mappedStatus,
          staffCode: nextStaffCode,
          ...(linkedUserId ? { userId: linkedUserId } : {})
        }
      },
      { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
    );
    return updated;
  }

  // Cấp mã staffCode không trùng trong phạm vi trường
  let finalStaffCode = cleanCode;
  if (finalStaffCode) {
    const taken = await KitchenStaff.exists({
      ...effectiveTenantFilter,
      staffCode: finalStaffCode
    }).session(session || null);
    if (taken) finalStaffCode = '';
  }
  if (!finalStaffCode) {
    const count = await KitchenStaff.countDocuments(effectiveTenantFilter).session(session || null);
    let seq = count + 1;
    while (
      await KitchenStaff.exists({
        ...effectiveTenantFilter,
        staffCode: `BEP-${String(seq).padStart(2, '0')}`
      }).session(session || null)
    ) {
      seq += 1;
    }
    finalStaffCode = `BEP-${String(seq).padStart(2, '0')}`;
  }

  const [created] = await KitchenStaff.create(
    [
      {
        ...(rawTenantId ? { tenantId: rawTenantId } : {}),
        ...(linkedUserId ? { userId: linkedUserId } : {}),
        fullName: safeFullName,
        staffCode: finalStaffCode,
        phone: safePhone,
        position: mappedPosition,
        shift: 'full_day',
        status: mappedStatus,
        // Mặc định "Chưa có giấy tờ" cho tới khi Bếp trưởng cập nhật chứng nhận thực tế
        foodSafetyCert: {
          certNumber: '',
          issuingOrganization: '',
          isValid: false
        },
        healthCheck: {
          result: '',
          hospital: ''
        }
      }
    ],
    sessionOpt
  );

  return created;
};

/**
 * Đồng bộ họ tên hiển thị của nhân sự sang các bảng tham chiếu nhúng tên (`Classroom.teachers`, `BiometricFaceProfile`, `AttendanceDevicePersonMapping`, `KitchenStaff`).
 */
const syncStaffDisplayNameReferences = async ({
  userId = null,
  employeeId = null,
  fullName = '',
  tenantFilter = {},
  session = null
} = {}) => {
  const cleanName = String(fullName || '').trim();
  if (!cleanName) return;
  const sessionOpt = session ? { session } : undefined;
  const tasks = [];

  const subjectIds = [userId, employeeId].filter((id) => id && mongoose.isValidObjectId(id));
  if (subjectIds.length > 0) {
    tasks.push(
      Classroom.updateMany(
        { 'teachers.teacherId': { $in: subjectIds }, ...tenantFilter },
        { $set: { 'teachers.$[elem].teacherName': cleanName } },
        { ...(sessionOpt || {}), arrayFilters: [{ 'elem.teacherId': { $in: subjectIds } }] }
      ),
      BiometricFaceProfile.updateMany(
        { subjectType: 'EMPLOYEE', subjectId: { $in: subjectIds }, ...tenantFilter },
        { $set: { fullName: cleanName } },
        sessionOpt
      ),
      AttendanceDevicePersonMapping.updateMany(
        {
          subjectType: 'EMPLOYEE',
          $or: [{ subjectId: { $in: subjectIds } }, ...(userId ? [{ userId }] : [])],
          ...tenantFilter
        },
        { $set: { 'metadata.displayName': cleanName } },
        sessionOpt
      )
    );
  }
  if (userId && mongoose.isValidObjectId(userId)) {
    tasks.push(
      KitchenStaff.updateMany(
        { userId, ...tenantFilter },
        { $set: { fullName: cleanName } },
        sessionOpt
      )
    );
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
};

/**
 * Khi hồ sơ `Employee` được gắn với tài khoản `User`, cập nhật ngược `userId` cho toàn bộ bản ghi sinh trắc học & máy chấm công của nhân viên đó.
 */
const backfillEmployeeBiometricUserLink = async ({
  employeeId,
  userId,
  tenantFilter = {},
  session = null
} = {}) => {
  if (!employeeId || !userId || !mongoose.isValidObjectId(employeeId) || !mongoose.isValidObjectId(userId)) {
    return;
  }
  const sessionOpt = session ? { session } : undefined;
  const Employee = require('../models/zone2_hr/Employee');
  const RawAttendanceEvent = require('../models/zone2_hr/RawAttendanceEvent');

  const [empDoc, existingMappings] = await Promise.all([
    Employee.findOne({ _id: employeeId, ...tenantFilter }).select('employeeCode fullName tenantId').session(session || null).lean(),
    AttendanceDevicePersonMapping.find({ subjectType: 'EMPLOYEE', subjectId: employeeId, ...tenantFilter })
      .select('externalPersonId')
      .session(session || null)
      .lean()
  ]);

  await Promise.all([
    AttendanceDevicePersonMapping.updateMany(
      { subjectType: 'EMPLOYEE', subjectId: employeeId, ...tenantFilter },
      { $set: { userId } },
      sessionOpt
    ),
    BiometricFaceProfile.updateMany(
      { subjectType: 'EMPLOYEE', subjectId: employeeId, ...tenantFilter },
      { $set: { linkedUserId: userId } },
      sessionOpt
    )
  ]);

  // Đồng bộ ngược các lượt quét mặt Hikvision trước thời điểm nhân viên được cấp tài khoản Web (userId: null)
  const extIds = new Set(existingMappings.map((m) => String(m.externalPersonId || '').trim()).filter(Boolean));
  if (empDoc?.employeeCode) {
    const rawCode = String(empDoc.employeeCode).trim();
    extIds.add(rawCode);
    extIds.add(rawCode.replace(/[^A-Za-z0-9]/g, ''));
  }

  if (extIds.size > 0) {
    const orphanEvents = await RawAttendanceEvent.find({
      userId: null,
      externalPersonId: { $in: [...extIds] },
      ...tenantFilter
    })
      .select('_id occurredAt tenantId')
      .session(session || null)
      .lean();

    if (orphanEvents.length > 0) {
      await RawAttendanceEvent.updateMany(
        { _id: { $in: orphanEvents.map((e) => e._id) } },
        {
          $set: {
            userId,
            subjectType: 'EMPLOYEE',
            mappingStatus: 'MAPPED',
            ...(empDoc?.fullName ? { employeeName: empDoc.fullName } : {})
          }
        },
        sessionOpt
      );

      // Khi giao dịch hiện tại hoàn tất, kích hoạt tính lại AttendanceRecord cho các ngày đã quét trước đó
      if (!session) {
        try {
          const { calculateAttendanceForUserDate } = require('./attendanceCalculationService');
          const { createTrustedTenantContext } = require('./tenantFilterService');
          const resolvedTenantId = empDoc?.tenantId || tenantFilter.tenantId || null;
          const trustedCtx = createTrustedTenantContext({
            tenantId: resolvedTenantId ? String(resolvedTenantId) : null,
            isLegacy: !resolvedTenantId
          });
          const distinctDates = [...new Set(orphanEvents.map((ev) => getWorkDate(ev.occurredAt)))];
          for (const d of distinctDates) {
            await calculateAttendanceForUserDate({
              userId,
              workDate: d,
              calculatedBy: 'admin',
              context: trustedCtx
            }).catch(() => {});
          }
        } catch {
          // Bỏ qua nếu module tính toán chưa sẵn sàng
        }
      }
    }
  }
};

/**
 * Đồng bộ hai chiều `Student.parents[].userId` khi tạo mới hoặc cập nhật liên kết con của tài khoản Phụ huynh.
 */
const syncParentStudentReverseLinks = async ({
  parentId,
  addedStudentIds = [],
  removedStudentIds = [],
  normPhone = '',
  normEmail = '',
  tenantFilter = {},
  session = null
} = {}) => {
  if (!parentId || !mongoose.isValidObjectId(parentId)) return;
  const sessionOpt = session ? { session } : undefined;

  if (removedStudentIds.length > 0) {
    await Student.updateMany(
      { _id: { $in: removedStudentIds }, 'parents.userId': parentId, ...tenantFilter },
      { $set: { 'parents.$[elem].userId': null } },
      { ...(sessionOpt || {}), arrayFilters: [{ 'elem.userId': parentId }] }
    );
  }

  if (addedStudentIds.length > 0) {
    const students = await Student.find({ _id: { $in: addedStudentIds }, ...tenantFilter })
      .select('_id parents')
      .session(session || null);

    const bulkOps = [];
    for (const st of students) {
      if (!Array.isArray(st.parents) || st.parents.length === 0) continue;
      let matchedAny = false;
      const nextParents = st.parents.map((p) => {
        const plain = p?.toObject ? p.toObject() : { ...p };
        const pPhone = String(plain.phone || '').replace(/\D/g, '');
        const pEmail = String(plain.email || '').trim().toLowerCase();
        const phoneMatch = normPhone && pPhone && pPhone === normPhone.replace(/\D/g, '');
        const emailMatch = normEmail && pEmail && pEmail === normEmail;
        if (phoneMatch || emailMatch) {
          plain.userId = parentId;
          matchedAny = true;
        }
        return plain;
      });
      if (!matchedAny && nextParents[0] && !nextParents[0].userId) {
        nextParents[0].userId = parentId;
        matchedAny = true;
      }
      if (matchedAny) {
        bulkOps.push({
          updateOne: {
            filter: { _id: st._id, ...tenantFilter },
            update: { $set: { parents: nextParents } }
          }
        });
      }
    }
    if (bulkOps.length > 0) {
      await Student.bulkWrite(bulkOps, sessionOpt);
    }
  }
};

module.exports = {
  cleanupStaffOperationalAssignments,
  syncEmployeeToKitchenStaffIfApplicable,
  syncStaffDisplayNameReferences,
  backfillEmployeeBiometricUserLink,
  syncParentStudentReverseLinks
};
