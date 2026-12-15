const express = require('express');
const {
    createTuitionFee,
    createBulkTuitionFees,
    previewBulkTuitionFees,
    makePayment,
    getTuitionByStudent,
    getTuitionByClass,
    getInvoices,
    getDebtReport,
    sendDebtReminders,
    notifyBillingPeriod,
    getPaymentsByInvoice,
    getReceipt,
    cancelTuitionFee,
    adjustTuitionFee,
    addBulkInvoiceItem,
    getInvoiceAdjustments,
    getFinanceClassrooms,
    getFinanceStudents,
    getAccountingProcurementOverview,
    getFeeSchedules,
    saveFeeSchedule,
    deleteFeeSchedule,
    recordDirectOperatingExpense
} = require('../controllers/financeController');
const auth = require('../middlewares/authMiddleware');
const roleCheck = require('../middlewares/roleCheckMiddleware');
const { rejectVicePrincipalFinance } = require('../middlewares/subRoleAccessMiddleware');
const { getExpenseOrders, getPurchaseExpenses, recordPurchaseExpense } = require('../controllers/purchaseExpenseController');
const { getCashbook, saveDailyReconciliation } = require('../controllers/cashbookController');
const periodOpen = require('../middlewares/accountingPeriodOpenMiddleware');
const accountingPeriod = require('../controllers/accountingPeriodController');
const refunds = require('../controllers/tuitionRefundController');
const operating = require('../controllers/operatingExpenseController');

const router = express.Router();

router.use(auth);
router.use(rejectVicePrincipalFinance);
router.get('/classrooms', roleCheck(['admin', 'principal', 'accountant']), getFinanceClassrooms);
router.get('/students', roleCheck(['admin', 'principal', 'accountant']), getFinanceStudents);
router.get('/procurement-overview', roleCheck(['admin', 'principal', 'accountant']), getAccountingProcurementOverview);
router.get('/expense-orders', roleCheck(['admin', 'principal', 'accountant']), getExpenseOrders);
router.get('/expenses', roleCheck(['admin', 'principal', 'accountant']), getPurchaseExpenses);
router.post('/expenses', roleCheck(['admin', 'accountant']), periodOpen.byPaidDate, recordPurchaseExpense);
router.get('/operating-expenses', roleCheck(['admin', 'principal', 'accountant']), operating.getOperatingExpenses);
router.get('/operating-expense-requests', roleCheck(['admin', 'principal', 'accountant']), operating.listOperatingExpenseRequests);
router.post('/operating-expense-requests', roleCheck(['admin', 'accountant']), operating.createOperatingExpenseRequest);
router.patch('/operating-expense-requests/:id/review', roleCheck(['admin', 'principal']), operating.reviewOperatingExpenseRequest);
router.post('/operating-expenses/direct', roleCheck(['admin', 'principal']), periodOpen.byPaidDate, recordDirectOperatingExpense);
router.post('/operating-expenses', roleCheck(['admin', 'accountant']), periodOpen.byPaidDate, operating.recordOperatingExpense);
router.get('/cashbook', roleCheck(['admin', 'principal', 'accountant']), getCashbook);
router.put('/cashbook/reconciliation', roleCheck(['admin', 'accountant']), periodOpen.byWorkDate, saveDailyReconciliation);
router.get('/accounting-period/:month', roleCheck(['admin', 'principal', 'accountant']), accountingPeriod.getPeriod);
router.post('/accounting-period/:month/close', roleCheck(['admin', 'principal', 'accountant']), accountingPeriod.closePeriod);
router.post('/accounting-period/:month/reopen', roleCheck(['admin', 'principal']), accountingPeriod.reopenPeriod);
router.get('/refund-requests', roleCheck(['admin', 'principal', 'accountant']), refunds.listRefundRequests);
router.post('/refund-requests', roleCheck(['admin', 'accountant']), refunds.createRefundRequest);
router.patch('/refund-requests/:id/review', roleCheck(['admin', 'principal']), refunds.reviewRefundRequest);
router.post('/refund-requests/:id/pay', roleCheck(['admin', 'accountant']), refunds.payRefundRequest);
router.get('/fee-schedules', roleCheck(['admin', 'principal', 'accountant']), getFeeSchedules);
router.put('/fee-schedules', roleCheck(['admin', 'accountant']), periodOpen.byPeriod, saveFeeSchedule);
router.delete('/fee-schedules/:id', roleCheck(['admin', 'accountant']), periodOpen.bySchedule, deleteFeeSchedule);

