"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { AccountMenu, useSession } from "@/components/marketplace/account-menu";
import { Icon } from "@/components/ui";

const links = [
  { label: "Tìm gia sư", href: "/tutors" },
  { label: "Môn học", href: "#subjects" },
  { label: "Cách hoạt động", href: "#how-it-works" },
  { label: "Trở thành gia sư", href: "#resources" },
];

function subscribeScroll(onChange: () => void) {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
}

export function LandingHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const scrolled = useSyncExternalStore(subscribeScroll, () => window.scrollY > 24, () => false);
  const session = useSession();

  const solid = scrolled || menuOpen;
  const iconButton = `relative h-10 w-10 items-center justify-center rounded-full transition-colors ${
    solid ? "text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)]" : "text-white hover:bg-white/15"
  }`;

  return (
    <header
      className={`fixed inset-x-0 top-0 z-[var(--z-sticky)] border-b transition-[background-color,border-color,box-shadow] duration-300 ${
        solid
          ? "border-[var(--outline-variant)] bg-[var(--surface)]/95 shadow-[var(--shadow-raised)] backdrop-blur-md"
          : "border-transparent bg-transparent"
      }`}
      onKeyDown={(event) => event.key === "Escape" && setMenuOpen(false)}
    >
      <div className={`home-container flex items-center justify-between gap-4 transition-[min-height] duration-300 ${scrolled ? "min-h-16" : "min-h-[80px]"}`}>
        <span className={solid ? "" : "[&_*]:!text-white"}>
          <BrandLogo className="sm:shrink-0" />
        </span>

        <nav aria-label="Điều hướng trang chủ" className="hidden items-center gap-8 lg:flex">
          {links.map((link) => (
            <Link
              className={`relative py-1 text-sm font-medium after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-[var(--home-gold)] after:transition-transform hover:after:scale-x-100 ${
                solid ? "text-[var(--on-surface)]" : "text-white"
              }`}
              href={link.href}
              key={link.href}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          {session.state === "user" ? (
            <AccountMenu iconButtonClassName={iconButton} session={session} />
          ) : session.state === "guest" ? (
            <>
              <Link
                className={`whitespace-nowrap px-1 py-2 text-sm font-semibold sm:px-2 ${solid ? "text-[var(--on-surface)]" : "text-white"}`}
                href="/auth/login"
              >
                Đăng nhập
              </Link>
              <Link
                className={`hidden whitespace-nowrap rounded-full px-5 py-2.5 text-sm font-semibold transition hover:-translate-y-0.5 sm:inline-flex ${
                  solid ? "bg-[var(--primary)] text-white" : "bg-white text-[var(--primary)]"
                }`}
                href="/register"
              >
                Đăng ký
              </Link>
            </>
          ) : null}
          <button
            aria-controls="home-menu"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Đóng menu" : "Mở menu"}
            className={`inline-flex lg:hidden ${iconButton}`}
            onClick={() => setMenuOpen((value) => !value)}
            type="button"
          >
            <Icon name={menuOpen ? "close" : "menu"} />
          </button>
        </div>
      </div>

      {menuOpen ? (
        <nav aria-label="Menu di động" className="home-container flex flex-col pb-4 lg:hidden" id="home-menu">
          {[
            ...links,
            ...(session.state === "user" ? [] : [{ label: "Đăng ký", href: "/register" }]),
          ].map((link) => (
            <Link
              className="border-t border-[var(--outline-variant)] py-3.5 text-[15px] font-medium text-[var(--on-surface)]"
              href={link.href}
              key={link.href}
              onClick={() => setMenuOpen(false)}
            >
              {link.label}
            </Link>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
