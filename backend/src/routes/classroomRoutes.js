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

const router = express.Router();

const allowClassroomManagers = (includeHr = false) => (req, res, next) => {
  const role = req.user?.role;
  const position = String(req.user?.employeeInfo?.position || '').trim().toLowerCase();
  const isSupervisor = role === 'teacher' && ['youth_leader', 'general_supervisor'].includes(position);
  const allowedBase = includeHr ? ['admin', 'principal', 'hr'] : ['admin', 'principal'];
  if (allowedBase.includes(role) || isSupervisor) {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: 'Chỉ Quản trị trường, Ban Giám hiệu hoặc Tổng phụ trách mới có quyền quản lý khung lớp học.'
  });
};

router.use(auth);

router.get('/teacher-candidates', allowClassroomManagers(true), listTeacherCandidates);
router.post('/', allowClassroomManagers(false), createClassroom);
router.get('/', roleCheck(['admin', 'principal', 'teacher', 'hr']), getAllClassrooms);
router.get('/:id', roleCheck(['admin', 'principal', 'teacher', 'hr']), getClassroomById);
router.put('/:id', allowClassroomManagers(false), updateClassroom);
router.put('/:id/homeroom-teacher', allowClassroomManagers(true), assignHomeroomTeacher);
router.patch('/:id/homeroom-teacher', allowClassroomManagers(true), assignHomeroomTeacher);
router.delete('/:id', allowClassroomManagers(false), deleteClassroom);

module.exports = router;
