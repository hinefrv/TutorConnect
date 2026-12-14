import { applyAuthHeaders, getAccessToken } from "./auth-storage";
import type { PublicTutorCard } from "./discovery-api";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

export type ChatTurn = {
  role: "user" | "assistant";
  content: string;
  tutorIds?: string[];
};

export type AssistantEvent =
  | { type: "session"; role: string }
  | { type: "status"; label: string }
  | { type: "delta"; text: string }
  | { type: "tutors"; items: PublicTutorCard[] }
  | { type: "suggestions"; items: string[] }
  | { type: "error"; message: string }
  | { type: "done" };

export async function getAssistantSuggestions() {
  const headers = new Headers();
  await applyAuthHeaders(headers, getAccessToken(), "GET");
  const response = await fetch(`${API_URL}/assistant/suggestions`, { headers, credentials: "include" });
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

  const response = await fetch(`${API_URL}/assistant/chat`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ messages }),
    signal,
  });

  if (!response.ok || !response.body) {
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
