const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
/**
 * @fileoverview Bộ điều khiển Tin nhắn trực tiếp Phụ huynh – Giáo viên (`chatController.js`).
 *
 * Quy tắc nghiệp vụ & phân quyền:
 * 1. Cho phép cả Giáo viên Chủ nhiệm (`homeroomTeacherId`), Giáo viên Phụ lớp / Bảo mẫu (`teachers.teacherId`)
 *    và Giáo viên Dạy thay hợp lệ trong ngày (`StaffReplacement` + `LeaveRequest` đã duyệt) trao đổi trực tiếp
 *    với Phụ huynh của học sinh đang theo học trong lớp.
 * 2. Phụ huynh nhìn thấy đầy đủ các Giáo viên phụ trách lớp của con mình (kèm nhãn vai trò rõ ràng).
 * 3. Mọi truy vấn đọc/ghi đều cô lập nghiêm ngặt theo `tenantId` và dùng kiểm tra quyền theo lô `O(1)`
 *    (`resolveAuthorizedTeacherMapByClassrooms`), triệt tiêu hoàn toàn lỗi truy vấn lặp `N+1`.
 */

const mongoose = require('mongoose');
const Classroom = require('../models/zone3_school/Classroom');
const Student = require('../models/zone3_school/Student');
const Employee = require('../models/zone2_hr/Employee');
const StaffReplacement = require('../models/zone2_hr/StaffReplacement');
const LeaveRequest = require('../models/zone2_hr/LeaveRequest');
const User = require('../models/zone1_system/User');
const Conversation = require('../models/zone1_system/Conversation');
const ChatMessage = require('../models/zone1_system/ChatMessage');
const { getLinkedStudentIds } = require('../services/studentAccessService');
const { getTeacherClassroomIds } = require('../services/schoolDataAccessService');
const { leaveOn } = require('../services/staffingService');
const { getWorkDate } = require('../utils/dateHelpers');
const { buildTenantFilter } = require('../services/tenantFilterService');

const eligibleStatuses = ['enrolled', 'temporarily_absent'];

const PARENT_RELATION_LABELS = {
    father: 'Bố',
    mother: 'Mẹ',
    guardian: 'Người giám hộ'
};
const { getEffectiveStudentAllergies } = require('../utils/healthDeclarationNormalizer');

const ALLERGEN_LABELS = {
    gluten: 'Gluten / lúa mì',
    crustacean: 'Tôm, cua (giáp xác)',
    fish: 'Cá',
    egg: 'Trứng',
    milk: 'Sữa',
    peanut: 'Đậu phộng / lạc',
    soy: 'Đậu nành',
    sesame: 'Mè / vừng',
    tree_nut: 'Hạt cây',
    mollusc: 'Nghêu, sò, mực'
};

const pageOf = (query) => ({
    page: Math.max(1, Math.min(100000, Number.parseInt(query.page, 10) || 1)),
    limit: Math.max(1, Math.min(100, Number.parseInt(query.limit, 10) || 30))
});

const fail = (res, error, fallback) => {
    logUnexpectedControllerError('Chat request failed:', error);
    return res.status(500).json({ message: fallback });
};

const formatAllergyLabels = (allergies = []) => {
    const cleanList = getEffectiveStudentAllergies({ allergies });
    if (!cleanList.length) return [];
    return cleanList
        .map((item) => {
            const raw = String(item?.allergen || '').trim();
            const note = String(item?.note || '').trim();
            const base = ALLERGEN_LABELS[raw.toLowerCase()] || raw;
            if (base && note && base !== 'Khác') return `${base} (${note})`;
            if (base === 'Khác' && note) return note;
            return base || note;
        })
        .filter(Boolean);
};

const resolveParentRelationForStudent = (parentUser, studentDoc) => {
    if (!parentUser || !studentDoc || !Array.isArray(studentDoc.parents)) {
        return { relationLabel: 'Phụ huynh', phone: parentUser?.profile?.phone || '' };
    }
    const pId = String(parentUser._id || '');
    const uname = String(parentUser.username || '').trim().toLowerCase();
    const matched = studentDoc.parents.find((p) => {
        if (p.userId && String(p.userId) === pId) return true;
        if (uname && p.phone && String(p.phone).trim() === uname) return true;
        if (uname && p.email && String(p.email).trim().toLowerCase() === uname) return true;
        return false;
    });
    const relationLabel = matched?.relationship
        ? (PARENT_RELATION_LABELS[matched.relationship] || 'Phụ huynh')
        : 'Phụ huynh';
    const phone = parentUser.profile?.phone || matched?.phone || '';
    return { relationLabel, phone };
};

