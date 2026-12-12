const mongoose = require('mongoose');
const Announcement = require('../models/zone2_hr/InternalAnnouncement');
const Timesheet = require('../models/zone2_hr/MonthlyTimesheet');
const Employee = require('../models/zone2_hr/Employee');
const Notification = require('../models/zone1_system/Notification');
const AttendanceRecord = require('../models/zone2_hr/AttendanceRecord');
const Correction = require('../models/zone2_hr/TimekeepingCorrectionRequest');
const User = require('../models/zone1_system/User');
const { getWorkDate, startOfWorkDate } = require('../utils/dateHelpers');
const { fail, checkId, text, inTransaction, audit } = require('../services/credentialService');
const { buildTenantFilter } = require('../services/tenantFilterService');
const { hasSchoolWideReadAccessAsync } = require('../services/schoolDataAccessService');

/**
 * Kiểm tra quyền quản lý & phát thông báo nội bộ:
 * Cho phép `['admin', 'principal', 'hr']` HOẶC Giáo viên giữ vai trò Tổng phụ trách / Quản lý chuyên môn.
 */
const ensureInternalNoticeAccess = async (req) => {
  if (['admin', 'principal', 'hr'].includes(req.user?.role)) return;
  if (await hasSchoolWideReadAccessAsync(req.user, req)) return;
  throw fail('Bạn không có quyền thực hiện hành động này', 403);
};

const safeBodyOf = (req) => (req?.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});

const handle = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (error) {
    const conflict = error.code === 11000 || error.code === 112 || error instanceof mongoose.Error.VersionError;
    const status = conflict
      ? 409
      : error.statusCode
        || (error.name === 'ValidationError' ? 422 : error.name === 'CastError' ? 400 : 500);
    res.status(status).json({
      message: conflict
        ? 'Thông tin đã tồn tại hoặc vừa thay đổi. Hãy tải lại.'
        : status < 500
          ? (error.message || 'Yêu cầu thông báo nội bộ không hợp lệ.')
          : 'Không thể xử lý thông báo nội bộ.'
    });
  }
};
const periodBounds = (period) => {
  if (typeof period !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || period >= getWorkDate().slice(0, 7)) throw fail('Chỉ lập bảng công cho tháng đã kết thúc (YYYY-MM)');
  const [year, month] = period.split('-').map(Number);
  const next = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  return { start: startOfWorkDate(`${period}-01`), end: startOfWorkDate(next) };
};
const versionOf = (item, version) => { if (!Number.isInteger(version) || version !== item.__v) throw fail('Dữ liệu đã thay đổi. Hãy tải lại.', 409); };
const periodOf = (date) => getWorkDate(date);

