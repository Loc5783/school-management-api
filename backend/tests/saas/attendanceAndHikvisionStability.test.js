// NOTE: Bộ test cũ dùng chấm công Web làm dữ liệu đầu vào cho phép tính công; production đã tắt tính năng này.
process.env.ALLOW_WEB_SELF_PUNCH = 'true';
'use strict';

/**
 * @fileoverview Bộ kiểm thử hồi quy chuyên sâu cho độ ổn định toàn tuyến:
 * 1. Đồng bộ Máy chấm công Hikvision DS-K1T320MX (> 100 hồ sơ nhiều trang với `searchID` cố định, chia lô tải lên Chunked Pull,
 *    đọc lượt điểm danh `/device/pull-events`, đối chiếu hậu tố mã Seri ngắn Webhook <-> Seri đầy đủ ISAPI).
 * 2. Webhook Hikvision thực tế: gói `multipart/form-data` có ảnh JPEG > 68 KB đứng trước `event_log`, lọc nhiễu quét mặt lỗi `minor: 76`
 *    & rơ-le cửa `21, 22`, chống gán nhầm trường theo IP nội bộ `192.168.x.x`, và gửi thông báo cho Phụ huynh khi trẻ quét mặt.
 * 3. Điểm danh Học sinh: Ban Giám hiệu (`principal`) lưu điểm danh lớp, duyệt đơn xin nghỉ nâng cấp bản ghi `absent` đầu giờ lên `absent_permission`
 *    nhưng chặn `409` nếu trẻ đang `present`.
 * 4. Chấm công Nhân sự: Kiosk theo `Employee.employeeCode`, giữ nguyên `checkInTime` thủ công qua nhiều lần tính lại công kết hợp 1 lượt quẹt ra về,
 *    và xử lý an toàn hồ sơ Nhân sự chưa gắn tài khoản đăng nhập `User`.
 */

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-attendance-hikvision-stability-2026-long-enough';
process.env.JWT_ISSUER = 'school-management-api';
process.env.JWT_AUDIENCE = 'school-management-web';

jest.setTimeout(90000);

const http = require('http');
const crypto = require('crypto');
const request = require('supertest');
const testDbBootstrap = require('../../src/saas/testDbBootstrap');
const createSaasApp = require('../../src/saas/createSaasApp');
const { generateSchoolUserToken } = require('../../src/saas/utils/saasJwt');

const Tenant = require('../../src/models/zone1_system/Tenant');
const User = require('../../src/models/zone1_system/User');
const Notification = require('../../src/models/zone1_system/Notification');
const Classroom = require('../../src/models/zone3_school/Classroom');
const Student = require('../../src/models/zone3_school/Student');
const StudentAttendance = require('../../src/models/zone3_school/StudentAttendance');
const StudentLeaveRequest = require('../../src/models/zone3_school/StudentLeaveRequest');
const Employee = require('../../src/models/zone2_hr/Employee');
const TimekeepingDevice = require('../../src/models/zone2_hr/TimekeepingDevice');
const DeviceStoredPerson = require('../../src/models/zone2_hr/DeviceStoredPerson');
const RawAttendanceEvent = require('../../src/models/zone2_hr/RawAttendanceEvent');
const AttendanceRecord = require('../../src/models/zone2_hr/AttendanceRecord');

const { createConnectorHttpServer } = require('../../src/connector/connector-server');
const { getOrCreateConnectorBridgeCrypto } = require('../../src/services/localConnectorGrantService');
const { getWorkDate, DEFAULT_SCHOOL_TIMEZONE } = require('../../src/utils/dateHelpers');

function createTinyJpegBuffer(extraBytes = 300) {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]),
    Buffer.alloc(extraBytes, 0x55),
    Buffer.from([0xff, 0xd9])
  ]);
}

