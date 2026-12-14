import { apiFetch, applyAuthHeaders, getAccessToken } from "./auth-storage";
import type { PublicTutorCard } from "./discovery-api";
import { API_URL } from "@/lib/config";

export type ChatTurn = {
  role: "user" | "assistant";
  content: string;
  tutorIds?: string[];
};

/** A passage an answer relies on, with where to read or hear it again. */
export type ChatSource = {
  n: number;
  kind: "TRANSCRIPT" | "JOURNAL" | "NOTE" | "DOCUMENT";
  title: string;
  where: string;
  snippet: string;
  bookingId: string | null;
  linkId: string | null;
};

export type AssistantEvent =
  | { type: "session"; role: string }
  | { type: "status"; label: string }
  | { type: "delta"; text: string }
  | { type: "tutors"; items: PublicTutorCard[] }
  | { type: "suggestions"; items: string[] }
  | { type: "sources"; items: ChatSource[] }
  | { type: "error"; message: string }
  | { type: "done" };

export async function getAssistantSuggestions() {
  const headers = new Headers();
  await applyAuthHeaders(headers, getAccessToken(), "GET");
  const response = await apiFetch(`${API_URL}/assistant/suggestions`, { headers, credentials: "include" });
  if (!response.ok) return [];
  return ((await response.json()) as { items: string[] }).items;
}

/** Posts the conversation and reports the server-sent events as they arrive. */
export async function streamAssistantReply(
  messages: ChatTurn[],
  onEvent: (event: AssistantEvent) => void,
  signal: AbortSignal,
) {
  const headers = new Headers({ "Content-Type": "application/json" });
  await applyAuthHeaders(headers, getAccessToken(), "POST");

  const response = await apiFetch(`${API_URL}/assistant/chat`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ messages }),
    signal,
  });

  if (!response.ok || !response.body) {
    // A used-up allowance and the monthly budget explain themselves; sending
    // too fast and the address limit do not.
    const reason = ((await response.json().catch(() => null)) as { message?: string } | null)?.message;
    if (response.status === 429 && reason?.includes("AI")) throw new Error(reason);
    throw new Error(
      response.status === 429
        ? "Bạn gửi hơi nhanh. Đợi khoảng một phút rồi thử lại nhé."
        : response.status === 503
          ? "Trợ lý AI chưa sẵn sàng. Bạn thử lại sau nhé."
          : "Không gửi được tin nhắn. Bạn thử lại nhé.",
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";

    for (const block of blocks) {
      if (!block.startsWith("data: ")) continue;
      const event = JSON.parse(block.slice(6)) as AssistantEvent;
      if (event.type === "done" || event.type === "error") finished = true;
      onEvent(event);
    }
  }

  if (!finished) throw new Error("Kết nối bị gián đoạn. Bạn thử lại nhé.");
}
