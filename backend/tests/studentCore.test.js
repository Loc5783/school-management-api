process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(60000);

const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const createApp = require('../app');
const { generateToken } = require('../src/utils/jwt');
const User = require('../src/models/zone1_system/User');
const Classroom = require('../src/models/zone3_school/Classroom');
const Student = require('../src/models/zone3_school/Student');
const StudentCodeCounter = require('../src/models/zone3_school/StudentCodeCounter');
const AuditLog = require('../src/models/zone1_system/AuditLog');

const app = createApp();
let mongo; let admin; let principal; let teacher; let parent; let classroomA; let classroomB; let student;
const token = (user) => ({ Authorization: `Bearer ${generateToken(user)}` });
const user = (role, extra = {}) => User.create({ username: `${role}-${new mongoose.Types.ObjectId()}`, passwordHash: 'not-used', role, status: 'active', profile: { fullName: role }, ...extra });
const payload = (overrides = {}) => ({ fullName: 'Bé Minh', birthDate: '2021-02-01', gender: 'male', classroomId: classroomA, schoolYear: '2026-2027', ...overrides });

beforeAll(async () => { mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } }); await mongoose.connect(mongo.getUri()); }, 30000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); }, 30000);
beforeEach(async () => {
  await Promise.all([User.deleteMany({}), Classroom.deleteMany({}), Student.deleteMany({}), StudentCodeCounter.deleteMany({}), AuditLog.deleteMany({})]);
  [admin, principal, teacher] = await Promise.all([user('admin'), user('principal'), user('teacher')]);
  classroomA = new mongoose.Types.ObjectId(); classroomB = new mongoose.Types.ObjectId();
  await Classroom.create([{ _id: classroomA, name: 'Lớp A', ageGroup: '3-4', statistics: { currentStudents: 1 }, teachers: [{ teacherId: teacher._id, teacherName: 'teacher', role: 'homeroom' }] }, { _id: classroomB, name: 'Lớp B', ageGroup: '4-5' }]);
  student = await Student.create({ studentCode: 'HS-2026-000100', fullName: 'Bé Có Sẵn', birthDate: '2021-01-01', gender: 'female', classroomId: classroomA, className: 'Lớp A', admissionDate: '2026-08-01', schoolYear: '2026-2027', status: 'enrolled' });
  parent = await user('parent', { parentInfo: { studentIds: [student._id] } });
});

