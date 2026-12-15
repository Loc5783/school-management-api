const express = require('express');
const {
  createClassroom,
  getAllClassrooms,
  getClassroomById,
  updateClassroom,
  assignHomeroomTeacher,
  deleteClassroom,
  listTeacherCandidates
} = require('../controllers/classroomController');
const auth = require('../middlewares/authMiddleware');
const roleCheck = require('../middlewares/roleCheckMiddleware');
const Employee = require('../models/zone2_hr/Employee');

const router = express.Router();

const SUPERVISOR_POSITIONS = new Set(['head_teacher', 'youth_leader', 'general_supervisor']);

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

router.use(auth);

router.get('/teacher-candidates', allowClassroomManagers(true), listTeacherCandidates);
router.post('/', allowClassroomManagers(false), createClassroom);
router.get('/', roleCheck(['admin', 'principal', 'teacher', 'hr', 'accountant']), getAllClassrooms);
router.get('/:id', roleCheck(['admin', 'principal', 'teacher', 'hr', 'accountant']), getClassroomById);
router.put('/:id', allowClassroomManagers(false), updateClassroom);
router.put('/:id/homeroom-teacher', allowClassroomManagers(true), assignHomeroomTeacher);
router.patch('/:id/homeroom-teacher', allowClassroomManagers(true), assignHomeroomTeacher);
router.delete('/:id', allowClassroomManagers(false), deleteClassroom);

module.exports = router;