const resolveTeacherRoleInClassroom = (teacherIdStr, classroomDoc, isSubstitute = false) => {
    if (!classroomDoc) return 'Giáo viên lớp';
    if (classroomDoc.homeroomTeacherId && String(classroomDoc.homeroomTeacherId) === teacherIdStr) {
        return 'GV Chủ nhiệm';
    }
    const embedded = (classroomDoc.teachers || []).find(
        (t) => t?.teacherId && String(t.teacherId) === teacherIdStr
    );
    if (embedded) {
        if (embedded.role === 'homeroom') return 'GV Chủ nhiệm';
        if (embedded.role === 'subject') return 'GV Chuyên biệt';
        return 'GV Phụ lớp / Bảo mẫu';
    }
    if (isSubstitute) return 'GV Dạy thay hôm nay';
    return 'Giáo viên lớp';
};

/**
 * Xây dựng bản đồ `classroomId -> Map<teacherUserId, roleLabel>` cho toàn bộ danh sách lớp đang hoạt động,
 * bao gồm GV Chủ nhiệm, GV Phụ lớp / Bảo mẫu (`teachers.teacherId`) và GV Dạy thay trong ngày (`StaffReplacement`).
 */
const resolveAuthorizedTeacherMapByClassrooms = async (classrooms, tenantFilter = {}) => {
    const result = new Map();
    if (!Array.isArray(classrooms) || !classrooms.length) return result;

    const classroomById = new Map();
    for (const cls of classrooms) {
        const cid = String(cls._id);
        classroomById.set(cid, cls);
        const teacherRoles = new Map();
        if (cls.homeroomTeacherId) {
            teacherRoles.set(String(cls.homeroomTeacherId), 'GV Chủ nhiệm');
        }
        for (const t of cls.teachers || []) {
            if (!t?.teacherId) continue;
            const tid = String(t.teacherId);
            if (!teacherRoles.has(tid)) {
                teacherRoles.set(tid, resolveTeacherRoleInClassroom(tid, cls, false));
            }
        }
        result.set(cid, teacherRoles);
    }

    // Kiểm tra thêm Giáo viên dạy thay hợp lệ trong ngày hôm nay (nếu có)
    const todayDate = getWorkDate();
    const classroomIds = classrooms.map((c) => c._id);
    const replacements = await StaffReplacement.find({
        kind: 'classroom',
        classroomId: { $in: classroomIds },
        date: todayDate,
        status: 'active',
        ...tenantFilter
    })
        .select('classroomId absentEmployeeId replacementEmployeeId')
        .lean();

    if (replacements.length > 0) {
        const empIds = [
            ...new Set(
                replacements
                    .flatMap((r) => [r.absentEmployeeId, r.replacementEmployeeId])
                    .filter(Boolean)
                    .map(String)
            )
        ];
        const [employees, leaves] = await Promise.all([
            Employee.find({ _id: { $in: empIds }, ...tenantFilter })
                .select('_id userId status')
                .populate({ path: 'userId', match: tenantFilter, select: '_id status' })
                .lean(),
            LeaveRequest.find({
                employeeId: { $in: replacements.map((r) => r.absentEmployeeId) },
                status: 'approved',
                ...tenantFilter
            })
                .select('employeeId startDate endDate workDates status')
                .lean()
        ]);
        const empById = new Map(employees.map((e) => [String(e._id), e]));

        for (const rep of replacements) {
            const cid = String(rep.classroomId || '');
            const cls = classroomById.get(cid);
            if (!cls) continue;
            const absentEmp = empById.get(String(rep.absentEmployeeId));
            const repEmp = empById.get(String(rep.replacementEmployeeId));
            const repUserId = repEmp?.userId?._id || repEmp?.userId || null;
            if (!absentEmp || !repUserId || repEmp.status !== 'active') continue;

            const absentUserId = absentEmp.userId?._id || absentEmp.userId || null;
            const absentUserStatus = typeof absentEmp.userId === 'object' ? absentEmp.userId?.status : 'active';
            const absentCandidateStrs = [absentUserId, absentEmp._id].filter(Boolean).map(String);
            const isAbsentAssignedToClass =
                (cls.homeroomTeacherId && absentCandidateStrs.includes(String(cls.homeroomTeacherId))) ||
                (cls.teachers || []).some((t) => t?.teacherId && absentCandidateStrs.includes(String(t.teacherId)));
            if (!isAbsentAssignedToClass) continue;

            const hasApprovedLeaveToday =
                leaves.some((lv) => String(lv.employeeId) === String(rep.absentEmployeeId) && leaveOn(lv, todayDate)) ||
                absentEmp.status === 'on_leave' ||
                (absentUserId && absentUserStatus !== 'active');
            if (hasApprovedLeaveToday) {
                const roleMap = result.get(cid);
                const repUserIdStr = String(repUserId);
                if (roleMap && !roleMap.has(repUserIdStr)) {
                    roleMap.set(repUserIdStr, 'GV Dạy thay hôm nay');
                }
            }
        }
    }

    return result;
};

