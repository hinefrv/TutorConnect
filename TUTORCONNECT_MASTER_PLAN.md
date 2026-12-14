# TutorConnect – Kế hoạch tổng thể

Phiên bản 1.1 · 14/12/2026 · Trạng thái: **Phase 1–6 đã triển khai** (xem mục 8, các mục "Kết quả"; mỗi Phase còn phần chưa làm hoặc chưa nghiệm thu đủ). Phase 0 và Phase 7 chưa làm.

Mục tiêu: biến TutorConnect từ nền tảng đặt từng buổi gia sư thành nền tảng quản lý học tập dài hạn, minh bạch giữa học viên, gia sư và phụ huynh, có AI hỗ trợ.

---

## 1. Hiện trạng

> Mục 1 mô tả mã nguồn **trước** Phase 1.

Khảo sát trên nhánh `lhdhver1` (commit `3755ccf` cộng các thay đổi chưa commit: trang chủ mới, nhập giọng nói).

### 1.1 Công nghệ

`apps/web` Next.js 16 · React 19 · Tailwind 4 — `apps/api` NestJS 11 · Prisma 7 · PostgreSQL — `apps/api/src/assistant` chatbot Claude Tool Calling — `apps/stt` Python FastAPI (Faster Whisper) — `packages/shared`.

### 1.2 Đã có

| Nhóm | Chức năng |
| --- | --- |
| Tài khoản | Đăng ký, xác minh email bằng mã, đăng nhập, refresh token, CSRF, quên mật khẩu, sửa hồ sơ, đổi mật khẩu, giới hạn tần suất |
| Marketplace | Trang chủ, tìm và lọc gia sư, hồ sơ gia sư, đánh giá công khai |
| Gia sư | Hồ sơ, tải giấy tờ, gửi xét duyệt, lịch rảnh theo slot, xác nhận/hoàn thành buổi học, ví, yêu cầu rút tiền |
| Học viên | Đặt slot, huỷ, thanh toán **giả lập (MOCK)**, biên lai, đánh giá sau buổi hoàn thành |
| Liên lạc | Nhắn tin thời gian thực (Socket.IO), đính kèm, thu hồi; thông báo trong ứng dụng |
| Quản trị | Duyệt/từ chối gia sư, xem lịch đặt, người dùng, thanh toán, hoàn tiền, xử lý rút tiền, thống kê |
| AI | Chatbot tư vấn (khách và người đăng nhập), nhập câu hỏi bằng giọng nói |

### 1.3 Vấn đề phát hiện khi đọc mã

| # | Vấn đề | Mức | Xử lý ở |
| --- | --- | --- | --- |
| V1 | `main.ts` phục vụ toàn bộ thư mục `uploads` công khai, gồm cả CCCD và bằng cấp. Tên file khó đoán (UUID) nhưng ai có đường dẫn đều xem được, không cần đăng nhập | **Nghiêm trọng** | Phase 0 |
| V2 | Khoá/mở khoá người dùng và nhật ký thao tác có API nhưng **không có giao diện** quản trị | Cao | ✅ Đã xong ở Phase 1 |
| V3 | Gia sư tự bấm "hoàn thành" là tiền vào ví ngay; học viên không có bước xác nhận hay báo vấn đề (chức năng khiếu nại đã bị gỡ ở migration `20260618090000`) | Cao | Phase 2 |
| V4 | Huỷ lịch đã thanh toán luôn hoàn 100%, không phân biệt ai huỷ và huỷ sát giờ (SRS yêu cầu chính sách theo mốc 24 giờ) | Trung bình | Phase 5 |
| V5 | Chưa có khái niệm khoá học dài hạn: mỗi buổi là một `Booking` rời, xác nhận và thanh toán riêng | Cao (lõi sản phẩm) | Phase 1, 5 |
| V6 | Chưa có liên kết phụ huynh – học viên | Cao | Phase 1 (dữ liệu), 4 (giao diện) |
| V7 | Chưa có hàng đợi tác vụ nền; không xử lý được ghi âm dài hay AI chạy lâu | Cao | Phase 0 |
| V8 | Không có CI; `package.json` khai báo Playwright nhưng repo không có thư mục e2e hay file cấu hình | Trung bình | Phase 0, 7 |
| V9 | `/tutors` tràn ngang ở màn hình 320px | Thấp | ✅ Đã xong ở Phase 1 |
| V10 | SRS (`SRS_TutorBookingPlatform_v1.0.docx`) đã bị xoá khỏi cây thư mục ở commit `1cf48bb`, chỉ còn trong lịch sử git | Thấp | Phase 0 |

**Speech-to-Text:** đang chạy mô hình Whisper `small`. Thử nhanh trên 6 câu tiếng Việt cho WER khoảng 20% (mẫu quá nhỏ để kết luận), **chưa đạt** mục tiêu < 10%. Đang nâng cấp dở: đã viết lại lõi để chạy GPU (RTX 4060 8 GB) và chia đoạn âm thanh dài, đang tải mô hình và dữ liệu để benchmark.

### 1.4 So với SRS

SRS có nhưng chưa làm: đăng nhập Google/Facebook, thanh toán VNPay/MoMo, giữ tiền 48 giờ, chính sách huỷ 24 giờ, email thông báo nghiệp vụ, đặt lịch định kỳ, báo cáo tiến bộ. Kế hoạch này đưa các mục phục vụ học dài hạn và minh bạch vào lộ trình; OAuth, cổng thanh toán thật và ứng dụng di động **nằm ngoài phạm vi** trừ khi được yêu cầu.

---

## 2. Điều chỉnh so với đề bài

| Đề xuất | Lý do |
| --- | --- |
| Thêm **Phase 0** (nền tảng, ngắn) trước 7 Phase | V1 và V7 là điều kiện để lưu ghi âm, tài liệu trẻ vị thành niên. Làm sau sẽ phải sửa lại mọi module |
| Đưa **mô hình dữ liệu quyền truy cập gia đình** vào Phase 1, giao diện vẫn ở Phase 4 | Mọi dữ liệu học từ Phase 2 phải được gắn quyền ngay khi sinh ra |
| Không thêm role `MEMBER`, `PARENT` vào `UserRole` | "Member/Student" là **trạng thái nghiệp vụ**, "phụ huynh" là **quan hệ với một người học**. Một người có thể vừa là phụ huynh vừa đi học |
| Không tạo bảng "buổi học" mới | `Booking` đã là một buổi học có lịch. Chỉ thêm `LessonRecord` 1-1 cho nội dung buổi |
| Hàng đợi dùng **PostgreSQL** (pg-boss), không bắt buộc Redis | Ít thành phần phải chạy khi demo; khối lượng đồ án nhỏ |
| Đồng ý ghi âm (consent) làm từ Phase 2, không đợi Phase 7 | Không được ghi trước rồi mới xin phép |

---

## 3. Kiến trúc sản phẩm

### 3.1 Bốn không gian giao diện

