'use strict';

/**
 * @fileoverview Dịch vụ Tự động Khởi tạo, Đồng bộ & Gộp Tài khoản Phụ huynh (`User` với `role: 'parent'`).
 *
 * Quy tắc nghiệp vụ cốt lõi:
 * 1. Do nhà trường trực tiếp quản lý hồ sơ học sinh nên tài khoản Phụ huynh được kích hoạt ngay (`status: 'active'`),
 *    bỏ hoàn toàn bước chờ phê duyệt thủ công.
 * 2. Ưu tiên **Phụ huynh 1** (`isPrimary: true` hoặc `parents[0]`) làm tài khoản đại diện chính của gia đình
 *    (chỉ fallback sang Phụ huynh 2 khi Phụ huynh 1 khuyết cả Số điện thoại lẫn Email).
 * 3. Định danh đăng nhập (`username`):
 *    - Ưu tiên **Số điện thoại chuẩn hóa** (`0xxxxxxxxx`, ví dụ `0901234567`).
 *    - Nếu không có SĐT hợp lệ thì dùng **Email chuẩn hóa chữ thường** (`ten@domain.com`).
 *    - Mật khẩu mặc định ban đầu: **`12345678`** (chỉ đặt khi tạo mới; tuyệt đối không ghi đè mật khẩu của tài khoản đã tồn tại).
 * 4. Quan hệ **1 Phụ huynh – Nhiều Học sinh (`1-N` / `N-N`)**:
 *    - Khi có học sinh mới (nhập lẻ, sửa hồ sơ, nhập Excel hoặc bấm đồng bộ) có SĐT hoặc Email trùng với
 *      tài khoản Phụ huynh đã có trong trường (`tenantId`), hệ thống **không tạo trùng tài khoản mới** mà tự động
 *      gộp thêm (`$addToSet`) mã học sinh vào `parentInfo.studentIds` của tài khoản Phụ huynh đó,
 *      đồng thời cập nhật liên kết ngược `Student.parents[].userId` hai chiều.
 * 5. Đồng bộ cả Phụ huynh 1 & Phụ huynh 2 vào `authorizedPickers` để giáo viên/bảo vệ trả trẻ an toàn.
 */

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/zone1_system/User');
const PlatformAdmin = require('../models/zone1_system/PlatformAdmin');
const Tenant = require('../models/zone1_system/Tenant');
const Student = require('../models/zone3_school/Student');
const { encryptHandoverPassword } = require('../utils/handoverCredentialCrypto');

const DEFAULT_PARENT_PASSWORD = process.env.DEFAULT_PARENT_PASSWORD || '12345678';
const getConfiguredDefaultParentPassword = () => process.env.DEFAULT_PARENT_PASSWORD || DEFAULT_PARENT_PASSWORD;
const isRandomParentPasswordEnabled = () => process.env.PARENT_RANDOM_INITIAL_PASSWORD === 'true';
const PARENT_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/**
 * Sinh mật khẩu khởi tạo ngẫu nhiên 8 ký tự (loại bỏ các ký tự dễ nhìn nhầm 0/O, 1/l/I) để in trên Phiếu bàn giao.
 *
 * @returns {string}
 */
const generateRandomParentPassword = () => {
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += PARENT_PASSWORD_ALPHABET[crypto.randomInt(0, PARENT_PASSWORD_ALPHABET.length)];
  }
  return out;
};
const BCRYPT_SALT_ROUNDS = 12;
const PHONE_ACCOUNT_REGEX = /^0\d{9,10}$/;
const EMAIL_ACCOUNT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const RELATIONSHIP_LABEL = {
  father: 'Bố',
  mother: 'Mẹ',
  guardian: 'Người giám hộ'
};

/**
 * Chuẩn hóa số điện thoại Việt Nam về dạng `0xxxxxxxxx` để dùng thống nhất làm `username` & đối chiếu trùng lặp.
 *
 * @param {string} rawPhone
 * @returns {string} Chuỗi SĐT hợp lệ hoặc `''`
 */