const contact = (user, student, extra = {}) => ({
    userId: user._id,
    fullName: user.profile?.fullName || user.username,
    phone: extra.phone || user.profile?.phone || '',
    roleBadge: extra.roleBadge || '',
    studentId: student._id,
    studentName: student.fullName,
    studentCode: student.studentCode || '',
    classroomId: student.classroomId ? String(student.classroomId) : '',
    className: student.className || extra.className || '',
    allergies: formatAllergyLabels(student.allergies)
});

const unreadCountsFor = async (conversations, userId, tenantFilter = {}) => {
    if (!conversations.length) return new Map();
    const match = {
        conversationId: { $in: conversations.map((item) => item._id) },
        senderId: { $ne: userId },
        readAt: null,
        deletedAt: null,
        ...tenantFilter
    };
    const counts = await ChatMessage.aggregate([
        { $match: match },
        { $group: { _id: '$conversationId', count: { $sum: 1 }, latestAt: { $max: '$createdAt' } } }
    ]);
    return new Map(counts.map((item) => [String(item._id), item]));
};

const conversationView = (item, role, unreadCount = 0, teacherRoleLabel = '', lastMessageByMe = false) => {
    const rawStudent = item.studentId || {};
    const rawOther = role === 'parent' ? item.teacherId : item.parentId;
    const parentMeta =
        role !== 'parent' && rawOther && rawStudent
            ? resolveParentRelationForStudent(rawOther, rawStudent)
            : null;

    const enrichedOther = rawOther
        ? {
            _id: rawOther._id,
            username: rawOther.username,
            profile: {
                fullName: rawOther.profile?.fullName || rawOther.username || 'Người dùng',
                phone: parentMeta ? parentMeta.phone : (rawOther.profile?.phone || '')
            },
            relationLabel: role === 'parent'
                ? (teacherRoleLabel || 'Giáo viên lớp')
                : (parentMeta?.relationLabel || 'Phụ huynh')
        }
        : null;

    const enrichedStudent = rawStudent
        ? {
            _id: rawStudent._id,
            fullName: rawStudent.fullName,
            studentCode: rawStudent.studentCode || '',
            classroomId: rawStudent.classroomId || null,
            className: rawStudent.className || '',
            allergies: formatAllergyLabels(rawStudent.allergies)
        }
        : null;

    return {
        _id: item._id,
        otherUser: enrichedOther,
        student: enrichedStudent,
        lastMessageText: item.lastMessageText,
        lastMessageAt: item.lastMessageAt,
        lastMessageByMe: Boolean(lastMessageByMe),
        unreadCount,
        archived: (item.archivedBy || []).some(
            (id) =>
                String(id) ===
                String(role === 'parent' ? item.parentId?._id || item.parentId : item.teacherId?._id || item.teacherId)
        )
    };
};

const messageView = (message, viewerId = null) => {
    const raw = typeof message.toObject === 'function' ? message.toObject() : message;
    const rawSender = raw.senderId?._id || raw.senderId;
    const isMine = viewerId ? String(rawSender) === String(viewerId) : undefined;
    return {
        ...raw,
        ...(isMine !== undefined ? { isMine } : {}),
        body: raw.deletedAt ? '' : raw.body,
        deleted: Boolean(raw.deletedAt),
        edited: Boolean(raw.editedAt)
    };
};

const refreshConversationPreview = async (conversationId, tenantFilter = {}) => {
    const latest = await ChatMessage.findOne({ conversationId, deletedAt: null, ...tenantFilter })
        .sort({ _id: -1 })
        .select('body createdAt')
        .lean();
    await Conversation.updateOne(
        { _id: conversationId, ...tenantFilter },
        { $set: { lastMessageText: latest?.body || '', lastMessageAt: latest?.createdAt || null } }
    );
};

// Kiểm tra trực tiếp quan hệ Phụ huynh - Học sinh - Giáo viên phụ trách lớp trên mỗi thao tác đọc/ghi.
const canChat = async (parentId, teacherId, studentId, tenantFilter = {}) => {
    const [parent, teacher, student] = await Promise.all([
        User.findOne({ _id: parentId, role: 'parent', status: 'active', ...tenantFilter }).select('parentInfo.studentIds').lean(),
        User.findOne({ _id: teacherId, role: 'teacher', status: 'active', ...tenantFilter }).select('_id').lean(),
        Student.findOne({ _id: studentId, status: { $in: eligibleStatuses }, ...tenantFilter }).select('classroomId').lean()
    ]);
    if (!parent || !teacher || !student || !student.classroomId) return false;
    if (!getLinkedStudentIds(parent).includes(String(student._id))) return false;

    const classroom = await Classroom.findOne({
        _id: student.classroomId,
        status: 'active',
        ...tenantFilter
    })
        .select('_id name homeroomTeacherId teachers')
        .lean();
    if (!classroom) return false;

    const authMap = await resolveAuthorizedTeacherMapByClassrooms([classroom], tenantFilter);
    return Boolean(authMap.get(String(classroom._id))?.has(String(teacher._id)));
};

