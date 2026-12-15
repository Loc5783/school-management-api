'use strict';

/**
 * @fileoverview Controller tiếp nhận HTTP request cho nghiệp vụ:
 * 1. Cô giáo chủ nhiệm (hoặc BGH / Bếp) Báo cắt suất ăn trước 1 ngày (Liên hoan lớp / Dã ngoại / Sự kiện).
 * 2. Ban Giám hiệu / Bếp trưởng duyệt ngoại lệ phiếu báo cắt suất gửi muộn sau 16:00.
 * 3. Cô giáo chủ nhiệm bấm "Chốt sĩ số báo Bếp buổi sáng" (trước mốc 08:30).
 */

const ClassMealCancellation = require('../models/zone5_nutrition/ClassMealCancellation');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const Employee = require('../models/zone2_hr/Employee');
const { buildTenantFilter, resolveTenantContext } = require('../services/tenantFilterService');
const { canAccessClassroom, getTeacherClassroomIds } = require('../services/schoolDataAccessService');
const { getLinkedStudentIds } = require('../services/studentAccessService');
const { assertCampusWriteAccess, getScopedClassroomIds } = require('../services/campusScopeService');
const { calculateDailyServingPlan } = require('../services/nutritionService');
const {
    createClassMealCancellation,
    reviewClassMealCancellation,
    cancelClassMealCancellation,
    confirmClassroomMorningMealReport
} = require('../services/mealReportingService');
const { getWorkDate, isValidWorkDate } = require('../utils/dateHelpers');
const { isValidObjectId } = require('../utils/idValidation');

const SUPERVISOR_POSITIONS = new Set(['head_teacher', 'youth_leader', 'general_supervisor']);

const resolveReqTenantId = (req) => {
    const ctx = resolveTenantContext(req);
    return ctx.isValid && ctx.isSaaS ? ctx.tenantId : null;
};

const isSupervisorTeacher = async (user, req) => {
    if (!user || user.role !== 'teacher') return false;
    const directPos = String(user.position || user.employeeInfo?.position || '').trim();
    if (SUPERVISOR_POSITIONS.has(directPos)) return true;
    const linked = await Employee.exists({
        ...buildTenantFilter(req),
        userId: user._id,
        status: 'active',
        position: { $in: [...SUPERVISOR_POSITIONS] }
    });
    return Boolean(linked);
};

/**
 * Lấy danh sách phiếu báo cắt suất lớp (có phân trang & cách ly quyền theo vai trò).
 * GET /api/nutrition/meal-cancellations
 */
const getClassMealCancellations = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const { classroomId, date, startDate, endDate, status } = req.query;
        const page = Math.max(1, Math.min(1000, Number(req.query.page) || 1));
        const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));

        const query = { ...tenantFilter };

        if (classroomId) {
            if (!isValidObjectId(classroomId)) {
                return res.status(400).json({ success: false, message: 'ID lớp học không hợp lệ' });
            }
            query.classroomId = classroomId;
        }

        // NOTE: Hỗ trợ linh hoạt tra cứu từ startDate trở đi (lịch cắt suất sắp tới), đến endDate, hoặc khoảng [startDate, endDate]
        if (date) {
            if (!isValidWorkDate(date)) {
                return res.status(400).json({ success: false, message: 'Ngày tra cứu không hợp lệ' });
            }
            query.targetDateKey = date;
        } else if (startDate && endDate) {
            if (!isValidWorkDate(startDate) || !isValidWorkDate(endDate) || startDate > endDate) {
                return res.status(400).json({ success: false, message: 'Khoảng ngày tra cứu không hợp lệ' });
            }
            query.targetDateKey = { $gte: startDate, $lte: endDate };
        } else if (startDate) {
            if (!isValidWorkDate(startDate)) {
                return res.status(400).json({ success: false, message: 'Ngày bắt đầu tra cứu không hợp lệ' });
            }
            query.targetDateKey = { $gte: startDate };
        } else if (endDate) {
            if (!isValidWorkDate(endDate)) {
                return res.status(400).json({ success: false, message: 'Ngày kết thúc tra cứu không hợp lệ' });
            }
            query.targetDateKey = { $lte: endDate };
        }

        if (status && ['approved', 'pending_approval', 'rejected', 'cancelled'].includes(status)) {
            query.status = status;
        }

        // Phân quyền phạm vi lớp & phân hiệu cho Giáo viên, Bếp, BGH và Phụ huynh
        let parentStudentIdStrings = null;
        if (req.user.role === 'parent') {
            const linkedStudentIds = getLinkedStudentIds(req.user);
            parentStudentIdStrings = new Set(linkedStudentIds.map(String));
            const childClassIds = linkedStudentIds.length
                ? await Student.distinct('classroomId', {
                    ...tenantFilter,
                    _id: { $in: linkedStudentIds },
                    status: 'enrolled'
                })
                : [];
            const allowedStrings = childClassIds.map(String);
            if (classroomId && !allowedStrings.includes(String(classroomId))) {
                return res.status(403).json({ message: 'Bạn không có quyền xem thông tin lớp này' });
            }
            if (!classroomId) {
                query.classroomId = { $in: childClassIds };
            }
            query.status = 'approved';
        } else {
            const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
            const scopedSet = scopedClassIds !== null ? new Set(scopedClassIds.map(String)) : null;
            if (classroomId && scopedSet && !scopedSet.has(String(classroomId))) {
                return res.status(403).json({ message: 'Lớp học không thuộc phạm vi phân hiệu của bạn' });
            }
            if (req.user.role === 'teacher' && !(await isSupervisorTeacher(req.user, req))) {
                const teacherClassIds = await getTeacherClassroomIds(req.user, req);
                const allowedTeacherIds = scopedSet
                    ? teacherClassIds.filter((id) => scopedSet.has(String(id)))
                    : teacherClassIds;
                if (classroomId && !allowedTeacherIds.includes(String(classroomId))) {
                    return res.status(403).json({ message: 'Bạn không phụ trách lớp học này' });
                }
                if (!classroomId) {
                    query.classroomId = { $in: allowedTeacherIds };
                }
            } else if (!classroomId && scopedClassIds !== null) {
                query.classroomId = { $in: scopedClassIds };
            }
        }

        const [total, rawRows] = await Promise.all([
            ClassMealCancellation.countDocuments(query),
            ClassMealCancellation.find(query)
                .sort({ targetDateKey: -1, createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean()
        ]);

        const data = req.user.role === 'parent'
            ? rawRows
                .filter((row) =>
                    row.scope === 'entire_class' ||
                    (row.studentIds || []).some((sid) => parentStudentIdStrings.has(String(sid)))
                )
                .map(({ studentIds: _sids, studentNames: _snames, reviewedBy: _rb, reviewNote: _rn, ...safe }) => safe)
            : rawRows;

        return res.json({
            success: true,
            count: data.length,
            pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
            data
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            message: err.statusCode ? err.message : 'Không thể tải danh sách phiếu báo cắt suất'
        });
    }
};

