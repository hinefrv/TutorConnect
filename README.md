# TutorConnect - Nền tảng đặt lịch gia sư

TutorConnect là nền tảng web kết nối học sinh, phụ huynh và gia sư. Dự án hỗ trợ các luồng chính của một marketplace gia sư: tìm kiếm gia sư, xem hồ sơ, đặt lịch học, thanh toán, nhắn tin, đánh giá và quản trị vận hành.

Repo được tổ chức theo mô hình monorepo:

```txt
.
├── apps
│   ├── web        # Frontend Next.js
│   ├── api        # Backend NestJS
│   └── stt        # Dịch vụ Python: ASR, embedding, đọc tài liệu
├── packages
│   └── shared     # Mã dùng chung
├── e2e            # Kiểm thử trình duyệt bằng Playwright
└── docker-compose.yml
```

## Công nghệ chính

- Frontend: Next.js, React, TypeScript, Tailwind CSS
- Backend: NestJS, TypeScript, Prisma
- Database: PostgreSQL
- Cache/phụ trợ: Redis
- Kiểm thử E2E: Playwright
- Quản lý workspace: npm workspaces

## Yêu cầu

- Node.js 24+
- npm 11+
- PostgreSQL hoặc Supabase Postgres
- Docker Desktop nếu muốn chạy PostgreSQL/Redis local

Trên Windows PowerShell, nếu lệnh `npm` bị chặn bởi execution policy, dùng `npm.cmd`.

## Cài đặt

Cài dependencies:

```powershell
npm.cmd install
```

Tạo file môi trường cho API:

```powershell
Copy-Item apps\api\.env.example apps\api\.env
```

Cập nhật `apps/api/.env`, tối thiểu cần các biến:

```env
PORT=3001
WEB_ORIGIN="http://localhost:3000"
DATABASE_URL="postgresql://..."
JWT_ACCESS_SECRET="change-me-access-secret"
JWT_REFRESH_SECRET="change-me-refresh-secret"
RESEND_API_KEY="re_xxxxxxxxx"
EMAIL_FROM="TutorConnect <no-reply@example.com>"
ADMIN_EMAIL="admin@example.com"
ADMIN_PASSWORD="replace-with-a-long-random-password"
```

Tạo file môi trường cho web:

```powershell
Copy-Item apps\web\.env.example apps\web\.env.local
```

Giá trị mặc định:

```env
NEXT_PUBLIC_API_URL="http://localhost:3001/api/v1"
```

## Chạy database local

Nếu không dùng Supabase, có thể chạy PostgreSQL và Redis bằng Docker:

```powershell
docker compose up -d
```

Khi dùng database local, đặt `DATABASE_URL` trong `apps/api/.env`:

```env
DATABASE_URL="postgresql://tutor_user:tutor_password@localhost:5432/tutor_booking?schema=public"
```

Generate Prisma client:

```powershell
npm.cmd --workspace apps/api run prisma:generate
```

Chạy migrations:

```powershell
npm.cmd --workspace apps/api run prisma:deploy
```

Seed dữ liệu mẫu nếu cần:

```powershell
npm.cmd run seed:e2e
```

## Chạy dự án

Mở 2 terminal riêng.

Terminal 1, chạy API:

```powershell
npm.cmd run dev:api
```

Terminal 2, chạy web:

```powershell
npm.cmd run dev:web
```

Sau khi chạy thành công:

- Web: http://localhost:3000
- API: http://localhost:3001/api/v1

## Lệnh thường dùng

```powershell
npm.cmd run dev:web      # Chạy frontend
npm.cmd run dev:api      # Chạy backend
npm.cmd run build        # Build toàn bộ workspaces
npm.cmd run lint         # Chạy lint
npm.cmd run test         # Chạy unit tests
npm.cmd run test:e2e     # Chạy E2E tests
```

Mở Prisma Studio:

```powershell
npm.cmd --workspace apps/api run prisma:studio
```

## Kiểm thử

Chạy unit tests:

```powershell
npm.cmd run test
```

Kiểm thử API với PostgreSQL thật (database riêng, tên có chữ `test`):

```powershell
$env:E2E_DATABASE_URL="postgresql://.../tutor_booking_e2e_test"
npm.cmd run test:api:e2e
```

Kiểm thử trình duyệt: build API và web trước, rồi `npm.cmd run test:e2e` với cùng biến trên (dùng Edge có sẵn: `$env:PW_CHANNEL="msedge"`).

