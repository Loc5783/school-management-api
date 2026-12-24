const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const { formatChildLabel } = require('../utils/childNameFormatter');
const mongoose = require('mongoose');
const { publishCampusRealtimeEvent } = require('../services/realtimeCampusEventHubService');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const StudentLeaveRequest = require('../models/zone3_school/StudentLeaveRequest');
const Notification = require('../models/zone1_system/Notification');
const User = require('../models/zone1_system/User');
const Student = require('../models/zone3_school/Student');
const Classroom = require('../models/zone3_school/Classroom');
const {
    canAccessStudent,
    canAccessStudentAsync,
    isParent,
    isValidStudentId
} = require('../services/studentAccessService');
const {
    assertTenantContext,
    buildTenantFilter,
    resolveTenantContext
} = require('../services/tenantFilterService');
const {
    canAccessClassroom,
    getTeacherClassroomIds,
    hasSchoolWideReadAccess,
    hasSchoolWideReadAccessAsync
} = require('../services/schoolDataAccessService');
const {
    MAIN_CAMPUS_CODE,
    findCampusInTenant,
    getReqCampusContext,
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    assertCampusWriteAccess,
    getScopedClassroomIds
} = require('../services/campusScopeService');
const { isValidObjectId } = require('../utils/idValidation');
const {
    DEFAULT_SCHOOL_TIMEZONE,
    createDateTime,
    getWorkDate,
    getWorkDateRange,
    addWorkDays,
    isValidWorkDate
} = require('../utils/dateHelpers');
const { runStudentTransaction } = require('../services/studentCoreService');

const getTodayRange = () => getWorkDateRange(
    getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE),
    DEFAULT_SCHOOL_TIMEZONE
);

const parseWorkDate = (value) => {
    if (typeof value !== 'string' || !value.trim()) return null;
    if (isValidWorkDate(value)) return value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;

    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime())
        ? null
        : getWorkDate(parsed, DEFAULT_SCHOOL_TIMEZONE);
};

const isDuplicateKeyError = (error) => error?.code === 11000;
const SCHOOL_WIDE_ATTENDANCE_ROLES = new Set(['admin', 'principal']);

/**
 * Xác định mã phân hiệu chuẩn (`campusCode`) của lớp học để kiểm tra chốt sổ bếp độc lập từng phân hiệu.
 */
const resolveClassroomCampusCode = (classroom, tenant = null) => {
    const rawCode = String(classroom?.campusCode || '').trim().toUpperCase();
    if (rawCode) return rawCode;
    const rawName = String(classroom?.campus || '').trim();
    if (!rawName || rawName.toLowerCase() === 'cơ sở chính') return MAIN_CAMPUS_CODE;
    const matched = findCampusInTenant(tenant, rawName);
    return matched ? matched.code : rawName.toUpperCase();
};

/**
 * Sinh điều kiện lọc `KitchenDayClosing` theo đúng phân hiệu của lớp học sinh
 * để chốt sổ bếp Phân hiệu A không khóa điểm danh của Phân hiệu B.
 */
const buildKitchenDayClosingFilter = (tenantFilter, dateCondition, clsCampusCode = MAIN_CAMPUS_CODE) => {
    const normCode = String(clsCampusCode || MAIN_CAMPUS_CODE).trim().toUpperCase() || MAIN_CAMPUS_CODE;
    if (normCode === MAIN_CAMPUS_CODE) {
        return {
            ...tenantFilter,
            dateKey: dateCondition,
            isClosed: { $ne: false },
            $or: [
                { campusCode: MAIN_CAMPUS_CODE },
                { campusCode: { $in: ['', null] } }
            ]
        };
    }
    return {
        ...tenantFilter,
        dateKey: dateCondition,
        isClosed: { $ne: false },
        campusCode: normCode
    };
};

const isTeacherDirectlyAssignedToClassroom = (user, classroom) => {
    if (user?.role !== 'teacher' || !user?._id || !classroom) return false;
    const uid = String(user._id);
    if (classroom.homeroomTeacherId && String(classroom.homeroomTeacherId) === uid) return true;
    return Array.isArray(classroom.teachers) && classroom.teachers.some((t) => String(t?.teacherId || '') === uid);
};

/**
 * Kiểm tra quyền thao tác/đọc trên một lớp học theo phạm vi phân hiệu của người dùng (bỏ qua với `parent`
 * và cho phép giáo viên đã được cấp Toàn trường điều động đứng lớp liên cơ sở).
 */
const assertNonParentClassroomCampus = (req, classroom) => {
    if (!req?.user || isParent(req.user) || !classroom) return;
    if (isTeacherDirectlyAssignedToClassroom(req.user, classroom)) return;
    if (getReqCampusContext(req).isBranchLocked) {
        assertCampusWriteAccess(req, classroom.campusCode || classroom.campus);
    }
};

const formatWorkDateVi = (dateValue) => {
    const raw = String(dateValue || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        const [y, m, d] = raw.split('-');
        return `${d}/${m}/${y}`;
    }
    const parsed = new Date(dateValue);
    if (!Number.isNaN(parsed.getTime())) {
        const ymd = getWorkDate(parsed, DEFAULT_SCHOOL_TIMEZONE);
        if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
            const [y, m, d] = ymd.split('-');
            return `${d}/${m}/${y}`;
        }
    }
    return raw;
};

const buildClosedAccountingPeriodMessage = (dateKeyOrMonth) => {
    const ym = String(dateKeyOrMonth || '').slice(0, 7);
    const [y, m] = ym.split('-');
    const mmYyyy = y && m ? `${m}/${y}` : ym;
    return `Kỳ kế toán tháng ${mmYyyy} đã khóa sổ nên không thể chỉnh sửa điểm danh.`;
};

const buildKitchenDayClosedMessage = (dateKey) =>
    `Sổ suất ăn Bếp ngày ${formatWorkDateVi(dateKey)} đã chốt (đã chốt suất ăn Bếp cuối ngày) nên không thể thay đổi điểm danh. Vui lòng liên hệ Ban Giám hiệu nếu cần điều chỉnh.`;

const isKitchenDayClosedForDate = async (dateKey, tenantFilter, clsCampusCode = MAIN_CAMPUS_CODE) => {
    const KitchenDayClosing = require('../models/zone5_nutrition/KitchenDayClosing');
    return Boolean(
        await KitchenDayClosing.findOne(
            buildKitchenDayClosingFilter(tenantFilter, dateKey, clsCampusCode)
        )
            .select('_id')
            .lean()
    );
};

const isMealPresentStatus = (statusVal) => statusVal === 'present' || statusVal === 'late';

/**
 * Nếu lớp đã chốt Báo Bếp buổi sáng (`MealServing.teacherReportedAt != null`) mà Giáo viên / Quản lý cập nhật
 * biến động sĩ số đi học / nghỉ học trước khi Bếp khóa sổ cuối ngày, bắn thông báo cảnh báo tức thời sang Bếp (`chef`).
 */
const notifyChefIfMorningMealReported = async ({
    classroomId,
    className = '',
    dateKey,
    changeSummary = '',
    actorUser,
    tenantFilter = {},
    tenantId = null
}) => {
    try {
        if (!classroomId || !dateKey) return;
        const effectiveTenantId = tenantId || actorUser?.tenantId || null;
        if (effectiveTenantId) {
            publishCampusRealtimeEvent(effectiveTenantId, {
                type: 'KITCHEN_SERVING_SYNC',
                category: 'KITCHEN_SERVING_SYNC',
                tone: 'info',
                title: 'Đồng bộ sĩ số báo Bếp',
                message: `Lớp ${className || 'học'} vừa cập nhật điểm danh ngày ${formatWorkDateVi(dateKey)}.`,
                className: className || ''
            });
        }
        const MealServing = require('../models/zone5_nutrition/MealServing');
        const mealReport = await MealServing.findOne({
            ...tenantFilter,
            classroomId,
            dateKey,
            teacherReportedAt: { $ne: null }
        })
            .select('_id className reportedPresentCount teacherReportedAt')
            .lean();
        if (!mealReport) return;

        const { start, end } = getWorkDateRange(dateKey, DEFAULT_SCHOOL_TIMEZONE);
        const [livePresentCount, chefs] = await Promise.all([
            StudentAttendance.countDocuments({
                ...tenantFilter,
                classroomId,
                status: { $in: ['present', 'late'] },
                $or: [
                    { attendanceDateKey: dateKey },
                    { attendDate: { $gte: start, $lt: end } }
                ]
            }),
            User.find({
                ...tenantFilter,
                role: 'chef',
                status: 'active',
                ...(actorUser?._id ? { _id: { $ne: actorUser._id } } : {})
            })
                .select('_id')
                .lean()
        ]);

        if (!chefs.length) return;

        const resolvedClassName = className || mealReport.className || 'Lớp học';
        const actorLabel = actorUser?.profile?.fullName || actorUser?.username || 'Giáo viên lớp';
        const detailText = changeSummary ? ` (${changeSummary})` : '';

        await Notification.insertMany(
            chefs.map((chef) => ({
                ...(effectiveTenantId ? { tenantId: effectiveTenantId } : {}),
                recipientId: chef._id,
                title: `Biến động suất ăn sau giờ Báo Bếp: ${resolvedClassName}`,
                message: `${actorLabel} vừa cập nhật điểm danh lớp ${resolvedClassName} ngày ${formatWorkDateVi(dateKey)}${detailText}. Sĩ số có mặt hiện tại: ${livePresentCount} bé (đã Báo Bếp sáng: ${mealReport.reportedPresentCount ?? 0} bé).`,
                type: 'warning',
                link: '/kitchen',
                createdBy: actorUser?._id || null,
                metadata: {
                    classroomId,
                    dateKey,
                    livePresentCount,
                    reportedPresentCount: mealReport.reportedPresentCount ?? 0,
                    mealServingId: mealReport._id
                }
            }))
        );
    } catch (err) {
        logUnexpectedControllerError('Không thể gửi thông báo biến động suất ăn sang bộ phận Bếp:', err.message);
    }
};

/**
 * Tìm danh sách User._id của Giáo viên chủ nhiệm & đồng phụ trách lớp đang hoạt động.
 */
const resolveActiveClassTeacherIds = async (classroomId, tenantFilter = {}, excludeUserId = null) => {
    if (!classroomId || !isValidObjectId(classroomId)) return [];
    const cls = await Classroom.findOne({ _id: classroomId, ...tenantFilter })
        .select('homeroomTeacherId teachers')
        .lean();
    if (!cls) return [];
    const rawIds = [
        cls.homeroomTeacherId,
        ...((cls.teachers || []).map((t) => t?.teacherId))
    ].filter(Boolean);
    if (!rawIds.length) return [];
    const activeTeachers = await User.find({
        ...tenantFilter,
        _id: { $in: rawIds },
        status: 'active'
    })
        .select('_id')
        .lean();
    return [...new Set(activeTeachers.map((u) => String(u._id)))].filter(
        (uid) => !excludeUserId || uid !== String(excludeUserId)
    );
};

