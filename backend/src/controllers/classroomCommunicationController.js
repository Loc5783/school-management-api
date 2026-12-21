'use strict';
const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');

/**
 * @fileoverview Điều phối Sổ chăm sóc lớp hằng ngày & Bảng tin Thông báo chung cho Phụ huynh lớp.
 *
 * Cải tiến ổn định & thông minh:
 * 1. Tôn trọng ngữ cảnh Multi-Tenant (`req`) trên mọi hàm kiểm tra quyền lớp (`getTeacherClassroomIds`, `canAccessClassroom`)
 *    và hỗ trợ Tổng phụ trách (`general_supervisor` / `youth_leader`) điều phối toàn trường.
 * 2. Hỗ trợ gửi Thông báo chung cho **1 lớp hoặc đồng loạt nhiều lớp (`classroomIds`)** trong 1 thao tác,
 *    trả về đầy đủ thống kê số lớp, sĩ số học sinh và số tài khoản Phụ huynh nhận thông báo để giao diện hiển thị cảnh báo chính xác.
 * 3. Chuẩn hóa ngày ghi sổ (`dateKey`) theo múi giờ trường học Việt Nam (`Asia/Ho_Chi_Minh`), tránh lệch ngày vào khung 00:00–07:00 sáng.
 */

const mongoose = require('mongoose');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const Employee = require('../models/zone2_hr/Employee');
const User = require('../models/zone1_system/User');
const Notification = require('../models/zone1_system/Notification');
const ClassroomAnnouncement = require('../models/zone3_school/ClassroomAnnouncement');
const ClassroomDailyCareReport = require('../models/zone3_school/ClassroomDailyCareReport');
const { canAccessClassroom, getTeacherClassroomIds, hasSchoolWideReadAccess } = require('../services/schoolDataAccessService');
const { getLinkedStudentIds, isParent } = require('../services/studentAccessService');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
    getReqCampusContext,
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    getScopedClassroomIds,
    recordMatchesCampus
} = require('../services/campusScopeService');
const { DEFAULT_SCHOOL_TIMEZONE, getWorkDate, isValidWorkDate } = require('../utils/dateHelpers');
const { resolveHomeroomTeacherNamesByClass } = require('../services/classroomHomeroomLookupService');

const SUPERVISOR_POSITIONS = new Set(['head_teacher', 'youth_leader', 'general_supervisor']);

/**
 * Kiểm tra tài khoản Giáo viên có giữ chức trách Tổ trưởng chuyên môn / Tổng phụ trách hay không.
 * Đối chiếu cả `user.employeeInfo.position` lẫn hồ sơ `Employee` đang hoạt động trong cùng cơ sở (`tenantId`).
 *
 * @param {Object} user Người dùng đã xác thực
 * @param {Object|null} req Express request chứa ngữ cảnh tenant
 * @returns {Promise<boolean>}
 */
const isSupervisorTeacher = async (user, req = null) => {
    if (!user || user.role !== 'teacher') return false;
    const directPos = String(user.position || user.employeeInfo?.position || '').trim();
    if (SUPERVISOR_POSITIONS.has(directPos)) return true;

    const tenantFilter = req ? buildTenantFilter(req) : (user.tenantId ? { tenantId: user.tenantId } : {});
    const linkedEmp = await Employee.exists({
        userId: user._id,
        status: 'active',
        position: { $in: [...SUPERVISOR_POSITIONS] },
        ...tenantFilter
    });
    return Boolean(linkedEmp);
};

const hasClassroomBroadcastAccess = async (req, classroomId) => {
    const tenantFilter = buildTenantFilter(req);
    const classroom = await Classroom.findOne({ _id: classroomId, status: 'active', ...tenantFilter })
        .select('_id campus campusCode')
        .lean();
    if (!classroom) return false;

    const campusCtx = getReqCampusContext(req);
    if (campusCtx.isBranchLocked && !recordMatchesCampus(campusCtx.targetCampus, classroom.campus, classroom.campusCode)) {
        return false;
    }

    if (hasSchoolWideReadAccess(req.user) || (await isSupervisorTeacher(req.user, req))) {
        return true;
    }
    if (req.user?.role === 'teacher') {
        return canAccessClassroom(req.user, classroomId, req);
    }
    return false;
};