Dùng **route group** của Next.js để mỗi không gian có một layout, **không đổi URL đang có**.

| Không gian | Người dùng | Route hiện có | Route mới |
| --- | --- | --- | --- |
| Marketplace `(marketplace)` | Visitor, Member | `/`, `/tutors/**`, `/auth/**`, `/register`, `/verify-email` | — |
| Learning `(learning)` | Học viên, phụ huynh | `/dashboard`, `/bookings/**`, `/payments/**`, `/settings` | `/learning/courses/**`, `/learning/lessons/**`, `/learning/progress`, `/learning/access`, `/learning/practice` |
| Teaching `(teaching)` | Gia sư | `/tutor/**` | `/tutor/courses/**`, `/tutor/lessons/**`, `/tutor/requests` |
| Admin `(admin)` | Admin, Super Admin | `/admin/**` | `/admin/users`, `/admin/audit`, `/admin/enrollments`, `/admin/lessons`, `/admin/ai`, `/admin/system` |

`/messages` và trung tâm thông báo dùng chung cho Learning và Teaching.

Học viên và phụ huynh dùng **cùng trang, cùng component**. API trả kèm danh sách quyền của người xem (`capabilities`), giao diện chỉ ẩn/hiện nút; **backend mới là nơi quyết định**.

Khi một người có nhiều người học (phụ huynh hai con), Learning Workspace có bộ chọn người học ở đầu trang.

### 3.2 Thành phần hệ thống

```mermaid
flowchart LR
  Web[Next.js Web] -->|REST, WebSocket| API[NestJS API]
  API --> DB[(PostgreSQL)]
  API --> Files[(Kho file riêng tư)]
  API --> Q[[Hàng đợi pg-boss]]
  Q --> W[Worker]
  W --> STT[Python STT, GPU]
  W --> Claude[Claude API]
  API --> Claude
```

- Trình duyệt không bao giờ gọi thẳng STT hay Claude.
- STT không có đường nào tới Claude (đã có test giữ điều này).
- Worker ban đầu là một tiến trình NestJS cùng mã nguồn, tách được sau.

### 3.3 Module backend

Giữ các module hiện có; thêm: `access` (chính sách quyền dùng chung), `files`, `jobs`, `enrollments`, `lessons`, `recordings`, `speech` (đã có), `ai` (gộp client Claude, hạn mức, ghi chi phí; `assistant` dùng lại), `progress`, `practice`.

---

## 4. Vòng đời người dùng

```mermaid
stateDiagram-v2
  [*] --> Visitor
  Visitor --> Member: đăng ký và xác minh email
  Member --> Enrolling: gửi yêu cầu học hợp lệ
  Enrolling --> Member: bị từ chối, rút hoặc hết hạn (chưa từng học)
  Enrolling --> Student: gia sư chấp nhận và buổi đầu được thanh toán
  Student --> Alumni: mọi khoá học đã kết thúc
  Alumni --> Enrolling: đăng ký khoá mới
```

Trạng thái này **tính từ dữ liệu** `Enrollment`, không lưu cứng vào `User`.

- **Mở Learning Workspace** khi người dùng có ít nhất một `Enrollment` (bất kỳ trạng thái) hoặc được cấp quyền theo dõi một người học. Lịch sử không mất khi khoá kết thúc.
- **Yêu cầu hợp lệ:** email đã xác minh, tài khoản không bị khoá, gia sư đã được duyệt và còn nhận học viên, đúng môn và cấp gia sư dạy, chỉ rõ người học, mục tiêu học và khung giờ mong muốn; không trùng yêu cầu đang chờ.

Trạng thái khoá học:

`REQUESTED → ACCEPTED → ACTIVE → COMPLETED | ENDED`, với nhánh `DECLINED`, `WITHDRAWN`, `EXPIRED` (quá hạn phản hồi) và `PAUSED ↔ ACTIVE`.

---

## 5. Ma trận phân quyền

### 5.1 Vai trò hiệu lực

| Ký hiệu | Ý nghĩa | Cách xác định |
| --- | --- | --- |
| V | Visitor | chưa đăng nhập |
| M | Member | đã đăng nhập, chưa có quan hệ học |
| L | Người học | chính mình là người học |
| G | Người giám hộ (quản lý) | `AccessGrant` mức `MANAGE` |
| F | Người theo dõi | `AccessGrant` mức `VIEW` |
| T | Gia sư của khoá | `Enrollment.tutorProfileId` trùng |
| A | Admin / Super Admin | `UserRole` |

### 5.2 Quyền

✔ được · ○ chỉ xem · ◐ có điều kiện · ✘ không

| Hành động | V | M | L | G | F | T | A |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Tìm và xem hồ sơ gia sư công khai | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Gửi yêu cầu học | ✘ | ✔ | ✔ | ✔ | ✘ | ✘ | ✘ |
| Chấp nhận/từ chối yêu cầu | ✘ | ✘ | ✘ | ✘ | ✘ | ✔ | ✘ |
| Đặt, huỷ buổi | ✘ | ✘ | ✔ | ✔ | ✘ | ◐ huỷ | ◐ hỗ trợ, có lý do |
| Thanh toán, xem biên lai | ✘ | ✘ | ✔ | ✔ | ◐ nếu được chia sẻ | ○ phần của mình | ○ |
| Xem lịch và điểm danh | ✘ | ✘ | ✔ | ○ | ○ | ✔ | ○ |
| Viết ghi chú, nội dung buổi, nhận xét | ✘ | ✘ | ◐ ghi chú riêng | ✘ | ✘ | ✔ | ✘ |
| Đồng ý/rút đồng ý ghi âm | ✘ | ✘ | ◐ đủ tuổi | ✔ | ✘ | ✔ phần mình | ✘ |
| Nghe bản ghi âm | ✘ | ✘ | ◐ có consent | ◐ có consent | ◐ nếu được chia sẻ | ✔ | ◐ break-glass |
| Xem transcript và tóm tắt AI **đã công bố** | ✘ | ✘ | ✔ | ○ | ○ | ✔ sửa, công bố | ◐ break-glass |
| Xem tiến bộ | ✘ | ✘ | ✔ | ○ | ○ | ✔ cập nhật | ○ số liệu tổng hợp |
| Làm bài luyện tập AI | ✘ | ✘ | ✔ | ✘ | ✘ | ○ kết quả | ✘ |
| Mời, thu hồi người theo dõi | ✘ | ✘ | ◐ đủ tuổi | ✔ | ✘ | ✘ | ◐ thu hồi khi sự cố |
| Nhắn tin với gia sư | ✘ | ✘ | ✔ | ✔ | ✘ | ✔ | ✘ |

### 5.3 Quy tắc

