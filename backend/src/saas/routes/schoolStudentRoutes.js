const express = require('express');
const router = express.Router();
const multer = require('multer');
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const {
  getAllStudents,
  getStudentById,
  createStudent,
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
  getStudentTransferHistory,
  transferStudentClassroom
} = require('../../controllers/studentController');
const { isReservedStudentSegment } = require('../utils/reservedRoutes');
const {
  getRequestSaasMode,
  isReadModuleAllowed,
  isStudentTransferAllowed,
  isStudentMutationAllowed
} = require('../utils/saasMode');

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

// Defense-in-depth: Read modules are enabled only in approved phase1b, 1c, 1d, 1e
router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isReadModuleAllowed(saasMode)) {
    return next('router');
  }
  next();
});

const mutationGate = (req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isStudentMutationAllowed(saasMode)) {
    return next('router');
  }
  next();
};

const { hasSchoolWideReadAccessAsync } = require('../../services/schoolDataAccessService');

/**
 * Chỉ cho phép Ban Giám hiệu, Admin trường, HR hoặc Tổng phụ trách tiếp nhận mới / nhập Excel học sinh;
 * Giáo viên đứng lớp thông thường không được tự thêm mới hoặc import học sinh ([BUG-08]).
 */
const allowStudentEnrollmentRole = async (req, res, next) => {
  const role = req.user?.role;
  if (['admin', 'principal', 'hr'].includes(role)) {
    return next();
  }
  if (role === 'teacher' && (await hasSchoolWideReadAccessAsync(req.user))) {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: 'Giáo viên đứng lớp không có quyền tự tiếp nhận mới hoặc nhập Excel học sinh. Vui lòng liên hệ Ban Giám hiệu hoặc bộ phận Tuyển sinh.'
  });
};

// Excel template & import endpoints (mounted before router.param to avoid shadowing)
router.get('/excel/template', mutationGate, schoolAuthMiddleware, allowStudentEnrollmentRole, downloadExcelTemplate);
router.get('/import-template', mutationGate, schoolAuthMiddleware, allowStudentEnrollmentRole, downloadExcelTemplate);
router.post('/excel/preview', mutationGate, schoolAuthMiddleware, allowStudentEnrollmentRole, handleUpload, previewExcelImport);
router.post('/excel/confirm', mutationGate, schoolAuthMiddleware, allowStudentEnrollmentRole, confirmExcelImport);

// Guard against route parameter shadowing for other routes
router.param('id', (req, res, next, id) => {
  if (isReservedStudentSegment(id)) {
    return next('router');
  }
  next();
});

// Approved read routes
router.get('/', schoolAuthMiddleware, getAllStudents);
router.get('/:id/daily-reports', schoolAuthMiddleware, roleCheck(['admin', 'principal', 'teacher', 'parent']), getDailyReports);
router.get('/:id/transfer-history', schoolAuthMiddleware, roleCheck(['admin', 'hr', 'principal', 'teacher', 'parent']), getStudentTransferHistory);

// Student transfer write endpoint
router.post('/:id/transfer', (req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isStudentTransferAllowed(saasMode)) {
    return next('router');
  }
  next();
}, schoolAuthMiddleware, roleCheck(['admin', 'hr', 'principal']), transferStudentClassroom);

// Student mutation endpoints
router.post('/', mutationGate, schoolAuthMiddleware, allowStudentEnrollmentRole, createStudent);
router.get('/:id', schoolAuthMiddleware, getStudentById);
router.put('/:id', mutationGate, schoolAuthMiddleware, roleCheck(['admin', 'principal', 'teacher', 'hr', 'parent']), updateStudent);
router.patch('/:id/status', mutationGate, schoolAuthMiddleware, roleCheck(['admin', 'principal']), changeStudentStatus);
router.delete('/:id', mutationGate, schoolAuthMiddleware, roleCheck(['admin', 'principal']), deleteStudent);
router.put('/:id/daily-reports', mutationGate, schoolAuthMiddleware, roleCheck(['admin', 'principal', 'teacher']), saveDailyReport);
router.post('/:id/growth-records', mutationGate, schoolAuthMiddleware, roleCheck(['admin', 'principal', 'teacher']), saveGrowthRecord);
router.delete('/:id/growth-records/:recordId', mutationGate, schoolAuthMiddleware, roleCheck(['admin', 'principal', 'teacher']), deleteGrowthRecord);
router.post('/:id/vaccinations', mutationGate, schoolAuthMiddleware, roleCheck(['admin', 'principal', 'teacher']), addVaccinationRecord);
router.delete('/:id/vaccinations/:vaxId', mutationGate, schoolAuthMiddleware, roleCheck(['admin', 'principal', 'teacher']), deleteVaccinationRecord);

module.exports = router;
