'use strict';

/**
 * @fileoverview Dịch vụ Tổng hợp Báo cáo Toàn trường cho Hiệu trưởng & Điều hành Chuyên môn – Bán trú cho Phó Hiệu trưởng.
 *
 * Nguyên tắc kiến trúc & nghiệp vụ:
 * 1. Tách biệt rõ 2 chế độ làm việc thực tế tại trường Mầm non:
 *    - `principal` (Hiệu trưởng): Xem trọn vẹn 5 trụ cột báo cáo toàn trường (Tài chính Thu–Chi–Công nợ,
 *      Sĩ số & Biến động học sinh, Nhân sự & Quỹ lương, An toàn Bán trú 24h, Góp ý Phụ huynh & An ninh)
 *      cùng Hàng đợi Phê duyệt chốt cuối (Bảng lương, Hoàn học phí, Chi vận hành).
 *    - `vice_principal` (Phó Hiệu trưởng): Tập trung điều hành chuyên môn giảng dạy, chăm sóc bé hàng ngày,
 *      điểm danh – đón trả từng lớp, thực đơn – suất nấu – lưu mẫu 24h, duyệt nghỉ phép GV & phản hồi phụ huynh;
 *      ẩn hoàn toàn dữ liệu Sổ quỹ thu-chi và Quỹ lương tổng của Hiệu trưởng ngay từ tầng dịch vụ.
 * 2. Tối ưu hiệu năng: Chạy song song toàn bộ truy vấn qua `Promise.all`, dùng `.lean()`, `.select()`,
 *    tuyệt đối không phát sinh truy vấn lặp N+1 và luôn đặt điều kiện cô lập `tenantId`.
 */

const Tenant = require('../models/zone1_system/Tenant');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const PickupRecord = require('../models/zone3_school/PickupRecord');
const ClassroomDailyCareReport = require('../models/zone3_school/ClassroomDailyCareReport');
const StudentProfileChangeRequest = require('../models/zone3_school/StudentProfileChangeRequest');
const ParentFeedback = require('../models/zone3_school/ParentFeedback');
const SecurityIncident = require('../models/zone3_school/SecurityIncident');
const Employee = require('../models/zone2_hr/Employee');
const AttendanceRecord = require('../models/zone2_hr/AttendanceRecord');
const LeaveRequest = require('../models/zone2_hr/LeaveRequest');
const Payroll = require('../models/zone2_hr/Payroll');
const TuitionFee = require('../models/zone4_finance/TuitionFee');
const TuitionRefundRequest = require('../models/zone4_finance/TuitionRefundRequest');
const OperatingExpenseRequest = require('../models/zone4_finance/OperatingExpenseRequest');
const Menu = require('../models/zone5_nutrition/Menu');
const MealServing = require('../models/zone5_nutrition/MealServing');
const { hasRealAllergy } = require('../utils/healthDeclarationNormalizer');
const { formatStudentAllergyLabels } = require('../utils/allergenFormatter');
const { computeMenuScheduleReminders } = require('./menuApprovalPolicyService');
const {
  EMPTY_CLASSROOM_LABEL,
  hasEnrolledStudentsInClass,
  summarizeClassroomEnrollmentBuckets
} = require('../utils/classroomOperationalStatsHelper');
const FoodInspection = require('../models/zone5_nutrition/FoodInspection');
const Inventory = require('../models/zone5_nutrition/Inventory');
const ProcurementRequest = require('../models/zone6_procurement/ProcurementRequest');
const { buildAccountingReport } = require('../controllers/accountingReportController');
const { getStaffingSnapshot } = require('./staffingService');
const { buildTenantFilter, assertTenantContext } = require('./tenantFilterService');
const {
  DEFAULT_SCHOOL_TIMEZONE,
  getWorkDate,
  startOfWorkDate
} = require('../utils/dateHelpers');

const MONTH_PATTERN = /^(20\d{2})-(0[1-9]|1[0-2])$/;
const DEFAULT_CAMPUS = 'Cơ sở chính';

const normalizeCampusName = (value) => String(value || '').trim() || DEFAULT_CAMPUS;

const AGE_GROUP_BUCKET = (ageGroup = '') => {
  const val = String(ageGroup || '').trim();
  if (['6-12m', '1-2', '2-3'].includes(val) || /nhà trẻ/i.test(val)) {
    return 'nursery';
  }
  return 'kindergarten';
};

/**
 * Xác định người dùng hiện tại là Phó Hiệu trưởng (`vice_principal`) hay Hiệu trưởng (`principal`).
 *
 * @param {object} user
 * @param {object | null} actorEmployee
 * @returns {boolean}
 */
const resolveIsVicePrincipal = (user, actorEmployee = null) => {
  if (!user || user.role === 'admin') return false;
  const pos = actorEmployee?.position || user.employeeInfo?.position || '';
  return pos === 'vice_principal';
};

/**
 * Tổng hợp bức tranh điều hành / báo cáo theo vai trò Hiệu trưởng hoặc Phó Hiệu trưởng.
 *
 * @param {import('express').Request} req
 * @param {{ month?: string }} [options]
 * @returns {Promise<object>}
 */
