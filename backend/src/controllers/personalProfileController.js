'use strict';

/**
 * @fileoverview Controller Hồ sơ Cá nhân (`/api/auth/me/profile`).
 * Tiếp nhận HTTP request đọc & cập nhật thông tin cá nhân của tài khoản đang đăng nhập.
 */

const {
  getMyPersonalProfile,
  updateMyPersonalProfile
} = require('../services/personalProfileService');

const getMyProfile = async (req, res) => {
  try {
    const data = await getMyPersonalProfile(req);
    return res.status(200).json({
      success: true,
      message: 'Lấy hồ sơ cá nhân thành công',
      data
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Không thể tải hồ sơ cá nhân'
    });
  }
};

const updateMyProfile = async (req, res) => {
  try {
    const data = await updateMyPersonalProfile(req, req.body || {});
    return res.status(200).json({
      success: true,
      message: 'Đã lưu cập nhật hồ sơ cá nhân thành công',
      data
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Không thể lưu cập nhật hồ sơ cá nhân'
    });
  }
};

module.exports = {
  getMyProfile,
  updateMyProfile
};

