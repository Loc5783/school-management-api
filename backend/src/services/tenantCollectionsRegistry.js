'use strict';

/**
 * @fileoverview Danh mục tập trung toàn bộ 79 Mongoose Model có `tenantId` từ `zone1_system` đến `zone7_reporting`
 * phục vụ nghiệp vụ Dọn dữ liệu phát sinh, Xóa trắng dữ liệu trường và Xóa vĩnh viễn trường của SuperAdmin.
 *
 * Phân nhóm rõ ràng để bảo toàn tính toàn vẹn tham chiếu:
 * 1. `TRANSACTIONAL_TENANT_MODELS`: Toàn bộ dữ liệu giao dịch / phát sinh hằng ngày (điểm danh, đón trả, sổ bé,
 *    tin nhắn, thông báo, hóa đơn, thu-chi, sổ quỹ, kỳ kế toán, chấm công, bảng lương, thực đơn tuần, lưu mẫu,
 *    xuất nhập kho, mua sắm, nhật ký nội bộ trường...).
 * 2. `MASTER_ROSTER_TENANT_MODELS`: Danh mục gốc của trường (học sinh, lớp học, nhân sự, tổ bộ phận, món ăn riêng,
 *    nguyên liệu riêng, kho, thiết bị bếp, tổ bếp, tài sản, biểu phí mẫu, máy chấm công, ảnh khuôn mặt...).
 */

// Zone 1 — System & Communication
const AuditLog = require('../models/zone1_system/AuditLog');
const ChatMessage = require('../models/zone1_system/ChatMessage');
const Conversation = require('../models/zone1_system/Conversation');
const ImportIdempotency = require('../models/zone1_system/ImportIdempotency');
const Notification = require('../models/zone1_system/Notification');
const OutboxEvent = require('../models/zone1_system/OutboxEvent');
const PasswordResetRequest = require('../models/zone1_system/PasswordResetRequest');
const PrincipalTask = require('../models/zone1_system/PrincipalTask');
const RevokedSession = require('../models/zone1_system/RevokedSession');
const User = require('../models/zone1_system/User');

// Zone 2 — HR, Timekeeping & Payroll
const AttendanceAuditLog = require('../models/zone2_hr/AttendanceAuditLog');
const AttendanceDevicePersonMapping = require('../models/zone2_hr/AttendanceDevicePersonMapping');
const AttendanceRecalculationQueue = require('../models/zone2_hr/AttendanceRecalculationQueue');
const AttendanceRecord = require('../models/zone2_hr/AttendanceRecord');
const BiometricFaceProfile = require('../models/zone2_hr/BiometricFaceProfile');
const CredentialPolicy = require('../models/zone2_hr/CredentialPolicy');
const CredentialRequirement = require('../models/zone2_hr/CredentialRequirement');
const Department = require('../models/zone2_hr/Department');
const DeviceStoredPerson = require('../models/zone2_hr/DeviceStoredPerson');
const DeviceSyncLog = require('../models/zone2_hr/DeviceSyncLog');
const Employee = require('../models/zone2_hr/Employee');
const EmployeeCredential = require('../models/zone2_hr/EmployeeCredential');
const HiringNeed = require('../models/zone2_hr/HiringNeed');
const HrAccessLog = require('../models/zone2_hr/HrAccessLog');
const InternalAnnouncement = require('../models/zone2_hr/InternalAnnouncement');
const JobApplicant = require('../models/zone2_hr/JobApplicant');
const LeaveRequest = require('../models/zone2_hr/LeaveRequest');
const MonthlyTimesheet = require('../models/zone2_hr/MonthlyTimesheet');
const OvertimeRate = require('../models/zone2_hr/OvertimeRate');
const OvertimeRequest = require('../models/zone2_hr/OvertimeRequest');
const Payroll = require('../models/zone2_hr/Payroll');
const PayrollEvent = require('../models/zone2_hr/PayrollEvent');
const RawAttendance = require('../models/zone2_hr/RawAttendance');
const RawAttendanceEvent = require('../models/zone2_hr/RawAttendanceEvent');
const StaffHandover = require('../models/zone2_hr/StaffHandover');
const StaffPersonalRequest = require('../models/zone2_hr/StaffPersonalRequest');
const StaffReplacement = require('../models/zone2_hr/StaffReplacement');
const StaffReview = require('../models/zone2_hr/StaffReview');
const StaffShift = require('../models/zone2_hr/StaffShift');
const TimekeepingCorrectionRequest = require('../models/zone2_hr/TimekeepingCorrectionRequest');
const TimekeepingDevice = require('../models/zone2_hr/TimekeepingDevice');
const TimekeepingWebhookLog = require('../models/zone2_hr/TimekeepingWebhookLog');
const TrainingEvent = require('../models/zone2_hr/TrainingEvent');

