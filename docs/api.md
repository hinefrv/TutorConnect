# API TutorConnect

190 route, tiền tố `/api/v1`. Sinh tự động bằng `node apps/api/scripts/api-doc.js`, đừng sửa tay.
Bản máy đọc: `GET /api/v1/docs/openapi.json`.

"Ai gọi được" là lớp kiểm tra ở cổng; quyền trên từng bản ghi (chủ sở hữu, quyền gia đình) được kiểm tra trong service, xem `docs/permissions.md`.

## Account

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| PATCH | `/account/password` | signed-in |  |
| PATCH | `/account/profile` | signed-in |  |
| POST | `/account/avatar` | signed-in |  |

## AdminAi

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/admin/ai` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/ai/settings` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/ai/index/rebuild` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/ai/jobs/{lessonId}/cancel` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/ai/jobs/{lessonId}/retry` | ADMIN, SUPER_ADMIN |  |

## AdminFamily

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/admin/family` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/family/learners/{id}/birth-date` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/family/policy` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/family/invites/{id}/reject` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/family/invites/{id}/verify` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/family/links/{id}/revoke` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/family/support/{id}/resolve` | ADMIN, SUPER_ADMIN |  |

## AdminOperations

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/admin/audit-logs` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/bookings/{id}` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/bookings` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/enrollments` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/payments` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/summary` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/users` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/withdrawals` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/bookings/{id}/cancel` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/payments/{id}/refund` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/users/{id}/suspend` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/users/{id}/unsuspend` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/withdrawals/{id}/paid` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/withdrawals/{id}/processing` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/withdrawals/{id}/reject` | ADMIN, SUPER_ADMIN |  |

## AdminPrograms

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/admin/programs` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/programs/policy` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/programs/subjects/{id}` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/programs/disputes/{id}/resolve` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/programs/enrollments/{id}/cancel` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/programs/subjects` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/programs/{id}/archive` | ADMIN, SUPER_ADMIN |  |

## AdminRecordings

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/admin/recordings-status` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/recordings` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/recording-settings` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/recordings/{id}/cancel` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/recordings/{id}/retry` | ADMIN, SUPER_ADMIN |  |

## AdminReviews

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/admin/reviews` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/reviews/{id}/hide` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/reviews/{id}/restore` | ADMIN, SUPER_ADMIN |  |

## AdminSystem

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/admin/system/events` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/system/platform-fee` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/system` | ADMIN, SUPER_ADMIN |  |
| POST | `/admin/system/announcements` | ADMIN, SUPER_ADMIN |  |
| PUT | `/admin/system/platform-fee` | ADMIN, SUPER_ADMIN |  |

## AdminTutors

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/admin/tutors/{id}` | ADMIN, SUPER_ADMIN |  |
| GET | `/admin/tutors` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/tutors/{id}/approve` | ADMIN, SUPER_ADMIN |  |
| PATCH | `/admin/tutors/{id}/reject` | ADMIN, SUPER_ADMIN |  |

## App

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/` | public |  |

## Assistant

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/assistant/suggestions` | public, more when signed in |  |
| POST | `/assistant/chat` | public, more when signed in | có |

## Auth

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/auth/csrf-token` | public |  |
| GET | `/auth/me` | signed-in |  |
| POST | `/auth/forgot-password` | public | có |
| POST | `/auth/login` | public | có |
| POST | `/auth/logout` | public |  |
| POST | `/auth/refresh` | public | có |
| POST | `/auth/register` | public | có |
| POST | `/auth/resend-verification` | public | có |
| POST | `/auth/reset-password` | public | có |
| POST | `/auth/verify-email` | public | có |

## Bookings

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/bookings/me` | signed-in |  |
| GET | `/bookings/{id}` | signed-in |  |
| PATCH | `/bookings/{id}/cancel` | signed-in | có |
| PATCH | `/bookings/{id}/complete` | signed-in |  |
| PATCH | `/bookings/{id}/confirm` | signed-in |  |
| POST | `/bookings` | signed-in | có |

## Docs

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/docs/openapi.json` | public |  |

