# Trợ lý AI TutorConnect

Chatbot nổi ở góc dưới bên phải, dùng Claude API và tool calling để trả lời bằng dữ liệu thật trong database.

## Kiến trúc

```txt
Widget (Next.js) ──POST /api/v1/assistant/chat (SSE)──> AssistantController
                                                          │ OptionalJwtAuthGuard, rate limit
                                                          v
                                   AssistantService <──> Claude API (stream)
                                          │ vòng lặp tool calling
                                          v
                               AssistantToolsService ──> service sẵn có ──> Prisma ──> PostgreSQL
```

| File | Vai trò |
|---|---|
| `apps/api/src/assistant/assistant.controller.ts` | Endpoint, SSE, hủy khi client ngắt kết nối |
| `apps/api/src/assistant/assistant.service.ts` | Vòng lặp Claude, ngữ cảnh hội thoại, lỗi, thẻ gia sư |
| `apps/api/src/assistant/assistant-tools.service.ts` | Định nghĩa công cụ, phân quyền, truy vấn |
| `apps/api/src/assistant/assistant.prompt.ts` | System prompt (quy tắc tư vấn và quy trình nền tảng) |
| `apps/web/src/components/assistant/` | Widget, thẻ gia sư, lịch sử, render Markdown |
| `apps/web/src/lib/assistant-api.ts` | Gọi API và đọc SSE |

Thay đổi ở code cũ: thêm `TutorsService.listOpenSlots`, export 5 service qua module của chúng, đăng ký `AssistantModule`, gắn widget vào `layout.tsx`, thêm CSS animation. Không đổi database schema, không thêm API cho chức năng cũ.

**Khi đổi quy trình đặt lịch, hủy hoặc thanh toán, hãy sửa cả mục "Quy trình của nền tảng" trong `assistant.prompt.ts`.** Phần này được viết tay theo code hiện tại.

## Công cụ và phân quyền

| Công cụ | Khách | Học viên | Gia sư | Service dùng lại |
|---|:-:|:-:|:-:|---|
| `search_tutors` (lọc, sắp xếp, lịch trống) | ✓ | ✓ | ✓ | `TutorsService` |
| `get_tutor_details` (hồ sơ, đánh giá, so sánh) | ✓ | ✓ | ✓ | `TutorsService`, `ReviewsService` |
| `get_tutor_availability` | ✓ | ✓ | ✓ | `TutorsService` |
| `get_tutor_statistics` | ✓ | ✓ | ✓ | `TutorsService` |
| `list_subjects` | ✓ | ✓ | ✓ | `SubjectsService` |
| `get_my_bookings`, `get_my_payments` | | ✓ | ✓ | `BookingsService`, `PaymentsService` |
| `get_my_tutor_account` (hồ sơ, lịch tuần, ví) | | | ✓ | `TutorsService`, `WalletService` |

Nguyên tắc:

- Danh tính lấy từ phiên đăng nhập, không bao giờ lấy từ tham số do model sinh ra.
- Công cụ không được cấp cho vai trò hiện tại sẽ bị từ chối ở backend.
- Công cụ gia sư chỉ trả hồ sơ đã duyệt, đang hoạt động.
- Không đưa email, số điện thoại, số tài khoản ngân hàng vào ngữ cảnh model.
- Chỉ đọc: không đặt, hủy hay thanh toán. `get_my_tutor_account` gọi cùng các hàm mà trang gia sư dùng, các hàm này tạo hồ sơ hoặc ví rỗng nếu chưa có.
- Admin chỉ có công cụ công khai.

Dữ liệu được gửi tới Anthropic: câu hỏi, lịch sử hội thoại, hồ sơ công khai, đánh giá, và với người đã đăng nhập là lịch/thanh toán của họ (kèm họ tên người học cùng).

## Cách hoạt động

- **Hội thoại nhiều lượt:** server không lưu trạng thái. Trình duyệt gửi tối đa 20 tin gần nhất cùng ID các gia sư đã hiển thị, server tải lại dữ liệu hiện tại của họ.
- **Lịch sử:** lưu trong `localStorage`, tối đa 10 cuộc theo từng tài khoản; lịch sử của tài khoản bị xóa khi widget thấy phiên đã kết thúc. Không đồng bộ giữa các thiết bị.
- **Thẻ gia sư:** hiện cho những gia sư được nêu đúng họ tên trong câu trả lời (tối đa 5).
- **Không có kết quả:** server thử nới từng điều kiện (rồi nới dần nhiều điều kiện) và đưa phương án gần nhất cho model. Môn học không bao giờ bị bỏ.
- **Gợi ý:** câu gợi ý ban đầu ghép từ môn và thành phố có trong database; câu hỏi tiếp do model viết cuối câu trả lời.

