"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { Icon } from "@/components/ui";

type Scene = {
  image: string;
  portrait?: boolean;
  tag: string;
  title: string;
  points: Array<[icon: string, text: string]>;
};

const scenes: Record<"login" | "student" | "tutor" | "verify" | "recovery", Scene> = {
  login: {
    image: "/landding.png",
    portrait: true,
    tag: "Chào mừng trở lại",
    title: "Học tiếp đúng nơi bạn đã dừng",
    points: [
      ["event_available", "Lịch học, tin nhắn và thanh toán ở cùng một nơi"],
      ["menu_book", "Xem lại nhật ký buổi học gia sư đã công bố"],
      ["family_restroom", "Phụ huynh theo dõi theo đúng quyền được cấp"],
    ],
  },
  student: {
    image: "/home/subjects.svg",
    tag: "Học viên và phụ huynh",
    title: "Tìm đúng gia sư, học đúng nhịp độ của bạn",
    points: [
      ["verified", "Hồ sơ gia sư được xét duyệt trước khi hiển thị"],
      ["payments", "Học phí theo giờ công khai trước khi đặt lịch"],
      ["calendar_month", "Chọn ngay khung giờ còn trống"],
    ],
  },
  tutor: {
    image: "/home/verified.svg",
    tag: "Trở thành gia sư",
    title: "Dạy theo cách của bạn, trên lịch của bạn",
    points: [
      ["badge", "Gửi hồ sơ và giấy tờ để quản trị viên xét duyệt"],
      ["schedule", "Tự mở khung giờ rảnh và nhận yêu cầu đặt lịch"],
      ["account_balance_wallet", "Theo dõi thu nhập và yêu cầu rút tiền"],
    ],
  },
  verify: {
    image: "/home/schedule.svg",
    tag: "Một bước nữa",
    title: "Xác nhận email để tài khoản là của bạn",
    points: [
      ["mail", "Mã 6 chữ số có hiệu lực trong 10 phút"],
      ["shield", "Tài khoản chỉ dùng được sau khi nhập đúng mã"],
    ],
  },
  recovery: {
    image: "/home/assistant.svg",
    tag: "Khôi phục tài khoản",
    title: "Quên mật khẩu? Lấy lại trong hai bước",
    points: [
      ["lock_reset", "Mã đặt lại có hiệu lực trong 15 phút"],
      ["devices", "Đổi mật khẩu xong, các phiên đăng nhập cũ bị thu hồi"],
    ],
  },
};

export function AuthShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const role = useSearchParams().get("role");
  const key =
    pathname === "/register" ? (role === "TUTOR" ? "tutor" : "student")
    : pathname === "/verify-email" ? "verify"
    : pathname === "/auth/login" ? "login"
    : "recovery";
  const scene = scenes[key];
  const other = pathname === "/auth/login" ? { href: "/register", label: "Tạo tài khoản" } : { href: "/auth/login", label: "Đăng nhập" };

  return (
    <div className="home auth text-[var(--on-surface)]">
      <aside aria-label="Giới thiệu TutorConnect" className="auth-aside">
        <div aria-hidden="true" className="auth-art" data-portrait={scene.portrait ?? false} key={scene.image}>
          <Image alt="" fill loading="eager" sizes="(min-width: 1024px) 55vw, 100vw" src={scene.image} unoptimized={!scene.portrait} />
        </div>
        <div aria-hidden="true" className="auth-shade" />

        <span className="self-start [&_*]:!text-white">
          <BrandLogo />
        </span>

        <div className="auth-story max-w-[34rem]" key={key}>
          <p className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--home-gold)]" />
            {scene.tag}
          </p>
          <p className="font-headline mt-3 text-balance text-[clamp(1.35rem,3vw,2.5rem)] font-semibold leading-[1.18] tracking-[-0.02em]">
            {scene.title}
          </p>
          <ul className="mt-6 hidden flex-col gap-3 lg:flex">
            {scene.points.map(([icon, text]) => (
              <li className="flex items-center gap-3 text-[15px] leading-6 text-white/85" key={text}>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/20 bg-white/10 text-[var(--home-gold)]">
                  <Icon className="!text-[20px]" name={icon} />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="auth-sheet">
        <nav aria-label="Điều hướng tài khoản" className="auth-panel mb-4 flex items-center justify-between gap-3 text-sm font-semibold">
          <Link className="inline-flex min-h-11 items-center gap-1.5 text-[var(--on-surface-variant)] transition-colors hover:text-[var(--primary)]" href="/">
            <Icon className="!text-[20px]" name="arrow_back" />
            Trang chủ
          </Link>
          <Link
            className="inline-flex min-h-11 items-center rounded-full border border-[var(--surface-container-highest)] px-4 text-[var(--primary)] transition hover:border-[var(--primary)] hover:bg-white"
            href={other.href}
          >
            {other.label}
          </Link>
        </nav>
        {/* Keyed so that each screen plays its entrance. */}
        <div className="flex flex-1 items-center" key={pathname}>
          <div className="auth-panel auth-enter">{children}</div>
        </div>
        <p className="auth-panel mt-8 text-center text-xs text-[var(--on-surface-variant)]">
          <Link className="inline-flex min-h-6 items-center underline-offset-4 hover:underline" href="/privacy">
            Quyền riêng tư và ghi âm
          </Link>
        </p>
      </main>
    </div>
  );
}
