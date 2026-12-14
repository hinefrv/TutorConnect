# SRS TutorConnect (bản tổng hợp, 12/2026)

Mô tả hệ thống **như đã xây**. Yêu cầu chi tiết phần gia đình: [SRS_Phase4_Family_Access.md](SRS_Phase4_Family_Access.md). Lộ trình và kết quả từng giai đoạn: [Master Plan](../TUTORCONNECT_MASTER_PLAN.md).

## Phạm vi
Nền tảng gia sư 1-kèm-1: tìm và đặt gia sư, học, ghi lại buổi học, ôn tập, gia đình theo dõi, quản trị. Ngoài phạm vi: cổng thanh toán thật, gọi video tích hợp, ứng dụng di động, triển khai cloud.

## Tác nhân
Khách, học viên, phụ huynh, gia sư, admin.

## Yêu cầu chức năng
| Mã | Yêu cầu |
|---|---|
| FR-01 | Đăng ký, xác minh email, đăng nhập, đặt lại mật khẩu |
| FR-02 | Gia sư nộp hồ sơ và giấy tờ; admin duyệt hoặc từ chối |
| FR-03 | Tìm, lọc, xem gia sư và lịch trống |
| FR-04 | Đặt, xác nhận, từ chối, huỷ, đổi lịch, hoàn thành; không trùng giờ |
| FR-05 | Thanh toán mô phỏng, giữ và nhả tiền, hoàn tiền, ví, rút tiền, phí nền tảng cấu hình được |
| FR-06 | Chương trình nhiều buổi, lộ trình, bài tập, kiểm tra, tiến độ |
| FR-07 | Đồng ý ghi âm, ghi/tải âm thanh, chép lời tiếng Việt chạy local, sửa bản chép lời |
| FR-08 | Tóm tắt AI có trích dẫn, gia sư duyệt trước khi công bố |
| FR-09 | Hỏi đáp theo nguồn, quiz, flashcard, sơ đồ tư duy, kế hoạch ôn |
| FR-10 | Liên kết phụ huynh có xác minh, chia sẻ theo phạm vi, thu hồi |
| FR-11 | Nhắn tin, thông báo, đánh giá |
| FR-12 | Quản trị theo [admin.md](admin.md), có nhật ký |

## Yêu cầu phi chức năng
| Mã | Yêu cầu | Trạng thái kiểm chứng |
|---|---|---|
| NFR-01 | Quyền kiểm tra ở backend cho mọi truy cập dữ liệu | e2e |
| NFR-02 | Nội dung riêng không public, admin không đọc mặc định | e2e |
| NFR-03 | API key chỉ ở backend | rà mã và Git |
| NFR-04 | Dùng được từ 320px đến 1920px, điều hướng bàn phím | Playwright trên Edge; chưa thử thiết bị cảm ứng thật, trình đọc màn hình |
| NFR-05 | Restart không mất tác vụ; mất DB thì phục hồi tự động | e2e và thử tay |
| NFR-06 | Chi phí AI có hạn mức và trần ngân sách | e2e |
| NFR-07 | WER tiếng Việt dưới 10% | xem apps/stt/README.md; chưa đo trên bản ghi lớp học thật |
