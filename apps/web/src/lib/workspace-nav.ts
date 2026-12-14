import type { LearnerCapability } from "./learning-api";

export type DashboardRole = "admin" | "tutor" | "student";
export type DashboardSection =
  | "dashboard"
  | "users"
  | "tutors"
  | "students"
  | "enrollments"
  | "bookings"
  | "history"
  | "bookingRequests"
  | "payments"
  | "messages"
  | "notifications"
  | "reviews"
  | "profile"
  | "approvals"
  | "audit"
  | "recordings"
  | "journal"
  | "reports"
  | "family"
  | "programs"
  | "questions"
  | "library"
  | "study"
  | "ai"
  | "system"
  | "settings";

export type NavItem = {
  href: string;
  icon: string;
  key: DashboardSection;
  label: string;
  /** Learning Workspace only: hidden unless the viewed learner grants this. */
  requires?: LearnerCapability;
};

// One list per workspace. Later modules (lessons, documents, progress) are added here.
export const WORKSPACE_NAV: Record<DashboardRole, NavItem[]> = {
  student: [
    { key: "dashboard", href: "/dashboard", icon: "dashboard", label: "Tổng quan" },
    { key: "tutors", href: "/learning/tutors", icon: "school", label: "Gia sư của tôi", requires: "lessons:view" },
    { key: "bookings", href: "/bookings", icon: "event_available", label: "Lịch học", requires: "lessons:view" },
    { key: "history", href: "/learning/history", icon: "history", label: "Lịch sử học", requires: "lessons:view" },
    { key: "programs", href: "/programs", icon: "route", label: "Chương trình học" },
    { key: "library", href: "/library", icon: "local_library", label: "Thư viện", requires: "lessons:view" },
    { key: "study", href: "/study", icon: "psychology", label: "Ôn tập với AI", requires: "lessons:manage" },
    { key: "journal", href: "/learning/journal", icon: "menu_book", label: "Nhật ký học tập", requires: "lessons:view" },
    { key: "reports", href: "/learning/reports", icon: "summarize", label: "Báo cáo học tập", requires: "lessons:view" },
    { key: "payments", href: "/payments", icon: "payments", label: "Thanh toán", requires: "payments:view" },
    { key: "family", href: "/family", icon: "family_restroom", label: "Gia đình" },
    { key: "messages", href: "/messages", icon: "mail", label: "Tin nhắn" },
    { key: "notifications", href: "/notifications", icon: "notifications", label: "Thông báo" },
    { key: "settings", href: "/settings", icon: "settings", label: "Tài khoản" },
  ],
  tutor: [
    { key: "dashboard", href: "/tutor/dashboard", icon: "dashboard", label: "Tổng quan" },
    { key: "students", href: "/tutor/students", icon: "groups", label: "Học viên" },
    { key: "bookingRequests", href: "/tutor/booking-requests", icon: "fact_check", label: "Yêu cầu đặt lịch" },
    { key: "bookings", href: "/tutor/schedule", icon: "event_available", label: "Lịch dạy" },
    { key: "programs", href: "/tutor/programs", icon: "route", label: "Chương trình học" },
    { key: "questions", href: "/tutor/questions", icon: "quiz", label: "Ngân hàng câu hỏi" },
    { key: "library", href: "/tutor/library", icon: "local_library", label: "Thư viện" },
    { key: "study", href: "/tutor/study", icon: "psychology", label: "Soạn bài với AI" },
    { key: "journal", href: "/tutor/journal", icon: "menu_book", label: "Nhật ký giảng dạy" },
    { key: "payments", href: "/payments", icon: "account_balance_wallet", label: "Thu nhập & ví" },
    { key: "messages", href: "/messages", icon: "mail", label: "Tin nhắn" },
    { key: "notifications", href: "/notifications", icon: "notifications", label: "Thông báo" },
    { key: "reviews", href: "/tutor/reviews", icon: "star", label: "Đánh giá" },
    { key: "profile", href: "/tutor/profile", icon: "badge", label: "Hồ sơ" },
    { key: "settings", href: "/tutor/settings", icon: "settings", label: "Cài đặt" },
  ],
  admin: [
    { key: "dashboard", href: "/admin/dashboard", icon: "dashboard", label: "Tổng quan" },
    { key: "users", href: "/admin/users", icon: "groups", label: "Người dùng" },
    { key: "tutors", href: "/admin/tutors", icon: "verified_user", label: "Xác minh gia sư" },
    { key: "enrollments", href: "/admin/enrollments", icon: "school", label: "Đăng ký học" },
    { key: "programs", href: "/admin/programs", icon: "route", label: "Chương trình học" },
    { key: "bookings", href: "/admin/bookings", icon: "event_available", label: "Lịch đặt" },
    { key: "payments", href: "/admin/payments", icon: "payments", label: "Thanh toán & rút tiền" },
    { key: "recordings", href: "/admin/recordings", icon: "graphic_eq", label: "Bản ghi & nhận diện" },
    { key: "family", href: "/admin/family", icon: "family_restroom", label: "Phụ huynh & quyền" },
    { key: "ai", href: "/admin/ai", icon: "auto_awesome", label: "Quản lý AI" },
    { key: "reviews", href: "/admin/reviews", icon: "star", label: "Đánh giá" },
    { key: "system", href: "/admin/system", icon: "monitor_heart", label: "Hệ thống" },
    { key: "audit", href: "/admin/audit", icon: "receipt_long", label: "Nhật ký thao tác" },
    { key: "settings", href: "/admin/settings", icon: "settings", label: "Cài đặt" },
  ],
};

export function visibleNav(role: DashboardRole, capabilities?: LearnerCapability[]) {
  return WORKSPACE_NAV[role].filter((item) => !item.requires || !capabilities || capabilities.includes(item.requires));
}
