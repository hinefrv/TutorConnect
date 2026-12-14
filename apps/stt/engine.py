"""Local Vietnamese speech recognition. Audio stays in memory."""

import io
import logging
import os
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager

import av
import numpy as np
from faster_whisper.vad import VadOptions, get_speech_timestamps

import models

SAMPLE_RATE = models.SAMPLE_RATE

# Chosen from benchmark/ results; see README.md before changing.
MODEL_NAME = os.getenv("STT_MODEL", "gipformer")
DEVICE = os.getenv("STT_DEVICE", "auto")  # auto | cuda | cpu
COMPUTE_TYPE = os.getenv("STT_COMPUTE_TYPE", "auto")
MODEL_DIR = os.getenv("STT_MODEL_DIR") or None
MAX_SECONDS = float(os.getenv("STT_MAX_SECONDS", "60"))
BEAM_SIZE = int(os.getenv("STT_BEAM_SIZE", "5"))
CPU_THREADS = int(os.getenv("STT_CPU_THREADS", "0"))
# Whisper hears 30 seconds at a time; longer speech is cut at pauses.
CHUNK_SECONDS = 28.0
TARGET_RMS = 0.1  # about -20 dBFS

log = logging.getLogger("uvicorn.error")
_model = None
_device = ""
_model_lock = threading.Lock()
# One recognition at a time on the device. Someone holding the chat microphone
# is waiting at the screen, so long files step aside between their chunks.
_decode_lock = threading.Lock()
_chat_waiting = 0
_chat_lock = threading.Lock()
# Long files are decoded this many seconds at a time, so memory stays flat.
WINDOW_SECONDS = 300


class AudioError(Exception):
    """A problem with the recording that the user can act on."""

    def __init__(self, code: str, status: int):
        super().__init__(code)
        self.code = code
        self.status = status


def fetch_model() -> str:
    """Downloads the configured model; used by download_model.py."""
    return models.fetch(models.MODELS[MODEL_NAME], MODEL_DIR)


def _load(device: str):
    compute = COMPUTE_TYPE if COMPUTE_TYPE != "auto" else ("float16" if device == "cuda" else "int8")
    return models.load(MODEL_NAME, device, compute, CPU_THREADS, MODEL_DIR)


def get_model():
    """One model per process, shared by every request."""
    global _model, _device
    with _model_lock:
        if _model is None:
            whisper = models.MODELS[MODEL_NAME].family == "whisper"
            _device = DEVICE
            if _device == "auto":
                _device = "cuda" if whisper and models.cuda_available() else "cpu"
            try:
                _model = _load(_device)
                if _device == "cuda":  # missing CUDA libraries only show up on first use
                    _model.decode(np.zeros(SAMPLE_RATE, dtype=np.float32), 1)
            except Exception:
                if DEVICE != "auto" or _device == "cpu":
                    raise
                log.warning("GPU unavailable, falling back to CPU", exc_info=True)
                _device = "cpu"
                _model = _load(_device)
        return _model


def device() -> str:
    return _device


def model_loaded() -> bool:
    return _model is not None


def decode(source: bytes | str, max_seconds: float | None = MAX_SECONDS) -> np.ndarray:
    """Decodes to 16 kHz mono, giving up as soon as the recording is too long."""
    limit = None if max_seconds is None else int(max_seconds * SAMPLE_RATE)
    chunks: list[np.ndarray] = []
    total = 0
    try:
        with av.open(io.BytesIO(source) if isinstance(source, bytes) else source, mode="r") as container:
            resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
            for frame in container.decode(audio=0):
                for piece in resampler.resample(frame):
                    chunk = piece.to_ndarray().reshape(-1)
                    chunks.append(chunk)
                    total += chunk.size
                if limit and total > limit:
                    raise AudioError("too_long", 413)
            for piece in resampler.resample(None):
                chunks.append(piece.to_ndarray().reshape(-1))
    except AudioError:
        raise
    except Exception as error:
        raise AudioError("unreadable", 415) from error
    if not chunks:
        raise AudioError("no_speech", 422)
    return np.concatenate(chunks).astype(np.float32) / 32768.0


def speech_spans(audio: np.ndarray) -> list[dict]:
    """Silero VAD: models tend to invent sentences when given silence or noise."""
    return get_speech_timestamps(
        audio, VadOptions(min_silence_duration_ms=500, speech_pad_ms=300, max_speech_duration_s=CHUNK_SECONDS)
    )


def level_volume(audio: np.ndarray, spans: list[dict]) -> np.ndarray:
    """Brings quiet microphones up to a normal speaking level without clipping."""
    speech = np.concatenate([audio[s["start"] : s["end"]] for s in spans])
    rms = float(np.sqrt(np.mean(speech**2)))
    peak = float(np.max(np.abs(audio)))
    if rms <= 0 or peak <= 0:
        return audio
    return (audio * min(TARGET_RMS / rms, 0.99 / peak)).astype(np.float32)


def prepare(audio: np.ndarray, level: bool = True, trim: bool = True) -> np.ndarray | None:
    """Returns the audio to recognise, or None when nobody is speaking."""
    spans = speech_spans(audio)
    if not spans:
        return None
    if level:
        audio = level_volume(audio, spans)
    if trim:  # cut leading and trailing silence, keep the natural pauses inside
        audio = audio[spans[0]["start"] : spans[-1]["end"]]
    return audio


