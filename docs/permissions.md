# Ma trận phân quyền

Vai trò tài khoản: `STUDENT`, `TUTOR`, `ADMIN`, `SUPER_ADMIN`. Hai vai trò admin hiện có **quyền như nhau**. "Member", "Student", "Parent" là trạng thái suy ra từ đăng ký học và liên kết, không phải vai trò. Quyền cổng của từng route: [api.md](api.md).

## Dữ liệu của một người học (`apps/api/src/access/access-policy.ts`)

| Quan hệ | Xem lịch, nhật ký | Đặt lịch, học | Bản ghi, chép lời | Xem thanh toán | Thanh toán |
|---|---|---|---|---|---|
| Chính người học | có | có | có | có | có |
| Người quản lý, con chưa có tài khoản | có | có | có | có | có |
| Người quản lý, con đã có tài khoản | có | không | có | có | không |
| Người được cấp `VIEW` | có | không | nếu được chia sẻ `recordings` | nếu được chia sẻ `payments` | không |
| Người được cấp `MANAGE` | có | có | có | có | có |
| Người khác | không | không | không | không | không |

Người theo dõi đọc bản ghi còn phụ thuộc chính sách `followerRecordings` của Admin, và mỗi lượt mở được ghi lại. Luồng liên kết gia đình hiện chỉ cấp `VIEW`. Trang `/bookings` và `/payments` hiển thị dữ liệu của chính tài khoản; phụ huynh xem dữ liệu của con trong Learning Workspace.

## Theo đối tượng

| Đối tượng | Học viên | Gia sư | Phụ huynh (VIEW) | Admin |
|---|---|---|---|---|
| Lịch đặt | của mình | của mình | của con | xem tất cả, huỷ |
| Âm thanh, bản chép lời | buổi của mình | buổi mình dạy | nếu được chia sẻ | **không**; chỉ trạng thái, chạy lại, huỷ |
| Ghi chú riêng | chỉ ghi chú của mình | chỉ ghi chú của mình | không sửa | không |
| Nhật ký đã công bố | đọc | soạn, công bố | đọc | không đọc nội dung |
| Bài kiểm tra | làm | soạn, chấm | xem kết quả | không làm thay |
| Giấy tờ xác minh | — | của mình | — | đọc, có nhật ký |
| Tin nhắn, tệp đính kèm | cuộc trò chuyện của mình | như học viên | như học viên | không |
| Đánh giá | viết sau buổi học | đọc | — | ẩn, khôi phục |
| Thanh toán, ví | của mình | ví của mình | nếu được chia sẻ | xem, hoàn tiền, xử lý rút |
| Cấu hình hệ thống, AI | — | — | — | có |

## Cổng bảo vệ

JWT access token (ngắn hạn) và refresh token xoay vòng trong cookie `httpOnly`; yêu cầu dùng cookie phải kèm CSRF token. `RolesGuard` chặn theo vai trò; quyền trên bản ghi kiểm tra trong service. Kiểm thử IDOR nằm trong `apps/api/test/*.e2e-spec.ts`.