const getWeekdayDateKeys = (startDate, endDate) => {
    const dates = [];
    for (let date = startDate; date <= endDate; date = addWorkDays(date, 1)) {
        const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
        if (weekday !== 0 && weekday !== 6) dates.push(date);
    }
    return dates;
};

const canReadLeaveRequests = async (user, classroomId, context) => (
    SCHOOL_WIDE_ATTENDANCE_ROLES.has(user?.role)
    || (user?.role === 'teacher' && await canAccessClassroom(user, classroomId, context))
);

const attendanceStatusText = { present: 'có mặt', late: 'đi muộn', absent: 'vắng mặt', absent_permission: 'nghỉ có phép' };
const notifyParentsOfAttendance = async (attendance, actorId, context) => {
    if (!attendance?._id || !attendance?.studentId) return;
    const tenantFilter = buildTenantFilter(context || { user: { _id: actorId } });
    const tenantId = context?.tenantId || context?.user?.tenantId || attendance.tenantId || null;
    const parents = await User.find({
        role: 'parent', status: 'active', 'parentInfo.studentIds': attendance.studentId,
        ...tenantFilter
    }).select('_id').lean();
    if (!parents.length) return;
    const statusText = attendanceStatusText[attendance.status] || attendance.status;
    const eventKey = `${attendance._id}:${attendance.status}`;
    const formattedDate = formatWorkDateVi(attendance.attendanceDateKey || attendance.attendDate);
    await Promise.all(parents.map((parent) => Notification.updateOne(
        { recipientId: parent._id, 'metadata.attendanceEventKey': eventKey, ...(tenantId ? { tenantId } : {}) },
        {
            $setOnInsert: {
                ...(tenantId ? { tenantId } : {}),
                recipientId: parent._id,
                title: `Điểm danh: ${attendance.studentName}`,
                message: `${attendance.studentName} được ghi nhận ${statusText} ngày ${formattedDate}.`,
                type: 'attendance', link: '/parent-portal', createdBy: actorId,
                metadata: { attendanceId: attendance._id, studentId: attendance.studentId, status: attendance.status, attendanceEventKey: eventKey }
            }
        },
        { upsert: true }
    )));
};

// Check-in tự động bằng mã thẻ hoặc mã hồ sơ khuôn mặt từ thiết bị/dịch vụ nhận diện.
const automaticCheckIn = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        const { identifier, method = 'card' } = req.body;
        if (!identifier || !['card', 'face', 'qr'].includes(method)) {
            return res.status(400).json({ message: 'Cần gửi identifier và method hợp lệ (card, face hoặc qr)' });
        }

        const rawVal = String(identifier).trim();
        const upperVal = rawVal.toUpperCase();
        const orQueries = method === 'face'
            ? [{ faceProfileId: rawVal }, { studentCode: { $in: [rawVal, upperVal] } }]
            : [{ attendanceCardId: upperVal }, { studentCode: { $in: [rawVal, upperVal] } }];

        const student = await Student.findOne({ $or: orQueries, status: 'enrolled', ...tenantFilter });
        if (!student) {
            return res.status(404).json({ message: 'Không tìm thấy học sinh đã đăng ký mã thẻ / mã học sinh này' });
        }

        const classroom = await Classroom.findOne({ _id: student.classroomId, ...tenantFilter });
        if (!classroom) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học của học sinh' });
        }
        assertNonParentClassroomCampus(req, classroom);

        if (req.user.role === 'teacher' && !await canAccessClassroom(req.user, student.classroomId, req)) {
            return res.status(403).json({ message: 'Bạn không có quyền điểm danh học sinh ngoài lớp được phân công' });
        }

        const now = new Date();
        const workDate = getWorkDate(now, DEFAULT_SCHOOL_TIMEZONE);
        const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
        const closedPeriod = await AccountingPeriod.exists({
            month: String(workDate).slice(0, 7),
            status: 'closed',
            ...tenantFilter
        });
        if (closedPeriod) {
            return res.status(409).json({ message: buildClosedAccountingPeriodMessage(workDate) });
        }
        const clsCampusCode = resolveClassroomCampusCode(classroom, req.tenant);
        if (await isKitchenDayClosedForDate(workDate, tenantFilter, clsCampusCode)) {
            return res.status(409).json({ message: buildKitchenDayClosedMessage(workDate) });
        }

        const { start, end } = getWorkDateRange(workDate, DEFAULT_SCHOOL_TIMEZONE);
        const existing = await StudentAttendance.findOne({
            studentId: student._id,
            $or: [{ attendanceDateKey: workDate }, { attendDate: { $gte: start, $lt: end } }],
            ...tenantFilter
        });
        if (existing && ['present', 'late'].includes(existing.status)) {
            return res.status(200).json({
                message: `${student.fullName} đã được điểm danh hôm nay`,
                alreadyCheckedIn: true,
                data: existing
            });
        }

        let lateCutoff = createDateTime(workDate, '08:00', DEFAULT_SCHOOL_TIMEZONE);
        if (tenantContext.tenantId) {
            const Tenant = require('../models/zone1_system/Tenant');
            const tDoc = await Tenant.findById(tenantContext.tenantId).select('config').lean();
            const schoolSettings = tDoc?.config?.schoolSettings;
            if (schoolSettings?.standardCheckInTime && /^\d{2}:\d{2}$/.test(String(schoolSettings.standardCheckInTime))) {
                const baseStart = createDateTime(workDate, String(schoolSettings.standardCheckInTime), DEFAULT_SCHOOL_TIMEZONE);
                const grace = Math.max(0, Math.min(180, Number(schoolSettings.lateGraceMinutes ?? 0) || 0));
                lateCutoff = new Date(baseStart.getTime() + grace * 60000);
            }
        }
        const computedStatus = now.getTime() > lateCutoff.getTime() ? 'late' : 'present';

        const attendance = existing
            ? await StudentAttendance.findOneAndUpdate(
                { _id: existing._id, ...tenantFilter },
                {
                    $set: {
                        status: computedStatus,
                        checkInTime: now,
                        attendanceMethod: method,
                        recordedBy: req.user._id,
                        recordedByName: req.user.profile?.fullName || req.user.username
                    }
                },
                { returnDocument: 'after' }
            )
            : await StudentAttendance.create({
                tenantId: tenantContext.tenantId || null,
                studentId: student._id,
                studentName: student.fullName,
                classroomId: student.classroomId,
                className: classroom.name,
                attendDate: start,
                attendanceDateKey: workDate,
                status: computedStatus,
                checkInTime: now,
                attendanceMethod: method,
                recordedBy: req.user._id,
                recordedByName: req.user.profile?.fullName || req.user.username
            });
        await notifyParentsOfAttendance(attendance, req.user._id, req);
        await notifyChefIfMorningMealReported({
            classroomId: student.classroomId,
            className: classroom.name,
            dateKey: workDate,
            changeSummary: `${student.fullName} điểm danh tự động (${computedStatus === 'late' ? 'Đi muộn' : 'Có mặt'})`,
            actorUser: req.user,
            tenantFilter,
            tenantId: tenantContext.tenantId || null
        });

        return res.status(201).json({
            message: `Đã điểm danh ${student.fullName}`,
            alreadyCheckedIn: false,
            data: attendance
        });
    } catch (err) {
        if (isDuplicateKeyError(err)) {
            return res.status(409).json({ message: 'Học sinh đã có bản ghi điểm danh trong ngày' });
        }
        if (err.statusCode) {
            return res.status(err.statusCode).json({ message: err.message, success: false });
        }
        logUnexpectedControllerError(err);
        return res.status(500).json({ message: 'Không thể xử lý điểm danh tự động' });
    }
};