/**
 * Tạo phiếu báo cắt suất ăn trước 1 ngày (Liên hoan lớp / Dã ngoại / Sự kiện).
 * POST /api/nutrition/meal-cancellations
 */
const createMealCancellation = async (req, res) => {
    try {
        const { classroomId } = req.body || {};
        if (
            req.user.role === 'teacher' &&
            !(await isSupervisorTeacher(req.user, req)) &&
            !(await canAccessClassroom(req.user, classroomId, req))
        ) {
            return res.status(403).json({ message: 'Bạn chỉ được báo cắt suất cho lớp mình đang phụ trách' });
        }

        const tenantFilter = buildTenantFilter(req);
        if (classroomId && isValidObjectId(classroomId)) {
            const targetCls = await Classroom.findOne({ _id: classroomId, ...tenantFilter })
                .select('campus campusCode')
                .lean();
            if (targetCls) {
                assertCampusWriteAccess(req, targetCls.campusCode || targetCls.campus);
            }
        }
        const tenantId = resolveReqTenantId(req);
        const created = await createClassMealCancellation({
            payload: req.body,
            actorUser: req.user,
            tenantFilter,
            tenantId
        });

        const message = created.status === 'pending_approval'
            ? `Đã ghi nhận phiếu (${created.cancellationCode}). Vì gửi sau 16:00 khóa sổ nên phiếu đang chờ Ban Giám hiệu / Bếp trưởng duyệt ngoại lệ.`
            : `Đã báo cắt suất ăn thành công (${created.cancellationCode}) và đồng bộ ngay xuống Bếp bán trú!`;

        return res.status(201).json({
            success: true,
            message,
            data: created
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            message: err.statusCode ? err.message : 'Không thể tạo phiếu báo cắt suất'
        });
    }
};

/**
 * Duyệt hoặc Từ chối phiếu báo cắt suất gửi muộn sau 16:00.
 * PUT /api/nutrition/meal-cancellations/:id/review
 */
const reviewMealCancellation = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        if (isValidObjectId(req.params.id)) {
            const existingCancel = await ClassMealCancellation.findOne({ _id: req.params.id, ...tenantFilter })
                .select('classroomId')
                .lean();
            if (existingCancel?.classroomId) {
                const targetCls = await Classroom.findOne({ _id: existingCancel.classroomId, ...tenantFilter })
                    .select('campus campusCode')
                    .lean();
                if (targetCls) {
                    assertCampusWriteAccess(req, targetCls.campusCode || targetCls.campus);
                }
            }
        }
        const tenantId = resolveReqTenantId(req);
        const { status, reviewNote = '' } = req.body || {};
        const updated = await reviewClassMealCancellation({
            cancellationId: req.params.id,
            decision: status,
            reviewNote,
            actorUser: req.user,
            tenantFilter,
            tenantId
        });

        return res.json({
            success: true,
            message: status === 'approved'
                ? 'Đã phê duyệt ngoại lệ phiếu cắt suất và trừ vào kế hoạch nấu của Bếp.'
                : 'Đã từ chối phiếu báo cắt suất muộn.',
            data: updated
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            message: err.statusCode ? err.message : 'Không thể xử lý duyệt phiếu báo cắt suất'
        });
    }
};

