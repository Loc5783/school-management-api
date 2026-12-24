const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const { formatChildLabel } = require('../utils/childNameFormatter');
const ParentFeedback = require('../models/zone3_school/ParentFeedback');
const Student = require('../models/zone3_school/Student');
const Classroom = require('../models/zone3_school/Classroom');
const User = require('../models/zone1_system/User');
const Notification = require('../models/zone1_system/Notification');
const { canAccessStudent, isParent } = require('../services/studentAccessService');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
  MAIN_CAMPUS_CODE,
  getReqCampusContext,
  resolveEffectiveReadCampus,
  assertCampusWriteAccess,
  getScopedClassroomIds
} = require('../services/campusScopeService');
const { isValidObjectId } = require('../utils/idValidation');

const categories = ['general', 'health', 'tuition', 'service', 'complaint'];
const statuses = ['pending', 'in_progress', 'responded', 'closed'];
const actorName = (user) => user?.profile?.fullName || user?.username || 'Nhà trường';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const createFeedback = async (req, res) => {
  try {
    const { studentId, category = 'general', subject, message } = req.body || {};
    if (!isValidObjectId(studentId)) throw fail('ID học sinh không hợp lệ');
    if (!categories.includes(category)) throw fail('Nhóm phản hồi không hợp lệ');
    if (!String(subject || '').trim() || String(subject).trim().length > 160) throw fail('Tiêu đề cần từ 3 đến 160 ký tự');
    if (String(subject).trim().length < 3 || String(message || '').trim().length < 10 || String(message).trim().length > 3000) throw fail('Nội dung phản hồi cần từ 10 đến 3000 ký tự');
    const tenantId = req.tenantId || req.user?.tenantId;
    const tenantFilter = buildTenantFilter(req, { failClosed: true });
    const student = await Student.findOne({ _id: studentId, ...tenantFilter }).select('fullName classroomId className tenantId');
    if (!student) throw fail('Không tìm thấy học sinh', 404);
    if (!isParent(req.user) || !canAccessStudent(req.user, student, req)) throw fail('Bạn chỉ được gửi phản hồi liên quan đến con đã liên kết', 403);
    const item = await ParentFeedback.create({ ...(tenantId ? { tenantId } : {}), studentId: student._id, studentName: student.fullName, classroomId: student.classroomId, className: student.className || '', parentId: req.user._id, parentName: actorName(req.user), category, subject: subject.trim(), message: message.trim() });

    // Gửi thông báo nội bộ CHỈ cho Ban Quản lý (Admin & Hiệu trưởng) của đúng trường này (tenantId)
    try {
      const schoolManagers = await User.find({
        ...tenantFilter,
        role: 'principal',
        status: 'active'
      }).select('_id role').lean();
      if (schoolManagers.length > 0) {
        await Notification.insertMany(
          schoolManagers.map((mgr) => ({
            ...(tenantId ? { tenantId } : {}),
            recipientId: mgr._id,
            title: `Phản hồi mới từ phụ huynh ${formatChildLabel(student.fullName)}`,
            message: `${subject.trim()}: ${message.trim().slice(0, 140)}`,
            type: 'info',
            link: '/parent-feedback',
            createdBy: req.user._id,
            metadata: { feedbackId: item._id, studentId: student._id }
          }))
        );
      }
    } catch (notifErr) {
      logUnexpectedControllerError('Không thể gửi chuông thông báo phản hồi phụ huynh:', notifErr.message);
    }

    return res.status(201).json({ success: true, message: 'Đã gửi phản hồi riêng tới ban quản lý nhà trường.', data: item });
  } catch (error) { return res.status(error.status || error.statusCode || 500).json({ success: false, message: error.message || 'Không thể gửi phản hồi' }); }
};