const readableClassroomIds = async (req, tenantFilter = {}) => {
    const user = req.user;
    if (isParent(user)) {
        const students = await Student.find({
            _id: { $in: getLinkedStudentIds(user) },
            status: { $in: ['enrolled', 'temporarily_absent'] },
            ...tenantFilter
        })
            .select('classroomId')
            .lean();
        return [...new Set(students.map((student) => String(student.classroomId)).filter(Boolean))];
    }

    const scopedClassIds = await getScopedClassroomIds(req, tenantFilter);
    const scopedIdStrings = scopedClassIds ? scopedClassIds.map(String) : null;

    if (hasSchoolWideReadAccess(user) || (await isSupervisorTeacher(user, req))) {
        return scopedIdStrings; // null nếu xem Toàn trường, hoặc mảng lớp thuộc phân hiệu hiệu lực
    }
    if (user?.role === 'teacher') {
        const teacherIds = await getTeacherClassroomIds(user, req);
        if (!scopedIdStrings) return teacherIds;
        const scopedSet = new Set(scopedIdStrings);
        return teacherIds.filter((cid) => scopedSet.has(String(cid)));
    }
    return [];
};

const ASSIGNMENT_PRIORITY = {
    homeroom: 1,
    support: 2,
    replacement: 3,
    subject: 4,
    management: 5
};

/**
 * Trả về danh sách lớp học mà người dùng hiện tại được phép ghi Sổ chăm sóc & gửi Thông báo,
 * kèm theo sĩ số học sinh thực tế, số tài khoản Phụ huynh đang hoạt động và trạng thái ghi sổ trong ngày.
 *
 * NOTE: Tối ưu bằng 3 truy vấn gom nhóm (`$in` + `.lean()`), tuyệt đối không phát sinh lỗi N+1.
 */
