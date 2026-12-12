'use strict';

/**
 * Kiểm thử UAT ADM-12 — Import Học sinh bằng File Mẫu Excel (/students).
 *
 * 1. Tải file mẫu: có dòng bé mẫu minh họa rõ cột Lớp, Ngày sinh (dd/MM/yyyy), Giới tính, SĐT Phụ huynh + trang Hướng dẫn.
 * 2. Cố tình thêm dòng thiếu Họ tên, dòng sai mã lớp "LOP-KHONG-CO", dòng sai định dạng Ngày sinh rồi tải lên.
 * Kỳ vọng: preview chỉ rõ SỐ DÒNG Excel bị lỗi + nguyên nhân tiếng Việt cụ thể, chặn nhập (canImport=false),
 * dòng hợp lệ vẫn được nhận diện đúng; sửa lỗi xong thì nhập thành công.
 */

process.env.JWT_SECRET = 'test-secret-that-is-long-enough-to-sign-jwt-tokens-123456789';
process.env.PLATFORM_JWT_SECRET = 'platform-test-secret-long-enough-for-superadmin-12345';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';
jest.setTimeout(90000);

const bcrypt = require('bcryptjs');
const ExcelJS = require('exceljs');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const assembleSaasApp = require('../../src/saas/assembleSaasApp');
const PlatformAdmin = require('../../src/models/zone1_system/PlatformAdmin');
const Student = require('../../src/models/zone3_school/Student');
const { generatePlatformAdminToken } = require('../../src/saas/utils/saasJwt');