/**
 * Kiểm tra quyền trò chuyện hàng loạt theo lô (O(1) truy vấn thay vì 4 * N truy vấn lặp),
 * trả về danh sách hội thoại hợp lệ kèm nhãn vai trò giáo viên (`_teacherRoleLabel`).
 */
const filterAccessibleConversationsBatch = async (items, tenantFilter = {}) => {
    if (!Array.isArray(items) || items.length === 0) return [];
    const parentIds = [...new Set(items.map((x) => String(x.parentId?._id || x.parentId || '')).filter(Boolean))];
    const teacherIds = [...new Set(items.map((x) => String(x.teacherId?._id || x.teacherId || '')).filter(Boolean))];
    const studentIds = [...new Set(items.map((x) => String(x.studentId?._id || x.studentId || '')).filter(Boolean))];
    if (!parentIds.length || !teacherIds.length || !studentIds.length) return [];

    const [parents, teachers, students] = await Promise.all([
        User.find({ _id: { $in: parentIds }, role: 'parent', status: 'active', ...tenantFilter }).select('_id parentInfo.studentIds').lean(),
        User.find({ _id: { $in: teacherIds }, role: 'teacher', status: 'active', ...tenantFilter }).select('_id').lean(),
        Student.find({ _id: { $in: studentIds }, status: { $in: eligibleStatuses }, ...tenantFilter }).select('_id classroomId').lean()
    ]);

    const parentMap = new Map(parents.map((p) => [String(p._id), new Set(getLinkedStudentIds(p))]));
    const activeTeacherSet = new Set(teachers.map((t) => String(t._id)));
    const studentMap = new Map(students.map((s) => [String(s._id), String(s.classroomId || '')]));

    const classroomIds = [...new Set([...studentMap.values()].filter(Boolean))];
    if (!classroomIds.length) return [];

    const activeClassrooms = await Classroom.find({
        _id: { $in: classroomIds },
        status: 'active',
        ...tenantFilter
    })
        .select('_id name homeroomTeacherId teachers')
        .lean();
    const classTeacherAuthMap = await resolveAuthorizedTeacherMapByClassrooms(activeClassrooms, tenantFilter);

    const accessible = [];
    for (const item of items) {
        const pId = String(item.parentId?._id || item.parentId || '');
        const tId = String(item.teacherId?._id || item.teacherId || '');
        const sId = String(item.studentId?._id || item.studentId || '');
        if (!pId || !tId || !sId) continue;
        if (!activeTeacherSet.has(tId)) continue;
        const linkedSet = parentMap.get(pId);
        if (!linkedSet || !linkedSet.has(sId)) continue;
        const cId = studentMap.get(sId);
        const teacherRoleMap = cId ? classTeacherAuthMap.get(cId) : null;
        if (teacherRoleMap && teacherRoleMap.has(tId)) {
            accessible.push({
                ...item,
                _teacherRoleLabel: teacherRoleMap.get(tId) || 'Giáo viên lớp'
            });
        }
    }
    return accessible;
};

const getAccessibleConversation = async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        res.status(400).json({ message: 'ID cuộc trò chuyện không hợp lệ' });
        return null;
    }
    const tenantFilter = buildTenantFilter(req);
    const conversation = await Conversation.findOne({ _id: req.params.id, ...tenantFilter });
    const participantId = req.user.role === 'parent' ? conversation?.parentId : conversation?.teacherId;
    if (
        !conversation ||
        String(participantId) !== String(req.user._id) ||
        !(await canChat(conversation.parentId, conversation.teacherId, conversation.studentId, tenantFilter))
    ) {
        res.status(404).json({ message: 'Không tìm thấy cuộc trò chuyện được phép truy cập' });
        return null;
    }
    return conversation;
};