const listClassroomTargets = async (req, res) => {
    try {
        const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
        let dateKey = todayKey;
        if (req.query?.date !== undefined && String(req.query.date).trim() !== '') {
            const rawDate = String(req.query.date).trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !isValidWorkDate(rawDate)) {
                return res.status(422).json({ success: false, message: 'Ngày tra cứu không hợp lệ' });
            }
            dateKey = rawDate;
        }

        const tenantFilter = buildTenantFilter(req);
        const isSupervisor = await isSupervisorTeacher(req.user, req);
        const schoolWide = hasSchoolWideReadAccess(req.user) || isSupervisor;
        const allowedIds = schoolWide ? null : await getTeacherClassroomIds(req.user, req);

        if (Array.isArray(allowedIds) && allowedIds.length === 0) {
            return res.json({
                success: true,
                dateKey,
                schoolWide: false,
                data: []
            });
        }

        const baseClassFilter = {
            status: 'active',
            ...tenantFilter,
            ...(allowedIds ? { _id: { $in: allowedIds } } : {})
        };
        const targetCampus = resolveEffectiveReadCampus(req);
        const classFilter = targetCampus
            ? mergeFilterWithCampus(baseClassFilter, buildCampusMongoCondition(targetCampus))
            : baseClassFilter;

        const classrooms = await Classroom.find(classFilter)
            .select('_id name fullName ageGroup campus campusCode schoolYear maxSize homeroomTeacherId teachers statistics')
            .sort({ name: 1 })
            .lean();

        if (classrooms.length === 0) {
            return res.json({
                success: true,
                dateKey,
                schoolWide,
                data: []
            });
        }

        const classObjectIds = classrooms.map((cls) => cls._id);

        // Bước 1: Tải song song danh sách học sinh đang học, sổ chăm sóc trong ngày và tên GVCN từng lớp
        const [activeStudents, careReportsForDate, homeroomNameByClass] = await Promise.all([
            Student.find({
                classroomId: { $in: classObjectIds },
                status: { $in: ['enrolled', 'temporarily_absent'] },
                ...tenantFilter
            })
                .select('_id classroomId status')
                .lean(),
            ClassroomDailyCareReport.find({
                classroomId: { $in: classObjectIds },
                dateKey,
                ...tenantFilter
            })
                .select('_id classroomId dateKey recordedByName sentAt updatedAt studentNotes')
                .lean(),
            resolveHomeroomTeacherNamesByClass(classrooms, tenantFilter)
        ]);

        // Bước 2: Đếm số tài khoản Phụ huynh đang hoạt động theo từng lớp (gom 1 truy vấn duy nhất)
        const allStudentIds = activeStudents.map((stu) => stu._id);
        const activeParents = allStudentIds.length
            ? await User.find({
                role: 'parent',
                status: 'active',
                'parentInfo.studentIds': { $in: allStudentIds },
                ...tenantFilter
            })
                .select('_id parentInfo.studentIds')
                .lean()
            : [];

        const studentStatsByClass = new Map();
        const studentToClassMap = new Map();
        const parentIdsByClass = new Map();

        for (const cls of classrooms) {
            const cid = String(cls._id);
            studentStatsByClass.set(cid, { studentCount: 0, enrolledCount: 0, temporarilyAbsentCount: 0 });
            parentIdsByClass.set(cid, new Set());
        }

        for (const stu of activeStudents) {
            const cid = String(stu.classroomId);
            studentToClassMap.set(String(stu._id), cid);
            const bucket = studentStatsByClass.get(cid);
            if (bucket) {
                bucket.studentCount += 1;
                if (stu.status === 'temporarily_absent') {
                    bucket.temporarilyAbsentCount += 1;
                } else {
                    bucket.enrolledCount += 1;
                }
            }
        }

        for (const parent of activeParents) {
            const pid = String(parent._id);
            for (const sid of parent.parentInfo?.studentIds || []) {
                const cid = studentToClassMap.get(String(sid));
                if (cid && parentIdsByClass.has(cid)) {
                    parentIdsByClass.get(cid).add(pid);
                }
            }
        }

        const reportByClass = new Map(careReportsForDate.map((rep) => [String(rep.classroomId), rep]));
        const callerId = String(req.user?._id || '');

        const targets = classrooms.map((cls) => {
            const cid = String(cls._id);
            const stats = studentStatsByClass.get(cid) || { studentCount: 0, enrolledCount: 0, temporarilyAbsentCount: 0 };
            const activeParentCount = parentIdsByClass.get(cid)?.size || 0;
            const report = reportByClass.get(cid) || null;

            const teacherEntries = Array.isArray(cls.teachers) ? cls.teachers : [];
            const isHomeroom =
                String(cls.homeroomTeacherId || '') === callerId ||
                teacherEntries.some((t) => String(t.teacherId) === callerId && t.role === 'homeroom');
            const isSupport =
                !isHomeroom && teacherEntries.some((t) => String(t.teacherId) === callerId && t.role === 'support');
            const isSubject =
                !isHomeroom && !isSupport && teacherEntries.some((t) => String(t.teacherId) === callerId);

            const homeroomTeacherName = homeroomNameByClass.get(cid) || '';
            const homeroomDisplayLabel = homeroomTeacherName
                ? `GVCN: ${homeroomTeacherName}`
                : 'Chưa phân công GVCN';

            let assignmentRole = 'management';
            let assignmentLabel = homeroomDisplayLabel;
            if (isHomeroom) {
                assignmentRole = 'homeroom';
                assignmentLabel = homeroomTeacherName ? `GVCN: ${homeroomTeacherName}` : 'Chủ nhiệm';
            } else if (isSupport) {
                assignmentRole = 'support';
                assignmentLabel = homeroomTeacherName
                    ? `GVCN: ${homeroomTeacherName} · Phụ lớp`
                    : 'Phụ lớp / Bảo mẫu';
            } else if (isSubject) {
                assignmentRole = 'subject';
                assignmentLabel = homeroomTeacherName
                    ? `GVCN: ${homeroomTeacherName} · GV bộ môn`
                    : 'GV bộ môn';
            } else if (!schoolWide && req.user?.role === 'teacher') {
                assignmentRole = 'replacement';
                assignmentLabel = homeroomTeacherName
                    ? `GVCN: ${homeroomTeacherName} · Dạy thay`
                    : 'Dạy thay hôm nay';
            }

            return {
                _id: cls._id,
                name: cls.name,
                fullName: cls.fullName || '',
                ageGroup: cls.ageGroup || '',
                campus: cls.campus || 'Cơ sở chính',
                schoolYear: cls.schoolYear || '',
                maxSize: cls.maxSize || 25,
                studentCount: stats.studentCount,
                enrolledCount: stats.enrolledCount,
                temporarilyAbsentCount: stats.temporarilyAbsentCount,
                activeParentCount,
                homeroomTeacherName,
                assignmentRole,
                assignmentLabel,
                hasCareReportForDate: Boolean(report),
                careReportSummary: report
                    ? {
                        _id: report._id,
                        dateKey: report.dateKey,
                        recordedByName: report.recordedByName || '',
                        sentAt: report.sentAt || report.updatedAt || null,
                        privateNoteCount: Array.isArray(report.studentNotes) ? report.studentNotes.length : 0
                    }
                    : null
            };
        });

        targets.sort((a, b) => {
            const pDiff = (ASSIGNMENT_PRIORITY[a.assignmentRole] || 99) - (ASSIGNMENT_PRIORITY[b.assignmentRole] || 99);
            if (pDiff !== 0) return pDiff;
            return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
        });

        return res.json({
            success: true,
            dateKey,
            schoolWide,
            data: targets
        });
    } catch (error) {
        logUnexpectedControllerError(error);
        return res.status(500).json({ success: false, message: 'Không thể tải danh sách lớp phụ trách' });
    }
};