1. Mọi truy cập dữ liệu học đi qua một `AccessPolicyService`, không viết điều kiện rải rác trong từng service.
2. **Admin không có quyền mặc định** với ghi âm, transcript, tài liệu học, tin nhắn. Break-glass: cần lý do, gắn mã yêu cầu hỗ trợ, có thời hạn, ghi nhật ký và thông báo cho chủ dữ liệu.
3. Ghi chú nháp của gia sư và tóm tắt AI chưa duyệt chỉ gia sư thấy.
4. Công cụ của chatbot dùng chung chính sách này.
5. Người học dưới 16 tuổi: người giám hộ đồng ý thay (ngưỡng tuổi cần xác nhận theo quy định hiện hành).

---

## 6. Quan hệ dữ liệu

```mermaid
erDiagram
  User ||--o| TutorProfile : "là gia sư"
  User ||--o{ LearnerProfile : "quản lý"
  User |o--o| LearnerProfile : "tự học"
  LearnerProfile ||--o{ AccessGrant : "chia sẻ"
  User ||--o{ AccessGrant : "được cấp"
  LearnerProfile ||--o{ Enrollment : "đăng ký"
  TutorProfile ||--o{ Enrollment : "dạy"
  Subject ||--o{ Enrollment : "môn"
  Enrollment ||--o{ Booking : "gồm các buổi"
  Booking ||--o| Payment : ""
  Booking ||--o| LessonRecord : "nội dung buổi"
  LessonRecord ||--o{ Recording : ""
  Recording ||--o| Transcript : ""
  LessonRecord ||--o| LessonSummary : "AI, gia sư duyệt"
  Enrollment ||--o{ LearningGoal : ""
  LearningGoal ||--o{ ProgressEntry : ""
  Enrollment ||--o{ Assignment : ""
  LessonRecord ||--o{ PracticeSet : "sinh từ buổi học"
  PracticeSet ||--o{ PracticeAttempt : ""
```

Thực thể hỗ trợ: `FileObject` (chủ sở hữu, mức riêng tư, hạn xoá), `Consent` (ai, cho việc gì, phiên bản điều khoản, thời điểm rút), `Job`, `AiUsage` (tính năng, mô hình, token, chi phí, người dùng), `SupportCase`, `AdminAuditLog` (đã có, thêm hành động).

**Vì sao có `LearnerProfile`:** phụ huynh đặt học cho con nhỏ chưa có email. Người học tự đăng ký thì có một hồ sơ trỏ về chính mình. Member và Student vẫn là một tài khoản.

**Di trú an toàn:**

1. Tạo `LearnerProfile` cho mọi `User` role `STUDENT`.
2. Thêm `Booking.learnerId`, điền từ `studentId`; giữ `studentId` là người đặt và trả tiền.
3. `Booking.enrollmentId` cho phép rỗng; dữ liệu cũ gom thành khoá theo (người học, gia sư).
4. Mỗi bước là migration chỉ thêm, chạy thử trên bản sao dữ liệu.

---

## 7. Yêu cầu xuyên suốt

### 7.1 Chi phí và an toàn AI

| Việc | Công cụ |
| --- | --- |
| Chuyển giọng nói thành chữ | Mô hình local |
| Thống kê, điểm danh, lịch, nhắc việc, tính tiến bộ | Code và SQL |
| Tóm tắt buổi, sinh bài luyện, hỏi đáp | Claude, qua module `ai` |

- Mỗi lời gọi ghi `AiUsage`; có hạn mức theo người dùng, theo ngày và trần toàn hệ thống; Admin tắt được từng tính năng.
- Kết quả được lưu lại, không sinh lại khi mở trang.
- Ước tính thô cho một buổi 90 phút (~30 nghìn token vào, ~1,5 nghìn ra): dưới 0,01 USD với Haiku 5.5, khoảng 0,08 USD với Sonnet 5.5. Cần đo lại trên transcript thật.
- Transcript và tài liệu là **dữ liệu không tin cậy**: không để nội dung trong đó điều khiển công cụ.
- AI không tự công bố nội dung cho phụ huynh và không tự đánh giá học viên; gia sư duyệt trước.

### 7.2 Quyền riêng tư

- Ghi âm chỉ khi có đồng ý của gia sư và người học/người giám hộ, hiển thị rõ đang ghi.
- Mặc định xoá file âm thanh sau 30 ngày, giữ transcript đến khi khoá kết thúc cộng 12 tháng; Admin cấu hình được, người dùng yêu cầu xoá sớm được.
- Gửi transcript cho Claude là chuyển dữ liệu ra ngoài: phải nêu trong phần đồng ý, lọc số điện thoại và email trước khi gửi.
- Đối chiếu quy định bảo vệ dữ liệu cá nhân Việt Nam đang hiệu lực (Nghị định 13/2023/NĐ-CP và Luật Bảo vệ dữ liệu cá nhân 2025) trước khi dùng dữ liệu người thật.

### 7.3 Chất lượng (áp dụng cho mọi Phase)

Một Phase chỉ đạt khi: lint, typecheck, build, unit test đều qua; test phân quyền cho từng ô ✘ liên quan trong mục 5.2; kịch bản e2e của luồng chính; giao diện tiếng Việt kiểm ở 375 / 768 / 1280px; không dữ liệu giả trong sản phẩm; **công cụ Admin của Phase đó dùng được**; tài liệu và migration cập nhật; chức năng cũ chạy đúng.

---

## 8. Bảy Phase (và Phase 0)

Ước lượng công sức là tương đối: S < M < L < XL.

### Phase 0 – Nền tảng an toàn (S)

**Phạm vi:** kho file riêng tư (tải về qua API có kiểm quyền hoặc URL ký hạn ngắn), chuyển giấy tờ cũ vào đó; hàng đợi pg-boss và worker; `AccessPolicyService`; CI chạy lint/test/build; dựng e2e Playwright cho đăng nhập, đặt lịch, thanh toán; đưa SRS trở lại `docs/`.

**Admin:** xem giấy tờ qua đường có ghi nhật ký; trang `/admin/system` hiển thị tình trạng API, DB, STT, hàng đợi.

**Rủi ro:** làm hỏng link giấy tờ cũ → script chuyển có chế độ chạy thử và đối soát số file.

**Nghiệm thu:** mở URL giấy tờ khi chưa đăng nhập hoặc bằng tài khoản khác nhận 401/403; 100% giấy tờ cũ vẫn xem được trong Admin; một job mẫu chạy, lỗi, thử lại được.

### Phase 1 – Workspace thống nhất và vòng đời khách hàng (L)

**Phạm vi:** bốn layout theo route group; `LearnerProfile`, `Enrollment`, `AccessGrant` (chỉ dữ liệu và chính sách); gửi/chấp nhận/từ chối/rút yêu cầu học; Learning Workspace mở theo trạng thái; gắn buổi học vào khoá; sửa V9.

**Admin:** quản lý người dùng đầy đủ (tìm, lọc theo trạng thái vòng đời, **khoá/mở khoá**); danh sách khoá học và yêu cầu, xử lý yêu cầu quá hạn; **giao diện nhật ký thao tác**; thống kê phễu Member → yêu cầu → học viên; cấu hình hạn phản hồi.