// Điểm danh một học sinh
const createAttendance = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        const { studentId, status, checkInTime, checkOutTime, pickerName, note } = req.body;

        if (!isValidStudentId(studentId)) {
            return res.status(400).json({ message: 'ID học sinh không hợp lệ' });
        }

        // Kiểm tra học sinh tồn tại và đang theo học trong đúng tenant
        const student = await Student.findOne({ _id: studentId, ...tenantFilter });
        if (!student) {
            return res.status(404).json({ message: 'Không tìm thấy học sinh' });
        }
        if (student.status !== 'enrolled') {
            return res.status(409).json({ message: 'Chỉ có thể điểm danh học sinh đang theo học tại trường' });
        }

        if (req.user.role === 'teacher' && !await canAccessClassroom(req.user, student.classroomId, req)) {
            return res.status(403).json({ message: 'Bạn không có quyền điểm danh học sinh ngoài lớp được phân công' });
        }

        // Lấy classroom trong đúng tenant
        const classroom = await Classroom.findOne({ _id: student.classroomId, ...tenantFilter });
        if (!classroom) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học' });
        }
        assertNonParentClassroomCampus(req, classroom);

        const workDate = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
        const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
        const closedPeriod = await AccountingPeriod.exists({
            month: String(workDate).slice(0, 7),
            status: 'closed',
            ...tenantFilter
        });
        if (closedPeriod) {
            return res.status(409).json({ message: buildClosedAccountingPeriodMessage(workDate) });
        }
        const clsCampusCode = resolveClassroomCampusCode(classroom, req.tenant);
        if (await isKitchenDayClosedForDate(workDate, tenantFilter, clsCampusCode)) {
            return res.status(409).json({ message: buildKitchenDayClosedMessage(workDate) });
        }
        const { start, end } = getWorkDateRange(workDate, DEFAULT_SCHOOL_TIMEZONE);
        const existing = await StudentAttendance.findOne({
            studentId: student._id,
            $or: [{ attendanceDateKey: workDate }, { attendDate: { $gte: start, $lt: end } }],
            ...tenantFilter
        });
        if (existing) {
            return res.status(409).json({ message: 'Học sinh đã có bản ghi điểm danh hôm nay', data: existing });
        }

        const resolvedStatus = status || 'present';
        const resolvedCheckInTime = checkInTime || (['present', 'late'].includes(resolvedStatus) ? new Date() : null);

        // Tạo bản ghi điểm danh
        const attendance = new StudentAttendance({
            tenantId: tenantContext.tenantId || null,
            studentId,
            studentName: student.fullName,
            classroomId: student.classroomId,
            className: classroom.name,
            attendDate: start,
            attendanceDateKey: workDate,
            status: resolvedStatus,
            checkInTime: resolvedCheckInTime,
            attendanceMethod: 'manual',
            checkOutTime,
            pickerName,
            note,
            recordedBy: req.user._id,
            recordedByName: req.user.profile?.fullName || req.user.username
        });

        await attendance.save();
        await notifyParentsOfAttendance(attendance, req.user._id, req);
        if (isMealPresentStatus(resolvedStatus)) {
            await notifyChefIfMorningMealReported({
                classroomId: student.classroomId,
                className: classroom.name,
                dateKey: workDate,
                changeSummary: `bổ sung điểm danh có mặt cho ${formatChildLabel(student.fullName)}`,
                actorUser: req.user,
                tenantFilter,
                tenantId: tenantContext.tenantId || null
            });
        }

        res.status(201).json({
            message: 'Điểm danh thành công',
            data: attendance
        });
    } catch (err) {
        if (isDuplicateKeyError(err)) {
            return res.status(409).json({ message: 'Học sinh đã có bản ghi điểm danh trong ngày' });
        }
        if (err.statusCode) {
            return res.status(err.statusCode).json({ message: err.message, success: false });
        }
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// Điểm danh nhiều học sinh cùng lúc (theo lớp)
const createBulkAttendance = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        const { classroomId, attendDate, records } = req.body;
        // records: [{ studentId, status, checkInTime, note }]

        if (!Array.isArray(records) || records.length === 0) {
            return res.status(400).json({ message: 'Cần gửi ít nhất một bản ghi điểm danh' });
        }

        const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
        const workDate = attendDate
            ? parseWorkDate(String(attendDate))
            : todayKey;
        if (!workDate) {
            return res.status(400).json({ message: 'Ngày điểm danh không hợp lệ' });
        }
        if (workDate > todayKey) {
            return res.status(400).json({ message: 'Không thể điểm danh trước cho ngày trong tương lai' });
        }

        if (!isValidObjectId(classroomId)) {
            return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
        }

        // Kiểm tra lớp thuộc tenant & phân hiệu
        const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter });
        if (!classroom) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học' });
        }
        assertNonParentClassroomCampus(req, classroom);

        if (req.user.role === 'teacher' && !await canAccessClassroom(req.user, classroomId, req)) {
            return res.status(403).json({ message: 'Bạn không có quyền điểm danh lớp này' });
        }

        const studentIds = records.map((record) => record?.studentId);
        if (studentIds.some((studentId) => !isValidStudentId(studentId))) {
            return res.status(400).json({ message: 'Danh sách học sinh chứa ID không hợp lệ' });
        }

        const uniqueStudentIds = [...new Set(studentIds.map(String))];
        if (uniqueStudentIds.length !== studentIds.length) {
            return res.status(400).json({ message: 'Không được gửi trùng học sinh trong một lần điểm danh' });
        }

        const students = await Student.find({
            _id: { $in: uniqueStudentIds },
            classroomId,
            status: 'enrolled',
            ...tenantFilter
        }).select('fullName classroomId');

        if (students.length !== uniqueStudentIds.length) {
            return res.status(400).json({ message: 'Mỗi học sinh phải đang theo học và thuộc đúng lớp được điểm danh' });
        }

        const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
        const closedBulkPeriod = await AccountingPeriod.exists({
            month: String(workDate).slice(0, 7),
            status: 'closed',
            ...tenantFilter
        });
        if (closedBulkPeriod) {
            return res.status(409).json({
                message: buildClosedAccountingPeriodMessage(workDate)
            });
        }
        const clsCampusCode = resolveClassroomCampusCode(classroom, req.tenant);
        if (await isKitchenDayClosedForDate(workDate, tenantFilter, clsCampusCode)) {
            return res.status(409).json({
                message: buildKitchenDayClosedMessage(workDate)
            });
        }

        const { start: workDateStart, end: workDateEnd } = getWorkDateRange(workDate, DEFAULT_SCHOOL_TIMEZONE);
        const upsertExisting = req.body?.upsertExisting === true;
        const existingRecords = await StudentAttendance.find({
            studentId: { $in: uniqueStudentIds },
            $or: [
                { attendanceDateKey: workDate },
                { attendDate: { $gte: workDateStart, $lt: workDateEnd } }
            ],
            ...tenantFilter
        });
        const existingByStudentId = new Map(existingRecords.map((rec) => [rec.studentId.toString(), rec]));
        const studentsById = new Map(students.map((student) => [student._id.toString(), student]));
        const savedAt = workDate < todayKey
            ? createDateTime(workDate, '07:30', DEFAULT_SCHOOL_TIMEZONE)
            : new Date();
        const actorDisplayName = req.user.profile?.fullName || req.user.username;

        // Kiểm tra các học sinh đã bàn giao đón trả trẻ nếu cô giáo chuyển sang vắng mặt trong chế độ lưu gộp
        let confirmedPickupStudentIds = new Set();
        if (upsertExisting && existingByStudentId.size > 0) {
            const PickupRecord = require('../models/zone3_school/PickupRecord');
            const confirmedPickups = await PickupRecord.find({
                studentId: { $in: uniqueStudentIds },
                pickupDate: workDate,
                status: 'confirmed',
                ...tenantFilter
            }).select('studentId').lean();
            confirmedPickupStudentIds = new Set(confirmedPickups.map((p) => String(p.studentId)));
        }

        const bulkOps = [];
        const notifyTargets = [];
        let mealCountChangedCount = 0;

        for (const record of records) {
            const sid = record.studentId.toString();
            const student = studentsById.get(sid);
            if (!student) continue;
            const existing = existingByStudentId.get(sid);
            const rowStatus = record.status || 'present';
            const cleanNote = record.note !== undefined ? String(record.note || '') : undefined;

            if (!existing) {
                if (isMealPresentStatus(rowStatus)) {
                    mealCountChangedCount += 1;
                }
                const rowCheckInTime = record.checkInTime || (['present', 'late'].includes(rowStatus) ? savedAt : null);
                bulkOps.push({
                    updateOne: {
                        filter: {
                            ...(tenantContext.tenantId ? { tenantId: tenantContext.tenantId } : {}),
                            studentId: student._id,
                            attendanceDateKey: workDate
                        },
                        update: {
                            $setOnInsert: {
                                tenantId: tenantContext.tenantId || null,
                                studentId: student._id,
                                studentName: student.fullName,
                                classroomId: student.classroomId,
                                className: classroom.name,
                                attendDate: workDateStart,
                                attendanceDateKey: workDate,
                                status: rowStatus,
                                checkInTime: rowCheckInTime,
                                attendanceMethod: 'manual',
                                ...(cleanNote !== undefined ? { note: cleanNote } : {}),
                                recordedBy: req.user._id,
                                recordedByName: actorDisplayName
                            }
                        },
                        upsert: true
                    }
                });
                notifyTargets.push({ studentId: student._id, statusChanged: true });
            } else if (upsertExisting) {
                if (['absent', 'absent_permission'].includes(rowStatus) && confirmedPickupStudentIds.has(sid)) {
                    return res.status(409).json({
                        message: `${formatChildLabel(student.fullName, { capitalizePrefix: true })} đã được bàn giao trả trẻ trong ngày nên không thể chuyển sang trạng thái vắng mặt.`
                    });
                }
                const setPayload = {
                    status: rowStatus,
                    recordedBy: req.user._id,
                    recordedByName: actorDisplayName
                };
                if (cleanNote !== undefined) {
                    setPayload.note = cleanNote;
                }
                if (['present', 'late'].includes(rowStatus)) {
                    if (!existing.checkInTime) {
                        setPayload.checkInTime = record.checkInTime || savedAt;
                    }
                    // Bảo toàn tuyệt đối checkInTime, checkOutTime và attendanceMethod ('face'/'card') nếu bé đã quét ở cổng
                } else if (['absent', 'absent_permission'].includes(rowStatus)) {
                    setPayload.checkInTime = null;
                    setPayload.checkOutTime = null;
                    setPayload.attendanceMethod = 'manual';
                }

                const statusChanged = existing.status !== rowStatus;
                const noteChanged = cleanNote !== undefined && (existing.note || '') !== cleanNote;
                if (statusChanged || noteChanged) {
                    bulkOps.push({
                        updateOne: {
                            filter: { _id: existing._id, ...tenantFilter },
                            update: { $set: setPayload }
                        }
                    });
                    if (statusChanged) {
                        notifyTargets.push({ studentId: student._id, statusChanged: true });
                        if (isMealPresentStatus(existing.status) !== isMealPresentStatus(rowStatus)) {
                            mealCountChangedCount += 1;
                        }
                    }
                }
            } else if (cleanNote && !existing.note) {
                // Nếu bé vừa quét mặt tại cổng sát nút trước khi cô bấm Lưu (chưa kịp qua SSE), vẫn giữ lại ghi chú sức khỏe cô vừa nhập
                bulkOps.push({
                    updateOne: {
                        filter: { _id: existing._id, ...tenantFilter },
                        update: { $set: { note: cleanNote } }
                    }
                });
            }
        }

        if (bulkOps.length === 0) {
            return res.status(200).json({ message: 'Các học sinh này đã có bản ghi điểm danh trong ngày', data: [] });
        }

        await StudentAttendance.bulkWrite(bulkOps, { ordered: false });

        const touchedStudentIds = notifyTargets.length > 0
            ? notifyTargets.map((t) => t.studentId)
            : uniqueStudentIds;
        const savedDocs = await StudentAttendance.find({
            studentId: { $in: uniqueStudentIds },
            $or: [
                { attendanceDateKey: workDate },
                { attendDate: { $gte: workDateStart, $lt: workDateEnd } }
            ],
            ...tenantFilter
        });

        const notifySet = new Set(notifyTargets.map((t) => String(t.studentId)));
        const docsToNotify = savedDocs.filter((doc) => notifySet.has(String(doc.studentId)));
        if (docsToNotify.length > 0) {
            await Promise.all(docsToNotify.map((attendance) => notifyParentsOfAttendance(attendance, req.user._id, req)));
        }
        if (mealCountChangedCount > 0) {
            await notifyChefIfMorningMealReported({
                classroomId: classroom._id,
                className: classroom.name,
                dateKey: workDate,
                changeSummary: `thay đổi sĩ số ăn của ${mealCountChangedCount} học sinh`,
                actorUser: req.user,
                tenantFilter,
                tenantId: tenantContext.tenantId || null
            });
        }

        const newlyCreatedOrUpdated = upsertExisting
            ? savedDocs
            : savedDocs.filter((doc) => !existingByStudentId.has(String(doc.studentId)) || touchedStudentIds.some((id) => String(id) === String(doc.studentId)));

        res.status(201).json({
            message: `Điểm danh thành công ${newlyCreatedOrUpdated.length} học sinh`,
            data: newlyCreatedOrUpdated
        });
    } catch (err) {
        if (isDuplicateKeyError(err)) {
            return res.status(409).json({ message: 'Bản ghi điểm danh đã được tạo bởi một yêu cầu khác' });
        }
        if (err.statusCode) {
            return res.status(err.statusCode).json({ message: err.message, success: false });
        }
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// Lấy danh sách điểm danh theo học sinh
const getAttendanceByStudent = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        const { studentId } = req.params;
        const { startDate, endDate } = req.query;

        if (!isValidStudentId(studentId)) {
            return res.status(400).json({ message: 'ID học sinh không hợp lệ' });
        }

        // Kiểm tra học sinh trong đúng tenant
        const student = await Student.findOne({ _id: studentId, ...tenantFilter }).select('classroomId tenantId fullName');
        if (!student) {
            return res.status(404).json({ message: 'Không tìm thấy học sinh' });
        }

        if (isParent(req.user)) {
            if (!canAccessStudent(req.user, student, req)) {
                return res.status(403).json({ message: 'Bạn không có quyền xem dữ liệu điểm danh của học sinh này' });
            }
        } else {
            if (student.classroomId) {
                const studentCls = await Classroom.findOne({ _id: student.classroomId, ...tenantFilter })
                    .select('campus campusCode')
                    .lean();
                assertNonParentClassroomCampus(req, studentCls);
            } else if (getReqCampusContext(req).isBranchLocked && !getReqCampusContext(req).isMainCampus) {
                return res.status(403).json({ message: 'Tài khoản phân hiệu không có quyền xem học sinh chưa xếp lớp thuộc Cơ sở chính' });
            }
            if (req.user.role === 'teacher') {
                if (!await canAccessClassroom(req.user, student.classroomId, req)) {
                    return res.status(403).json({ message: 'Bạn không có quyền xem dữ liệu điểm danh của học sinh này' });
                }
            } else if (!await hasSchoolWideReadAccessAsync(req.user, req)) {
                return res.status(403).json({ message: 'Bạn không có quyền xem dữ liệu điểm danh' });
            }
        }

        const startWorkDate = startDate ? parseWorkDate(startDate) : null;
        const endWorkDate = endDate ? parseWorkDate(endDate) : null;
        if ((startDate && !startWorkDate) || (endDate && !endWorkDate) || (startWorkDate && endWorkDate && startWorkDate > endWorkDate)) {
            return res.status(400).json({ message: 'startDate và endDate phải là ngày hợp lệ' });
        }

        const filter = { studentId: student._id, ...tenantFilter };
        if (startWorkDate || endWorkDate) {
            filter.attendDate = {};
            if (startWorkDate) filter.attendDate.$gte = getWorkDateRange(startWorkDate, DEFAULT_SCHOOL_TIMEZONE).start;
            if (endWorkDate) filter.attendDate.$lt = getWorkDateRange(endWorkDate, DEFAULT_SCHOOL_TIMEZONE).end;
        }

        const records = await StudentAttendance.find(filter)
            .sort({ attendDate: -1 })
            .limit(100)
            .lean(); // Giới hạn 100 bản ghi gần nhất và đọc nhẹ bộ nhớ

        res.json({
            message: 'Lấy lịch sử điểm danh thành công',
            data: records
        });
    } catch (err) {
        if (err.statusCode) {
            return res.status(err.statusCode).json({ message: err.message, success: false });
        }
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// Lấy danh sách điểm danh theo lớp (theo ngày)
const getAttendanceByClass = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        if (isParent(req.user)) {
            return res.status(403).json({ message: 'Phụ huynh không có quyền xem điểm danh theo lớp' });
        }

        const { classroomId } = req.params;
        const { date } = req.query;

        if (!isValidObjectId(classroomId)) {
            return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
        }

        const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter });
        if (!classroom) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học' });
        }
        assertNonParentClassroomCampus(req, classroom);

        if (req.user.role === 'teacher' && !await canAccessClassroom(req.user, classroomId, req)) {
            return res.status(403).json({ message: 'Bạn không có quyền xem điểm danh lớp này' });
        }

        if (req.user.role !== 'teacher' && !hasSchoolWideReadAccess(req.user)) {
            return res.status(403).json({ message: 'Bạn không có quyền xem dữ liệu điểm danh' });
        }

        const filter = { classroomId: classroom._id, ...tenantFilter };
        let targetDateKey = '';
        if (date) {
            const workDate = parseWorkDate(date);
            if (!workDate) {
                return res.status(400).json({ message: 'Ngày điểm danh không hợp lệ' });
            }
            targetDateKey = workDate;
            const { start, end } = getWorkDateRange(workDate, DEFAULT_SCHOOL_TIMEZONE);
            filter.$or = [{ attendanceDateKey: workDate }, { attendDate: { $gte: start, $lt: end } }];
        } else {
            targetDateKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
            const { start, end } = getTodayRange();
            filter.$or = [{ attendanceDateKey: targetDateKey }, { attendDate: { $gte: start, $lt: end } }];
        }

        const records = await StudentAttendance.find(filter)
            .sort({ studentName: 1 })
            .limit(200)
            .lean();

        res.json({
            message: 'Lấy danh sách điểm danh theo lớp thành công',
            data: records
        });
    } catch (err) {
        if (err.statusCode) {
            return res.status(err.statusCode).json({ message: err.message, success: false });
        }
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// Cập nhật bản ghi điểm danh
const updateAttendance = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'ID không hợp lệ' });
        }
        const record = await StudentAttendance.findOne({ _id: id, ...tenantFilter });
        if (!record) {
            return res.status(404).json({ message: 'Không tìm thấy bản ghi điểm danh' });
        }

        const recordClassroom = record.classroomId
            ? await Classroom.findOne({ _id: record.classroomId, ...tenantFilter }).select('name campus campusCode').lean()
            : null;
        assertNonParentClassroomCampus(req, recordClassroom);
        const clsCampusCode = resolveClassroomCampusCode(recordClassroom, req.tenant);

        if (req.user.role === 'teacher' && !await canAccessClassroom(req.user, record.classroomId, req)) {
            return res.status(403).json({ message: 'Bạn không có quyền cập nhật điểm danh lớp này' });
        }

        const allowedFields = ['status', 'checkInTime', 'checkOutTime', 'pickerName', 'note'];
        const updates = Object.fromEntries(
            allowedFields
                .filter((field) => Object.hasOwn(req.body, field))
                .map((field) => [field, req.body[field]])
        );

        const dateKey = record.attendanceDateKey || getWorkDate(record.attendDate, DEFAULT_SCHOOL_TIMEZONE);
        const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
        const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
        const PickupRecord = require('../models/zone3_school/PickupRecord');

        // Cho phép Giáo viên / Hiệu trưởng / Admin hoàn tác bản ghi điểm danh bấm nhầm về lại cột "Chưa điểm danh"
        if (req.body?.resetToUnmarked === true) {
            const [closedPeriodForReset, closedKitchen, confirmedPickup] = await Promise.all([
                AccountingPeriod.exists({ month: String(dateKey).slice(0, 7), status: 'closed', ...tenantFilter }),
                isKitchenDayClosedForDate(dateKey, tenantFilter, clsCampusCode),
                PickupRecord.exists({ studentId: record.studentId, pickupDate: dateKey, status: 'confirmed', ...tenantFilter })
            ]);
            if (closedPeriodForReset) {
                return res.status(409).json({
                    message: buildClosedAccountingPeriodMessage(dateKey)
                });
            }
            if (closedKitchen) {
                return res.status(409).json({
                    message: buildKitchenDayClosedMessage(dateKey)
                });
            }
            if (confirmedPickup) {
                return res.status(409).json({
                    message: 'Không thể hoàn tác về Chưa điểm danh khi trẻ đã được bàn giao đón về.'
                });
            }
            if (req.user.role !== 'admin' && ['face', 'card'].includes(record.attendanceMethod)) {
                return res.status(409).json({
                    message: 'Bản ghi do máy nhận diện khuôn mặt / thẻ từ tại cổng ghi nhận — không thể xóa hoàn tác thủ công.'
                });
            }
            await StudentAttendance.deleteOne({ _id: id, ...tenantFilter });
            if (isMealPresentStatus(record.status)) {
                await notifyChefIfMorningMealReported({
                    classroomId: record.classroomId,
                    className: record.className || '',
                    dateKey,
                    changeSummary: `hoàn tác điểm danh có mặt của ${formatChildLabel(record.studentName)}`,
                    actorUser: req.user,
                    tenantFilter,
                    tenantId: tenantContext.tenantId || null
                });
            }
            return res.json({
                message: 'Đã hoàn tác đưa bé về cột Chưa điểm danh',
                resetToUnmarked: true,
                studentId: record.studentId
            });
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ message: 'Không có trường điểm danh hợp lệ để cập nhật' });
        }

        if (dateKey > todayKey && updates.status && ['present', 'late', 'absent'].includes(updates.status)) {
            return res.status(400).json({
                message: 'Không thể điểm danh có mặt, đi muộn hoặc vắng không phép trước cho ngày trong tương lai.'
            });
        }
        if (updates.note != null && String(updates.note).length > 500) {
            return res.status(400).json({ message: 'Ghi chú điểm danh tối đa 500 ký tự' });
        }
        const closedPeriod = await AccountingPeriod.exists({
            month: String(dateKey).slice(0, 7),
            status: 'closed',
            ...tenantFilter
        });
        if (closedPeriod) {
            return res.status(409).json({
                message: buildClosedAccountingPeriodMessage(dateKey)
            });
        }
        if (await isKitchenDayClosedForDate(dateKey, tenantFilter, clsCampusCode)) {
            return res.status(409).json({
                message: buildKitchenDayClosedMessage(dateKey)
            });
        }
        if (updates.status && ['absent', 'absent_permission'].includes(updates.status)) {
            const confirmedPickup = await PickupRecord.exists({
                studentId: record.studentId,
                pickupDate: dateKey,
                status: 'confirmed',
                ...tenantFilter
            });
            if (confirmedPickup) {
                return res.status(409).json({
                    message: 'Học sinh đã được bàn giao trả trẻ trong ngày nên không thể chuyển sang trạng thái vắng mặt.'
                });
            }
        }
        const effectiveStatusForCheckout = updates.status || record.status;
        if (updates.checkOutTime && !['present', 'late'].includes(effectiveStatusForCheckout)) {
            return res.status(409).json({
                message: 'Không thể ghi nhận giờ trả trẻ khi học sinh chưa được điểm danh có mặt trong ngày.'
            });
        }

        // Ghi giờ đến tự động khi cô chuyển trạng thái sang có mặt / đi muộn mà chưa có checkInTime
        if (updates.status && !Object.hasOwn(req.body, 'checkInTime')) {
            if (['present', 'late'].includes(updates.status) && !record.checkInTime) {
                updates.checkInTime = dateKey < todayKey
                    ? createDateTime(dateKey, '07:30', DEFAULT_SCHOOL_TIMEZONE)
                    : new Date();
            } else if (['absent', 'absent_permission'].includes(updates.status)) {
                updates.checkInTime = null;
                updates.attendanceMethod = 'manual';
                if (!Object.hasOwn(req.body, 'checkOutTime')) {
                    updates.checkOutTime = null;
                }
            }
        }

        const updatedRecord = await StudentAttendance.findOneAndUpdate(
            { _id: id, ...tenantFilter },
            { $set: updates },
            { returnDocument: 'after', runValidators: true }
        );
        if (!updatedRecord) {
            return res.status(404).json({ message: 'Không tìm thấy bản ghi điểm danh' });
        }

        if (updates.status && updates.status !== record.status) {
            await notifyParentsOfAttendance(updatedRecord, req.user._id, req);
            if (isMealPresentStatus(record.status) !== isMealPresentStatus(updatedRecord.status)) {
                const statusVi = attendanceStatusText[updatedRecord.status] || updatedRecord.status;
                await notifyChefIfMorningMealReported({
                    classroomId: updatedRecord.classroomId,
                    className: updatedRecord.className || '',
                    dateKey,
                    changeSummary: `chuyển ${formatChildLabel(updatedRecord.studentName)} sang ${statusVi}`,
                    actorUser: req.user,
                    tenantFilter,
                    tenantId: tenantContext.tenantId || null
                });
            }
        }

        res.json({
            message: 'Cập nhật điểm danh thành công',
            data: updatedRecord
        });
    } catch (err) {
        if (err.statusCode) {
            return res.status(err.statusCode).json({ message: err.message, success: false });
        }
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// Xóa bản ghi điểm danh
const deleteAttendance = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'ID không hợp lệ' });
        }
        const current = await StudentAttendance.findOne({ _id: id, ...tenantFilter });
        if (!current) {
            return res.status(404).json({ message: 'Không tìm thấy bản ghi điểm danh' });
        }
        const currentClassroom = current.classroomId
            ? await Classroom.findOne({ _id: current.classroomId, ...tenantFilter }).select('name campus campusCode homeroomTeacherId teachers').lean()
            : null;
        assertNonParentClassroomCampus(req, currentClassroom);
        const clsCampusCode = resolveClassroomCampusCode(currentClassroom, req.tenant);

        const dateKey = current.attendanceDateKey || getWorkDate(current.attendDate);
        const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
        const PickupRecord = require('../models/zone3_school/PickupRecord');
        const [closedPeriod, closedKitchen, confirmedPickup] = await Promise.all([
            AccountingPeriod.exists({ month: String(dateKey).slice(0, 7), status: 'closed', ...tenantFilter }),
            isKitchenDayClosedForDate(dateKey, tenantFilter, clsCampusCode),
            PickupRecord.exists({ studentId: current.studentId, pickupDate: dateKey, status: 'confirmed', ...tenantFilter })
        ]);
        if (closedPeriod) {
            return res.status(409).json({
                message: buildClosedAccountingPeriodMessage(dateKey)
            });
        }
        if (closedKitchen) {
            return res.status(409).json({
                message: buildKitchenDayClosedMessage(dateKey)
            });
        }
        if (confirmedPickup) {
            return res.status(409).json({
                message: 'Không thể xóa điểm danh khi trẻ đã được bàn giao đón về.'
            });
        }
        await current.deleteOne();
        if (isMealPresentStatus(current.status)) {
            await notifyChefIfMorningMealReported({
                classroomId: current.classroomId,
                className: current.className || '',
                dateKey,
                changeSummary: `xóa bản ghi có mặt của ${formatChildLabel(current.studentName)}`,
                actorUser: req.user,
                tenantFilter,
                tenantId: tenantContext.tenantId || null
            });
        }
        res.json({ message: 'Xóa điểm danh thành công' });
    } catch (err) {
        if (err.statusCode) {
            return res.status(err.statusCode).json({ message: err.message, success: false });
        }
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// Phụ huynh chỉ được tạo đơn cho học sinh đã liên kết với tài khoản của mình.
const createLeaveRequest = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        const leaveBody = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
        const { studentId, startDate, endDate, reason } = leaveBody;
        if (!isParent(req.user)) {
            return res.status(403).json({ success: false, message: 'Chỉ phụ huynh có thể gửi đơn xin nghỉ trên cổng này' });
        }
        if (tenantContext.tenantId) {
            const Tenant = require('../models/zone1_system/Tenant');
            const tDoc = await Tenant.findById(tenantContext.tenantId).select('config').lean();
            if (tDoc?.config?.schoolSettings?.allowParentOnlineLeave === false) {
                return res.status(403).json({
                    success: false,
                    message: 'Nhà trường hiện tạm khóa gửi đơn xin nghỉ trực tuyến. Phụ huynh vui lòng liên hệ trực tiếp giáo viên lớp.'
                });
            }
        }
        if (!isValidStudentId(studentId)) {
            return res.status(400).json({ success: false, message: 'ID học sinh không hợp lệ' });
        }
        const start = parseWorkDate(String(startDate || ''));
        const end = parseWorkDate(String(endDate || ''));
        if (!start || !end || start > end) {
            return res.status(400).json({ success: false, message: 'Khoảng ngày xin nghỉ không hợp lệ' });
        }
        const weekdayKeys = getWeekdayDateKeys(start, end);
        if (!weekdayKeys.length) {
            return res.status(400).json({ success: false, message: 'Khoảng xin nghỉ phải có ít nhất một ngày học từ Thứ Hai đến Thứ Sáu' });
        }
        if (weekdayKeys.length > 60) {
            return res.status(400).json({ success: false, message: 'Một đơn xin nghỉ phép không được vượt quá 60 ngày học' });
        }
        if (start < getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE)) {
            return res.status(400).json({ success: false, message: 'Chỉ có thể gửi đơn nghỉ từ ngày hôm nay trở đi' });
        }
        if (typeof reason !== 'string' || reason.trim().length < 5 || reason.trim().length > 1000) {
            return res.status(400).json({ success: false, message: 'Lý do xin nghỉ cần từ 5 đến 1000 ký tự' });
        }

        // Kiểm tra học sinh trong đúng tenant
        const student = await Student.findOne({ _id: studentId, ...tenantFilter })
            .select('fullName classroomId className status tenantId');
        if (!student) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy học sinh' });
        }

        // Kiểm tra liên kết phụ huynh trong tenant
        if (!canAccessStudent(req.user, student, req)) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền gửi đơn cho học sinh này' });
        }

        if (student.status !== 'enrolled') {
            return res.status(422).json({ success: false, message: 'Chỉ học sinh đang theo học mới có thể gửi đơn xin nghỉ' });
        }

        const overlap = await StudentLeaveRequest.exists({
            studentId: student._id,
            status: { $in: ['pending', 'approved'] },
            startDate: { $lte: end },
            endDate: { $gte: start },
            ...tenantFilter
        });
        if (overlap) {
            return res.status(409).json({ success: false, message: 'Đã có đơn chờ duyệt hoặc được duyệt trong khoảng ngày này' });
        }

        const request = await StudentLeaveRequest.create({
            tenantId: tenantContext.tenantId || null,
            studentId: student._id,
            studentName: student.fullName,
            classroomId: student.classroomId,
            className: student.className || '',
            requesterId: req.user._id,
            requesterName: req.user.profile?.fullName || req.user.username,
            startDate: start,
            endDate: end,
            reason: reason.trim()
        });

        // Gửi thông báo tới Giáo viên lớp (GVCN + GV phụ + GV dạy thay hôm nay), Tổng phụ trách chuyên môn & Ban Giám hiệu trong đúng trường (tenantId)
        try {
            const Employee = require('../models/zone2_hr/Employee');
            const StaffReplacement = require('../models/zone2_hr/StaffReplacement');
            const todayDateKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
            const [clsDoc, todaySubs, supervisorEmps] = await Promise.all([
                student.classroomId
                    ? Classroom.findOne({ _id: student.classroomId, ...tenantFilter })
                        .select('homeroomTeacherId teachers')
                        .lean()
                    : Promise.resolve(null),
                student.classroomId
                    ? StaffReplacement.find({
                        ...tenantFilter,
                        kind: 'classroom',
                        classroomId: student.classroomId,
                        date: todayDateKey,
                        status: 'active'
                    })
                        .select('replacementEmployeeId')
                        .lean()
                    : Promise.resolve([]),
                Employee.find({
                    ...tenantFilter,
                    status: 'active',
                    userId: { $ne: null },
                    position: { $in: ['general_supervisor', 'youth_leader', 'head_teacher'] }
                })
                    .select('userId')
                    .lean()
            ]);

            const subEmpIds = todaySubs.map((s) => s.replacementEmployeeId).filter(Boolean);
            const subEmps = subEmpIds.length
                ? await Employee.find({ _id: { $in: subEmpIds }, status: 'active', userId: { $ne: null }, ...tenantFilter })
                    .select('userId')
                    .lean()
                : [];

            const classTeacherIds = [
                clsDoc?.homeroomTeacherId,
                ...((clsDoc?.teachers || []).map((t) => t.teacherId)),
                ...subEmps.map((e) => e.userId),
                ...supervisorEmps.map((e) => e.userId)
            ].filter(Boolean);

            const managers = await User.find({
                ...tenantFilter,
                $or: [
                    { role: { $in: ['admin', 'principal'] }, status: 'active' },
                    {
                        role: 'teacher',
                        status: 'active',
                        'employeeInfo.position': { $in: ['general_supervisor', 'youth_leader', 'head_teacher'] }
                    },
                    ...(classTeacherIds.length ? [{ _id: { $in: classTeacherIds }, status: 'active' }] : [])
                ]
            }).select('_id role').lean();

            if (managers.length > 0) {
                const notifTenantId = tenantContext.tenantId || student.tenantId || null;
                const startVi = formatWorkDateVi(start);
                const endVi = formatWorkDateVi(end);
                const dateRangeText = startVi === endVi ? startVi : `${startVi} – ${endVi}`;
                await Notification.insertMany(
                    managers.map((recipient) => ({
                        ...(notifTenantId ? { tenantId: notifTenantId } : {}),
                        recipientId: recipient._id,
                        title: `Đơn xin nghỉ mới: ${student.fullName}`,
                        message: `Phụ huynh xin nghỉ cho ${formatChildLabel(student.fullName)} (${dateRangeText}): ${reason.trim().slice(0, 120)}`,
                        type: 'leave_request',
                        link: '/attendance/leave-requests',
                        createdBy: req.user._id,
                        metadata: { leaveRequestId: request._id, studentId: student._id }
                    }))
                );
            }
        } catch (notifErr) {
            logUnexpectedControllerError('Không thể gửi thông báo đơn xin nghỉ tới giáo viên/nhà trường:', notifErr.message);
        }

        return res.status(201).json({ success: true, message: 'Đã gửi đơn xin nghỉ đến nhà trường', data: request });
    } catch (err) {
        if (err.statusCode) {
            return res.status(err.statusCode).json({ success: false, message: err.message });
        }
        logUnexpectedControllerError(err);
        return res.status(500).json({ success: false, message: 'Không thể gửi đơn xin nghỉ' });
    }
};

