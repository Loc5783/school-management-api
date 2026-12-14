# Kindexa · Bàn giao các mục còn mở sau chạy thử bếp ăn lần 4

Ngày 14/12/2026 · Nhánh Loc · Bản sửa tiếp theo sau `842f81a`.

Nguồn đối chiếu là báo cáo chạy thử ngày 13/12/2026, bản web `index-PjF9gHZl`. P01–P12 theo thứ tự trang 11–12. K, D, H và R là mã theo dõi nội bộ cho các phần khác của báo cáo. Kết quả local không xác nhận phiên bản đang triển khai.

## 1. P06 — Còn thiếu trạng thái khi từ chối món thay thế

**Ưu tiên xử lý trước khi nghiệm thu.** Đã chặn sữa hạt óc chó đổi thành bánh flan ở thực đơn tuần và khay ngày. Kế hoạch đi chợ không cộng nguyên liệu flan. Vấn đề còn lại là dữ liệu trả về giữa hai bước không đồng nhất.

| Tình huống | Bằng chứng | Điều kiện đóng |
|---|---|---|
| Khay ngày thiếu trạng thái | [Kết quả tuần](../backend/src/services/nutritionService.js#L779) có `resolved: false`. [Kết quả ngày](../backend/src/services/nutritionService.js#L1144) bỏ trường này. Phép thử độc lập nhận `undefined`. | Thống nhất trạng thái tuần và ngày. Khi từ chối phải có `resolved: false`, ID null, tên rỗng và lý do. Kiểm tra thêm trường hợp thay thế hợp lệ. |
| Phương án cũ chỉ gắn theo dị nguyên | Qua [đọc mã](../backend/src/services/nutritionService.js#L595), nhánh thiếu dishId bỏ qua món sai nhóm mà không ghi lý do. Chưa thử xuyên suốt trên giao diện. | Thử bản ghi cũ sai nhóm và thiếu món trong danh mục. Phân biệt chưa chọn với đã chọn nhưng bị loại. Kiểm tra khay ngày và số lượng nguyên liệu gốc, nguyên liệu thay thế. |

Tái hiện trên MongoDB tạm bằng ca P06 (a, b, c, e) trong [kitchenUat4Fixes.test.js](../backend/tests/kitchenUat4Fixes.test.js#L502). Sau khi xác nhận có khay, thêm kiểm tra sau vào bài test rồi chạy lại. Bản bàn giao chưa đưa phép kiểm tra bổ sung này vào bộ test chính.

```js
expect(tray.conflicts[0].resolved).toBe(false);
```

## 2. Chưa đủ bằng chứng để đóng các mục trong PDF

Các dòng sau là việc cần xác minh, không phải lỗi đã tái hiện trên bản mới. Ghi lại phiên bản, vai trò, đầu vào và kết quả từng ca trước khi quyết định sửa.

| Mã · trang PDF | Cần xác minh | Tiêu chí nghiệm thu |
|---|---|---|
| P03 · 8, 11 | Xác thực hai lớp trên môi trường triển khai | Xác nhận trạng thái thật và chính sách bắt buộc. Local đã chặn API quản trị khi chưa thiết lập và bật chính sách. Không tắt bảo mật để thử trên hệ thống thật. |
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