**Rủi ro:** di trú `Booking` sai → migration chỉ thêm, đối soát trước/sau. Hai luồng "đặt lẻ" và "đăng ký khoá" gây rối → đặt slot từ hồ sơ gia sư tự tạo yêu cầu học nếu chưa có khoá.

**Nghiệm thu:** Member chưa có yêu cầu không vào được Learning; gửi yêu cầu hợp lệ thì vào được; yêu cầu không hợp lệ bị từ chối ở API; mọi booking cũ vẫn xem và thanh toán được; Admin khoá tài khoản thì phiên đang mở bị chặn.

#### Kết quả Phase 1 (14/12/2026)

**Đã làm**

- Dữ liệu: `LearnerProfile`, `AccessGrant`, `Enrollment`; `Booking` có thêm người học, khoá, môn, người huỷ. Migration `20261214000000_learning_lifecycle` chỉ thêm và tự điền cho dữ liệu cũ.
- Vòng đời Visitor → Member → Đang đăng ký → Đang học → Đã từng học, tính từ các buổi học. Member ở lại Marketplace; Góc học tập mở khi có yêu cầu đặt lịch đầu tiên.
- Góc học tập: tổng quan, gia sư, lịch học, chi tiết buổi, lịch sử, thanh toán, tin nhắn, thông báo, tài khoản; hiển thị theo quyền.
- Không gian gia sư: thêm trang Học viên; chi tiết buổi nằm trong workspace.
- Admin: người dùng (vòng đời, khoá/mở khoá), đăng ký học (lọc buổi quá hạn), huỷ lịch có lý do kèm hoàn tiền, nhật ký thao tác, thống kê vòng đời.
- Sửa thêm: khung giờ đã trôi qua không còn hiện để đặt; `/tutors` hết tràn ngang; bỏ ô tìm kiếm không hoạt động trên thanh trên cùng; `?next=` chỉ nhận đường dẫn nội bộ.

**Khác với kế hoạch ban đầu**

| Kế hoạch | Thực tế | Lý do |
| --- | --- | --- |
| `Enrollment` lưu trạng thái, có luồng chấp nhận riêng | Trạng thái **tính từ các buổi**; gia sư xác nhận/từ chối ngay trên lịch đặt | Không có hai luồng duyệt trùng nhau, không lệch dữ liệu |
| Bốn route group | Một khung workspace + cấu hình menu (`lib/workspace-nav.ts`) | Cùng kết quả, không phải di chuyển hàng loạt file |
| Admin cấu hình hạn phản hồi | Yêu cầu hết hạn khi đến giờ học | Chưa có nơi lưu cấu hình hệ thống |

Trạng thái `WITHDRAWN` gộp vào `CANCELLED`; `PAUSED`, `ENDED` chuyển sang Phase 5.

**Chưa làm**

- Giao diện mời và thêm phụ huynh, đặt lịch cho con chưa có tài khoản (Phase 4). Quyền theo dõi đã thực thi và test ở backend nhưng hiện chỉ cấp được trong cơ sở dữ liệu. Danh sách `/bookings` và `/payments` vẫn theo tài khoản đăng nhập, chưa theo người học được chọn.
- Người giám hộ (`MANAGE`) mới chỉ xem, chưa huỷ hay thanh toán thay.
- Admin chưa sửa trạng thái buổi học ngoài việc huỷ; chưa quản lý môn học.
- Phase 0 chưa làm: **giấy tờ gia sư vẫn công khai (V1)**.

**Kiểm chứng**

- Unit test API 109/109; e2e vòng đời 14/14 (`apps/api/test/learning-lifecycle.e2e-spec.ts`, cần `E2E_DATABASE_URL` trỏ tới cơ sở dữ liệu có chữ `test` đã chạy migration).
- Lint, typecheck, build API và web đều qua.
- Kịch bản trình duyệt (Edge): đăng ký → đặt lịch → xác nhận → thanh toán → Admin khoá/mở/huỷ, không tràn ngang ở 320/390/768/1280px. Kịch bản này chưa đưa vào repo.

### Phase 2 – Buổi học thông minh và Speech-to-Text tiếng Việt (XL)

**Phạm vi:** `LessonRecord` (điểm danh hai phía, nội dung, ghi chú, bài tập); consent; tải lên hoặc ghi âm 30–120 phút (tải theo phần, tiếp tục được khi rớt mạng); chuyển chữ chạy nền, chia đoạn theo khoảng lặng, có mốc thời gian, gia sư sửa được; nâng độ chính xác STT; **giữ tiền 48 giờ** sau buổi, học viên xác nhận hoặc báo vấn đề (sửa V3).

**Admin:** hàng đợi transcript (tiến độ, lỗi, chạy lại, huỷ); dung lượng lưu trữ và chính sách xoá; cấu hình giới hạn; xử lý "báo vấn đề" và tạm giữ tiền; thống kê phút xử lý. Không nghe hay đọc nội dung nếu không break-glass.

**Rủi ro:** WER không đạt với giọng địa phương và ồn; một GPU laptop phải phục vụ cả chat giọng nói lẫn file dài → ưu tiên hàng đợi cho chat, file dài chạy tuần tự. Không phân biệt người nói (diarization) ở phiên bản đầu.

**Nghiệm thu:**
- WER < 10% trên tập nghiệm thu độc lập ≥ 200 mẫu, báo cáo tách theo miền, giới tính, môi trường ồn; không đạt thì công bố số thật, nguyên nhân và quyết định tiếp.
- File 120 phút xử lý xong không tràn bộ nhớ, tiếp tục được sau khi khởi động lại worker.
- Không có consent thì không tải lên hay xử lý được.
- Test chứng minh STT không gọi Claude.

#### Kết quả Phase 2 (14/12/2026)

**Đã làm**

- Trang buổi học dùng chung cho gia sư và học viên (`/bookings/[id]/session`): bắt đầu/kết thúc có điều kiện thanh toán và quyền, điểm danh, trạng thái lịch, thanh toán, buổi học, bản ghi và tác vụ AI tách riêng.
- Đồng ý ghi âm của cả hai phía, có phiên bản điều khoản, rút được và dừng ngay việc ghi, tải lên, chép lời.
- Ghi âm trên trình duyệt (tạm dừng, sóng âm, đánh dấu đoạn), tải theo phần, giữ phần chưa gửi trong IndexedDB, khôi phục sau khi tải lại trang, tải tệp có sẵn.
- Hàng đợi chép lời trong PostgreSQL (thử lại, chạy tiếp từ chỗ dừng, thu hồi job treo), kho âm thanh riêng tư, tự xoá theo hạn lưu, thông báo khi xong.
- Admin `/admin/recordings`: chỉ thông tin vận hành; huỷ, chạy lại, giới hạn.
- Nhận diện mặc định đổi sang **gipformer** (MIT, chạy CPU). Chi tiết số đo: `apps/stt/benchmark/RESULTS.md`.

