# Đồng ý, lưu trữ, thu hồi và xoá dữ liệu

Bản cho người dùng: trang `/privacy`. Tài liệu này chỉ ra mã nào thực hiện từng cam kết; sửa một bên thì sửa cả hai.

## Cam kết và nơi thực hiện

| Cam kết | Mã |
|---|---|
| Ghi âm cần đồng ý của cả hai phía, theo từng buổi, đúng phiên bản điều khoản | `lessons/lessons.service.ts` (`grantConsent`), `lessons/recording-settings.ts` (`CONSENT_TERMS_VERSION = 2026-12`) |
| Gửi bản chép lời cho Claude là đồng ý riêng của cả hai phía | `intelligence/summary-queue.ts` (`aiConsent`), `knowledge/knowledge.service.ts` (`aiAllowed`) |
| Người theo dõi không đồng ý, ghi âm hay xoá thay | `lessons.service.ts` (`participant`) |
| Người theo dõi chỉ đọc hồ sơ khi có quyền; lượt mở được ghi lại | `lessons.service.ts` (`readsRecords`, `logFollowerRead`) |
| Rút đồng ý huỷ tác vụ chép lời và tóm tắt đang chờ | `lessons.service.ts` (`revokeConsent`), `intelligence/records.service.ts` (`setAiConsent`) |
| Xoá bản ghi kéo theo bản chép lời, trích dẫn, chỉ mục tìm kiếm, bộ ôn tập | `lessons/recordings.service.ts` (`erase`), `intelligence/scrub.ts` |
| Xoá âm thanh theo hạn (mặc định 30 ngày), tải dở quá 7 ngày | `lessons/transcription.worker.ts` (`sweep`) |
| Xoá bản chép lời theo hạn (mặc định 365 ngày, 0 = tắt) | `intelligence/summary.worker.ts` (`sweep`) |
| Giấy tờ KYC và tệp đính kèm tin nhắn là riêng tư | `common/stored-files.ts`, `common/public-uploads.ts` |

Việc xoá theo hạn chỉ chạy khi worker đang bật (`TRANSCRIPTION_WORKER`, `SUMMARY_WORKER` khác `off`).

## Khoảng trống đã biết

- Nhật ký bài giảng, ghi chú riêng và tài liệu học được gửi cho Claude khi người dùng hỏi đáp/ôn tập mà không có bước đồng ý riêng.
- Không có tự xoá tài khoản, không có xuất dữ liệu theo yêu cầu, không có hạn lưu cho tin nhắn, hồ sơ bài giảng, thanh toán, nhật ký.
- Không xác minh tuổi; việc người giám hộ đồng ý thay học viên chưa thành niên chưa được ép buộc.
- Giấy tờ KYC và âm thanh lưu trên đĩa máy chủ không mã hoá ở mức ứng dụng.
- Bản sao lưu (nếu triển khai) phải có hạn xoá riêng; dự án chưa có quy trình sao lưu.

## Cần thẩm định pháp lý trước khi vận hành thật

Chưa có luật sư xem xét. Các mục cần hỏi, không phải kết luận:

- Luật Bảo vệ dữ liệu cá nhân và Nghị định 13/2023/NĐ-CP (kiểm tra văn bản đang có hiệu lực): căn cứ xử lý, thông báo, quyền của chủ thể dữ liệu, hồ sơ đánh giá tác động.
- Dữ liệu trẻ em: đồng ý của cha mẹ/người giám hộ và của trẻ theo độ tuổi.
- Chuyển dữ liệu ra nước ngoài (gọi API Claude) và điều khoản xử lý dữ liệu với nhà cung cấp.
- Ghi âm: cách chứng minh đồng ý, thời hạn lưu tối đa.
- Thanh toán thật, ví và rút tiền: cần đơn vị trung gian thanh toán được cấp phép; hệ thống hiện chỉ mô phỏng.
- Quy định về dạy thêm, học thêm áp dụng cho nền tảng gia sư.
