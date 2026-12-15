const express = require('express');
const {
    createStudent,
    getAllStudents,
    getStudentById,
    updateStudent,
    changeStudentStatus,
    deleteStudent,
    getDailyReports,
    saveDailyReport,
    saveGrowthRecord,
    deleteGrowthRecord,
    addVaccinationRecord,
    deleteVaccinationRecord,
    downloadExcelTemplate,
    previewExcelImport,
    confirmExcelImport,
    transferStudentClassroom,
    getStudentTransferHistory
} = require('../controllers/studentController');
const auth = require('../middlewares/authMiddleware');
const roleCheck = require('../middlewares/roleCheckMiddleware');
const multer = require('multer');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024 // 5 MB
    },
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

const handleUpload = (req, res, next) => {
    upload.single('file')(req, res, (err) => {
        if (err) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ success: false, message: 'Dung lượng tệp vượt quá giới hạn tối đa 5 MB.' });
            }
            if (err instanceof multer.MulterError) {
                return res.status(400).json({ success: false, message: 'Tệp tải lên không hợp lệ (chỉ gửi 1 tệp Excel ở trường "file").' });
            }
            if (/multipart|boundary/i.test(String(err.message || ''))) {
                return res.status(400).json({ success: false, message: 'Biểu mẫu tải tệp lên không đúng chuẩn multipart/form-data.' });
            }
            return res.status(err.statusCode || 400).json({ success: false, message: err.statusCode ? err.message : 'Tệp tải lên không hợp lệ.' });
        }
        next();
    });
};

const router = express.Router();

router.use(auth);

// Import Excel endpoints
router.get('/excel/template', roleCheck(['admin', 'principal', 'teacher', 'hr']), downloadExcelTemplate);
router.get('/import-template', roleCheck(['admin', 'principal', 'teacher', 'hr']), downloadExcelTemplate);
router.post('/excel/preview', roleCheck(['admin', 'principal', 'teacher', 'hr']), handleUpload, previewExcelImport);
router.post('/excel/confirm', roleCheck(['admin', 'principal', 'teacher', 'hr']), confirmExcelImport);

router.post('/', roleCheck(['admin', 'principal', 'teacher', 'hr']), createStudent);
router.get('/', getAllStudents);
router.get('/:id/daily-reports', roleCheck(['admin', 'principal', 'teacher', 'parent']), getDailyReports);
router.put('/:id/daily-reports', roleCheck(['admin', 'principal', 'teacher']), saveDailyReport);
router.post('/:id/growth-records', roleCheck(['admin', 'principal', 'teacher']), saveGrowthRecord);
router.delete('/:id/growth-records/:recordId', roleCheck(['admin', 'principal', 'teacher']), deleteGrowthRecord);
router.post('/:id/vaccinations', roleCheck(['admin', 'principal', 'teacher']), addVaccinationRecord);
router.delete('/:id/vaccinations/:vaxId', roleCheck(['admin', 'principal', 'teacher']), deleteVaccinationRecord);
router.get('/:id', getStudentById);
router.put('/:id', roleCheck(['admin', 'principal', 'teacher', 'hr', 'parent']), updateStudent);
router.patch('/:id/status', roleCheck(['admin', 'principal']), changeStudentStatus);
router.post('/:id/transfer', roleCheck(['admin', 'hr', 'principal']), transferStudentClassroom);
router.get('/:id/transfer-history', roleCheck(['admin', 'hr', 'principal', 'teacher', 'parent']), getStudentTransferHistory);
router.delete('/:id', roleCheck(['admin', 'principal']), deleteStudent);

module.exports = router;
