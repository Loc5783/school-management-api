const express = require('express');
const router = express.Router();
const schoolAuthMiddleware = require('../middlewares/schoolAuthMiddleware');
const roleCheck = require('../../middlewares/roleCheckMiddleware');
const Employee = require('../../models/zone2_hr/Employee');
const {
  getAllClassrooms,
  getClassroomById,
  assignHomeroomTeacher,
  createClassroom,
  updateClassroom,
  deleteClassroom,
  listTeacherCandidates
} = require('../../controllers/classroomController');
const { isReservedClassroomSegment } = require('../utils/reservedRoutes');
const {
  getRequestSaasMode,
  isReadModuleAllowed,
  isHomeroomAssignmentAllowed,
  isStudentMutationAllowed,
  isFinanceAllowed
} = require('../utils/saasMode');

// Defense-in-depth: Read modules are enabled only in approved phase1b, 1c, 1d, 1e
router.use((req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isReadModuleAllowed(saasMode)) {
    return next('router');
  }
  next();
});

// Guard against route parameter shadowing:
router.param('id', (req, res, next, id) => {
  if (isReservedClassroomSegment(id)) {
    return next('router');
  }
  next();
});

const SUPERVISOR_POSITIONS = new Set(['head_teacher', 'youth_leader', 'general_supervisor']);

/**
 * Middleware cho phép Quản trị trường (`admin`), Ban Giám hiệu (`principal` gồm Hiệu trưởng & Phó Hiệu trưởng)
 * và Tổng phụ trách / Quản lý Chuyên môn (`teacher` giữ chức danh `head_teacher`, `youth_leader`, `general_supervisor`)
 * tạo, sửa, lưu trữ lớp học và phân công giáo viên lớp.
 */
const allowClassroomManagers = (includeHr = false) => async (req, res, next) => {
  try {
    const role = req.user?.role;
    const allowedBase = includeHr ? ['admin', 'principal', 'hr'] : ['admin', 'principal'];
    if (allowedBase.includes(role)) {
      return next();
    }

    if (role === 'teacher') {
      const directPosition = String(
        req.user?.employeeInfo?.position || req.user?.position || ''
      ).trim().toLowerCase();
      if (SUPERVISOR_POSITIONS.has(directPosition)) {
        return next();
      }
      // Dự phòng trường hợp chức danh Tổng phụ trách mới cập nhật trên hồ sơ Employee nhưng chưa đồng bộ vào User
      if (req.user?._id && req.user?.tenantId) {
        const emp = await Employee.findOne({
          tenantId: req.user.tenantId,
          userId: req.user._id
        })
          .select('position')
          .lean();
        const empPosition = String(emp?.position || '').trim().toLowerCase();
        if (SUPERVISOR_POSITIONS.has(empPosition)) {
          return next();
        }
      }
    }

    return res.status(403).json({
      success: false,
      message: 'Chỉ Quản trị trường, Ban Giám hiệu hoặc Tổng phụ trách mới có quyền quản lý khung lớp học.'
    });
  } catch (err) {
    return next(err);
  }
};

const allowClassroomReadRoles = (req, res, next) => {
  if (req.user?.role === 'accountant' && !isFinanceAllowed(getRequestSaasMode(req))) {
    return res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập tài nguyên này' });
  }
  return roleCheck(['admin', 'principal', 'teacher', 'hr', 'accountant'])(req, res, next);
};

// Approved 1B read routes for Classrooms (Accountant enabled once Finance phase 1C+ is active)
router.get('/', schoolAuthMiddleware, allowClassroomReadRoles, getAllClassrooms);
router.get('/teacher-candidates', (req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isFinanceAllowed(saasMode)) {
    return next('router');
  }
  next();
}, schoolAuthMiddleware, allowClassroomManagers(true), listTeacherCandidates);
router.get('/:id', schoolAuthMiddleware, allowClassroomReadRoles, getClassroomById);

// Approved 1D route for homeroom teacher assignment (hỗ trợ cả PUT và PATCH)
const homeroomModeGuard = (req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isHomeroomAssignmentAllowed(saasMode)) {
    return next('router');
  }
  next();
};
router.put('/:id/homeroom-teacher', homeroomModeGuard, schoolAuthMiddleware, allowClassroomManagers(true), assignHomeroomTeacher);
router.patch('/:id/homeroom-teacher', homeroomModeGuard, schoolAuthMiddleware, allowClassroomManagers(true), assignHomeroomTeacher);

// Mutation gating for Classroom write endpoints (POST, PUT, DELETE)
const mutationGate = (req, res, next) => {
  const saasMode = getRequestSaasMode(req);
  if (!isStudentMutationAllowed(saasMode)) {
    return next('router');
  }
  next();
};

router.post('/', mutationGate, schoolAuthMiddleware, allowClassroomManagers(false), createClassroom);
router.put('/:id', mutationGate, schoolAuthMiddleware, allowClassroomManagers(false), updateClassroom);
router.delete('/:id', mutationGate, schoolAuthMiddleware, allowClassroomManagers(false), deleteClassroom);

module.exports = router;