## Family

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| DELETE | `/family/invites/{id}` | signed-in |  |
| DELETE | `/family/links/{id}` | signed-in |  |
| GET | `/family` | signed-in |  |
| PATCH | `/family/links/{id}` | signed-in |  |
| POST | `/family/invites/{id}/accept` | signed-in |  |
| POST | `/family/invites/{id}/decline` | signed-in |  |
| POST | `/family/invites` | signed-in | có |
| POST | `/family/support` | signed-in |  |
| PUT | `/family/birth-date` | signed-in |  |

## Intelligence

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| DELETE | `/lesson-records/{bookingId}/ai-consent` | signed-in |  |
| GET | `/journal` | signed-in |  |
| GET | `/lesson-records/{bookingId}` | signed-in |  |
| GET | `/transcript-segments/{id}/edits` | signed-in |  |
| POST | `/lesson-records/{bookingId}/report/publish` | signed-in |  |
| POST | `/lesson-records/{bookingId}/summary` | signed-in |  |
| PUT | `/lesson-records/{bookingId}/ai-consent` | signed-in |  |
| PUT | `/lesson-records/{bookingId}/note` | signed-in |  |
| PUT | `/lesson-records/{bookingId}/report` | signed-in |  |
| PUT | `/transcript-segments/{id}/highlight` | signed-in |  |
| PUT | `/transcript-segments/{id}` | signed-in |  |

## Learning

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/learning/me` | signed-in |  |
| GET | `/learning/overview` | signed-in |  |
| GET | `/learning/reports` | signed-in |  |
| GET | `/teaching/students` | signed-in |  |

## Lessons

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| DELETE | `/lessons/{bookingId}/consent` | signed-in |  |
| DELETE | `/recordings/{id}` | signed-in |  |
| GET | `/lessons/{bookingId}` | signed-in |  |
| GET | `/recordings/{id}/audio` | signed-in |  |
| GET | `/recordings/{id}/parts` | signed-in |  |
| GET | `/recordings/{id}/transcript` | signed-in |  |
| POST | `/lessons/{bookingId}/end` | signed-in |  |
| POST | `/lessons/{bookingId}/join` | signed-in |  |
| POST | `/lessons/{bookingId}/recordings` | signed-in |  |
| POST | `/lessons/{bookingId}/start` | signed-in |  |
| POST | `/recordings/{id}/complete` | signed-in |  |
| POST | `/recordings/{id}/retry` | signed-in |  |
| PUT | `/lessons/{bookingId}/consent` | signed-in |  |
| PUT | `/recordings/{id}/parts/{index}` | signed-in |  |

## Messages

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| DELETE | `/messages/conversations/{id}/messages/{messageId}` | signed-in |  |
| DELETE | `/messages/conversations/{id}` | signed-in |  |
| GET | `/messages/attachments/{id}` | signed-in |  |
| GET | `/messages/conversations/{id}/messages` | signed-in |  |
| GET | `/messages/conversations` | signed-in |  |
| PATCH | `/messages/conversations/{id}/messages/{messageId}/recall` | signed-in |  |
| POST | `/messages/conversations/{id}/messages` | signed-in | có |
| POST | `/messages/conversations` | signed-in |  |

## Notifications

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/notifications/me` | signed-in |  |
| PATCH | `/notifications/me/read-all` | signed-in |  |
| PATCH | `/notifications/{id}/read` | signed-in |  |