const getLeaveRequests = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        const { status, classroomId, campus, startDate, endDate, search } = req.query;
        if (status && !['pending', 'approved', 'rejected', 'cancelled'].includes(status)) {
            return res.status(400).json({ success: false, message: 'Trạng thái đơn không hợp lệ' });
        }
        if (classroomId && !isValidObjectId(classroomId)) {
            return res.status(400).json({ success: false, message: 'ID lớp học không hợp lệ' });
        }
        let filter = { ...tenantFilter };
        let allowedClassroomIds = null;
        if (isParent(req.user)) {
            filter.requesterId = req.user._id;
        } else if (SCHOOL_WIDE_ATTENDANCE_ROLES.has(req.user.role)) {
            allowedClassroomIds = null;
        } else if (req.user.role === 'teacher') {
            if (await hasSchoolWideReadAccessAsync(req.user, req)) {
                allowedClassroomIds = null;
            } else {
                const classroomIds = await getTeacherClassroomIds(req.user, req);
                allowedClassroomIds = classroomIds.map(String);
            }
        } else {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền xem đơn xin nghỉ' });
        }

        if (!isParent(req.user)) {
            const scopedClassIds = await getScopedClassroomIds(req, tenantFilter, { requestedCampus: campus });
            if (scopedClassIds !== null) {
                const scopedIdStrings = scopedClassIds.map(String);
                if (classroomId && getReqCampusContext(req).isBranchLocked && !scopedIdStrings.includes(String(classroomId))) {
                    const existingForeignClass = await Classroom.exists({ _id: classroomId, ...tenantFilter });
                    if (existingForeignClass) {
                        return res.status(403).json({
                            success: false,
                            message: 'Tài khoản không có quyền xem đơn xin nghỉ của lớp thuộc phân hiệu khác'
                        });
                    }
                }
                allowedClassroomIds = allowedClassroomIds
                    ? allowedClassroomIds.filter((id) => scopedIdStrings.includes(id))
                    : scopedIdStrings;
            }
        }

        if (classroomId) {
            if (allowedClassroomIds) {
                filter.classroomId = allowedClassroomIds.includes(String(classroomId)) ? classroomId : { $in: [] };
            } else {
                filter.classroomId = classroomId;
            }
        } else if (allowedClassroomIds) {
            filter.classroomId = { $in: allowedClassroomIds };
        }
        if (status) filter.status = status;
        if (startDate && parseWorkDate(String(startDate))) {
            filter.endDate = { ...(filter.endDate || {}), $gte: parseWorkDate(String(startDate)) };
        }
        if (endDate && parseWorkDate(String(endDate))) {
            filter.startDate = { ...(filter.startDate || {}), $lte: parseWorkDate(String(endDate)) };
        }
        if (search && String(search).trim()) {
            const safeSearch = String(search).trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            filter.studentName = { $regex: safeSearch, $options: 'i' };
        }
        const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
        const data = await StudentLeaveRequest.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
        return res.json({ success: true, data });
    } catch (err) {
        if (err.statusCode) {
            return res.status(err.statusCode).json({ success: false, message: err.message });
        }
        logUnexpectedControllerError(err);
        return res.status(500).json({ success: false, message: 'Không thể lấy danh sách đơn xin nghỉ' });
    }
};

