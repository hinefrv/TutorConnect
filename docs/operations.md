# Vận hành

## Biến môi trường
Mẫu có chú thích: `apps/api/.env.example`, `apps/web/.env.example`. Bí mật chỉ nằm trong `.env` (đã bị Git bỏ qua). Sau reverse proxy đặt `TRUST_PROXY` đúng số tầng, nếu không giới hạn tần suất tính theo IP của proxy. `API_PUBLIC_URL` phải là địa chỉ trình duyệt gọi được.

## Chạy local
`npm ci`, `npm --workspace apps/api exec prisma migrate deploy`, rồi `npm run dev:stt`, `dev:api`, `dev:web`. Xem README.

## Docker Compose
`docker compose up -d` chạy PostgreSQL và Redis; `docker compose --profile app up --build` chạy thêm STT, API, web. **Chưa chạy thử** (máy phát triển không có Docker). Volume PostgreSQL mới là `postgres17_data`; dữ liệu ở volume cũ không tự chuyển sang.

## CI
`.github/workflows/ci.yml`: lint, typecheck, build, unit, migrate, e2e API, Playwright, unit Python. **Chưa chạy trên GitHub.**

## Sao lưu và phục hồi
Cần cả database và thư mục private (`PRIVATE_STORAGE_DIR`), cùng thời điểm.

```bash
pg_dump -Fc -f tutorconnect.dump "$DATABASE_URL"
pg_restore --exit-on-error -d "$TARGET_DATABASE_URL" tutorconnect.dump
```

Đã thử ngày 14/12/2026 trên dữ liệu giả (5.000 người dùng, 20.000 lịch, 26 migration): dump 0,9 giây (4,3 MB), phục hồi 3,4 giây, số dòng và tổng tiền khớp. Chưa thử phục hồi kèm thư mục private, chưa có lịch sao lưu tự động. Bản sao lưu chứa dữ liệu cá nhân: mã hoá và đặt hạn xoá.

## Hiệu năng đã đo
`PERF_DATABASE_URL=.../tutor_booking_perf_test node apps/api/scripts/perf-check.js` (sau khi build API). Máy phát triển Windows, API, database và bộ phát tải cùng một máy; 200 yêu cầu mỗi ô; dữ liệu giả 5.000 người dùng, 500 gia sư, 20.000 lịch, 10.000 thanh toán. Không có lỗi.

| Yêu cầu | p50/p95 ms, 1 luồng | p50/p95 ms, 20 luồng |
|---|---|---|
| Danh sách gia sư | 24 / 31 | 182 / 605 |
| Tìm gia sư theo chữ | 67 / 101 | 1148 / 1384 |
| Lịch của tôi | 16 / 27 | 252 / 299 |
| Thông báo | 8 / 11 | 102 / 153 |
| Admin tổng quan | 95 / 124 | 721 / 1218 |
| Admin người dùng | 53 / 66 | 144 / 737 |
| Admin lịch đặt, trang 500 | 28 / 41 | 324 / 384 |
| Admin hệ thống | 18 / 28 | 325 / 523 |

Bộ nhớ tiến trình API sau đợt đo khoảng 600 MB.

Điểm nghẽn: tìm theo chữ tải toàn bộ gia sư đã duyệt rồi lọc trong JavaScript (cần `unaccent`/`pg_trgm`); truy xuất RAG đọc lại toàn bộ nguồn mỗi truy vấn; `/bookings/me`, `/payments/me` chưa phân trang. Chưa đo: tốc độ tải trang (Web Vitals), upload lớn, CPU/RAM của dịch vụ ASR, độ trễ Claude thật.

## Phục hồi sự cố
| Sự cố | Hành vi | Đã kiểm |
|---|---|---|
| Mất PostgreSQL | API trả 500 ngay, tự phục hồi khi DB trở lại | thử tay |
| Restart API giữa lúc chép lời | khoá hết hạn, việc được nhận lại | e2e |
| Dịch vụ STT ngưng | việc chờ, không tính lần thử | theo mã; chưa có test riêng |
| Claude lỗi | thử lại có giãn cách, chức năng khác vẫn chạy | e2e |
