"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { transcribeAudio } from "@/lib/speech-api";

export const MAX_RECORDING_SECONDS = 60;
export const WAVE_BARS = 32;

export type VoiceStatus = "idle" | "starting" | "recording" | "processing";

const SILENT = Array<number>(WAVE_BARS).fill(0);

function startError(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Trình duyệt đang chặn micro. Hãy cho phép quyền micro cho trang này rồi thử lại.";
  }
  if (name === "NotFoundError") return "Không tìm thấy micro trên thiết bị.";
  if (name === "NotReadableError") return "Micro đang được ứng dụng khác sử dụng.";
  return "Không bắt đầu ghi âm được. Bạn thử lại nhé.";
}

/** Records from the microphone and hands the recognised text to `onText`. */
export function useVoiceInput(onText: (text: string) => void) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState(SILENT);
  const [error, setError] = useState<string | null>(null);
  // Bumped on every start and cancel so that late callbacks can tell they are stale.
  const session = useRef(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const upload = useRef<AbortController | null>(null);
  const release = useRef<() => void>(() => {});
  const receive = useRef(onText);

  useEffect(() => {
    receive.current = onText;
  }, [onText]);

  const cancel = useCallback(() => {
    session.current += 1;
    upload.current?.abort();
    if (recorder.current?.state === "recording") recorder.current.stop();
    recorder.current = null;
    release.current();
    setStatus("idle");
    setError(null);
  }, []);

  useEffect(() => cancel, [cancel]);

  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  const start = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(
        window.isSecureContext
          ? "Trình duyệt này không hỗ trợ ghi âm. Bạn vẫn có thể gõ câu hỏi."
          : "Ghi âm chỉ hoạt động khi truy cập bằng HTTPS hoặc localhost.",
      );
      return;
    }

    const id = ++session.current;
    setStatus("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
    } catch (reason) {
      if (session.current !== id) return;
      setStatus("idle");
      setError(startError(reason));
      return;
    }
    // Cancelled while the permission prompt was open.
    if (session.current !== id) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    let context: AudioContext | null = null;
    let timer = 0;
    release.current = () => {
      window.clearInterval(timer);
      stream.getTracks().forEach((track) => track.stop());
      void context?.close().catch(() => undefined);
      context = null;
    };

    try {
      const media = new MediaRecorder(stream, { audioBitsPerSecond: 64_000 });
      const chunks: Blob[] = [];
      media.ondataavailable = (event) => event.data.size && chunks.push(event.data);
      media.onstop = async () => {
        release.current();
        if (session.current !== id) return;
        recorder.current = null;
        setStatus("processing");
        const controller = new AbortController();
        upload.current = controller;
        try {
          const text = await transcribeAudio(new Blob(chunks, { type: media.mimeType }), controller.signal);
          if (session.current !== id) return;
          receive.current(text);
        } catch (reason) {
          if (session.current !== id) return;
          setError(reason instanceof Error ? reason.message : "Không nhận diện được. Bạn thử lại nhé.");
        }
        setStatus("idle");
      };
      recorder.current = media;

      // The waveform is decoration: recording carries on if Web Audio is unavailable.
      let analyser: AnalyserNode | null = null;
      try {
        context = new AudioContext();
        analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaStreamSource(stream).connect(analyser);
      } catch {
        analyser = null;
      }
      const samples = new Uint8Array(512);
      const startedAt = Date.now();
      timer = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        setSeconds(elapsed);
        if (analyser) {
          analyser.getByteTimeDomainData(samples);
          const power = samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / samples.length;
          setLevels((previous) => [...previous.slice(1), Math.min(1, Math.sqrt(power) * 5)]);
        }
        if (elapsed >= MAX_RECORDING_SECONDS && media.state === "recording") media.stop();
      }, 90);

      media.start();
      setSeconds(0);
      setLevels(SILENT);
      setStatus("recording");
    } catch (reason) {
      release.current();
      setStatus("idle");
      setError(startError(reason));
    }
  }, []);

  return { status, seconds, levels, error, start, stop, cancel, dismissError: () => setError(null) };
}
