const { createHash } = require('crypto');
const mongoose = require('mongoose');
const AccountingPeriod = require('../models/zone4_finance/AccountingPeriod');
const User = require('../models/zone1_system/User');
const { buildAccountingReport } = require('./accountingReportController');
const { getWorkDate } = require('../utils/dateHelpers');
const { runSafeTransaction } = require('../utils/safeTransaction');
const { monthPattern, lockOpenPeriod } = require('../services/accountingPeriodService');
const { buildTenantFilter, assertTenantContext } = require('../services/tenantFilterService');
const { getReqCampusContext } = require('../services/campusScopeService');

const PERIOD_CLOSE_FORBIDDEN_MSG = 'Chỉ Kế toán trưởng hoặc Quản trị viên Cơ sở chính mới có quyền khóa/mở kỳ kế toán toàn trường';
const reject = (message, statusCode = 409) => { const error = new Error(message); error.statusCode = statusCode; throw error; };

const signature = (report) => createHash('sha256').update(JSON.stringify({
    invoices: report.invoicePeriod.byClass.map(({ classroomId, invoices, billed }) => [String(classroomId), invoices, billed]),
    payroll: report.payrollPeriod,
    cash: report.cashFlow.daily.map(({ workDate, sourceSignature }) => [workDate, sourceSignature])
})).digest('hex');

const VALID_MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

const getPeriod = async (req, res) => {
    try {
        const rawMonth = req.params?.month;
        if (typeof rawMonth !== 'string' || !VALID_MONTH_REGEX.test(rawMonth) || !monthPattern.test(rawMonth)) {
            return res.status(422).json({ message: 'Tháng kỳ kế toán không hợp lệ (định dạng YYYY-MM)' });
        }
        const month = rawMonth;
        assertTenantContext(req);
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const record = await AccountingPeriod.findOne({ ...tenantFilter, month }).lean();
        if (!record) return res.json({ success: true, data: { month, status: 'open', history: [] } });
        const live = await buildAccountingReport(month, null, req, { schoolWide: true });
        return res.json({ success: true, data: { ...record, sourceChanged: record.status === 'closed' && record.sourceHash !== signature(live) } });
    } catch (error) {
        return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể tải trạng thái kỳ kế toán' });
    }
};

const closePeriod = async (req, res) => {
    try {
        assertTenantContext(req);
        if (!['admin', 'principal', 'accountant'].includes(req.user?.role)) {
            return res.status(403).json({ message: 'Người dùng không có quyền chốt kỳ kế toán' });
        }
        if (getReqCampusContext(req).canCloseSchoolAccountingPeriod !== true) {
            return res.status(403).json({
                code: 'CAMPUS_ACCOUNTING_CLOSE_FORBIDDEN',
                message: PERIOD_CLOSE_FORBIDDEN_MSG
            });
        }
        const rawMonth = req.params?.month;
        if (typeof rawMonth !== 'string' || !VALID_MONTH_REGEX.test(rawMonth) || !monthPattern.test(rawMonth)) {
            return res.status(422).json({ message: 'Tháng kỳ kế toán không hợp lệ (định dạng YYYY-MM)' });
        }
        const month = rawMonth;
        const currentMonth = getWorkDate().slice(0, 7);
        if (month > currentMonth) return res.status(409).json({ message: 'Không thể khóa sổ kỳ kế toán ở tháng tương lai' });

        const body = req.body || {};
        if (typeof body.reason !== 'string') {
            return res.status(422).json({ message: 'Căn cứ chốt kỳ phải là chuỗi ký tự hợp lệ' });
        }
        const reason = body.reason.trim();
        if (reason.length < 10 || reason.length > 500) {
            return res.status(422).json({ message: 'Ghi căn cứ chốt kỳ từ 10 đến 500 ký tự' });
        }
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const record = await runSafeTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'principal', 'accountant'].includes(actor.role)) {
                reject('Người dùng không có quyền chốt kỳ kế toán hoặc tài khoản đã bị khóa', 403);
            }
            const open = await lockOpenPeriod(month, session, req);
            const report = await buildAccountingReport(month, session, req, { schoolWide: true });
            const states = report.cashFlow?.reconciliation || {};
            // Chỉ chặn khóa kỳ nếu có ngày đối soát bị lệch số thực tế hoặc còn bảng lương đã duyệt nhưng chưa chi
            if ((Number(states.difference) || 0) > 0) {
                reject('Còn ngày đối soát sổ quỹ bị chênh lệch số liệu; vui lòng rà soát trước khi khóa kỳ');
            }
            const payroll = report.payrollPeriod?.byStatus || {};
            const draftCount = Number(payroll.draft?.count) || 0;
            const reviewedCount = Number(payroll.reviewed?.count) || 0;
            const confirmedCount = Number(payroll.confirmed?.count) || 0;
            if (draftCount > 0 || reviewedCount > 0) {
                const details = [];
                if (draftCount > 0) details.push(`${draftCount} phiếu lương bản nháp`);
                if (reviewedCount > 0) details.push(`${reviewedCount} phiếu lương chờ phê duyệt`);
                reject(
                    `Chưa thể khóa sổ kỳ kế toán tháng ${month}: hiện vẫn còn ${draftCount + reviewedCount} phiếu lương chưa hoàn tất duyệt và chi trả (${details.join(', ')}). Vui lòng hoàn tất duyệt và chi lương trước khi khóa kỳ.`
                );
            }
            if (confirmedCount > 0) {
                reject(`Còn ${confirmedCount} bảng lương đã được phê duyệt nhưng chưa ghi nhận chi trả trong kỳ; chưa thể khóa kỳ`);
            }
            const actorName = actor.profile?.fullName || actor.username;
            const revision = open.revision + 1;
            const sourceHash = signature(report);
            const snapshot = { ...report, closedAt: new Date() };
            const event = { action: 'closed', actorId: actor._id, actorName, at: snapshot.closedAt, reason, sourceHash, revision, snapshot };
            const updatedRecord = await AccountingPeriod.findOneAndUpdate({ _id: open._id, ...tenantFilter, status: 'open', revision: open.revision },
                { $set: { status: 'closed', snapshot, sourceHash, revision }, $push: { history: event } }, { returnDocument: 'after', ...(session ? { session } : {}) });
            if (!updatedRecord) reject('Kỳ vừa được cập nhật; hãy tải lại');
            return updatedRecord;
        }, 'MongoDB cần Replica Set để chốt kỳ kế toán an toàn');
        return res.json({ success: true, data: record, message: 'Đã khóa sổ kỳ kế toán và lưu ảnh chụp báo cáo' });
    } catch (outerError) {
        if (outerError.code === 11000 || outerError.hasErrorLabel?.('TransientTransactionError')) {
            return res.status(409).json({ message: 'Kỳ vừa có giao dịch mới; hãy tải lại và đối soát trước khi chốt' });
        }
        return res.status(outerError.statusCode || 500).json({ message: outerError.statusCode ? outerError.message : 'Không thể chốt kỳ kế toán' });
    }
};

