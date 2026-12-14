export type HeroAction = { label: string; icon: string } & ({ href: string } | { assistant: true });

export type HeroSlide = {
  id: string;
  /** Short name on the preview card. */
  tag: string;
  title: string;
  description: string;
  image: string;
  /** The portrait illustration is composed differently from the landscape artwork. */
  portrait?: boolean;
  primary: HeroAction;
  secondary: HeroAction;
};

export const heroSlides: HeroSlide[] = [
  {
    id: "intro",
    tag: "TutorConnect",
    title: "Tìm đúng gia\u00a0sư, học đúng nhịp\u00a0độ của\u00a0bạn",
    description:
      "Nền tảng kết nối gia sư 1-kèm-1: xem hồ sơ, khung giờ rảnh và học phí trước khi quyết định đặt lịch.",
    image: "/landding.png",
    portrait: true,
    primary: { label: "Tìm gia sư ngay", icon: "arrow_forward", href: "/tutors" },
    secondary: { label: "Xem cách hoạt động", icon: "play_circle", href: "#how-it-works" },
  },
  {
    id: "verified",
    tag: "Gia sư đã xác minh",
    title: "Hồ sơ được xét duyệt trước khi hiển thị",
    description:
      "Gia sư gửi giấy tờ và bằng cấp, quản trị viên kiểm tra rồi mới đưa hồ sơ lên danh sách tìm kiếm.",
    image: "/home/verified.svg",
    primary: { label: "Xem danh sách gia sư", icon: "verified", href: "/tutors" },
    secondary: { label: "Trở thành gia sư", icon: "school", href: "/register?role=TUTOR" },
  },
  {
    id: "subjects",
    tag: "Môn học",
    title: "Nhiều môn, nhiều cấp học, online hoặc trực tiếp",
    description:
      "Lọc theo môn, cấp học, khu vực và hình thức giảng dạy để thu hẹp danh sách đúng với nhu cầu.",
    image: "/home/subjects.svg",
    primary: { label: "Khám phá môn học", icon: "menu_book", href: "#subjects" },
    secondary: { label: "Tìm gia sư online", icon: "videocam", href: "/tutors?teachingMode=ONLINE" },
  },
  {
    id: "schedule",
    tag: "Đặt lịch",
    title: "Chọn giờ còn trống, biết trước học phí",
    description:
      "Đặt ngay trên lịch tuần của gia sư. Học phí theo giờ được niêm yết công khai trên từng hồ sơ.",
    image: "/home/schedule.svg",
    primary: { label: "Chọn gia sư để đặt lịch", icon: "event_available", href: "/tutors" },
    secondary: { label: "Tạo tài khoản", icon: "person_add", href: "/register" },
  },
  {
    id: "assistant",
    tag: "Trợ lý AI",
    title: "Chưa biết bắt đầu từ đâu? Hỏi trợ lý AI",
    description:
      "Mô tả môn cần học, ngân sách và thời gian rảnh. Trợ lý tìm, so sánh gia sư dựa trên dữ liệu của hệ thống.",
    image: "/home/assistant.svg",
    primary: { label: "Trò chuyện với trợ lý", icon: "auto_awesome", assistant: true },
    secondary: { label: "Tự tìm gia sư", icon: "search", href: "/tutors" },
  },
];

export const ASSISTANT_OPEN_EVENT = "tutorconnect:assistant-open";

/** Opens the floating assistant, optionally with a question typed in but not sent. */
export function openAssistant(draft?: string) {
  window.dispatchEvent(new CustomEvent(ASSISTANT_OPEN_EVENT, { detail: draft }));
}
