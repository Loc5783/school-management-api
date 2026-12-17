/**
 * @fileoverview Tầng API cho module Quản trị Đa trường & Mở nhanh Phân hiệu (`frontend/src/modules/multi-school`).
 * Mọi lời gọi HTTP đều đi qua `api/multiSchool` (sử dụng `axiosConfig.js` chuẩn của hệ thống).
 */
import {
  createSuperAdminSchoolCampus,
  deleteSuperAdminSchoolCampus,
  getSuperAdminSchoolCampuses,
  setSuperAdminSchoolCampusLock
} from '../../../api/multiSchool';

export {
  createSuperAdminSchoolCampus,
  deleteSuperAdminSchoolCampus,
  getSuperAdminSchoolCampuses,
  setSuperAdminSchoolCampusLock
};