**Kiểm chứng**

| Việc | Kết quả |
| --- | --- |
| WER tập nghiệm thu 290 mẫu | **7,28%** (CER 5,52%); Bắc 5,70 · Trung 8,26 · Nam 7,41% |
| File 30 / 60 / 90 / 120 phút qua API thật | Đều hoàn thành, WER 7,7–8,9%, RAM dịch vụ nhận diện dưới 0,8 GB |
| Tắt API giữa file 30 phút | Chạy tiếp, không trùng đoạn; khác vài từ lẻ sau điểm chạy tiếp do ranh giới cửa sổ dịch đi |
| Tắt dịch vụ nhận diện giữa file 60 phút | Chạy tiếp, đủ 151 đoạn như chạy liền |
| File 122 phút | Bị từ chối (`too_long`) |
| Kịch bản trình duyệt (micro giả lập) | 29/29, không tràn ở 320/390/768/1280px |

**Chưa làm hoặc chưa đạt đủ**

- **Giữ tiền 48 giờ (V3) chưa làm**; gia sư bấm hoàn thành vẫn nhận tiền ngay.
- Điểm danh mới ở mức tối thiểu (gia sư bắt đầu, học viên bấm có mặt); chưa phân biệt người nói.
- Dữ liệu đo là giọng đọc và phát thanh công khai, **chưa phải buổi học thật**; chưa báo cáo theo giới tính (không xác minh được nhãn). Một số mô hình so sánh có thể đã học dữ liệu liên quan.
- gipformer không có dấu câu; mốc thời gian theo đoạn (có thể dài hàng chục giây).
- Trình duyệt: khoá màn hình hoặc chuyển ứng dụng trên điện thoại có thể làm dừng micro; học trực tuyến chỉ thu micro của thiết bị đang ghi; chưa thử trên iOS và chưa thử với micro thật trong buổi học thật.
- Thời điểm lưu trong CSDL lệch 7 giờ do phiên kết nối ở múi giờ `Asia/Bangkok` (có từ trước, đọc ghi nhất quán); cần đặt UTC khi triển khai.

### Phase 3 – AI Lesson Intelligence (L)

**Phạm vi:** từ transcript và ghi chú sinh tóm tắt, kiến thức đã học, điểm cần cải thiện, bài tập đề xuất; mỗi ý trỏ về mốc thời gian; gia sư sửa và công bố.

**Admin:** bật/tắt, chọn mô hình, hạn mức, chi phí theo ngày/người, job lỗi, xử lý phản hồi "tóm tắt sai".

**Rủi ro:** bịa nội dung (đặc biệt khi transcript sai) → bắt buộc trích mốc thời gian, gia sư duyệt, hiển thị nhãn "AI soạn"; prompt injection qua lời nói.

**Nghiệm thu:** trên ≥ 30 buổi mẫu, ≥ 90% ý có căn cứ trong transcript (người chấm); không ý nào tới học viên khi chưa công bố; chi phí mỗi buổi đo được và dưới trần cấu hình.

#### Kết quả Phase 3 (14/12/2026)

**Đã làm**

- Hồ sơ bài giảng (`/bookings/[id]/record`): nghe lại, transcript theo mốc, bấm để nghe đoạn, tìm không cần dấu, đánh dấu, gia sư sửa lỗi nhận diện (giữ bản gốc và lịch sử), ghi chú riêng từng người, sao chép, tải `.md`, in/lưu PDF.
- Tổng hợp bằng Claude API (mặc định `claude-haiku-5-5`, đổi bằng `ANTHROPIC_MODEL`): đầu ra có cấu trúc; **mỗi ý phải trích đúng nguyên văn một đoạn**, ý không đối chiếu được bị loại; bài dài chia đoạn rồi gộp; kết quả được lưu, không gọi lại khi mở trang hay khi nội dung không đổi.
- Đồng ý gửi dữ liệu cho AI **tách riêng** với đồng ý ghi âm, cần cả hai phía; che số điện thoại (cả số đọc bằng chữ) và email trước khi gửi; âm thanh không rời máy chủ.
- Nhật ký tự tạo sau khi chép lời; gia sư sửa, thêm nhận xét, bài tập, kế hoạch và **xác nhận công bố**; học viên chỉ thấy bản đã công bố và được thông báo. Người theo dõi chỉ thấy bản công bố, không có trích dẫn. Phase 4 dùng lại chính `LessonReport` này.
- Trang nhật ký `/learning/journal`, `/tutor/journal`.
- Admin `/admin/ai`: tác vụ lỗi, huỷ/chạy lại (không vượt quyền đồng ý), tỷ lệ thành công, token và chi phí ước tính, ngân sách tháng, hạn mức theo gia sư, thời hạn lưu transcript. Không có nội dung bài học.

**Kiểm chứng**

| Việc | Kết quả |
| --- | --- |
| Unit test API / e2e (4 bộ) | 112/112 · 38/38 (Claude và STT giả lập) |
| Trình duyệt: ghi âm → chép lời → **Claude thật** → gia sư công bố → học viên nhận | 40/40, không lỗi trang |
| Claude thật trên 7 bản chép lời tự soạn (có lỗi nghe, giảng sai, tán gẫu, câu lệnh chèn, bài dài 1452 dòng) | Không thấy kiến thức bịa; câu lệnh chèn bị bỏ qua; chỗ giảng sai vào "Cần làm rõ" |
| Chi phí ước tính | Buổi ngắn khoảng 0,001–0,002 USD; bản chép lời ~80 nghìn ký tự: 3 lượt gọi, 64 nghìn token vào, 15 nghìn ra, **0,014 USD**, 59 giây |

Lỗi phát hiện khi thử thật và đã sửa: một công thức nghe không rõ bị viết thành khẳng định sai; số điện thoại đọc bằng chữ không được che.

**Chưa làm hoặc chưa đạt đủ**

- **Tiêu chí "≥ 30 buổi mẫu, người chấm ≥ 90% ý có căn cứ" chưa đạt**: mới 7 bản tự soạn và 1 lượt từ âm thanh đọc, do chính AI viết mã rà soát, chưa có người chấm độc lập. Kiểm tra trích dẫn chỉ chứng minh câu trích có thật, không chứng minh ý diễn đạt đúng nghĩa; vì vậy gia sư vẫn phải duyệt.
- Chưa có nút phản hồi "tóm tắt sai"; Admin chưa chọn mô hình trên giao diện; chi phí theo từng người chưa hiển thị (đã lưu trong `AiUsage`).
- Sửa transcript không tự tóm tắt lại; gia sư bấm "Tổng hợp lại".
- Bản công bố không tự thu hồi khi một bên rút đồng ý AI; xoá bản ghi thì xoá cả trích dẫn và liên kết, câu tóm tắt vẫn còn.

### Phase 4 – Truy cập gia đình (M)

