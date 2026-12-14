"""Runs one configuration over the manifest and stores every transcript.

python benchmark/run.py DATA_DIR --model phowhisper-large --split dev [--beam 5] [--level rms]
"""

import argparse
import ctypes
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

parser = argparse.ArgumentParser()
parser.add_argument("data")
parser.add_argument("--model", required=True)
parser.add_argument("--split", default="dev")
parser.add_argument("--beam", type=int, default=5)
parser.add_argument("--device", default="auto")
parser.add_argument("--compute", default="auto")
parser.add_argument("--level", default="rms", choices=["none", "rms"])
parser.add_argument("--trim", default="on", choices=["on", "off"])
parser.add_argument("--prompt", default="")
parser.add_argument("--tag", default="")
args = parser.parse_args()

import engine  # noqa: E402
import models  # noqa: E402


def gpu_megabytes() -> int:
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=10,
        )
        return int(out.stdout.split()[0])
    except Exception:
        return 0


def ram_megabytes() -> int:
    """Peak working set of this process (Windows)."""
    class Counters(ctypes.Structure):
        _fields_ = [("cb", ctypes.c_ulong), ("faults", ctypes.c_ulong)] + [
            (name, ctypes.c_size_t)
            for name in ("peak", "working", "a", "b", "c", "d", "pagefile", "peak_pagefile")
        ]

    counters = Counters()
    counters.cb = ctypes.sizeof(counters)
    kernel = ctypes.windll.kernel32
    kernel.GetCurrentProcess.restype = ctypes.c_void_p
    ctypes.windll.psapi.GetProcessMemoryInfo(
        ctypes.c_void_p(kernel.GetCurrentProcess()), ctypes.byref(counters), counters.cb
    )
    return counters.peak // (1024 * 1024)


device = args.device
if device == "auto":
    device = "cuda" if models.MODELS[args.model].family == "whisper" and models.cuda_available() else "cpu"
compute = args.compute if args.compute != "auto" else ("float16" if device == "cuda" else "int8")

baseline_gpu = gpu_megabytes()
peak_gpu = baseline_gpu
running = True


def watch():
    global peak_gpu
    while running:
        peak_gpu = max(peak_gpu, gpu_megabytes())
        time.sleep(0.5)


threading.Thread(target=watch, daemon=True).start()
started = time.time()
recognizer = models.load(args.model, device, compute, 0, os.getenv("STT_MODEL_DIR"))
load_seconds = time.time() - started

data = Path(args.data)
manifest = [json.loads(line) for line in open(data / "manifest.jsonl", encoding="utf-8")]
rows = [row for row in manifest if row["split"] == args.split]
name = "-".join(filter(None, [args.model, args.split, f"b{args.beam}", device, compute, args.tag]))
(data / "results").mkdir(exist_ok=True)

warmup = engine.decode((data / rows[0]["path"]).read_bytes())
recognizer.decode(warmup, args.beam)

with open(data / "results" / f"{name}.jsonl", "w", encoding="utf-8") as out:
    for index, row in enumerate(rows):
        audio = engine.decode((data / row["path"]).read_bytes())
        started = time.perf_counter()
        prepared = engine.prepare(audio, level=args.level == "rms", trim=args.trim == "on")
        text = "" if prepared is None else recognizer.decode(prepared, args.beam, args.prompt or None)
        seconds = time.perf_counter() - started
        out.write(json.dumps({**row, "hyp": text, "seconds": seconds, "audio": len(audio) / 16000},
                             ensure_ascii=False) + "\n")
        if index % 50 == 0:
            print(f"{name}: {index + 1}/{len(rows)}", flush=True)

running = False
meta = {
    "name": name, "model": args.model, "split": args.split, "beam": args.beam, "device": device,
    "compute": compute, "load_seconds": round(load_seconds, 1), "ram_mb": ram_megabytes(),
    "vram_mb": max(0, peak_gpu - baseline_gpu),
}
(data / "results" / f"{name}.meta.json").write_text(json.dumps(meta), encoding="utf-8")
print("done", meta)
