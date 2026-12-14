# ERD TutorConnect

53 bảng. Sinh từ `apps/api/prisma/schema.prisma` bằng `node apps/api/scripts/erd-doc.js`, đừng sửa tay. Sơ đồ chỉ liệt kê khoá, trạng thái và vai trò; cột đầy đủ xem trong schema.

```mermaid
erDiagram
  User ||--o{ RefreshToken : "user"
  User ||--o| TutorProfile : "user"
  TutorProfile ||--o{ TutorSubject : "tutorProfile"
  Subject ||--o{ TutorSubject : "subject"
  TutorProfile ||--o{ TutorDocument : "tutorProfile"
  User ||--o{ TutorDocument : "uploadedBy"
  User |o--o{ TutorDocument : "reviewedBy"
  TutorProfile ||--o{ AvailabilitySlot : "tutorProfile"
  User ||--o{ Booking : "student"
  TutorProfile ||--o{ Booking : "tutorProfile"
  AvailabilitySlot ||--o{ Booking : "availabilitySlot"
  User |o--o{ Booking : "cancelledBy"
  LearnerProfile |o--o{ Booking : "learner"
  Enrollment |o--o{ Booking : "enrollment"
  Subject |o--o{ Booking : "subject"
  ProgramEnrollment |o--o{ Booking : "programEnrollment"
  User ||--o{ LearnerProfile : "manager"
  User |o--o| LearnerProfile : "user"
  LearnerProfile ||--o{ AccessGrant : "learner"
  User ||--o{ AccessGrant : "user"
  LearnerProfile ||--o{ Enrollment : "learner"
  TutorProfile ||--o{ Enrollment : "tutorProfile"
  Booking ||--o| Review : "booking"
  User ||--o{ Review : "student"
  TutorProfile ||--o{ Review : "tutorProfile"
  TutorProfile ||--o| TutorWallet : "tutorProfile"
  TutorWallet ||--o{ Withdrawal : "wallet"
  TutorProfile ||--o{ Withdrawal : "tutorProfile"
  Booking ||--o| Payment : "booking"
  User ||--o{ Payment : "payer"
  Booking |o--o| Conversation : "booking"
  Conversation ||--o{ ConversationParticipant : "conversation"
  User ||--o{ ConversationParticipant : "user"
  Conversation ||--o{ Message : "conversation"
  User ||--o{ Message : "sender"
  Message ||--o{ MessageAttachment : "message"
  User ||--o{ MessageAttachment : "uploadedBy"
  Message ||--o{ MessageDeletion : "message"
  User ||--o{ MessageDeletion : "user"
  User ||--o{ AdminAuditLog : "actor"
  User ||--o{ Notification : "user"
  Booking ||--o| LessonRecord : "booking"
  LessonRecord ||--o{ RecordingConsent : "lesson"
  User ||--o{ RecordingConsent : "user"
  LessonRecord ||--o{ Recording : "lesson"
  User ||--o{ Recording : "createdBy"
  Recording ||--o{ RecordingPart : "recording"
  Recording ||--o| TranscriptionJob : "recording"
  Recording ||--o{ TranscriptSegment : "recording"
  TranscriptSegment ||--o{ TranscriptEdit : "segment"
  LessonRecord ||--o{ LessonNote : "lesson"
  LessonRecord ||--o| LessonReport : "lesson"
  LessonRecord ||--o| SummaryJob : "lesson"
  LearnerProfile |o--o{ FamilyInvite : "learner"
  User ||--o{ FamilyInvite : "inviter"
  User |o--o{ FamilyInvite : "guardian"
  User ||--o{ FamilySupportRequest : "user"
  LearnerProfile ||--o{ FamilyEvent : "learner"
  TutorProfile ||--o{ Program : "tutorProfile"
  Subject |o--o{ Program : "subject"
  Program ||--o{ ProgramEnrollment : "program"
  LearnerProfile ||--o{ ProgramEnrollment : "learner"
  ProgramEnrollment ||--o{ ProgramTopic : "enrollment"
  Booking ||--o{ BookingTopic : "booking"
  ProgramTopic ||--o{ BookingTopic : "topic"
  ProgramEnrollment ||--o{ PlanChange : "enrollment"
  TutorProfile ||--o{ Question : "tutorProfile"
  ProgramEnrollment ||--o{ Assignment : "enrollment"
  ProgramTopic |o--o{ Assignment : "topic"
  Assignment ||--o| Submission : "assignment"
  LearningFile ||--o{ LearningFileLink : "file"
  ProgramEnrollment ||--o{ LearningFileLink : "enrollment"
  Assignment |o--o{ LearningFileLink : "assignment"
  ProgramEnrollment ||--o{ ProgramDispute : "enrollment"
  User ||--o{ StudySet : "owner"
  StudySet ||--o{ StudyAttempt : "set"
  StudySet ||--o{ CardReview : "set"
  User {
    String id PK
    String email UK
    String phone UK
    UserRole role
    UserStatus status
  }
  RefreshToken {
    String id PK
    String userId FK
  }
  TutorProfile {
    String id PK
    String userId FK
  }
  Subject {
    String id PK
    String name UK
    String slug UK
  }
  TutorSubject {
    String id PK
    String tutorProfileId FK
    String subjectId FK
  }
  TutorDocument {
    String id PK
    String tutorProfileId FK
    String uploadedById FK
    String reviewedById FK
    TutorDocumentStatus status
  }
  AvailabilitySlot {
    String id PK
    String tutorProfileId FK
  }
  Booking {
    String id PK
    String studentId FK
    String tutorProfileId FK
    String availabilitySlotId FK
    BookingStatus status
    String cancelledById FK
    String learnerId FK
    String enrollmentId FK
    String subjectId FK
    String programEnrollmentId FK
  }
  LearnerProfile {
    String id PK
    String managerId FK
    String userId FK
  }
  AccessGrant {
    String id PK
    String learnerId FK
    String userId FK
  }
  Enrollment {
    String id PK
    String learnerId FK
    String tutorProfileId FK
  }
  Review {
    String id PK
    String bookingId FK
    String studentId FK
    String tutorProfileId FK
  }
  TutorWallet {
    String id PK
    String tutorProfileId FK
  }
  Withdrawal {
    String id PK
    String walletId FK
    String tutorProfileId FK
    WithdrawalStatus status
  }
  Payment {
    String id PK
    String bookingId FK
    String payerId FK
    PaymentStatus status
  }
  Conversation {
    String id PK
    String bookingId FK
  }
  ConversationParticipant {
    String id PK
    String conversationId FK
    String userId FK
  }
  Message {
    String id PK
    String conversationId FK
    String senderId FK
  }
  MessageAttachment {
    String id PK
    String messageId FK
    String uploadedById FK
  }
  MessageDeletion {
    String id PK
    String messageId FK
    String userId FK
  }
  AdminAuditLog {
    String id PK
    String actorId FK
  }
  Notification {
    String id PK
    String userId FK
  }
  LessonRecord {
    String id PK
    String bookingId FK
  }
  RecordingConsent {
    String id PK
    String lessonId FK
    String userId FK
  }
  Recording {
    String id PK
    String lessonId FK
    String createdById FK
    RecordingStatus status
  }
  RecordingPart {
    String recordingId FK
  }
  TranscriptionJob {
    String id PK
    String recordingId FK
    JobStatus status
  }
  TranscriptSegment {
    String id PK
    String recordingId FK
  }
  SystemSetting {
    String key PK
  }
  TranscriptEdit {
    String id PK
    String segmentId FK
  }
  LessonNote {
    String lessonId FK
  }
  LessonReport {
    String id PK
    String lessonId FK
  }
  SummaryJob {
    String id PK
    String lessonId FK
    JobStatus status
  }
  AiUsage {
    String id PK
    String status
  }
  FamilyInvite {
    String id PK
    String inviterId FK
    String learnerId FK
    String guardianId FK
    InviteStatus status
  }
  FamilySupportRequest {
    String id PK
    String userId FK
    SupportStatus status
  }
  FamilyEvent {
    String id PK
    String learnerId FK
  }
  Program {
    String id PK
    String tutorProfileId FK
    String subjectId FK
    ProgramStatus status
  }
  ProgramEnrollment {
    String id PK
    String programId FK
    String learnerId FK
    ProgramEnrollmentStatus status
  }
  ProgramTopic {
    String id PK
    String enrollmentId FK
    TopicStatus status
  }
  BookingTopic {
    String bookingId FK
    String topicId FK
  }
  PlanChange {
    String id PK
    String enrollmentId FK
  }
  Question {
    String id PK
    String tutorProfileId FK
  }
  Assignment {
    String id PK
    String enrollmentId FK
    String topicId FK
  }
  Submission {
    String id PK
    String assignmentId FK
  }
  LearningFile {
    String id PK
  }
  LearningFileLink {
    String id PK
    String fileId FK
    String enrollmentId FK
    String assignmentId FK
  }
  ProgramDispute {
    String id PK
    String enrollmentId FK
    SupportStatus status
  }
  KnowledgeChunk {
    String id PK
  }
  StudySet {
    String id PK
    String ownerId FK
  }
  StudyAttempt {
    String id PK
    String setId FK
  }
  CardReview {
    String setId FK
  }
  SystemEvent {
    String id PK
    Int status
  }
```