## Payments

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/payments/me` | signed-in |  |
| GET | `/payments/{id}` | signed-in |  |
| PATCH | `/payments/{id}/mock-confirm` | signed-in | có |
| POST | `/payments` | signed-in | có |

## Programs

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| DELETE | `/assignments/{id}` | signed-in |  |
| DELETE | `/enrollments/{id}/topics/{topicId}` | signed-in |  |
| DELETE | `/learning-files/{id}` | signed-in |  |
| DELETE | `/questions/{id}` | signed-in |  |
| GET | `/assignments/{id}` | signed-in |  |
| GET | `/enrollments/{id}` | signed-in |  |
| GET | `/learning-files/mine` | signed-in |  |
| GET | `/learning-files/{id}` | signed-in |  |
| GET | `/library` | signed-in |  |
| GET | `/programs/mine` | signed-in |  |
| GET | `/programs/offers` | signed-in |  |
| GET | `/questions` | signed-in |  |
| PATCH | `/enrollments/{id}/plan` | signed-in |  |
| PATCH | `/enrollments/{id}/topics/{topicId}` | signed-in |  |
| POST | `/assignments/{id}/start` | signed-in |  |
| POST | `/assignments/{id}/submit` | signed-in |  |
| POST | `/enrollments/{id}/assignments` | signed-in |  |
| POST | `/enrollments/{id}/cancel` | signed-in |  |
| POST | `/enrollments/{id}/disputes` | signed-in |  |
| POST | `/enrollments/{id}/files/reuse` | signed-in |  |
| POST | `/enrollments/{id}/files` | signed-in |  |
| POST | `/enrollments/{id}/pay` | signed-in |  |
| POST | `/enrollments/{id}/topics` | signed-in |  |
| POST | `/program-sessions/{id}/reschedule` | signed-in |  |
| POST | `/programs/{id}/archive` | signed-in |  |
| POST | `/programs/{id}/publish` | signed-in |  |
| POST | `/programs/{id}/register` | signed-in |  |
| POST | `/programs` | signed-in |  |
| POST | `/questions` | signed-in |  |
| PUT | `/assignments/{id}/answers` | signed-in |  |
| PUT | `/assignments/{id}/grade` | signed-in |  |
| PUT | `/enrollments/{id}/sessions/{bookingId}/topics` | signed-in |  |
| PUT | `/programs/{id}` | signed-in |  |

## PublicTutors

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/tutors/search` | public |  |
| GET | `/tutors/{id}/availability` | public |  |
| GET | `/tutors/{id}` | public |  |

## Reviews

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/reviews/eligible` | signed-in |  |
| GET | `/tutors/{id}/reviews` | public |  |
| POST | `/reviews` | signed-in |  |

## Speech

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| POST | `/speech/transcriptions` | public, more when signed in | có |

## Study

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| DELETE | `/study/sets/{id}` | signed-in |  |
| GET | `/study/search` | signed-in | có |
| GET | `/study/sets/{id}` | signed-in |  |
| GET | `/study` | signed-in |  |
| POST | `/study/plan/explain` | signed-in | có |
| POST | `/study/sets/{id}/attempts` | signed-in |  |
| POST | `/study/sets/{id}/cards/{card}` | signed-in |  |
| POST | `/study/sets/{id}/question-bank` | signed-in |  |
| POST | `/study/sets` | signed-in | có |

## Subjects

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/subjects` | public |  |

## Tutors

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| DELETE | `/tutors/me/availability` | signed-in |  |
| GET | `/tutors/documents/{id}/file` | signed-in |  |
| GET | `/tutors/me/availability` | signed-in |  |
| GET | `/tutors/me/documents` | signed-in |  |
| GET | `/tutors/me` | signed-in |  |
| PATCH | `/tutors/me` | signed-in |  |
| POST | `/tutors/documents/upload` | signed-in |  |
| POST | `/tutors/me/availability` | signed-in |  |
| POST | `/tutors/me/avatar` | signed-in |  |
| POST | `/tutors/me/submit-verification` | signed-in |  |
| POST | `/tutors/me` | signed-in |  |

## Wallet

| Phương thức | Đường dẫn | Ai gọi được | Giới hạn tần suất |
|---|---|---|---|
| GET | `/wallet/me` | signed-in |  |
| POST | `/wallet/withdrawals` | signed-in |  |