/**
 * Hủy phiếu báo cắt suất đã tạo.
 * DELETE /api/nutrition/meal-cancellations/:id
 */
const cancelMealCancellation = async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'ID phiếu báo cắt suất không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req);
        const existing = await ClassMealCancellation.findOne({ _id: req.params.id, ...tenantFilter })
            .select('classroomId')
            .lean();
        if (!existing) {
            return res.status(404).json({ message: 'Không tìm thấy phiếu báo cắt suất' });
        }
        if (existing.classroomId) {
            const targetCls = await Classroom.findOne({ _id: existing.classroomId, ...tenantFilter })
                .select('campus campusCode')
                .lean();
            if (targetCls) {
                assertCampusWriteAccess(req, targetCls.campusCode || targetCls.campus);
            }
        }
        if (
            req.user.role === 'teacher' &&
            !(await isSupervisorTeacher(req.user, req)) &&
            !(await canAccessClassroom(req.user, existing.classroomId, req))
        ) {
            return res.status(403).json({ message: 'Bạn không có quyền hủy phiếu của lớp khác' });
        }

        const tenantId = resolveReqTenantId(req);
        const cancelled = await cancelClassMealCancellation({
            cancellationId: req.params.id,
            actorUser: req.user,
            tenantFilter,
            tenantId
        });

        return res.json({
            success: true,
            message: 'Đã hủy phiếu báo cắt suất và khôi phục lại số suất nấu cho Bếp.',
            data: cancelled
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            success: false,
            message: err.statusCode ? err.message : 'Không thể hủy phiếu báo cắt suất'
        });
    }
};

/**
 * Cô giáo chủ nhiệm (hoặc BGH) bấm "Chốt sĩ số báo Bếp buổi sáng" cho lớp học.
 * POST /api/nutrition/servings/operations/:classroomId/report-morning
 */
const confirmMorningClassMealReport = async (req, res) => {
    try {
        const { classroomId } = req.params;
        if (!isValidObjectId(classroomId)) {
            return res.status(400).json({ message: 'ID lớp học không hợp lệ' });
        }
        if (
            req.user.role === 'teacher' &&
            !(await isSupervisorTeacher(req.user, req)) &&
            !(await canAccessClassroom(req.user, classroomId, req))
        ) {
            return res.status(403).json({ message: 'Bạn không phụ trách lớp học này' });
        }

        const dateKey = req.body?.date || getWorkDate();
        const tenantId = resolveReqTenantId(req);
        const tenantFilter = buildTenantFilter(req);
        const targetCls = await Classroom.findOne({ _id: classroomId, ...tenantFilter })
            .select('campus campusCode')
            .lean();
        if (targetCls) {
            assertCampusWriteAccess(req, targetCls.campusCode || targetCls.campus);
        }

        const plan = await calculateDailyServingPlan(dateKey, [classroomId], tenantId);
        const classPlanItem = (plan.classBreakdown || [])[0];
        if (!classPlanItem) {
            return res.status(404).json({ message: 'Không tìm thấy lớp học đang hoạt động' });
        }

        const record = await confirmClassroomMorningMealReport({
            classroomId,
            dateKey,
            note: req.body?.note || '',
            classPlanItem,
            actorUser: req.user,
            tenantFilter,
            tenantId
        });

        // Tải lại classPlan sau khi ghi nhận để morningReport.status = 'teacher_confirmed' cập nhật ngay lên giao diện (GV-03)
        const updatedPlan = await calculateDailyServingPlan(dateKey, [classroomId], tenantId);
        const refreshedClassPlan = (updatedPlan.classBreakdown || [])[0] || classPlanItem;

        return res.json({
            success: true,
            message: `Đã chốt báo Bếp cho lớp ${refreshedClassPlan.className}: ${refreshedClassPlan.standardServingsCount} suất thường${refreshedClassPlan.allergyTraysCount > 0 ? ` + ${refreshedClassPlan.allergyTraysCount} khay dị ứng/chế độ riêng` : ''}${refreshedClassPlan.excludedServingsCount > 0 ? ` (Đã cắt ${refreshedClassPlan.excludedServingsCount} suất)` : ''}.`,
            data: record,
            classPlan: refreshedClassPlan
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({
            message: err.statusCode ? err.message : 'Không thể chốt báo Bếp cho lớp'
        });
    }
};

module.exports = {
    getClassMealCancellations,
    createMealCancellation,
    reviewMealCancellation,
    cancelMealCancellation,
    confirmMorningClassMealReport
};

