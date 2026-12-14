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
        const isSchoolWideTeacher =
            req.user.role === 'teacher' && (await hasSchoolWideReadAccessAsync(req.user, req));
        const teacherClassroomIds =
            req.user.role === 'teacher' && !isSchoolWideTeacher
                ? await getTeacherClassroomIds(req.user, req)
                : null;
        const classroomFilter = teacherClassroomIds ? { _id: { $in: teacherClassroomIds }, status: 'active', ...tenantFilter } : { status: 'active', ...tenantFilter };
        const studentFilter = teacherClassroomIds ? { classroomId: { $in: teacherClassroomIds }, status: 'enrolled', ...tenantFilter } : { status: 'enrolled', ...tenantFilter };
        const attendanceFilter = {
            attendDate: { $gte: today, $lt: tomorrow },
            ...(teacherClassroomIds ? { classroomId: { $in: teacherClassroomIds } } : {}),
            ...tenantFilter
        };

        // NOTE: Không ghi đè paymentMatch.tenantId bằng chuỗi req.tenantId vì Payment.aggregate không tự ép kiểu sang ObjectId
        const paymentMatch = { paidAt: { $gte: today, $lt: tomorrow }, ...tenantFilter };

        const User = require('../models/zone1_system/User');
        const Employee = require('../models/zone2_hr/Employee');
        const [
            totalStudents,
            totalClassrooms,
            activeEmployees,
            activeInternalUsers,
            todayRevenue,
            attendedToday,
            recentAttendance,
            totalAttendance,
            attendanceSummary
        ] = await Promise.all([
            Student.countDocuments(studentFilter),
            Classroom.countDocuments(classroomFilter),
            req.user.role === 'teacher' && !isSchoolWideTeacher
                ? Promise.resolve([])
                : Employee.find({ status: { $in: ['active', 'on_leave'] }, ...tenantFilter }).select('userId position').lean(),
            req.user.role === 'teacher' && !isSchoolWideTeacher
                ? Promise.resolve([])
                : User.find({
                    role: { $in: ['principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'] },
                    status: 'active',
                    ...tenantFilter
                }).select('_id role').lean(),
            req.user.role === 'teacher' ? Promise.resolve([]) : Payment.aggregate([
                { $match: paymentMatch },
                { $group: { _id: null, total: { $sum: '$amount' } } }
            ]),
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
                { $match: attendanceFilter },
                { $group: { _id: '$status', count: { $sum: 1 } } }
            ])
        ]);

        let totalStaff = 1;
        let totalTeachers = 1;
        if (req.user.role !== 'teacher' || isSchoolWideTeacher) {
            const linkedUserIds = new Set(
                activeEmployees.map((emp) => (emp.userId ? String(emp.userId) : '')).filter(Boolean)
            );
            const unlinkedUsers = activeInternalUsers.filter((u) => !linkedUserIds.has(String(u._id)));
            totalStaff = activeEmployees.length + unlinkedUsers.length;
            totalTeachers =
                activeEmployees.filter((emp) => emp.position === 'teacher').length +
                unlinkedUsers.filter((u) => u.role === 'teacher').length;
        }

        const statusCounts = attendanceSummary.reduce((result, item) => ({ ...result, [item._id]: item.count }), {});
        let staffing = null;
        let staffingError = false;
        if (['admin', 'principal'].includes(req.user.role)) {
            try { staffing = await getStaffingSnapshot(getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE), req); }
            catch (error) { staffingError = true; console.error('Không thể tính phân công nhân sự:', error); }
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
                    todayRevenue: todayRevenue[0]?.total || 0,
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
        console.error(err);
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
        // Kiểm tra lớp tồn tại
        const classroom = await Classroom.findOne({ _id: classroomId, ...tenantFilter }).select('name').lean();
        if (!classroom) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học' });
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
        console.error(err);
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
        // Tất cả hóa đơn trong kỳ
        const invoices = await TuitionFee.find({ period: cleanPeriod, status: { $ne: 'cancelled' }, ...tenantFilter })
            .select('totalAmount paidAmount status')
            .lean();

        const totalInvoices = invoices.length;
        const totalAmount = invoices.reduce((sum, inv) => sum + inv.totalAmount, 0);
        const totalPaid = invoices.reduce((sum, inv) => sum + inv.paidAmount, 0);
        const totalRemaining = totalAmount - totalPaid;

        const paidCount = invoices.filter(inv => inv.status === 'paid').length;
        const partialCount = invoices.filter(inv => inv.status === 'partial').length;
        const unpaidCount = invoices.filter(inv => inv.status === 'unpaid').length;

        // Chi tiết theo lớp
        const byClass = await TuitionFee.aggregate([
            { $match: { period: cleanPeriod, status: { $ne: 'cancelled' }, ...tenantFilter } },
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
        ]);

        res.json({
            message: 'Lấy báo cáo tài chính thành công',
            data: {
                period: cleanPeriod,
                totalInvoices,
                totalAmount,
                totalPaid,
                totalRemaining,
                statusCounts: { paid: paidCount, partial: partialCount, unpaid: unpaidCount },
                byClass
            }
        });
    } catch (err) {
        console.error(err);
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
        console.error(err);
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
        console.error(err);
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
        res.json({
            message: 'Lấy chi tiết báo cáo thành công',
            data: report
        });
    } catch (err) {
        console.error(err);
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
        console.error(err);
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
        console.error('Lỗi tổng hợp báo cáo Ban Giám hiệu:', err);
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