const normalizeParentPhoneUsername = (rawPhone) => {
  if (!rawPhone) return '';
  let cleaned = String(rawPhone).replace(/[.\s()-]/g, '').trim();
  if (cleaned.startsWith('+84')) {
    cleaned = `0${cleaned.slice(3)}`;
  } else if (cleaned.startsWith('84') && cleaned.length >= 11) {
    cleaned = `0${cleaned.slice(2)}`;
  } else if (/^[35789]\d{8}$/.test(cleaned)) {
    // Khôi phục số 0 đầu khi cột SĐT trong Excel định dạng Number làm mất số 0 (VD: 912345678 -> 0912345678)
    cleaned = `0${cleaned}`;
  }
  return PHONE_ACCOUNT_REGEX.test(cleaned) ? cleaned : '';
};

/**
 * Chuẩn hóa địa chỉ Email về chữ thường để làm `username` (khi không có SĐT) hoặc khóa gộp con.
 *
 * @param {string} rawEmail
 * @returns {string} Email hợp lệ hoặc `''`
 */
const normalizeParentEmailUsername = (rawEmail) => {
  if (!rawEmail) return '';
  const cleaned = String(rawEmail).trim().toLowerCase();
  if (cleaned.length > 120) return '';
  return EMAIL_ACCOUNT_REGEX.test(cleaned) ? cleaned : '';
};

/**
 * Đồng bộ danh sách Phụ huynh 1 & 2 sang `authorizedPickers` (người được phép đón trẻ).
 *
 * @param {Array<Object>} parents
 * @param {Array<Object>} existingPickers
 * @returns {Array<Object>}
 */
const buildAuthorizedPickersFromParents = (parents = [], existingPickers = []) => {
  const result = Array.isArray(existingPickers) ? [...existingPickers] : [];
  if (!Array.isArray(parents) || !parents.length) return result;

  for (const parent of parents) {
    const fullName = String(parent?.fullName || '').trim();
    const phone = normalizeParentPhoneUsername(parent?.phone) || String(parent?.phone || '').trim();
    if (!fullName) continue;

    const alreadyExists = result.some((p) => {
      const pName = String(p?.fullName || '').trim().toLowerCase();
      const pPhone = normalizeParentPhoneUsername(p?.phone) || String(p?.phone || '').trim();
      return pName === fullName.toLowerCase() && (!phone || !pPhone || phone === pPhone);
    });

    if (!alreadyExists) {
      result.push({
        fullName,
        phone,
        relationship: RELATIONSHIP_LABEL[parent.relationship] || parent.relationship || 'Người thân',
        isActive: true
      });
    }
  }

  return result.slice(0, 10);
};

/**
 * Trích xuất người đại diện chính (ưu tiên Phụ huynh 1) và thông tin Phụ huynh 2 (để đối chiếu tài khoản có sẵn).
 *
 * @param {Object} student
 * @returns {{ primary: Object|null, secondaries: Array<Object> }}
 */
const extractStudentParentCandidates = (student) => {
  if (!student?._id || !Array.isArray(student.parents) || student.parents.length === 0) {
    return { primary: null, secondaries: [] };
  }

  // Sắp xếp ưu tiên phụ huynh đánh dấu isPrimary lên đầu (mặc định là Phụ huynh 1 - parents[0])
  const indexed = student.parents.map((p, idx) => ({ raw: p, idx }));
  indexed.sort((a, b) => {
    const aPri = a.raw?.isPrimary ? 1 : 0;
    const bPri = b.raw?.isPrimary ? 1 : 0;
    if (aPri !== bPri) return bPri - aPri;
    return a.idx - b.idx;
  });

  const normalizedList = indexed
    .map(({ raw, idx }) => {
      const fullName = String(raw?.fullName || '').trim();
      const phone = normalizeParentPhoneUsername(raw?.phone);
      const email = normalizeParentEmailUsername(raw?.email);
      if (!fullName || (!phone && !email)) return null;
      return {
        parentIndex: idx,
        fullName,
        phone,
        email,
        preferredUsername: phone || email
      };
    })
    .filter(Boolean);

  if (normalizedList.length === 0) {
    return { primary: null, secondaries: [] };
  }

  return {
    primary: normalizedList[0],
    secondaries: normalizedList.slice(1)
  };
};

