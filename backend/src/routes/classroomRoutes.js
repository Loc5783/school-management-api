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

router.use(auth);

router.get('/teacher-candidates', roleCheck(['admin', 'principal', 'hr']), listTeacherCandidates);
router.post('/', roleCheck(['admin', 'principal']), createClassroom);
router.get('/', roleCheck(['admin', 'principal', 'teacher', 'hr']), getAllClassrooms);
router.get('/:id', roleCheck(['admin', 'principal', 'teacher', 'hr']), getClassroomById);
router.put('/:id', roleCheck(['admin', 'principal']), updateClassroom);
router.put('/:id/homeroom-teacher', roleCheck(['admin', 'principal', 'hr']), assignHomeroomTeacher);
router.patch('/:id/homeroom-teacher', roleCheck(['admin', 'principal', 'hr']), assignHomeroomTeacher);
router.delete('/:id', roleCheck(['admin', 'principal']), deleteClassroom);

module.exports = router;
