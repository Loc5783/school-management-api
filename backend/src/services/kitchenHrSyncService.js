'use strict';

/**
 * @fileoverview [P1-8] Dịch vụ tự động đồng bộ hai chiều giữa Hồ sơ Nhân sự (`Employee`),
 * Tài khoản (`User.role === 'chef'`) và Danh sách Tổ Bếp (`KitchenStaff`).
 *
 * Giải quyết lỗi: HR đã có 2 Trưởng bếp nhưng Tổ Bếp hiện `0/0`, bắt người dùng phải bấm nút
 * "Đồng bộ từ Nhân sự Trường" thủ công. Khi `getKitchenStaffList` gọi hàm này tự động:
 * - Gom toàn bộ truy vấn bằng `Promise.all` và ghi hàng loạt bằng `bulkWrite` / `insertMany` (0 N+1).
 * - Tự động thêm nhân sự bếp (`head_chef`, `chef`, `kitchen_helper`, `payrollRole: 'chef'`, `departmentCode: 'KITCHEN'`)
 *   và cập nhật trạng thái `inactive` nếu nhân sự đã nghỉ việc (`resigned`) hoặc khóa tài khoản.
 */

const KitchenStaff = require('../models/zone5_nutrition/KitchenStaff');
const Employee = require('../models/zone2_hr/Employee');
const User = require('../models/zone1_system/User');

/**
 * Đồng bộ idempotent danh sách `KitchenStaff` của trường từ hồ sơ `Employee` và tài khoản `User`.
 *
 * @param {object} params
 * @param {object} params.tenantFilter - Bộ lọc `{ tenantId }` chuẩn từ middleware xác thực
 * @param {string|object|null} [params.tenantId]
 * @returns {Promise<{ syncedCount: number, updatedCount: number, staffList: Array<object> }>}
 */