const listAnnouncements = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const ids = await readableClassroomIds(req, tenantFilter);
        const filter = ids ? { classroomId: { $in: ids }, ...tenantFilter } : { ...tenantFilter };
        if (req.query.classroomId !== undefined) {
            if (typeof req.query.classroomId !== 'string' || !mongoose.isValidObjectId(req.query.classroomId)) {
                return res.status(400).json({ success: false, message: 'ID lớp không hợp lệ' });
            }
            if (ids && !ids.includes(String(req.query.classroomId))) {
                return res.status(403).json({ success: false, message: 'Bạn không có quyền xem thông báo lớp này' });
            }
            filter.classroomId = req.query.classroomId;
        }
        const data = await ClassroomAnnouncement.find(filter).sort({ publishedAt: -1 }).limit(60).lean();
        return res.json({ success: true, data });
    } catch (error) {
        logUnexpectedControllerError(error);
        return res.status(500).json({ success: false, message: 'Không thể tải thông báo lớp' });
    }
};

const createAnnouncement = async (req, res) => {
    try {
        const rawIds = Array.isArray(req.body?.classroomIds) && req.body.classroomIds.length > 0
            ? req.body.classroomIds
            : req.body?.classroomId
                ? [req.body.classroomId]
                : [];

        const targetIds = [...new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean))];
        if (targetIds.length === 0) {
            return res.status(400).json({ success: false, message: 'Vui lòng chọn ít nhất một lớp học để gửi thông báo' });
        }
        if (targetIds.length > 50) {
            return res.status(422).json({ success: false, message: 'Mỗi lần chỉ được gửi tối đa 50 lớp học' });
        }
        if (targetIds.some((id) => !mongoose.isValidObjectId(id))) {
            return res.status(400).json({ success: false, message: 'ID lớp không hợp lệ' });
        }

        const title = String(req.body?.title || '').trim();
        const content = String(req.body?.content || '').trim();
        if (!title || title.length > 160 || !content || content.length > 2000) {
            return res.status(422).json({
                success: false,
                message: 'Vui lòng nhập tiêu đề (tối đa 160 ký tự) và nội dung thông báo (tối đa 2000 ký tự)'
            });
        }

        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId;

        // Kiểm tra quyền truy cập hàng loạt các lớp đã chọn (1 lần truy vấn, tránh N+1)
        const allowedIds = await readableClassroomIds(req, tenantFilter);
        if (Array.isArray(allowedIds)) {
            const allowedSet = new Set(allowedIds.map(String));
            if (targetIds.some((cid) => !allowedSet.has(cid))) {
                return res.status(403).json({
                    success: false,
                    message: 'Bạn không có quyền gửi thông báo cho một hoặc nhiều lớp đã chọn'
                });
            }
        }

        const classrooms = await Classroom.find({
            _id: { $in: targetIds },
            status: 'active',
            ...tenantFilter
        })
            .select('_id name')
            .lean();

        if (classrooms.length !== targetIds.length) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy lớp đang hoạt động' });
        }

        // Giữ nguyên thứ tự lớp người dùng chọn
        const classById = new Map(classrooms.map((c) => [String(c._id), c]));
        const orderedClassrooms = targetIds.map((id) => classById.get(id)).filter(Boolean);
        const actorName = req.user.profile?.fullName || req.user.username;

        // Bước 1: Tạo bản ghi thông báo bảng tin cho từng lớp
        const announcementDocs = orderedClassrooms.map((cls) => ({
            ...(tenantId ? { tenantId } : {}),
            classroomId: cls._id,
            className: cls.name,
            title,
            content,
            createdBy: req.user._id,
            createdByName: actorName
        }));
        const createdAnnouncements = await ClassroomAnnouncement.insertMany(announcementDocs);

        // Bước 2: Tra cứu học sinh & tài khoản phụ huynh đang hoạt động của các lớp được chọn (tránh N+1)
        const activeStudents = await Student.find({
            classroomId: { $in: orderedClassrooms.map((c) => c._id) },
            status: { $in: ['enrolled', 'temporarily_absent'] },
            ...tenantFilter
        })
            .select('_id classroomId')
            .lean();

        const studentIdsByClass = new Map();
        for (const cls of orderedClassrooms) {
            studentIdsByClass.set(String(cls._id), []);
        }
        for (const stu of activeStudents) {
            const key = String(stu.classroomId);
            if (studentIdsByClass.has(key)) {
                studentIdsByClass.get(key).push(stu._id);
            }
        }

        const emptyClassNames = orderedClassrooms
            .filter((cls) => (studentIdsByClass.get(String(cls._id)) || []).length === 0)
            .map((cls) => cls.name);

        const allStudentIds = activeStudents.map((s) => s._id);
        const activeParents = allStudentIds.length
            ? await User.find({
                role: 'parent',
                status: 'active',
                'parentInfo.studentIds': { $in: allStudentIds },
                ...tenantFilter
            })
                .select('_id parentInfo.studentIds')
                .lean()
            : [];

        // Gửi thông báo theo từng lớp để phụ huynh nhận rõ tiêu đề lớp của bé
        const announcementByClassId = new Map(
            createdAnnouncements.map((item) => [String(item.classroomId), item])
        );
        const notificationsToInsert = [];
        const uniqueNotifiedParentIds = new Set();

        for (const cls of orderedClassrooms) {
            const clsKey = String(cls._id);
            const clsStudentSet = new Set((studentIdsByClass.get(clsKey) || []).map(String));
            if (clsStudentSet.size === 0) continue;

            const annDoc = announcementByClassId.get(clsKey);
            for (const parent of activeParents) {
                const linkedIds = (parent.parentInfo?.studentIds || []).map(String);
                if (linkedIds.some((sid) => clsStudentSet.has(sid))) {
                    uniqueNotifiedParentIds.add(String(parent._id));
                    notificationsToInsert.push({
                        ...(tenantId ? { tenantId } : {}),
                        recipientId: parent._id,
                        title: `${cls.name}: ${title}`,
                        message: content,
                        type: 'info',
                        link: '/parent-portal',
                        createdBy: req.user._id,
                        metadata: { classroomId: cls._id, announcementId: annDoc?._id }
                    });
                }
            }
        }

        if (notificationsToInsert.length > 0) {
            await Notification.insertMany(notificationsToInsert);
        }

        const classLabel =
            orderedClassrooms.length === 1
                ? `lớp ${orderedClassrooms[0].name}`
                : `${orderedClassrooms.length} lớp (${orderedClassrooms.map((c) => c.name).join(', ')})`;

        let message = `Đã gửi thông báo cho ${classLabel} — ${uniqueNotifiedParentIds.size} tài khoản Phụ huynh đã nhận tin`;
        if (allStudentIds.length === 0) {
            message = `Đã đăng bảng tin cho ${classLabel}, tuy nhiên lớp hiện chưa có học sinh đang theo học nên chưa có Phụ huynh nhận thông báo đẩy`;
        } else if (uniqueNotifiedParentIds.size === 0) {
            message = `Đã đăng bảng tin cho ${classLabel} (${allStudentIds.length} học sinh), hiện chưa có tài khoản Phụ huynh kích hoạt nhận thông báo đẩy`;
        }

        return res.status(201).json({
            success: true,
            message,
            data: createdAnnouncements[0],
            items: createdAnnouncements,
            meta: {
                classroomCount: orderedClassrooms.length,
                classNames: orderedClassrooms.map((c) => c.name),
                totalStudents: allStudentIds.length,
                notifiedParentCount: uniqueNotifiedParentIds.size,
                emptyClassNames
            }
        });
    } catch (error) {
        logUnexpectedControllerError(error);
        return res.status(500).json({ success: false, message: 'Không thể gửi thông báo lớp' });
    }
};

