# Kiến trúc TutorConnect

Kèm theo: [ERD](erd.md), [API](api.md), [ma trận phân quyền](permissions.md), [vận hành](operations.md).

## Thành phần

```mermaid
flowchart LR
  B[Trình duyệt] -->|HTTPS| W[Next.js web :3000]
  B -->|REST + Socket.IO| A[NestJS API :3001]
  A --> P[(PostgreSQL)]
  A --> D[(Thư mục private: âm thanh, giấy tờ, học liệu)]
  A -->|HTTP nội bộ| S[Dịch vụ Python :8001<br/>ASR, embedding, đọc PDF/DOCX]
  A -->|HTTPS| C[Claude API]
  A -->|HTTPS| M[Resend email]
```

Worker chép lời, tóm tắt và lập chỉ mục chạy trong tiến trình API. Redis có trong Docker Compose nhưng luồng nghiệp vụ không phụ thuộc vào nó.

Bốn không gian giao diện dùng chung design system: Marketplace (công khai), Learning Workspace (học viên và phụ huynh), Teaching Workspace (`/tutor`), Admin (`/admin`). Học viên và phụ huynh dùng **cùng** trang, component và API; khác nhau chỉ ở `learnerCapabilities()`. `/family` là trang quản lý liên kết.

## Use case

```mermaid
flowchart LR
  V([Khách]) --> U1[Tìm và xem gia sư]
  V --> U2[Hỏi trợ lý tư vấn]
  H([Học viên]) --> U3[Đặt lịch, thanh toán MOCK]
  H --> U4[Đồng ý ghi âm, ôn tập, làm bài]
  F([Phụ huynh]) --> U5[Theo dõi theo quyền được cấp]
  G([Gia sư]) --> U6[Xác nhận lịch, dạy, công bố nhật ký]
  G --> U7[Soạn chương trình, chấm bài, rút tiền]
  Q([Admin]) --> U8[Duyệt, đối soát, giám sát, cấu hình]
```

## Lớp miền cốt lõi

```mermaid
classDiagram
  User "1" --> "0..1" TutorProfile
  User "1" --> "*" LearnerProfile : quản lý
  LearnerProfile "1" --> "*" AccessGrant
  TutorProfile "1" --> "*" AvailabilitySlot
  AvailabilitySlot "1" --> "*" Booking
  LearnerProfile "1" --> "*" Booking
  Booking "1" --> "0..1" Payment
  Booking "1" --> "0..1" LessonRecord
  LessonRecord "1" --> "*" RecordingConsent
  LessonRecord "1" --> "*" Recording
  Recording "1" --> "*" TranscriptSegment
  LessonRecord "1" --> "0..1" LessonReport
  Program "1" --> "*" ProgramEnrollment
  ProgramEnrollment "1" --> "*" Booking
```

## Trình tự: đặt lịch và thanh toán

```mermaid
sequenceDiagram
  actor H as Học viên
  participant A as API
  participant D as PostgreSQL
  actor G as Gia sư
  H->>A: POST /bookings
  A->>D: khoá theo học viên, kiểm trùng giờ, giữ slot (cập nhật có điều kiện)
  A-->>H: PENDING
  G->>A: PATCH /bookings/{id}/confirm
  H->>A: POST /payments (một booking một thanh toán)
  H->>A: PATCH /payments/{id}/mock-confirm
  A->>D: PENDING→PAID, tiền gia sư ở trạng thái HELD
  G->>A: PATCH /bookings/{id}/complete (sau giờ kết thúc)
  A->>D: CONFIRMED→COMPLETED, nhả tiền vào ví
```

## ASR: ghi âm đến bản chép lời