/**
 * Tự động tạo mới hoặc gộp bổ sung học sinh vào tài khoản Phụ huynh theo SĐT / Email (ưu tiên Phụ huynh 1).
 * Đảm bảo xử lý lô lớn không N+1 và an toàn trong MongoDB Transaction.
 *
 * @param {Object} params
 * @param {Array<Object>} params.students - Danh sách hồ sơ học sinh (có `_id` và `parents`)
 * @param {import('mongoose').Types.ObjectId|null} [params.tenantId=null] - Ngữ cảnh trường Multi-Tenant
 * @param {import('mongoose').ClientSession|null} [params.session=null] - Phiên giao dịch MongoDB
 * @returns {Promise<{ createdCount: number, linkedCount: number, newlyLinkedStudentCount: number }>}
 */
const syncParentAccountsForStudents = async ({ students = [], tenantId = null, session = null }) => {
  if (!Array.isArray(students) || students.length === 0) {
    return { createdCount: 0, linkedCount: 0, newlyLinkedStudentCount: 0 };
  }

  // Bước 1: Gom nhóm Phụ huynh 1 trong lô (hợp nhất anh/chị/em ruột cùng SĐT hoặc cùng Email vào chung 1 nhóm)
  const primaryGroups = [];
  const groupByPhone = new Map();
  const groupByEmail = new Map();
  const secondaryChecks = [];

  for (const student of students) {
    const { primary, secondaries } = extractStudentParentCandidates(student);
    if (primary) {
      let group =
        (primary.phone && groupByPhone.get(primary.phone)) ||
        (primary.email && groupByEmail.get(primary.email)) ||
        null;

      if (!group) {
        group = {
          fullName: primary.fullName,
          phone: primary.phone || '',
          email: primary.email || '',
          preferredUsername: primary.preferredUsername,
          studentIds: new Map()
        };
        primaryGroups.push(group);
      } else {
        if (!group.phone && primary.phone) {
          group.phone = primary.phone;
          group.preferredUsername = primary.phone;
        }
        if (!group.email && primary.email) {
          group.email = primary.email;
        }
      }

      group.studentIds.set(String(student._id), student._id);
      if (group.phone) groupByPhone.set(group.phone, group);
      if (group.email) groupByEmail.set(group.email, group);
    }

    for (const sec of secondaries) {
      secondaryChecks.push({
        studentId: student._id,
        phone: sec.phone,
        email: sec.email
      });
    }
  }

  if (primaryGroups.length === 0 && secondaryChecks.length === 0) {
    return { createdCount: 0, linkedCount: 0, newlyLinkedStudentCount: 0 };
  }

  // Bước 2: Truy vấn tài khoản Phụ huynh trong cùng trường (để gộp anh/chị/em ruột) VÀ kiểm tra username/email đã chiếm toàn hệ thống
  const tenantCondition = tenantId ? { tenantId } : { tenantId: { $in: [null, undefined] } };
  let schoolSlug = '';
  if (tenantId) {
    const tenantDoc = await Tenant.findById(tenantId).select('code').session(session).lean();
    schoolSlug = String(tenantDoc?.code || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  }
  const candidatePhones = new Set();
  const candidateEmails = new Set();
  const candidateUsernames = new Set();

  for (const g of primaryGroups) {
    if (g.phone) {
      candidatePhones.add(g.phone);
      candidateUsernames.add(g.phone);
      candidateUsernames.add(`ph.${g.phone}`);
      if (schoolSlug) {
        candidateUsernames.add(`${g.phone}.${schoolSlug}`);
        candidateUsernames.add(`ph.${g.phone}.${schoolSlug}`);
      }
    }
    if (g.email) {
      candidateEmails.add(g.email);
      candidateUsernames.add(g.email);
      candidateUsernames.add(`ph.${g.email}`);
    }
  }
  for (const sec of secondaryChecks) {
    if (sec.phone) {
      candidatePhones.add(sec.phone);
      candidateUsernames.add(sec.phone);
    }
    if (sec.email) {
      candidateEmails.add(sec.email);
      candidateUsernames.add(sec.email);
    }
  }

  const orClauses = [];
  const globalOrClauses = [];
  const adminOrClauses = [];
  if (candidateUsernames.size > 0) {
    const unameArr = [...candidateUsernames];
    orClauses.push({ username: { $in: unameArr } });
    globalOrClauses.push({ username: { $in: unameArr } });
    adminOrClauses.push({ username: { $in: unameArr } });
  }
  if (candidatePhones.size > 0) {
    orClauses.push({ role: 'parent', 'profile.phone': { $in: [...candidatePhones] } });
  }
  if (candidateEmails.size > 0) {
    const emailArr = [...candidateEmails];
    orClauses.push({ 'profile.email': { $in: emailArr } });
    globalOrClauses.push({ 'profile.email': { $in: emailArr } });
    adminOrClauses.push({ email: { $in: emailArr } });
  }

  const existingUsers = orClauses.length > 0
    ? await User.find({
        ...tenantCondition,
        $or: orClauses
      })
        .select('_id username role status profile parentInfo tenantId')
        .session(session)
        .lean()
    : [];

  const globalOccupiedUsers = globalOrClauses.length > 0
    ? await User.find({ $or: globalOrClauses })
        .select('username profile.email')
        .session(session)
        .lean()
    : [];
  const globalOccupiedAdmins = adminOrClauses.length > 0
    ? await PlatformAdmin.find({ $or: adminOrClauses })
        .select('username email')
        .session(session)
        .lean()
    : [];

  const parentByUsername = new Map();
  const parentByPhone = new Map();
  const parentByEmail = new Map();
  const occupiedUsernamesLower = new Set();
  const occupiedEmailsLower = new Set();

  for (const gu of globalOccupiedUsers) {
    const uname = String(gu.username || '').trim().toLowerCase();
    const umail = normalizeParentEmailUsername(gu.profile?.email);
    if (uname) {
      occupiedUsernamesLower.add(uname);
      if (EMAIL_ACCOUNT_REGEX.test(uname)) occupiedEmailsLower.add(uname);
    }
    if (umail) {
      occupiedEmailsLower.add(umail);
      occupiedUsernamesLower.add(umail);
    }
  }
  for (const ga of globalOccupiedAdmins) {
    const aname = String(ga.username || '').trim().toLowerCase();
    const amail = normalizeParentEmailUsername(ga.email);
    if (aname) occupiedUsernamesLower.add(aname);
    if (amail) {
      occupiedEmailsLower.add(amail);
      occupiedUsernamesLower.add(amail);
    }
  }

  for (const u of existingUsers) {
    const unameLower = String(u.username || '').trim().toLowerCase();
    const uMailLower = normalizeParentEmailUsername(u.profile?.email);
    if (unameLower) {
      occupiedUsernamesLower.add(unameLower);
      if (EMAIL_ACCOUNT_REGEX.test(unameLower)) occupiedEmailsLower.add(unameLower);
    }
    if (uMailLower) {
      occupiedEmailsLower.add(uMailLower);
      occupiedUsernamesLower.add(uMailLower);
    }
    if (u.role !== 'parent') continue;

    if (unameLower) parentByUsername.set(unameLower, u);
    const uPhone = normalizeParentPhoneUsername(u.profile?.phone) || normalizeParentPhoneUsername(u.username);
    const uEmail = uMailLower || normalizeParentEmailUsername(u.username);
    if (uPhone && !parentByPhone.has(uPhone)) parentByPhone.set(uPhone, u);
    if (uEmail && !parentByEmail.has(uEmail)) parentByEmail.set(uEmail, u);
  }

  const findExistingParent = (phone, email) => {
    if (phone) {
      const byPhone = parentByPhone.get(phone) || parentByUsername.get(phone.toLowerCase());
      if (byPhone) return byPhone;
    }
    if (email) {
      const byEmail = parentByEmail.get(email) || parentByUsername.get(email.toLowerCase());
      if (byEmail) return byEmail;
    }
    return null;
  };

  let needsNewPasswordHash = false;
  for (const group of primaryGroups) {
    if (!findExistingParent(group.phone, group.email)) {
      needsNewPasswordHash = true;
      break;
    }
  }

  const useRandomInitialPwd = isRandomParentPasswordEnabled();
  const staticDefaultPwd = getConfiguredDefaultParentPassword();
  const sharedDefaultPasswordHash = (needsNewPasswordHash && !useRandomInitialPwd)
    ? await bcrypt.hash(staticDefaultPwd, BCRYPT_SALT_ROUNDS)
    : null;

  // Bước 3: Lập danh sách cập nhật cộng dồn con ($addToSet) hoặc tạo mới tài khoản Phụ huynh
  const updatesByExistingUserId = new Map();
  const pendingNewParentSpecs = [];
  let createdCount = 0;
  let linkedCount = 0;
  let newlyLinkedStudentCount = 0;

  const queueAttachToExistingParent = (existingUser, studentObjectIds, enrichPhone = '', enrichEmail = '') => {
    const uid = String(existingUser._id);
    if (!updatesByExistingUserId.has(uid)) {
      updatesByExistingUserId.set(uid, {
        user: existingUser,
        existingIdSet: new Set((existingUser.parentInfo?.studentIds || []).map(String)),
        addedStudentIds: new Map(),
        enrichPhone: '',
        enrichEmail: ''
      });
    }
    const bucket = updatesByExistingUserId.get(uid);
    for (const sid of studentObjectIds) {
      const sidStr = String(sid);
      if (!bucket.existingIdSet.has(sidStr)) {
        bucket.addedStudentIds.set(sidStr, sid);
      }
    }
    if (enrichPhone && !existingUser.profile?.phone) bucket.enrichPhone = enrichPhone;
    if (
      enrichEmail &&
      !existingUser.profile?.email &&
      !occupiedEmailsLower.has(enrichEmail.toLowerCase())
    ) {
      bucket.enrichEmail = enrichEmail.toLowerCase();
      occupiedEmailsLower.add(enrichEmail.toLowerCase());
      occupiedUsernamesLower.add(enrichEmail.toLowerCase());
    }
  };

  for (const group of primaryGroups) {
    const studentObjectIds = [...group.studentIds.values()];
    const existingParent = findExistingParent(group.phone, group.email);

    if (existingParent) {
      queueAttachToExistingParent(existingParent, studentObjectIds, group.phone, group.email);
    } else {
      // Chọn username và email duy nhất trên toàn hệ thống (không va chạm với nhân sự hoặc trường khác)
      const candidates = [
        group.phone,
        group.email && !occupiedEmailsLower.has(group.email.toLowerCase()) ? group.email : '',
        group.phone ? `ph.${group.phone}` : '',
        schoolSlug && group.phone ? `${group.phone}.${schoolSlug}` : '',
        schoolSlug && group.phone ? `ph.${group.phone}.${schoolSlug}` : '',
        group.email ? `ph.${group.email}` : ''
      ].filter(Boolean);

      const finalUsername = candidates.find((c) => !occupiedUsernamesLower.has(c.toLowerCase()));
      if (!finalUsername) continue;

      const safeProfileEmail =
        group.email && !occupiedEmailsLower.has(group.email.toLowerCase())
          ? group.email.toLowerCase()
          : '';

      occupiedUsernamesLower.add(finalUsername.toLowerCase());
      if (safeProfileEmail) {
        occupiedEmailsLower.add(safeProfileEmail);
        occupiedUsernamesLower.add(safeProfileEmail);
      }
      const now = new Date();
      const plainInitialPassword = useRandomInitialPwd ? generateRandomParentPassword() : staticDefaultPwd;
      pendingNewParentSpecs.push({
        finalUsername,
        plainInitialPassword,
        fullName: group.fullName,
        phone: group.phone || '',
        safeProfileEmail,
        studentObjectIds,
        now
      });
      createdCount += 1;
      newlyLinkedStudentCount += studentObjectIds.length;
    }
  }

  const inserts = await Promise.all(
    pendingNewParentSpecs.map(async (spec) => {
      const passwordHash = sharedDefaultPasswordHash || await bcrypt.hash(spec.plainInitialPassword, BCRYPT_SALT_ROUNDS);
      return {
        insertOne: {
          document: {
            tenantId: tenantId || null,
            username: spec.finalUsername,
            passwordHash,
            role: 'parent',
            permissions: [],
            profile: {
              fullName: spec.fullName,
              phone: spec.phone,
              email: spec.safeProfileEmail
            },
            parentInfo: {
              studentIds: spec.studentObjectIds,
              requestedClassroomId: null,
              registrationNote: 'Tự động cấp từ hồ sơ học sinh (Phụ huynh 1 chính)'
            },
            handoverSlip: {
              issuedAt: spec.now,
              issuedBy: null,
              issuedByName: 'Tự động từ hồ sơ học sinh',
              issueType: 'auto_parent',
              encryptedPassword: encryptHandoverPassword(tenantId || null, spec.plainInitialPassword),
              deliveredAt: null,
              deliveredByName: '',
              passwordChangedByUser: false
            },
            status: 'active',
            authVersion: 0,
            createdAt: spec.now,
            updatedAt: spec.now
          }
        }
      };
    })
  );

  // Nếu Phụ huynh 2 của bé trùng SĐT/Email với một tài khoản Phụ huynh đã tồn tại sẵn trong trường -> gắn bé vào luôn
  for (const sec of secondaryChecks) {
    const existingSecParent = findExistingParent(sec.phone, sec.email);
    if (existingSecParent) {
      queueAttachToExistingParent(existingSecParent, [sec.studentId], sec.phone, sec.email);
    }
  }

  const bulkOps = [...inserts];
  for (const [, bucket] of updatesByExistingUserId.entries()) {
    const newIds = [...bucket.addedStudentIds.values()];
    const setFields = {};
    if (bucket.user.status === 'inactive') {
      setFields.status = 'active';
    }
    if (bucket.enrichPhone) setFields['profile.phone'] = bucket.enrichPhone;
    if (bucket.enrichEmail) setFields['profile.email'] = bucket.enrichEmail;

    if (newIds.length === 0 && Object.keys(setFields).length === 0) {
      continue;
    }

    const updateDoc = {};
    if (newIds.length > 0) {
      updateDoc.$addToSet = { 'parentInfo.studentIds': { $each: newIds } };
      linkedCount += 1;
      newlyLinkedStudentCount += newIds.length;
    }
    if (Object.keys(setFields).length > 0) {
      updateDoc.$set = setFields;
    }

    bulkOps.push({
      updateOne: {
        filter: { _id: bucket.user._id },
        update: updateDoc
      }
    });
  }

  if (bulkOps.length > 0) {
    try {
      await User.bulkWrite(bulkOps, { ...(session ? { session } : {}), ordered: false });
    } catch (err) {
      if (session) {
        throw err;
      }
      if (err.code === 11000 || (Array.isArray(err.writeErrors) && err.writeErrors.every((e) => e.code === 11000))) {
        for (const group of primaryGroups) {
          const studentObjectIds = [...group.studentIds.values()];
          const fallbackOr = [];
          if (group.phone) fallbackOr.push({ username: group.phone }, { 'profile.phone': group.phone });
          if (group.email) fallbackOr.push({ username: group.email }, { 'profile.email': group.email });
          if (fallbackOr.length > 0) {
            await User.updateOne(
              { ...tenantCondition, role: 'parent', $or: fallbackOr },
              { $addToSet: { 'parentInfo.studentIds': { $each: studentObjectIds } } }
            );
          }
        }
      } else {
        throw err;
      }
    }
  }

  // Bước 4: Đồng bộ liên kết khóa ngoại ngược `Student.parents[].userId` hai chiều để CSDL chặt chẽ
  if (orClauses.length > 0 && students.length > 0) {
    const syncedParents = await User.find({
      ...tenantCondition,
      role: 'parent',
      'parentInfo.studentIds': { $in: students.map((s) => s._id) }
    })
      .select('_id username profile parentInfo')
      .session(session)
      .lean();

    if (syncedParents.length > 0) {
      const pMapPhone = new Map();
      const pMapEmail = new Map();
      for (const pu of syncedParents) {
        const ph = normalizeParentPhoneUsername(pu.profile?.phone) || normalizeParentPhoneUsername(pu.username);
        const em = normalizeParentEmailUsername(pu.profile?.email) || normalizeParentEmailUsername(pu.username);
        if (ph) pMapPhone.set(ph, pu._id);
        if (em) pMapEmail.set(em, pu._id);
      }

      const studentBulkOps = [];
      for (const stu of students) {
        if (!Array.isArray(stu.parents) || stu.parents.length === 0) continue;
        let changed = false;
        const nextParents = stu.parents.map((rawParent) => {
          const pObj = typeof rawParent.toObject === 'function' ? rawParent.toObject() : { ...rawParent };
          const ph = normalizeParentPhoneUsername(pObj.phone);
          const em = normalizeParentEmailUsername(pObj.email);
          const matchedUserId = (ph && pMapPhone.get(ph)) || (em && pMapEmail.get(em)) || pObj.userId || null;
          if (String(matchedUserId || '') !== String(pObj.userId || '')) {
            changed = true;
            pObj.userId = matchedUserId;
          }
          return pObj;
        });

        if (changed) {
          studentBulkOps.push({
            updateOne: {
              filter: { _id: stu._id, ...tenantCondition },
              update: { $set: { parents: nextParents } }
            }
          });
        }
      }

      if (studentBulkOps.length > 0) {
        await Student.bulkWrite(studentBulkOps, { ...(session ? { session } : {}), ordered: false });
      }
    }
  }

  return { createdCount, linkedCount, newlyLinkedStudentCount };
};

/**
 * Quét toàn bộ danh sách học sinh đang học của trường (hoặc 1 lớp) để Xem trước (dryRun = true)
 * hoặc Thực thi đồng bộ tự động tạo & gộp tài khoản Phụ huynh (dryRun = false).
 *
 * @param {Object} params
 * @param {import('mongoose').Types.ObjectId|null} [params.tenantId=null]
 * @param {string} [params.classroomId='']
 * @param {boolean} [params.dryRun=false]
 * @param {import('mongoose').ClientSession|null} [params.session=null]
 */
const previewOrExecuteSchoolParentSync = async ({
  tenantId = null,
  classroomId = '',
  dryRun = false,
  session = null
}) => {
  const tenantCondition = tenantId ? { tenantId } : { tenantId: { $in: [null, undefined] } };
  const studentFilter = {
    ...tenantCondition,
    status: { $in: ['enrolled', 'pending_admission', 'temporarily_absent'] },
    ...(classroomId ? { classroomId } : {})
  };

  // NOTE: Khi chạy bên trong MongoDB Transaction (session != null), đọc tuần tự lệnh đầu tiên
  // để tránh xung đột hai lệnh cùng gửi cờ `startTransaction: true` trên Replica Set.
  let students;
  let existingParents;
  if (session) {
    students = await Student.find(studentFilter)
      .select('_id studentCode fullName className classroomId parents status')
      .sort({ className: 1, fullName: 1 })
      .session(session)
      .lean();
    existingParents = await User.find({ ...tenantCondition, role: 'parent' })
      .select('_id username status profile parentInfo')
      .session(session)
      .lean();
  } else {
    [students, existingParents] = await Promise.all([
      Student.find(studentFilter)
        .select('_id studentCode fullName className classroomId parents status')
        .sort({ className: 1, fullName: 1 })
        .lean(),
      User.find({ ...tenantCondition, role: 'parent' })
        .select('_id username status profile parentInfo')
        .lean()
    ]);
  }

  const linkedStudentIdSet = new Set();
  const parentByPhone = new Map();
  const parentByEmail = new Map();

  for (const p of existingParents) {
    for (const sid of p.parentInfo?.studentIds || []) {
      linkedStudentIdSet.add(String(sid));
    }
    const ph = normalizeParentPhoneUsername(p.profile?.phone) || normalizeParentPhoneUsername(p.username);
    const em = normalizeParentEmailUsername(p.profile?.email) || normalizeParentEmailUsername(p.username);
    if (ph && !parentByPhone.has(ph)) parentByPhone.set(ph, p);
    if (em && !parentByEmail.has(em)) parentByEmail.set(em, p);
  }

  const missingContactStudents = [];
  const pendingNewParentKeys = new Set();
  let alreadyLinkedStudentCount = 0;
  let toMergeIntoExistingStudentCount = 0;
  let toCreateNewStudentCount = 0;

  for (const stu of students) {
    const sidStr = String(stu._id);
    const isAlreadyLinked = linkedStudentIdSet.has(sidStr);
    const { primary } = extractStudentParentCandidates(stu);

    if (isAlreadyLinked) {
      alreadyLinkedStudentCount += 1;
      continue;
    }

    if (!primary) {
      missingContactStudents.push({
        _id: stu._id,
        studentCode: stu.studentCode || '',
        fullName: stu.fullName,
        className: stu.className || ''
      });
      continue;
    }

    const existingMatch =
      (primary.phone && parentByPhone.get(primary.phone)) ||
      (primary.email && parentByEmail.get(primary.email)) ||
      null;

    if (existingMatch) {
      toMergeIntoExistingStudentCount += 1;
    } else {
      const groupKey = primary.phone ? `phone:${primary.phone}` : `email:${primary.email}`;
      pendingNewParentKeys.add(groupKey);
      toCreateNewStudentCount += 1;
    }
  }

  let syncResult = { createdCount: 0, linkedCount: 0, newlyLinkedStudentCount: 0 };
  if (!dryRun && students.length > 0) {
    syncResult = await syncParentAccountsForStudents({
      students,
      tenantId,
      session
    });
  }

  const finalParents = dryRun
    ? existingParents
    : await User.find({ ...tenantCondition, role: 'parent' })
        .select('parentInfo status')
        .session(session)
        .lean();

  const multiChildFamiliesCount = finalParents.filter(
    (p) => Array.isArray(p.parentInfo?.studentIds) && p.parentInfo.studentIds.length >= 2
  ).length;

  return {
    defaultPassword: isRandomParentPasswordEnabled() ? '(Ngẫu nhiên trên Phiếu bàn giao)' : getConfiguredDefaultParentPassword(),
    totalStudentsScanned: students.length,
    alreadyLinkedStudentCount,
    unlinkedReadyStudentCount: toCreateNewStudentCount + toMergeIntoExistingStudentCount,
    estimatedNewAccountsCount: pendingNewParentKeys.size,
    estimatedMergeIntoExistingCount: toMergeIntoExistingStudentCount,
    missingContactCount: missingContactStudents.length,
    missingContactStudents: missingContactStudents.slice(0, 30),
    totalParentAccountsCount: finalParents.length,
    multiChildFamiliesCount,
    ...syncResult
  };
};

module.exports = {
  DEFAULT_PARENT_PASSWORD,
  generateRandomParentPassword,
  normalizeParentPhoneUsername,
  normalizeParentEmailUsername,
  buildAuthorizedPickersFromParents,
  extractStudentParentCandidates,
  syncParentAccountsForStudents,
  previewOrExecuteSchoolParentSync
};
