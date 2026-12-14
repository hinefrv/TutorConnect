# Admin Workspace: module và khả năng quản trị

| Module trong mã | Trang | Admin làm được | Còn thiếu |
|---|---|---|---|
| Tổng quan | `/admin/dashboard` | số liệu thật, việc chờ xử lý | biểu đồ theo thời gian |
| Người dùng (Member, Student, Phụ huynh) | `/admin/users` | tìm, lọc theo vai trò/trạng thái/nhóm, phân trang, khoá, mở khoá | sửa hồ sơ, xuất hoặc xoá dữ liệu theo yêu cầu, tạo admin |
| Gia sư, giấy tờ | `/admin/tutors` | xem hồ sơ và giấy tờ (có nhật ký), duyệt, từ chối kèm lý do | thu hồi xác minh đã duyệt ngoài việc khoá tài khoản |
| Quan hệ gia đình | `/admin/family` | xác minh/từ chối liên kết, thu hồi, sửa ngày sinh, chính sách, yêu cầu hỗ trợ | tự ý tạo liên kết (cố ý không có) |
| Đăng ký học | `/admin/enrollments` | xem | phân trang (tối đa 500), thao tác |
| Môn học, chương trình | `/admin/programs` | thêm/sửa môn, lưu trữ chương trình, huỷ đăng ký, xử lý tranh chấp, chính sách | — |
| Lịch đặt | `/admin/bookings` | lọc, phân trang, chi tiết, huỷ | đổi giờ hộ |
| Thanh toán, hoàn tiền, ví, rút tiền | `/admin/payments` | lọc, hoàn tiền, xử lý/từ chối rút tiền | đối soát cổng thật (chỉ có MOCK) |
| Phí nền tảng | `/admin/system` | đặt 0–50%, áp cho giao dịch mới | lịch sử phí theo thời gian (có trong nhật ký) |
| Bản ghi, Speech-to-Text | `/admin/recordings` | trạng thái, dung lượng, thời hạn lưu, chạy lại, huỷ | nghe hoặc đọc nội dung (cố ý không có) |
| AI | `/admin/ai` | mô hình, công tắc, hạn mức, ngân sách, token, chi phí, lỗi, độ trễ, hàng đợi, chỉ mục | xem nội dung (cố ý không có), báo cáo nội dung sai |
| Đánh giá | `/admin/reviews` | ẩn kèm lý do, khôi phục | người dùng tự báo cáo vi phạm |
| Hệ thống | `/admin/system` | sức khoẻ DB/STT/Redis/AI/email, hàng đợi, lưu trữ, lỗi 5xx và đăng nhập hỏng, gửi thông báo | chế độ bảo trì, cảnh báo tự động, sao lưu từ giao diện |
| Nhật ký | `/admin/audit` | lọc, phân trang | xuất tệp |
| Tin nhắn | — | không truy cập (cố ý) | xử lý khiếu nại về tin nhắn |
| Bài tập, kiểm tra, báo cáo học tập | `/admin/programs` | số liệu vận hành, tranh chấp | đọc bài làm (cố ý không có) |

Khiếu nại tổng quát/ticket hỗ trợ chưa được xây, ngoài tranh chấp chương trình học và yêu cầu hỗ trợ gia đình.