const reviewLeaveRequest = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        const { id } = req.params;
        const reviewBody = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
        const { decision, reviewNote = '' } = reviewBody;
        const canReviewRole =
            SCHOOL_WIDE_ATTENDANCE_ROLES.has(req.user.role) || req.user.role === 'teacher';
        if (!canReviewRole) {
            return res.status(403).json({ success: false, message: 'Chỉ Ban Giám hiệu, Quản trị trường, Tổng phụ trách hoặc Giáo viên phụ trách lớp được duyệt đơn xin nghỉ' });
        }
        if (!isValidObjectId(id) || !['approved', 'rejected'].includes(decision)) {
            return res.status(400).json({ success: false, message: 'Dữ liệu duyệt đơn không hợp lệ' });
        }
        if (typeof reviewNote !== 'string' || reviewNote.length > 500) {
            return res.status(400).json({ success: false, message: 'Ghi chú phản hồi tối đa 500 ký tự' });
        }
        if (decision === 'rejected' && reviewNote.trim().length < 5) {
            return res.status(422).json({
                success: false,
                message: 'Vui lòng nhập lý do từ chối đơn xin nghỉ (tối thiểu 5 ký tự) để phụ huynh nắm rõ thông tin.'
            });
        }

        // Kiểm tra phạm vi phân hiệu (với tài khoản bị khóa phân hiệu) và phạm vi lớp (với Giáo viên thường)
        const isLimitedTeacher = req.user.role === 'teacher' && !(await hasSchoolWideReadAccessAsync(req.user, req));
        if (getReqCampusContext(req).isBranchLocked || isLimitedTeacher) {
            const preCheckReq = await StudentLeaveRequest.findOne({ _id: id, ...tenantFilter })
                .select('classroomId studentId')
                .lean();
            if (!preCheckReq) {
                return res.status(404).json({ success: false, message: 'Không tìm thấy đơn xin nghỉ' });
            }
            let targetClassId = preCheckReq.classroomId || null;
            if (!targetClassId && preCheckReq.studentId) {
                const stDoc = await Student.findOne({ _id: preCheckReq.studentId, ...tenantFilter })
                    .select('classroomId')
                    .lean();
                targetClassId = stDoc?.classroomId || null;
            }
            if (getReqCampusContext(req).isBranchLocked) {
                if (!targetClassId) {
                    if (!getReqCampusContext(req).isMainCampus) {
                        return res.status(403).json({
                            success: false,
                            message: 'Tài khoản phân hiệu không có quyền duyệt đơn xin nghỉ của học sinh chưa xếp lớp'
                        });
                    }
                } else {
                    const clsDoc = await Classroom.findOne({ _id: targetClassId, ...tenantFilter })
                        .select('campus campusCode')
                        .lean();
                    if (clsDoc) {
                        assertCampusWriteAccess(req, clsDoc.campusCode || clsDoc.campus);
                    }
                }
            }
            if (isLimitedTeacher && (!targetClassId || !(await canAccessClassroom(req.user, targetClassId, req)))) {
                return res.status(403).json({
                    success: false,
                    message: 'Bạn chỉ được duyệt đơn xin nghỉ của học sinh thuộc lớp mình phụ trách'
                });
            }
        }
        const reviewed = await runStudentTransaction(async (session) => {
            const request = await StudentLeaveRequest.findOne({ _id: id, ...tenantFilter }).session(session);
            if (!request) {
                const error = new Error('Không tìm thấy đơn xin nghỉ'); error.statusCode = 404; throw error;
            }
            if (request.status !== 'pending') {
                const error = new Error('Đơn này đã được xử lý'); error.statusCode = 409; throw error;
            }
            if (decision === 'approved') {
                const student = await Student.findOne({ _id: request.studentId, ...tenantFilter }).session(session);
                if (!student || !['enrolled', 'temporarily_absent'].includes(student.status)) {
                    const error = new Error('Học sinh không còn theo học đang hoạt động nên không thể duyệt đơn nghỉ');
                    error.statusCode = 409;
                    throw error;
                }
                const dates = getWeekdayDateKeys(request.startDate, request.endDate);
                const distinctMonths = [...new Set(dates.map((d) => String(d).slice(0, 7)))];
                if (distinctMonths.length > 0) {
                    const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
                    const lockedMonth = await AccountingPeriod.findOne({
                        month: { $in: distinctMonths },
                        status: 'closed',
                        ...tenantFilter
                    }).session(session).select('month');
                    if (lockedMonth) {
                        const error = new Error(buildClosedAccountingPeriodMessage(lockedMonth.month));
                        error.statusCode = 409;
                        throw error;
                    }
                }
                if (dates.length > 0) {
                    const targetClsId = student.classroomId || request.classroomId || null;
                    const studentClass = targetClsId
                        ? await Classroom.findOne({ _id: targetClsId, ...tenantFilter })
                            .select('campus campusCode')
                            .session(session)
                            .lean()
                        : null;
                    const clsCampusCode = resolveClassroomCampusCode(studentClass, req.tenant);
                    const KitchenDayClosing = require('../models/zone5_nutrition/KitchenDayClosing');
                    const closedKitchenDay = await KitchenDayClosing.findOne(
                        buildKitchenDayClosingFilter(tenantFilter, { $in: dates }, clsCampusCode)
                    )
                        .session(session)
                        .select('dateKey')
                        .lean();
                    if (closedKitchenDay) {
                        const error = new Error(buildKitchenDayClosedMessage(closedKitchenDay.dateKey));
                        error.statusCode = 409;
                        throw error;
                    }
                }
                const rangeBounds = dates.length > 0
                    ? {
                        firstStart: getWorkDateRange(dates[0], DEFAULT_SCHOOL_TIMEZONE).start,
                        lastEnd: getWorkDateRange(dates[dates.length - 1], DEFAULT_SCHOOL_TIMEZONE).end
                    }
                    : null;
                const existing = dates.length ? await StudentAttendance.find({
                    studentId: student._id,
                    $or: [
                        { attendanceDateKey: { $in: dates } },
                        ...(rangeBounds ? [{ attendDate: { $gte: rangeBounds.firstStart, $lt: rangeBounds.lastEnd } }] : [])
                    ],
                    ...tenantFilter
                }).session(session).select('_id attendDate attendanceDateKey status') : [];
                const dateSetForFilter = new Set(dates);
                const matchedExisting = existing.filter((item) => {
                    const key = item.attendanceDateKey || getWorkDate(item.attendDate, DEFAULT_SCHOOL_TIMEZONE);
                    return dateSetForFilter.has(key);
                });
                const attendedConflict = matchedExisting.find((item) => ['present', 'late'].includes(item.status));
                if (attendedConflict) {
                    const conflictKey = attendedConflict.attendanceDateKey || getWorkDate(attendedConflict.attendDate, DEFAULT_SCHOOL_TIMEZONE);
                    const viConflictDate = /^\d{4}-\d{2}-\d{2}$/.test(String(conflictKey || ''))
                        ? String(conflictKey).split('-').reverse().join('/')
                        : conflictKey;
                    const error = new Error(`Không thể duyệt vì học sinh đã có điểm danh đến lớp vào ngày ${viConflictDate}`);
                    error.statusCode = 409;
                    throw error;
                }
                const existingAbsentIds = matchedExisting.map((item) => item._id);
                if (existingAbsentIds.length) {
                    await StudentAttendance.updateMany(
                        { _id: { $in: existingAbsentIds }, ...tenantFilter },
                        {
                            $set: {
                                status: 'absent_permission',
                                checkInTime: null,
                                checkOutTime: null,
                                note: `Nghỉ có phép: ${request.reason}`,
                                recordedBy: req.user._id,
                                recordedByName: req.user.profile?.fullName || req.user.username
                            }
                        },
                        { session }
                    );
                }
                const existingDateSet = new Set(
                    matchedExisting.map((item) => item.attendanceDateKey || getWorkDate(item.attendDate, DEFAULT_SCHOOL_TIMEZONE))
                );
                const missingDates = dates.filter((d) => !existingDateSet.has(d));
                if (missingDates.length) {
                    await StudentAttendance.insertMany(missingDates.map((dateKey) => ({
                        tenantId: tenantContext.tenantId || student.tenantId || null,
                        studentId: student._id,
                        studentName: student.fullName || request.studentName,
                        classroomId: student.classroomId || request.classroomId,
                        className: student.className || request.className,
                        attendDate: getWorkDateRange(dateKey, DEFAULT_SCHOOL_TIMEZONE).start,
                        attendanceDateKey: dateKey,
                        status: 'absent_permission',
                        attendanceMethod: 'manual',
                        note: `Nghỉ có phép: ${request.reason}`,
                        recordedBy: req.user._id,
                        recordedByName: req.user.profile?.fullName || req.user.username
                    })), { session });
                }
            }
            request.status = decision;
            request.reviewedBy = req.user._id;
            request.reviewerName = req.user.profile?.fullName || req.user.username;
            request.reviewNote = reviewNote.trim();
            request.reviewedAt = new Date();
            await request.save({ session });
            return request;
        });
        const notifTenantId = req.tenantId || req.user?.tenantId || reviewed.tenantId;
        const parentTitle = decision === 'approved' ? 'Đơn xin nghỉ đã được duyệt' : 'Đơn xin nghỉ bị từ chối';
        const parentMessage = decision === 'approved'
            ? `Đơn nghỉ của ${reviewed.studentName} đã được ghi nhận là nghỉ có phép.`
            : (reviewed.reviewNote || 'Nhà trường chưa thể phê duyệt đơn nghỉ này.');

        // Gửi thông báo đồng bộ cho toàn bộ tài khoản Phụ huynh liên kết với bé VÀ Giáo viên phụ trách lớp
        const [linkedParents, classTeacherIds] = await Promise.all([
            User.find({
                ...tenantFilter,
                role: 'parent',
                status: 'active',
                $or: [
                    { 'parentInfo.studentIds': reviewed.studentId },
                    ...(reviewed.requesterId ? [{ _id: reviewed.requesterId }] : [])
                ]
            }).select('_id').lean(),
            resolveActiveClassTeacherIds(reviewed.classroomId, tenantFilter, req.user._id)
        ]);

        const parentIds = [...new Set([
            ...linkedParents.map((p) => String(p._id)),
            ...(reviewed.requesterId ? [String(reviewed.requesterId)] : [])
        ])];

        const notifPayloads = [
            ...parentIds.map((pid) => ({
                ...(notifTenantId ? { tenantId: notifTenantId } : {}),
                recipientId: pid,
                title: parentTitle,
                message: parentMessage,
                type: 'attendance',
                link: '/parent-portal',
                createdBy: req.user._id,
                metadata: { leaveRequestId: reviewed._id, studentId: reviewed.studentId, status: decision }
            })),
            ...classTeacherIds.map((tid) => ({
                ...(notifTenantId ? { tenantId: notifTenantId } : {}),
                recipientId: tid,
                title: `${parentTitle}: ${reviewed.studentName}`,
                message: `${reviewed.reviewerName || 'Nhà trường'} đã ${decision === 'approved' ? 'phê duyệt' : 'từ chối'} đơn xin nghỉ của ${formatChildLabel(reviewed.studentName)} (${formatWorkDateVi(reviewed.startDate)} – ${formatWorkDateVi(reviewed.endDate)}).`,
                type: 'leave_request',
                link: '/attendance/leave-requests',
                createdBy: req.user._id,
                metadata: { leaveRequestId: reviewed._id, studentId: reviewed.studentId, status: decision }
            }))
        ];

        if (notifPayloads.length > 0) {
            await Notification.insertMany(notifPayloads);
        }

        if (decision === 'approved' && reviewed.classroomId) {
            const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
            if (reviewed.startDate <= todayKey && reviewed.endDate >= todayKey) {
                await notifyChefIfMorningMealReported({
                    classroomId: reviewed.classroomId,
                    className: reviewed.className || '',
                    dateKey: todayKey,
                    changeSummary: `duyệt đơn nghỉ phép cho ${formatChildLabel(reviewed.studentName)}`,
                    actorUser: req.user,
                    tenantFilter,
                    tenantId: notifTenantId || null
                });
            }
        }

        return res.json({ success: true, message: decision === 'approved' ? 'Đã duyệt đơn và ghi nhận nghỉ có phép' : 'Đã từ chối đơn xin nghỉ', data: reviewed });
    } catch (err) {
        const status = err.statusCode || (isDuplicateKeyError(err) ? 409 : 500);
        if (status === 500) logUnexpectedControllerError(err);
        return res.status(status).json({ success: false, message: status < 500 ? (err.message || 'Yêu cầu không hợp lệ') : 'Không thể xử lý đơn xin nghỉ' });
    }
};