const listClassCareReports = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const ids = await readableClassroomIds(req, tenantFilter);
        const filter = ids ? { classroomId: { $in: ids }, ...tenantFilter } : { ...tenantFilter };
        if (req.query.classroomId !== undefined) {
            if (typeof req.query.classroomId !== 'string' || !mongoose.isValidObjectId(req.query.classroomId)) {
                return res.status(400).json({ success: false, message: 'ID lớp không hợp lệ' });
            }
            if (ids && !ids.includes(String(req.query.classroomId))) {
                return res.status(403).json({ success: false, message: 'Bạn không có quyền xem sổ chăm sóc lớp này' });
            }
            filter.classroomId = req.query.classroomId;
        }
        if (req.query.dateKey !== undefined && String(req.query.dateKey).trim() !== '') {
            const rawDateKey = String(req.query.dateKey).trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDateKey) || !isValidWorkDate(rawDateKey)) {
                return res.status(422).json({ success: false, message: 'Ngày tra cứu không hợp lệ' });
            }
            filter.dateKey = rawDateKey;
        }
        const reports = await ClassroomDailyCareReport.find(filter).sort({ reportDate: -1 }).limit(60).lean();
        if (isParent(req.user)) {
            const linkedIds = new Set(getLinkedStudentIds(req.user));
            reports.forEach((report) => {
                report.studentNotes = (report.studentNotes || []).filter((note) => linkedIds.has(String(note.studentId)));
            });
        }
        return res.json({ success: true, data: reports });
    } catch (error) {
        logUnexpectedControllerError(error);
        return res.status(500).json({ success: false, message: 'Không thể tải sổ chăm sóc lớp' });
    }
};