const listContacts = async (req, res) => {
    try {
        const { page, limit } = pageOf(req.query);
        const classroomFilterId = String(req.query.classroomId || '').trim();
        const tenantFilter = buildTenantFilter(req);
        let contacts = [];
        let classroomMetaList = [];
        let totalStudentsInScope = 0;
        let unlinkedStudentsCount = 0;
        const missingTeacherClassrooms = [];

        if (req.user.role === 'parent') {
            const students = await Student.find({
                _id: { $in: getLinkedStudentIds(req.user) },
                status: { $in: eligibleStatuses },
                ...tenantFilter
            })
                .select('_id fullName studentCode classroomId className allergies')
                .lean();
            totalStudentsInScope = students.length;

            const classrooms = await Classroom.find({
                _id: { $in: students.map((s) => s.classroomId).filter(Boolean) },
                status: 'active',
                ...tenantFilter
            })
                .select('_id name homeroomTeacherId teachers')
                .lean();
            classroomMetaList = classrooms.map((c) => ({ _id: String(c._id), name: c.name }));
            const classroomNameById = new Map(classrooms.map((c) => [String(c._id), c.name]));

            const authMapByClass = await resolveAuthorizedTeacherMapByClassrooms(classrooms, tenantFilter);
            const allTeacherIds = [
                ...new Set(
                    [...authMapByClass.values()].flatMap((roleMap) => [...roleMap.keys()])
                )
            ];
            const teachers = allTeacherIds.length
                ? await User.find({
                    _id: { $in: allTeacherIds },
                    role: 'teacher',
                    status: 'active',
                    ...tenantFilter
                })
                    .select('_id username profile.fullName profile.phone')
                    .lean()
                : [];
            const teacherById = new Map(teachers.map((t) => [String(t._id), t]));

            for (const student of students) {
                const cid = String(student.classroomId || '');
                const roleMap = authMapByClass.get(cid);
                if (!roleMap || roleMap.size === 0) {
                    unlinkedStudentsCount += 1;
                    missingTeacherClassrooms.push({
                        classroomId: cid,
                        className: student.className || classroomNameById.get(cid) || 'Lớp của con',
                        studentName: student.fullName,
                        guidance: 'Lớp đang trong quá trình điều chuyển/bổ sung giáo viên. Ban Giám hiệu & Tổng phụ trách chuyên môn đang trực tiếp theo dõi lớp.'
                    });
                    continue;
                }
                let matchedAny = false;
                for (const [tid, roleBadge] of roleMap.entries()) {
                    const teacher = teacherById.get(tid);
                    if (!teacher) continue;
                    matchedAny = true;
                    contacts.push(
                        contact(teacher, student, {
                            roleBadge,
                            className: student.className || classroomNameById.get(cid) || ''
                        })
                    );
                }
                if (!matchedAny) {
                    unlinkedStudentsCount += 1;
                    missingTeacherClassrooms.push({
                        classroomId: cid,
                        className: student.className || classroomNameById.get(cid) || 'Lớp của con',
                        studentName: student.fullName,
                        guidance: 'Giáo viên lớp đang tạm nghỉ công tác. Ban Giám hiệu & Tổng phụ trách chuyên môn đang trực tiếp theo dõi lớp.'
                    });
                }
            }
        } else {
            // Giáo viên Chủ nhiệm + Giáo viên Phụ lớp / Bảo mẫu + Giáo viên Dạy thay hôm nay
            const accessibleClassroomIds = await getTeacherClassroomIds(req.user, req);
            const classrooms = accessibleClassroomIds.length
                ? await Classroom.find({
                    _id: { $in: accessibleClassroomIds },
                    status: 'active',
                    ...tenantFilter
                })
                    .select('_id name')
                    .sort({ name: 1 })
                    .lean()
                : [];
            classroomMetaList = classrooms.map((c) => ({ _id: String(c._id), name: c.name }));
            const classroomNameById = new Map(classrooms.map((c) => [String(c._id), c.name]));

            const students = classrooms.length
                ? await Student.find({
                    classroomId: { $in: classrooms.map((c) => c._id) },
                    status: { $in: eligibleStatuses },
                    ...tenantFilter
                })
                    .select('_id fullName studentCode classroomId className parents allergies')
                    .lean()
                : [];
            totalStudentsInScope = students.length;

            const studentById = new Map(students.map((s) => [String(s._id), s]));
            const parents = students.length
                ? await User.find({
                    role: 'parent',
                    status: 'active',
                    'parentInfo.studentIds': { $in: students.map((s) => s._id) },
                    ...tenantFilter
                })
                    .select('_id username profile.fullName profile.phone parentInfo.studentIds')
                    .lean()
                : [];

            const studentsWithActiveParent = new Set();
            contacts = parents.flatMap((parent) =>
                getLinkedStudentIds(parent)
                    .map((id) => studentById.get(id))
                    .filter(Boolean)
                    .map((student) => {
                        studentsWithActiveParent.add(String(student._id));
                        const { relationLabel, phone } = resolveParentRelationForStudent(parent, student);
                        return contact(parent, student, {
                            roleBadge: relationLabel,
                            phone,
                            className: student.className || classroomNameById.get(String(student.classroomId)) || ''
                        });
                    })
            );
            unlinkedStudentsCount = Math.max(0, students.length - studentsWithActiveParent.size);
        }

        if (classroomFilterId && classroomFilterId !== 'ALL') {
            contacts = contacts.filter((item) => item.classroomId === classroomFilterId);
        }

        const search = String(req.query.search || '').trim().toLocaleLowerCase('vi').slice(0, 80);
        if (search) {
            contacts = contacts.filter(
                (item) =>
                    item.fullName.toLocaleLowerCase('vi').includes(search) ||
                    item.studentName.toLocaleLowerCase('vi').includes(search) ||
                    item.className.toLocaleLowerCase('vi').includes(search) ||
                    (item.studentCode || '').toLocaleLowerCase('vi').includes(search) ||
                    (item.phone || '').toLocaleLowerCase('vi').includes(search)
            );
        }

        contacts.sort(
            (a, b) =>
                a.className.localeCompare(b.className, 'vi') ||
                a.studentName.localeCompare(b.studentName, 'vi') ||
                a.fullName.localeCompare(b.fullName, 'vi')
        );

        const total = contacts.length;
        return res.json({
            data: contacts.slice((page - 1) * limit, page * limit),
            pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
            meta: {
                classrooms: classroomMetaList,
                totalStudentsInScope,
                unlinkedStudentsCount,
                missingTeacherClassrooms
            }
        });
    } catch (error) {
        return fail(res, error, 'Không thể tải danh bạ trò chuyện');
    }
};