// Zone 3 — Classrooms, Students, Attendance, Pickups & Guard
const Classroom = require('../models/zone3_school/Classroom');
const ClassroomAnnouncement = require('../models/zone3_school/ClassroomAnnouncement');
const ClassroomDailyCareReport = require('../models/zone3_school/ClassroomDailyCareReport');
const EvaluationPeriod = require('../models/zone3_school/EvaluationPeriod');
const GuardDevice = require('../models/zone3_school/GuardDevice');
const GuardDeviceEvent = require('../models/zone3_school/GuardDeviceEvent');
const GuardEmergencyMode = require('../models/zone3_school/GuardEmergencyMode');
const GuardShiftHandover = require('../models/zone3_school/GuardShiftHandover');
const ParentFeedback = require('../models/zone3_school/ParentFeedback');
const ParentTeacherEvaluation = require('../models/zone3_school/ParentTeacherEvaluation');
const PickupOtpChallenge = require('../models/zone3_school/PickupOtpChallenge');
const PickupRecord = require('../models/zone3_school/PickupRecord');
const SchoolVisitor = require('../models/zone3_school/SchoolVisitor');
const SecurityIncident = require('../models/zone3_school/SecurityIncident');
const Student = require('../models/zone3_school/Student');
const StudentAttendance = require('../models/zone3_school/StudentAttendance');
const StudentCodeCounter = require('../models/zone3_school/StudentCodeCounter');
const StudentGateEvent = require('../models/zone3_school/StudentGateEvent');
const StudentLeaveRequest = require('../models/zone3_school/StudentLeaveRequest');
const StudentProfileChangeRequest = require('../models/zone3_school/StudentProfileChangeRequest');
const StudentTransferHistory = require('../models/zone3_school/StudentTransferHistory');
const SupplierDelivery = require('../models/zone3_school/SupplierDelivery');

// Zone 4 — Finance & Accounting
const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
const DailyCashReconciliation = require('../models/zone4_finance/DailyCashReconciliation');
const FeeSchedule = require('../models/zone4_finance/FeeSchedule');
const InvoiceAdjustment = require('../models/zone4_finance/InvoiceAdjustment');
const OperatingExpense = require('../models/zone4_finance/OperatingExpense');
const OperatingExpenseRequest = require('../models/zone4_finance/OperatingExpenseRequest');
const Payment = require('../models/zone4_finance/Payment');
const PurchaseExpense = require('../models/zone4_finance/PurchaseExpense');
const TuitionFee = require('../models/zone4_finance/TuitionFee');
const TuitionRefundRequest = require('../models/zone4_finance/TuitionRefundRequest');

// Zone 5 — Nutrition & Kitchen
const ClassMealCancellation = require('../models/zone5_nutrition/ClassMealCancellation');
const Dish = require('../models/zone5_nutrition/Dish');
const FoodInspection = require('../models/zone5_nutrition/FoodInspection');
const FoodSample = require('../models/zone5_nutrition/FoodSample');
const IngredientMaster = require('../models/zone5_nutrition/IngredientMaster');
const Inventory = require('../models/zone5_nutrition/Inventory');
const InventoryReconciliation = require('../models/zone5_nutrition/InventoryReconciliation');
const InventoryTransaction = require('../models/zone5_nutrition/InventoryTransaction');
const KitchenDayClosing = require('../models/zone5_nutrition/KitchenDayClosing');
const KitchenEquipment = require('../models/zone5_nutrition/KitchenEquipment');
const KitchenRequest = require('../models/zone5_nutrition/KitchenRequest');
const KitchenStaff = require('../models/zone5_nutrition/KitchenStaff');
const MealServing = require('../models/zone5_nutrition/MealServing');
const Menu = require('../models/zone5_nutrition/Menu');
const MenuIngredient = require('../models/zone5_nutrition/MenuIngredient');
const Supplier = require('../models/zone5_nutrition/Supplier');

