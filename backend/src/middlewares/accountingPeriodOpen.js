const TuitionFee = require('../models/zone4_finance/TuitionFee');
const FeeSchedule = require('../models/zone4_finance/FeeSchedule');
const Payroll = require('../models/zone2_hr/Payroll');
const { getWorkDate } = require('../utils/dateHelpers');
const { isValidObjectId } = require('../utils/idValidation');
const { assertOpen, fromPeriod } = require('../services/accountingPeriodService');
const { buildTenantFilter } = require('../services/tenantFilterService');

const guard = (resolveMonth) => async (req, res, next) => {
    try {
        const month = await resolveMonth(req);
        await assertOpen(month, null, req);
        next();
    } catch (error) {
        if (error?.name === 'CastError') {
            return res.status(400).json({ message: 'Mã định danh dữ liệu không hợp lệ' });
        }
        return res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể kiểm tra trạng thái kỳ kế toán' });
    }
};

const invoice = async (req) => {
    if (!isValidObjectId(req.params.id)) return null;
    const record = await TuitionFee.findOne({ _id: req.params.id, ...buildTenantFilter(req) }).select('period').lean();
    return fromPeriod(record?.period);
};
const schedule = async (req) => {
    if (!isValidObjectId(req.params.id)) return null;
    const record = await FeeSchedule.findOne({ _id: req.params.id, ...buildTenantFilter(req) }).select('period').lean();
    return fromPeriod(record?.period);
};
const payroll = async (req) => {
    if (!isValidObjectId(req.params.id)) return null;
    const record = await Payroll.findOne({ _id: req.params.id, ...buildTenantFilter(req) }).select('month year').lean();
    return record ? `${record.year}-${String(record.month).padStart(2, '0')}` : null;
};

module.exports = {
    byInvoice: guard(invoice), bySchedule: guard(schedule), byPayroll: guard(payroll),
    byPeriod: guard((req) => fromPeriod(req.body?.period)),
    byPayrollBody: guard((req) => `${req.body?.year}-${String(req.body?.month || '').padStart(2, '0')}`),
    byWorkDate: guard((req) => String(req.body?.workDate || '').slice(0, 7)),
    byPaidDate: guard((req) => String(req.body?.paidAt || '').slice(0, 7)),
    byPayrollPaidDate: guard((req) => req.body?.status === 'paid' ? String(req.body?.paidDate || '').slice(0, 7) : null),
    currentCashMonth: guard(() => getWorkDate().slice(0, 7))
};
