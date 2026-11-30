import api from './axiosConfig';

/**
 * Truy xuất toàn bộ Hồ sơ cá nhân, thông tin công vụ HR, lớp phụ trách & lịch sử lương của tài khoản đang đăng nhập.
 */
export const getMyPersonalProfile = () => api.get('/auth/me/profile');

/**
 * Lưu cập nhật thông tin Hồ sơ cá nhân (liên hệ, ngày sinh, gia đình, ngân hàng nhận lương & pháp lý nếu có quyền).
 */
export const updateMyPersonalProfile = (payload) => api.put('/auth/me/profile', payload);

/**
 * Đổi mật khẩu bảo mật của tài khoản đang đăng nhập.
 */
export const changeMyAccountPassword = (payload) => api.post('/auth/me/password', payload);