def chunks(audio: np.ndarray) -> Iterator[tuple[int, int]]:
    """Groups speech into pieces of at most CHUNK_SECONDS, cutting only at pauses."""
    limit = int(CHUNK_SECONDS * SAMPLE_RATE)
    start = end = None
    for span in speech_spans(audio):
        if start is not None and span["end"] - start > limit:
            yield start, end
            start = None
        if start is None:
            start = span["start"]
        end = span["end"]
    if start is not None:
        yield start, end


def segments(audio: np.ndarray) -> Iterator[dict]:
    """Recognises audio of any length, one chunk at a time."""
    model = get_model()
    for start, end in chunks(audio):
        piece = audio[start:end]
        text = model.decode(level_volume(piece, [{"start": 0, "end": len(piece)}]), BEAM_SIZE)
        if text:
            yield {"start": round(start / SAMPLE_RATE, 2), "end": round(end / SAMPLE_RATE, 2), "text": text}


@contextmanager
def _chat_turn():
    global _chat_waiting
    with _chat_lock:
        _chat_waiting += 1
    try:
        with _decode_lock:
            yield
    finally:
        with _chat_lock:
            _chat_waiting -= 1


def probe_duration(path: str) -> float:
    """Length from the packet timestamps; browser recordings carry no header value."""
    try:
        with av.open(path, mode="r") as container:
            stream = container.streams.audio[0]
            end = 0.0
            for packet in container.demux(stream):
                if packet.pts is not None:
                    end = max(end, float((packet.pts + (packet.duration or 0)) * packet.time_base))
            return end
    except Exception as error:
        raise AudioError("unreadable", 415) from error


def _blocks(path: str) -> Iterator[np.ndarray]:
    """16 kHz mono int16 audio, one frame at a time."""
    try:
        with av.open(path, mode="r") as container:
            resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
            for frame in container.decode(audio=0):
                for piece in resampler.resample(frame):
                    yield piece.to_ndarray().reshape(-1)
            for piece in resampler.resample(None):
                yield piece.to_ndarray().reshape(-1)
    except Exception as error:
        raise AudioError("unreadable", 415) from error


def _windows(path: str, max_seconds: float) -> Iterator[tuple[int, np.ndarray, bool]]:
    """(position of the first sample, samples, is last). The caller sends back
    how many samples it has finished with; the rest open the next window."""
    held: list[np.ndarray] = []
    size = offset = total = 0
    window = WINDOW_SECONDS * SAMPLE_RATE
    for block in _blocks(path):
        held.append(block)
        size += block.size
        total += block.size
        if total > max_seconds * SAMPLE_RATE:
            raise AudioError("too_long", 413)
        if size >= window:
            samples = np.concatenate(held)
            used = yield offset, samples, False
            held = [samples[used:].copy()]
            size = held[0].size
            offset += used
            yield  # answer to send()
    if size:
        yield offset, np.concatenate(held), True


def long_segments(path: str, start_at: float = 0.0, max_seconds: float = 7200) -> Iterator[dict]:
    """Events for a recording of any length, from start_at seconds onwards."""
    duration = probe_duration(path)
    if duration > max_seconds + 60:
        raise AudioError("too_long", 413)
    model = get_model()
    yield {"type": "meta", "duration": round(duration, 2), "model": MODEL_NAME}

    skip = int(start_at * SAMPLE_RATE)
    total = 0
    windows = _windows(path, max_seconds + 60)
    for offset, samples, last in windows:
        total = offset + samples.size
        audio = samples.astype(np.float32) / 32768.0
        begin = min(max(skip - offset, 0), audio.size)
        groups = [(begin + a, begin + b) for a, b in chunks(audio[begin:])] if begin < audio.size else []
        # The final group of a window may carry on into the next one.
        if not last and groups and groups[-1][1] > audio.size - 2 * SAMPLE_RATE:
            used = groups.pop()[0]
        else:
            used = max(audio.size - SAMPLE_RATE, groups[-1][1] if groups else 0)
        for start, end in groups:
            piece = audio[start:end]
            piece = level_volume(piece, [{"start": 0, "end": len(piece)}])
            while _chat_waiting:
                time.sleep(0.05)
            with _decode_lock:
                text, logprob, silence = model.decode_detailed(piece, BEAM_SIZE)
            finished = round((offset + end) / SAMPLE_RATE, 2)
            if text:
                yield {
                    "type": "segment",
                    "start": round((offset + start) / SAMPLE_RATE, 2),
                    "end": finished,
                    "text": text,
                    "avg_logprob": logprob,
                    "no_speech_prob": silence,
                }
            yield {"type": "progress", "position": finished}
        if not last:
            windows.send(used)
        yield {"type": "progress", "position": round((offset + used) / SAMPLE_RATE, 2)}
    yield {"type": "done", "duration": round(total / SAMPLE_RATE, 2), "model": MODEL_NAME}


def transcribe(data: bytes) -> dict:
    audio = decode(data)
    with _chat_turn():
        if len(audio) <= CHUNK_SECONDS * SAMPLE_RATE:
            prepared = prepare(audio)
            text = "" if prepared is None else get_model().decode(prepared, BEAM_SIZE)
        else:
            text = " ".join(segment["text"] for segment in segments(audio)).strip()
    if not text:
        raise AudioError("no_speech", 422)
    return {"text": text, "language": "vi", "duration": round(len(audio) / SAMPLE_RATE, 2)}
