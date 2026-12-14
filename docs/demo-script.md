# Kịch bản demo bảo vệ (khoảng 12 phút)

## Chuẩn bị (làm trước)
- Chạy `npm run dev:stt`, `npm run dev:api`, `npm run dev:web`; kiểm tra `/admin/system` đều xanh.
- Seed: `npm run seed:e2e` và `npm --workspace apps/api run seed:admin`.
- Tài khoản demo: `student@test.local`, `tutor.math.approved@test.local` (mật khẩu `Test@123456`); admin theo `ADMIN_EMAIL`/`ADMIN_PASSWORD` trong `apps/api/.env`.
- Ba cửa sổ trình duyệt riêng (học viên, gia sư, admin). Cấp quyền micro trước.
- Chuẩn bị một tệp âm thanh tiếng Việt 1–2 phút và **một buổi đã chép lời, đã công bố** để phòng khi mạng hoặc AI trục trặc.
- Các bước AI gọi API thật, tốn phí.

## Trình bày
| Phút | Ai | Thao tác | Điều cần nói |
|---|---|---|---|
| 0–1 | Khách | Trang chủ, tìm gia sư, hỏi trợ lý | gia sư đã xác minh; trợ lý chỉ đọc dữ liệu thật qua công cụ |
| 1–3 | Học viên, gia sư | đặt lịch → xác nhận → thanh toán | không đặt trùng được; thanh toán là mô phỏng |
| 3–6 | Cả hai | trang buổi học, đồng ý, tải tệp, chép lời | âm thanh không rời máy chủ; rút đồng ý dừng ngay |
| 6–8 | Gia sư | tóm tắt AI, sửa, công bố | cần đồng ý riêng; ý không có trong lời nói bị loại |
| 8–9 | Học viên | `/study`: hỏi bài, quiz | trả lời kèm nguồn; không có bằng chứng thì nói không biết |
| 9–10 | Phụ huynh | Learning Workspace cùng giao diện | cùng component, khác quyền; không làm thay |
| 10–12 | Admin | users, payments, ai, system, audit | giám sát đủ nhưng không đọc nội dung riêng |

## Câu hỏi hay gặp, trả lời đúng sự thật
- "AI chính xác bao nhiêu?" Chưa đo bằng bộ kiểm có người chấm. Chỉ đo truy xuất: xem Master Plan, Phase 6.
- "Đã triển khai thật chưa?" Chưa; chạy local. Docker và CI đã viết nhưng chưa chạy kiểm chứng.
- "Thanh toán?" Mô phỏng.
