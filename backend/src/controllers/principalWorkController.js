const { logUnexpectedControllerError } = require('../utils/controllerErrorLogger');
const Payroll = require('../models/zone2_hr/Payroll');
const LeaveRequest = require('../models/zone2_hr/LeaveRequest');
const JobApplicant = require('../models/zone2_hr/JobApplicant');
const HiringNeed = require('../models/zone2_hr/HiringNeed');
const Employee = require('../models/zone2_hr/Employee');
const User = require('../models/zone1_system/User');
const TuitionFee = require('../models/zone4_finance/TuitionFee');
const TuitionRefundRequest = require('../models/zone4_finance/TuitionRefundRequest');
const OperatingExpenseRequest = require('../models/zone4_finance/OperatingExpenseRequest');
const StudentProfileChangeRequest = require('../models/zone3_school/StudentProfileChangeRequest');
const ParentFeedback = require('../models/zone3_school/ParentFeedback');
const { getWorkDate } = require('../utils/dateHelpers');
const { buildTenantFilter } = require('../services/tenantFilterService');
const {
    recordMatchesCampus,
    resolveEffectiveReadCampus,
    buildCampusMongoCondition,
    mergeFilterWithCampus,
    getScopedClassroomIds
} = require('../services/campusScopeService');

const getPrincipalWork = async (req, res) => {
    try {
        const [year, month] = getWorkDate().split('-').map(Number);
        const tenantFilter = buildTenantFilter(req);
        const targetCampus = resolveEffectiveReadCampus(req);

        if (!targetCampus) {
            const [payroll, leave, recruitment, refunds, operatingExpenses, profileChanges, parentFeedback] = await Promise.all([
                Payroll.countDocuments({ status: 'reviewed', year, month, ...tenantFilter }),
                LeaveRequest.countDocuments({ status: 'pending', ...tenantFilter }),
                JobApplicant.countDocuments({ status: 'recommended', ...tenantFilter }),
                TuitionRefundRequest.countDocuments({ status: 'pending', ...tenantFilter }),
                OperatingExpenseRequest.countDocuments({ status: 'pending', ...tenantFilter }),
                StudentProfileChangeRequest.countDocuments({ status: 'pending', ...tenantFilter }),
                ParentFeedback.countDocuments({ status: 'pending', ...tenantFilter })
            ]);
            return res.json({ data: { payroll, leave, recruitment, refunds, operatingExpenses, profileChanges, parentFeedback } });
        }

        // Cách ly con số công việc chờ duyệt theo đúng phân hiệu hiệu lực
        const campusCond = buildCampusMongoCondition(targetCampus);
        const [scopedClassIds, campusEmps, allEmpsWithUser, allUsers, pendingRefundDocs] = await Promise.all([
            getScopedClassroomIds(req, tenantFilter),
            Employee.find(mergeFilterWithCampus({ ...tenantFilter }, campusCond)).select('_id').lean(),
            Employee.find({ ...tenantFilter, userId: { $ne: null } }).select('userId campus campusCode').lean(),
            User.find({ ...tenantFilter }).select('_id employeeInfo.campus employeeInfo.campusCode').lean(),
            TuitionRefundRequest.find({ status: 'pending', ...tenantFilter }).select('invoiceId').lean()
        ]);

        const classIds = scopedClassIds || [];
        const classIdSet = new Set(classIds.map(String));
        const campusEmpIds = campusEmps.map((e) => e._id);
        const empByUid = new Map(allEmpsWithUser.map((e) => [String(e.userId), e]));
        const campusUserIds = allUsers
            .filter((u) => {
                const emp = empByUid.get(String(u._id));
                return recordMatchesCampus(
                    targetCampus,
                    emp?.campus || u.employeeInfo?.campus || '',
                    emp?.campusCode || u.employeeInfo?.campusCode || ''
                );
            })
            .map((u) => u._id);

        const [campusNeeds, pendingRefundInvoices] = await Promise.all([
            HiringNeed.find({
                ...tenantFilter,
                $or: [
                    { classroomId: { $in: classIds } },
                    { classroomId: null, createdBy: { $in: campusUserIds } }
                ]
            }).select('_id').lean(),
            pendingRefundDocs.length
                ? TuitionFee.find({
                    ...tenantFilter,
                    _id: { $in: pendingRefundDocs.map((r) => r.invoiceId) },
                    classroomId: { $in: classIds }
                }).select('_id').lean()
                : Promise.resolve([])
        ]);

        const validRefundInvoiceSet = new Set(pendingRefundInvoices.map((inv) => String(inv._id)));
        const refunds = pendingRefundDocs.filter((r) => validRefundInvoiceSet.has(String(r.invoiceId))).length;

        const [payroll, leave, recruitment, operatingExpenses, profileChanges, parentFeedback] = await Promise.all([
            Payroll.countDocuments({ status: 'reviewed', year, month, employeeId: { $in: campusEmpIds }, ...tenantFilter }),
            LeaveRequest.countDocuments({ status: 'pending', employeeId: { $in: campusEmpIds }, ...tenantFilter }),
            JobApplicant.countDocuments({ status: 'recommended', needId: { $in: campusNeeds.map((n) => n._id) }, ...tenantFilter }),
            OperatingExpenseRequest.countDocuments({ status: 'pending', requestedBy: { $in: campusUserIds }, ...tenantFilter }),
            StudentProfileChangeRequest.countDocuments({ status: 'pending', classroomId: { $in: [...classIdSet] }, ...tenantFilter }),
            ParentFeedback.countDocuments({ status: 'pending', classroomId: { $in: [...classIdSet] }, ...tenantFilter })
        ]);

        return res.json({ data: { payroll, leave, recruitment, refunds, operatingExpenses, profileChanges, parentFeedback } });
    } catch (error) {
        logUnexpectedControllerError('Không thể tải công việc hiệu trưởng:', error);
        res.status(500).json({ message: 'Không thể tải danh sách việc cần hiệu trưởng xem xét.' });
    }
};

module.exports = { getPrincipalWork };