**Phạm vi:** mời phụ huynh qua email, chấp nhận, phạm vi chia sẻ (lịch, tiến bộ, học phí, bản ghi), thu hồi; bộ chọn người học; thông báo cho phụ huynh. Dùng lại toàn bộ trang Learning.

**Admin:** danh sách liên kết, thu hồi khi khiếu nại, hỗ trợ xác minh quan hệ giám hộ, nhật ký truy cập.

**Rủi ro:** cấp nhầm người → lời mời một lần, hết hạn, người học thấy ai đang xem.

**Nghiệm thu:** test tự động cho toàn bộ ma trận G/F ở mục 5.2; thu hồi có hiệu lực ngay ở request tiếp theo; không có route "parent" riêng.

#### Kết quả Phase 4 (14/12/2026)

Chi tiết yêu cầu: [docs/SRS_Phase4_Family_Access.md](docs/SRS_Phase4_Family_Access.md).

**Đã làm**

- Liên kết qua lời mời hai chiều, chấp nhận, xác minh (người chưa thành niên), chọn phạm vi chia sẻ, thu hồi; phụ huynh là tài khoản học viên bình thường, không có dashboard hay route riêng.
- Chọn người học dùng chung cho tổng quan, lịch, gia sư, lịch sử, nhật ký, báo cáo, học phí; menu và nút đổi theo quyền. `/bookings` và `/payments` chuyển sang chỉ xem khi đang xem người khác.
- Kiểm tra quyền ở backend cho bản ghi, bản chép lời, âm thanh, nhật ký, báo cáo; đọc lại quyền ở mỗi yêu cầu.
- Báo cáo tuần, tháng, theo môn từ dữ liệu đã lưu, không gọi Claude.
- Admin `/admin/family` và chính sách bảo vệ dữ liệu; không có chức năng tạo liên kết.

**Kiểm chứng**

| Việc | Kết quả |
| --- | --- |
| Unit test API / e2e (5 bộ) | 123/123 · 51/51 (STT và Claude giả lập) |
| Trình duyệt: mời → chấp nhận → xem → xác minh trẻ vị thành niên → đổi người học → thu hồi | 31/31, không lỗi trang, không tràn ngang trên khung điện thoại 390 px |
| ESLint, TypeScript, `next build` | Đạt |

**Khác với kế hoạch**

- Mức `MANAGE` (cột G ở mục 5.2) không được cấp qua lời mời: mọi phụ huynh đều ở cột F (theo dõi). Vì vậy phụ huynh **chưa** đồng ý ghi âm thay con, chưa đặt lịch hay thanh toán thay.
- Ngưỡng chưa thành niên là 18 tuổi (mục 5.3 ghi 16 cho việc đồng ý thay; cần xác nhận theo quy định hiện hành).
- Người quản lý hồ sơ của người học đã có tài khoản chỉ còn quyền xem.

**Chưa làm hoặc còn hạn chế**

- Tuổi tự khai, không kiểm tra được; xác minh giám hộ làm thủ công, không tải giấy tờ lên.
- Không gửi email lời mời.
- Chưa có giao diện cho phụ huynh tạo hồ sơ trẻ chưa có tài khoản; tài khoản gia sư chưa theo dõi được trên giao diện.
- Chưa có điểm số, bài kiểm tra nên báo cáo không có "kết quả bài".
- Break-glass cho Admin (mục 5.3) chưa làm; Admin không mở được bản ghi bằng bất kỳ cách nào.
- Chưa thử trên điện thoại thật và chưa có người dùng thật dùng thử.

### Phase 5 – Quản lý học tập dài hạn (L)

**Phạm vi:** lịch học định kỳ (ví dụ thứ 3 và 5, 19:00) sinh buổi trước 4–8 tuần; thanh toán theo gói hoặc theo kỳ; nghỉ và học bù; chính sách huỷ theo mốc (sửa V4); mục tiêu và mốc tiến bộ; báo cáo định kỳ; tạm dừng/kết thúc khoá; nhắc lịch.

**Admin:** cấu hình chính sách huỷ và phí; xử lý xung đột lịch hàng loạt (gia sư nghỉ, bị khoá); đối soát học phí gói; thống kê giữ chân và tỷ lệ nghỉ.

**Rủi ro:** hoàn tiền gói và trùng lịch dễ sai → tiền tính theo từng buổi dù mua theo gói; ràng buộc chống trùng ở DB.

**Nghiệm thu:** kịch bản 12 tuần có nghỉ, học bù, huỷ sát giờ cho số dư đúng đến đồng; không tạo được hai buổi trùng giờ.

#### Kết quả Phase 5 (14/12/2026)

**Đã làm**

- Chương trình nhiều buổi: gia sư tạo, công bố, đề xuất riêng; học viên đăng ký, thanh toán MOCK một lần, hệ thống đặt toàn bộ buổi vào lịch.
- Lộ trình: đánh giá đầu vào, mục tiêu, chủ đề theo giai đoạn, gắn buổi với chủ đề, trạng thái đã dạy, lịch sử thay đổi. Kết quả theo chủ đề tính riêng từ bài đã chấm.
- Bài tập, ngân hàng câu hỏi, kiểm tra có giờ, tự chấm trắc nghiệm, chấm tự luận.
- Tệp lưu một lần theo nội dung, gắn bằng tham chiếu; thư viện gom bản ghi, nhật ký, tài liệu, kết quả.
- Màn hình cho học viên, phụ huynh (chỉ xem), gia sư và `/admin/programs` (gói, đăng ký, tiền, khiếu nại, môn học, thống kê, chính sách). Báo cáo học tập có thêm kết quả bài.
- Sửa lỗi có sẵn: hoàn thành, huỷ và hoàn tiền buổi học không chặn thao tác đồng thời, có thể cộng ví hai lần.

**Chính sách tiền**

- Giá gói chia đều thành một khoản thanh toán cho mỗi buổi (buổi cuối nhận phần lẻ). Dùng lại Booking, Payment, Wallet; không có sổ kế toán riêng.
- Phí nền tảng 15% như buổi lẻ. Tiền vào ví gia sư khi buổi được hoàn thành hoặc bị huỷ muộn.
- Học viên huỷ (một buổi hoặc cả gói) sát giờ học hơn 24 giờ (Admin chỉnh được) thì buổi đó vẫn tính phí, trừ buổi gia sư đã đổi lịch.
- Gia sư hoặc Admin huỷ: buổi chưa bắt đầu được hoàn đủ.
- Chính sách này chỉ áp cho buổi trong gói; buổi lẻ giữ nguyên quy tắc cũ (huỷ trước giờ học hoàn đủ).

**Kiểm chứng**

