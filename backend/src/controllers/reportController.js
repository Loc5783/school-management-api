const mongoose = require('mongoose');
const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const Report = require('../models/zone7_reporting/Report');
const Student = require('../models/zone3_school/Student');
const Classroom = require('../models/zone3_school/Classroom');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const TuitionFee = require('../models/zone4_finance/TuitionFee');
const Payment = require('../models/zone4_finance/Payment');
const { getStaffingSnapshot } = require('../services/staffingService');
const { collectSchoolOperationalAlerts } = require('../services/schoolOperationalNotificationService');
const { buildPrincipalDashboardSummary } = require('../services/principalDashboardService');
const { canAccessClassroom, getTeacherClassroomIds, hasSchoolWideReadAccessAsync } = require('../services/schoolDataAccessService');
const { isValidObjectId } = require('../utils/idValidation');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
    recordMatchesCampus,
    getReqCampusContext,
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    getScopedClassroomIds
} = require('../services/campusScopeService');
const {
    DEFAULT_SCHOOL_TIMEZONE,
    getWorkDate,
    getWorkDateRange,
    isValidWorkDate
} = require('../utils/dateHelpers');

const resolveWorkDate = (value) => {
    if (!value) return getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    if (isValidWorkDate(value)) return value;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : getWorkDate(parsed, DEFAULT_SCHOOL_TIMEZONE);
};