const listConversations = async (req, res) => {
    try {
        const { page, limit } = pageOf(req.query);
        const tenantFilter = buildTenantFilter(req);
        const ownField = req.user.role === 'parent' ? 'parentId' : 'teacherId';
        const archived = req.query.archived === 'true';
        const archiveFilter = archived ? { archivedBy: req.user._id } : { archivedBy: { $ne: req.user._id } };

        const candidates = await Conversation.find({ [ownField]: req.user._id, ...archiveFilter, ...tenantFilter })
            .populate('parentId', 'username profile.fullName profile.phone')
            .populate('teacherId', 'username profile.fullName profile.phone')
            .populate('studentId', 'fullName studentCode classroomId className allergies parents')
            .sort({ lastMessageAt: -1, updatedAt: -1 })
            .limit(200)
            .lean();

        const accessible = await filterAccessibleConversationsBatch(
            candidates.filter((item) => item.parentId && item.teacherId && item.studentId),
            tenantFilter
        );
        const selected = accessible.slice((page - 1) * limit, page * limit);
        const selectedIds = selected.map((item) => item._id);
        const [unread, latestSenders] = await Promise.all([
            unreadCountsFor(selected, req.user._id, tenantFilter),
            selectedIds.length
                ? ChatMessage.aggregate([
                    { $match: { conversationId: { $in: selectedIds }, deletedAt: null, ...tenantFilter } },
                    { $sort: { _id: -1 } },
                    { $group: { _id: '$conversationId', senderId: { $first: '$senderId' } } }
                ])
                : Promise.resolve([])
        ]);
        const latestSenderByConv = new Map(latestSenders.map((r) => [String(r._id), String(r.senderId)]));

        return res.json({
            data: selected.map((item) =>
                conversationView(
                    item,
                    req.user.role,
                    unread.get(String(item._id))?.count || 0,
                    item._teacherRoleLabel,
                    latestSenderByConv.get(String(item._id)) === String(req.user._id)
                )
            ),
            pagination: {
                page,
                limit,
                total: accessible.length,
                totalPages: Math.ceil(accessible.length / limit)
            }
        });
    } catch (error) {
        return fail(res, error, 'Không thể tải cuộc trò chuyện');
    }
};

const listUnread = async (req, res) => {
    try {
        const tenantFilter = buildTenantFilter(req);
        const ownField = req.user.role === 'parent' ? 'parentId' : 'teacherId';
        const conversations = await Conversation.find({
            [ownField]: req.user._id,
            archivedBy: { $ne: req.user._id },
            ...tenantFilter
        })
            .select('_id parentId teacherId studentId')
            .limit(200)
            .lean();

        const unread = await unreadCountsFor(conversations, req.user._id, tenantFilter);
        const candidates = conversations.filter((item) => unread.has(String(item._id)));
        const people = await User.find({
            _id: { $in: candidates.map((item) => (req.user.role === 'parent' ? item.teacherId : item.parentId)) },
            ...tenantFilter
        })
            .select('_id username profile.fullName')
            .lean();
        const students = await Student.find({
            _id: { $in: candidates.map((item) => item.studentId) },
            ...tenantFilter
        })
            .select('_id fullName')
            .lean();

        const personById = new Map(people.map((item) => [String(item._id), item]));
        const studentById = new Map(students.map((item) => [String(item._id), item]));
        const prefiltered = candidates.filter(
            (item) =>
                personById.has(String(req.user.role === 'parent' ? item.teacherId : item.parentId)) &&
                studentById.has(String(item.studentId))
        );
        const validConversations = await filterAccessibleConversationsBatch(prefiltered, tenantFilter);

        const visible = validConversations.map((item) => {
            const count = unread.get(String(item._id));
            const sender = personById.get(String(req.user.role === 'parent' ? item.teacherId : item.parentId));
            return {
                conversationId: item._id,
                count: count.count,
                latestAt: count.latestAt,
                senderName: sender.profile?.fullName || sender.username,
                studentName: studentById.get(String(item.studentId)).fullName
            };
        });
        visible.sort((a, b) => new Date(b.latestAt) - new Date(a.latestAt));
        return res.json({ data: visible.slice(0, 10), total: visible.reduce((sum, item) => sum + item.count, 0) });
    } catch (error) {
        return fail(res, error, 'Không thể tải tin nhắn chưa đọc');
    }
};

