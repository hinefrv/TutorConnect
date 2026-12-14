import Link from "next/link";
import type { ReactNode } from "react";

// Only the app's own pages become links, so model output can never point elsewhere.
const INLINE = /(\*\*[^*]+\*\*|\/(?:tutors|bookings|payments|messages|register|settings|auth\/login)(?:\/[0-9a-f-]{36})?)/g;

function inline(text: string, onNavigate: () => void): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part.startsWith("**")) {
      return (
        <strong className="font-semibold" key={index}>
          {inline(part.slice(2, -2), onNavigate)}
        </strong>
      );
    }
    return (
      <Link className="font-medium text-[var(--secondary)] underline underline-offset-2" href={part} key={index} onClick={onNavigate}>
        {part}
      </Link>
    );
  });
}

/** Renders the small Markdown subset the assistant is asked to use. */
export function ChatMarkdown({ onNavigate, text }: { onNavigate: () => void; text: string }) {
  return (
    <div className="space-y-1.5 break-words">
      {text.split("\n").map((line, index) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        const bullet = /^([-*•]|\d+\.)\s+(.*)$/.exec(trimmed);

        if (bullet) {
          return (
            <div className="flex gap-2 pl-1" key={index}>
              <span aria-hidden="true" className="text-[var(--secondary)]">
                {/\d/.test(bullet[1]) ? bullet[1] : "•"}
              </span>
              <span className="min-w-0">{inline(bullet[2], onNavigate)}</span>
            </div>
          );
        }

        return <p key={index}>{inline(trimmed.replace(/^#+\s*/, ""), onNavigate)}</p>;
      })}
    </div>
  );
}