// Hóa đơn
router.post('/tuition', roleCheck(['admin', 'accountant']), periodOpen.byPeriod, createTuitionFee);
router.post('/tuition/bulk', roleCheck(['admin', 'accountant']), periodOpen.byPeriod, createBulkTuitionFees);
router.post('/tuition/bulk/preview', roleCheck(['admin', 'principal', 'accountant']), previewBulkTuitionFees);
router.get('/invoices', roleCheck(['admin', 'principal', 'accountant']), getInvoices);
router.get('/debts', roleCheck(['admin', 'principal', 'accountant']), getDebtReport);
router.post('/debts/remind', roleCheck(['admin', 'principal', 'accountant']), sendDebtReminders);
router.post('/tuition/notify-period', roleCheck(['admin', 'principal', 'accountant']), notifyBillingPeriod);
router.get('/tuition/student/:studentId', roleCheck(['admin', 'principal', 'accountant', 'parent']), getTuitionByStudent);
router.get('/tuition/class/:classroomId', roleCheck(['admin', 'principal', 'accountant']), getTuitionByClass);
router.put('/tuition/cancel/:id', roleCheck(['admin', 'principal', 'accountant']), periodOpen.byInvoice, cancelTuitionFee);
router.post('/tuition/:id/adjustments', roleCheck(['admin', 'accountant']), periodOpen.byInvoice, adjustTuitionFee);
router.post('/tuition/bulk-additional-item', roleCheck(['admin', 'accountant']), periodOpen.byPeriod, addBulkInvoiceItem);
router.get('/tuition/:id/adjustments', roleCheck(['admin', 'principal', 'accountant', 'parent']), getInvoiceAdjustments);

// Thanh toán
router.post('/payment', roleCheck(['admin', 'accountant']), periodOpen.currentCashMonth, makePayment);
router.get('/payment/invoice/:invoiceId', roleCheck(['admin', 'principal', 'accountant', 'parent']), getPaymentsByInvoice);
router.get('/receipt/:paymentId', roleCheck(['admin', 'principal', 'accountant', 'parent']), getReceipt);

// ==========================================
// Xuất & Nhập Excel
// ==========================================
const multer = require('multer');
const uploadExcel = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter(req, file, cb) {
        const lowerName = String(file?.originalname || '').toLowerCase();
        if (
            file?.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
            lowerName.endsWith('.xlsx')
        ) {
            cb(null, true);
        } else {
            cb(Object.assign(new Error('Chỉ chấp nhận tập tin định dạng Excel (.xlsx)'), { statusCode: 400 }));
        }
    }
});
const handleUploadExcel = (req, res, next) => {
    uploadExcel.single('file')(req, res, (err) => {
        if (err) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ success: false, message: 'Dung lượng tệp vượt quá giới hạn cho phép (tối đa 5 MB).' });
            }
            if (err instanceof multer.MulterError) {
                return res.status(400).json({ success: false, message: 'Tệp tải lên không hợp lệ (chỉ gửi 1 tệp Excel ở trường "file").' });
            }
            if (/multipart|boundary/i.test(String(err.message || ''))) {
                return res.status(400).json({ success: false, message: 'Biểu mẫu tải tệp lên không đúng chuẩn multipart/form-data.' });
            }
            return res.status(err.statusCode || 400).json({ success: false, message: err.statusCode ? err.message : 'Lỗi xử lý tệp tải lên.' });
        }
        next();
    });
};
const excelCtrl = require('../controllers/financeExcelController');

// Xuất Excel các phân hệ tài chính
router.get('/export/fee-schedules', roleCheck(['admin', 'principal', 'accountant']), excelCtrl.exportFeeSchedules);
router.get('/export/invoices', roleCheck(['admin', 'principal', 'accountant']), excelCtrl.exportInvoices);
router.get('/export/debts', roleCheck(['admin', 'principal', 'accountant']), excelCtrl.exportDebts);
router.get('/export/payments', roleCheck(['admin', 'principal', 'accountant']), excelCtrl.exportPayments);
router.get('/export/expenses', roleCheck(['admin', 'principal', 'accountant']), excelCtrl.exportPurchaseExpenses);
router.get('/export/operating-expenses', roleCheck(['admin', 'principal', 'accountant']), excelCtrl.exportOperatingExpenses);
router.get('/export/cashbook', roleCheck(['admin', 'principal', 'accountant']), excelCtrl.exportCashbook);
router.get('/export/accounting-report', roleCheck(['admin', 'principal', 'accountant']), excelCtrl.exportAccountingReport);
router.get('/export/payroll', roleCheck(['admin', 'principal', 'accountant']), excelCtrl.exportPayroll);

// Nhập Excel Mức thu (FeeSchedule)
router.get('/import/fee-schedules/template', roleCheck(['admin', 'accountant']), excelCtrl.getFeeScheduleTemplate);
router.post('/import/fee-schedules/preview', roleCheck(['admin', 'accountant']), handleUploadExcel, excelCtrl.previewFeeScheduleImport);
router.post('/import/fee-schedules/confirm', roleCheck(['admin', 'accountant']), excelCtrl.confirmFeeScheduleImport);

// Nhập Excel Hóa đơn học phí (TuitionFee - CHƯA THU)
router.get('/import/invoices/template', roleCheck(['admin', 'accountant']), excelCtrl.getInvoiceTemplate);
router.post('/import/invoices/preview', roleCheck(['admin', 'accountant']), handleUploadExcel, excelCtrl.previewInvoiceImport);
router.post('/import/invoices/confirm', roleCheck(['admin', 'accountant']), excelCtrl.confirmInvoiceImport);

module.exports = router;
