# SRS bổ sung – Phase 4: Truy cập học tập của gia đình

Phiên bản 1.0 · 14/12/2026 · Bổ sung cho `SRS_TutorBookingPlatform_v1.0.docx` (tệp gốc đã bị gỡ khỏi nhánh ở commit `1cf48bb`, còn trong lịch sử Git).

## 1. Phạm vi

Phụ huynh và học viên dùng chung một Learning Workspace (cùng layout, đường dẫn, thành phần và dữ liệu). Không có vai trò "phụ huynh" và không có dashboard riêng: phụ huynh là tài khoản `STUDENT` bình thường có liên kết (`AccessGrant` mức `VIEW`) tới hồ sơ người học. Liên kết không trao quyền làm thay người học.

## 2. Tác nhân

| Tác nhân | Mô tả |
| --- | --- |
| Người học | Có tài khoản và hồ sơ người học của mình |
| Người theo dõi | Phụ huynh, người giám hộ hoặc người thân được liên kết |
| Quản trị viên | Xác minh, gỡ liên kết, xử lý yêu cầu, đặt chính sách |

## 3. Yêu cầu chức năng

| Mã | Yêu cầu |
| --- | --- |
| FAM-01 | Người học khai ngày sinh một lần trước khi có liên kết; sửa phải qua quản trị viên, có lý do |
| FAM-02 | Từ đủ 18 tuổi là trưởng thành, dưới 18 là chưa thành niên |
| FAM-03 | Lời mời hai chiều: người học mời người theo dõi, hoặc người lớn xin theo dõi. Lời mời gắn với một địa chỉ email, có hạn, dùng một lần |
| FAM-04 | Chỉ tài khoản đã xác minh email đúng địa chỉ được mời mới chấp nhận hoặc từ chối được. Người gửi không biết địa chỉ đó có tài khoản hay không |
| FAM-05 | Chỉ phía người học chọn phạm vi chia sẻ thêm: bản ghi và bản chép lời; học phí. Lịch học và nhật ký đã công bố luôn đi kèm liên kết |
| FAM-06 | Liên kết với người chưa thành niên chỉ có hiệu lực sau khi quản trị viên xác minh và ghi căn cứ |
| FAM-07 | Người trưởng thành đổi phạm vi và gỡ liên kết bất kỳ lúc nào. Người chưa thành niên có tài khoản chỉ được mở rộng, không tự thu hẹp hay gỡ; gửi yêu cầu hỗ trợ |
| FAM-08 | Người theo dõi luôn tự ngừng theo dõi được |
| FAM-09 | Thu hồi có hiệu lực ngay ở yêu cầu kế tiếp, kể cả đường dẫn âm thanh đã mở |
| FAM-10 | Một người theo dõi nhiều người học và chuyển người đang xem ngay trên workspace |
| FAM-11 | Người học xem được ai đang theo dõi và nhật ký cấp quyền, đổi phạm vi, mở bản ghi (gộp mỗi giờ) |
| FAM-12 | Báo cáo tuần, tháng, theo môn lấy từ lịch học và nhật ký **đã công bố**; không gọi dịch vụ AI khi xem; có tải `.md` và in/lưu PDF |
| FAM-13 | Người theo dõi được thông báo khi gia sư công bố nhật ký |

## 4. Quyền của người theo dõi

| Nội dung | Được xem | Được thao tác |
| --- | --- | --- |
| Tổng quan, lịch, gia sư, lịch sử | Có | Không đặt, huỷ, thanh toán |
| Nhật ký, tóm tắt, nhận xét, bài tập, kế hoạch đã công bố | Có | Không |
| Bản ghi và bản chép lời | Chỉ khi được chia sẻ và chính sách cho phép | Chỉ nghe, đọc; không sửa, đánh dấu, xoá, tải lên |
| Học phí | Chỉ khi được chia sẻ | Không |
| Ghi chú riêng, bản nháp, lịch sử sửa bản chép lời | Không | Không |
| Đồng ý ghi âm, đồng ý AI, điểm danh, ghi âm | Không | Không |

## 5. Quản trị

`/admin/family`: tài khoản đang theo dõi, liên kết, trạng thái lời mời, hàng chờ xác minh, yêu cầu hỗ trợ, nhật ký quyền, sửa ngày sinh, chính sách (hạn lời mời, số người theo dõi tối đa, có bắt buộc xác minh với người chưa thành niên, cho phép người theo dõi mở bản ghi). Quản trị viên **không** tạo được liên kết, không xác minh liên kết của chính mình, không vì vai trò mà mở được bản ghi. Mọi lần xem và quyết định được ghi vào `AdminAuditLog`.

## 6. Giao diện lập trình

| Phương thức và đường dẫn | Việc |
| --- | --- |
| `GET /family` | Liên kết, lời mời, yêu cầu, nhật ký của tài khoản |
| `PUT /family/birth-date` | Khai ngày sinh |
| `POST /family/invites` · `POST /family/invites/:id/accept` · `.../decline` · `DELETE /family/invites/:id` | Lời mời |
| `PATCH` · `DELETE /family/links/:id` | Đổi phạm vi, gỡ |
| `POST /family/support` | Yêu cầu hỗ trợ |
| `GET /learning/reports?learnerId&period=week\|month&date&subject` | Báo cáo |
| `GET /journal?learnerId` | Nhật ký theo người học |
| `GET /admin/family` · `POST .../invites/:id/verify\|reject` · `.../links/:id/revoke` · `.../support/:id/resolve` · `PATCH .../learners/:id/birth-date` · `.../policy` | Quản trị |

## 7. Dữ liệu

`LearnerProfile.birthDate`; `AccessGrant.scopes`, `relationship`, `verifiedAt`, `verifiedById`; bảng `FamilyInvite`, `FamilySupportRequest`, `FamilyEvent`. Migration `20261214210000_family_access` chỉ thêm.

## 8. Giới hạn đã biết

- Tuổi do người học tự khai; khai sai thành người lớn sẽ không qua bước xác minh.
- Không gửi email lời mời; người nhận thấy lời mời trong trang Gia đình và thông báo (nếu đã có tài khoản).
- Người học phải có tài khoản riêng; chưa có giao diện để phụ huynh tạo hồ sơ cho trẻ chưa có tài khoản.
- Phụ huynh phải dùng tài khoản học viên; tài khoản gia sư chưa theo dõi được trên giao diện.
- Phụ huynh không đồng ý ghi âm thay cho con, không thanh toán thay, không nhắn tin thay.
- Hệ thống chưa có bài kiểm tra và điểm số, nên báo cáo không có mục kết quả bài.
- Xác minh giám hộ là việc làm thủ công; hệ thống không nhận tệp giấy tờ.