describe('Student Core Pha 1', () => {
  test('creates sequential school-year Int32 student codes (YY1YY2SSSS), prevents collisions and increments class size atomically', async () => {
    const [one, two] = await Promise.all([request(app).post('/api/students').set(token(admin)).send(payload({ fullName: 'Bé Một', admissionDate: '2026-08-01' })), request(app).post('/api/students').set(token(admin)).send(payload({ fullName: 'Bé Hai', admissionDate: '2026-08-01' }))]);
    expect([one.status, two.status].sort()).toEqual([201, 201]);
    expect(new Set([one.body.data.studentCode, two.body.data.studentCode]).size).toBe(2);
    expect(one.body.data.studentCode).toMatch(/^2627\d{4}$/);
    expect(Number(one.body.data.studentCode)).toBeLessThanOrEqual(2147483647);
    await request(app).put(`/api/students/${one.body.data._id}`).set(token(admin)).send({ studentCode: 'HS-2026-000100' }).expect(409);
    expect((await Classroom.findById(classroomA)).statistics.currentStudents).toBe(3);
  });

  test('auto-skips manually entered school-year IDs and previews/imports Excel with non-colliding Int32 student codes', async () => {
    const ExcelJS = require('exceljs');
    // Giả lập đã có sẵn học sinh mang mã số nguyên niên khóa 26270005
    await Student.create({
      studentCode: '26270005',
      fullName: 'Bé Nhập Tay Trước',
      birthDate: '2022-03-01',
      gender: 'male',
      classroomId: classroomA,
      className: 'Lớp A',
      schoolYear: '2026-2027',
      status: 'enrolled'
    });

    // Thêm mới tự động phải nhảy lên 26270006 (không bao giờ trùng 26270005)
    const nextCreated = await request(app)
      .post('/api/students')
      .set(token(admin))
      .send(payload({ fullName: 'Bé Tự Sinh Sau 0005', admissionDate: '2026-09-05' }))
      .expect(201);
    expect(nextCreated.body.data.studentCode).toBe('26270006');

    // Kiểm tra Excel Preview phát hiện trùng mã 26270005, chặn nhầm CCCD 12 số và gợi ý mã 26270007
    const wbConflict = new ExcelJS.Workbook();
    const sheetConflict = wbConflict.addWorksheet('Danh sách học sinh');
    sheetConflict.addRow(['Mã ID học sinh', 'Mã định danh học sinh', 'Họ và tên (*)', 'Ngày sinh (*)', 'Giới tính (*)']);
    sheetConflict.addRow(['26270005', '001222000777', 'Bé Bị Trùng Mã Cũ', '12/04/2022', 'Nữ']);
    sheetConflict.addRow(['001222000888', '', 'Bé Nhầm CCCD Vào Cột ID', '15/05/2022', 'Nam']);
    const bufConflict = Buffer.from(await wbConflict.xlsx.writeBuffer());

    const previewConflict = await request(app)
      .post('/api/students/excel/preview')
      .set(token(admin))
      .field('classroomId', String(classroomA))
      .attach('file', bufConflict, 'conflict.xlsx')
      .expect(200);

    expect(previewConflict.body.data.canImport).toBe(false);
    expect(previewConflict.body.data.rows[0].canAutoReassignCode).toBe(true);
    expect(previewConflict.body.data.rows[0].suggestedStudentCode).toBe('26270007');
    expect(previewConflict.body.data.rows[1].errors.join(' ')).toMatch(/Mã định danh học sinh/i);

    // Sau khi để trống cột Mã ID để hệ thống tự cấp nối tiếp -> nhập thành công với mã 26270007, 26270008
    const wbClean = new ExcelJS.Workbook();
    const sheetClean = wbClean.addWorksheet('Danh sách học sinh');
    sheetClean.addRow(['Mã ID học sinh', 'Mã định danh học sinh', 'Họ và tên (*)', 'Ngày sinh (*)', 'Giới tính (*)']);
    sheetClean.addRow(['', '001222000777', 'Bé Excel Một', '12/04/2022', 'Nữ']);
    sheetClean.addRow(['', '001222000888', 'Bé Excel Hai', '15/05/2022', 'Nam']);
    const bufClean = Buffer.from(await wbClean.xlsx.writeBuffer());

    const previewClean = await request(app)
      .post('/api/students/excel/preview')
      .set(token(admin))
      .field('classroomId', String(classroomA))
      .attach('file', bufClean, 'clean.xlsx')
      .expect(200);

    expect(previewClean.body.data.canImport).toBe(true);
    expect(previewClean.body.data.rows[0].suggestedStudentCode).toBe('26270007');
    expect(previewClean.body.data.rows[1].suggestedStudentCode).toBe('26270008');

    const confirmClean = await request(app)
      .post('/api/students/excel/confirm')
      .set(token(admin))
      .set('Idempotency-Key', 'idem-student-code-int32-test')
      .send({
        classroomId: String(classroomA),
        students: previewClean.body.data.rows
      })
      .expect(201);

    expect(confirmClean.body.data.map((s) => s.studentCode)).toEqual(['26270007', '26270008']);
  });

  test('validates ObjectId, dates, contacts, filter/search/pagination and school year', async () => {
    await request(app).get('/api/students/nope').set(token(admin)).expect(400);
    await request(app).post('/api/students').set(token(admin)).send(payload({ birthDate: '2999-01-01' })).expect(422);
    await request(app).post('/api/students').set(token(admin)).send(payload({ admissionDate: '2020-01-01' })).expect(422);
    await request(app).post('/api/students').set(token(admin)).send(payload({ parents: [{ fullName: 'Mẹ', phone: '123', email: 'bad' }] })).expect(422);
    const result = await request(app).get('/api/students?search=Có%20Sẵn&schoolYear=2026-2027&page=1&limit=1&sortBy=studentCode').set(token(admin)).expect(200);
    expect(result.body.success).toBe(true); expect(result.body.data).toHaveLength(1); expect(result.body.pagination.total).toBe(1);
  });

  test('enforces teacher field allowlist and role data scope', async () => {
    await request(app).post('/api/students').set(token(teacher)).send(payload({ status: 'pending_admission' })).expect(403);
    await request(app).put(`/api/students/${student._id}`).set(token(teacher)).send({ fullName: 'Được phép', parents: [] }).expect(403);
    await request(app).put(`/api/students/${student._id}`).set(token(teacher)).send({ fullName: 'Được phép' }).expect(403);
    await request(app).put(`/api/students/${student._id}`).set(token(teacher)).send({ notes: 'Theo dõi tại lớp' }).expect(200);
    await request(app).put(`/api/students/${student._id}`).set(token(teacher)).send({ classroomId: classroomB }).expect(403);
    for (const role of ['accountant', 'chef', 'guard']) await request(app).get('/api/students').set(token(await user(role))).expect(403);
    const parentDetail = await request(app).get(`/api/students/${student._id}`).set(token(parent)).expect(200);
    expect(parentDetail.body.data).not.toHaveProperty('parents'); expect(parentDetail.body.data).toHaveProperty('allergies');
  });

  test('changes status idempotently, validates transitions and preserves headcount', async () => {
    await request(app).patch(`/api/students/${student._id}/status`).set(token(principal)).send({ status: 'temporarily_absent', effectiveDate: '2026-09-01' }).expect(200);
    expect((await Classroom.findById(classroomA)).statistics.currentStudents).toBe(1);
    await request(app).patch(`/api/students/${student._id}/status`).set(token(principal)).send({ status: 'temporarily_absent' }).expect(200);
    await request(app).patch(`/api/students/${student._id}/status`).set(token(principal)).send({ status: 'graduated', effectiveDate: '2020-01-01' }).expect(422);
    await request(app).patch(`/api/students/${student._id}/status`).set(token(principal)).send({ status: 'withdrawn', effectiveDate: '2026-09-02' }).expect(200);
    expect((await Classroom.findById(classroomA)).statistics.currentStudents).toBe(0);
  });

  test('rolls back Student and class size when audit write fails', async () => {
    const spy = jest.spyOn(AuditLog, 'create').mockRejectedValueOnce(new Error('audit unavailable'));
    await request(app).post('/api/students').set(token(admin)).send(payload()).expect(500);
    expect(await Student.countDocuments({ fullName: 'Bé Minh' })).toBe(0);
    expect((await Classroom.findById(classroomA)).statistics.currentStudents).toBe(1);
    spy.mockRestore();
  });
});
