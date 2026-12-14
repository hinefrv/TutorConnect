import { Icon } from "@/components/ui/icon";
import { MAX_RECORDING_SECONDS, type VoiceStatus } from "./use-voice-input";

const round = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:scale-95";

/** Replaces the composer while the microphone or the recogniser is busy. */
export function VoiceBar({
  levels,
  onCancel,
  onStop,
  seconds,
  status,
}: {
  levels: number[];
  onCancel: () => void;
  onStop: () => void;
  seconds: number;
  status: Exclude<VoiceStatus, "idle">;
}) {
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className="flex items-center gap-2 rounded-[18px] border border-[var(--primary)] bg-[var(--surface)] p-1.5">
      <button aria-label="Hủy ghi âm" className={`${round} text-[var(--on-surface-variant)] hover:bg-[var(--error-container)] hover:text-[var(--error)]`} onClick={onCancel} type="button">
        <Icon name="close" />
      </button>

      {status === "recording" ? (
        <>
          <div aria-hidden="true" className="flex h-9 min-w-0 flex-1 items-center justify-end gap-[2px] overflow-hidden">
            {levels.map((level, index) => (
              <span
                className="w-[3px] shrink-0 rounded-full bg-[var(--secondary)] transition-[height] duration-100 motion-reduce:transition-none"
                key={index}
                style={{ height: `${4 + level * 30}px` }}
              />
            ))}
          </div>
          <span aria-label={`Đã ghi ${seconds} giây, tối đa ${MAX_RECORDING_SECONDS} giây`} className="text-sm font-medium tabular-nums" role="timer">
            {clock}
          </span>
          <button aria-label="Dừng và nhận diện" className={`${round} bg-[var(--primary)] text-white`} onClick={onStop} type="button">
            <Icon fill name="stop" />
          </button>
        </>
      ) : (
        <p className="flex min-h-11 flex-1 items-center gap-2 text-sm text-[var(--on-surface-variant)]" role="status">
          <Icon className="!text-xl animate-spin motion-reduce:animate-none" name="progress_activity" />
          {status === "starting" ? "Đang mở micro..." : "Đang nhận diện giọng nói..."}
        </p>
      )}
    </div>
  );
}