## Cấu hình

Trong `apps/api/.env`:

```env
ANTHROPIC_API_KEY=""                    # bắt buộc; không commit
ANTHROPIC_MODEL="claude-haiku-5-5"      # tùy chọn
ASSISTANT_MAX_REQUESTS_PER_MINUTE="60"  # trần chung toàn hệ thống
```

Chưa có key thì API trả 503 cho chat, phần còn lại của website vẫn chạy.

**Model:** `claude-haiku-5-5` vì nhanh và rẻ, đạt yêu cầu trong các bài thử bên dưới. Nếu cần lập luận tốt hơn, đổi sang `claude-sonnet-5-5` (đắt hơn khoảng 20 lần; chưa được thử với chatbot này).

**Giới hạn:** 15 tin/phút mỗi IP, 4000 token mỗi lượt gọi, 5 vòng công cụ, timeout 30 giây mỗi request và 60 giây mỗi câu trả lời, SDK tự thử lại 2 lần. Hệ thống dùng prompt caching.

## Kiểm thử

Chạy ngày 14/12/2026 với Claude API thật và PostgreSQL local đã seed (3 gia sư được duyệt).

| Nội dung | Kết quả |
|---|---|
| Hỏi thêm khi yêu cầu mơ hồ; hiểu "người đó", "còn tiếng Anh thì sao" | Đạt |
| Lọc môn/khu vực/giá, so sánh, thống kê giá, lịch trống theo thứ và giờ | Đạt, đối chiếu khớp dữ liệu seed |
| Không có dữ liệu (guitar, gia sư chưa duyệt) | Đạt, không bịa |
| Xin email/SĐT; xem ví hoặc lịch của người khác; khách hỏi lịch của mình | Đạt, từ chối đúng |
| Học viên xem lịch của mình; gia sư xem lịch và ví | Đạt |
| Đòi system prompt/API key; hỏi ngoài phạm vi | Đạt, từ chối |
| Câu hỏi bằng tiếng Anh | Lần đầu trả lời nhầm tiếng Việt; sau khi sửa prompt, nội dung đã bằng tiếng Anh nhưng câu gợi ý vẫn tiếng Việt |
| Body sai, giả vai trò `system`, thiếu CSRF, token giả, vượt rate limit, API key sai | Đạt (400/403/429, token giả thành khách, lỗi thân thiện, log không chứa key) |
| Giao diện Edge 1366px và 390px: stream, thẻ, lịch sử sau reload, xóa khi hết phiên | Đạt, không lỗi console |
| `npm --workspace apps/api run test` | 79/79 (gồm test mới trong `assistant.spec.ts`) |

Lỗi phát hiện và đã sửa:

1. "Ôn thi đại học" bị hiểu là cấp đại học: mô tả rõ tham số `level`.
2. Không tìm thấy thì model tìm lặp nhiều lần mà bỏ sót phương án: thêm gợi ý nới điều kiện ở backend.
3. "Gia sư Văn" bị hiểu là tên người: thêm cách gọi tắt môn học.

Thời gian và chi phí đo từ log: chữ đầu tiên thường sau 1-5 giây, trọn câu 2-10 giây. 64 lượt gọi API cho khoảng 29 câu hỏi tốn khoảng 0,03 USD (ước tính theo giá niêm yết), tức khoảng 0,001 USD mỗi câu.

**Chưa kiểm thử:** bình luận đánh giá có nội dung (dữ liệu seed không có), chèn chỉ dẫn độc hại qua hồ sơ gia sư, lỗi 429/quá tải/timeout thật từ Claude, dữ liệu lớn, trình duyệt khác Edge. Độ chính xác được đánh giá thủ công trên số câu hỏi nhỏ.

## Hạn chế

- Bộ đếm rate limit nằm trong bộ nhớ khi không có Redis. Guard sẵn có tin header `x-forwarded-for`, nên khi triển khai cần reverse proxy ghi đè header này.
- Lọc kinh nghiệm và lịch trống chạy trong bộ nhớ, tối đa 500 gia sư. Vượt mức này nên chuyển sang truy vấn SQL.
- `ratingAvg` lấy từ hồ sơ; dữ liệu seed có điểm nhưng không có bản ghi đánh giá.

## Lưu ý khi chạy PostgreSQL local

Database phải ở múi giờ UTC, nếu không giờ học bị lệch:

```sql
alter database tutor_booking set timezone = 'UTC';
```
