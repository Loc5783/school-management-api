'use strict';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const {
  HEALTH_DECLARATION_STATUS,
  isNegativeHealthValue,
  isAmbiguousHealthValue,
  normalizeAllergiesDeclaration,
  normalizeMedicalDeclaration,
  normalizeDietaryDeclaration,
  hasRealAllergy,
  hasRealMedicalCondition,
  hasRealDietaryRestriction
} = require('../src/utils/healthDeclarationNormalizer');

const Student = require('../src/models/zone3_school/Student');
const Classroom = require('../src/models/zone3_school/Classroom');
const Tenant = require('../src/models/zone1_system/Tenant');
const { validateStudentRowStrict } = require('../src/services/studentExcelImportService');
const { serializeStudent } = require('../src/services/studentCoreService');
const { getSchoolAllergiesOverview } = require('../src/services/nutritionService');
const { buildPrincipalDashboardSummary } = require('../src/services/principalDashboardService');
const { getPrincipalAlerts } = require('../src/controllers/principalAlertsController');
const { analyzeStudentHealthMigration } = require('../src/scripts/normalizeStudentHealthDeclarations');

describe('[P0-1] Chuẩn hóa Dị ứng, Bệnh lý & Chế độ ăn dùng chung toàn hệ thống', () => {
  describe('1. Kiểm thử toàn bộ tập giá trị phủ định ("Không", "Ko", "K", "None", "N/A", "-", "—", rỗng)', () => {
    const negativeSamples = [
      '',
      '   ',
      null,
      undefined,
      'Không',
      'không',
      'KHÔNG',
      '  Khong  ',
      'Không có',
      'KHONG CO',
      'không có.',
      'Ko',
      'ko',
      'KO',
      'Ko có',
      'K',
      'k',
      'None',
      'NONE',
      'none',
      'N/A',
      'n/a',
      'NA',
      '-',
      '--',
      '–',
      '—',
      '(Không)',
      '[N/A]'
    ];

    test.each(negativeSamples)('Giá trị phủ định %p phải được nhận diện là KHÔNG CÓ', (val) => {
      expect(isNegativeHealthValue(val)).toBe(true);

      const alRes = normalizeAllergiesDeclaration(typeof val === 'string' ? val : []);
      expect(alRes.allergies).toEqual([]);

      const medRes = normalizeMedicalDeclaration(typeof val === 'string' ? val : { name: val });
      expect(medRes.disease).toEqual({});
    });

    const realSamples = [
      'Tôm',
      'Cá biển',
      'Hải sản (tôm, cua, mực)',
      'Không dung nạp lactose',
      'Không ăn hải sản',
      'Không ăn thịt bò',
      'Thiếu men G6PD',
      'Hen phế quản',
      'Dị ứng Vitamin K tổng hợp'
    ];

    test.each(realSamples)('Giá trị thật %p tuyệt đối KHÔNG bị coi là phủ định', (val) => {
      expect(isNegativeHealthValue(val)).toBe(false);
      const alRes = normalizeAllergiesDeclaration(val);
      expect(alRes.status).toBe(HEALTH_DECLARATION_STATUS.HAS_CONDITION);
      expect(alRes.allergies.length).toBeGreaterThan(0);
    });
  });

  describe('2. Phân biệt rõ "Đã xác nhận không dị ứng" vs "Chưa khai báo" & Không lưu mức độ "Vừa" khi rỗng', () => {
    test('Chuỗi rỗng "" -> trạng thái unreported (Chưa khai báo), mảng allergies rỗng', () => {
      const res = normalizeAllergiesDeclaration('');
      expect(res.status).toBe(HEALTH_DECLARATION_STATUS.UNREPORTED);
      expect(res.allergies).toEqual([]);
    });

    test('Nhập "Không" hoặc "N/A" -> trạng thái confirmed_none (Đã xác nhận không có), không lưu severity "moderate"', () => {
      const res = normalizeAllergiesDeclaration([{ allergen: 'Không', severity: 'moderate' }]);
      expect(res.status).toBe(HEALTH_DECLARATION_STATUS.CONFIRMED_NONE);
      expect(res.allergies).toEqual([]);

      const med = normalizeMedicalDeclaration({ name: 'Không', description: 'Không' });
      expect(med.status).toBe(HEALTH_DECLARATION_STATUS.CONFIRMED_NONE);
      expect(med.disease).toEqual({});
    });

    test('Bảo toàn nguyên vẹn dấu ngoặc đơn và chỉ lọc bỏ token phủ định thừa trong danh sách hỗn hợp', () => {
      const res = normalizeAllergiesDeclaration('Hải sản (tôm, cua, mực), Không, N/A');
      expect(res.status).toBe(HEALTH_DECLARATION_STATUS.HAS_CONDITION);
      expect(res.allergies).toEqual([
        { allergen: 'Hải sản (tôm, cua, mực)', severity: 'moderate', note: '' }
      ]);
    });

    test('Giá trị mơ hồ ("?", "Chưa rõ", "Đang hỏi mẹ") được đánh dấu ambiguous để không tự ý xóa', () => {
      expect(isAmbiguousHealthValue('?')).toBe(true);
      expect(isAmbiguousHealthValue('Chưa rõ, đang hỏi lại mẹ')).toBe(true);
      expect(isAmbiguousHealthValue('Tôm biển')).toBe(false);
    });
  });

  describe('3. Tích hợp End-to-End: Excel Import, Mongoose Schema, Serialize & Đồng nhất số liệu giữa Hiệu trưởng - Thực đơn - Bếp', () => {
    let mongoServer;
    let tenant;
    let classroom;

    beforeAll(async () => {
      mongoServer = await MongoMemoryServer.create();
      await mongoose.connect(mongoServer.getUri());
      tenant = await Tenant.create({
        name: 'Trường Mầm non Kiểm thử P0-1',
        code: 'TEST-P01',
        status: 'active'
      });
      classroom = await Classroom.create({
        tenantId: tenant._id,
        name: 'MGB-P01',
        fullName: 'Lớp Mẫu giáo bé P01',
        ageGroup: '3-4',
        maxSize: 30,
        schoolYear: '2026-2027',
        status: 'active'
      });
    });

    afterAll(async () => {
      await mongoose.disconnect();
      if (mongoServer) await mongoServer.stop();
    });

    test('Nhập Excel có cột Dị ứng = "Không" & Bệnh lý = "Không" không tạo bản ghi dị ứng giả', () => {
      const row = validateStudentRowStrict(
        {
          classNameInput: 'MGB-P01',
          fullName: 'Nguyễn Minh An',
          birthDate: '2022-05-10',
          gender: 'Nam',
          parent1Name: 'Nguyễn Văn Bình',
          parent1Phone: '0912345678',
          allergiesText: 'Không',
          diseaseText: 'Không'
        },
        2
      );
      expect(row.isValid).toBe(true);
      expect(row.allergies).toEqual([]);
      expect(row.disease).toEqual({});
      expect(row.healthDeclarations).toEqual({
        allergyStatus: HEALTH_DECLARATION_STATUS.CONFIRMED_NONE,
        medicalStatus: HEALTH_DECLARATION_STATUS.CONFIRMED_NONE,
        dietaryStatus: HEALTH_DECLARATION_STATUS.UNREPORTED
      });
    });

    test('Số trẻ dị ứng đồng nhất 100% giữa Hiệu trưởng, Cảnh báo Hiệu trưởng, Thực đơn/Bếp và Danh sách Học sinh (kể cả khi DB còn bản ghi cũ ghi "Không")', async () => {
      // Bé 1: Khai báo "Không" qua Mongoose -> tự chuẩn hóa về confirmed_none + allergies: []
      const s1 = await Student.create({
        tenantId: tenant._id,
        studentCode: '26270101',
        fullName: 'Bé Không Dị Ứng',
        birthDate: new Date('2022-03-12'),
        gender: 'male',
        classroomId: classroom._id,
        className: classroom.name,
        status: 'enrolled',
        allergies: [{ allergen: 'Không', severity: 'moderate' }],
        disease: { name: 'Không', description: 'Không' },
        dietaryNote: 'N/A',
        parents: [{ fullName: 'Mẹ Bé 1', phone: '0911222333', relationship: 'mother', isPrimary: true }]
      });
      expect(s1.allergies).toHaveLength(0);
      expect(s1.disease?.name).toBeUndefined();
      expect(s1.healthDeclarations.allergyStatus).toBe(HEALTH_DECLARATION_STATUS.CONFIRMED_NONE);
      expect(s1.healthDeclarations.medicalStatus).toBe(HEALTH_DECLARATION_STATUS.CONFIRMED_NONE);

      // Bé 2: Giả lập dữ liệu cũ bẩn đã nằm sẵn trong MongoDB trước khi chạy migration (collection.insertOne bỏ qua hook)
      const legacyId = new mongoose.Types.ObjectId();
      await Student.collection.insertOne({
        _id: legacyId,
        tenantId: tenant._id,
        studentCode: '26270102',
        fullName: 'Bé Legacy Excel Không',
        birthDate: new Date('2022-04-15'),
        gender: 'female',
        classroomId: classroom._id,
        className: classroom.name,
        status: 'enrolled',
        allergies: [{ allergen: 'Không', severity: 'moderate', note: '' }],
        disease: { name: 'Không', description: 'Không', medication: '', note: '' },
        dietaryRestrictions: [],
        dietaryNote: '-',
        foodTexture: 'regular',
        mealProvisionMode: 'school_kitchen',
        parents: [{ fullName: 'Bố Bé 2', phone: '0911222334', relationship: 'father', isPrimary: true }]
      });

      // Bé 3: Có dị ứng thật ("Tôm, cua")
      await Student.create({
        tenantId: tenant._id,
        studentCode: '26270103',
        fullName: 'Bé Dị Ứng Thật',
        birthDate: new Date('2022-06-20'),
        gender: 'female',
        classroomId: classroom._id,
        className: classroom.name,
        status: 'enrolled',
        allergies: [{ allergen: 'Tôm, cua', severity: 'severe' }],
        parents: [{ fullName: 'Mẹ Bé 3', phone: '0911222335', relationship: 'mother', isPrimary: true }]
      });

      // Bé 4: Dữ liệu mơ hồ ("Chưa rõ") trong DB cũ -> script dry-run phải giữ lại ở ambiguousRecords
      const ambiguousId = new mongoose.Types.ObjectId();
      await Student.collection.insertOne({
        _id: ambiguousId,
        tenantId: tenant._id,
        studentCode: '26270104',
        fullName: 'Bé Chưa Rõ Y Tế',
        birthDate: new Date('2022-07-01'),
        gender: 'male',
        classroomId: classroom._id,
        className: classroom.name,
        status: 'enrolled',
        allergies: [],
        disease: { name: 'Chưa rõ, đang hỏi lại gia đình', description: '' },
        dietaryRestrictions: [],
        foodTexture: 'regular',
        mealProvisionMode: 'school_kitchen',
        parents: [{ fullName: 'Bố Bé 4', phone: '0911222336', relationship: 'father', isPrimary: true }]
      });

      const legacyDoc = await Student.findById(legacyId).lean();
      expect(hasRealAllergy(legacyDoc)).toBe(false);
      expect(hasRealMedicalCondition(legacyDoc)).toBe(false);
      expect(hasRealDietaryRestriction(legacyDoc)).toBe(false);

      const serializedList = serializeStudent(legacyDoc, 'admin', 'list');
      expect(serializedList.hasAllergyAlert).toBe(false);
      expect(serializedList.hasDietaryAlert).toBe(false);

      const serializedAttendance = serializeStudent(legacyDoc, 'teacher', 'attendance_list');
      expect(serializedAttendance.allergies).toEqual([]);
      expect(serializedAttendance.hasAllergyAlert).toBe(false);

      // Đối chiếu số trẻ dị ứng giữa Thực đơn/Bếp vs Hiệu trưởng Overview vs Cảnh báo Hiệu trưởng
      const nutritionOverview = await getSchoolAllergiesOverview(tenant._id);
      expect(nutritionOverview.totalAllergicStudents).toBe(1);

      const fakeReq = {
        tenantId: tenant._id,
        tenant,
        user: { _id: new mongoose.Types.ObjectId(), tenantId: tenant._id, role: 'principal', position: 'principal' },
        query: {}
      };
      const principalOverview = await buildPrincipalDashboardSummary(fakeReq);
      expect(principalOverview.boardingAndKitchen.allergyStudentCount).toBe(1);
      expect(principalOverview.studentsAndAttendance.byClass[0].allergyCount).toBe(1);

      let alertsPayload = null;
      const fakeRes = {
        status() { return this; },
        json(body) { alertsPayload = body; return body; }
      };
      await getPrincipalAlerts(fakeReq, fakeRes);
      expect(alertsPayload.data.kitchenAlerts.allergyCount).toBe(1);

      // Kiểm tra script dry-run: Bé 2 nằm trong changesToApply, Bé 4 nằm trong ambiguousRecords (không bị tự xóa)
      const allDocs = await Student.find({ tenantId: tenant._id }).lean();
      const migration = analyzeStudentHealthMigration(allDocs);
      expect(migration.changesToApply.map((x) => x.studentCode)).toContain('26270102');
      expect(migration.ambiguousRecords.map((x) => x.studentCode)).toEqual(['26270104']);
    });
  });
});
