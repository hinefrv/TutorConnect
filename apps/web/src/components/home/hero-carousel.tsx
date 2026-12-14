"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { Icon } from "@/components/ui";
import { heroSlides, openAssistant, type HeroAction, type HeroSlide } from "./slides";

const COUNT = heroSlides.length;
const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const media = window.matchMedia(REDUCED);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function HeroCarousel() {
  const [{ index, previous, origin }, setState] = useState<{
    index: number;
    previous: number | null;
    origin: CSSProperties;
  }>({ index: 0, previous: null, origin: {} });
  const [userPaused, setUserPaused] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [offscreen, setOffscreen] = useState(false);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia(REDUCED).matches, () => false);
  const root = useRef<HTMLElement>(null);
  const swipeStart = useRef<number | null>(null);

  const slide = heroSlides[index];
  const autoplay = !userPaused && !reducedMotion;

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setOffscreen(!entry.isIntersecting), { threshold: 0.25 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function goTo(next: number, from?: HTMLElement) {
    const target = (next + COUNT) % COUNT;
    if (target === index) return;
    // The new background grows out of the clicked card, or slides in from the right.
    let start: Record<string, string> = { "--from-l": "100%" };
    const banner = root.current?.getBoundingClientRect();
    const card = from?.getBoundingClientRect();
    if (banner && card) {
      start = {
        "--from-t": `${card.top - banner.top}px`,
        "--from-r": `${banner.right - card.right}px`,
        "--from-b": `${banner.bottom - card.bottom}px`,
        "--from-l": `${card.left - banner.left}px`,
      };
    }
    setState({ index: target, previous: index, origin: start as CSSProperties });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowRight") goTo(index + 1);
    if (event.key === "ArrowLeft") goTo(index - 1);
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse" || reducedMotion) return;
    const box = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--px", ((event.clientX - box.left) / box.width - 0.5).toFixed(3));
    event.currentTarget.style.setProperty("--py", ((event.clientY - box.top) / box.height - 0.5).toFixed(3));
  }

  const engage = { onPointerEnter: () => setEngaged(true), onPointerLeave: () => setEngaged(false) };

  return (
    <section
      aria-label="Giới thiệu TutorConnect"
      aria-roledescription="carousel"
      className="hero"
      data-paused={engaged || offscreen}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setEngaged(false);
      }}
      onFocus={(event) => {
        if (event.target.matches(":focus-visible")) setEngaged(true);
      }}
      onKeyDown={onKeyDown}
      onPointerMove={onPointerMove}
      onTouchEnd={(event) => {
        if (swipeStart.current === null) return;
        const distance = event.changedTouches[0].clientX - swipeStart.current;
        swipeStart.current = null;
        if (Math.abs(distance) > 56) goTo(index + (distance < 0 ? 1 : -1));
      }}
      onTouchStart={(event) => {
        swipeStart.current = event.touches[0].clientX;
      }}
      ref={root}
    >
      <h1 className="tc-sr-only">TutorConnect – Tìm và đặt lịch học với gia sư</h1>

      {previous !== null ? <SlideArt key={`under-${previous}`} slide={heroSlides[previous]} /> : null}
      <SlideArt entering={previous !== null} key={`over-${index}`} origin={origin} slide={slide} />

      <div aria-hidden="true" className="hero-shade bg-[linear-gradient(90deg,rgb(7_28_20/0.9)_0%,rgb(7_28_20/0.66)_36%,rgb(7_28_20/0.08)_68%),linear-gradient(0deg,rgb(7_28_20/0.85)_0%,transparent_42%),linear-gradient(180deg,rgb(7_28_20/0.55)_0%,transparent_20%)] max-sm:bg-[linear-gradient(0deg,rgb(7_28_20)_0%,rgb(7_28_20/0.9)_45%,rgb(7_28_20/0.15)_68%,rgb(7_28_20/0.45)_100%)]" />

      <div className="home-container relative flex flex-col justify-end gap-8 pb-28 pt-28 sm:justify-center sm:pb-32 lg:pb-36">
        <div
          aria-label={`${index + 1} trên ${COUNT}: ${slide.tag}`}
          aria-live={autoplay ? "off" : "polite"}
          aria-roledescription="slide"
          className="hero-copy flex max-w-[37rem] flex-col items-start gap-5"
          key={slide.id}
          role="group"
        >
          <p className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-semibold backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--home-gold)]" />
            {slide.tag}
          </p>
          <h2 className="font-headline text-balance text-[clamp(2.1rem,4.6vw,3.75rem)] font-semibold leading-[1.12] tracking-[-0.02em]">
            {slide.title}
          </h2>
          <p className="max-w-[30rem] text-[15px] leading-7 text-white/85 sm:text-[17px]">{slide.description}</p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Action action={slide.primary} className="home-btn home-btn-light" />
            <Action action={slide.secondary} className="home-btn home-btn-ghost" />
          </div>
        </div>
      </div>

      {/* Upcoming slides, in order, along the right edge. */}
      <div className="absolute bottom-36 right-[clamp(1.25rem,4vw,3rem)] hidden lg:block" {...engage}>
        <div className="hero-rail">
          {heroSlides.map((item, i) => {
            const position = (i - index - 1 + COUNT) % COUNT;
            const hidden = position === COUNT - 1;
            return (
              <button
                aria-label={`Chuyển đến: ${item.tag}`}
                className="hero-card"
                data-hidden={hidden}
                key={item.id}
                onClick={(event) => goTo(i, event.currentTarget)}
                style={{ "--pos": position } as CSSProperties}
                tabIndex={hidden ? -1 : 0}
                type="button"
              >
                <Image alt="" fill sizes="140px" src={item.image} unoptimized={!item.portrait} />
                <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                <span className="absolute inset-x-3 bottom-3 block text-[13px] font-semibold leading-snug text-white">{item.tag}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-14 lg:bottom-20">
        <div className="home-container flex items-center gap-3" {...engage}>
          <Control label="Slide trước" name="chevron_left" onClick={() => goTo(index - 1)} />
          <Control label="Slide tiếp theo" name="chevron_right" onClick={() => goTo(index + 1)} />
          {reducedMotion ? null : (
            <Control
              label={userPaused ? "Tiếp tục tự chuyển" : "Tạm dừng tự chuyển"}
              name={userPaused ? "play_arrow" : "pause"}
              onClick={() => setUserPaused((value) => !value)}
            />
          )}
          <div className="ml-1 flex flex-1 items-center gap-1.5 sm:max-w-[300px]">
            {heroSlides.map((item, i) => (
              <button
                aria-current={i === index ? "true" : undefined}
                aria-label={`Slide ${i + 1}: ${item.tag}`}
                className="group flex h-8 min-w-6 flex-1 items-center"
                key={item.id}
                onClick={() => goTo(i)}
                type="button"
              >
                <span className="relative block h-1 w-full overflow-hidden rounded-full bg-white/30 transition-[height] group-hover:h-1.5">
                  {i === index ? (
                    autoplay ? (
                      <span
                        className="hero-progress absolute inset-0 bg-[var(--home-gold)]"
                        key={index}
                        onAnimationEnd={() => goTo(index + 1)}
                      />
                    ) : (
                      <span className="absolute inset-0 bg-[var(--home-gold)]" />
                    )
                  ) : null}
                </span>
              </button>
            ))}
          </div>
          <span aria-hidden="true" className="ml-1 text-sm tabular-nums text-white/70">
            {String(index + 1).padStart(2, "0")} / {String(COUNT).padStart(2, "0")}
          </span>
        </div>
      </div>
    </section>
  );
}

function SlideArt({ entering, origin, slide }: { entering?: boolean; origin?: CSSProperties; slide: HeroSlide }) {
  const image = (
    <Image
      alt=""
      className={slide.portrait ? "" : "hero-art"}
      fill
      // The first banner is the largest paint on the page.
      fetchPriority={slide.portrait ? "high" : undefined}
      loading={slide.portrait ? "eager" : undefined}
      sizes={slide.portrait ? "(min-width: 640px) 66vw, 100vw" : "100vw"}
      src={slide.image}
      unoptimized={!slide.portrait}
    />
  );
  return (
    <div aria-hidden="true" className={entering ? "hero-layer hero-layer-in" : "hero-layer"} style={origin}>
      <div className="hero-parallax">
        <div className="hero-zoom absolute inset-0">
          {slide.portrait ? <div className="hero-portrait">{image}</div> : image}
        </div>
      </div>
    </div>
  );
}

function Action({ action, className }: { action: HeroAction; className: string }) {
  const content = (
    <>
      {action.label}
      <Icon className="!text-[20px]" name={action.icon} />
    </>
  );
  if ("assistant" in action) {
    return (
      <button className={className} onClick={() => openAssistant()} type="button">
        {content}
      </button>
    );
  }
  return (
    <Link className={className} href={action.href}>
      {content}
    </Link>
  );
}

function Control({ label, name, onClick }: { label: string; name: string; onClick: () => void }) {
  return (
    <button
      aria-label={label}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/30 bg-black/20 text-white backdrop-blur-sm transition hover:scale-110 hover:bg-white hover:text-[var(--home-deep)] active:scale-95"
      onClick={onClick}
      type="button"
    >
      <Icon className="!text-[22px]" name={name} />
    </button>
  );
}
