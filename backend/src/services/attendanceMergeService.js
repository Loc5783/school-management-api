const { recalculateAttendanceForDate } = require('./attendanceCalculationService');

// Compatibility entry point for existing callers.
const mergeAttendanceForDate = (date, actorId = null, context = null) =>
  recalculateAttendanceForDate(date, actorId, context);

module.exports = { mergeAttendanceForDate };
