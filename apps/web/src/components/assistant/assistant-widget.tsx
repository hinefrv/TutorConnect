"use client";

import type { ChatSource } from "@/lib/assistant-api";
import { fileUrl } from "@/lib/program-api";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ASSISTANT_OPEN_EVENT } from "@/components/home/slides";
import { Icon } from "@/components/ui/icon";
import { getAssistantSuggestions } from "@/lib/assistant-api";
import { useAuthStore } from "@/lib/auth-store";
import { AssistantTutorCard } from "./assistant-tutor-card";
import { ChatMarkdown } from "./chat-markdown";
import { useAssistantChat } from "./use-assistant-chat";
import { useVoiceInput } from "./use-voice-input";
import { VoiceBar } from "./voice-bar";

const HIDDEN_PATHS = ["/auth", "/register", "/verify-email"];

export function AssistantWidget() {
  const pathname = usePathname();
  const auth = useAuthStore();
  const [open, setOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState("");
  const [starters, setStarters] = useState<string[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  const owner = auth.user?.id ?? (auth.token ? null : "guest");
  const chat = useAssistantChat(owner, open, Boolean(auth.user));
  const { messages, isStreaming, status } = chat;
  const last = messages.at(-1);

  // Recognised speech only fills the box: the user reads it and decides whether to send.
  const voice = useVoiceInput((text) => {
    setDraft((current) => [current.trim(), text].filter(Boolean).join(" ").slice(0, 1000));
    if (window.matchMedia("(min-width: 640px)").matches) requestAnimationFrame(() => input.current?.focus());
  });
  const cancelVoice = voice.cancel;
  const voiceBusy = voice.status !== "idle";

  // Closing the panel or changing page must release the microphone.
  useEffect(() => {
    if (!open) cancelVoice();
  }, [open, pathname, cancelVoice]);

  // Other parts of the site can open the panel, optionally with a question typed in.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const text = (event as CustomEvent<string | undefined>).detail;
      if (text) setDraft(text);
      setShowHistory(false);
      setOpen(true);
    };
    window.addEventListener(ASSISTANT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(ASSISTANT_OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open || !owner) return;
    let cancelled = false;
    getAssistantSuggestions()
      .then((items) => !cancelled && setStarters(items))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, owner]);

  useEffect(() => {
    // Focusing on a phone would pop the keyboard over the conversation.
    if (open && window.matchMedia("(min-width: 640px)").matches) input.current?.focus();
  }, [open]);

  // Follow the answer while it streams, unless the reader has scrolled up.
  useEffect(() => {
    const element = scroller.current;
    if (element && stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [messages, status, open, showHistory]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The first Escape abandons a recording, the next one closes the panel.
      if (voiceBusy) cancelVoice();
      else setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, voiceBusy, cancelVoice]);

  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 160);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [pathname]);

  if (HIDDEN_PATHS.some((path) => pathname.startsWith(path))) return null;

  function submit(text: string) {
    if (isStreaming) return;
    stickToBottom.current = true;
    setShowHistory(false);
    setDraft("");
    void chat.send(text);
  }

  // Phones keep a bottom bar on several pages; chat pages keep a composer there.
  const launcherPosition = pathname.startsWith("/messages") ? "bottom-40 lg:bottom-28" : "bottom-24 lg:bottom-6";
  const overHomeHero = pathname === "/" && !scrolled ? "max-[1419px]:invisible max-[1419px]:opacity-0" : "";
  const closeOnPhone = () => {
    if (!window.matchMedia("(min-width: 640px)").matches) setOpen(false);
  };
  const followUps = !isStreaming && last?.role === "assistant" ? (last.suggestions ?? []) : [];
  const headerButton =
    "flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white";

  if (!open) {
    return (
      <button
        aria-label="Mở trợ lý tư vấn AI"
        className={`assistant-rise fixed right-4 z-[60] flex h-14 w-14 items-center justify-center rounded-full bg-[var(--primary)] text-white shadow-[var(--shadow-popover)] transition hover:scale-105 hover:bg-[var(--primary-container)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] lg:right-6 ${launcherPosition} ${overHomeHero}`}
        onClick={() => setOpen(true)}
        type="button"
      >
        <Icon className="!text-[28px]" fill name="forum" />
        <span aria-hidden="true" className="absolute right-0.5 top-0.5 h-3 w-3 rounded-full border-2 border-white bg-[var(--secondary)]" />
      </button>
    );
  }

  return (
    <section
      aria-label="Trợ lý tư vấn TutorConnect"
      className="assistant-panel fixed inset-0 z-[60] flex h-dvh flex-col overflow-hidden bg-[var(--surface)] sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(660px,calc(100dvh-3rem))] sm:w-[400px] sm:rounded-[20px] sm:border sm:border-[var(--outline-variant)] sm:shadow-[var(--shadow-dialog)]"
      role="dialog"
    >
      <header className="flex items-center gap-2 bg-[var(--primary)] px-3 py-3 text-white">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15">
          <Icon fill name="auto_awesome" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
            Trợ lý TutorConnect
          </h2>
          <p className="truncate text-xs text-white/70">Tư vấn theo dữ liệu thực</p>
        </div>
        <button aria-label="Lịch sử hội thoại" aria-pressed={showHistory} className={headerButton} onClick={() => setShowHistory((value) => !value)} type="button">
          <Icon name="history" />
        </button>
        <button
          aria-label="Cuộc trò chuyện mới"
          className={`${headerButton} disabled:opacity-40`}
          disabled={isStreaming}
          onClick={() => {
            chat.newChat();
            setShowHistory(false);
          }}
          type="button"
        >
          <Icon name="add_comment" />
        </button>
        <button aria-label="Đóng trợ lý" className={headerButton} onClick={() => setOpen(false)} type="button">
          <Icon name="close" />
        </button>
      </header>

      <div
        className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4"
        onScroll={(event) => {
          const element = event.currentTarget;
          stickToBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
        }}
        ref={scroller}
      >
        {showHistory ? (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--on-surface-variant)]">Lịch sử hội thoại</p>
            {chat.conversations.length === 0 && <p className="text-sm text-[var(--on-surface-variant)]">Chưa có cuộc trò chuyện nào.</p>}
            {chat.conversations.map((item) => (
              <div
                className={`flex items-center gap-1 rounded-[var(--radius-lg)] border bg-white pr-1 ${item.id === chat.activeId ? "border-[var(--primary)]" : "border-[var(--outline-variant)]"}`}
                key={item.id}
              >
                <button
                  className="min-w-0 flex-1 px-3 py-2 text-left disabled:opacity-50"
                  disabled={isStreaming}
                  onClick={() => {
                    stickToBottom.current = true;
                    chat.select(item.id);
                    setShowHistory(false);
                  }}
                  type="button"
                >
                  <span className="block truncate text-sm font-medium">{item.title}</span>
                  <span className="block text-xs text-[var(--on-surface-variant)]">{new Date(item.updatedAt).toLocaleString("vi-VN")}</span>
                </button>
                <button
                  aria-label={`Xóa cuộc trò chuyện ${item.title}`}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--on-surface-variant)] hover:bg-[var(--error-container)] hover:text-[var(--error)] disabled:opacity-40"
                  disabled={isStreaming}
                  onClick={() => chat.remove(item.id)}
                  type="button"
                >
                  <Icon className="!text-xl" name="delete" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <>
            {messages.length === 0 && (
              <div className="assistant-rise space-y-4 pt-2">
                <p className="rounded-[18px] rounded-tl-md border border-[var(--outline-variant)] bg-white px-4 py-3 text-sm leading-relaxed">
                  Chào bạn{auth.user ? ` ${auth.user.fullName}` : ""}! Mình có thể tìm, so sánh gia sư theo môn, học phí, lịch rảnh và giải đáp cách dùng TutorConnect. Bạn đang cần gì?
                </p>
                <div className="flex flex-col items-start gap-2">
                  {starters.map((item) => (
                    <SuggestionChip key={item} onClick={() => submit(item)} text={item} />
                  ))}
                </div>
              </div>
            )}

            {messages.map((message) =>
              message.role === "user" ? (
                <div className="assistant-rise flex justify-end" key={message.id}>
                  <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-[18px] rounded-br-md bg-[var(--primary)] px-4 py-2.5 text-sm leading-relaxed text-white">
                    {message.content}
                  </p>
                </div>
              ) : (
                <div className="space-y-2" key={message.id}>
                  {message.notice && <p className="rounded-[var(--radius-md)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-text)]">{message.notice}</p>}
                  {message.content && (
                    <div className="max-w-[92%] rounded-[18px] rounded-tl-md border border-[var(--outline-variant)] bg-white px-4 py-3 text-sm leading-relaxed">
                      <ChatMarkdown onNavigate={closeOnPhone} text={message.content} />
                    </div>
                  )}
                  {message.sources ? <SourceList items={message.sources} onNavigate={closeOnPhone} /> : null}
                  {message.tutors?.map((tutor) => <AssistantTutorCard key={tutor.id} onNavigate={closeOnPhone} tutor={tutor} />)}
                  {message.error && (
                    <div className="flex items-center gap-2 rounded-[var(--radius-lg)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-text)]" role="alert">
                      <Icon className="!text-base" name="error" />
                      <span className="flex-1">{message.error}</span>
                      {message === last && !isStreaming && (
                        <button className="font-semibold underline" onClick={chat.retry} type="button">
                          Thử lại
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ),
            )}

            {isStreaming && (status || !last?.content) && (
              <div className="flex items-center gap-2 text-xs text-[var(--on-surface-variant)]" role="status">
                <span aria-hidden="true" className="assistant-dots flex gap-1">
                  <i />
                  <i />
                  <i />
                </span>
                {status ?? "Đang suy nghĩ"}
              </div>
            )}

            {followUps.length > 0 && (
              <div className="assistant-rise flex flex-wrap gap-2">
                {followUps.map((item) => (
                  <SuggestionChip key={item} onClick={() => submit(item)} text={item} />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <form
        className="border-t border-[var(--outline-variant)] bg-white px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit(draft);
        }}
      >
        {voice.error && (
          <div className="mb-2 flex items-start gap-2 rounded-[var(--radius-lg)] bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-text)]" role="alert">
            <Icon className="!text-base" name="mic_off" />
            <span className="flex-1">{voice.error}</span>
            <button aria-label="Đóng thông báo" className="shrink-0" onClick={voice.dismissError} type="button">
              <Icon className="!text-base" name="close" />
            </button>
          </div>
        )}
        {voice.status !== "idle" ? (
          <VoiceBar levels={voice.levels} onCancel={voice.cancel} onStop={voice.stop} seconds={voice.seconds} status={voice.status} />
        ) : (
          <div className="flex items-end gap-2 rounded-[18px] border border-[var(--outline-variant)] bg-[var(--surface)] py-1.5 pl-4 pr-1.5 focus-within:border-[var(--primary)] focus-within:shadow-[var(--focus-ring)]">
            <textarea
              aria-label="Nhập câu hỏi"
              className="max-h-28 min-h-9 flex-1 resize-none bg-transparent py-1.5 text-base leading-6 !outline-none [field-sizing:content] focus-visible:!shadow-none sm:text-sm"
              maxLength={1000}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                // Enter while composing Vietnamese input must not send.
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submit(draft);
                }
              }}
              placeholder="Hỏi về gia sư, lịch học, bài đã học..."
              ref={input}
              rows={1}
              value={draft}
            />
            <button
              aria-label="Nhập bằng giọng nói"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--primary)] transition hover:bg-[var(--primary-fixed)] active:scale-95 pointer-coarse:h-11 pointer-coarse:w-11"
              onClick={() => void voice.start()}
              title="Nhập bằng giọng nói"
              type="button"
            >
              <Icon className="!text-[22px]" name="mic" />
            </button>
            {isStreaming ? (
              <button aria-label="Dừng trả lời" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full pointer-coarse:h-11 pointer-coarse:w-11 bg-[var(--secondary)] text-white" onClick={chat.stop} type="button">
                <Icon className="!text-xl" fill name="stop" />
              </button>
            ) : (
              <button aria-label="Gửi" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full pointer-coarse:h-11 pointer-coarse:w-11 bg-[var(--primary)] text-white transition disabled:opacity-35" disabled={!draft.trim()} type="submit">
                <Icon className="!text-xl" name="arrow_upward" />
              </button>
            )}
          </div>
        )}
        <p className="pt-1.5 text-center text-[11px] text-[var(--outline)]">AI có thể nhầm. Hãy kiểm tra nguồn và hồ sơ trước khi quyết định.</p>
      </form>
    </section>
  );
}

function SourceList({ items, onNavigate }: { items: ChatSource[]; onNavigate: () => void }) {
  return (
    <ul aria-label="Nguồn trích dẫn" className="max-w-[92%] space-y-1.5 text-xs">
      {items.map((source) => {
        const href = source.bookingId ? `/bookings/${source.bookingId}/record` : source.linkId ? fileUrl(source.linkId) : null;
        return (
          <li className="rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-[var(--surface-container-low)] px-3 py-2" key={source.n}>
            <p className="font-semibold">
              [S{source.n}] {source.title}
              {source.where ? ` · ${source.where}` : ""}
            </p>
            <p className="mt-0.5 line-clamp-2 text-[var(--on-surface-variant)]">{source.snippet}</p>
            {href ? (
              <a className="font-medium text-[var(--primary)] underline-offset-4 hover:underline" href={href} onClick={onNavigate}>
                Mở nguồn
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function SuggestionChip({ onClick, text }: { onClick: () => void; text: string }) {
  return (
    <button
      className="rounded-full border border-[var(--secondary-fixed-dim)] bg-[var(--secondary-fixed)] px-3 py-1.5 text-left text-xs font-medium text-[var(--secondary-container)] transition hover:-translate-y-0.5 hover:border-[var(--secondary)]"
      onClick={onClick}
      type="button"
    >
      {text}
    </button>
  );
}
