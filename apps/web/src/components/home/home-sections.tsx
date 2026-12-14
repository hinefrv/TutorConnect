import Link from "next/link";
import { Icon } from "@/components/ui";
import type { PublicSubject } from "@/lib/discovery-api";
import { Reveal } from "./reveal";

const values = [
  { icon: "verified_user", title: "Hồ sơ có xét duyệt", text: "Gia sư nộp giấy tờ và bằng cấp; hồ sơ chỉ hiển thị sau khi quản trị viên duyệt." },
  { icon: "payments", title: "Học phí công khai", text: "Mỗi hồ sơ ghi rõ học phí theo giờ để bạn cân đối trước khi đặt." },
  { icon: "calendar_month", title: "Lịch rảnh thực tế", text: "Chọn trực tiếp khung giờ còn trống trên lịch tuần của gia sư." },
  { icon: "forum", title: "Trao đổi ngay trên nền tảng", text: "Nhắn tin mục tiêu buổi học, nhận thông báo và theo dõi trạng thái lịch đặt." },
];

export function ValueSection() {
  return (
    <section className="py-[var(--home-section)]">
      <div className="home-container grid gap-10 lg:grid-cols-12 lg:gap-14">
        <Reveal className="lg:col-span-5">
          <h2 className="home-title">Việc chọn gia sư nên dựa trên thông tin, không phải may rủi.</h2>
          <p className="mt-5 max-w-md text-base leading-7 text-[var(--on-surface-variant)]">
            TutorConnect đặt những điều cần biết trước mặt bạn: người dạy là ai, dạy khi nào và học phí bao nhiêu.
          </p>
          <Link className="home-btn home-btn-solid mt-7" href="/tutors">
            Xem hồ sơ gia sư
            <Icon className="!text-[20px]" name="arrow_forward" />
          </Link>
        </Reveal>
        <ul className="grid gap-x-10 sm:grid-cols-2 lg:col-span-7">
          {values.map((item, index) => (
            <li className="border-t border-[var(--surface-container-highest)] py-7" key={item.title}>
              <Reveal delay={index * 80}>
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--primary)] text-white">
                  <Icon name={item.icon} />
                </span>
                <h3 className="mt-4 text-lg font-semibold">{item.title}</h3>
                <p className="mt-1.5 text-[15px] leading-6 text-[var(--on-surface-variant)]">{item.text}</p>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const subjectIcons: Record<string, string> = {
  "toan-hoc": "calculate",
  "tieng-anh": "translate",
  "vat-ly": "bolt",
  "hoa-hoc": "science",
  "sinh-hoc": "biotech",
  "ngu-van": "auto_stories",
  "lich-su": "history_edu",
  "dia-ly": "public",
  "tin-hoc": "computer",
};

export function SubjectSection({ subjects }: { subjects: PublicSubject[] }) {
  if (!subjects.length) return null;
  // The first tile is double width, so lead with the most common subjects.
  const lead = ["toan-hoc", "tieng-anh"];
  const rank = (subject: PublicSubject) => (lead.includes(subject.slug) ? lead.indexOf(subject.slug) : lead.length);
  const ordered = [...subjects].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "vi"));
  return (
    <section className="bg-[var(--surface-container)] py-[var(--home-section)]" id="subjects">
      <div className="home-container">
        <Reveal className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="home-title">Bạn muốn học môn gì?</h2>
          <p className="max-w-sm text-[15px] leading-6 text-[var(--on-surface-variant)]">
            Chọn một môn để xem gia sư đang nhận lớp, rồi lọc tiếp theo cấp học và học phí.
          </p>
        </Reveal>
        <ul className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {ordered.map((subject, index) => (
            <li className={index === 0 ? "col-span-2 min-w-0 sm:col-span-1 lg:col-span-2" : "min-w-0"} key={subject.id}>
              <Reveal className="h-full" delay={(index % 5) * 60}>
                <Link
                  className={`home-lift group flex h-full min-h-36 flex-col justify-between gap-5 rounded-[var(--home-radius)] p-5 ${index === 0 ? "bg-[var(--primary)] text-white" : "bg-white"}`}
                  href={`/tutors?subjectId=${encodeURIComponent(subject.id)}`}
                >
                  <span className="flex items-start justify-between">
                    <Icon className="!text-[32px] transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110" name={subjectIcons[subject.slug] ?? "school"} />
                    <Icon className="!text-[20px] -translate-x-2 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100" name="arrow_forward" />
                  </span>
                  <span>
                    <span className="block font-headline text-xl font-semibold [overflow-wrap:anywhere]">{subject.name}</span>
                    <span className={`mt-0.5 block text-xs ${index === 0 ? "text-white/75" : "text-[var(--on-surface-variant)]"}`}>{subject.category ?? "Môn học"}</span>
                  </span>
                </Link>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const steps = [
  { icon: "person_search", title: "Tìm theo nhu cầu", text: "Lọc theo môn, cấp học, khu vực, hình thức và mức học phí." },
  { icon: "fact_check", title: "Xem kỹ hồ sơ", text: "Đọc kinh nghiệm, môn dạy, giấy tờ đã xác minh và nhận xét nếu có." },
  { icon: "event_available", title: "Chọn giờ và đặt lịch", text: "Chọn khung giờ còn trống trên lịch tuần rồi gửi yêu cầu cho gia sư." },
  { icon: "task_alt", title: "Học và theo dõi", text: "Nhắn tin trước buổi học, theo dõi trạng thái lịch và thanh toán từng buổi." },
];

export function ProcessSection() {
  return (
    <section className="relative overflow-hidden bg-[var(--home-deep)] py-[var(--home-section)] text-white" id="how-it-works">
      <div aria-hidden="true" className="absolute -right-40 -top-56 h-[520px] w-[520px] rounded-full bg-[radial-gradient(circle,rgb(233_185_73/0.22),transparent_70%)]" />
      <div className="home-container relative">
        <Reveal>
          <h2 className="home-title max-w-2xl">Từ lúc tìm đến buổi học đầu tiên trong 4 bước</h2>
        </Reveal>
        <ol className="mt-14 grid gap-0 lg:grid-cols-4 lg:gap-6">
          {steps.map((step, index) => (
            <li className="relative border-l border-white/20 pb-10 pl-8 last:pb-0 lg:border-l-0 lg:border-t lg:pb-0 lg:pl-0 lg:pt-10" key={step.title}>
              <span aria-hidden="true" className="absolute -left-[7px] top-1 h-3.5 w-3.5 rounded-full bg-[var(--home-gold)] ring-4 ring-[var(--home-deep)] lg:-top-[7px] lg:left-0" />
              <Reveal delay={index * 120}>
                <p className="font-headline text-5xl font-semibold text-white/25">{`0${index + 1}`}</p>
                <Icon className="mt-4 !text-[30px] text-[var(--home-gold)]" name={step.icon} />
                <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 max-w-xs text-[15px] leading-6 text-white/70">{step.text}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const audiences = [
  {
    title: "Dành cho học viên",
    text: "Tìm người đồng hành phù hợp với mục tiêu học tập của bạn.",
    points: ["So sánh hồ sơ và học phí trước khi chọn", "Đặt lịch, nhắn tin trong một tài khoản", "Đánh giá gia sư sau buổi học đã hoàn thành"],
    cta: "Đăng ký học viên",
    href: "/register",
    tone: "bg-[var(--secondary-fixed)] text-[var(--on-surface)]",
    button: "home-btn-solid",
    icon: "backpack",
  },
  {
    title: "Dành cho gia sư",
    text: "Chủ động sắp xếp lịch dạy và học phí của riêng bạn.",
    points: ["Tự đặt học phí, môn dạy và khu vực", "Quản lý lịch rảnh và yêu cầu đặt lịch", "Theo dõi ví thu nhập và gửi yêu cầu rút tiền"],
    cta: "Trở thành gia sư",
    href: "/register?role=TUTOR",
    tone: "bg-[var(--primary)] text-white",
    button: "home-btn-light",
    icon: "cast_for_education",
  },
];

export function JoinSection() {
  return (
    <section className="py-[var(--home-section)]" id="resources">
      <div className="home-container grid gap-5 lg:grid-cols-2">
        {audiences.map((item, index) => (
          <Reveal className="h-full" delay={index * 120} key={item.title}>
            <div className={`relative flex h-full flex-col items-start overflow-hidden rounded-[2rem] p-7 sm:p-10 ${item.tone}`}>
              <Icon className="pointer-events-none absolute -bottom-8 -right-4 !text-[200px] opacity-[0.09]" name={item.icon} />
              <h2 className="font-headline text-3xl font-semibold">{item.title}</h2>
              <p className="mt-3 max-w-md text-[15px] leading-6 opacity-85">{item.text}</p>
              <ul className="my-7 flex flex-col gap-3 text-[15px]">
                {item.points.map((point) => (
                  <li className="flex gap-2.5" key={point}>
                    <Icon className="!text-[20px]" name="check_circle" />
                    {point}
                  </li>
                ))}
              </ul>
              <Link className={`home-btn mt-auto ${item.button}`} href={item.href}>
                {item.cta}
                <Icon className="!text-[20px]" name="arrow_forward" />
              </Link>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