const getAbsenceReport = async (req, res) => {
    try {
        const tenantContext = assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        if (isParent(req.user) || !['teacher', 'admin', 'principal'].includes(req.user.role)) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền xem báo cáo vắng mặt' });
        }
        const endDate = req.query.endDate ? parseWorkDate(String(req.query.endDate)) : getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
        const startDate = req.query.startDate ? parseWorkDate(String(req.query.startDate)) : addWorkDays(endDate, -29);
        if (!startDate || !endDate || startDate > endDate) {
            return res.status(400).json({ success: false, message: 'Khoảng thời gian báo cáo không hợp lệ' });
        }
        const spanDays = Math.round((new Date(`${endDate}T00:00:00Z`) - new Date(`${startDate}T00:00:00Z`)) / 86400000);
        if (spanDays > 366) {
            return res.status(400).json({ success: false, message: 'Khoảng thời gian báo cáo tối đa 366 ngày mỗi lần tra cứu' });
        }
        const baseRangeFilter = {
            attendDate: {
                $gte: getWorkDateRange(startDate, DEFAULT_SCHOOL_TIMEZONE).start,
                $lt: getWorkDateRange(endDate, DEFAULT_SCHOOL_TIMEZONE).end
            },
            ...tenantFilter
        };
        const hasSchoolWideRead =
            req.user.role === 'teacher'
                ? await hasSchoolWideReadAccessAsync(req.user, req)
                : SCHOOL_WIDE_ATTENDANCE_ROLES.has(req.user.role);

        if (req.query.classroomId) {
            if (!isValidObjectId(req.query.classroomId)) {
                return res.status(400).json({ success: false, message: 'ID lớp học không hợp lệ' });
            }
            const classroom = await Classroom.findOne({ _id: req.query.classroomId, ...tenantFilter })
                .select('_id name campus campusCode')
                .lean();
            if (!classroom) {
                return res.status(404).json({ success: false, message: 'Không tìm thấy lớp học' });
            }
            assertNonParentClassroomCampus(req, classroom);
            if (req.user.role === 'teacher' && !hasSchoolWideRead && !await canAccessClassroom(req.user, classroom._id, req)) {
                return res.status(403).json({ success: false, message: 'Bạn không có quyền xem lớp này' });
            }
            const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
            if (scopedClassIds !== null && !scopedClassIds.some((cid) => String(cid) === String(classroom._id))) {
                baseRangeFilter.classroomId = { $in: [] };
            } else {
                baseRangeFilter.classroomId = classroom._id;
            }
        } else {
            let allowedObjIds = null;
            if (req.user.role === 'teacher' && !hasSchoolWideRead) {
                const teacherClassroomIds = await getTeacherClassroomIds(req.user, req);
                allowedObjIds = teacherClassroomIds
                    .filter((cid) => isValidObjectId(cid))
                    .map((cid) => new mongoose.Types.ObjectId(String(cid)));
            }
            const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
            if (scopedClassIds !== null) {
                const campusIdSet = new Set(scopedClassIds.map((id) => String(id)));
                allowedObjIds = allowedObjIds
                    ? allowedObjIds.filter((oid) => campusIdSet.has(String(oid)))
                    : scopedClassIds;
            }
            if (allowedObjIds !== null) {
                baseRangeFilter.classroomId = { $in: allowedObjIds };
            }
        }

        // Chuyển đổi tenantId sang ObjectId nếu đang ở dạng chuỗi để $match trong aggregate khớp chính xác 100%
        const aggregateMatchFilter = { ...baseRangeFilter };
        if (typeof aggregateMatchFilter.tenantId === 'string' && isValidObjectId(aggregateMatchFilter.tenantId)) {
            aggregateMatchFilter.tenantId = new mongoose.Types.ObjectId(aggregateMatchFilter.tenantId);
        }

        const absenceFilter = {
            ...baseRangeFilter,
            status: { $in: ['absent', 'absent_permission', 'late'] }
        };

        const [records, statusAgg] = await Promise.all([
            StudentAttendance.find(absenceFilter)
                .sort({ attendDate: -1, studentName: 1 })
                .limit(5000)
                .lean(),
            StudentAttendance.aggregate([
                { $match: aggregateMatchFilter },
                { $group: { _id: '$status', count: { $sum: 1 } } }
            ])
        ]);

        const statusCountMap = statusAgg.reduce((acc, row) => {
            acc[row._id] = Number(row.count) || 0;
            return acc;
        }, {});
        const presentTotal = statusCountMap.present || 0;
        const lateTotal = statusCountMap.late || 0;
        const absentTotal = statusCountMap.absent || 0;
        const permittedTotal = statusCountMap.absent_permission || 0;
        const attendedTotal = presentTotal + lateTotal;
        const totalRecords = attendedTotal + absentTotal + permittedTotal;
        const attendanceRate = totalRecords > 0 ? Math.round((attendedTotal / totalRecords) * 1000) / 10 : 0;

        const summary = new Map();
        records.forEach((item) => {
            const key = item.studentId.toString();
            if (!summary.has(key)) {
                summary.set(key, {
                    studentId: item.studentId,
                    studentName: item.studentName,
                    className: item.className,
                    absent: 0,
                    permitted: 0,
                    late: 0,
                    total: 0
                });
            }
            const row = summary.get(key);
            row.total += 1;
            if (item.status === 'absent') row.absent += 1;
            if (item.status === 'absent_permission') row.permitted += 1;
            if (item.status === 'late') row.late += 1;
        });

        return res.json({
            success: true,
            data: {
                startDate,
                endDate,
                totals: {
                    present: presentTotal,
                    attended: attendedTotal,
                    absent: absentTotal,
                    permitted: permittedTotal,
                    late: lateTotal,
                    totalRecords,
                    attendanceRate
                },
                students: [...summary.values()].sort(
                    (a, b) => b.total - a.total || a.studentName.localeCompare(b.studentName, 'vi')
                ),
                records
            }
        });
    } catch (err) {
        if (err.statusCode) {
            return res.status(err.statusCode).json({ success: false, message: err.message });
        }
        logUnexpectedControllerError(err);
        return res.status(500).json({ success: false, message: 'Không thể lập báo cáo vắng mặt' });
    }
};