async function reconcileKitchenStaffWithHr({ tenantFilter = {}, tenantId = null } = {}) {
  const [existingStaff, baseKitchenEmployees, baseChefUsers] = await Promise.all([
    KitchenStaff.find(tenantFilter)
      .select('_id userId staffCode fullName phone position status')
      .lean(),
    Employee.find({
      ...tenantFilter,
      $or: [
        { position: { $in: ['head_chef', 'chef', 'kitchen_helper'] } },
        { payrollRole: 'chef' },
        { departmentCode: 'KITCHEN' }
      ]
    })
      .select('userId employeeCode fullName phone position payrollRole departmentCode status')
      .lean(),
    User.find({
      ...tenantFilter,
      role: 'chef'
    })
      .select('_id username role status profile employeeInfo')
      .lean()
  ]);

  const seenEmpCodes = new Set(
    baseKitchenEmployees.map((e) => String(e.employeeCode || '').toUpperCase()).filter(Boolean)
  );
  const seenEmpUserIds = new Set(
    baseKitchenEmployees.map((e) => (e.userId ? String(e.userId) : '')).filter(Boolean)
  );
  const seenUserIds = new Set(baseChefUsers.map((u) => String(u._id)));

  const extraStaffUserIds = existingStaff
    .map((s) => (s.userId ? String(s.userId) : ''))
    .filter((uid) => uid && (!seenEmpUserIds.has(uid) || !seenUserIds.has(uid)));
  const extraEmpLinkedUserIds = baseKitchenEmployees
    .map((e) => (e.userId ? String(e.userId) : ''))
    .filter((uid) => uid && !seenUserIds.has(uid));
  const missingUserIdsToFetch = [...new Set([...extraStaffUserIds, ...extraEmpLinkedUserIds])].filter(
    (uid) => !seenUserIds.has(uid)
  );
  const missingCodesToFetch = existingStaff
    .map((s) => String(s.staffCode || '').toUpperCase())
    .filter((code) => code && !seenEmpCodes.has(code));
  const missingEmpUserIdsToFetch = existingStaff
    .map((s) => (s.userId ? String(s.userId) : ''))
    .filter((uid) => uid && !seenEmpUserIds.has(uid));

  const [extraEmployees, extraUsers] = await Promise.all([
    missingCodesToFetch.length > 0 || missingEmpUserIdsToFetch.length > 0
      ? Employee.find({
          ...tenantFilter,
          $or: [
            ...(missingCodesToFetch.length > 0 ? [{ employeeCode: { $in: missingCodesToFetch } }] : []),
            ...(missingEmpUserIdsToFetch.length > 0 ? [{ userId: { $in: missingEmpUserIdsToFetch } }] : [])
          ]
        })
          .select('userId employeeCode fullName phone position payrollRole departmentCode status')
          .lean()
      : Promise.resolve([]),
    missingUserIdsToFetch.length > 0
      ? User.find({
          ...tenantFilter,
          _id: { $in: missingUserIdsToFetch }
        })
          .select('_id username role status profile employeeInfo')
          .lean()
      : Promise.resolve([])
  ]);

  const allEmployees = [...baseKitchenEmployees, ...extraEmployees];
  const allUsers = [...baseChefUsers, ...extraUsers];

  const empByUserId = new Map();
  const empByCode = new Map();
  for (const emp of allEmployees) {
    if (emp.userId) empByUserId.set(String(emp.userId), emp);
    const code = String(emp.employeeCode || '').trim().toUpperCase();
    if (code) empByCode.set(code, emp);
  }
  const userById = new Map(allUsers.map((u) => [String(u._id), u]));

  let hasHeadChef = existingStaff.some(
    (s) => s.position === 'head_chef' && s.status !== 'inactive' && s.status !== 'resigned'
  );

  const mapHrPosToKitchenPos = (pos, currentKitchenPos = '') => {
    if (pos === 'head_chef') {
      hasHeadChef = true;
      return 'head_chef';
    }
    if (pos === 'chef') {
      if (currentKitchenPos === 'head_chef' || currentKitchenPos === 'sous_chef') {
        return currentKitchenPos;
      }
      if (!hasHeadChef) {
        hasHeadChef = true;
        return 'head_chef';
      }
      return 'sous_chef';
    }
    if (pos === 'cleaner') return 'cleaner';
    if (pos === 'kitchen_helper') return 'prep_cook';
    return currentKitchenPos || 'prep_cook';
  };

  const bulkUpdateOps = [];
  const usedUserIds = new Set();
  const usedCodes = new Set();

  for (const staff of existingStaff) {
    const staffUid = staff.userId ? String(staff.userId) : '';
    const staffCode = String(staff.staffCode || '').trim().toUpperCase();
    if (staffUid) usedUserIds.add(staffUid);
    if (staffCode) usedCodes.add(staffCode);

    const matchedEmp =
      (staffUid && empByUserId.get(staffUid)) || (staffCode && empByCode.get(staffCode)) || null;
    const resolvedUid = staffUid || (matchedEmp?.userId ? String(matchedEmp.userId) : '');
    if (resolvedUid) usedUserIds.add(resolvedUid);
    const matchedUser = resolvedUid ? userById.get(resolvedUid) : null;

    if (!matchedEmp && !matchedUser) continue;

    const nextFullName =
      String(matchedEmp?.fullName || matchedUser?.profile?.fullName || staff.fullName || '').trim() ||
      staff.fullName;
    const syncedPhone = String(matchedEmp?.phone || matchedUser?.profile?.phone || '').trim();
    const nextPhone = syncedPhone || staff.phone || 'Chưa cập nhật';
    const nextPosition = matchedEmp?.position
      ? mapHrPosToKitchenPos(matchedEmp.position, staff.position)
      : matchedUser?.employeeInfo?.position
        ? mapHrPosToKitchenPos(matchedUser.employeeInfo.position, staff.position)
        : staff.position;

    const isEmpResigned = Boolean(matchedEmp && matchedEmp.status === 'resigned');
    const isUserInactive = Boolean(matchedUser && matchedUser.status !== 'active');
    let nextStatus = 'active';
    if (isEmpResigned || isUserInactive) nextStatus = 'inactive';
    else if (matchedEmp?.status === 'on_leave') nextStatus = 'on_leave';

    const setFields = {};
    if (nextFullName !== staff.fullName) setFields.fullName = nextFullName;
    if (nextPhone !== staff.phone) setFields.phone = nextPhone;
    if (nextPosition !== staff.position) setFields.position = nextPosition;
    if (nextStatus !== staff.status) setFields.status = nextStatus;
    if (!staff.userId && matchedEmp?.userId) setFields.userId = matchedEmp.userId;

    if (Object.keys(setFields).length > 0) {
      bulkUpdateOps.push({
        updateOne: {
          filter: { _id: staff._id, ...tenantFilter },
          update: { $set: setFields }
        }
      });
    }
  }

  if (bulkUpdateOps.length > 0) {
    await KitchenStaff.bulkWrite(bulkUpdateOps, { ordered: false });
  }

  const docsToInsert = [];
  let autoSeq = existingStaff.length + 1;
  const allocateUniqueCode = (preferred) => {
    const candidate = String(preferred || '').trim().toUpperCase();
    if (candidate && !usedCodes.has(candidate)) {
      usedCodes.add(candidate);
      return candidate;
    }
    while (usedCodes.has(`BEP-${String(autoSeq).padStart(2, '0')}`)) {
      autoSeq += 1;
    }
    const generated = `BEP-${String(autoSeq).padStart(2, '0')}`;
    usedCodes.add(generated);
    autoSeq += 1;
    return generated;
  };

  for (const emp of baseKitchenEmployees) {
    if (emp.status === 'resigned') continue;
    const uid = emp.userId ? String(emp.userId) : '';
    if (uid) {
      const linkedUsr = userById.get(uid);
      if (linkedUsr && linkedUsr.status !== 'active') continue;
    }
    const empCode = String(emp.employeeCode || '').trim().toUpperCase();
    if ((uid && usedUserIds.has(uid)) || (empCode && usedCodes.has(empCode))) continue;
    if (uid) usedUserIds.add(uid);

    docsToInsert.push({
      ...(tenantId ? { tenantId } : {}),
      ...(emp.userId ? { userId: emp.userId } : {}),
      fullName: emp.fullName || 'Nhân viên Bếp',
      staffCode: allocateUniqueCode(empCode),
      phone: String(emp.phone || '').trim() || 'Chưa cập nhật',
      position: mapHrPosToKitchenPos(emp.position),
      shift: 'full_day',
      status: emp.status === 'on_leave' ? 'on_leave' : 'active'
    });
  }

  for (const usr of baseChefUsers) {
    if (usr.status !== 'active') continue;
    const uid = String(usr._id);
    if (usedUserIds.has(uid)) continue;
    usedUserIds.add(uid);

    docsToInsert.push({
      ...(tenantId ? { tenantId } : {}),
      userId: usr._id,
      fullName: usr.profile?.fullName || usr.username || 'Cán bộ Bếp',
      staffCode: allocateUniqueCode(''),
      phone: String(usr.profile?.phone || '').trim() || 'Chưa cập nhật',
      position: mapHrPosToKitchenPos(usr.employeeInfo?.position || 'chef'),
      shift: 'full_day',
      status: 'active'
    });
  }

  if (docsToInsert.length > 0) {
    await KitchenStaff.insertMany(docsToInsert, { ordered: false });
  }

  const staffList = await KitchenStaff.find(tenantFilter).sort({ position: 1, fullName: 1 }).lean();
  return {
    syncedCount: docsToInsert.length,
    updatedCount: bulkUpdateOps.length,
    staffList
  };
}

module.exports = {
  reconcileKitchenStaffWithHr
};
