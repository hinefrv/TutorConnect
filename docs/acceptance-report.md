# Báo cáo nghiệm thu TutorConnect — 14/12/2026

Kết luận ngắn: các luồng chính chạy được và có kiểm thử trên máy phát triển. **Chưa đủ điều kiện vận hành thật**: thanh toán mô phỏng, chưa thẩm định pháp lý, chưa đo chất lượng AI, chưa chạy Docker/CI.

## Bằng chứng kiểm thử

| Kiểm tra | Kết quả |
|---|---|
| Unit API (Jest) | 24 bộ, 140/140 |
| E2E API trên PostgreSQL thật; ASR, embedding, Claude giả | 11 bộ, 103/103 |
| Trong đó hành trình khách → member → đặt lịch → xác nhận → thanh toán → buổi học → đồng ý → chép lời → AI (có lỗi rồi thử lại) → công bố → quiz → phụ huynh → admin → huỷ, hoàn tiền, truy cập trái phép | 9/9 bước |
| Đồng thời: một slot, trùng giờ, bấm thanh toán nhiều lần, rút quá số dư | 4/4 |
| Trình duyệt Edge: mọi trang của 4 không gian ở 320, 768, 1440, 1920px (tràn ngang, tên điều khiển, vùng bấm 24px, focus bàn phím, lỗi console) | 4/4 |
| Unit Python (STT) | 5 ca, 1 bỏ qua vì thiếu tệp âm thanh |
| ESLint | API sạch; web 0 lỗi, 2 cảnh báo cũ |
| TypeScript, build API và web | đạt |
| Quét khoá bí mật trong tệp được Git theo dõi và chưa theo dõi | không thấy |
| Sao lưu rồi phục hồi database thử | khớp số dòng và tổng tiền |
| Hiệu năng, mất kết nối database | [operations.md](operations.md) |

## Đã hoàn thành trong Phase 7
- **Lỗi nghiêm trọng đã sửa:** giấy tờ KYC và tệp đính kèm tin nhắn từng tải được không cần đăng nhập; tệp tải lên có thể chạy script (XSS).
- **Bảo mật khác:** giới hạn tần suất cho refresh và mã xác minh; không còn tin `x-forwarded-for`; socket từ chối tài khoản bị khoá; đăng nhập không lộ trạng thái tài khoản; header bảo vệ cho web; log không ghi query string; nâng Next.js và thư viện.
- **Đồng thời:** thanh toán bấm nhiều lần từng trả lỗi 500; hoàn tiền đồng thời có thể làm ví âm.
- **Admin:** phân trang và lọc thật; kiểm duyệt đánh giá; trang hệ thống, thông báo, phí nền tảng.
- **Tài liệu, DevOps:** bộ tài liệu trong `docs/`, trang `/privacy`, Dockerfile, Compose, GitHub Actions.
- **Learning Workspace:** học viên và phụ huynh dùng chung trang, component, API và `learnerCapabilities()`.

## Chưa kiểm chứng
- Docker Compose, Dockerfile, GitHub Actions: đã viết, chưa chạy lần nào.
- Chất lượng tóm tắt, câu trả lời, câu hỏi của Claude thật; tiêu chí ≥ 95% đáp án đúng **chưa đạt** vì chưa đo. Chi phí, độ trễ thật.
- WER trên bản ghi lớp học thật.
- Thiết bị cảm ứng thật, trình duyệt khác Edge, trình đọc màn hình, độ tương phản.
- Tốc độ tải trang (Web Vitals), upload lớn, tải cao kéo dài.
- Dựng từ máy sạch; phục hồi sao lưu kèm thư mục tệp riêng tư.
- Pháp lý: xem [privacy-and-consent.md](privacy-and-consent.md).

## Lỗi và tồn đọng đã biết
- Thời gian lưu trong database bị lệch 7 giờ so với giờ thực.
- Thư viện `pg` cảnh báo truy vấn chồng trên một kết nối (sẽ thành lỗi ở `pg` 9).
- `npm audit`: 3 mức cao trong chuỗi công cụ Prisma CLI, chưa có bản sửa không phá vỡ.
- Tìm gia sư theo chữ chậm khi nhiều người dùng đồng thời (p95 khoảng 1,4 giây với 500 gia sư).
- Chưa có Content-Security-Policy đầy đủ cho script.
- Khoá tài khoản không ngắt socket đang mở.
- Danh sách đăng ký học của Admin chưa phân trang.
- Hạn mức trợ lý học tập tính cả câu hỏi thường của người có dữ liệu học tập.
- Học liệu, nhật ký, ghi chú được gửi cho Claude khi ôn tập mà không hỏi đồng ý riêng.

## Giới hạn hệ thống
- Thanh toán chỉ mô phỏng.
- Không tự xoá tài khoản, không xuất dữ liệu; không chế độ bảo trì; Admin và Super Admin cùng quyền; không cảnh báo tự động; không log có cấu trúc.
- Người dùng không báo cáo được nội dung; không có hệ thống khiếu nại chung.
- Phụ huynh không đặt hay thanh toán thay con đã có tài khoản.
- Chống trùng lịch bằng khoá ở ứng dụng, không phải ràng buộc database.
- Không pgvector; không đọc PDF ảnh quét, PowerPoint.
- Phase 5: chưa tạm dừng khoá, nhắc lịch, trả góp, xử lý xung đột hàng loạt.
- **Phase 0 và Phase 7 chưa đạt hết tiêu chí trong Master Plan**: thiếu dựng từ máy sạch, xuất/xoá dữ liệu, bảo trì, phân cấp Admin.
