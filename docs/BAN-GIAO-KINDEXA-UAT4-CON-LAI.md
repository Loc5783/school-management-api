# Kindexa · Bàn giao & Trạng thái đóng các mục sau chạy thử bếp ăn lần 4

Ngày 14/12/2026 · Hợp nhất nhánh `Khoa` + `Loc` chuẩn bị lên `main`.

Nguồn đối chiếu là báo cáo chạy thử ngày 13/12/2026, bản web `index-PjF9gHZl`. P01–P12 theo thứ tự trang 11–12. K, D, H và R là mã theo dõi nội bộ cho các phần khác của báo cáo.

## 1. P06 — ĐÃ ĐÓNG: Thống nhất trạng thái khi từ chối / chấp nhận món thay thế

- Đã đồng bộ hàm `computeConflictResolvedFlag` và `matchSafeReplacement` tại `backend/src/services/nutritionService.js` dùng chung 100% giữa kiểm tra thực đơn tuần (`checkAllergyAndDiseaseConflicts`) và khay ăn ngày (`evaluateDayStudentMealConflicts`).
- Khi phương án thay thế bị từ chối (khác nhóm thực phẩm, vi phạm dị nguyên khác / độ mềm của trẻ, hoặc trỏ tới ID món không tồn tại trong danh mục — kể cả với bản ghi cũ chỉ gắn theo dị nguyên thiếu `dishId`): cả tuần và ngày đều trả về `resolved: false`, `replacementSelectionState: 'rejected'`, `replacementDishId: null`, `replacementDishName: ''` kèm lý do chi tiết trong `replacementSafetyIssue`.
- Phân biệt tường minh 3 trạng thái: `unselected` (chưa chọn), `rejected` (đã chọn nhưng bị loại) và `accepted` (thay thế hợp lệ, tự động trừ nguyên liệu món gốc và cộng nguyên liệu món thay thế khi đi chợ).
- Đã kích hoạt và vượt qua toàn bộ phép kiểm tra trong `backend/tests/kitchenUat4Fixes.test.js` (`31/31` PASS, bao gồm `expect(tray.conflicts[0].resolved).toBe(false)`).

## 2. Chưa đủ bằng chứng để đóng các mục trong PDF

Các dòng sau là việc cần xác minh, không phải lỗi đã tái hiện trên bản mới. Ghi lại phiên bản, vai trò, đầu vào và kết quả từng ca trước khi quyết định sửa.

| Mã · trang PDF | Cần xác minh | Tiêu chí nghiệm thu |
|---|---|---|
| P03 · 8, 11 | Chính sách 2FA Quản trị Tổng | Đã chốt theo quyết định sản phẩm: mặc định hiển thị cảnh báo nhắc bật 2FA (không chặn cứng API quản trị); hỗ trợ cờ tùy chọn `SUPERADMIN_ENFORCE_2FA=true` khi cần khóa cứng. |
| K02–K04 · 4–6 | Lô cùng hạn, hoàn kho sát hạn, thiếu nhà cung cấp đúng nhóm | So trạng thái sau xuất và hoàn, kiểm tra cảnh báo lô sát hạn. Khi không có đối tác đúng nhóm, không tự gán nhà cung cấp rau cho gạo, dầu, sữa. |
| K05, K07, R02–03 · 4–6, 12 | Kiểm thực, bảo dưỡng, lưu mẫu và đối soát | Chạy trọn ngày với nhiều vai trò. Đối chiếu 15 mặt hàng với lô và sổ chi, lịch bảo dưỡng, hủy mẫu sau 24 giờ, xác nhận suất và ghi nhận đồ chín thừa. |
| D01–D03, D06 · 9–10 | Nguyên liệu tự khai, món trộn, đơn vị | Kiểm tra đủ 12 chỉ số khi tạo và sửa, lươn và bún riêu trộn, dị nguyên sau lưu. Nước mắm 3 ml đã qua, 3 g khác đơn vị. Kiểm tra hướng dẫn UI và tổng natri. |
| D07–D09 · 10 | Duyệt thực đơn lớp và toàn trường | Thử cùng món và hồ sơ dị ứng, gồm cả khay riêng. Kiểm tra vi chất, natri và lý do duyệt khi lặp món. Đã chặn 2.866 kcal và chặn duyệt 488 kcal khi thiếu giải trình trong ca local. |
| D11 · 4 | Rau trộn vừng bị báo sai ăn chay | Thử với công thức không chứa động vật. Cấu hình rong biển theo trường đã có test cả hai giá trị, mặc định false. |
| D12–D14 · 8–11 | Nguồn dữ liệu, chuẩn tuổi và chế độ bữa | Đối chiếu 160/161 nguyên liệu theo phiên bản, nguồn chỉ số, chuẩn có và không ăn sáng. Hai quyết định 3958 và 4280 đã có nguồn, chưa đối chiếu phụ lục để áp định mức. Nhập tệp, lịch sử phiên bản và mở rộng cấp học là đề xuất cần chốt phạm vi. |
| H01–H06 · 7–8 | Lỗi cũ và quyền riêng tư | Xác nhận tích hợp máy quét, lưu đồng ý phụ huynh, trường xem lý do hỗ trợ, giao diện tạo phân hiệu, CSP và quyền xem thông tin sức khỏe. Dùng dữ liệu giả lập. |

## 3. Theo dõi riêng ngoài 12 mục ưu tiên

K06 là lỗi phát hiện thêm sau báo cáo. Đã có test lưu giao dịch kho khi chốt ngày. Cần kiểm tra lại quy trình đủ sáu lớp có xuất, hoàn, giao nhận và giải trình, đọc lại chứng từ, không còn lỗi `stockTransactions.0`.

## 4. Bằng chứng kiểm thử bản bàn giao

- 7 bộ Jest liên quan đạt 73/73. Phép kiểm tra bổ sung P06 ở mục 1 chạy riêng và thất bại.
- Toàn backend có 1.213 test qua, 68 lỗi trên 1.281 test. Không thấy tên test lỗi mới so với lượt chạy 2e1585b. Bản so sánh thiếu một số tài nguyên frontend và connector nên không coi là hai môi trường hoàn toàn tương đương.
- ESLint và Vite build thành công. Chưa nghiệm thu toàn bộ giao diện và môi trường online.