const reopenPeriod = async (req, res) => {
    try {
        assertTenantContext(req);
        if (!['admin', 'principal'].includes(req.user?.role)) {
            return res.status(403).json({ message: 'Người dùng không có quyền mở lại kỳ kế toán' });
        }
        if (getReqCampusContext(req).canCloseSchoolAccountingPeriod !== true) {
            return res.status(403).json({
                code: 'CAMPUS_ACCOUNTING_CLOSE_FORBIDDEN',
                message: 'Chỉ Hiệu trưởng hoặc Quản trị viên Cơ sở chính mới có quyền mở lại kỳ kế toán toàn trường'
            });
        }
        const rawMonth = req.params?.month;
        if (typeof rawMonth !== 'string' || !VALID_MONTH_REGEX.test(rawMonth) || !monthPattern.test(rawMonth)) {
            return res.status(422).json({ message: 'Tháng kỳ kế toán không hợp lệ (định dạng YYYY-MM)' });
        }
        const month = rawMonth;

        const body = req.body || {};
        if (typeof body.reason !== 'string') {
            return res.status(422).json({ message: 'Lý do mở lại kỳ phải là chuỗi ký tự hợp lệ' });
        }
        const reason = body.reason.trim();
        if (reason.length < 10 || reason.length > 500) {
            return res.status(422).json({ message: 'Cần lý do mở lại từ 10 đến 500 ký tự' });
        }
        const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
        const record = await runSafeTransaction(async (session) => {
            const actor = await User.findOne({ _id: req.user._id, status: 'active', ...tenantFilter }).session(session);
            if (!actor || !['admin', 'principal'].includes(actor.role)) {
                reject('Người dùng không có quyền mở lại kỳ kế toán hoặc tài khoản đã bị khóa', 403);
            }
            const existing = await AccountingPeriod.findOne({ ...tenantFilter, month, status: 'closed' }).session(session);
            if (!existing) reject('Kỳ chưa chốt hoặc đã mở lại', 409);
            const revision = existing.revision + 1;
            const actorName = actor.profile?.fullName || actor.username;
            const historyEntry = { action: 'reopened', actorId: actor._id,
                actorName, at: new Date(), reason, sourceHash: existing.sourceHash, revision };
            const reopenedRecord = await AccountingPeriod.findOneAndUpdate({ _id: existing._id, ...tenantFilter, status: 'closed', revision: existing.revision },
                { $set: { status: 'open', revision }, $push: { history: historyEntry } }, { returnDocument: 'after', ...(session ? { session } : {}) });
            if (!reopenedRecord) reject('Kỳ vừa được thay đổi; hãy tải lại', 409);
            return reopenedRecord;
        }, 'MongoDB cần Replica Set để mở lại kỳ kế toán an toàn');
        return res.json({ success: true, data: record, message: 'Đã mở lại kỳ; ảnh chụp lần chốt trước vẫn được lưu' });
    } catch (outerError) {
        return res.status(outerError.statusCode || 500).json({ message: outerError.statusCode ? outerError.message : 'Không thể mở lại kỳ kế toán' });
    }
};

module.exports = { getPeriod, closePeriod, reopenPeriod };