const buildPrincipalDashboardSummary = async (req, options = {}) => {
  assertTenantContext(req);
  const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });

  const today = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
  const defaultMonth = today.slice(0, 7);
  const selectedMonth = MONTH_PATTERN.test(String(options.month || '').trim())
    ? String(options.month).trim()
    : defaultMonth;

  const rawCampus = options.campus !== undefined ? options.campus : req.query?.campus;
  const selectedCampus =
    typeof rawCampus === 'string' && rawCampus.trim() && rawCampus.trim().toLowerCase() !== 'all'
      ? rawCampus.trim()
      : 'all';
  const matchesSelectedCampus = (campusVal) =>
    selectedCampus === 'all' ||
    normalizeCampusName(campusVal).toLowerCase() === selectedCampus.toLowerCase();

  const [year, monthNumber] = selectedMonth.split('-').map(Number);
  const tuitionPeriod = `${String(monthNumber).padStart(2, '0')}-${year}`;
  const monthStart = new Date(Date.UTC(year, monthNumber - 1, 1, 0, 0, 0));
  const nextMonthStart = new Date(Date.UTC(year, monthNumber, 1, 0, 0, 0));

  const todayStart = startOfWorkDate(today);
  const tomorrowStart = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);

  // Kiểm tra chức danh thực tế của tài khoản đang đăng nhập để phân tách quyền dữ liệu nhạy cảm
  const actorEmployee = req.user?._id
    ? await Employee.findOne({ userId: req.user._id, ...tenantFilter })
        .select('position fullName campus departmentName')
        .lean()
    : null;
  const isVicePrincipal = resolveIsVicePrincipal(req.user, actorEmployee);
  const workspaceMode = isVicePrincipal ? 'vice_principal' : 'principal';

  // Bước 1: Chạy song song toàn bộ truy vấn đọc dữ liệu nghiệp vụ (0 lỗi N+1)
  const tenantId = req.tenantId || req.user?.tenantId || null;
  const [
    tenantDoc,
    allActiveClassrooms,
    allStudentsRaw,
    todayAttendances,
    confirmedPickups,
    todayCareReports,
    allStaffEmployees,
    allStaffAttendancesToday,
    staffingSnapshot,
    menusToday,
    pendingApprovalMenus,
    allMealServingsToday,
    inspectionsToday,
    nearExpiryItems,
    pendingLeaves,
    pendingLeaveCount,
    pendingProfileChangesCount,
    pendingProfileChanges,
    pendingFeedbackCount,
    monthlyFeedbackCount,
    recentFeedbacks,
    openIncidents,
    accountingData,
    allMonthInvoices,
    monthPayrolls,
    pendingRefunds,
    pendingOperatingExpenses,
    pendingProcurementRequests
  ] = await Promise.all([
    tenantId
      ? Tenant.findById(tenantId).select('name campuses').lean()
      : Promise.resolve(null),
    Classroom.find({ status: 'active', ...tenantFilter })
      .select('name fullName ageGroup campus schoolYear maxSize teachers homeroomTeacherId')
      .populate({ path: 'homeroomTeacherId', match: tenantFilter, select: 'username profile.fullName' })
      .sort({ campus: 1, ageGroup: 1, name: 1 })
      .lean(),
    Student.find({ ...tenantFilter })
      .select('fullName studentCode classroomId className campus status admissionDate enrollmentDate exitDate allergies dietaryRestrictions dietaryNote foodTexture disease')
      .lean(),
    StudentAttendance.find({
      ...tenantFilter,
      $or: [
        { attendanceDateKey: today },
        { attendDate: { $gte: todayStart, $lt: tomorrowStart } }
      ]
    })
      .select('studentId classroomId status checkInTime checkOutTime')
      .lean(),
    PickupRecord.find({ pickupDate: today, status: 'confirmed', ...tenantFilter })
      .select('studentId classroomId confirmedAt')
      .lean(),
    ClassroomDailyCareReport.find({ dateKey: today, ...tenantFilter })
      .select('classroomId className meals sleep health activities studentNotes recordedByName updatedAt')
      .lean(),
    Employee.find({ status: { $in: ['active', 'on_leave'] }, ...tenantFilter })
      .select('fullName employeeCode userId position payrollRole status campus departmentName salaryConfig.baseSalary')
      .lean(),
    AttendanceRecord.find({
      workDate: { $gte: todayStart, $lt: tomorrowStart },
      ...tenantFilter
    })
      .select('userId employeeName checkInTime checkOutTime isLate status')
      .lean(),
    getStaffingSnapshot(today, req).catch(() => ({
      teacherShortages: [],
      uncoveredShifts: [],
      missingTeacherTotal: 0
    })),
    Menu.find({
      status: { $in: ['published', 'approved'] },
      startDate: { $lte: todayStart },
      endDate: { $gte: todayStart },
      ...tenantFilter
    })
      .select('name className menuScope scopeLabel sharedGroupKey weekNumber schoolYear startDate endDate status')
      .limit(10)
      .lean(),
    Menu.find({ status: 'pending_approval', ...tenantFilter })
      .select('_id sharedGroupKey')
      .lean(),
    MealServing.find({ dateKey: today, ...tenantFilter })
      .select('classroomId reportedPresentCount plannedAtCook cookedCount deliveredCount receivedCount')
      .lean(),
    FoodInspection.find({
      ...tenantFilter,
      $or: [
        { mealDateKey: today },
        { mealDate: { $gte: todayStart, $lt: tomorrowStart } }
      ]
    })
      .select('mealType stage step3_serving inspectorName updatedAt')
      .lean(),
    Inventory.find({
      status: { $in: ['near_expiry', 'expired'] },
      ...tenantFilter
    })
      .select('ingredientName expiryDate status quantity unit')
      .limit(10)
      .lean(),
    LeaveRequest.find({ status: 'pending', ...tenantFilter })
      .select('employeeName leaveType startDate endDate reason createdAt')
      .sort({ createdAt: -1 })
      .limit(6)
      .lean(),
    LeaveRequest.countDocuments({ status: 'pending', ...tenantFilter }),
    StudentProfileChangeRequest.countDocuments({ status: 'pending', ...tenantFilter }),
    StudentProfileChangeRequest.find({ status: 'pending', ...tenantFilter })
      .select('studentName className requesterName createdAt')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    ParentFeedback.countDocuments({ status: 'pending', ...tenantFilter }),
    ParentFeedback.countDocuments({
      createdAt: { $gte: monthStart, $lt: nextMonthStart },
      ...tenantFilter
    }),
    ParentFeedback.find({ ...tenantFilter })
      .select('studentName className parentName category subject message status createdAt')
      .sort({ status: 1, createdAt: -1 })
      .limit(6)
      .lean(),
    SecurityIncident.find({ status: { $ne: 'closed' }, ...tenantFilter })
      .select('category location description severity status createdAt acknowledgedAt')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
    // Các khối dữ liệu tài chính & bảng lương nhạy cảm chỉ truy vấn khi là Hiệu trưởng / Admin
    !isVicePrincipal
      ? buildAccountingReport(selectedMonth, null, req).catch(() => null)
      : Promise.resolve(null),
    !isVicePrincipal
      ? TuitionFee.find({ period: tuitionPeriod, status: { $ne: 'cancelled' }, ...tenantFilter })
          .select('classroomId status totalAmount paidAmount')
          .lean()
      : Promise.resolve([]),
    !isVicePrincipal
      ? Payroll.find({ year, month: monthNumber, ...tenantFilter })
          .select('status netSalary')
          .lean()
      : Promise.resolve([]),
    !isVicePrincipal
      ? TuitionRefundRequest.find({ status: 'pending', ...tenantFilter })
          .select('invoiceId amount reason createdAt')
          .populate('invoiceId', 'studentName className period')
          .sort({ createdAt: -1 })
          .limit(20)
          .lean()
      : Promise.resolve([]),
    !isVicePrincipal
      ? OperatingExpenseRequest.find({ status: 'pending', ...tenantFilter })
          .select('amount payee description category createdAt')
          .sort({ createdAt: -1 })
          .limit(20)
          .lean()
      : Promise.resolve([]),
    !isVicePrincipal
      ? ProcurementRequest.find({ status: 'pending', ...tenantFilter })
          .select('totalEstimatedCost')
          .lean()
      : Promise.resolve([])
  ]);

  // Tổng hợp danh mục Phân hiệu của trường kèm số lớp đang hoạt động theo từng phân hiệu
  const campusMap = new Map();
  if (Array.isArray(tenantDoc?.campuses)) {
    for (const cp of tenantDoc.campuses) {
      const cpName = normalizeCampusName(cp?.name);
      const key = cpName.toLowerCase();
      if (!campusMap.has(key)) {
        campusMap.set(key, {
          code: cp?.code || cpName,
          name: cpName,
          isActive: cp?.isActive !== false,
          classCount: 0
        });
      }
    }
  }
  for (const cls of allActiveClassrooms) {
    const cpName = normalizeCampusName(cls.campus);
    const key = cpName.toLowerCase();
    if (!campusMap.has(key)) {
      campusMap.set(key, { code: cpName, name: cpName, isActive: true, classCount: 0 });
    }
    campusMap.get(key).classCount += 1;
  }
  if (campusMap.size === 0) {
    campusMap.set(DEFAULT_CAMPUS.toLowerCase(), {
      code: 'CS-CHINH',
      name: DEFAULT_CAMPUS,
      isActive: true,
      classCount: 0
    });
  }
  const campuses = [...campusMap.values()];

  // Lọc dữ liệu Lớp học, Học sinh, Điểm danh, Suất ăn và Nhân sự theo Phân hiệu đang chọn
  const classrooms =
    selectedCampus === 'all'
      ? allActiveClassrooms
      : allActiveClassrooms.filter((cls) => matchesSelectedCampus(cls.campus));
  const scopedClassroomIdSet = new Set(classrooms.map((cls) => String(cls._id)));
  const allClassCampusById = new Map(
    allActiveClassrooms.map((cls) => [String(cls._id), normalizeCampusName(cls.campus)])
  );

  const allStudents =
    selectedCampus === 'all'
      ? allStudentsRaw
      : allStudentsRaw.filter((st) => {
          if (st.classroomId) {
            if (scopedClassroomIdSet.has(String(st.classroomId))) return true;
            const knownClassCampus = allClassCampusById.get(String(st.classroomId));
            if (knownClassCampus) return matchesSelectedCampus(knownClassCampus);
          }
          return st.campus ? matchesSelectedCampus(st.campus) : false;
        });

  const mealServingsToday =
    selectedCampus === 'all'
      ? allMealServingsToday
      : allMealServingsToday.filter((ms) => scopedClassroomIdSet.has(String(ms.classroomId)));

  const staffEmployees =
    selectedCampus === 'all'
      ? allStaffEmployees
      : allStaffEmployees.filter((emp) => matchesSelectedCampus(emp.campus));
  const scopedStaffUserIdSet = new Set(
    staffEmployees.map((emp) => (emp.userId ? String(emp.userId) : '')).filter(Boolean)
  );
  const staffAttendancesToday =
    selectedCampus === 'all'
      ? allStaffAttendancesToday
      : allStaffAttendancesToday.filter((att) => scopedStaffUserIdSet.has(String(att.userId)));

  const monthInvoices =
    selectedCampus === 'all'
      ? allMonthInvoices
      : allMonthInvoices.filter(
          (inv) => inv.classroomId && scopedClassroomIdSet.has(String(inv.classroomId))
        );

  // Bước 2: Tổng hợp Sĩ số, Biến động Học sinh & Điểm danh từng lớp hôm nay
  const enrolledStudents = [];
  let pendingAdmissionCount = 0;
  let temporarilyAbsentCount = 0;
  let withdrawnOrTransferredCount = 0;
  let newAdmissionsInMonth = 0;

  for (const st of allStudents) {
    if (st.status === 'enrolled') {
      enrolledStudents.push(st);
    } else if (st.status === 'pending_admission') {
      pendingAdmissionCount += 1;
    } else if (st.status === 'temporarily_absent') {
      temporarilyAbsentCount += 1;
    } else if (['withdrawn', 'transferred'].includes(st.status)) {
      withdrawnOrTransferredCount += 1;
    }

    const admitRef = st.admissionDate || st.enrollmentDate;
    if (admitRef) {
      const d = new Date(admitRef);
      if (!Number.isNaN(d.getTime()) && d >= monthStart && d < nextMonthStart) {
        newAdmissionsInMonth += 1;
      }
    }
  }

  const attendanceByStudentId = new Map();
  for (const att of todayAttendances) {
    attendanceByStudentId.set(String(att.studentId), att);
  }
  const pickedUpStudentSet = new Set(confirmedPickups.map((p) => String(p.studentId)));
  const careReportByClassId = new Map(todayCareReports.map((cr) => [String(cr.classroomId), cr]));
  const mealServingByClassId = new Map(mealServingsToday.map((ms) => [String(ms.classroomId), ms]));

  const studentsByClassId = new Map();
  for (const st of enrolledStudents) {
    const key = String(st.classroomId || 'unassigned');
    if (!studentsByClassId.has(key)) studentsByClassId.set(key, []);
    studentsByClassId.get(key).push(st);
  }

  let presentToday = 0;
  let lateToday = 0;
  let excusedAbsentToday = 0;
  let unexcusedAbsentToday = 0;
  let notCheckedInToday = 0;
  let pickedUpToday = 0;
  let atSchoolWaitingPickup = 0;
  let totalCapacity = 0;
  let nurseryEnrolled = 0;
  let nurseryAttended = 0;
  let kindergartenEnrolled = 0;
  let kindergartenAttended = 0;

  const classBreakdown = classrooms.map((cls) => {
    const cId = String(cls._id);
    const clsStudents = studentsByClassId.get(cId) || [];
    const cap = Math.max(0, Number(cls.maxSize || 0));
    totalCapacity += cap;

    let clsPresent = 0;
    let clsLate = 0;
    let clsExcused = 0;
    let clsUnexcused = 0;
    let clsUnmarked = 0;
    let clsPickedUp = 0;
    let clsWaiting = 0;
    let clsAllergyCount = 0;

    for (const st of clsStudents) {
      if (hasRealAllergy(st)) {
        clsAllergyCount += 1;
      }
      const att = attendanceByStudentId.get(String(st._id));
      if (!att) {
        clsUnmarked += 1;
      } else if (att.status === 'present') {
        clsPresent += 1;
      } else if (att.status === 'late') {
        clsLate += 1;
      } else if (att.status === 'absent_permission') {
        clsExcused += 1;
      } else if (att.status === 'absent') {
        clsUnexcused += 1;
      } else {
        clsUnmarked += 1;
      }

      if (att && (att.status === 'present' || att.status === 'late')) {
        if (att.checkOutTime || pickedUpStudentSet.has(String(st._id))) {
          clsPickedUp += 1;
        } else {
          clsWaiting += 1;
        }
      }
    }

    const clsAttended = clsPresent + clsLate;
    presentToday += clsPresent;
    lateToday += clsLate;
    excusedAbsentToday += clsExcused;
    unexcusedAbsentToday += clsUnexcused;
    notCheckedInToday += clsUnmarked;
    pickedUpToday += clsPickedUp;
    atSchoolWaitingPickup += clsWaiting;

    const bucket = AGE_GROUP_BUCKET(cls.ageGroup);
    if (bucket === 'nursery') {
      nurseryEnrolled += clsStudents.length;
      nurseryAttended += clsAttended;
    } else {
      kindergartenEnrolled += clsStudents.length;
      kindergartenAttended += clsAttended;
    }

    const careDoc = careReportByClassId.get(cId) || null;
    const mealDoc = mealServingByClassId.get(cId) || null;
    const homeroom = Array.isArray(cls.teachers)
      ? cls.teachers.find((t) => t.role === 'homeroom')
      : null;
    const populatedHomeroomName =
      cls.homeroomTeacherId?.profile?.fullName || cls.homeroomTeacherId?.username || '';

    return {
      classroomId: cls._id,
      className: cls.name,
      fullName: cls.fullName || '',
      ageGroup: cls.ageGroup || '',
      ageBucket: bucket,
      campus: cls.campus || 'Cơ sở chính',
      homeroomTeacherName: homeroom?.teacherName || populatedHomeroomName || 'Chưa phân công',
      enrolled: clsStudents.length,
      hasEnrolledStudents: hasEnrolledStudentsInClass(clsStudents.length),
      emptyStatusLabel: hasEnrolledStudentsInClass(clsStudents.length) ? '' : EMPTY_CLASSROOM_LABEL,
      capacity: cap,
      attendedToday: clsAttended,
      presentToday: clsPresent,
      lateToday: clsLate,
      absentToday: clsExcused + clsUnexcused,
      notCheckedInToday: clsUnmarked,
      pickedUpToday: clsPickedUp,
      waitingPickupToday: clsWaiting,
      allergyCount: clsAllergyCount,
      attendanceRate: clsStudents.length > 0 ? Math.round((clsAttended / clsStudents.length) * 100) : 0,
      hasDailyCareToday: Boolean(careDoc),
      careSummary: careDoc
        ? {
            meals: careDoc.meals || '',
            sleep: careDoc.sleep || '',
            health: careDoc.health || '',
            studentNoteCount: Array.isArray(careDoc.studentNotes) ? careDoc.studentNotes.length : 0,
            recordedByName: careDoc.recordedByName || ''
          }
        : null,
      mealServing: mealDoc
        ? {
            reportedPresentCount: mealDoc.reportedPresentCount,
            plannedAtCook: mealDoc.plannedAtCook,
            cookedCount: mealDoc.cookedCount,
            deliveredCount: mealDoc.deliveredCount,
            receivedCount: mealDoc.receivedCount
          }
        : null
    };
  });

  const totalEnrolled = enrolledStudents.length;
  const attendedToday = presentToday + lateToday;
  const todayAttendanceRate = totalEnrolled > 0 ? Math.round((attendedToday / totalEnrolled) * 100) : 0;
  const occupancyRate = totalCapacity > 0 ? Math.round((totalEnrolled / totalCapacity) * 100) : 0;
  const enrollmentBuckets = summarizeClassroomEnrollmentBuckets(classBreakdown, (c) => c.enrolled);
  const classesCompletedAttendance = classBreakdown.filter(
    (c) => c.enrolled > 0 && c.notCheckedInToday === 0
  ).length;
  const classesWithDailyCare = classBreakdown.filter((c) => c.enrolled > 0 && c.hasDailyCareToday).length;

  // Bước 3: Tổng hợp Nhân sự & Quỹ lương
  const activeStaffCount = staffEmployees.filter((e) => e.status === 'active').length;
  const onLeaveStaffCount = staffEmployees.filter((e) => e.status === 'on_leave').length;
  const checkedInStaffSet = new Set(staffAttendancesToday.map((a) => String(a.userId)));
  const checkedInStaffToday = checkedInStaffSet.size;
  const lateStaffToday = staffAttendancesToday.filter((a) => a.isLate).length;

  const teacherShortages = (staffingSnapshot?.teacherShortages || [])
    .filter((item) => selectedCampus === 'all' || scopedClassroomIdSet.has(String(item._id)))
    .map((item) => ({
      classroomId: item._id,
      className: item.name,
      requiredTeachers: item.requiredTeachers,
      presentTeachers: item.presentTeachers,
      missingTeachers: item.missingTeachers
    }));
  const scopedMissingTeacherTotal =
    selectedCampus === 'all'
      ? staffingSnapshot?.missingTeacherTotal || 0
      : teacherShortages.reduce((sum, item) => sum + (Number(item.missingTeachers) || 0), 0);

  let payrollSummary = null;
  if (!isVicePrincipal) {
    const totalPayrollNet = monthPayrolls.reduce((s, p) => s + (Number(p.netSalary) || 0), 0);
    const estimatedMonthlyBaseFund = staffEmployees
      .filter((e) => e.status === 'active')
      .reduce((s, e) => s + (Number(e.salaryConfig?.baseSalary) || 0), 0);
    const reviewedPayrolls = monthPayrolls.filter((p) => p.status === 'reviewed');
    const paidPayrolls = monthPayrolls.filter((p) => p.status === 'paid');
    const confirmedPayrolls = monthPayrolls.filter((p) => p.status === 'confirmed');

    payrollSummary = {
      month: selectedMonth,
      payrollRecordCount: monthPayrolls.length,
      totalNetSalary: totalPayrollNet,
      estimatedBaseFund: estimatedMonthlyBaseFund,
      pendingApprovalCount: reviewedPayrolls.length,
      pendingApprovalAmount: reviewedPayrolls.reduce((s, p) => s + (Number(p.netSalary) || 0), 0),
      confirmedCount: confirmedPayrolls.length,
      paidCount: paidPayrolls.length,
      paidAmount: paidPayrolls.reduce((s, p) => s + (Number(p.netSalary) || 0), 0)
    };
  }

  // Bước 4: Tổng hợp Tài chính tháng (Chỉ Hiệu trưởng / Admin)
  let financeSummary = null;
  if (!isVicePrincipal) {
    const invTotal = monthInvoices.length;
    const invPaid = monthInvoices.filter((i) => i.status === 'paid').length;
    const invPartial = monthInvoices.filter((i) => i.status === 'partial').length;
    const invUnpaid = monthInvoices.filter((i) => i.status === 'unpaid').length;

    const totalBilled =
      selectedCampus === 'all'
        ? accountingData?.invoicePeriod?.billed ??
          monthInvoices.reduce((s, i) => s + (Number(i.totalAmount) || 0), 0)
        : monthInvoices.reduce((s, i) => s + (Number(i.totalAmount) || 0), 0);
    const totalCollected =
      selectedCampus === 'all'
        ? accountingData?.invoicePeriod?.paidToDate ??
          monthInvoices.reduce((s, i) => s + (Number(i.paidAmount) || 0), 0)
        : monthInvoices.reduce((s, i) => s + (Number(i.paidAmount) || 0), 0);
    const totalRemaining = Math.max(0, totalBilled - totalCollected);
    const overdueDebt = selectedCampus === 'all' ? accountingData?.invoicePeriod?.overdue || 0 : 0;
    const collectionRate = totalBilled > 0 ? Math.round((totalCollected / totalBilled) * 100) : 0;

    const cf = accountingData?.cashFlow || {};
    const tuitionIncome =
      selectedCampus === 'all' ? Number(cf.tuitionIncome ?? totalCollected ?? 0) : totalCollected;
    const payrollOutflow = Number(cf.payrollOutflow || 0);
    const operatingOutflow = Number(cf.operatingOutflow || 0);
    const purchaseOutflow = Number(cf.purchaseOutflow || 0);
    const refundOutflow = Number(cf.tuitionRefundOutflow || 0);
    const totalOutflow = payrollOutflow + operatingOutflow + purchaseOutflow + refundOutflow;
    const netCashflow = tuitionIncome - totalOutflow;

    const byClassFinance = (accountingData?.invoicePeriod?.byClass || [])
      .filter(
        (cls) =>
          selectedCampus === 'all' ||
          (cls.classroomId && scopedClassroomIdSet.has(String(cls.classroomId)))
      )
      .map((cls) => ({
        classroomId: cls.classroomId,
        className: cls.className || 'Chưa xếp lớp',
        invoices: cls.invoices || 0,
        billed: cls.billed || 0,
        paidToDate: cls.paidToDate || 0,
        remaining: cls.remaining || 0,
        collectionRate: cls.billed > 0 ? Math.round((cls.paidToDate / cls.billed) * 100) : 0
      }));

    financeSummary = {
      month: selectedMonth,
      period: tuitionPeriod,
      totalBilled,
      totalCollected,
      totalRemaining,
      overdueDebt,
      collectionRate,
      invoiceCounts: {
        total: invTotal,
        paid: invPaid,
        partial: invPartial,
        unpaid: invUnpaid
      },
      cashflow: {
        tuitionIncome,
        payrollOutflow,
        operatingOutflow,
        purchaseOutflow,
        refundOutflow,
        totalOutflow,
        netCashflow
      },
      byClass: byClassFinance
    };
  }

  // Bước 5: Tổng hợp An toàn Bếp ăn Bán trú & Lưu mẫu 24h
  let plannedMealsToday = 0;
  let cookedMealsToday = 0;
  let deliveredMealsToday = 0;
  let receivedMealsToday = 0;
  const mealDiscrepancies = [];

  const classNameMap = new Map(classrooms.map((c) => [String(c._id), c.name]));
  for (const ms of mealServingsToday) {
    const plannedCountForClass =
      ms.plannedAtCook != null
        ? Number(ms.plannedAtCook)
        : ms.reportedPresentCount != null
          ? Number(ms.reportedPresentCount)
          : 0;
    plannedMealsToday += plannedCountForClass;
    cookedMealsToday += Number(ms.cookedCount || 0);
    deliveredMealsToday += Number(ms.deliveredCount || 0);
    receivedMealsToday += Number(ms.receivedCount || 0);

    const clsName = classNameMap.get(String(ms.classroomId)) || 'Lớp học';
    if (
      ms.deliveredCount !== null &&
      ms.receivedCount !== null &&
      ms.deliveredCount !== ms.receivedCount
    ) {
      mealDiscrepancies.push({
        className: clsName,
        message: `Lệch suất giao/nhận: Bếp giao ${ms.deliveredCount} – Lớp nhận ${ms.receivedCount}`
      });
    } else if (
      ms.cookedCount != null &&
      ms.plannedAtCook != null &&
      Number(ms.cookedCount) < Number(ms.plannedAtCook)
    ) {
      mealDiscrepancies.push({
        className: clsName,
        message: `Nấu thấp hơn báo suất: Báo ${ms.plannedAtCook} – Thực nấu ${ms.cookedCount}`
      });
    }
  }

  const storedSamplesCount = inspectionsToday.filter(
    (ins) => ins.step3_serving?.foodSampleStored === true || ins.stage === 'ready'
  ).length;
  const heldInspectionsCount = inspectionsToday.filter((ins) => ins.stage === 'held').length;

  const allergyStudents = enrolledStudents
    .filter((st) => classNameMap.has(String(st.classroomId)) && hasRealAllergy(st))
    .map((st) => ({
      studentId: st._id,
      studentName: st.fullName,
      className: classNameMap.get(String(st.classroomId)) || st.className || 'Chưa xếp lớp',
      allergens: formatStudentAllergyLabels(st)
    }));

  // Bước 6: Hàng đợi Phê duyệt theo đúng thẩm quyền Hiệu trưởng vs Phó Hiệu trưởng + An ninh cổng
  const StudentLeaveRequest = require('../models/zone3_school/StudentLeaveRequest');
  const [pendingStudentLeaveCount, menuScheduleReminders] = await Promise.all([
    StudentLeaveRequest.countDocuments({
      status: 'pending',
      ...tenantFilter
    }),
    computeMenuScheduleReminders({
      tenantFilter,
      classroomIds: classrooms.map((c) => c._id)
    })
  ]);
  const pendingRefundAmount = pendingRefunds.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const pendingExpenseAmount = pendingOperatingExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const pendingProcurementAmount = pendingProcurementRequests.reduce(
    (s, r) => s + (Number(r.totalEstimatedCost) || 0),
    0
  );
  const pendingMenusCount = new Set(
    pendingApprovalMenus.map((m) =>
      m.sharedGroupKey ? `grp:${m.sharedGroupKey}` : `doc:${String(m._id)}`
    )
  ).size;
  const emergencyIncidentsCount = openIncidents.filter((inc) =>
    ['serious', 'emergency'].includes(inc.severity)
  ).length;

  const executiveApprovals = !isVicePrincipal
    ? [
        {
          key: 'payroll',
          label: 'Bảng lương chờ duyệt',
          count: payrollSummary?.pendingApprovalCount || 0,
          amount: payrollSummary?.pendingApprovalAmount || 0,
          to: '/payroll?tab=approvals',
          tone: 'violet',
          desc: 'HR đã rà soát, chờ chốt chi trả'
        },
        {
          key: 'operatingExpenses',
          label: 'Chi vận hành chờ duyệt',
          count: pendingOperatingExpenses.length,
          amount: pendingExpenseAmount,
          to: '/accounting/operating-expenses',
          tone: 'amber',
          desc: 'Đề nghị chi sửa chữa, sự kiện trường'
        },
        {
          key: 'refunds',
          label: 'Hoàn phí chờ duyệt',
          count: pendingRefunds.length,
          amount: pendingRefundAmount,
          to: '/finance?tab=refunds',
          tone: 'emerald',
          desc: 'Hoàn tiền ăn nghỉ phép, thôi học'
        },
        {
          key: 'weeklyMenus',
          label: 'Thực đơn tuần chờ duyệt',
          count: pendingMenusCount,
          amount: null,
          to: '/nutrition',
          tone: 'teal',
          desc: 'Thực đơn bán trú tuần mới từ Bếp'
        },
        {
          key: 'procurementRequests',
          label: 'Đề xuất mua sắm chờ duyệt',
          count: pendingProcurementRequests.length,
          amount: pendingProcurementAmount,
          to: '/facilities',
          tone: 'blue',
          desc: 'Học cụ, thiết bị & vật tư các bộ phận'
        },
        {
          key: 'profileChanges',
          label: 'Yêu cầu sửa hồ sơ học sinh',
          count: pendingProfileChangesCount,
          amount: null,
          to: '/student-profile-change-requests',
          tone: 'indigo',
          desc: 'Cập nhật người đón hoặc thông tin y tế'
        },
        {
          key: 'leave',
          label: 'Đơn nghỉ phép Nhân sự',
          count: pendingLeaveCount,
          amount: null,
          to: '/hr?tab=leave',
          tone: 'blue',
          desc: 'Đơn xin nghỉ của giáo viên & nhân viên'
        },
        {
          key: 'studentLeave',
          label: 'Đơn xin nghỉ Học sinh',
          count: pendingStudentLeaveCount,
          amount: null,
          to: '/attendance/leave-requests',
          tone: 'rose',
          desc: 'Đơn xin nghỉ phép do phụ huynh gửi'
        }
      ]
    : [];

  const academicCareApprovals = [
    {
      key: 'weeklyMenus',
      label: 'Thực đơn tuần chờ duyệt',
      count: pendingMenusCount,
      to: '/nutrition',
      tone: 'amber',
      desc: 'Kiểm tra thực đơn bán trú & dị ứng'
    },
    {
      key: 'leave',
      label: 'Nghỉ phép Giáo viên',
      count: pendingLeaveCount,
      to: '/hr?tab=leave',
      tone: 'blue',
      desc: 'Duyệt đơn nghỉ & bố trí dạy thay'
    },
    {
      key: 'studentLeave',
      label: 'Đơn xin nghỉ Học sinh',
      count: pendingStudentLeaveCount,
      to: '/attendance/leave-requests',
      tone: 'teal',
      desc: 'Xác nhận nghỉ phép để chốt suất bếp'
    },
    {
      key: 'profileChanges',
      label: 'Yêu cầu sửa hồ sơ bé',
      count: pendingProfileChangesCount,
      to: '/student-profile-change-requests',
      tone: 'indigo',
      desc: 'Đổi người đón hoặc thông tin y tế'
    },
    {
      key: 'parentFeedback',
      label: 'Góp ý Phụ huynh chờ xử lý',
      count: pendingFeedbackCount,
      to: '/parent-feedback',
      tone: 'rose',
      desc: 'Phản hồi chăm sóc, bữa ăn tại lớp'
    }
  ];

  return {
    workspaceMode,
    selectedMonth,
    selectedCampus,
    campuses,
    totalClassroomsAllCampuses: allActiveClassrooms.length,
    today,
    generatedAt: new Date().toISOString(),
    actor: {
      fullName: actorEmployee?.fullName || req.user?.profile?.fullName || req.user?.username || '',
      position: isVicePrincipal ? 'vice_principal' : 'principal',
      positionLabel: isVicePrincipal ? 'Phó Hiệu trưởng' : 'Hiệu trưởng',
      campus: actorEmployee?.campus || 'Cơ sở chính'
    },
    studentsAndAttendance: {
      totalEnrolled,
      totalClassrooms: classrooms.length,
      enrolledClassroomsCount: enrollmentBuckets.enrolledClassroomsCount,
      emptyClassroomsCount: enrollmentBuckets.emptyClassroomsCount,
      totalCapacity,
      occupancyRate,
      newAdmissionsInMonth,
      pendingAdmissionCount,
      temporarilyAbsentCount,
      withdrawnOrTransferredCount,
      attendedToday,
      presentToday,
      lateToday,
      excusedAbsentToday,
      unexcusedAbsentToday,
      notCheckedInToday,
      pickedUpToday,
      atSchoolWaitingPickup,
      todayAttendanceRate,
      classesCompletedAttendance,
      classesWithDailyCare,
      blocks: {
        nursery: {
          label: 'Khối Nhà trẻ (6 – 36 tháng)',
          enrolled: nurseryEnrolled,
          attendedToday: nurseryAttended,
          rate: nurseryEnrolled > 0 ? Math.round((nurseryAttended / nurseryEnrolled) * 100) : 0
        },
        kindergarten: {
          label: 'Khối Mẫu giáo (3 – 6 tuổi)',
          enrolled: kindergartenEnrolled,
          attendedToday: kindergartenAttended,
          rate: kindergartenEnrolled > 0 ? Math.round((kindergartenAttended / kindergartenEnrolled) * 100) : 0
        }
      },
      byClass: classBreakdown
    },
    hrAndPayroll: {
      totalStaff: staffEmployees.length,
      activeStaffCount,
      onLeaveStaffCount,
      checkedInStaffToday,
      lateStaffToday,
      shortageClassCount: teacherShortages.length,
      missingTeacherTotal: scopedMissingTeacherTotal,
      teacherShortages,
      pendingLeaveCount,
      pendingLeaves,
      payroll: payrollSummary
    },
    finance: financeSummary,
    boardingAndKitchen: {
      activeMenuName: menusToday[0]
        ? (() => {
            const m0 = menusToday[0];
            if (m0.name) return m0.name;
            const isMultiOrSchoolWide =
              menusToday.length > 1 ||
              Boolean(m0.sharedGroupKey) ||
              (m0.menuScope && m0.menuScope !== 'single_class');
            const scopeSuffix = isMultiOrSchoolWide
              ? 'Toàn trường'
              : m0.className || '';
            return `Thực đơn Tuần ${m0.weekNumber || ''}${scopeSuffix ? ` · ${scopeSuffix}` : ''}`.trim();
          })()
        : 'Chưa công bố thực đơn tuần này',
      hasApprovedMenuToday: menusToday.length > 0,
      menuScheduleReminders,
      attendedStudentsToday: attendedToday,
      plannedMealsToday,
      cookedMealsToday,
      deliveredMealsToday,
      receivedMealsToday,
      mealDiscrepanciesCount: mealDiscrepancies.length,
      mealDiscrepancies,
      sample24h: {
        inspectionsCountToday: inspectionsToday.length,
        storedSamplesCount,
        heldInspectionsCount,
        isSample24hComplete: storedSamplesCount > 0 && heldInspectionsCount === 0
      },
      allergyStudentCount: allergyStudents.length,
      allergyStudents: allergyStudents.slice(0, 12),
      nearExpiryCount: nearExpiryItems.length,
      nearExpiryItems
    },
    approvalsAndAlerts: {
      executiveApprovals,
      academicCareApprovals,
      pendingProfileChanges: pendingProfileChanges.map((item) => ({
        ...item,
        requesterName: item.requesterName || '',
        requestedByName: item.requesterName || item.requestedByName || 'Phụ huynh'
      })),
      feedback: {
        pendingCount: pendingFeedbackCount,
        monthlyTotal: monthlyFeedbackCount,
        recentItems: recentFeedbacks.map((fb) => ({
          ...fb,
          subject: fb.subject || fb.title || '',
          title: fb.subject || fb.title || 'Góp ý từ phụ huynh',
          message: fb.message || fb.content || '',
          content: fb.message || fb.content || ''
        }))
      },
      security: {
        openCount: openIncidents.length,
        emergencyCount: emergencyIncidentsCount,
        recentIncidents: openIncidents.slice(0, 5).map((inc) => ({
          ...inc,
          title: inc.description || inc.location || 'Sự cố an ninh cổng trường',
          incidentType: inc.category || 'other'
        }))
      }
    }
  };
};

module.exports = {
  buildPrincipalDashboardSummary,
  resolveIsVicePrincipal
};

