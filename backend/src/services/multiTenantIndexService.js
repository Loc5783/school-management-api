'use strict';

/**
 * @fileoverview Dịch vụ đồng bộ an toàn các Compound Unique Index đa trường (`{ tenantId: 1, <field>: 1 }`).
 *
 * Lý do kiến trúc:
 * - Được dùng chung cho cả tiến trình khởi động trực tiếp (`backend/server.js`) lẫn Docker (`dockerBootstrapDb.js`),
 *   đảm bảo khi triển khai trên máy chủ thật nhiều trường học có thể cùng hoạt động trong cùng kỳ kế toán,
 *   cùng ngày đối soát sổ quỹ, cùng mã phòng ban/nhân sự/học sinh mà không bao giờ xung đột khóa toàn cục cũ.
 * - Hoàn toàn Idempotent: chạy lặp lại nhiều lần không sinh lỗi `IndexOptionsConflict` (code 85/86).
 */

const Tenant = require('../models/zone1_system/Tenant');
const Permission = require('../models/zone1_system/Permission');
const User = require('../models/zone1_system/User');

// Danh sách đầy đủ các nhóm Compound Multi-Tenant Unique Index toàn hệ thống
const MULTI_TENANT_INDEX_GROUPS = [
  {
    col: 'accountingperiods',
    legacyGlobalIndex: 'month_1',
    specs: [
      { name: 'tenantId_1_month_1_unique', keys: { tenantId: 1, month: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_month_1_unique', keys: { month: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'dailycashreconciliations',
    legacyGlobalIndex: 'workDate_1',
    specs: [
      { name: 'tenantId_1_workDate_1_unique', keys: { tenantId: 1, workDate: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_workDate_1_unique', keys: { workDate: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'operatingexpenserequests',
    legacyGlobalIndex: 'requestKey_1',
    specs: [
      { name: 'tenantId_1_requestKey_1_unique', keys: { tenantId: 1, requestKey: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_requestKey_1_unique', keys: { requestKey: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'feeschedules',
    legacyGlobalIndex: 'period_1_classroomId_1',
    extraDropIndexes: ['tenantId_1_period_1_classroomId_1_unique', 'legacy_period_1_classroomId_1_unique'],
    specs: [
      { name: 'tenantId_1_period_1_campusCode_1_classroomId_1_unique', keys: { tenantId: 1, period: 1, campusCode: 1, classroomId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_period_1_campusCode_1_classroomId_1_unique', keys: { period: 1, campusCode: 1, classroomId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'payments',
    legacyGlobalIndex: 'receiptNumber_1',
    specs: [
      { name: 'tenantId_1_receiptNumber_1_unique', keys: { tenantId: 1, receiptNumber: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, receiptNumber: { $type: 'string', $gt: '' } } } },
      { name: 'legacy_receiptNumber_1_unique', keys: { receiptNumber: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, receiptNumber: { $type: 'string', $gt: '' } } } }
    ]
  },
  {
    col: 'operatingexpenses',
    legacyGlobalIndex: 'documentNumber_1',
    extraDropIndexes: ['idempotencyKey_1', 'transactionRef_1'],
    specs: [
      { name: 'tenantId_1_documentNumber_1_unique', keys: { tenantId: 1, documentNumber: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_documentNumber_1_unique', keys: { documentNumber: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } },
      { name: 'tenantId_1_idempotencyKey_1_unique', keys: { tenantId: 1, idempotencyKey: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_idempotencyKey_1_unique', keys: { idempotencyKey: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } },
      { name: 'tenantId_1_transactionRef_1_unique', keys: { tenantId: 1, transactionRef: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, transactionRef: { $type: 'string', $gt: '' } } } }
    ]
  },
  {
    col: 'purchaseexpenses',
    legacyGlobalIndex: 'transactionRef_1',
    specs: [
      { name: 'tenantId_1_documentNumber_1_unique', keys: { tenantId: 1, documentNumber: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_documentNumber_1_unique', keys: { documentNumber: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } },
      { name: 'tenantId_1_transactionRef_1_unique', keys: { tenantId: 1, transactionRef: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, transactionRef: { $type: 'string', $gt: '' } } } }
    ]
  },
  {
    col: 'tuitionfees',
    legacyGlobalIndex: 'studentId_1_period_1',
    specs: [
      { name: 'tenantId_1_studentId_1_period_1_active_unique', keys: { tenantId: 1, studentId: 1, period: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, status: { $in: ['unpaid', 'partial', 'paid'] } } } },
      { name: 'legacy_studentId_1_period_1_active_unique', keys: { studentId: 1, period: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, status: { $in: ['unpaid', 'partial', 'paid'] } } } }
    ]
  },
  {
    col: 'importidempotencies',
    legacyGlobalIndex: 'idempotencyKey_1',
    specs: [
      { name: 'tenantId_1_idempotencyKey_1_unique', keys: { tenantId: 1, idempotencyKey: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_idempotencyKey_1_unique', keys: { idempotencyKey: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'principaltasks',
    legacyGlobalIndex: 'deduplicationKey_1',
    specs: [
      { name: 'tenantId_1_deduplicationKey_1_unique', keys: { tenantId: 1, deduplicationKey: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, deduplicationKey: { $type: 'string', $gt: '' } } } }
    ]
  },
  {
    col: 'departments',
    legacyGlobalIndex: 'code_1',
    extraDropIndexes: ['name_1'],
    specs: [
      { name: 'tenantId_1_code_1_unique', keys: { tenantId: 1, code: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_code_1_unique', keys: { code: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'employees',
    legacyGlobalIndex: 'employeeCode_1',
    extraDropIndexes: ['userId_1'],
    specs: [
      { name: 'tenantId_1_employeeCode_1_unique', keys: { tenantId: 1, employeeCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_employeeCode_1_unique', keys: { employeeCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } },
      { name: 'tenantId_1_userId_1_unique', keys: { tenantId: 1, userId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, userId: { $type: 'objectId' } } } },
      { name: 'legacy_userId_1_unique', keys: { userId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, userId: { $type: 'objectId' } } } }
    ]
  },
  {
    col: 'classrooms',
    legacyGlobalIndex: 'schoolYear_1_homeroomTeacherId_1',
    specs: [
      { name: 'tenantId_1_schoolYear_1_homeroomTeacherId_1_unique', keys: { tenantId: 1, schoolYear: 1, homeroomTeacherId: 1 }, options: { unique: true, partialFilterExpression: { status: 'active', homeroomTeacherId: { $type: 'objectId' }, tenantId: { $type: 'objectId' } } } }
    ]
  },
  {
    col: 'students',
    legacyGlobalIndex: 'studentCode_1',
    specs: [
      { name: 'tenantId_1_studentCode_1_unique', keys: { tenantId: 1, studentCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_studentCode_1_unique', keys: { studentCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'suppliers',
    legacyGlobalIndex: 'code_1',
    specs: [
      { name: 'tenantId_1_code_1_unique', keys: { tenantId: 1, code: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_code_1_unique', keys: { code: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'ingredientmasters',
    legacyGlobalIndex: 'code_1',
    extraDropIndexes: ['legacy_code_1_unique'],
    specs: [
      { name: 'tenantId_1_code_1_unique', keys: { tenantId: 1, code: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_code_1_system_1_unique', keys: { code: 1, isSystemStandard: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'dishes',
    legacyGlobalIndex: 'name_1',
    specs: [
      { name: 'tenantId_1_name_1_unique', keys: { tenantId: 1, name: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_name_1_system_1_unique', keys: { name: 1, isSystemTemplate: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } },
      {
        name: 'platform_dish_code_1_unique',
        keys: { code: 1 },
        options: { unique: true, partialFilterExpression: { tenantId: null, isSystemTemplate: true, code: { $type: 'string', $gt: '' } } }
      }
    ]
  },
  {
    col: 'menutemplates',
    specs: [
      { name: 'code_1_unique', keys: { code: 1 }, options: { unique: true } }
    ]
  },
  {
    col: 'kitchenstaffs',
    legacyGlobalIndex: 'staffCode_1',
    specs: [
      { name: 'tenantId_1_staffCode_1_unique', keys: { tenantId: 1, staffCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_staffCode_1_unique', keys: { staffCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'foodsamples',
    legacyGlobalIndex: 'sampleCode_1',
    specs: [
      { name: 'tenantId_1_sampleCode_1_unique', keys: { tenantId: 1, sampleCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_sampleCode_1_unique', keys: { sampleCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'kitchenequipments',
    legacyGlobalIndex: 'code_1',
    specs: [
      { name: 'tenantId_1_code_1_unique', keys: { tenantId: 1, code: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_code_1_unique', keys: { code: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'kitchenrequests',
    legacyGlobalIndex: 'requestCode_1',
    specs: [
      { name: 'tenantId_1_requestCode_1_unique', keys: { tenantId: 1, requestCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_requestCode_1_unique', keys: { requestCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'pickuprecords',
    legacyGlobalIndex: 'pickupCode_1',
    specs: [
      { name: 'tenantId_1_pickupCode_1_unique', keys: { tenantId: 1, pickupCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, pickupCode: { $type: 'string', $gt: '' } } } },
      { name: 'legacy_pickupCode_1_unique', keys: { pickupCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, pickupCode: { $type: 'string', $gt: '' } } } }
    ]
  },
  {
    col: 'purchaseorders',
    legacyGlobalIndex: 'orderCode_1',
    extraDropIndexes: ['requestId_1'],
    specs: [
      { name: 'tenantId_1_orderCode_1_unique', keys: { tenantId: 1, orderCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_orderCode_1_unique', keys: { orderCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } },
      { name: 'tenantId_1_requestId_1_active_unique', keys: { tenantId: 1, requestId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, status: { $in: ['pending', 'ordered', 'delivered'] } } } },
      { name: 'legacy_requestId_1_active_unique', keys: { requestId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, status: { $in: ['pending', 'ordered', 'delivered'] } } } }
    ]
  },
  {
    col: 'kitchendayclosings',
    legacyGlobalIndex: 'dateKey_1',
    extraDropIndexes: ['tenantId_1_dateKey_1_unique', 'legacy_dateKey_1_unique'],
    specs: [
      { name: 'tenantId_1_dateKey_1_campusCode_1_unique', keys: { tenantId: 1, dateKey: 1, campusCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_dateKey_1_campusCode_1_unique', keys: { dateKey: 1, campusCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'classmealcancellations',
    legacyGlobalIndex: 'cancellationCode_1',
    specs: [
      { name: 'tenantId_1_cancellationCode_1_unique', keys: { tenantId: 1, cancellationCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_cancellationCode_1_unique', keys: { cancellationCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'studentcodecounters',
    legacyGlobalIndex: 'year_1',
    specs: [
      { name: 'tenantId_1_year_1_unique', keys: { tenantId: 1, year: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_year_1_unique', keys: { year: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'evaluationperiods',
    legacyGlobalIndex: 'code_1',
    specs: [
      { name: 'tenantId_1_code_1_unique', keys: { tenantId: 1, code: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_code_1_unique', keys: { code: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'guardemergencymodes',
    legacyGlobalIndex: 'activeKey_1',
    specs: [
      { name: 'tenantId_1_activeKey_1_unique', keys: { tenantId: 1, activeKey: 1 }, options: { unique: true, partialFilterExpression: { status: 'active', tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_activeKey_1_unique', keys: { activeKey: 1 }, options: { unique: true, partialFilterExpression: { status: 'active', tenantId: null } } }
    ]
  },
  {
    col: 'internalannouncements',
    legacyGlobalIndex: 'requestId_1',
    specs: [
      { name: 'tenantId_1_requestId_1_unique', keys: { tenantId: 1, requestId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_requestId_1_unique', keys: { requestId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'credentialpolicies',
    legacyGlobalIndex: 'key_1',
    specs: [
      { name: 'tenantId_1_key_1_unique', keys: { tenantId: 1, key: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } } } },
      { name: 'legacy_key_1_unique', keys: { key: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null } } }
    ]
  },
  {
    col: 'staffpersonalrequests',
    legacyGlobalIndex: 'certificate.documentNumber_1',
    specs: [
      { name: 'tenantId_1_certificate_documentNumber_1_unique', keys: { tenantId: 1, 'certificate.documentNumber': 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, 'certificate.documentNumber': { $type: 'string', $gt: '' } } } },
      { name: 'legacy_certificate_documentNumber_1_unique', keys: { 'certificate.documentNumber': 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, 'certificate.documentNumber': { $type: 'string', $gt: '' } } } }
    ]
  },
  {
    col: 'schoolvisitors',
    legacyGlobalIndex: 'clientEventId_1',
    specs: [
      { name: 'tenantId_1_clientEventId_1_unique', keys: { tenantId: 1, clientEventId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, clientEventId: { $type: 'string', $gt: '' } } } },
      { name: 'legacy_clientEventId_1_unique', keys: { clientEventId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, clientEventId: { $type: 'string', $gt: '' } } } }
    ]
  },
  {
    col: 'securityincidents',
    legacyGlobalIndex: 'clientEventId_1',
    specs: [
      { name: 'tenantId_1_clientEventId_1_unique', keys: { tenantId: 1, clientEventId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, clientEventId: { $type: 'string', $gt: '' } } } },
      { name: 'legacy_clientEventId_1_unique', keys: { clientEventId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, clientEventId: { $type: 'string', $gt: '' } } } }
    ]
  },
  {
    col: 'supplierdeliveries',
    legacyGlobalIndex: 'clientEventId_1',
    specs: [
      { name: 'tenantId_1_clientEventId_1_unique', keys: { tenantId: 1, clientEventId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, clientEventId: { $type: 'string', $gt: '' } } } },
      { name: 'legacy_clientEventId_1_unique', keys: { clientEventId: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, clientEventId: { $type: 'string', $gt: '' } } } }
    ]
  },
  {
    col: 'assets',
    legacyGlobalIndex: 'assetCode_1',
    specs: [
      { name: 'tenantId_1_assetCode_1_unique', keys: { tenantId: 1, assetCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, assetCode: { $type: 'string', $gt: '' } } } },
      { name: 'legacy_assetCode_1_unique', keys: { assetCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, assetCode: { $type: 'string', $gt: '' } } } },
      { name: 'tenantId_1_qrCode_1_unique', keys: { tenantId: 1, qrCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' }, qrCode: { $type: 'string', $gt: '' } } } },
      { name: 'legacy_qrCode_1_unique', keys: { qrCode: 1 }, options: { unique: true, partialFilterExpression: { tenantId: null, qrCode: { $type: 'string', $gt: '' } } } }
    ]
  },
  {
    col: 'menus',
    legacyGlobalIndex: 'tenantId_1_classroomId_1_schoolYear_1_weekNumber_1_unique',
    extraDropIndexes: ['legacy_classroomId_1_schoolYear_1_weekNumber_1_unique', 'classroomId_1_schoolYear_1_weekNumber_1'],
    specs: [
      {
        name: 'tenantId_1_classroomId_1_schoolYear_1_weekNumber_1_active_unique',
        keys: { tenantId: 1, classroomId: 1, schoolYear: 1, weekNumber: 1 },
        options: {
          unique: true,
          partialFilterExpression: {
            tenantId: { $type: 'objectId' },
            status: { $in: ['draft', 'pending_approval', 'published'] }
          }
        }
      },
      {
        name: 'legacy_classroomId_1_schoolYear_1_weekNumber_1_active_unique',
        keys: { classroomId: 1, schoolYear: 1, weekNumber: 1 },
        options: {
          unique: true,
          partialFilterExpression: {
            tenantId: null,
            status: { $in: ['draft', 'pending_approval', 'published'] }
          }
        }
      }
    ]
  }
];

const isSameIndexKeys = (keyA, keyB) => {
  const entriesA = Object.entries(keyA || {});
  const entriesB = Object.entries(keyB || {});
  if (entriesA.length !== entriesB.length) return false;
  return entriesA.every(([k, v], idx) => entriesB[idx][0] === k && entriesB[idx][1] === v);
};

// Nhóm Index phục vụ truy vấn đọc tần suất cao (Dashboard, Điểm danh, Học phí, Bếp ăn, Nhật ký)
const PERFORMANCE_READ_INDEXES = [
  { col: 'systemsettings', name: 'key_1_unique', keys: { key: 1 }, options: { unique: true } },
  { col: 'studentattendances', name: 'perf_tenant_dateKey_1', keys: { tenantId: 1, attendanceDateKey: 1 } },
  { col: 'studentattendances', name: 'perf_tenant_attendDate_class_1', keys: { tenantId: 1, attendDate: -1, classroomId: 1 } },
  { col: 'attendancerecords', name: 'perf_tenant_workDate_user_1', keys: { tenantId: 1, workDate: -1, userId: 1 } },
  { col: 'tuitionfees', name: 'perf_tenant_period_status_1', keys: { tenantId: 1, period: -1, status: 1 } },
  { col: 'tuitionfees', name: 'perf_tenant_student_status_1', keys: { tenantId: 1, studentId: 1, status: 1 } },
  { col: 'students', name: 'perf_tenant_status_class_1', keys: { tenantId: 1, status: 1, classroomId: 1 } },
  { col: 'students', name: 'perf_tenant_status_fullName_1', keys: { tenantId: 1, status: 1, fullName: 1 } },
  { col: 'students', name: 'perf_tenant_schoolYear_status_1', keys: { tenantId: 1, schoolYear: 1, status: 1 } },
  { col: 'classrooms', name: 'perf_tenant_status_campus_1', keys: { tenantId: 1, status: 1, campus: 1 } },
  { col: 'classrooms', name: 'perf_tenant_campus_status_1', keys: { tenantId: 1, campus: 1, status: 1 } },
  { col: 'classrooms', name: 'perf_tenant_schoolYear_status_1', keys: { tenantId: 1, schoolYear: 1, status: 1 } },
  { col: 'employees', name: 'perf_tenant_status_1', keys: { tenantId: 1, status: 1 } },
  { col: 'employees', name: 'perf_tenant_status_fullName_1', keys: { tenantId: 1, status: 1, fullName: 1 } },
  { col: 'authorization_audit_logs', name: 'perf_tenant_occurredAt_desc_1', keys: { tenantId: 1, occurredAt: -1 } },
  { col: 'raw_attendance_events', name: 'perf_tenant_mapping_dev_occ_1', keys: { tenantId: 1, mappingStatus: 1, deviceId: 1, occurredAt: -1 } },
  { col: 'raw_attendance_events', name: 'perf_tenant_workDate_subj_1', keys: { tenantId: 1, workDate: 1, subjectType: 1 } },
  { col: 'foodsamples', name: 'perf_tenant_mealDate_status_1', keys: { tenantId: 1, mealDate: -1, status: 1 } },
  { col: 'dishes', name: 'perf_tenant_system_status_cat_1', keys: { tenantId: 1, isSystemTemplate: 1, status: 1, category: 1 } },
  { col: 'ingredientmasters', name: 'perf_tenant_std_status_cat_1', keys: { tenantId: 1, isSystemStandard: 1, status: 1, category: 1 } },
  { col: 'menus', name: 'perf_tenant_status_dates_1', keys: { tenantId: 1, status: 1, startDate: 1, endDate: 1 } },
  { col: 'menus', name: 'perf_tenant_sharedGroup_status_1', keys: { tenantId: 1, sharedGroupKey: 1, status: 1 } },
  { col: 'menutemplates', name: 'perf_status_default_age_1', keys: { status: 1, isDefault: -1, targetAgeGroup: 1 } },
  { col: 'platformauditlogs', name: 'perf_createdAt_desc_1', keys: { createdAt: -1 } }
];

/**
 * Làm sạch an toàn dữ liệu `profile.email` cũ trong bảng `users` trên DB Production đã vận hành:
 * - Chuẩn hóa toàn bộ `profile.email` về chữ thường không khoảng trắng thừa.
 * - Nếu dữ liệu lịch sử có 2 tài khoản trong cùng 1 trường trùng `profile.email`, giữ nguyên Email cho tài khoản
 *   chính (ưu tiên `admin` -> `active` -> tài khoản tạo sớm nhất) và gỡ `profile.email` trên bản ghi phụ để
 *   quá trình dựng unique partial index `tenantId_1_profile.email_1` luôn thành công 100% không bao giờ văng lỗi E11000.
 *
 * @param {import('mongoose').mongo.Db} db
 */
const sanitizeLegacyUserEmailsBeforeUniqueIndex = async (db) => {
  if (!db) return;
  try {
    const usersCol = db.collection('users');
    const docsWithEmail = await usersCol
      .find(
        { 'profile.email': { $type: 'string', $gt: '' } },
        { projection: { _id: 1, tenantId: 1, username: 1, role: 1, status: 1, createdAt: 1, 'profile.email': 1 } }
      )
      .toArray();

    if (!docsWithEmail.length) return;

    const normalizeOps = [];
    const buckets = new Map();

    for (const doc of docsWithEmail) {
      const rawMail = String(doc.profile?.email || '');
      const cleanMail = rawMail.trim().toLowerCase();
      if (cleanMail !== rawMail) {
        normalizeOps.push({
          updateOne: {
            filter: { _id: doc._id },
            update: { $set: { 'profile.email': cleanMail } }
          }
        });
      }
      if (!cleanMail) continue;
      const key = `${doc.tenantId ? String(doc.tenantId) : 'LEGACY'}::${cleanMail}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push({ ...doc, cleanMail });
    }

    if (normalizeOps.length > 0) {
      await usersCol.bulkWrite(normalizeOps, { ordered: false }).catch(() => {});
    }

    const dedupOps = [];
    for (const [, group] of buckets.entries()) {
      if (group.length <= 1) continue;
      group.sort((a, b) => {
        const aAdmin = a.role === 'admin' ? 1 : 0;
        const bAdmin = b.role === 'admin' ? 1 : 0;
        if (aAdmin !== bAdmin) return bAdmin - aAdmin;
        const aActive = a.status === 'active' ? 1 : 0;
        const bActive = b.status === 'active' ? 1 : 0;
        if (aActive !== bActive) return bActive - aActive;
        const aStaff = a.role !== 'parent' ? 1 : 0;
        const bStaff = b.role !== 'parent' ? 1 : 0;
        if (aStaff !== bStaff) return bStaff - aStaff;
        return String(a._id).localeCompare(String(b._id));
      });

      const primaryDoc = group[0];
      for (const dupDoc of group.slice(1)) {
        console.warn(
          `⚠️ [Bootstrap Dedup] Gỡ email trùng "${dupDoc.cleanMail}" khỏi tài khoản phụ @${dupDoc.username} (giữ cho @${primaryDoc.username}) để đồng bộ unique index an toàn.`
        );
        dedupOps.push({
          updateOne: {
            filter: { _id: dupDoc._id },
            update: { $set: { 'profile.email': '' } }
          }
        });
      }
    }

    if (dedupOps.length > 0) {
      await usersCol.bulkWrite(dedupOps, { ordered: false }).catch(() => {});
    }
  } catch (err) {
    console.warn('⚠️ [Bootstrap Dedup] Bỏ qua bước rà soát email cũ:', err.message);
  }
};

/**
 * Đảm bảo toàn bộ compound unique index đa trường đã tồn tại an toàn trên cả DB mới lẫn DB đã có dữ liệu.
 *
 * @param {import('mongoose').mongo.Db} db
 */
const ensureMultiTenantIndexes = async (db) => {
  if (!db) return;

  await sanitizeLegacyUserEmailsBeforeUniqueIndex(db);

  const TimekeepingDevice = require('../models/zone2_hr/TimekeepingDevice');
  const DeviceStoredPerson = require('../models/zone2_hr/DeviceStoredPerson');
  const RawAttendanceEvent = require('../models/zone2_hr/RawAttendanceEvent');
  const BiometricFaceProfile = require('../models/zone2_hr/BiometricFaceProfile');
  const AttendanceDevicePersonMapping = require('../models/zone2_hr/AttendanceDevicePersonMapping');
  const Notification = require('../models/zone1_system/Notification');

  await Promise.all([
    Tenant.createIndexes().catch(() => {}),
    Permission.createIndexes().catch(() => {}),
    User.createIndexes().catch(() => {}),
    Notification.createIndexes().catch(() => {}),
    TimekeepingDevice.createIndexes().catch(() => {}),
    DeviceStoredPerson.createIndexes().catch(() => {}),
    RawAttendanceEvent.createIndexes().catch(() => {}),
    BiometricFaceProfile.createIndexes().catch(() => {}),
    AttendanceDevicePersonMapping.createIndexes().catch(() => {})
  ]);

  for (const group of MULTI_TENANT_INDEX_GROUPS) {
    const collection = db.collection(group.col);
    const existingIndexes = await collection.indexes().catch(() => []);

    for (const spec of group.specs) {
      const alreadyCovered = existingIndexes.some(
        (idx) =>
          idx.name === spec.name ||
          (Boolean(idx.unique) === Boolean(spec.options?.unique) && isSameIndexKeys(idx.key, spec.keys))
      );
      if (alreadyCovered) {
        continue;
      }

      try {
        await collection.createIndex(spec.keys, { name: spec.name, ...spec.options });
      } catch (err) {
        if (err && (err.code === 85 || err.code === 86)) {
          continue;
        }
        console.warn(`⚠️ [MultiTenantIndex] Bỏ qua tạo index ${spec.name} trên ${group.col}: ${err.message}`);
      }
    }

    const legacyNamesToDrop = [group.legacyGlobalIndex, ...(group.extraDropIndexes || [])].filter(Boolean);
    for (const oldName of legacyNamesToDrop) {
      if (existingIndexes.some((idx) => idx.name === oldName)) {
        await collection.dropIndex(oldName).catch(() => {});
      }
    }
  }

  for (const perfIdx of PERFORMANCE_READ_INDEXES) {
    try {
      const collection = db.collection(perfIdx.col);
      await collection.createIndex(perfIdx.keys, { name: perfIdx.name, ...(perfIdx.options || {}) });
    } catch {
      // Bỏ qua nếu index tương đương đã tồn tại dưới tên khác
    }
  }
};

module.exports = {
  MULTI_TENANT_INDEX_GROUPS,
  ensureMultiTenantIndexes
};