| Việc | Kết quả |
| --- | --- |
| Unit test API / e2e (6 bộ) | 130/130 · 64/64 |
| Vòng đời gói 24 buổi: học bù, huỷ sát giờ, hoàn tiền, huỷ gói | đã trả + đã hoàn đúng bằng giá gói; số dư ví khớp các khoản đã giải ngân |
| Đồng thời: thanh toán, hoàn thành, huỷ buổi, hoàn tiền, huỷ gói, nộp bài | mỗi việc chỉ có hiệu lực một lần |
| Trình duyệt: tạo gói → mua → học liệu → kiểm tra → chấm → phụ huynh → huỷ → Admin | 15/15, không lỗi trang, không tràn ngang trên khung điện thoại 390 px |
| ESLint, TypeScript, build API và web | Đạt |

**Khác với kế hoạch**

- Toàn bộ buổi được sinh ngay khi mua (không sinh cuốn chiếu 4–8 tuần); chỉ có thanh toán trọn gói, không trả theo kỳ.
- Chống trùng lịch bằng khoá giao dịch và kiểm tra trong ứng dụng, chưa có ràng buộc ở DB.

**Chưa làm hoặc còn hạn chế**

- Chưa có tạm dừng khoá, nhắc lịch, xử lý xung đột hàng loạt khi gia sư nghỉ hoặc bị khoá, thống kê giữ chân; phí nền tảng không cấu hình được.
- Phụ huynh chưa đăng ký hoặc thanh toán thay cho con đã có tài khoản (do Phase 4 chưa cấp mức `MANAGE`).
- Mỗi bài chỉ nộp một lần; bài tập nộp muộn được đánh dấu, bài kiểm tra hết giờ chỉ tính câu đã lưu.
- Buổi đã qua giờ mà gia sư không bấm hoàn thành vẫn giữ tiền; Admin hoàn tiền thủ công ở trang Thanh toán.
- Chưa thử với người dùng thật, cổng thanh toán thật hay tải lớn.

### Phase 6 – Học tập cá nhân hoá bằng AI (L)

**Phạm vi:** bài luyện sinh từ nội dung **đã công bố** và điểm yếu; chấm trắc nghiệm bằng code; giải thích và hỏi đáp trong phạm vi khoá; gợi ý lịch ôn (tính bằng code).

**Admin:** hạn mức, chi phí, lọc và gỡ nội dung bị báo, tắt khẩn cấp.

**Rủi ro:** đáp án sai; trẻ em dùng AI không giám sát; chi phí tăng theo lượt hỏi.

**Nghiệm thu:** ≥ 95% đáp án đúng trên bộ kiểm có người chấm; hết hạn mức thì dừng rõ ràng; học viên A không truy được nội dung của học viên B.

#### Kết quả Phase 6 (14/12/2026)

**Đã làm**

- Một hệ AI duy nhất: mọi lời gọi Claude mới đi qua `AiGateway` (bật/tắt, hạn mức, ngân sách, ghi `AiUsage`). Chatbot cũ được nâng cấp: khách và phụ huynh chỉ tư vấn; học viên và gia sư có thêm công cụ học tập. Danh tính lấy từ phiên đăng nhập, mô hình không chọn được người.
- RAG: bản chép lời, nhật ký đã công bố, ghi chú riêng, học liệu (PDF, DOCX) và giáo án (chỉ gia sư). Quyền được tính lại trên dữ liệu sống ở mỗi truy vấn. Chia đoạn khoảng 700 ký tự có mốc thời gian hoặc trang; kết hợp BM25 (không phân biệt dấu) và embedding `multilingual-e5-small` chạy local; không có bằng chứng đủ gần thì trả về rỗng.
- Hỏi đáp bài giảng kèm thẻ nguồn (buổi, phút hoặc trang); mã nguồn mô hình tự đặt ra bị bỏ. Trang `/study` tìm lại nội dung mà không tốn lượt AI.
- Quiz (trắc nghiệm, đúng/sai, tự luận tự đối chiếu; chọn số lượng, độ khó, chủ đề yếu), flashcard ôn giãn cách, sơ đồ tư duy gập/mở. Câu hỏi và thẻ chỉ được giữ khi trích dẫn có thật trong đoạn nguồn, đáp án hợp lệ và không trùng. Lưu lại để làm lại; yêu cầu giống hệt không gọi API lần hai.
- Gia sư soạn từ buổi và tài liệu của mình, đưa câu hỏi vào ngân hàng câu hỏi.
- Số liệu và kế hoạch 7 ngày tính bằng code; Claude chỉ diễn giải khi được yêu cầu. Không suy diễn năng lực hay cảm xúc. Phụ huynh xem kết quả được chia sẻ ở báo cáo học tập, không vào được trợ lý học tập.
- Admin `/admin/ai`: mô hình, công tắc và hạn mức từng chức năng, tắt khẩn cấp, ngân sách; yêu cầu, token, chi phí, lỗi, quá giờ, độ trễ; hàng đợi; chỉ mục; dung lượng. Không hiển thị nội dung hay API key.

**Đánh giá truy xuất** (`apps/api/eval`, bộ tự soạn 30 đoạn và 55 câu hỏi, mô hình thật; ngưỡng chọn trên một nửa, đo trên nửa còn lại gồm 27 câu)

| Cấu hình | Recall@1 | Recall@5 | Từ chối đúng câu không có đáp án |
| --- | --- | --- | --- |
| Kết hợp, có ngưỡng bằng chứng (đang dùng) | 76,5% | 76,5% | 90% |
| Chỉ từ khóa, có ngưỡng (khi dịch vụ embedding ngưng) | 47,1% | 47,1% | 100% |
| Kết hợp, không ngưỡng | 88,2% | 100% | 0% |

Embedding câu hỏi trên CPU: p50 5 ms, p95 7 ms; lập chỉ mục 30 đoạn khoảng 1 giây. Ngưỡng chặt đổi bớt khả năng tìm thấy lấy việc ít bịa; cần hiệu chỉnh lại bằng câu hỏi thật.

**Kiểm chứng**

| Kiểm tra | Kết quả |
| --- | --- |
| Unit test API | 140/140 |
| E2E trên PostgreSQL thật, gồm 13 kịch bản Phase 6 (truy xuất trái phép, prompt injection, đồng ý AI, hạn mức, ngân sách, công tắc, lỗi dịch vụ, không trả tiền hai lần) | 77/77 |
| Đi qua giao diện web thật (Claude giả, embedding thật) | 12/12, không lỗi trang |
| ESLint, TypeScript, build API và web | Đạt |

**Chưa đạt hoặc chưa làm**

