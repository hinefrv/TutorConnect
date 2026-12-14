import { apiFetch, applyAuthHeaders, getAccessToken } from "./auth-storage";
import { API_URL } from "@/lib/config";

/** Turns a recording into text. It only transcribes; nothing is sent to the assistant. */
export async function transcribeAudio(audio: Blob, signal: AbortSignal) {
  const form = new FormData();
  form.set("audio", audio, "voice");
  const headers = new Headers();
  await applyAuthHeaders(headers, getAccessToken(), "POST");

  let response: Response;
  try {
    response = await apiFetch(`${API_URL}/speech/transcriptions`, {
      method: "POST",
      headers,
      credentials: "include",
      body: form,
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Mất kết nối tới máy chủ. Bạn kiểm tra mạng rồi thử lại.");
  }

  const body = (await response.json().catch(() => null)) as { text?: string; message?: unknown } | null;
  if (!response.ok || !body?.text) {
    // Our own messages are Vietnamese; the rate limiter's is not.
    throw new Error(
      response.status === 429
        ? "Bạn ghi âm hơi nhiều. Đợi một chút rồi thử lại nhé."
        : typeof body?.message === "string"
          ? body.message
          : "Không nhận diện được. Bạn thử lại nhé.",
    );
  }
  return body.text;
}