const getConversation = async (req, res) => {
    try {
        const conversation = await getAccessibleConversation(req, res);
        if (!conversation) return;
        const tenantFilter = buildTenantFilter(req);
        await conversation.populate('parentId', 'username profile.fullName profile.phone');
        await conversation.populate('teacherId', 'username profile.fullName profile.phone');
        await conversation.populate('studentId', 'fullName studentCode classroomId className allergies parents');

        let teacherRoleLabel = 'Giáo viên lớp';
        if (conversation.studentId?.classroomId) {
            const cls = await Classroom.findOne({
                _id: conversation.studentId.classroomId,
                status: 'active',
                ...tenantFilter
            })
                .select('_id name homeroomTeacherId teachers')
                .lean();
            if (cls) {
                const authMap = await resolveAuthorizedTeacherMapByClassrooms([cls], tenantFilter);
                teacherRoleLabel =
                    authMap.get(String(cls._id))?.get(String(conversation.teacherId?._id || conversation.teacherId)) ||
                    'Giáo viên lớp';
            }
        }

        const [unread, latestMsg] = await Promise.all([
            unreadCountsFor([conversation], req.user._id, tenantFilter),
            ChatMessage.findOne({ conversationId: conversation._id, deletedAt: null, ...tenantFilter })
                .sort({ _id: -1 })
                .select('senderId')
                .lean()
        ]);
        return res.json({
            data: conversationView(
                conversation.toObject(),
                req.user.role,
                unread.get(String(conversation._id))?.count || 0,
                teacherRoleLabel,
                Boolean(latestMsg?.senderId && String(latestMsg.senderId) === String(req.user._id))
            )
        });
    } catch (error) {
        return fail(res, error, 'Không thể tải cuộc trò chuyện');
    }
};