- **Chưa đo chất lượng câu trả lời và câu hỏi do Claude thật sinh ra**, nên chưa đạt tiêu chí "≥ 95% đáp án đúng trên bộ kiểm có người chấm". Kiểm tra bằng code chỉ xác nhận trích dẫn có thật, không xác nhận đáp án đúng.
- Chi phí và độ trễ của Claude chưa đo trên dữ liệu thật. Ước tính với Haiku 5.5: một quiz khoảng 0,002 USD, một câu hỏi bài giảng khoảng 0,0015 USD.
- Chưa có báo lỗi nội dung và lọc, gỡ nội dung bị báo.
- Không dùng pgvector (bản PostgreSQL này không có): vector lưu dạng mảng và so khớp toàn bộ trong phạm vi quyền. Mỗi truy vấn đọc lại các nguồn trong phạm vi, sẽ chậm khi dữ liệu lớn.
- Chưa đọc được PDF ảnh quét, PowerPoint; chưa có reranker.
- Học liệu và nhật ký đã công bố được gửi cho Claude mà không cần đồng ý riêng; bản chép lời thì cần cả hai bên. Rút đồng ý sau đó không xoá bộ ôn tập đã soạn (xoá bản chép lời hoặc mất quyền thì có).
- Với người có dữ liệu học tập, mọi câu hỏi cho chatbot đều tính vào hạn mức "trợ lý học tập".

### Phase 7 – Chất lượng, quản trị và triển khai (M)

**Phạm vi:** kiểm tra bảo mật, tải, khả năng truy cập; log có cấu trúc, cảnh báo; sao lưu và **phục hồi thử**; Docker cho web, API, worker, STT; hướng dẫn triển khai; rà lại toàn bộ Admin.

**Admin:** trang sức khoẻ hệ thống, chế độ bảo trì, xuất và xoá dữ liệu theo yêu cầu người dùng, phân biệt quyền Admin và Super Admin.

**Rủi ro:** máy chủ không có GPU làm STT chậm → tách STT thành dịch vụ cấu hình được, chấp nhận chạy trên máy có GPU khi demo.

**Nghiệm thu:** dựng từ máy sạch theo tài liệu; phục hồi sao lưu thành công; không còn lỗi mức nghiêm trọng hoặc cao.

#### Kết quả Phase 7 (14/12/2026)

Chi tiết và bằng chứng: [docs/acceptance-report.md](docs/acceptance-report.md). Unit 140/140, e2e 103/103, trình duyệt 4/4.

- Đã sửa: giấy tờ và tệp đính kèm lộ công khai (phần chính của Phase 0), XSS qua upload, hai lỗi đồng thời về tiền; bổ sung Admin; tài liệu; Docker và CI (chưa chạy).
- Chưa đạt: dựng từ máy sạch, chế độ bảo trì, xuất/xoá dữ liệu theo yêu cầu, phân biệt Admin và Super Admin, đánh giá AI có người chấm, thẩm định pháp lý.
- Phase 0: hàng đợi dùng bảng PostgreSQL thay cho pg-boss.

### Thứ tự phụ thuộc

```mermaid
flowchart LR
  P0 --> P1 --> P2 --> P3 --> P6
  P1 --> P4
  P1 --> P5
  P4 --> P7
  P5 --> P7
  P6 --> P7
```

Nếu thời gian đồ án hạn chế, nên làm **0 → 1 → 2 → 3 → 4**: đủ một câu chuyện hoàn chỉnh để trình diễn (đăng ký học → buổi học được ghi lại → AI tóm tắt → phụ huynh theo dõi). Phase 5 và 6 làm sau.

---

## 9. Ma trận quản trị

| Phase | Quản lý | Giám sát / thống kê | Cấu hình | Xử lý sự cố |
| --- | --- | --- | --- | --- |
| 0 | Giấy tờ riêng tư | Sức khoẻ dịch vụ | Giới hạn file | Job lỗi |
| 1 | Người dùng, khoá học | Phễu vòng đời, nhật ký | Hạn phản hồi | Khoá tài khoản, yêu cầu treo |
| 2 | Hàng đợi transcript | Dung lượng, phút xử lý, "báo vấn đề" | Thời gian lưu, giữ tiền | Chạy lại job, tạm giữ tiền |
| 3 | Tính năng AI | Token, chi phí, phản hồi sai | Mô hình, hạn mức | Tắt tính năng |
| 4 | Liên kết gia đình | Nhật ký truy cập | Ngưỡng tuổi, hạn lời mời | Thu hồi quyền |
| 5 | Lịch định kỳ, gói | Giữ chân, tỷ lệ nghỉ | Chính sách huỷ, phí | Đổi hàng loạt, đối soát |
| 6 | Nội dung luyện tập | Chất lượng, chi phí | Hạn mức, bộ lọc | Gỡ nội dung |
| 7 | Dữ liệu cá nhân | Cảnh báo, sao lưu | Bảo trì, phân cấp Admin | Phục hồi |

Chức năng quản trị hiện có (xác minh gia sư, lịch đặt, thanh toán, hoàn tiền, rút tiền) giữ nguyên trong mọi Phase và thuộc bộ kiểm thử hồi quy.

---

## 10. Rủi ro chung

| Rủi ro | Khả năng | Tác động | Giảm thiểu |
| --- | --- | --- | --- |
| Phạm vi quá lớn so với thời gian đồ án | Cao | Cao | Làm theo thứ tự ở mục 8, mỗi Phase tự chạy được |
| Lộ dữ liệu trẻ vị thành niên | Trung bình | Rất cao | Phase 0, chính sách tập trung, test phân quyền |
| STT không đạt WER | Trung bình | Cao | Benchmark sớm; gia sư sửa transcript; báo số thật |
| Chi phí AI vượt dự tính | Thấp | Trung bình | Hạn mức và trần, lưu kết quả |
| Di trú dữ liệu làm hỏng luồng cũ | Trung bình | Cao | Migration chỉ thêm, e2e trước khi sửa |
| Một máy laptop chạy mọi thứ khi demo | Cao | Trung bình | Kiểm tra RAM trước; dữ liệu demo chuẩn bị sẵn kết quả xử lý thật |

---

## 11. Kiểm thử theo tầng

- **Unit:** chính sách quyền, máy trạng thái khoá học, tính tiền.
- **API/integration:** mỗi endpoint mới có ca được phép và bị cấm.
- **E2E (Playwright):** một kịch bản cho mỗi vai trò trong mỗi Phase.
- **Chất lượng AI:** bộ đánh giá cố định, phiên bản hoá, chạy lại khi đổi mô hình hay prompt.

---

## 12. Quyết định cần chốt trước Phase 1

| # | Câu hỏi | Đề xuất |
| --- | --- | --- |
| 1 | Phụ huynh có đặt học cho con **không có tài khoản** không? | Có, dùng `LearnerProfile` |
| 2 | Khôi phục khiếu nại (đã gỡ trước đây) dưới dạng "báo vấn đề buổi học" gọn hơn? | Có, cần cho giữ tiền 48 giờ |
| 3 | Buổi online dùng gì? | Chỉ ghi âm và tải lên, không tự làm phòng video |
| 4 | Thanh toán thật hay giữ MOCK? | Giữ MOCK trong đồ án |
| 5 | Được phép gửi transcript cho Claude khi người dùng đồng ý? | Có, sau khi lọc thông tin liên hệ |
| 6 | Hạn nộp và số người làm? | Quyết định có làm Phase 5, 6 hay không |
