/* eslint-disable no-undef */
(function initKindexaTerminologyGlossary(root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KindexaTerminologyGlossary = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function buildGlossary() {
  'use strict';

  /**
   * @fileoverview [P3-1] Bảng Thuật ngữ Chuẩn hóa Toàn Hệ thống Kindexa (theo quyết định nghiệp vụ A7).
   *
   * 1. Đơn vị trực thuộc trường: "Cơ sở" / "Đa cơ sở" (thay cho "Phân hiệu", "Đa phân hiệu").
   * 2. Chứng từ thu học phí học sinh: "Phiếu học phí" (thay cho "Hóa đơn" / "Hóa đơn học phí").
   * 3. Định danh đăng nhập: "Tài khoản" (thay cho "Account", "TK" trên tiêu đề, thẻ và nút bấm).
   * 4. Chức danh lãnh đạo & điều phối chuyên môn:
   *    - `vice_principal` -> "Phó Hiệu trưởng" (thay cho "Phó phụ trách").
   *    - `general_supervisor` / `head_teacher` / `youth_leader` -> "Quản lý chuyên môn" (thay cho "Tổng phụ trách").
   */

  const KINDEXA_STANDARD_TERMINOLOGY = Object.freeze({
    branchUnit: {
      canonical: 'Cơ sở',
      multiCanonical: 'Đa cơ sở',
      deprecatedAliases: ['Phân hiệu', 'Đa phân hiệu', 'Chi nhánh']
    },
    tuitionDocument: {
      canonical: 'Phiếu học phí',
      deprecatedAliases: ['Hóa đơn', 'Hóa đơn học phí']
    },
    accountEntity: {
      canonical: 'Tài khoản',
      deprecatedAliases: ['Account', 'ACCOUNT', 'TK']
    },
    vicePrincipalTitle: {
      canonical: 'Phó Hiệu trưởng',
      deprecatedAliases: ['Phó phụ trách', 'Phó phụ trách / Phó Hiệu trưởng']
    },
    academicSupervisorTitle: {
      canonical: 'Quản lý chuyên môn',
      deprecatedAliases: ['Tổng phụ trách', 'Quản lý Chuyên môn / Tổng phụ trách']
    }
  });

  return {
    KINDEXA_STANDARD_TERMINOLOGY
  };
});
