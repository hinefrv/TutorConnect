"""Scores result files: python benchmark/score.py DATA_DIR [split] [--by dataset|region|...]"""

import json
import sys
from pathlib import Path

import jiwer

from normalize import normalize

sys.stdout.reconfigure(encoding="utf-8")


def rates(rows):
    refs = [normalize(row["text"]) for row in rows]
    hyps = [normalize(row["hyp"]) for row in rows]
    return jiwer.wer(refs, hyps), jiwer.cer(refs, hyps)


def percentile(values, share):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, round(share * (len(ordered) - 1)))]


def buckets(row):
    words = len(normalize(row["text"]).split())
    speed = words / row["audio"]
    yield "length", "short (<=12 words)" if words <= 12 else "long (>25 words)" if words > 25 else "medium"
    yield "speed", "slow (<3 w/s)" if speed < 3 else "fast (>4.5 w/s)" if speed > 4.5 else "natural"


def main():
    data = Path(sys.argv[1])
    split = sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith("--") else None
    by = sys.argv[sys.argv.index("--by") + 1] if "--by" in sys.argv else "dataset"
    for path in sorted((data / "results").glob("*.jsonl")):
        if not path.with_suffix(".meta.json").exists():
            continue  # still running
        meta = json.loads(path.with_suffix(".meta.json").read_text(encoding="utf-8"))
        if split and meta["split"] != split:
            continue
        rows = [json.loads(line) for line in open(path, encoding="utf-8")]
        clean = [row for row in rows if row["condition"] == "clean"]
        groups = {}
        for row in rows:
            tags = dict(buckets(row))
            key = tags.get(by) or row.get(by)
            if by != "condition" and row["condition"] != "clean":
                continue
            if key:
                groups.setdefault(key, []).append(row)
        wer, cer = rates(rows)
        clean_wer, clean_cer = rates(clean)
        times = [row["seconds"] for row in rows]
        print(
            f"{meta['name']:<52} n={len(rows):<4} WER {wer:6.2%} CER {cer:6.2%} | clean {clean_wer:6.2%}/{clean_cer:6.2%}"
            f" | avg {sum(times) / len(times):5.2f}s p95 {percentile(times, 0.95):5.2f}s"
            f" RTF {sum(times) / sum(r['audio'] for r in rows):.3f} | RAM {meta['ram_mb']}MB VRAM {meta['vram_mb']}MB"
        )
        print("    " + "  ".join(f"{k}: {rates(v)[0]:.2%} (n={len(v)})" for k, v in sorted(groups.items())))


if __name__ == "__main__":
    main()