/**
 * Phụ huynh hủy đơn xin nghỉ phép đang chờ nhà trường phê duyệt (`status === 'pending'`).
 */
const cancelLeaveRequest = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        if (!isParent(req.user)) {
            return res.status(403).json({ success: false, message: 'Chỉ phụ huynh đã gửi đơn mới có thể hủy đơn xin nghỉ' });
        }
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: 'Mã đơn xin nghỉ không hợp lệ' });
        }

        const request = await StudentLeaveRequest.findOne({
            _id: id,
            requesterId: req.user._id,
            ...tenantFilter
        });
        if (!request) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đơn xin nghỉ của bạn' });
        }
        if (request.status !== 'pending') {
            return res.status(409).json({
                success: false,
                message: 'Chỉ có thể hủy đơn khi đang ở trạng thái chờ nhà trường phê duyệt'
            });
        }

        request.status = 'cancelled';
        request.reviewedAt = new Date();
        request.reviewNote = 'Phụ huynh chủ động hủy đơn xin nghỉ';
        await request.save();

        // Thông báo đồng bộ cho các tài khoản Phụ huynh liên kết với học sinh & Giáo viên phụ trách lớp khi đơn xin nghỉ được hủy
        try {
            const notifTenantId = req.tenantId || req.user?.tenantId || request.tenantId || null;
            const [linkedParents, classTeacherIds] = await Promise.all([
                User.find({
                    ...tenantFilter,
                    role: 'parent',
                    status: 'active',
                    $or: [
                        { 'parentInfo.studentIds': request.studentId },
                        { _id: req.user._id }
                    ]
                }).select('_id').lean(),
                resolveActiveClassTeacherIds(request.classroomId, tenantFilter, req.user._id)
            ]);
            const parentIds = [...new Set([
                ...linkedParents.map((p) => String(p._id)),
                String(req.user._id)
            ])];
            const rangeVi = request.startDate === request.endDate
                ? formatWorkDateVi(request.startDate)
                : `${formatWorkDateVi(request.startDate)} – ${formatWorkDateVi(request.endDate)}`;
            const actorLabel = req.user.profile?.fullName || req.user.username || 'Phụ huynh';

            const cancelNotifs = [
                ...parentIds.map((pid) => ({
                    ...(notifTenantId ? { tenantId: notifTenantId } : {}),
                    recipientId: pid,
                    title: `Đã hủy đơn xin nghỉ: ${request.studentName}`,
                    message: `Đơn xin nghỉ của ${formatChildLabel(request.studentName)} (${rangeVi}) đã được hủy thành công.`,
                    type: 'attendance',
                    link: '/parent-portal',
                    createdBy: req.user._id,
                    metadata: { leaveRequestId: request._id, studentId: request.studentId, status: 'cancelled' }
                })),
                ...classTeacherIds.map((tid) => ({
                    ...(notifTenantId ? { tenantId: notifTenantId } : {}),
                    recipientId: tid,
                    title: `Phụ huynh hủy đơn xin nghỉ: ${request.studentName}`,
                    message: `${actorLabel} đã hủy đơn xin nghỉ phép của ${formatChildLabel(request.studentName)} (${rangeVi}).`,
                    type: 'leave_request',
                    link: '/attendance/leave-requests',
                    createdBy: req.user._id,
                    metadata: { leaveRequestId: request._id, studentId: request.studentId, status: 'cancelled' }
                }))
            ];
            if (cancelNotifs.length > 0) {
                await Notification.insertMany(cancelNotifs);
            }
        } catch (notifErr) {
            logUnexpectedControllerError('Không thể gửi thông báo hủy đơn xin nghỉ:', notifErr.message);
        }

        return res.json({
            success: true,
            message: `Đã hủy đơn xin nghỉ của ${formatChildLabel(request.studentName)}`,
            data: request
        });
    } catch (err) {
        if (err.statusCode) {
            return res.status(err.statusCode).json({ success: false, message: err.message });
        }
        logUnexpectedControllerError(err);
        return res.status(500).json({ success: false, message: 'Không thể hủy đơn xin nghỉ lúc này' });
    }
};

