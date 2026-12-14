"use client";

import { useEffect, useRef, useState } from "react";
import { streamAssistantReply, type ChatSource, type ChatTurn } from "@/lib/assistant-api";
import { getAccessToken } from "@/lib/auth-storage";
import type { PublicTutorCard } from "@/lib/discovery-api";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  tutors?: PublicTutorCard[];
  suggestions?: string[];
  sources?: ChatSource[];
  error?: string;
  notice?: string;
};

export type Conversation = { id: string; title: string; updatedAt: number; messages: ChatMessage[] };

type Store = { owner: string | null; activeId: string; conversations: Conversation[] };

const PREFIX = "tc_assistant_v1_";
const MAX_CONVERSATIONS = 10;
const MAX_HISTORY = 20;

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function load(owner: string): Store {
  let conversations: Conversation[] = [];
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFIX + owner) || "[]");
    if (Array.isArray(saved)) conversations = saved;
  } catch {
    // Unreadable or blocked storage: start fresh.
  }
  return { owner, conversations, activeId: conversations[0]?.id ?? newId() };
}

/**
 * Conversation state for one owner (a user id or "guest"). History lives in the
 * browser; signed-in histories are removed once that session ends.
 */
export function useAssistantChat(owner: string | null, open: boolean, signedIn: boolean) {
  const [store, setStore] = useState<Store>({ owner: null, activeId: "", conversations: [] });
  const [status, setStatus] = useState<string | null>(null);
  const [isStreaming, setStreaming] = useState(false);
  const controller = useRef<AbortController | null>(null);

  // Switch history as soon as the account changes, before anything is painted.
  if (open && owner && store.owner !== owner) setStore(load(owner));

  useEffect(() => () => controller.current?.abort(), [owner]);

  useEffect(() => {
    if (owner !== "guest" || getAccessToken()) return;
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith(PREFIX) && key !== `${PREFIX}guest`)
      .forEach((key) => window.localStorage.removeItem(key));
  }, [owner]);

  useEffect(() => {
    if (!store.owner || isStreaming) return;
    try {
      window.localStorage.setItem(PREFIX + store.owner, JSON.stringify(store.conversations));
    } catch {
      // Storage full or blocked: the chat still works for this visit.
    }
  }, [store, isStreaming]);

  const messages = store.conversations.find((item) => item.id === store.activeId)?.messages ?? [];

  async function send(text: string, base: ChatMessage[] = messages) {
    const content = text.trim();
    if (!content || isStreaming || !store.owner) return;

    const conversationId = store.activeId;
    const question: ChatMessage = { id: newId(), role: "user", content };
    let reply: ChatMessage = { id: newId(), role: "assistant", content: "" };

    const commit = () => {
      const next = [...base, question, reply];
      setStore((current) => {
        const conversation: Conversation = {
          id: conversationId,
          title: next[0].content.slice(0, 60),
          updatedAt: Date.now(),
          messages: next,
        };
        return {
          ...current,
          conversations: [conversation, ...current.conversations.filter((item) => item.id !== conversationId)].slice(
            0,
            MAX_CONVERSATIONS,
          ),
        };
      });
    };

    const history: ChatTurn[] = [...base, question]
      .filter((message) => message.content)
      .slice(-MAX_HISTORY)
      .map((message) => ({
        role: message.role,
        content: message.content.slice(0, 4000),
        tutorIds: message.tutors?.map((tutor) => tutor.id),
      }));

    const abort = new AbortController();
    controller.current = abort;
    setStreaming(true);
    setStatus(null);
    commit();

    try {
      await streamAssistantReply(
        history,
        (event) => {
          if (event.type === "status") {
            setStatus(event.label);
            return;
          }
          if (event.type === "delta") {
            setStatus(null);
            reply = { ...reply, content: reply.content + event.text };
          } else if (event.type === "tutors") {
            reply = { ...reply, tutors: event.items };
          } else if (event.type === "sources") {
            reply = { ...reply, sources: event.items };
          } else if (event.type === "suggestions") {
            reply = { ...reply, suggestions: event.items };
          } else if (event.type === "error") {
            reply = { ...reply, error: event.message };
          } else if (event.type === "session" && event.role === "GUEST" && signedIn) {
            reply = { ...reply, notice: "Phiên đăng nhập đã hết hạn nên mình đang trả lời như với khách. Hãy đăng nhập lại để xem lịch của bạn." };
          } else {
            return;
          }
          commit();
        },
        abort.signal,
      );
    } catch (error) {
      reply = {
        ...reply,
        error: abort.signal.aborted
          ? "Đã dừng trả lời."
          : error instanceof TypeError
            ? "Không kết nối được máy chủ. Bạn kiểm tra mạng rồi thử lại."
            : (error as Error).message,
      };
      commit();
    } finally {
      setStreaming(false);
      setStatus(null);
    }
  }

  return {
    activeId: store.activeId,
    conversations: store.conversations,
    isStreaming,
    messages,
    status,
    send,
    stop: () => controller.current?.abort(),
    retry: () => {
      const index = messages.findLastIndex((message) => message.role === "user");
      if (index >= 0) void send(messages[index].content, messages.slice(0, index));
    },
    newChat: () => setStore((current) => ({ ...current, activeId: newId() })),
    select: (id: string) => setStore((current) => ({ ...current, activeId: id })),
    remove: (id: string) =>
      setStore((current) => ({
        ...current,
        conversations: current.conversations.filter((item) => item.id !== id),
        activeId: current.activeId === id ? newId() : current.activeId,
      })),
  };
}
