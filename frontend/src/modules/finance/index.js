/**
 * Public Facade (Cổng giao tiếp duy nhất) của Module Tài chính & Học phí (`frontend/src/modules/finance`).
 * Xuất các hộp thoại nghiệp vụ Thu học phí và Điều chỉnh / Hoàn phí chuẩn hóa cho trang quản lý tài chính.
 */
export { default as TuitionPaymentModal } from './components/TuitionPaymentModal';
export { default as TuitionAdjustmentModal } from './components/TuitionAdjustmentModal';

export const FINANCE_MODULE_KEY = 'finance';