## Trợ lý AI

Chatbot tư vấn gia sư dùng Claude API. Đặt `ANTHROPIC_API_KEY` trong `apps/api/.env` rồi khởi động lại API. Chi tiết: [docs/ai-assistant.md](docs/ai-assistant.md).

Nhập câu hỏi bằng giọng nói (mô hình nhận dạng chạy local, không tốn phí API): chạy thêm `npm run dev:stt`. Cài đặt và tải model: [apps/stt/README.md](apps/stt/README.md).

## Buổi học, bản chép lời và nhật ký

Cần chạy cả ba: `npm run dev:api`, `npm run dev:web`, `npm run dev:stt`, và áp migration (`npm --workspace apps/api exec prisma migrate deploy`).

- Trang buổi học `/bookings/<id>/session`: đồng ý ghi âm, ghi hoặc tải tệp; chép lời chạy trên máy chủ, không gửi âm thanh ra ngoài.
- Hồ sơ bài giảng `/bookings/<id>/record`: nghe, đọc, sửa, ghi chú, xuất; tóm tắt bằng Claude chỉ chạy khi cả hai phía đồng ý và còn hạn mức.
- Âm thanh lưu ở `apps/api/private/` (đổi bằng `PRIVATE_STORAGE_DIR`), không được phục vụ công khai và không đưa vào Git.
- Cấu hình: Admin tại `/admin/recordings` và `/admin/ai`.

Test e2e cần một cơ sở dữ liệu riêng có chữ `test` đã chạy migration: `E2E_DATABASE_URL=... npm --workspace apps/api run test:e2e`.

## Phụ huynh theo dõi

Phụ huynh đăng ký tài khoản học viên bình thường rồi liên kết ở trang `/family` (không gửi email: người được mời đăng nhập bằng đúng địa chỉ để chấp nhận). Liên kết với người dưới 18 tuổi cần Admin xác minh tại `/admin/family`. Yêu cầu chi tiết: [docs/SRS_Phase4_Family_Access.md](docs/SRS_Phase4_Family_Access.md).

## Chương trình học dài hạn

Gia sư tạo gói ở `/tutor/programs`, câu hỏi ở `/tutor/questions`; học viên đăng ký và thanh toán (cổng MOCK) ở `/programs`; Admin quản lý ở `/admin/programs`. Tệp học liệu nằm trong `PRIVATE_STORAGE_DIR/files`. Chính sách tiền: xem "Kết quả Phase 5" trong Master Plan.

Sau khi kéo mã mới, chạy migration trước khi khởi động API:

```bash
cd apps/api && npx prisma migrate deploy && npx prisma generate
```

## Học tập cá nhân hoá bằng AI

Học viên ở `/study`, gia sư ở `/tutor/study`: tìm lại bài học, quiz, flashcard, sơ đồ tư duy, kế hoạch ôn. Chatbot sẵn có trả lời câu hỏi bài giảng kèm nguồn. Admin cấu hình ở `/admin/ai`.

Cần cài thêm thư viện, tải mô hình embedding (khoảng 120 MB) và khởi động lại dịch vụ local:

```bash
apps/stt/.venv/Scripts/python -m pip install -r apps/stt/requirements.txt
apps/stt/.venv/Scripts/python apps/stt/download_model.py
cd apps/api && npx prisma migrate deploy && npx prisma generate
```

Không có `npm run dev:stt` thì tìm kiếm chỉ còn theo từ khóa và không đọc được tài liệu PDF/DOCX. Đo lại chất lượng truy xuất: `cd apps/api && npx ts-node --transpile-only eval/retrieval-eval.ts`.

## Tài liệu

- [SRS](docs/SRS.md), [kiến trúc, UML, sequence, ASR, RAG, Tool Calling](docs/architecture.md), [ERD](docs/erd.md), [API](docs/api.md)
- [Ma trận phân quyền](docs/permissions.md), [danh mục Admin](docs/admin.md), [quyền riêng tư và đồng ý](docs/privacy-and-consent.md)
- [Hướng dẫn sử dụng](docs/user-guide.md), [kịch bản demo](docs/demo-script.md), [vận hành](docs/operations.md)
- [Báo cáo nghiệm thu](docs/acceptance-report.md), [Master Plan](TUTORCONNECT_MASTER_PLAN.md)
- [docs/supabase-setup.md](docs/supabase-setup.md): cấu hình Supabase.