// Zone 6 & 7 — Procurement, Facilities & Reports
const Asset = require('../models/zone6_procurement/Asset');
const ItemMaster = require('../models/zone6_procurement/ItemMaster');
const ProcurementRequest = require('../models/zone6_procurement/ProcurementRequest');
const PurchaseOrder = require('../models/zone6_procurement/PurchaseOrder');
const Report = require('../models/zone7_reporting/Report');

/**
 * Các bảng phát sinh giao dịch / vận hành hằng ngày (bị dọn ở CẢ 3 chế độ).
 */
const TRANSACTIONAL_TENANT_MODELS = [
  { key: 'studentAttendances', group: 'attendance', model: StudentAttendance },
  { key: 'studentLeaveRequests', group: 'attendance', model: StudentLeaveRequest },
  { key: 'studentGateEvents', group: 'attendance', model: StudentGateEvent },
  { key: 'pickupRecords', group: 'attendance', model: PickupRecord },
  { key: 'pickupOtpChallenges', group: 'attendance', model: PickupOtpChallenge },
  { key: 'dailyCareReports', group: 'attendance', model: ClassroomDailyCareReport },
  { key: 'classroomAnnouncements', group: 'communication', model: ClassroomAnnouncement },
  { key: 'chatMessages', group: 'communication', model: ChatMessage },
  { key: 'conversations', group: 'communication', model: Conversation },
  { key: 'notifications', group: 'communication', model: Notification },
  { key: 'internalAnnouncements', group: 'communication', model: InternalAnnouncement },
  { key: 'parentFeedbacks', group: 'communication', model: ParentFeedback },
  { key: 'profileChangeRequests', group: 'students', model: StudentProfileChangeRequest },
  { key: 'studentTransferHistories', group: 'students', model: StudentTransferHistory },
  { key: 'tuitionFees', group: 'finance', model: TuitionFee },
  { key: 'payments', group: 'finance', model: Payment },
  { key: 'invoiceAdjustments', group: 'finance', model: InvoiceAdjustment },
  { key: 'tuitionRefundRequests', group: 'finance', model: TuitionRefundRequest },
  { key: 'purchaseExpenses', group: 'finance', model: PurchaseExpense },
  { key: 'operatingExpenses', group: 'finance', model: OperatingExpense },
  { key: 'operatingExpenseRequests', group: 'finance', model: OperatingExpenseRequest },
  { key: 'dailyCashReconciliations', group: 'finance', model: DailyCashReconciliation },
  { key: 'accountingPeriods', group: 'finance', model: AccountingPeriod },
  { key: 'payrolls', group: 'hr', model: Payroll },
  { key: 'payrollEvents', group: 'hr', model: PayrollEvent },
  { key: 'monthlyTimesheets', group: 'hr', model: MonthlyTimesheet },
  { key: 'attendanceRecords', group: 'hr', model: AttendanceRecord },
  { key: 'rawAttendances', group: 'hr', model: RawAttendance },
  { key: 'rawAttendanceEvents', group: 'hr', model: RawAttendanceEvent },
  { key: 'attendanceRecalcQueues', group: 'hr', model: AttendanceRecalculationQueue },
  { key: 'attendanceAuditLogs', group: 'hr', model: AttendanceAuditLog },
  { key: 'timekeepingCorrections', group: 'hr', model: TimekeepingCorrectionRequest },
  { key: 'timekeepingWebhookLogs', group: 'hr', model: TimekeepingWebhookLog },
  { key: 'deviceSyncLogs', group: 'hr', model: DeviceSyncLog },
  { key: 'leaveRequests', group: 'hr', model: LeaveRequest },
  { key: 'overtimeRequests', group: 'hr', model: OvertimeRequest },
  { key: 'staffReplacements', group: 'hr', model: StaffReplacement },
  { key: 'staffPersonalRequests', group: 'hr', model: StaffPersonalRequest },
  { key: 'staffReviews', group: 'hr', model: StaffReview },
  { key: 'staffHandovers', group: 'hr', model: StaffHandover },
  { key: 'trainingEvents', group: 'hr', model: TrainingEvent },
  { key: 'hiringNeeds', group: 'hr', model: HiringNeed },
  { key: 'jobApplicants', group: 'hr', model: JobApplicant },
  { key: 'hrAccessLogs', group: 'hr', model: HrAccessLog },
  { key: 'menus', group: 'nutrition', model: Menu },
  { key: 'menuIngredients', group: 'nutrition', model: MenuIngredient },
  { key: 'foodSamples', group: 'nutrition', model: FoodSample },
  { key: 'foodInspections', group: 'nutrition', model: FoodInspection },
  { key: 'mealServings', group: 'nutrition', model: MealServing },
  { key: 'classMealCancellations', group: 'nutrition', model: ClassMealCancellation },
  { key: 'kitchenDayClosings', group: 'nutrition', model: KitchenDayClosing },
  { key: 'kitchenRequests', group: 'nutrition', model: KitchenRequest },
  { key: 'inventoryTransactions', group: 'nutrition', model: InventoryTransaction },
  { key: 'inventoryReconciliations', group: 'nutrition', model: InventoryReconciliation },
  { key: 'guardDeviceEvents', group: 'guard', model: GuardDeviceEvent },
  { key: 'guardEmergencyModes', group: 'guard', model: GuardEmergencyMode },
  { key: 'guardShiftHandovers', group: 'guard', model: GuardShiftHandover },
  { key: 'schoolVisitors', group: 'guard', model: SchoolVisitor },
  { key: 'securityIncidents', group: 'guard', model: SecurityIncident },
  { key: 'supplierDeliveries', group: 'guard', model: SupplierDelivery },
  { key: 'procurementRequests', group: 'procurement', model: ProcurementRequest },
  { key: 'purchaseOrders', group: 'procurement', model: PurchaseOrder },
  { key: 'evaluationPeriods', group: 'school', model: EvaluationPeriod },
  { key: 'parentTeacherEvaluations', group: 'school', model: ParentTeacherEvaluation },
  { key: 'principalTasks', group: 'system', model: PrincipalTask },
  { key: 'reports', group: 'reporting', model: Report },
  { key: 'importIdempotencies', group: 'system', model: ImportIdempotency },
  { key: 'outboxEvents', group: 'system', model: OutboxEvent },
  { key: 'passwordResetRequests', group: 'system', model: PasswordResetRequest },
  { key: 'revokedSessions', group: 'system', model: RevokedSession },
  { key: 'schoolAuditLogs', group: 'system', model: AuditLog }
];

