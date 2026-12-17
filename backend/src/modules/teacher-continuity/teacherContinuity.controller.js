'use strict';

/**
 * @fileoverview Controller mỏng (`<= 150 dòng`) cho Module Cảnh báo Giáo viên Nghỉ làm & Xử lý Thiếu Dữ liệu Lớp học.
 */

const {
  assertTenantContext,
  buildTenantFilter
} = require('../../services/tenantFilterService');
const { resolveEffectiveReadCampus } = require('../../services/campusScopeService');
const {
  getTeacherClassroomIds,
  hasSchoolWideReadAccessAsync
} = require('../../services/schoolDataAccessService');
const { getWorkDate, isValidWorkDate } = require('../../utils/dateHelpers');
const { analyzeClassroomContinuity } = require('./services/classroomDataContinuity.service');
const { reconcileMissingClassroomTeacherData } = require('./services/classroomDataReconcile.service');

const sendControllerError = (res, error, fallbackMessage) => {
  const status =
    error?.statusCode ||
    (error?.name === 'InvalidTenantContextError' ? 403 : 500);
  return res.status(status).json({
    success: false,
    message: status < 500 ? error.message : fallbackMessage
  });
};

/**
 * GET /overview — Tổng hợp cảnh báo giáo viên nghỉ làm, lớp khuyết GVCN, lớp trống GV & dữ liệu mồ côi.
 */
const getContinuityOverview = async (req, res) => {
  try {
    assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const rawDate = typeof req.query?.date === 'string' && req.query.date.trim() ? req.query.date.trim() : getWorkDate();
    if (!isValidWorkDate(rawDate)) {
      return res.status(422).json({ success: false, message: 'Ngày tra cứu không hợp lệ (YYYY-MM-DD).' });
    }

    const role = req.user?.role;
    const hasWideAccess =
      ['admin', 'principal', 'hr'].includes(role) ||
      (role === 'teacher' && (await hasSchoolWideReadAccessAsync(req.user, req)));

    let restrictClassroomIds = null;
    if (!hasWideAccess) {
      if (role !== 'teacher') {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền xem chẩn đoán nhân sự lớp học.' });
      }
      restrictClassroomIds = await getTeacherClassroomIds(req.user, req);
    }

    const targetCampus = resolveEffectiveReadCampus(req, req.query?.campusCode || req.query?.campus);
    const report = await analyzeClassroomContinuity({
      tenantFilter,
      targetCampus,
      dateKey: rawDate,
      restrictClassroomIds
    });

    return res.json({
      success: true,
      message: 'Tải báo cáo liên tục giáo viên lớp học thành công.',
      data: report
    });
  } catch (error) {
    return sendControllerError(res, error, 'Không thể tải báo cáo cảnh báo giáo viên lớp học.');
  }
};

/**
 * POST /reconcile — Làm sạch tham chiếu giáo viên thiếu/mồ côi và (tùy chọn) đôn GV phụ lên làm GV Chủ nhiệm.
 */
const reconcileContinuityData = async (req, res) => {
  try {
    const tenantCtx = assertTenantContext(req);
    const tenantFilter = buildTenantFilter(req, { throwOnInvalid: true });
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};

    const result = await reconcileMissingClassroomTeacherData({
      req,
      tenantFilter,
      tenantId: tenantCtx.tenantId || req.user?.tenantId || null,
      classroomId: body.classroomId || null,
      promoteTeacherId: body.promoteTeacherId || null,
      autoPromoteSupport: body.autoPromoteSupport === true
    });

    const summaryMsg = result.promotedCount > 0
      ? `Đã bổ nhiệm GV phụ tiếp quản Chủ nhiệm cho ${result.promotedCount} lớp và chuẩn hóa ${result.reconciledCount} hồ sơ lớp.`
      : result.reconciledCount > 0
        ? `Đã làm sạch tham chiếu giáo viên thiếu/mồ côi và đồng bộ sĩ số cho ${result.reconciledCount} lớp học.`
        : 'Dữ liệu giáo viên các lớp đã đồng bộ sạch sẽ, không phát hiện tham chiếu lỗi.';

    return res.json({
      success: true,
      message: summaryMsg,
      data: result
    });
  } catch (error) {
    return sendControllerError(res, error, 'Không thể xử lý đồng bộ dữ liệu giáo viên lớp học.');
  }
};

module.exports = {
  getContinuityOverview,
  reconcileContinuityData
};