const saveClassCareReport = async (req, res) => {
    try {
        const { classroomId } = req.body || {};
        if (!mongoose.isValidObjectId(classroomId)) {
            return res.status(400).json({ success: false, message: 'ID lớp không hợp lệ' });
        }
        const allowed = await hasClassroomBroadcastAccess(req, classroomId);
        if (!allowed) {
            return res.status(403).json({ success: false, message: 'Bạn không được ghi sổ cho lớp khác' });
        }

        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId;
        const classroom = await Classroom.findOne({ _id: classroomId, status: 'active', ...tenantFilter }).select('name');
        if (!classroom) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy lớp đang hoạt động' });
        }

        const todayKey = getWorkDate(new Date(), DEFAULT_SCHOOL_TIMEZONE);
        let dateKey = todayKey;
        if (req.body?.reportDate) {
            const rawDateStr = String(req.body.reportDate).trim();
            if (/^\d{4}-\d{2}-\d{2}$/.test(rawDateStr)) {
                if (!isValidWorkDate(rawDateStr)) {
                    return res.status(422).json({ success: false, message: 'Ngày ghi nhận không hợp lệ' });
                }
                dateKey = rawDateStr;
            } else {
                const parsed = new Date(rawDateStr);
                if (Number.isNaN(parsed.getTime())) {
                    return res.status(422).json({ success: false, message: 'Ngày ghi nhận không hợp lệ' });
                }
                dateKey = getWorkDate(parsed, DEFAULT_SCHOOL_TIMEZONE);
            }
        }
        if (dateKey > todayKey) {
            return res.status(422).json({ success: false, message: 'Không thể ghi sổ cho ngày tương lai' });
        }
        const reportDate = new Date(`${dateKey}T00:00:00.000Z`);

        const common = Object.fromEntries(
            ['activities', 'meals', 'sleep', 'health'].map((field) => [
                field,
                String(req.body?.[field] || '').trim().slice(0, 1000)
            ])
        );
        const rawNotes = Array.isArray(req.body?.studentNotes) ? req.body.studentNotes : [];
        const noteIds = rawNotes.map((item) => String(item?.studentId || '')).filter(Boolean);
        if (new Set(noteIds).size !== noteIds.length || noteIds.some((id) => !mongoose.isValidObjectId(id))) {
            return res.status(422).json({
                success: false,
                message: 'Danh sách học sinh cần lưu ý không hợp lệ hoặc bị trùng'
            });
        }
        const students = noteIds.length
            ? await Student.find({
                _id: { $in: noteIds },
                classroomId,
                status: { $in: ['enrolled', 'temporarily_absent'] },
                ...tenantFilter
            })
                .select('fullName')
                .lean()
            : [];
        if (students.length !== noteIds.length) {
            return res.status(422).json({ success: false, message: 'Chỉ được gắn học sinh đang thuộc lớp này' });
        }
        const byId = new Map(students.map((student) => [String(student._id), student]));
        const studentNotes = rawNotes
            .map((item) => ({
                studentId: item.studentId,
                studentName: byId.get(String(item.studentId)).fullName,
                note: String(item.note || '').trim().slice(0, 1000)
            }))
            .filter((item) => item.note);

        if (!Object.values(common).some(Boolean) && !studentNotes.length) {
            return res.status(422).json({
                success: false,
                message: 'Vui lòng nhập nhận xét chung hoặc ít nhất một lưu ý riêng'
            });
        }

        const setPayload = {
            classroomId,
            className: classroom.name,
            reportDate,
            dateKey,
            ...common,
            studentNotes,
            recordedBy: req.user._id,
            recordedByName: req.user.profile?.fullName || req.user.username,
            sentAt: new Date()
        };

        // NOTE: Không gán tenantId vào $set khi đã có $setOnInsert.tenantId để tránh lỗi MongoDB Code 40 (ConflictingUpdateOperators)
        const report = await ClassroomDailyCareReport.findOneAndUpdate(
            { classroomId, dateKey, ...tenantFilter },
            {
                $set: setPayload,
                $setOnInsert: tenantId ? { tenantId } : { tenantId: null }
            },
            { upsert: true, returnDocument: 'after', runValidators: true }
        );

        const classStudentIds = await Student.distinct('_id', {
            classroomId,
            status: { $in: ['enrolled', 'temporarily_absent'] },
            ...tenantFilter
        });
        const parents = classStudentIds.length
            ? await User.find({
                role: 'parent',
                status: 'active',
                'parentInfo.studentIds': { $in: classStudentIds },
                ...tenantFilter
            })
                .select('_id parentInfo.studentIds')
                .lean()
            : [];

        const noteByStudent = new Map(studentNotes.map((note) => [String(note.studentId), note]));
        const vnDateLabel = dateKey.split('-').reverse().join('/');

        if (parents.length) {
            await Notification.insertMany(
                parents.map((parent) => {
                    const privateNotes = (parent.parentInfo?.studentIds || [])
                        .map(String)
                        .map((id) => noteByStudent.get(id))
                        .filter(Boolean);
                    const privateNote = privateNotes[0];
                    return {
                        ...(tenantId ? { tenantId } : {}),
                        recipientId: parent._id,
                        title: privateNotes.length
                            ? `Lưu ý riêng về ${privateNotes.map((note) => note.studentName).join(', ')}`
                            : `Sổ chăm sóc lớp ${classroom.name}`,
                        message: privateNotes.length
                            ? privateNotes.map((note) => `${note.studentName}: ${note.note}`).join(' · ')
                            : `Giáo viên đã cập nhật tình hình chung của lớp ngày ${vnDateLabel}.`,
                        type: privateNote ? 'warning' : 'info',
                        link: '/parent-portal',
                        createdBy: req.user._id,
                        metadata: { classroomId, careReportId: report._id, studentId: privateNote?.studentId || null }
                    };
                })
            );
        }

        let message = `Đã lưu sổ lớp ${classroom.name} (${vnDateLabel}) và gửi thông báo tới ${parents.length} Phụ huynh`;
        if (classStudentIds.length === 0) {
            message = `Đã lưu sổ lớp ${classroom.name} (${vnDateLabel}), tuy nhiên lớp hiện chưa có học sinh đang theo học nên chưa có Phụ huynh nhận tin`;
        } else if (parents.length === 0) {
            message = `Đã lưu sổ lớp ${classroom.name} (${vnDateLabel} · ${classStudentIds.length} học sinh), hiện chưa có tài khoản Phụ huynh kích hoạt nhận thông báo đẩy`;
        }

        return res.json({
            success: true,
            message,
            data: report,
            meta: {
                studentCount: classStudentIds.length,
                notifiedParentCount: parents.length,
                privateNoteCount: studentNotes.length
            }
        });
    } catch (error) {
        logUnexpectedControllerError(error);
        return res.status(error.code === 11000 ? 409 : 500).json({
            success: false,
            message:
                error.code === 11000
                    ? 'Sổ chăm sóc ngày này vừa được cập nhật, vui lòng tải lại'
                    : 'Không thể lưu sổ chăm sóc lớp'
        });
    }
};

module.exports = {
    listClassroomTargets,
    listAnnouncements,
    createAnnouncement,
    listClassCareReports,
    saveClassCareReport
};