const listFeedback = async (req, res) => {
  try {
    const tenantFilter = buildTenantFilter(req);
    const filter = req.user.role === 'parent' ? { parentId: req.user._id, ...tenantFilter } : { ...tenantFilter };
    if (req.user.role !== 'parent') {
      const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
      if (scopedClassIds !== null) {
        const targetCampus = resolveEffectiveReadCampus(req);
        filter.classroomId = targetCampus?.code === MAIN_CAMPUS_CODE
          ? { $in: [...scopedClassIds, null] }
          : { $in: scopedClassIds };
      }
    }
    if (req.query.studentId) {
      if (!isValidObjectId(req.query.studentId)) throw fail('ID học sinh không hợp lệ');
      if (req.user.role === 'parent' && !canAccessStudent(req.user, req.query.studentId, req)) {
        throw fail('Bạn không có quyền xem phản hồi của học sinh này', 403);
      }
      if (req.user.role !== 'parent' && getReqCampusContext(req).isBranchLocked) {
        const stDoc = await Student.findOne({ _id: req.query.studentId, ...tenantFilter }).select('classroomId').lean();
        if (stDoc) {
          if (!stDoc.classroomId) {
            if (!getReqCampusContext(req).isMainCampus) {
              throw fail('Tài khoản phân hiệu không có quyền xem góp ý của học sinh chưa xếp lớp thuộc Cơ sở chính', 403);
            }
          } else {
            const clsDoc = await Classroom.findOne({ _id: stDoc.classroomId, ...tenantFilter }).select('campus campusCode').lean();
            if (clsDoc) assertCampusWriteAccess(req, clsDoc.campusCode || clsDoc.campus);
          }
        }
      }
      filter.studentId = req.query.studentId;
    }
    if (req.query.status) { if (!statuses.includes(req.query.status)) throw fail('Trạng thái phản hồi không hợp lệ'); filter.status = req.query.status; }
    const data = await ParentFeedback.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    return res.json({ success: true, data });
  } catch (error) { return res.status(error.status || error.statusCode || 500).json({ success: false, message: error.message || 'Không thể tải phản hồi' }); }
};

const respondFeedback = async (req, res) => {
  try {
    const { response, status = 'responded' } = req.body || {};
    if (!isValidObjectId(req.params.id)) throw fail('ID phản hồi không hợp lệ');
    if (!['in_progress', 'responded', 'closed'].includes(status)) throw fail('Trạng thái phản hồi không hợp lệ');
    if (['responded', 'closed'].includes(status) && String(response || '').trim().length < 3) throw fail('Vui lòng nhập nội dung phản hồi cho phụ huynh');
    if (String(response || '').trim().length > 3000) throw fail('Nội dung phản hồi tối đa 3000 ký tự');
    const tenantFilter = buildTenantFilter(req);
    const tenantId = req.tenantId || req.user?.tenantId;
    const item = await ParentFeedback.findOne({ _id: req.params.id, ...tenantFilter });
    if (!item) throw fail('Không tìm thấy phản hồi', 404);
    if (getReqCampusContext(req).isBranchLocked) {
      let targetClsId = item.classroomId || null;
      if (!targetClsId && item.studentId) {
        const stDoc = await Student.findOne({ _id: item.studentId, ...tenantFilter }).select('classroomId').lean();
        targetClsId = stDoc?.classroomId || null;
      }
      if (!targetClsId) {
        if (!getReqCampusContext(req).isMainCampus) {
          throw fail('Tài khoản phân hiệu không có quyền xử lý góp ý của học sinh chưa xếp lớp thuộc Cơ sở chính', 403);
        }
      } else {
        const clsDoc = await Classroom.findOne({ _id: targetClsId, ...tenantFilter }).select('campus campusCode').lean();
        if (clsDoc) assertCampusWriteAccess(req, clsDoc.campusCode || clsDoc.campus);
      }
    }
    if (item.status === 'closed') throw fail('Phản hồi này đã đóng, không thể ghi đè nội dung', 409);
    item.status = status;
    if (String(response || '').trim()) { item.response = response.trim(); item.respondedBy = req.user._id; item.responderName = actorName(req.user); item.respondedAt = new Date(); }
    await item.save();
    if (item.response) await Notification.create({ ...(tenantId ? { tenantId } : {}), recipientId: item.parentId, title: `Phản hồi từ nhà trường: ${item.subject}`, message: item.response, type: 'info', link: '/parent-settings', createdBy: req.user._id, metadata: { feedbackId: item._id, studentId: item.studentId } });
    return res.json({ success: true, message: 'Đã cập nhật phản hồi cho phụ huynh', data: item });
  } catch (error) { return res.status(error.status || error.statusCode || 500).json({ success: false, message: error.message || 'Không thể phản hồi' }); }
};
module.exports = { createFeedback, listFeedback, respondFeedback };