/**
 * Tổng quan tiến độ điểm danh 3 cột (`Chưa điểm danh` · `Đi học` · `Nghỉ học`) của tất cả lớp trong ngày
 * bằng 1 truy vấn gộp O(1) — phục vụ màn hình Danh sách lớp `/attendance` và bộ chuyển lớp nhanh.
 */
const getDailyClassAttendanceOverview = async (req, res) => {
    try {
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req);

        const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
        const workDate = req.query?.date ? parseWorkDate(String(req.query.date)) : todayKey;
        if (!workDate) {
            return res.status(400).json({ success: false, message: 'Ngày truy vấn tổng quan điểm danh không hợp lệ' });
        }

        let classroomFilter = { status: 'active', ...tenantFilter };
        const targetCampus = resolveEffectiveReadCampus(req);
        if (targetCampus) {
            classroomFilter = mergeFilterWithCampus(classroomFilter, buildCampusMongoCondition(targetCampus));
        }
        if (req.user.role === 'teacher' && !await hasSchoolWideReadAccessAsync(req.user, req)) {
            const teacherClassIds = await getTeacherClassroomIds(req.user, req);
            classroomFilter._id = { $in: teacherClassIds };
        }

        const classrooms = await Classroom.find(classroomFilter)
            .select('_id name fullName ageGroup schoolYear campus campusCode maxSize statistics')
            .sort({ name: 1 })
            .lean();

        if (!classrooms.length) {
            return res.json({ success: true, date: workDate, data: [] });
        }

        const classIds = classrooms.map((c) => c._id);
        const { start, end } = getWorkDateRange(workDate, DEFAULT_SCHOOL_TIMEZONE);

        const [enrolledAgg, attendanceDocs, pendingLeaveAgg] = await Promise.all([
            Student.aggregate([
                {
                    $match: {
                        ...tenantFilter,
                        classroomId: { $in: classIds },
                        status: 'enrolled'
                    }
                },
                {
                    $group: {
                        _id: '$classroomId',
                        count: { $sum: 1 }
                    }
                }
            ]),
            StudentAttendance.find({
                ...tenantFilter,
                classroomId: { $in: classIds },
                $or: [
                    { attendanceDateKey: workDate },
                    { attendDate: { $gte: start, $lt: end } }
                ]
            })
                .select('classroomId studentId status checkOutTime')
                .lean(),
            StudentLeaveRequest.aggregate([
                {
                    $match: {
                        ...tenantFilter,
                        classroomId: { $in: classIds },
                        status: 'pending',
                        startDate: { $lte: workDate },
                        endDate: { $gte: workDate }
                    }
                },
                {
                    $group: {
                        _id: '$classroomId',
                        count: { $sum: 1 }
                    }
                }
            ])
        ]);

        const enrolledByClass = new Map(enrolledAgg.map((r) => [String(r._id), r.count]));
        const pendingLeavesByClass = new Map(pendingLeaveAgg.map((r) => [String(r._id), r.count]));

        const bucketsByClass = new Map();
        for (const doc of attendanceDocs) {
            const cid = String(doc.classroomId);
            if (!bucketsByClass.has(cid)) {
                bucketsByClass.set(cid, {
                    seenStudents: new Set(),
                    presentCount: 0,
                    lateCount: 0,
                    checkedOutCount: 0,
                    absentPermissionCount: 0,
                    absentUnexcusedCount: 0
                });
            }
            const b = bucketsByClass.get(cid);
            const sid = String(doc.studentId);
            if (b.seenStudents.has(sid)) continue;
            b.seenStudents.add(sid);

            if (doc.status === 'present') {
                b.presentCount += 1;
                if (doc.checkOutTime) b.checkedOutCount += 1;
            } else if (doc.status === 'late') {
                b.lateCount += 1;
                if (doc.checkOutTime) b.checkedOutCount += 1;
            } else if (doc.status === 'absent_permission') {
                b.absentPermissionCount += 1;
            } else if (doc.status === 'absent') {
                b.absentUnexcusedCount += 1;
            }
        }

        const classes = classrooms.map((cls) => {
            const cid = String(cls._id);
            const totalStudents = enrolledByClass.get(cid) ?? (cls.statistics?.currentStudents || 0);
            const b = bucketsByClass.get(cid) || {
                presentCount: 0,
                lateCount: 0,
                checkedOutCount: 0,
                absentPermissionCount: 0,
                absentUnexcusedCount: 0
            };
            const arrivedCount = b.presentCount + b.lateCount;
            const absentCount = b.absentPermissionCount + b.absentUnexcusedCount;
            const recordedTotal = arrivedCount + absentCount;
            const unmarkedCount = Math.max(0, totalStudents - recordedTotal);

            return {
                classroomId: cls._id,
                name: cls.name,
                fullName: cls.fullName || '',
                ageGroup: cls.ageGroup || '',
                campus: cls.campus || '',
                schoolYear: cls.schoolYear || '',
                maxSize: cls.maxSize || 25,
                totalStudents,
                unmarkedCount,
                arrivedCount,
                presentCount: b.presentCount,
                lateCount: b.lateCount,
                checkedOutCount: b.checkedOutCount,
                stayingCount: Math.max(0, arrivedCount - b.checkedOutCount),
                absentCount,
                absentPermissionCount: b.absentPermissionCount,
                absentUnexcusedCount: b.absentUnexcusedCount,
                pendingLeaveCount: pendingLeavesByClass.get(cid) || 0
            };
        });

        const schoolSummary = classes.reduce(
            (acc, cls) => ({
                totalClasses: acc.totalClasses + 1,
                totalStudents: acc.totalStudents + cls.totalStudents,
                unmarkedCount: acc.unmarkedCount + cls.unmarkedCount,
                arrivedCount: acc.arrivedCount + cls.arrivedCount,
                checkedOutCount: acc.checkedOutCount + cls.checkedOutCount,
                stayingCount: acc.stayingCount + cls.stayingCount,
                absentCount: acc.absentCount + cls.absentCount,
                absentPermissionCount: acc.absentPermissionCount + cls.absentPermissionCount,
                absentUnexcusedCount: acc.absentUnexcusedCount + cls.absentUnexcusedCount,
                pendingLeaveCount: acc.pendingLeaveCount + cls.pendingLeaveCount
            }),
            {
                totalClasses: 0,
                totalStudents: 0,
                unmarkedCount: 0,
                arrivedCount: 0,
                checkedOutCount: 0,
                stayingCount: 0,
                absentCount: 0,
                absentPermissionCount: 0,
                absentUnexcusedCount: 0,
                pendingLeaveCount: 0
            }
        );

        return res.json({
            success: true,
            date: workDate,
            data: {
                date: workDate,
                schoolSummary,
                classes
            }
        });
    } catch (err) {
        if (err.statusCode) {
            return res.status(err.statusCode).json({ success: false, message: err.message });
        }
        logUnexpectedControllerError('Lỗi getDailyClassAttendanceOverview:', err);
        return res.status(500).json({ success: false, message: 'Không thể tải tổng quan điểm danh các lớp' });
    }
};

module.exports = {
    createAttendance,
    automaticCheckIn,
    createBulkAttendance,
    getAttendanceByStudent,
    getAttendanceByClass,
    updateAttendance,
    deleteAttendance,
    createLeaveRequest,
    getLeaveRequests,
    reviewLeaveRequest,
    cancelLeaveRequest,
    getAbsenceReport,
    getDailyClassAttendanceOverview
};