```mermaid
sequenceDiagram
  participant B as Trình duyệt
  participant A as API
  participant D as PostgreSQL
  participant W as Worker chép lời
  participant S as Dịch vụ ASR
  B->>A: đồng ý (cả hai phía)
  B->>A: tải âm thanh theo từng phần
  B->>A: hoàn tất
  A->>D: TranscriptionJob QUEUED
  W->>D: nhận việc (khoá có hạn, heartbeat)
  W->>S: POST /transcribe-file
  S-->>W: từng đoạn có mốc thời gian (NDJSON)
  W->>D: lưu TranscriptSegment, COMPLETED
```

- Mô hình chạy local (sherpa-onnx hoặc faster-whisper, chọn bằng `STT_MODEL`), âm thanh không rời máy chủ. Chi tiết và cách đo WER: [apps/stt/README.md](../apps/stt/README.md).
- Hàng đợi là bảng trong PostgreSQL. Khoá hết hạn thì việc được nhận lại, nên restart không làm mất việc. Tối đa 5 lần, giãn cách 30 giây nhân đôi; lỗi không thể sửa (quá dài, không đọc được, không có tiếng nói) không thử lại; dịch vụ chưa sẵn sàng thì chờ mà không tính lần thử.
- Rút đồng ý huỷ việc đang chờ hoặc đang chạy.

## AI tóm tắt

```mermaid
sequenceDiagram
  participant W as Worker tóm tắt
  participant G as AiGateway
  participant C as Claude
  participant D as PostgreSQL
  actor T as Gia sư
  W->>D: kiểm đồng ý AI của cả hai phía
  W->>G: giữ chỗ hạn mức và ngân sách
  G->>C: bản chép lời, đầu ra theo JSON schema
  C-->>W: ý chính + số dòng + trích dẫn
  W->>W: bỏ ý không khớp bản chép lời
  W->>D: lưu bản nháp
  T->>D: sửa và công bố
```

Tối đa 3 lần cho lỗi thử lại được. Học viên chỉ thấy bản gia sư đã công bố.

## RAG

1. Nguồn: bản chép lời, nhật ký đã công bố, ghi chú riêng của người hỏi, học liệu (giáo án chỉ gia sư). Đề kiểm tra và bài nộp không được lập chỉ mục.
2. Chia đoạn khoảng 700 ký tự, giữ mốc thời gian hoặc trang; embedding `multilingual-e5-small` chạy local.
3. Mỗi truy vấn: tính lại danh sách nguồn được đọc **từ dữ liệu hiện tại**; loại bản chép lời chưa đủ đồng ý AI; xếp hạng kết hợp BM25 (bỏ dấu) và cosine, có ngưỡng bằng chứng.
4. Đoạn tìm được đưa cho Claude như dữ liệu; nguồn mô hình tự đặt ra bị loại.

## Tool Calling

```mermaid
sequenceDiagram
  actor U as Người dùng
  participant A as AssistantService
  participant C as Claude
  participant T as Công cụ (backend)
  U->>A: câu hỏi
  loop tối đa 5 vòng
    A->>C: hội thoại + công cụ được phép
    C-->>A: tool_use
    A->>T: chạy với danh tính từ phiên đăng nhập
    T-->>A: dữ liệu đã lọc theo quyền
  end
  C-->>U: trả lời kèm nguồn
```

| Công cụ | Ai có |
|---|---|
| `search_tutors`, `get_tutor_details`, `get_tutor_availability`, `get_tutor_statistics`, `list_subjects` | mọi người |
| `get_my_bookings`, `get_my_payments`, `get_my_tutor_account` | đã đăng nhập, theo vai trò |
| `search_my_lessons`, `get_my_study_progress` | học viên, gia sư có dữ liệu học tập |

Công cụ chỉ đọc; mô hình không chọn được "người dùng nào". Giới hạn: 5 vòng, 60 giây, hạn mức mỗi người, ngân sách tháng, giới hạn theo IP. Chống prompt injection dựa trên quyền ở backend (không phải ở lời nhắc), nên nội dung độc trong tài liệu không mở thêm được dữ liệu; nó vẫn có thể làm sai lệch câu trả lời.