function callConnector(port, { method = 'POST', path = '/health', origin = '', grantToken = '', body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const headers = { Accept: 'application/json' };
    if (origin) headers.Origin = origin;
    if (grantToken) headers['X-Connector-Grant'] = grantToken;
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = payload.length;
    }
    const req = http.request({ hostname: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        try {
          resolve({ status: res.statusCode, body: JSON.parse(raw) });
        } catch {
          resolve({ status: res.statusCode, body: { raw } });
        }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

describe('Attendance, Staff Timekeeping & Hikvision DS-K1T320MX End-to-End Stability Suite', () => {
  let bootstrapInstance;
  let app;
  let mockDsK1TServer;
  let mockDsK1TPort;
  let connectorServer;
  let connectorPort;

  const FULL_FACTORY_SERIAL = 'DS-K1T320MX20240901AAWRENLA5403347';
  const SHORT_WEBHOOK_SERIAL = 'ENLA5403347';
  const mockUsersList = [];
  let mockAcsEvents = [];

  let tenantA;
  let tenantB;
  let adminA;
  let principalA;
  let teacherA;
  let parentA;
  let staffUserA;
  let staffEmpA;
  let unlinkedEmpA;
  let classroomA;
  let student1;
  let student2;
  let deviceA;

  let tokenAdminA;
  let tokenPrincipalA;
  let tokenTeacherA;
  let tokenParentA;
  let tokenStaffA;

  beforeAll(async () => {
    bootstrapInstance = await testDbBootstrap.startTestDb({
      instanceOpts: [{ dbName: 'school_attendance_hikvision_stab_test' }]
    });
    process.env.SAAS_MODE = 'phase1e';
    app = createSaasApp({
      mongoUri: bootstrapInstance.uri,
      connection: bootstrapInstance.connection,
      saasMode: 'phase1e'
    });

    await Promise.all([
      Tenant.syncIndexes(),
      User.syncIndexes(),
      Notification.syncIndexes(),
      Classroom.syncIndexes(),
      Student.syncIndexes(),
      StudentAttendance.syncIndexes(),
      StudentLeaveRequest.syncIndexes(),
      Employee.syncIndexes(),
      TimekeepingDevice.syncIndexes(),
      DeviceStoredPerson.syncIndexes(),
      RawAttendanceEvent.syncIndexes(),
      AttendanceRecord.syncIndexes()
    ]);

    // Tạo 105 người dùng trên máy chấm công giả lập DS-K1T320MX (kiểm tra chặt searchID cố định qua 4 trang!)
    for (let i = 1; i <= 105; i += 1) {
      const code = i === 1 ? 'HS-2026-000101' : i === 2 ? 'NV-2026-001' : `DEV-ONLY-${String(i).padStart(3, '0')}`;
      mockUsersList.push({
        employeeNo: code,
        name: i === 1 ? 'Bé Nguyễn Minh An' : i === 2 ? 'Cô Trần Thu Hà' : `Hồ sơ trên máy ${i}`,
        numOfFace: i <= 25 ? 1 : 0,
        numOfCard: 0,
        numOfFP: 0,
        faceURL: i <= 25 ? `/ISAPI/Intelligent/FDLib/pic/${encodeURIComponent(code)}.jpg` : ''
      });
    }

    let activeUserSearchSessionId = null;
    let activeEventSearchSessionId = null;
    const sampleJpeg = createTinyJpegBuffer(400);

    mockDsK1TServer = http.createServer((req, res) => {
      const auth = req.headers.authorization || '';
      if (!auth.toLowerCase().startsWith('digest ')) {
        res.writeHead(401, {
          'WWW-Authenticate': 'Digest realm="DS-K1T320MX", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", qop="auth"'
        });
        res.end();
        return;
      }

      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const bodyStr = Buffer.concat(chunks).toString('utf8');
        const urlPath = req.url.split('?')[0];

        if (req.method === 'GET' && urlPath === '/ISAPI/System/deviceInfo') {
          res.writeHead(200, { 'Content-Type': 'application/xml' });
          res.end(
            `<?xml version="1.0" encoding="UTF-8"?><DeviceInfo><deviceName>Gate Terminal</deviceName><model>DS-K1T320MX</model><serialNumber>${FULL_FACTORY_SERIAL}</serialNumber><macAddress>AA:BB:CC:11:22:33</macAddress></DeviceInfo>`
          );
          return;
        }

        if (req.method === 'GET' && urlPath === '/ISAPI/AccessControl/UserInfo/Count') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ UserInfoCount: { userNumber: mockUsersList.length } }));
          return;
        }

        if (req.method === 'GET' && urlPath === '/ISAPI/Intelligent/FDLib/Count') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ FDRecordDataInfo: [{ recordDataNumber: 25 }] }));
          return;
        }

        if (req.method === 'GET' && urlPath === '/ISAPI/AccessControl/UserInfo/capabilities') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ UserInfo: { maxRecordNum: 500 } }));
          return;
        }

        if (req.method === 'POST' && urlPath === '/ISAPI/AccessControl/UserInfo/Search') {
          const parsed = JSON.parse(bodyStr || '{}');
          const cond = parsed.UserInfoSearchCond || {};
          const pos = Number(cond.searchResultPosition || 0);
          const max = Number(cond.maxResults || 30);

          if (pos === 0) {
            activeUserSearchSessionId = cond.searchID;
          } else if (cond.searchID !== activeUserSearchSessionId) {
            // Mô phỏng đúng hành vi phần cứng DS-K1T320MX: từ chối HTTP 400 nếu trang 2+ bị đổi searchID!
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ statusCode: 4, statusString: 'Invalid Operation: searchID changed' }));
            return;
          }

          const slice = mockUsersList.slice(pos, pos + max);
          const nextPos = pos + slice.length;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              UserInfoSearch: {
                searchID: cond.searchID,
                responseStatusStrg: nextPos >= mockUsersList.length ? 'OK' : 'MORE',
                numOfMatches: slice.length,
                totalMatches: mockUsersList.length,
                UserInfo: slice
              }
            })
          );
          return;
        }

        if (req.method === 'GET' && urlPath.startsWith('/ISAPI/Intelligent/FDLib/pic/')) {
          res.writeHead(200, { 'Content-Type': 'image/jpeg' });
          res.end(sampleJpeg);
          return;
        }

        if (req.method === 'POST' && urlPath === '/ISAPI/AccessControl/AcsEvent') {
          const parsed = JSON.parse(bodyStr || '{}');
          const cond = parsed.AcsEventCond || {};
          const pos = Number(cond.searchResultPosition || 0);
          const max = Number(cond.maxResults || 30);
          if (pos === 0) {
            activeEventSearchSessionId = cond.searchID;
          } else if (cond.searchID !== activeEventSearchSessionId) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ statusCode: 4, statusString: 'Invalid searchID' }));
            return;
          }
          const slice = mockAcsEvents.slice(pos, pos + max);
          const nextPos = pos + slice.length;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              AcsEvent: {
                searchID: cond.searchID,
                responseStatusStrg: nextPos >= mockAcsEvents.length ? 'OK' : 'MORE',
                numOfMatches: slice.length,
                totalMatches: mockAcsEvents.length,
                InfoList: slice
              }
            })
          );
          return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ statusCode: 1, statusString: 'OK' }));
      });
    });

    await new Promise((resolve) => mockDsK1TServer.listen(0, '127.0.0.1', resolve));
    mockDsK1TPort = mockDsK1TServer.address().port;

    tenantA = await Tenant.create({
      name: 'Trường Mầm non Hoa Nắng A',
      code: 'STAB-A',
      status: 'active',
      subscriptionPlan: 'enterprise'
    });
    tenantB = await Tenant.create({
      name: 'Trường Mầm non Sơn Ca B',
      code: 'STAB-B',
      status: 'active',
      subscriptionPlan: 'enterprise'
    });

    adminA = await User.create({
      tenantId: tenantA._id,
      username: 'admin_stab_a',
      email: 'admin@stab-a.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'admin',
      status: 'active',
      profile: { fullName: 'Quản trị Trường A' }
    });
    principalA = await User.create({
      tenantId: tenantA._id,
      username: 'principal_stab_a',
      email: 'principal@stab-a.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'principal',
      status: 'active',
      profile: { fullName: 'Hiệu trưởng Trường A' }
    });
    teacherA = await User.create({
      tenantId: tenantA._id,
      username: 'teacher_stab_a',
      email: 'teacher@stab-a.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'teacher',
      status: 'active',
      profile: { fullName: 'Cô Giáo Chủ Nhiệm A' }
    });
    staffUserA = await User.create({
      tenantId: tenantA._id,
      username: 'staff_ha_a',
      email: 'ha@stab-a.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'teacher',
      status: 'active',
      profile: { fullName: 'Cô Trần Thu Hà' }
    });
    // Cố tình KHÔNG lưu employeeInfo.employeeId trên User để kiểm tra tra cứu qua Employee.employeeCode!
    staffEmpA = await Employee.create({
      tenantId: tenantA._id,
      userId: staffUserA._id,
      employeeCode: 'NV-2026-001',
      fullName: 'Cô Trần Thu Hà',
      position: 'teacher',
      payrollRole: 'teacher',
      status: 'active'
    });
    // Nhân sự HR chưa tạo tài khoản User đăng nhập
    unlinkedEmpA = await Employee.create({
      tenantId: tenantA._id,
      userId: null,
      employeeCode: 'MCC-999',
      fullName: 'Bác Bảo Vệ Mới',
      position: 'security',
      payrollRole: 'guard',
      status: 'active'
    });

    classroomA = await Classroom.create({
      tenantId: tenantA._id,
      name: 'Lớp Chồi 1',
      code: 'CHOI1',
      ageGroup: '4-5',
      status: 'active',
      homeroomTeacherId: teacherA._id,
      teachers: [{ teacherId: teacherA._id, role: 'homeroom' }]
    });

    student1 = await Student.create({
      tenantId: tenantA._id,
      studentCode: 'HS-2026-000101',
      fullName: 'Bé Nguyễn Minh An',
      classroomId: classroomA._id,
      className: classroomA.name,
      gender: 'male',
      status: 'enrolled',
      birthDate: new Date('2021-05-10')
    });
    student2 = await Student.create({
      tenantId: tenantA._id,
      studentCode: 'HS-2026-000102',
      fullName: 'Bé Lê Bảo Ngọc',
      classroomId: classroomA._id,
      className: classroomA.name,
      gender: 'female',
      status: 'enrolled',
      birthDate: new Date('2021-08-20')
    });

    parentA = await User.create({
      tenantId: tenantA._id,
      username: 'parent_an_a',
      email: 'parent@stab-a.vn',
      passwordHash: '$2b$10$abcdefghijklmnopqrstuv',
      role: 'parent',
      status: 'active',
      profile: { fullName: 'Mẹ Bé Minh An' },
      parentInfo: { studentIds: [student1._id, student2._id] }
    });

    // Trường B cũng có máy chấm công ở cùng IP nội bộ 192.168.1.8 (kiểm tra chống rò rỉ chéo trường qua IP LAN!)
    await TimekeepingDevice.create({
      tenantId: tenantB._id,
      deviceCode: 'MCC-1-8',
      name: 'Máy Cổng Trường B',
      host: '192.168.1.8',
      serialNumber: 'DS-K1T320MX20240901AAWROTHER9999',
      enabled: true
    });

    const bridgeCrypto = await getOrCreateConnectorBridgeCrypto();
    connectorServer = createConnectorHttpServer({
      publicKeyPem: bridgeCrypto.publicKeyPem,
      envelopeSecretHex: bridgeCrypto.envelopeSecretHex,
      _allowLoopbackForTesting: true
    });
    await new Promise((resolve) => connectorServer.listen(0, '127.0.0.1', resolve));
    connectorPort = connectorServer.address().port;

    tokenAdminA = generateSchoolUserToken(adminA, tenantA);
    tokenPrincipalA = generateSchoolUserToken(principalA, tenantA);
    tokenTeacherA = generateSchoolUserToken(teacherA, tenantA);
    tokenParentA = generateSchoolUserToken(parentA, tenantA);
    tokenStaffA = generateSchoolUserToken(staffUserA, tenantA);

    const createDevRes = await request(app)
      .post('/api/v1/timekeeping/devices')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        deviceCode: 'HIK-192-168-1-8',
        name: 'Máy chấm công Cổng chính',
        host: '192.168.1.8',
        transportScheme: 'http',
        httpPort: mockDsK1TPort,
        deviceUsername: 'admin',
        devicePassword: 'HikSecretPassword123!'
      });
    expect(createDevRes.status).toBe(201);
    deviceA = createDevRes.body.data;

    // Giả lập DB trước đó lỡ lưu mã rút gọn 11 ký tự ENLA5403347 từ Webhook đầu tiên
    await TimekeepingDevice.updateOne(
      { _id: deviceA._id },
      { $set: { serialNumber: SHORT_WEBHOOK_SERIAL } }
    );
  });

  afterAll(async () => {
    if (connectorServer) await new Promise((r) => connectorServer.close(r));
    if (mockDsK1TServer) await new Promise((r) => mockDsK1TServer.close(r));
    if (bootstrapInstance) await bootstrapInstance.stop();
  });

  test('1. DS-K1T320MX 105-user multi-page pull (constant searchID) + Short Serial Suffix upgrade + Chunked Upload populates all 105 DeviceStoredPerson rows', async () => {
    const cloudOrigin = 'https://chaosin3d.io.vn';
    const prepRes = await request(app)
      .post(`/api/v1/timekeeping/devices/${deviceA._id}/connector-prepare`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .set('Host', 'chaosin3d.io.vn')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', cloudOrigin)
      .send({ action: 'PULL', clientOrigin: cloudOrigin });

    expect(prepRes.status).toBe(200);
    const task = prepRes.body.data;
    // DB chỉ có mã ngắn ENLA5403347 nên expectedSerial gửi xuống Connector cũ để rỗng nhằm tương thích ngược
    expect(task.expectedSerial).toBe('');

    const pulled = await callConnector(connectorPort, {
      method: 'POST',
      path: '/device/pull',
      origin: cloudOrigin,
      grantToken: task.grantToken,
      body: {
        device: { ...task.device, host: '127.0.0.1', port: mockDsK1TPort },
        expectedSerial: SHORT_WEBHOOK_SERIAL, // Kiểm tra luôn Connector v2.3 khớp hậu tố ENLA5403347 === DS-...ENLA5403347!
        encryptedDeviceAuth: task.encryptedDeviceAuth
      }
    });

    expect(pulled.status).toBe(200);
    expect(pulled.body.data.users.length).toBe(105);

    // Chia nhỏ thành 9 gói giống hệt trình duyệt trên chaosin3d.io.vn (< 12 người / gói)
    const allUsers = pulled.body.data.users;
    const allIds = allUsers.map((u) => u.employeeNo);
    const chunkSize = 12;
    const totalChunks = Math.ceil(allUsers.length / chunkSize);

    for (let i = 0; i < totalChunks; i += 1) {
      const isFinal = i === totalChunks - 1;
      const chunkRes = await request(app)
        .post(`/api/v1/timekeeping/devices/${deviceA._id}/connector-ingest-pull`)
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .send({
          deviceInfo: i === 0 || isFinal ? pulled.body.data.deviceInfo : {},
          users: allUsers.slice(i * chunkSize, (i + 1) * chunkSize),
          events: [],
          overwriteExistingFaces: true,
          syncNamesFromDevice: false,
          chunkMode: true,
          isFinalChunk: isFinal,
          pruneMissing: isFinal,
          allActiveExternalIds: isFinal ? allIds : undefined,
          totalUsersOnDevice: allUsers.length,
          totalFacesOnDevice: 25
        });
      expect(chunkRes.status).toBe(200);
    }

    // Xác minh toàn bộ 105 hồ sơ đã lưu đủ vào DeviceStoredPerson và Serial đã nâng cấp lên mã nhà máy đầy đủ!
    const storedCount = await DeviceStoredPerson.countDocuments({
      tenantId: tenantA._id,
      deviceId: deviceA._id
    });
    expect(storedCount).toBe(105);

    const updatedDevice = await TimekeepingDevice.findById(deviceA._id).lean();
    expect(updatedDevice.serialNumber).toBe(FULL_FACTORY_SERIAL);
    expect(updatedDevice.currentStoredUsers).toBe(105);

    const overviewRes = await request(app)
      .get('/api/v1/timekeeping/biometric-overview')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.deviceStoredPeople.length).toBe(105);
  });

  test('2. Multipart > 70KB JPEG-first Webhook checks in Student + notifies Parent, while un-scoped private IP webhook never leaks across tenants', async () => {
    const todayStr = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    const boundary = '----HikvisionMultipartBoundary778899';
    const bigJpeg = createTinyJpegBuffer(72 * 1024); // > 65536 bytes đứng TRƯỚC event_log!
    const eventJson = JSON.stringify({
      ipAddress: '192.168.1.8',
      dateTime: `${todayStr}T07:42:00+07:00`,
      shortSerialNumber: SHORT_WEBHOOK_SERIAL,
      eventType: 'AccessControllerEvent',
      eventState: 'active',
      AccessControllerEvent: {
        deviceName: 'Gate Terminal',
        majorEventType: 5,
        subEventType: 75,
        employeeNoString: 'HS2026000101', // Mã viết liền không dấu gạch ngang
        name: 'Bé Nguyễn Minh An',
        currentVerifyMode: 'face',
        serialNo: 5001
      }
    });

    const multipartBuffer = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="Picture"; filename="snap.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`,
        'utf8'
      ),
      bigJpeg,
      Buffer.from(
        `\r\n--${boundary}\r\nContent-Disposition: form-data; name="event_log"\r\nContent-Type: application/json\r\n\r\n${eventJson}\r\n--${boundary}--\r\n`,
        'utf8'
      )
    ]);

    const whRes = await request(app)
      .post('/api/attendance/webhook/STAB-A')
      .set('X-Webhook-Token', tenantA.webhookSecret)
      .set('Content-Type', `multipart/form-data; boundary=${boundary}`)
      .send(multipartBuffer);

    expect(whRes.status).toBe(200);
    expect(whRes.body.attendanceResult).toMatchObject({
      status: 'OK',
      subjectType: 'STUDENT',
      action: 'CHECK_IN',
      attendanceStatus: 'present'
    });

    const stuAtt = await StudentAttendance.findOne({
      tenantId: tenantA._id,
      studentId: student1._id,
      attendanceDateKey: todayStr
    }).lean();
    expect(stuAtt).not.toBeNull();
    expect(stuAtt.attendanceMethod).toBe('face');

    // Chờ thông báo bất đồng bộ gửi tới Phụ huynh hoàn tất
    await new Promise((r) => setTimeout(r, 120));
    const parentNotif = await Notification.findOne({
      tenantId: tenantA._id,
      recipientId: parentA._id,
      'metadata.studentId': student1._id
    }).lean();
    expect(parentNotif).not.toBeNull();
    expect(parentNotif.title).toContain('Bé Nguyễn Minh An');

    // Kiểm tra chống rò rỉ chéo trường khi gửi tới /api/attendance/webhook KHÔNG có schoolCode và chỉ có IP LAN 192.168.1.8
    const unscopedRes = await request(app)
      .post('/api/attendance/webhook')
      .send({
        ipAddress: '192.168.1.8',
        dateTime: `${todayStr}T07:50:00+07:00`,
        eventType: 'AccessControllerEvent',
        AccessControllerEvent: {
          majorEventType: 5,
          subEventType: 75,
          employeeNoString: 'HS-2026-000102',
          serialNo: 5002
        }
      });
    expect(unscopedRes.status).toBe(401);
    expect(await StudentAttendance.countDocuments({ studentId: student2._id })).toBe(0);
  });

  test('3. /device/pull-events ("Đọc lượt điểm danh") filters out failed face scans (minor 76) & deduplicates serialNo 5001 across Webhook and Pull', async () => {
    const todayStr = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    mockAcsEvents = [
      // Sự kiện 5001 đã nhận qua Webhook ở Test 2 -> Phải nhận diện trùng lặp (duplicate)
      {
        serialNo: 5001,
        major: 5,
        minor: 75,
        time: `${todayStr}T07:42:00+07:00`,
        employeeNoString: 'HS-2026-000101',
        name: 'Bé Nguyễn Minh An',
        currentVerifyMode: 'face'
      },
      // Sự kiện quét mặt THẤT BẠI (minor: 76) của Bé Bảo Ngọc -> TUYỆT ĐỐI KHÔNG được ghi nhận điểm danh!
      {
        serialNo: 5003,
        major: 5,
        minor: 76,
        time: `${todayStr}T07:55:00+07:00`,
        employeeNoString: 'HS-2026-000102',
        name: 'Bé Lê Bảo Ngọc',
        currentVerifyMode: 'face'
      },
      // Sự kiện quét mặt ra về chiều (sau > 5 phút) của Bé Minh An -> Cập nhật checkOutTime
      {
        serialNo: 5004,
        major: 5,
        minor: 75,
        time: `${todayStr}T16:35:00+07:00`,
        employeeNoString: 'HS-2026-000101',
        name: 'Bé Nguyễn Minh An',
        currentVerifyMode: 'face'
      },
      // Nhân sự chưa gắn tài khoản User (MCC-999) quẹt mặt -> Lưu RawAttendanceEvent an toàn không văng lỗi 404
      {
        serialNo: 5005,
        major: 5,
        minor: 75,
        time: `${todayStr}T07:30:00+07:00`,
        employeeNoString: 'MCC-999',
        name: 'Bác Bảo Vệ Mới',
        currentVerifyMode: 'face'
      }
    ];

    const cloudOrigin = 'https://chaosin3d.io.vn';
    const prepRes = await request(app)
      .post(`/api/v1/timekeeping/devices/${deviceA._id}/connector-prepare`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .set('Host', 'chaosin3d.io.vn')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', cloudOrigin)
      .send({ action: 'PULL_EVENTS', clientOrigin: cloudOrigin });

    const task = prepRes.body.data;
    const pulledEv = await callConnector(connectorPort, {
      method: 'POST',
      path: '/device/pull-events',
      origin: cloudOrigin,
      grantToken: task.grantToken,
      body: {
        device: { ...task.device, host: '127.0.0.1', port: mockDsK1TPort },
        expectedSerial: task.expectedSerial,
        encryptedDeviceAuth: task.encryptedDeviceAuth
      }
    });

    expect(pulledEv.status).toBe(200);
    // minor: 76 đã bị loại bỏ ngay từ tầng Connector!
    expect(pulledEv.body.data.events.some((e) => e.serialNo === 5003)).toBe(false);
    expect(pulledEv.body.data.events.length).toBe(3);

    const ingestRes = await request(app)
      .post(`/api/v1/timekeeping/devices/${deviceA._id}/connector-ingest-pull`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({
        deviceInfo: pulledEv.body.data.deviceInfo,
        users: [],
        events: pulledEv.body.data.events,
        eventsOnly: true,
        pruneMissing: false
      });

    expect(ingestRes.status).toBe(200);
    expect(ingestRes.body.data.eventsDuplicate).toBe(1); // serialNo 5001
    expect(ingestRes.body.data.eventsIngested).toBe(2);  // serialNo 5004 + 5005

    // Bé Bảo Ngọc (minor 76) không bị điểm danh nhầm
    const stu2Att = await StudentAttendance.findOne({
      tenantId: tenantA._id,
      studentId: student2._id,
      attendanceDateKey: todayStr
    }).lean();
    expect(stu2Att).toBeNull();

    // Bé Minh An đã có đủ checkInTime (07:42) và checkOutTime (16:35)
    const stu1Att = await StudentAttendance.findOne({
      tenantId: tenantA._id,
      studentId: student1._id,
      attendanceDateKey: todayStr
    }).lean();
    expect(stu1Att.checkOutTime).not.toBeNull();
  });

  test('4. Principal saves classroom roll-call (absent) -> Parent submits Leave Request -> Principal approves upgrading absent to absent_permission', async () => {
    const todayStr = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);

    // Hiệu trưởng lưu điểm danh lớp đánh dấu Bé Bảo Ngọc "absent" lúc đầu giờ sáng
    const bulkRes = await request(app)
      .post('/api/v1/attendance/bulk')
      .set('Authorization', `Bearer ${tokenPrincipalA}`)
      .send({
        classroomId: classroomA._id.toString(),
        attendDate: todayStr,
        records: [{ studentId: student2._id.toString(), status: 'absent', note: 'Chưa thấy đến lớp' }]
      });
    expect(bulkRes.status).toBe(201);

    // Phụ huynh gửi đơn xin nghỉ phép cho Bé Bảo Ngọc ngay trong ngày hôm nay (nếu hôm nay là T2-T6; nếu cuối tuần chọn thứ Hai kế tiếp)
    let targetSchoolDay = todayStr;
    while ([0, 6].includes(new Date(`${targetSchoolDay}T00:00:00.000Z`).getUTCDay())) {
      const next = new Date(Date.parse(`${targetSchoolDay}T00:00:00.000Z`) + 86400000);
      targetSchoolDay = next.toISOString().slice(0, 10);
    }

    if (targetSchoolDay !== todayStr) {
      await StudentAttendance.create({
        tenantId: tenantA._id,
        studentId: student2._id,
        studentName: student2.fullName,
        classroomId: classroomA._id,
        className: classroomA.name,
        attendDate: new Date(`${targetSchoolDay}T00:00:00+07:00`),
        attendanceDateKey: targetSchoolDay,
        status: 'absent',
        recordedBy: principalA._id,
        recordedByName: principalA.profile.fullName
      });
    }

    const leaveCreateRes = await request(app)
      .post('/api/v1/attendance/leave-requests')
      .set('Authorization', `Bearer ${tokenParentA}`)
      .send({
        studentId: student2._id.toString(),
        startDate: targetSchoolDay,
        endDate: targetSchoolDay,
        reason: 'Gia đình xin phép cho bé nghỉ đi khám bác sĩ'
      });
    expect(leaveCreateRes.status).toBe(201);

    // Kiểm tra link thông báo gửi Giáo viên / Hiệu trưởng trỏ đúng tới /attendance/leave-requests
    const staffLeaveNotifs = await Notification.find({
      tenantId: tenantA._id,
      type: 'leave_request'
    }).lean();
    const staffLeaveNotif = staffLeaveNotifs.find(
      (n) => String(n?.metadata?.leaveRequestId) === String(leaveCreateRes.body.data._id)
    );
    expect(staffLeaveNotif).toBeTruthy();
    expect(staffLeaveNotif.link).toBe('/attendance/leave-requests');

    // Hiệu trưởng duyệt đơn -> Bản ghi 'absent' được nâng cấp thành 'absent_permission' không lỗi 409!
    const approveRes = await request(app)
      .patch(`/api/v1/attendance/leave-requests/${leaveCreateRes.body.data._id}/review`)
      .set('Authorization', `Bearer ${tokenPrincipalA}`)
      .send({ decision: 'approved', reviewNote: 'Nhà trường đã duyệt phép cho bé' });
    expect(approveRes.status).toBe(200);

    const upgradedAtt = await StudentAttendance.findOne({
      tenantId: tenantA._id,
      studentId: student2._id,
      attendanceDateKey: targetSchoolDay
    }).lean();
    expect(upgradedAtt.status).toBe('absent_permission');
  });

  test('5. Staff Manual Web Check-In + Single Hikvision Gate Check-Out preserves checkInTime across multiple recalculations, and Kiosk matches Employee.employeeCode', async () => {
    const todayStr = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);

    // 1) Cô Trần Thu Hà chấm công vào ca trên Web (/timekeeping/check-in)
    const manualRes = await request(app)
      .post('/api/v1/timekeeping/check-in')
      .set('Authorization', `Bearer ${tokenStaffA}`)
      .send({ note: 'Vào ca sáng trên Web' });
    expect(manualRes.status).toBe(201);
    const savedCheckIn = new Date(manualRes.body.data.checkInTime);

    // 2) Buổi chiều (sau 8 tiếng, hoặc đẩy sự kiện máy cách > 5 phút), Cô Hà quẹt mặt 1 lần tại cổng Hikvision lúc ra về
    const outTime = new Date(savedCheckIn.getTime() + 15 * 60 * 1000);
    const gateOutRes = await request(app)
      .post('/api/attendance/webhook/STAB-A')
      .set('X-Webhook-Token', tenantA.webhookSecret)
      .send({
        ipAddress: '192.168.1.8',
        dateTime: outTime.toISOString(),
        shortSerialNumber: SHORT_WEBHOOK_SERIAL,
        eventType: 'AccessControllerEvent',
        AccessControllerEvent: {
          majorEventType: 5,
          subEventType: 75,
          employeeNoString: 'NV2026001', // Mã nhân sự viết liền không gạch ngang!
          name: 'Cô Trần Thu Hà',
          currentVerifyMode: 'face',
          serialNo: 6001
        }
      });
    expect(gateOutRes.status).toBe(200);
    expect(gateOutRes.body.attendanceResult).toMatchObject({
      status: 'OK',
      subjectType: 'EMPLOYEE'
    });

    // 3) Admin chạy tính lại công lần thứ 2 (/recalculate/:date) -> checkInTime thủ công KHÔNG bị xóa về null!
    const recalcRes = await request(app)
      .post(`/api/v1/timekeeping/recalculate/${todayStr}`)
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(recalcRes.status).toBe(200);

    const finalRec = await AttendanceRecord.findOne({
      tenantId: tenantA._id,
      userId: staffUserA._id
    }).lean();
    expect(finalRec).not.toBeNull();
    expect(new Date(finalRec.checkInTime).getTime()).toBe(savedCheckIn.getTime());
    expect(new Date(finalRec.checkOutTime).getTime()).toBe(outTime.getTime());
    expect(finalRec.checkInSource).toBe('manual');
    expect(finalRec.status).toBe('present');

    // 4) Kiểm tra Kiosk tra cứu đúng theo Employee.employeeCode (NV-2026-001) khi User.employeeInfo.employeeId trống
    const kioskRes = await request(app)
      .post('/api/v1/timekeeping/kiosk/check-in')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ identifier: 'NV-2026-001', action: 'check-in' });
    expect([200, 201]).toContain(kioskRes.status);
    expect(kioskRes.body.data.employee.employeeId).toBe('NV-2026-001');
  });

  test('6. Web Manual Check-Out + Daily Sheet Full Roster + Parent Cancel Leave + Principal HR Leave + RFID Student Check-In', async () => {
    const todayStr = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);

    // 1) Giáo viên chủ nhiệm (teacherA) chấm công Vào ca -> Ra ca trực tiếp trên Web & giữ nguyên qua tính lại công
    const inRes = await request(app)
      .post('/api/v1/timekeeping/check-in')
      .set('Authorization', `Bearer ${tokenTeacherA}`)
      .send({ note: 'Giáo viên vào ca sáng' });
    expect(inRes.status).toBe(201);

    await new Promise((r) => setTimeout(r, 20));
    const outRes = await request(app)
      .post('/api/v1/timekeeping/check-out')
      .set('Authorization', `Bearer ${tokenTeacherA}`)
      .send({ note: 'Giáo viên ra ca chiều' });
    expect(outRes.status).toBe(200);
    expect(outRes.body.data.finalized).toBe(true);
    expect(outRes.body.data.status).toBe('present');
    expect(outRes.body.data.checkOutSource).toBe('manual');

    await request(app)
      .post(`/api/v1/timekeeping/recalculate/${todayStr}`)
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .expect(200);

    const teacherRec = await AttendanceRecord.findOne({ tenantId: tenantA._id, userId: teacherA._id }).lean();
    expect(teacherRec.checkOutTime).toBeTruthy();
    expect(teacherRec.finalized).toBe(true);
    expect(teacherRec.status).toBe('present');

    // 2) Bảng chấm công ngày (/timekeeping/daily) hiển thị đủ cả nhân sự đã chấm lẫn nhân sự HR chưa gắn User (MCC-999)
    const dailyRes = await request(app)
      .get(`/api/v1/timekeeping/daily?date=${todayStr}`)
      .set('Authorization', `Bearer ${tokenPrincipalA}`);
    expect(dailyRes.status).toBe(200);
    expect(dailyRes.body.data.summary.total).toBeGreaterThanOrEqual(2);
    const guardRow = dailyRes.body.data.rows.find((r) => r.employeeCode === 'MCC-999');
    expect(guardRow).toBeTruthy();
    expect(guardRow.record?.checkInTime).toBeTruthy(); // Đọc từ RawAttendanceEvent serialNo 5005 ở Test 3!

    // 3) Phụ huynh gửi đơn xin nghỉ cho ngày tuần tới rồi chủ động bấm Hủy đơn (PATCH /leave-requests/:id/cancel)
    let nextMonday = todayStr;
    for (let step = 7; step <= 14; step += 1) {
      const d = new Date(Date.parse(`${todayStr}T00:00:00Z`) + step * 86400000);
      const wd = d.getUTCDay();
      if (wd >= 1 && wd <= 5) {
        nextMonday = d.toISOString().slice(0, 10);
        break;
      }
    }
    const createLeave = await request(app)
      .post('/api/v1/attendance/leave-requests')
      .set('Authorization', `Bearer ${tokenParentA}`)
      .send({
        studentId: student1._id.toString(),
        startDate: nextMonday,
        endDate: nextMonday,
        reason: 'Xin nghỉ dự kiến nhưng gia đình đổi lịch'
      });
    expect(createLeave.status).toBe(201);

    const cancelLeave = await request(app)
      .patch(`/api/v1/attendance/leave-requests/${createLeave.body.data._id}/cancel`)
      .set('Authorization', `Bearer ${tokenParentA}`);
    expect(cancelLeave.status).toBe(200);
    expect(cancelLeave.body.data.status).toBe('cancelled');

    // 4) Hiệu trưởng (principal) tạo đơn nghỉ phép nhân sự cho cô Trần Thu Hà không còn lỗi 403
    const hrLeaveRes = await request(app)
      .post('/api/v1/hr/leave-requests')
      .set('Authorization', `Bearer ${tokenPrincipalA}`)
      .send({
        employeeId: staffEmpA._id.toString(),
        leaveType: 'compensatory',
        startDate: nextMonday,
        endDate: nextMonday,
        reason: 'Nghỉ bù trực sự kiện cuối tuần của trường'
      });
    expect(hrLeaveRes.status).toBe(201);

    // 5) Điểm danh thẻ / mã học sinh trực tiếp tại Kiosk (POST /attendance/check-in) hỗ trợ mã học sinh
    const cardScanRes = await request(app)
      .post('/api/v1/attendance/check-in')
      .set('Authorization', `Bearer ${tokenPrincipalA}`)
      .send({ identifier: student2.studentCode, method: 'card' });
    expect([200, 201]).toContain(cardScanRes.status);
  });

  test('7. Cross-Channel Edge-Case Hardening: Approved MISSING_CHECK_IN + Evening Hikvision Punch, Duplicate CheckOut Guard, Bulk Student Upsert Preserving Face Metadata & Guard Dashboard', async () => {
    const todayStr = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    let pastWeekday = todayStr;
    for (let back = 2; back <= 7; back += 1) {
      const candidate = new Date(Date.parse(`${todayStr}T00:00:00Z`) - back * 86400000).toISOString().slice(0, 10);
      const wd = new Date(`${candidate}T00:00:00Z`).getUTCDay();
      if (wd >= 1 && wd <= 5) {
        pastWeekday = candidate;
        break;
      }
    }

    // 7.1) Giáo viên quên chấm vào ca sáng 07:30 -> Gửi đơn MISSING_CHECK_IN -> Hiệu trưởng duyệt (tính công đồng bộ ngay)
    const createCorrRes = await request(app)
      .post('/api/v1/timekeeping/corrections')
      .set('Authorization', `Bearer ${tokenTeacherA}`)
      .send({
        workDate: pastWeekday,
        adjustmentType: 'MISSING_CHECK_IN',
        requestedTime: '07:30',
        reason: 'Quên chấm công vào ca sáng do đón trẻ sớm tại sảnh'
      });
    expect(createCorrRes.status).toBe(201);
    const corrId = createCorrRes.body.data._id;

    const approveCorrRes = await request(app)
      .patch(`/api/v1/timekeeping/corrections/${corrId}/approve`)
      .set('Authorization', `Bearer ${tokenPrincipalA}`)
      .send({ version: createCorrRes.body.data.version, reviewNote: 'Đồng ý bổ sung giờ vào 07:30' });
    expect(approveCorrRes.status).toBe(200);

    // Chiều 17:05 cùng ngày cô quét mặt trên máy Hikvision (eventType: PUNCH) -> Giữ nguyên 07:30 IN + ghi nhận 17:05 OUT!
    const hikOutPayload = JSON.stringify({
      ipAddress: '192.168.1.8',
      dateTime: `${pastWeekday}T17:05:00+07:00`,
      eventType: 'AccessControllerEvent',
      AccessControllerEvent: {
        deviceName: 'Máy chấm công Cổng chính',
        serialNo: 9901,
        currentVerifyMode: 'face',
        subEventType: 75,
        employeeNoString: teacherA.username,
        name: 'Cô Chủ Nhiệm'
      }
    });
    const webhookEvRes = await request(app)
      .post('/api/attendance/webhook/STAB-A')
      .set('X-Webhook-Token', tenantA.webhookSecret)
      .set('Content-Type', 'application/json')
      .send(hikOutPayload);
    expect(webhookEvRes.status).toBe(200);

    const { startOfWorkDate } = require('../../src/utils/dateHelpers');
    const pastWorkDateObj = startOfWorkDate(pastWeekday, DEFAULT_SCHOOL_TIMEZONE);
    const mergedStaffRec = await AttendanceRecord.findOne({
      tenantId: tenantA._id,
      userId: teacherA._id,
      workDate: pastWorkDateObj
    });
    expect(mergedStaffRec).toBeTruthy();
    expect(mergedStaffRec.status).toBe('present');
    expect(mergedStaffRec.workday).toBe(1);
    expect(mergedStaffRec.checkInSource).toBe('correction');
    expect(mergedStaffRec.checkOutSource).toBe('biometric');
    expect(mergedStaffRec.workingMinutes).toBeGreaterThanOrEqual(570);
    // Đảm bảo bản ghi hợp lệ 100% khi gọi .save() của Mongoose (không vi phạm enum calculatedBy)
    await expect(mergedStaffRec.save()).resolves.toBeTruthy();

    // 7.2) Chặn bấm trùng Chấm Ra ca trên Web (409 ALREADY_CHECKED_OUT, không ghi đè giờ ra đã chốt ở Test 6)
    const dupCheckOutRes = await request(app)
      .post('/api/v1/timekeeping/check-out')
      .set('Authorization', `Bearer ${tokenTeacherA}`)
      .send({ note: 'Bấm nhầm tab cũ buổi tối' });
    expect(dupCheckOutRes.status).toBe(409);

    // 7.3) Điểm danh gộp cả lớp (POST /attendance/bulk với upsertExisting: true) bảo toàn checkInTime & attendanceMethod='card' của bé nhưng lưu được ghi chú của cô
    const bulkUpsertRes = await request(app)
      .post('/api/v1/attendance/bulk')
      .set('Authorization', `Bearer ${tokenTeacherA}`)
      .send({
        classroomId: classroomA._id.toString(),
        attendDate: todayStr,
        upsertExisting: true,
        records: [
          {
            studentId: student2._id.toString(),
            status: 'present',
            note: 'Mẹ gửi kèm thuốc ho thảo dược nhờ cô cho uống sau ăn trưa'
          }
        ]
      });
    expect(bulkUpsertRes.status).toBe(201);
    const updatedStudent2Att = await StudentAttendance.findOne({
      tenantId: tenantA._id,
      studentId: student2._id,
      attendanceDateKey: todayStr
    }).lean();
    expect(updatedStudent2Att).toBeTruthy();
    expect(updatedStudent2Att.attendanceMethod).toBe('card');
    expect(updatedStudent2Att.checkInTime).toBeTruthy();
    expect(updatedStudent2Att.note).toContain('thuốc ho thảo dược');

    // 7.4) Dashboard Trực cổng (/guard/dashboard) hoạt động mượt không lỗi thiếu hàm ngày giờ
    const guardDashRes = await request(app)
      .get('/api/v1/guard/dashboard')
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(guardDashRes.status).toBe(200);
    expect(guardDashRes.body.success).toBe(true);
  });

  test('8. 3-Column Kanban Attendance APIs: Student nickname + pickupCandidates, Daily Class Overview, and Safe Undo to Unmarked', async () => {
    // 8.1) Giáo viên cập nhật Tên thân mật ở nhà (nickname) cho học sinh trong lớp
    const nickRes = await request(app)
      .put(`/api/v1/students/${student1._id}`)
      .set('Authorization', `Bearer ${tokenTeacherA}`)
      .send({ nickname: 'Bánh Mì' });
    expect(nickRes.status).toBe(200);
    expect(nickRes.body.data.nickname).toBe('Bánh Mì');

    // Danh sách học sinh của Giáo viên nhận đủ nickname, allergies và pickupCandidates không cần N+1 request
    const teacherListRes = await request(app)
      .get(`/api/v1/students?classroomId=${classroomA._id}&status=enrolled&includePickupContext=true`)
      .set('Authorization', `Bearer ${tokenTeacherA}`);
    expect(teacherListRes.status).toBe(200);
    const s1Row = teacherListRes.body.data.find((s) => String(s._id) === String(student1._id));
    expect(s1Row).toBeTruthy();
    expect(s1Row.nickname).toBe('Bánh Mì');
    expect(Array.isArray(s1Row.pickupCandidates)).toBe(true);

    // 8.2) API Tổng quan 3 cột (/attendance/reports/daily-overview) trả số liệu chính xác & cách ly multi-tenant
    const overviewDate = '2026-11-18'; // Thứ Tư hợp lệ chưa khóa sổ
    const markS1Res = await request(app)
      .post('/api/v1/attendance/bulk')
      .set('Authorization', `Bearer ${tokenTeacherA}`)
      .send({
        classroomId: classroomA._id.toString(),
        attendDate: overviewDate,
        upsertExisting: true,
        records: [{ studentId: student1._id.toString(), status: 'present', note: 'Đi học ngoan' }]
      });
    expect(markS1Res.status).toBe(201);

    const overviewRes = await request(app)
      .get(`/api/v1/attendance/reports/daily-overview?date=${overviewDate}`)
      .set('Authorization', `Bearer ${tokenTeacherA}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.success).toBe(true);
    const clsOverview = overviewRes.body.data.classes.find(
      (c) => String(c.classroomId) === String(classroomA._id)
    );
    expect(clsOverview).toBeTruthy();
    expect(clsOverview.totalStudents).toBe(2);
    expect(clsOverview.arrivedCount).toBe(1);
    expect(clsOverview.unmarkedCount).toBe(1);
    expect(clsOverview.absentCount).toBe(0);

    // 8.3) Chặn Giáo viên tự ý hoàn tác bản ghi quẹt thẻ/khuôn mặt tại cổng (bảo vệ tính toàn vẹn Hikvision)
    const todayStr = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
    const cardAtt = await StudentAttendance.findOne({
      tenantId: tenantA._id,
      studentId: student2._id,
      attendanceDateKey: todayStr
    }).lean();
    if (cardAtt) {
      const rejectBiometricReset = await request(app)
        .put(`/api/v1/attendance/${cardAtt._id}`)
        .set('Authorization', `Bearer ${tokenTeacherA}`)
        .send({ resetToUnmarked: true });
      expect(rejectBiometricReset.status).toBe(409);
    }

    // 8.4) Cho phép Giáo viên hoàn tác bản ghi bấm nhầm thủ công về cột Chưa điểm danh
    const manualAtt = await StudentAttendance.findOne({
      tenantId: tenantA._id,
      studentId: student1._id,
      attendanceDateKey: overviewDate
    }).lean();
    expect(manualAtt).toBeTruthy();

    const undoManualRes = await request(app)
      .put(`/api/v1/attendance/${manualAtt._id}`)
      .set('Authorization', `Bearer ${tokenTeacherA}`)
      .send({ resetToUnmarked: true });
    expect(undoManualRes.status).toBe(200);
    expect(undoManualRes.body.resetToUnmarked).toBe(true);

    const overviewAfterUndo = await request(app)
      .get(`/api/v1/attendance/reports/daily-overview?date=${overviewDate}`)
      .set('Authorization', `Bearer ${tokenTeacherA}`);
    const clsAfter = overviewAfterUndo.body.data.classes.find(
      (c) => String(c.classroomId) === String(classroomA._id)
    );
    expect(clsAfter.unmarkedCount).toBe(2);
    expect(clsAfter.arrivedCount).toBe(0);
  });
});