const overview = handle(async (req, res) => {
  await ensureInternalNoticeAccess(req);
  const tenantFilter = buildTenantFilter(req);
  const announcementPage = Math.max(1, Number(req.query.announcementPage) || 1);
  const timesheetPage = Math.max(1, Number(req.query.timesheetPage) || 1);
  if (!Number.isInteger(announcementPage) || !Number.isInteger(timesheetPage)) throw fail('Số trang không hợp lệ');
  const [announcements, announcementCount, timesheets, timesheetCount, employees] = await Promise.all([
    Announcement.find(tenantFilter).sort({ createdAt: -1 }).skip((announcementPage - 1) * 10).limit(10).lean(), Announcement.countDocuments(tenantFilter),
    Timesheet.find(tenantFilter).sort({ period: -1, createdAt: -1 }).skip((timesheetPage - 1) * 10).limit(10).populate('employeeId', 'fullName employeeCode position').lean(), Timesheet.countDocuments(tenantFilter),
    Employee.find({ status: { $in: ['active', 'on_leave'] }, userId: { $ne: null }, ...tenantFilter }).populate('userId', 'role status').select('fullName employeeCode position userId').sort({ fullName: 1 }).lean()
  ]);
  res.json({ data: { announcements, timesheets, employees: employees.filter((employee) => employee.userId?.status === 'active'),
    announcementPagination: { page: announcementPage, total: announcementCount, totalPages: Math.max(1, Math.ceil(announcementCount / 10)) },
    timesheetPagination: { page: timesheetPage, total: timesheetCount, totalPages: Math.max(1, Math.ceil(timesheetCount / 10)) } } });
});
const sendAnnouncement = handle(async (req, res) => {
  await ensureInternalNoticeAccess(req);
  const body = safeBodyOf(req);
  if (!['shift', 'meeting', 'general', 'directive'].includes(body.category)) throw fail('Loại thông báo không hợp lệ');
  if (body.category === 'directive' && !['admin', 'principal'].includes(req.user.role)) {
    throw fail('Chỉ hiệu trưởng hoặc quản trị viên mới được gửi thông báo chỉ đạo', 403);
  }
  const priority = ['normal', 'high', 'urgent'].includes(body.priority) ? body.priority : 'normal';
  if (['high', 'urgent'].includes(priority) && !['admin', 'principal'].includes(req.user.role)) {
    throw fail('Chỉ hiệu trưởng hoặc quản trị viên mới được gửi thông báo mức độ khẩn cấp/cao', 403);
  }
  const title = text(body.title, 160, 'Tiêu đề', true);
  const message = text(body.message, 2000, 'Nội dung', true);
  const requestId = text(body.requestId, 100, 'Mã lần gửi', true);
  const location = text(body.location || '', 160, 'Địa điểm');
  const eventAt = body.eventAt ? new Date(body.eventAt) : null;
  if (eventAt && (!Number.isFinite(eventAt.getTime()) || eventAt <= new Date())) throw fail('Thời điểm họp/ca phải ở tương lai');
  if (['meeting', 'shift'].includes(body.category) && !eventAt) throw fail('Cần nhập thời gian họp hoặc ca làm');
  const employeeIds = Array.isArray(body.employeeIds) ? [...new Set(body.employeeIds)] : [];
  const roles = Array.isArray(body.roles) ? [...new Set(body.roles)] : [];
  const allowedRoles = ['admin', 'principal', 'teacher', 'accountant', 'chef', 'guard', 'hr'];
  if (employeeIds.some((id) => !mongoose.isValidObjectId(id)) || roles.some((role) => !allowedRoles.includes(role)) || (!employeeIds.length && !roles.length)) throw fail('Cần chọn nhân viên hoặc vai trò nhận thông báo');
  const tenantFilter = buildTenantFilter(req);
  const tenantId = req.tenantId || req.user?.tenantId;
  const data = await inTransaction(async (session) => {
    const employees = await Employee.find({ status: { $in: ['active', 'on_leave'] }, userId: { $ne: null }, ...tenantFilter }).populate('userId', 'role status').select('userId').session(session);
    const selected = employees.filter((employee) => employee.userId?.status === 'active' && (employeeIds.includes(String(employee._id)) || roles.includes(employee.userId.role)));
    if (!selected.length || selected.length > 1000 || employeeIds.some((id) => !selected.some((employee) => String(employee._id) === id))) throw fail('Danh sách người nhận không hợp lệ hoặc vượt 1.000 người');
    const recipientIds = [...new Set(selected.map((employee) => String(employee.userId._id)))];
    const announcementDoc = { category: body.category, title, message, priority, targetRoles: roles, eventAt, location, recipientIds, requestId, createdBy: req.user._id };
    if (tenantId) announcementDoc.tenantId = tenantId;
    const [announcement] = await Announcement.create([announcementDoc], { session });
    await Notification.insertMany(recipientIds.map((recipientId) => {
      const notifDoc = { recipientId, title: `${priority === 'urgent' ? '[KHẨN] ' : priority === 'high' ? '[QUAN TRỌNG] ' : ''}${title}`, message: `${message}${eventAt ? ` · ${eventAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false })}` : ''}${location ? ` · ${location}` : ''}`, type: priority === 'urgent' ? 'warning' : 'info', link: '/internal-notices', createdBy: req.user._id, metadata: { announcementId: announcement._id, category: announcement.category, priority } };
      if (tenantId) notifDoc.tenantId = tenantId;
      return notifDoc;
    }), { session });
    await audit(req.user, 'INTERNAL_ANNOUNCEMENT_SENT', 'InternalAnnouncement', announcement._id, {}, { category: announcement.category, priority, recipientCount: recipientIds.length, eventAt }, session);
    return { announcement, recipientCount: recipientIds.length };
  });
  res.json({ message: `Đã gửi thông báo tới ${data.recipientCount} nhân viên`, data });
});
const myAnnouncements = handle(async (req, res) => {
  const tenantFilter = buildTenantFilter(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  if (!Number.isInteger(page)) throw fail('Số trang không hợp lệ');
  const filter = { recipientIds: req.user._id, ...tenantFilter };
  const [rows, total] = await Promise.all([Announcement.find(filter).sort({ createdAt: -1 }).skip((page - 1) * 10).limit(10).lean(), Announcement.countDocuments(filter)]);
  res.json({ data: rows, pagination: { page, total, totalPages: Math.max(1, Math.ceil(total / 10)) } });
});
const publishTimesheet = handle(async (req, res) => {
  const body = safeBodyOf(req);
  checkId(body.employeeId);
  const period = body.period;
  const { start, end } = periodBounds(period);
  const tenantFilter = buildTenantFilter(req);
  const tenantId = req.tenantId || req.user?.tenantId;
  const data = await inTransaction(async (session) => {
    const employee = await Employee.findOne({ _id: body.employeeId, status: { $in: ['active', 'on_leave'] }, userId: { $ne: null }, ...tenantFilter }).populate('userId', 'status role').session(session);
    if (!employee || employee.userId?.status !== 'active') throw fail('Nhân viên chưa có tài khoản đang hoạt động');
    const pendingCorrection = await Correction.exists({ userId: employee.userId._id, workDate: { $gte: start, $lt: end }, status: { $in: ['DRAFT', 'PENDING'] }, ...tenantFilter }).session(session);
    if (pendingCorrection) throw fail('Còn đơn điều chỉnh công chưa xử lý trong tháng. Hãy xử lý trước khi gửi bảng công.', 409);
    const records = await AttendanceRecord.find({ userId: employee.userId._id, workDate: { $gte: start, $lt: end }, ...tenantFilter }).sort({ workDate: 1 }).session(session);
    if (!records.length) throw fail('Tháng này chưa có ngày công được ghi nhận; chưa thể gửi bảng công để xác nhận.', 409);
    if (records.some((record) => !record.finalized || record.needsRecalculation || record.status === 'incomplete' || !record.checkInTime || !record.checkOutTime)) throw fail('Còn bản ghi chấm công chưa chốt hoặc thiếu lượt. Hãy xử lý trước khi gửi bảng công.', 409);
    const days = records.map((record) => ({ workDate: periodOf(record.workDate), checkInTime: record.checkInTime, checkOutTime: record.checkOutTime, workday: record.workday ?? 1, status: record.status }));
    const totalWorkdays = days.reduce((sum, day) => sum + (day.status === 'present' ? day.workday : 0), 0);
    let sheet = await Timesheet.findOne({ employeeId: employee._id, period, ...tenantFilter }).session(session);
    if (sheet && sheet.status !== 'disputed') throw fail('Bảng công đã gửi; chỉ gửi lại khi nhân viên có phản hồi cần chỉnh sửa', 409);
    const previous = sheet ? { status: sheet.status, revision: sheet.revision, totalWorkdays: sheet.totalWorkdays } : {};
    if (sheet) {
      sheet.set({ days, totalWorkdays, status: 'pending', employeeNote: '', respondedAt: null, publishedBy: req.user._id, publishedAt: new Date(), revision: sheet.revision + 1 });
      if (tenantId && !sheet.tenantId) sheet.tenantId = tenantId;
      await sheet.save({ session });
    }
    else {
      const timesheetDoc = { employeeId: employee._id, userId: employee.userId._id, period, days, totalWorkdays, publishedBy: req.user._id };
      if (tenantId) timesheetDoc.tenantId = tenantId;
      [sheet] = await Timesheet.create([timesheetDoc], { session });
    }
    const notifDoc = { recipientId: employee.userId._id, title: `Bảng công ${period} cần xác nhận`, message: `HR đã gửi bảng công tháng ${period}: ${totalWorkdays} công. Vui lòng kiểm tra từng ngày và xác nhận hoặc phản hồi.`, type: 'attendance', link: '/internal-notices?tab=timesheets', createdBy: req.user._id, metadata: { timesheetId: sheet._id, revision: sheet.revision } };
    if (tenantId) notifDoc.tenantId = tenantId;
    await Notification.create([notifDoc], { session });
    await audit(req.user, 'MONTHLY_TIMESHEET_PUBLISHED', 'MonthlyTimesheet', sheet._id, previous, { status: sheet.status, revision: sheet.revision, totalWorkdays }, session);
    return sheet;
  });
  res.json({ message: 'Đã gửi bảng công cho nhân viên xác nhận', data });
});
const myTimesheets = handle(async (req, res) => {
  const tenantFilter = buildTenantFilter(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  if (!Number.isInteger(page)) throw fail('Số trang không hợp lệ');
  const filter = { userId: req.user._id, ...tenantFilter };
  if (req.query.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.period)) {
    filter.period = req.query.period;
  }
  const [rows, total] = await Promise.all([
    Timesheet.find(filter).sort({ period: -1 }).skip((page - 1) * 10).limit(10).lean(),
    Timesheet.countDocuments(filter)
  ]);
  const sanitized = rows.map((r) => ({
    ...r,
    days: Array.isArray(r.days) ? r.days : []
  }));
  res.json({ data: sanitized, pagination: { page, total, totalPages: Math.max(1, Math.ceil(total / 10)) } });
});
const respondTimesheet = handle(async (req, res) => {
  const body = safeBodyOf(req);
  checkId(req.params.id);
  if (!['confirmed', 'disputed'].includes(body.status)) throw fail('Trạng thái xác nhận không hợp lệ');
  const note = text(body.note || '', 1000, 'Phản hồi bảng công', body.status === 'disputed');
  const tenantFilter = buildTenantFilter(req);
  const data = await inTransaction(async (session) => {
    const sheet = await Timesheet.findOne({ _id: req.params.id, userId: req.user._id, ...tenantFilter }).session(session);
    if (!sheet) throw fail('Không tìm thấy bảng công của bạn', 404);
    versionOf(sheet, body.version);
    if (sheet.status !== 'pending') throw fail('Bảng công đã được phản hồi', 409);
    sheet.set({ status: body.status, employeeNote: note, respondedAt: new Date() }); await sheet.save({ session });
    await audit(req.user, 'MONTHLY_TIMESHEET_RESPONDED', 'MonthlyTimesheet', sheet._id, { status: 'pending' }, { status: sheet.status, note }, session);
    if (sheet.status === 'disputed') {
      const tenantId = req.tenantId || req.user?.tenantId;
      const hrManagers = await User.find({
        role: { $in: ['admin', 'hr'] },
        status: 'active',
        _id: { $ne: req.user._id },
        ...tenantFilter
      }).select('_id').session(session);
      if (hrManagers.length > 0) {
        const senderName = req.user.profile?.fullName || req.user.username;
        await Notification.insertMany(hrManagers.map((mgr) => ({
          ...(tenantId ? { tenantId } : {}),
          recipientId: mgr._id,
          title: `Phản hồi bảng công tháng ${sheet.period}`,
          message: `${senderName} phản hồi sai lệch bảng công tháng ${sheet.period}: ${note}`,
          type: 'attendance',
          link: '/hr?tab=internal',
          createdBy: req.user._id,
          metadata: { timesheetId: sheet._id, period: sheet.period }
        })), { session });
      }
    }
    return sheet;
  });
  res.json({ message: body.status === 'confirmed' ? 'Đã xác nhận bảng công' : 'Đã gửi phản hồi tới HR', data });
});

const getAnnouncementReceipts = handle(async (req, res) => {
  if (!['admin', 'principal', 'hr'].includes(req.user.role)) {
    throw fail('Bạn không có quyền xem biên nhận thông báo', 403);
  }
  checkId(req.params.id);
  const tenantFilter = buildTenantFilter(req);
  const announcement = await Announcement.findOne({ _id: req.params.id, ...tenantFilter })
    .populate('createdBy', 'username role profile.fullName')
    .lean();
  if (!announcement) throw fail('Không tìm thấy thông báo', 404);

  const notifications = await Notification.find({ 'metadata.announcementId': announcement._id, ...tenantFilter })
    .populate('recipientId', 'username role profile.fullName')
    .lean();

  const total = notifications.length;
  const readCount = notifications.filter((n) => n.isRead).length;
  const unreadCount = total - readCount;
  const readPercent = total > 0 ? Math.round((readCount / total) * 100) : 0;

  const recipients = notifications.map((n) => ({
    userId: n.recipientId?._id,
    fullName: n.recipientId?.profile?.fullName || n.recipientId?.username || 'Chưa rõ',
    role: n.recipientId?.role || '',
    isRead: Boolean(n.isRead),
    readAt: n.readAt || null
  })).sort((a, b) => (b.isRead ? 1 : 0) - (a.isRead ? 1 : 0) || a.fullName.localeCompare(b.fullName));

  res.json({
    data: {
      announcement,
      total,
      readCount,
      unreadCount,
      readPercent,
      recipients
    }
  });
});

module.exports = { overview, sendAnnouncement, myAnnouncements, publishTimesheet, myTimesheets, respondTimesheet, getAnnouncementReceipts };