const openConversation = async (req, res) => {
    try {
        const { userId, studentId } = req.body;
        if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(studentId)) {
            return res.status(400).json({ message: 'ID người nhận hoặc học sinh không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId;
        const parentId = req.user.role === 'parent' ? req.user._id : userId;
        const teacherId = req.user.role === 'teacher' ? req.user._id : userId;
        if (!(await canChat(parentId, teacherId, studentId, tenantFilter))) {
            return res.status(403).json({
                message: 'Bạn chỉ có thể trò chuyện với giáo viên/phụ huynh đang liên quan đến học sinh này'
            });
        }
        const setOnInsert = { parentId, teacherId, studentId };
        if (tenantId) setOnInsert.tenantId = tenantId;
        const conversation = await Conversation.findOneAndUpdate(
            { parentId, teacherId, studentId, ...tenantFilter },
            { $setOnInsert: setOnInsert },
            { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
        );
        return res.json({ data: { _id: conversation._id } });
    } catch (error) {
        if (error.code === 11000) {
            const tenantFilter = buildTenantFilter(req);
            const parentId = req.user.role === 'parent' ? req.user._id : req.body.userId;
            const teacherId = req.user.role === 'teacher' ? req.user._id : req.body.userId;
            const existing = await Conversation.findOne({
                parentId,
                teacherId,
                studentId: req.body.studentId,
                ...tenantFilter
            });
            if (existing) return res.json({ data: { _id: existing._id } });
        }
        return fail(res, error, 'Không thể mở cuộc trò chuyện');
    }
};

const listMessages = async (req, res) => {
    try {
        const conversation = await getAccessibleConversation(req, res);
        if (!conversation) return;
        const tenantFilter = buildTenantFilter(req);
        const { limit } = pageOf(req.query);
        if (req.query.before && !mongoose.isValidObjectId(req.query.before)) {
            return res.status(400).json({ message: 'Mốc tin nhắn không hợp lệ' });
        }
        const filter = { conversationId: conversation._id, ...tenantFilter };
        if (req.query.before) filter._id = { $lt: req.query.before };
        const messages = await ChatMessage.find(filter).sort({ _id: -1 }).limit(limit + 1).lean();
        return res.json({
            data: messages.slice(0, limit).reverse().map((m) => messageView(m, req.user._id)),
            hasMore: messages.length > limit
        });
    } catch (error) {
        return fail(res, error, 'Không thể tải tin nhắn');
    }
};

const sendMessage = async (req, res) => {
    try {
        const conversation = await getAccessibleConversation(req, res);
        if (!conversation) return;
        if (typeof req.body.body !== 'string') {
            return res.status(400).json({ message: 'Nội dung tin nhắn không hợp lệ' });
        }
        const body = req.body.body.trim();
        if (!body || body.length > 2000) {
            return res.status(400).json({ message: 'Tin nhắn phải có từ 1 đến 2000 ký tự' });
        }
        const tenantFilter = buildTenantFilter(req);
        const tenantId = req.tenantId || req.user?.tenantId;
        const messageData = { conversationId: conversation._id, senderId: req.user._id, body };
        if (tenantId) messageData.tenantId = tenantId;
        const message = await ChatMessage.create(messageData);
        await Conversation.updateOne(
            { _id: conversation._id, ...tenantFilter },
            {
                $set: { lastMessageText: body, lastMessageAt: message.createdAt },
                $pull: { archivedBy: { $in: [conversation.parentId, conversation.teacherId] } }
            }
        );
        return res.status(201).json({ data: messageView(message, req.user._id) });
    } catch (error) {
        return fail(res, error, 'Không thể gửi tin nhắn');
    }
};

const updateMessage = async (req, res) => {
    try {
        const conversation = await getAccessibleConversation(req, res);
        if (!conversation) return;
        if (!mongoose.isValidObjectId(req.params.messageId)) {
            return res.status(400).json({ message: 'ID tin nhắn không hợp lệ' });
        }
        if (typeof req.body.body !== 'string') {
            return res.status(400).json({ message: 'Nội dung tin nhắn không hợp lệ' });
        }
        const body = req.body.body.trim();
        if (!body || body.length > 2000) {
            return res.status(400).json({ message: 'Tin nhắn phải có từ 1 đến 2000 ký tự' });
        }
        const tenantFilter = buildTenantFilter(req);
        const message = await ChatMessage.findOneAndUpdate(
            {
                _id: req.params.messageId,
                conversationId: conversation._id,
                senderId: req.user._id,
                deletedAt: null,
                ...tenantFilter
            },
            { $set: { body, editedAt: new Date() } },
            { returnDocument: 'after', runValidators: true }
        );
        if (!message) {
            return res.status(404).json({ message: 'Không tìm thấy tin nhắn của bạn để chỉnh sửa' });
        }
        const latest = await ChatMessage.findOne({
            conversationId: conversation._id,
            deletedAt: null,
            ...tenantFilter
        })
            .sort({ _id: -1 })
            .select('_id');
        if (String(latest?._id) === String(message._id)) {
            await Conversation.updateOne(
                { _id: conversation._id, ...tenantFilter },
                { $set: { lastMessageText: body } }
            );
        }
        return res.json({ success: true, data: messageView(message, req.user._id) });
    } catch (error) {
        return fail(res, error, 'Không thể chỉnh sửa tin nhắn');
    }
};

const deleteMessage = async (req, res) => {
    try {
        const conversation = await getAccessibleConversation(req, res);
        if (!conversation) return;
        if (!mongoose.isValidObjectId(req.params.messageId)) {
            return res.status(400).json({ message: 'ID tin nhắn không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req);
        const message = await ChatMessage.findOneAndUpdate(
            {
                _id: req.params.messageId,
                conversationId: conversation._id,
                senderId: req.user._id,
                deletedAt: null,
                ...tenantFilter
            },
            { $set: { deletedAt: new Date(), readAt: new Date() } },
            { returnDocument: 'after' }
        );
        if (!message) {
            return res.status(404).json({ message: 'Không tìm thấy tin nhắn của bạn để xóa' });
        }
        await refreshConversationPreview(conversation._id, tenantFilter);
        return res.json({ success: true, data: messageView(message, req.user._id) });
    } catch (error) {
        return fail(res, error, 'Không thể xóa tin nhắn');
    }
};

const setConversationArchived = async (req, res) => {
    try {
        const conversation = await getAccessibleConversation(req, res);
        if (!conversation) return;
        const tenantFilter = buildTenantFilter(req);
        const archived = req.body.archived !== false;
        await Conversation.updateOne(
            { _id: conversation._id, ...tenantFilter },
            archived
                ? { $addToSet: { archivedBy: req.user._id } }
                : { $pull: { archivedBy: req.user._id } }
        );
        return res.json({
            success: true,
            archived,
            message: archived ? 'Đã lưu trữ cuộc trò chuyện' : 'Đã khôi phục cuộc trò chuyện'
        });
    } catch (error) {
        return fail(res, error, 'Không thể thay đổi trạng thái lưu trữ');
    }
};

const markRead = async (req, res) => {
    try {
        const conversation = await getAccessibleConversation(req, res);
        if (!conversation) return;
        if (req.body?.upTo && !mongoose.isValidObjectId(req.body.upTo)) {
            return res.status(400).json({ message: 'Mốc tin nhắn không hợp lệ' });
        }
        const tenantFilter = buildTenantFilter(req);
        const filter = {
            conversationId: conversation._id,
            senderId: { $ne: req.user._id },
            readAt: null,
            ...tenantFilter
        };
        if (req.body?.upTo) filter._id = { $lte: req.body.upTo };
        await ChatMessage.updateMany(filter, { $set: { readAt: new Date() } });
        const unreadCount = await ChatMessage.countDocuments({
            conversationId: conversation._id,
            senderId: { $ne: req.user._id },
            readAt: null,
            ...tenantFilter
        });
        return res.json({ success: true, unreadCount });
    } catch (error) {
        return fail(res, error, 'Không thể đánh dấu đã đọc');
    }
};

module.exports = {
    listContacts,
    listUnread,
    getConversation,
    listConversations,
    openConversation,
    listMessages,
    sendMessage,
    updateMessage,
    deleteMessage,
    setConversationArchived,
    markRead
};
