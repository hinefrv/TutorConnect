import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";

const columns = [
  {
    title: "Khám phá",
    links: [
      ["Tìm gia sư", "/tutors"],
      ["Môn học", "/#subjects"],
      ["Cách hoạt động", "/#how-it-works"],
      ["Trợ lý AI", "/#ai-assistant"],
    ],
  },
  {
    title: "Tài khoản",
    links: [
      ["Đăng nhập", "/auth/login"],
      ["Đăng ký học viên", "/register"],
      ["Trở thành gia sư", "/register?role=TUTOR"],
      ["Tin nhắn", "/messages"],
      ["Quyền riêng tư", "/privacy"],
    ],
  },
];

export function HomeFooter() {
  return (
    <footer className="bg-[var(--home-deep)] pb-28 pt-16 text-white lg:pb-12">
      <div className="home-container">
        <div className="grid gap-10 md:grid-cols-[1.6fr_1fr_1fr]">
          <div>
            <span className="inline-flex rounded-2xl bg-[var(--home-cream)] px-4 py-3">
              <BrandLogo />
            </span>
            <p className="mt-5 max-w-sm text-[15px] leading-7 text-white/70">
              Nền tảng kết nối gia sư 1-kèm-1 dành cho học sinh và phụ huynh Việt Nam. Hồ sơ được xét duyệt, học phí niêm yết rõ ràng.
            </p>
          </div>
          {columns.map((column) => (
            <nav aria-label={column.title} key={column.title}>
              <h2 className="text-sm font-semibold text-[var(--home-gold)]">{column.title}</h2>
              <ul className="mt-4 flex flex-col gap-3 text-[15px] text-white/75">
                {column.links.map(([label, href]) => (
                  <li key={href}>
                    <Link className="underline-offset-4 transition-colors hover:text-white hover:underline" href={href}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <p className="mt-12 border-t border-white/15 pt-6 text-sm text-white/60">© 2026 TutorConnect.</p>
      </div>
    </footer>
  );
}