/**
 * Các bảng hồ sơ gốc & danh mục của trường (chỉ xóa ở chế độ `WIPE_SCHOOL_BLANK` và `DELETE_SCHOOL_PERMANENTLY`).
 */
const MASTER_ROSTER_TENANT_MODELS = [
  { key: 'students', group: 'students', model: Student },
  { key: 'studentCodeCounters', group: 'students', model: StudentCodeCounter },
  { key: 'classrooms', group: 'classrooms', model: Classroom },
  { key: 'employees', group: 'hr', model: Employee },
  { key: 'employeeCredentials', group: 'hr', model: EmployeeCredential },
  { key: 'credentialPolicies', group: 'hr', model: CredentialPolicy },
  { key: 'credentialRequirements', group: 'hr', model: CredentialRequirement },
  { key: 'departments', group: 'hr', model: Department },
  { key: 'staffShifts', group: 'hr', model: StaffShift },
  { key: 'overtimeRates', group: 'hr', model: OvertimeRate },
  { key: 'biometricFaceProfiles', group: 'hr', model: BiometricFaceProfile },
  { key: 'devicePersonMappings', group: 'hr', model: AttendanceDevicePersonMapping },
  { key: 'deviceStoredPersons', group: 'hr', model: DeviceStoredPerson },
  { key: 'timekeepingDevices', group: 'hr', model: TimekeepingDevice },
  { key: 'guardDevices', group: 'guard', model: GuardDevice },
  { key: 'feeSchedules', group: 'finance', model: FeeSchedule },
  { key: 'dishes', group: 'nutrition', model: Dish },
  { key: 'ingredientMasters', group: 'nutrition', model: IngredientMaster },
  { key: 'inventories', group: 'nutrition', model: Inventory },
  { key: 'kitchenEquipments', group: 'nutrition', model: KitchenEquipment },
  { key: 'kitchenStaffs', group: 'nutrition', model: KitchenStaff },
  { key: 'suppliers', group: 'nutrition', model: Supplier },
  { key: 'assets', group: 'procurement', model: Asset },
  { key: 'itemMasters', group: 'procurement', model: ItemMaster }
];

module.exports = {
  User,
  Student,
  Classroom,
  Employee,
  TuitionFee,
  StudentAttendance,
  AttendanceRecord,
  Menu,
  FoodSample,
  TRANSACTIONAL_TENANT_MODELS,
  MASTER_ROSTER_TENANT_MODELS
};