// ==============================
// 1. Báo cáo tổng quan trường
// ==============================
const getDashboardStats = async (req, res) => {
    try {
        const requestedPage = Number.parseInt(req.query.page, 10);
        const requestedLimit = Number.parseInt(req.query.limit, 10);
        const page = Number.isInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;
        const limit = Number.isInteger(requestedLimit) && requestedLimit > 0 ? Math.min(requestedLimit, 20) : 5;
        const { start: today, end: tomorrow } = getWorkDateRange(
            getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE),
            DEFAULT_SCHOOL_TIMEZONE
        );
        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId;
        const targetCampus = resolveEffectiveReadCampus(req);
        const campusCond = buildCampusMongoCondition(targetCampus);
        const scopedClassIds = await getScopedClassroomIds(req, tenantFilter, { activeOnly: true });
        const allScopedClassIds = targetCampus ? await getScopedClassroomIds(req, tenantFilter) : null;

        const isSchoolWideTeacher =
            req.user.role === 'teacher' && (await hasSchoolWideReadAccessAsync(req.user, req));
        const teacherClassroomIds =
            req.user.role === 'teacher' && !isSchoolWideTeacher
                ? await getTeacherClassroomIds(req.user, req)
                : null;

        let effectiveActiveClassIds = scopedClassIds;
        if (teacherClassroomIds) {
            if (scopedClassIds !== null) {
                const scopedSet = new Set(scopedClassIds.map(String));
                effectiveActiveClassIds = teacherClassroomIds.filter((id) => scopedSet.has(String(id)));
            } else {
                effectiveActiveClassIds = teacherClassroomIds;
            }
        }

        const classroomFilter = effectiveActiveClassIds !== null
            ? { _id: { $in: effectiveActiveClassIds }, status: 'active', ...tenantFilter }
            : { status: 'active', ...tenantFilter };
        const studentFilter = effectiveActiveClassIds !== null
            ? { classroomId: { $in: effectiveActiveClassIds }, status: 'enrolled', ...tenantFilter }
            : { status: 'enrolled', ...tenantFilter };
        const attendanceFilter = {
            attendDate: { $gte: today, $lt: tomorrow },
            ...(effectiveActiveClassIds !== null ? { classroomId: { $in: effectiveActiveClassIds } } : {}),
            ...tenantFilter
        };
        const aggregateAttendanceFilter = {
            attendDate: { $gte: today, $lt: tomorrow },
            ...(effectiveActiveClassIds !== null
                ? {
                    classroomId: {
                        $in: effectiveActiveClassIds
                            .filter((cid) => mongoose.Types.ObjectId.isValid(String(cid)))
                            .map((cid) => new mongoose.Types.ObjectId(String(cid)))
                    }
                }
                : {}),
            ...(tenantFilter.tenantId && mongoose.Types.ObjectId.isValid(String(tenantFilter.tenantId))
                ? { tenantId: new mongoose.Types.ObjectId(String(tenantFilter.tenantId)) }
                : tenantFilter)
        };

        // NOTE: Không ghi đè paymentMatch.tenantId bằng chuỗi req.tenantId vì Payment.aggregate không tự ép kiểu sang ObjectId
        const paymentMatch = { paidAt: { $gte: today, $lt: tomorrow }, ...tenantFilter };

        const User = require('../models/zone1_system/User');
        const Employee = require('../models/zone2_hr/Employee');
        const employeeQuery = mergeFilterWithCampus(
            { status: { $in: ['active', 'on_leave'] }, ...tenantFilter },
            campusCond
        );
        const [
            totalStudents,
            totalClassrooms,
            activeEmployees,
            allLinkedEmployees,
            activeInternalUsers,
            todayRevenueData,
            attendedToday,
            recentAttendance,
            totalAttendance,
            attendanceSummary
        ] = await Promise.all([
            Student.countDocuments(studentFilter),
            Classroom.countDocuments(classroomFilter),
            req.user.role === 'teacher' && !isSchoolWideTeacher
                ? Promise.resolve([])
                : Employee.find(employeeQuery).select('userId position').lean(),
            targetCampus && !(req.user.role === 'teacher' && !isSchoolWideTeacher)
                ? Employee.find({ ...tenantFilter, userId: { $ne: null } }).select('userId').lean()
                : Promise.resolve([]),
            req.user.role === 'teacher' && !isSchoolWideTeacher
                ? Promise.resolve([])
                : User.find({
                    role: { $in: ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'] },
                    status: 'active',
                    ...tenantFilter
                }).select('_id role employeeInfo.campus employeeInfo.campusCode').lean(),
            req.user.role === 'teacher'
                ? Promise.resolve(0)
                : (async () => {
                    if (allScopedClassIds === null) {
                        const agg = await Payment.aggregate([
                            { $match: paymentMatch },
                            { $group: { _id: null, total: { $sum: '$amount' } } }
                        ]);
                        return agg[0]?.total || 0;
                    }
                    const todayPayments = await Payment.find(paymentMatch).select('invoiceId amount').lean();
                    if (!todayPayments.length) return 0;
                    const validInvoices = await TuitionFee.find({
                        _id: { $in: todayPayments.map((p) => p.invoiceId) },
                        classroomId: { $in: allScopedClassIds },
                        ...tenantFilter
                    }).select('_id').lean();
                    const validSet = new Set(validInvoices.map((inv) => String(inv._id)));
                    return todayPayments
                        .filter((p) => validSet.has(String(p.invoiceId)))
                        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
                })(),
            // Thống nhất nghiệp vụ với Bếp ăn: trẻ đi muộn (`late`) vẫn tính là có mặt đến trường
            StudentAttendance.countDocuments({ ...attendanceFilter, status: { $in: ['present', 'late'] } }),
            StudentAttendance.find(attendanceFilter)
                .sort({ checkInTime: -1, createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .select('studentName status checkInTime')
                .lean(),
            StudentAttendance.countDocuments(attendanceFilter),
            StudentAttendance.aggregate([
                { $match: aggregateAttendanceFilter },
                { $group: { _id: '$status', count: { $sum: 1 } } }
            ])
        ]);

        let totalStaff = 1;
        let totalTeachers = 1;
        if (req.user.role !== 'teacher' || isSchoolWideTeacher) {
            const linkedUserIds = new Set(
                (targetCampus ? allLinkedEmployees : activeEmployees)
                    .map((emp) => (emp.userId ? String(emp.userId) : ''))
                    .filter(Boolean)
            );
            const unlinkedUsers = activeInternalUsers.filter((u) => {
                if (linkedUserIds.has(String(u._id))) return false;
                if (!targetCampus) return true;
                return recordMatchesCampus(targetCampus, u.employeeInfo?.campus, u.employeeInfo?.campusCode);
            });
            totalStaff = activeEmployees.length + unlinkedUsers.length;
            totalTeachers =
                activeEmployees.filter((emp) => emp.position === 'teacher').length +
                unlinkedUsers.filter((u) => u.role === 'teacher').length;
        }

        const statusCounts = attendanceSummary.reduce((result, item) => ({ ...result, [item._id]: item.count }), {});
        let staffing = null;
        let staffingError = false;
        if (['admin', 'principal'].includes(req.user.role)) {
            try {
                const rawStaffing = await getStaffingSnapshot(getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE), req);
                if (rawStaffing && effectiveActiveClassIds !== null) {
                    const allowedClsSet = new Set(effectiveActiveClassIds.map(String));
                    const filteredShortages = (rawStaffing.teacherShortages || []).filter((item) =>
                        allowedClsSet.has(String(item._id || item.classroomId))
                    );
                    staffing = {
                        ...rawStaffing,
                        teacherShortages: filteredShortages,
                        missingTeacherTotal: filteredShortages.reduce((s, it) => s + (Number(it.missingTeachers) || 0), 0)
                    };
                } else {
                    staffing = rawStaffing;
                }
            } catch (error) {
                staffingError = true;
                logUnexpectedControllerError('Không thể tính phân công nhân sự:', error);
            }
        }

        const operationalAlerts = await collectSchoolOperationalAlerts({
            tenantId,
            user: req.user,
            req
        }).catch(() => []);

        res.json({
            message: 'Lấy thống kê tổng quan thành công',
            data: {
                summary: {
                    totalStudents,
                    totalClassrooms,
                    totalTeachers,
                    totalStaff,
                    todayRevenue: todayRevenueData || 0,
                    attendedToday,
                    attendanceRate: totalStudents > 0 ? Math.round((attendedToday / totalStudents) * 100) : 0
                },
                operationalAlerts,
                recentAttendance,
                recentAttendancePagination: {
                    page,
                    limit,
                    total: totalAttendance,
                    totalPages: Math.ceil(totalAttendance / limit)
                },
                attendanceSummary: {
                    total: totalAttendance,
                    present: statusCounts.present || 0,
                    late: statusCounts.late || 0,
                    absent: statusCounts.absent || 0,
                    absent_permission: statusCounts.absent_permission || 0
                },
                staffingError,
                staffing: staffing ? { date: staffing.date, teacherShortages: staffing.teacherShortages,
                    missingTeacherTotal: staffing.missingTeacherTotal, uncoveredShifts: staffing.uncoveredShifts } : null
            }
        });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// ==============================
// 2. Báo cáo theo lớp
// ==============================
const getClassReport = async (req, res) => {
    try {
        const { classroomId } = req.params;
        const { date } = req.query; // ngày cụ thể, nếu không có thì lấy hôm nay
        if (date !== undefined && typeof date !== 'string') {
            return res.status(400).json({ message: 'Ngày báo cáo không hợp lệ' });
        }

        if (!isValidObjectId(classroomId)) {
            return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
        }

        if (req.user.role === 'teacher' && !await canAccessClassroom(req.user, classroomId, req)) {
            return res.status(403).json({ message: 'Bạn không có quyền xem báo cáo lớp này' });
        }

        const tenantFilter = buildTenantFilter(req);
        // Kiểm tra lớp tồn tại & thuộc phạm vi phân hiệu được phép
        const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter }).select('name campus campusCode').lean();
        if (!classroom) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học' });
        }
        const targetCampus = resolveEffectiveReadCampus(req);
        if (targetCampus && !recordMatchesCampus(targetCampus, classroom.campus, classroom.campusCode)) {
            return res.status(403).json({ message: 'Lớp học không thuộc phạm vi phân hiệu của bạn' });
        }

        // Lấy danh sách học sinh trong lớp
        const students = await Student.find({ classroomId, status: 'enrolled', ...tenantFilter }).select('fullName').lean();

        const workDate = resolveWorkDate(date);
        if (!workDate) {
            return res.status(400).json({ message: 'Ngày báo cáo không hợp lệ' });
        }
        const { start: targetDate, end: nextDate } = getWorkDateRange(workDate, DEFAULT_SCHOOL_TIMEZONE);

        const attendances = await StudentAttendance.find({
            classroomId,
            attendDate: { $gte: targetDate, $lt: nextDate },
            ...tenantFilter
        }).select('studentId status checkInTime note').lean();

        // Tạo báo cáo
        const report = {
            className: classroom.name,
            date: targetDate,
            totalStudents: students.length,
            present: attendances.filter(a => a.status === 'present').length,
            absent: attendances.filter(a => a.status === 'absent').length,
            late: attendances.filter(a => a.status === 'late').length,
            absentPermission: attendances.filter(a => a.status === 'absent_permission').length,
            details: students.map(student => {
                const att = attendances.find(a => a.studentId.toString() === student._id.toString());
                return {
                    studentId: student._id,
                    studentName: student.fullName,
                    status: att ? att.status : 'absent',
                    checkInTime: att?.checkInTime,
                    note: att?.note || ''
                };
            })
        };

        res.json({
            message: 'Lấy báo cáo lớp thành công',
            data: report
        });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// ==============================
// 3. Báo cáo học phí theo kỳ
// ==============================
const getFinanceReport = async (req, res) => {
    try {
        const { period } = req.query; // '08-2026'
        if (!period || typeof period !== 'string' || !period.trim()) {
            return res.status(400).json({ message: 'Vui lòng cung cấp period hợp lệ (MM-YYYY)' });
        }
        const cleanPeriod = period.trim();

        const tenantFilter = buildTenantFilter(req);
        const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
        const invoiceMatch = {
            period: cleanPeriod,
            status: { $ne: 'cancelled' },
            ...(scopedClassIds !== null ? { classroomId: { $in: scopedClassIds } } : {}),
            ...tenantFilter
        };
        const studentMatch = {
            status: 'enrolled',
            ...(scopedClassIds !== null ? { classroomId: { $in: scopedClassIds } } : {}),
            ...tenantFilter
        };

        // Truy vấn song song hóa đơn trong kỳ, học sinh đang theo học & thống kê theo lớp (tránh N+1) [P1-13]
        const [invoices, enrolledStudents, byClass] = await Promise.all([
            TuitionFee.find(invoiceMatch)
                .select('studentId totalAmount paidAmount status')
                .lean(),
            Student.find(studentMatch)
                .select('_id studentCode fullName classroomId className')
                .sort({ className: 1, fullName: 1 })
                .lean(),
            TuitionFee.aggregate([
                { $match: invoiceMatch },
                {
                    $group: {
                        _id: '$classroomId',
                        className: { $first: '$className' },
                        totalStudents: { $sum: 1 },
                        totalAmount: { $sum: '$totalAmount' },
                        paidAmount: { $sum: '$paidAmount' },
                        paidCount: {
                            $sum: { $cond: [{ $eq: ['$status', 'paid'] }, 1, 0] }
                        }
                    }
                }
            ])
        ]);

        const totalInvoices = invoices.length;
        const totalAmount = invoices.reduce((sum, inv) => sum + inv.totalAmount, 0);
        const totalPaid = invoices.reduce((sum, inv) => sum + inv.paidAmount, 0);
        const totalRemaining = totalAmount - totalPaid;

        const paidCount = invoices.filter(inv => inv.status === 'paid').length;
        const partialCount = invoices.filter(inv => inv.status === 'partial').length;
        const unpaidCount = invoices.filter(inv => inv.status === 'unpaid').length;

        const invoicedStudentIds = new Set(
            invoices.map((inv) => (inv.studentId ? String(inv.studentId) : '')).filter(Boolean)
        );
        const uninvoicedList = enrolledStudents.filter((stu) => !invoicedStudentIds.has(String(stu._id)));
        const totalEnrolledStudents = enrolledStudents.length;
        const uninvoicedStudentsCount = uninvoicedList.length;
        const invoicedStudentsCount = Math.max(0, totalEnrolledStudents - uninvoicedStudentsCount);

        res.json({
            message: 'Lấy báo cáo tài chính thành công',
            data: {
                period: cleanPeriod,
                totalInvoices,
                totalAmount,
                totalPaid,
                totalRemaining,
                statusCounts: { paid: paidCount, partial: partialCount, unpaid: unpaidCount },
                byClass,
                coverage: {
                    totalEnrolledStudents,
                    invoicedStudentsCount,
                    uninvoicedStudentsCount,
                    uninvoicedStudents: uninvoicedList.slice(0, 300).map((s) => ({
                        _id: s._id,
                        studentCode: s.studentCode || '',
                        fullName: s.fullName || '',
                        classroomId: s.classroomId || null,
                        className: s.className || 'Chưa xếp lớp'
                    }))
                }
            }
        });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// ==============================
// 4. Lưu báo cáo vào database
// ==============================
const VALID_REPORT_TYPES = new Set(['student', 'attendance', 'finance', 'hr', 'class']);
const VALID_REPORT_PERIODS = new Set(['daily', 'weekly', 'monthly', 'quarterly', 'yearly']);

const saveReport = async (req, res) => {
    try {
        const { reportType, period, periodValue, data, note } = req.body || {};
        if (!VALID_REPORT_TYPES.has(String(reportType || ''))) {
            return res.status(400).json({ message: 'Loại báo cáo không hợp lệ' });
        }
        if (!VALID_REPORT_PERIODS.has(String(period || ''))) {
            return res.status(400).json({ message: 'Kỳ báo cáo không hợp lệ' });
        }
        if (!String(periodValue || '').trim()) {
            return res.status(400).json({ message: 'Giá trị kỳ báo cáo không được để trống' });
        }
        if (data === undefined || data === null) {
            return res.status(400).json({ message: 'Dữ liệu nội dung báo cáo không được để trống' });
        }
        const tenantId = req.tenantId || req.user?.tenantId;

        const report = new Report({
            ...(tenantId ? { tenantId } : {}),
            reportType,
            period,
            periodValue: String(periodValue).trim(),
            data,
            generatedBy: req.user._id,
            generatedByName: req.user.profile?.fullName || req.user.username,
            note: note ? String(note).trim() : undefined
        });

        await report.save();

        res.status(201).json({
            message: 'Lưu báo cáo thành công',
            data: report
        });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// ==============================
// 5. Lấy danh sách báo cáo đã lưu
// ==============================
const getReports = async (req, res) => {
    try {
        const { reportType, period, limit = 20 } = req.query;
        if (reportType !== undefined && typeof reportType !== 'string') {
            return res.status(400).json({ message: 'Loại báo cáo (reportType) không hợp lệ' });
        }
        if (period !== undefined && typeof period !== 'string') {
            return res.status(400).json({ message: 'Kỳ báo cáo (period) không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req);
        const filter = { ...tenantFilter };
        const targetCampus = resolveEffectiveReadCampus(req);
        if (targetCampus) {
            const User = require('../models/zone1_system/User');
            const Employee = require('../models/zone2_hr/Employee');
            const [allEmps, allUsers] = await Promise.all([
                Employee.find({ ...tenantFilter, userId: { $ne: null } }).select('userId campus campusCode').lean(),
                User.find({ ...tenantFilter }).select('_id employeeInfo.campus employeeInfo.campusCode').lean()
            ]);
            const empByUid = new Map(allEmps.map((e) => [String(e.userId), e]));
            const scopedUserIds = allUsers
                .filter((u) => {
                    const emp = empByUid.get(String(u._id));
                    return recordMatchesCampus(
                        targetCampus,
                        emp?.campus || u.employeeInfo?.campus || '',
                        emp?.campusCode || u.employeeInfo?.campusCode || ''
                    );
                })
                .map((u) => u._id);
            filter.generatedBy = { $in: scopedUserIds };
        }
        if (typeof reportType === 'string' && reportType.trim()) filter.reportType = reportType.trim();
        if (typeof period === 'string' && period.trim()) filter.period = period.trim();

        const parsedLimit = Number.parseInt(String(limit ?? '20'), 10);
        const safeLimit = Number.isSafeInteger(parsedLimit) && parsedLimit > 0 ? Math.min(100, parsedLimit) : 20;

        const reports = await Report.find(filter)
            .sort({ generatedAt: -1 })
            .limit(safeLimit)
            .lean();

        res.json({
            message: 'Lấy danh sách báo cáo thành công',
            data: reports
        });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// ==============================
// 6. Xem chi tiết báo cáo
// ==============================
const getReportById = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'ID báo cáo không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req);
        const report = await Report.findOne({ _id: id, ...tenantFilter }).lean();
        if (!report) {
            return res.status(404).json({ message: 'Không tìm thấy báo cáo' });
        }
        const campusCtx = getReqCampusContext(req);
        if (campusCtx.isBranchLocked && report.generatedBy) {
            const User = require('../models/zone1_system/User');
            const Employee = require('../models/zone2_hr/Employee');
            const [authorEmp, authorUser] = await Promise.all([
                Employee.findOne({ ...tenantFilter, userId: report.generatedBy }).select('campus campusCode').lean(),
                User.findOne({ ...tenantFilter, _id: report.generatedBy }).select('employeeInfo.campus employeeInfo.campusCode').lean()
            ]);
            const matches = recordMatchesCampus(
                campusCtx.targetCampus,
                authorEmp?.campus || authorUser?.employeeInfo?.campus || '',
                authorEmp?.campusCode || authorUser?.employeeInfo?.campusCode || ''
            );
            if (!matches) {
                return res.status(403).json({ message: 'Báo cáo này không thuộc phạm vi phân hiệu của bạn' });
            }
        }
        res.json({
            message: 'Lấy chi tiết báo cáo thành công',
            data: report
        });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// ==============================
// 7. Công bố báo cáo (publish)
// ==============================
const publishReport = async (req, res) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            return res.status(400).json({ message: 'ID báo cáo không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req);
        const campusCtx = getReqCampusContext(req);
        if (campusCtx.isBranchLocked) {
            const existingReport = await Report.findOne({ _id: id, ...tenantFilter }).select('generatedBy').lean();
            if (!existingReport) {
                return res.status(404).json({ message: 'Không tìm thấy báo cáo' });
            }
            if (existingReport.generatedBy) {
                const User = require('../models/zone1_system/User');
                const Employee = require('../models/zone2_hr/Employee');
                const [authorEmp, authorUser] = await Promise.all([
                    Employee.findOne({ ...tenantFilter, userId: existingReport.generatedBy }).select('campus campusCode').lean(),
                    User.findOne({ ...tenantFilter, _id: existingReport.generatedBy }).select('employeeInfo.campus employeeInfo.campusCode').lean()
                ]);
                const matches = recordMatchesCampus(
                    campusCtx.targetCampus,
                    authorEmp?.campus || authorUser?.employeeInfo?.campus || '',
                    authorEmp?.campusCode || authorUser?.employeeInfo?.campusCode || ''
                );
                if (!matches) {
                    return res.status(403).json({ message: 'Báo cáo này không thuộc phạm vi phân hiệu của bạn' });
                }
            }
        }
        const report = await Report.findOneAndUpdate(
            { _id: id, ...tenantFilter },
            { status: 'published' },
            { returnDocument: 'after' }
        );
        if (!report) {
            return res.status(404).json({ message: 'Không tìm thấy báo cáo' });
        }
        res.json({
            message: 'Công bố báo cáo thành công',
            data: report
        });
    } catch (err) {
        logUnexpectedControllerError(err);
        res.status(500).json({ message: 'Lỗi server' });
    }
};

// ==============================
// 8. Báo cáo tổng hợp Hiệu trưởng & Điều hành Phó Hiệu trưởng
// ==============================
const getExecutiveSummary = async (req, res) => {
    try {
        const data = await buildPrincipalDashboardSummary(req, {
            month: req.query.month
        });
        return res.json({
            success: true,
            message: 'Tổng hợp báo cáo Ban Giám hiệu thành công',
            data
        });
    } catch (err) {
        logUnexpectedControllerError('Lỗi tổng hợp báo cáo Ban Giám hiệu:', err);
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.statusCode ? err.message : 'Không thể tổng hợp dữ liệu báo cáo Ban Giám hiệu'
        });
    }
};

module.exports = {
    getDashboardStats,
    getExecutiveSummary,
    getClassReport,
    getFinanceReport,
    saveReport,
    getReports,
    getReportById,
    publishReport
};
