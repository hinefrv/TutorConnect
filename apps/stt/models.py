"""The recognisers that can be selected with STT_MODEL, and how to run each family."""

import os
import site
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np

SAMPLE_RATE = 16000


@dataclass(frozen=True)
class Spec:
    family: str  # "whisper" (CTranslate2) or "transducer" (sherpa-onnx)
    repo: str
    subfolder: str = ""


MODELS = {
    "small": Spec("whisper", "Systran/faster-whisper-small"),
    "medium": Spec("whisper", "Systran/faster-whisper-medium"),
    "large-v3": Spec("whisper", "Systran/faster-whisper-large-v3"),
    "large-v3-turbo": Spec("whisper", "mobiuslabsgmbh/faster-whisper-large-v3-turbo"),
    "phowhisper-medium": Spec(
        "whisper", "quocphu/PhoWhisper-ct2-FasterWhisper", "PhoWhisper-medium-ct2-fasterWhisper"
    ),
    "phowhisper-large": Spec("whisper", "kiendt/PhoWhisper-large-ct2"),
    "gipformer": Spec("transducer", "g-group-ai-lab/gipformer-65M-rnnt"),
    "zipformer-30m": Spec("transducer", "hynt/Zipformer-30M-RNNT-6000h"),
}


def add_cuda_libraries() -> None:
    """Windows does not search the pip-installed NVIDIA folders on its own."""
    if sys.platform != "win32":
        return
    for root in [*site.getsitepackages(), site.getusersitepackages()]:
        for folder in Path(root, "nvidia").glob("*/bin"):
            os.environ["PATH"] = f"{folder}{os.pathsep}{os.environ['PATH']}"
            os.add_dll_directory(str(folder))


add_cuda_libraries()


def fetch(spec: Spec, cache_dir: str | None) -> str:
    """Downloads the model on first use; afterwards only the local cache is read."""
    from huggingface_hub import snapshot_download

    if spec.subfolder:
        patterns = [f"{spec.subfolder}/*"]
    elif spec.family == "transducer":
        patterns = ["*.onnx", "tokens.txt", "bpe.model", "config.json"]
    else:
        patterns = ["config.json", "preprocessor_config.json", "model.bin", "tokenizer.json", "vocabulary.*"]
    options = {"allow_patterns": patterns, "cache_dir": cache_dir}
    try:
        folder = snapshot_download(spec.repo, local_files_only=True, **options)
        if not any(Path(folder, spec.subfolder).glob("*.[bo]*")):
            raise FileNotFoundError(folder)
    except Exception:
        folder = snapshot_download(spec.repo, **options)
    return str(Path(folder, spec.subfolder))


class Whisper:
    def __init__(self, path: str, device: str, compute_type: str, threads: int):
        from faster_whisper import WhisperModel

        self.model = WhisperModel(path, device=device, compute_type=compute_type, cpu_threads=threads)

    def decode(self, audio: np.ndarray, beam_size: int, prompt: str | None = None) -> str:
        return self.decode_detailed(audio, beam_size, prompt)[0]

    def decode_detailed(
        self, audio: np.ndarray, beam_size: int, prompt: str | None = None
    ) -> tuple[str, float | None, float | None]:
        """Text, mean log probability and probability that nobody was speaking."""
        segments, _ = self.model.transcribe(
            audio,
            language="vi",
            task="transcribe",
            beam_size=beam_size,
            condition_on_previous_text=False,
            initial_prompt=prompt,
            without_timestamps=True,
        )
        # Text the model itself doubts, over audio it thinks is silent, is made up.
        kept = [s for s in segments if not (s.no_speech_prob > 0.6 and s.avg_logprob < -1.0)]
        text = " ".join(s.text.strip() for s in kept).strip()
        if not kept:
            return text, None, None
        return (
            text,
            sum(s.avg_logprob for s in kept) / len(kept),
            max(s.no_speech_prob for s in kept),
        )


def _token_file(folder: Path) -> Path:
    """Some repositories ship only the BPE model; sherpa-onnx wants a symbol table."""
    existing = folder / "tokens.txt"
    if existing.exists():
        return existing
    for name in ("tokens.txt", "config.json"):
        candidate = folder / name
        if candidate.exists() and candidate.read_text(encoding="utf-8", errors="ignore").startswith("<blk>"):
            return candidate
    raise FileNotFoundError(f"No symbol table in {folder}")


class Transducer:
    def __init__(self, path: str, device: str, compute_type: str, threads: int):
        import sherpa_onnx

        folder = Path(path)
        quantised = compute_type.startswith("int8")

        def part(name: str) -> str:
            found = sorted(folder.glob(f"{name}*.onnx"), key=lambda p: (".int8." in p.name) != quantised)
            return str(found[0])

        self.recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=part("encoder"),
            decoder=part("decoder"),
            joiner=part("joiner"),
            tokens=str(_token_file(folder)),
            num_threads=threads or 4,
            decoding_method="modified_beam_search",
            max_active_paths=8,
        )

    def decode(self, audio: np.ndarray, beam_size: int, prompt: str | None = None) -> str:
        stream = self.recognizer.create_stream()
        stream.accept_waveform(SAMPLE_RATE, audio)
        self.recognizer.decode_stream(stream)
        text = stream.result.text.strip().lower()  # these models emit capitals only
        return text[:1].upper() + text[1:]

    def decode_detailed(self, audio: np.ndarray, beam_size: int, prompt: str | None = None):
        return self.decode(audio, beam_size, prompt), None, None


def load(name: str, device: str, compute_type: str, threads: int, cache_dir: str | None):
    spec = MODELS.get(name)
    if spec is None:
        raise ValueError(f"Unknown STT_MODEL '{name}'. Choose one of: {', '.join(MODELS)}")
    family = Whisper if spec.family == "whisper" else Transducer
    return family(fetch(spec, cache_dir), device, compute_type, threads)


def cuda_available() -> bool:
    import ctranslate2

    return ctranslate2.get_cuda_device_count() > 0