const CLASS_NAME = 'Mầm 1A';
const binaryParser = (res, cb) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('ADM-12: Import Học sinh bằng File Mẫu Excel', () => {
  let mongoServer;
  let app;
  let adminToken;
  let tenantId;

  const auth = (req) => req.set('Authorization', `Bearer ${adminToken}`);
  const downloadTemplate = () => auth(request(app).get('/api/students/excel/template').buffer(true).parse(binaryParser));
  const preview = (buffer) =>
    auth(request(app).post('/api/students/excel/preview'))
      .field('classroomId', '__ALL__')
      .attach('file', buffer, 'Danh_sach_hoc_sinh.xlsx');

  beforeAll(async () => {
    mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongoServer.getUri());
    app = assembleSaasApp({ saasMode: 'phase1e' });

    const superAdmin = await PlatformAdmin.create({
      username: 'admin_adm12',
      passwordHash: await bcrypt.hash('SuperAdmin@2026Strong!', 10),
      totpSecret: 'JBSWY3DPEHPK3PXP',
      role: 'platform_lead',
      status: 'active'
    });
    const superToken = generatePlatformAdminToken(superAdmin);
    const schoolRes = await request(app)
      .post('/api/multi-school/schools')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        code: 'TRG-HOAMI',
        name: 'Trường Mầm non Họa Mi',
        address: 'Cầu Giấy, Hà Nội',
        contactPhone: '02438886868',
        contactEmail: 'vp@hoami.edu.vn',
        representativeName: 'Nguyễn Thị Tâm',
        maxCampuses: 3,
        maxStudents: 300,
        maxEmployees: 80,
        adminUsername: 'admin_hoami',
        adminPassword: 'SchoolAdmin@2026',
        adminFullName: 'Quản trị Họa Mi',
        adminEmail: 'admin@hoami.edu.vn'
      });
    expect(schoolRes.status).toBe(201);
    tenantId = schoolRes.body.data.school._id;

    const login = await request(app).post('/api/auth/login').send({ username: 'admin_hoami', password: 'SchoolAdmin@2026', schoolCode: 'TRG-HOAMI' });
    expect(login.status).toBe(200);
    adminToken = login.body.token;

    const clsRes = await auth(request(app).post('/api/classrooms')).send({ name: CLASS_NAME, ageGroup: '3-4', maxSize: 25, schoolYear: '2026-2027' });
    expect(clsRes.status).toBe(201);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('Bước 1: File mẫu có dòng bé minh họa rõ Lớp, Ngày sinh, Giới tính, SĐT Phụ huynh & trang Hướng dẫn', async () => {
    const res = await downloadTemplate();
    expect(res.status).toBe(200);
    expect(String(res.headers['content-type'])).toMatch(/spreadsheetml/);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const sheet = wb.getWorksheet('Danh sách học sinh');
    expect(sheet).toBeDefined();

    const headers = [];
    sheet.getRow(1).eachCell((c) => headers.push(String(c.value)));
    const col = (header) => headers.indexOf(header) + 1;
    ['Lớp', 'Họ và tên (*)', 'Ngày sinh (*)', 'Giới tính (*)', 'Điện thoại phụ huynh 1'].forEach((h) => expect(col(h)).toBeGreaterThan(0));

    // Dòng 2 = bé mẫu minh họa: lớp thật của trường, ngày sinh dd/MM/yyyy, giới tính Nam/Nữ, SĐT 10 số giữ số 0 đầu
    const sample = sheet.getRow(2);
    expect(String(sample.getCell(col('Lớp')).value)).toBe(CLASS_NAME);
    expect(String(sample.getCell(col('Họ và tên (*)')).value)).toBeTruthy();
    expect(String(sample.getCell(col('Ngày sinh (*)')).value)).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(['Nam', 'Nữ']).toContain(String(sample.getCell(col('Giới tính (*)')).value));
    expect(String(sample.getCell(col('Điện thoại phụ huynh 1')).value)).toMatch(/^0\d{9}$/);

    // Trang hướng dẫn giải thích định dạng ngày & cột bắt buộc
    const guide = wb.getWorksheet('Hướng dẫn');
    expect(guide).toBeDefined();
    const guideText = [];
    guide.eachRow((row) => row.eachCell((c) => guideText.push(String(c.value))));
    expect(guideText.join(' ')).toMatch(/dd\/MM\/yyyy/);
    expect(guideText.join(' ')).toMatch(/bắt buộc/i);
  });

  test('Bước 2: Dòng thiếu Họ tên / sai mã lớp / sai Ngày sinh → báo đúng số dòng & nguyên nhân tiếng Việt', async () => {
    const res = await downloadTemplate();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const sheet = wb.getWorksheet('Danh sách học sinh');
    sheet.spliceRows(2, 1); // Xóa dòng mẫu như hướng dẫn trong file

    // Thứ tự cột theo file mẫu: Lớp, Mã ID, Mã định danh, Họ tên, Ngày sinh, Giới tính, Ngày nhập học, PH1 tên, PH1 SĐT
    sheet.getRow(2).values = [CLASS_NAME, '', '', 'Trần Bảo Ngọc', '15/08/2022', 'Nữ', '', 'Trần Văn Bình', '0988111222'];
    sheet.getRow(3).values = [CLASS_NAME, '', '', '', '10/03/2022', 'Nam', '', 'Lê Thị Hoa', '0988333444'];
    sheet.getRow(4).values = ['LOP-KHONG-CO', '', '', 'Phạm Gia Huy', '20/01/2022', 'Nam', '', 'Phạm Văn Dũng', '0988555666'];
    sheet.getRow(5).values = [CLASS_NAME, '', '', 'Vũ Minh Khang', '2022/31/12', 'Nam', '', 'Vũ Thị Lan', '0988777888'];
    sheet.getRow(6).values = [CLASS_NAME, '', '', 'Đỗ An Nhiên', '31/02/2022', 'Nữ', '', 'Đỗ Văn Tú', '0988999000'];

    const previewRes = await preview(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(previewRes.status).toBe(200);
    const data = previewRes.body.data;
    expect(data.canImport).toBe(false);
    expect(data.totalValid).toBe(1);
    expect(data.totalErrors).toBe(4);

    const byRow = new Map(data.rows.map((r) => [r.rowNumber, r]));
    expect(byRow.get(2).isValid).toBe(true);
    expect(byRow.get(3).errors.join(' ')).toMatch(/Họ và tên không được để trống/);
    expect(byRow.get(4).errors.join(' ')).toMatch(/Không tìm thấy lớp đang hoạt động "LOP-KHONG-CO"/);
    expect(byRow.get(5).errors.join(' ')).toMatch(/Định dạng ngày sinh phải là dd\/MM\/yyyy/);
    expect(byRow.get(6).errors.join(' ')).toMatch(/ngày 31 tháng 2 năm 2022 không tồn tại/);

    // Không có học sinh nào bị ghi vào DB khi file còn lỗi
    expect(await Student.countDocuments({ tenantId })).toBe(0);
  });

  test('Quên xóa dòng bé mẫu minh họa → hệ thống tự bỏ qua, không nhập nhầm bé mẫu', async () => {
    const res = await downloadTemplate();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const sheet = wb.getWorksheet('Danh sách học sinh');
    // Giữ nguyên dòng 2 (bé mẫu), thêm 1 bé thật ở dòng 3
    sheet.getRow(3).values = [CLASS_NAME, '', '', 'Hoàng Bảo Anh', '05/06/2022', 'Nữ', '', 'Hoàng Văn Nam', '0977123456'];

    const previewRes = await preview(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(previewRes.status).toBe(200);
    const names = previewRes.body.data.rows.map((r) => r.fullName);
    expect(names).toEqual(['Hoàng Bảo Anh']);
    expect(previewRes.body.data.canImport).toBe(true);
  });

  test('Sửa hết lỗi rồi tải lại → nhập thành công đúng số học sinh', async () => {
    const res = await downloadTemplate();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const sheet = wb.getWorksheet('Danh sách học sinh');
    sheet.spliceRows(2, 1);
    sheet.getRow(2).values = [CLASS_NAME, '', '', 'Trần Bảo Ngọc', '15/08/2022', 'Nữ', '', 'Trần Văn Bình', '0988111222'];
    sheet.getRow(3).values = [CLASS_NAME, '', '', 'Lê Minh Quân', '10/03/2022', 'Nam', '', 'Lê Thị Hoa', '0988333444'];

    const previewRes = await preview(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.canImport).toBe(true);

    const confirmRes = await auth(request(app).post('/api/students/excel/confirm'))
      .set('Idempotency-Key', 'adm12-import-ok-001')
      .send({ classroomId: '__ALL__', students: previewRes.body.data.rows });
    expect(confirmRes.status).toBe(201);
    expect(await Student.countDocuments({ tenantId })).toBe(2);
  });
});

