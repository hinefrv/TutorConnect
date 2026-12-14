"""Builds the tuning ("dev") and acceptance ("test") sets from public corpora.

python -I benchmark/prepare.py DATA_DIR

DATA_DIR must hold fleurs_{dev,test}.{tar.gz,tsv}, vivos.tar.gz and the ViMD
parquet files (vimd_test_*.parquet, vimd_valid.parquet). Audio is rewritten as
16 kHz mono WAV under DATA_DIR/audio; DATA_DIR/manifest.jsonl lists it.
"""

import io
import json
import random
import sys
import tarfile
import wave
from pathlib import Path

import av
import numpy as np
import pyarrow.parquet as pq

RATE = 16000
SEED = 20261214
data = Path(sys.argv[1])
(data / "audio").mkdir(exist_ok=True)
rng = random.Random(SEED)
rows: list[dict] = []


def decode(raw: bytes) -> np.ndarray:
    with av.open(io.BytesIO(raw)) as container:
        resampler = av.AudioResampler(format="s16", layout="mono", rate=RATE)
        pieces = [
            out.to_ndarray().reshape(-1)
            for frame in container.decode(audio=0)
            for out in resampler.resample(frame)
        ]
        pieces += [out.to_ndarray().reshape(-1) for out in resampler.resample(None)]
    return np.concatenate(pieces).astype(np.float32) / 32768.0


def write(name: str, audio: np.ndarray) -> str:
    path = f"audio/{name}.wav"
    with wave.open(str(data / path), "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
    return path


def add(split: str, dataset: str, key: str, raw: bytes, text: str, **tags) -> None:
    name = f"{split}-{dataset}-{key}"
    rows.append(
        {"split": split, "dataset": dataset, "condition": "clean", "id": name,
         "path": write(name, decode(raw)), "text": text, **tags}
    )


def fleurs(split: str, source: str, count: int) -> None:
    texts, genders = {}, {}
    for line in open(data / f"fleurs_{source}.tsv", encoding="utf-8"):
        fields = line.rstrip("\n").split("\t")
        texts[fields[1]] = fields[2]
        genders[fields[1]] = fields[-1].lower()
    wanted = set(rng.sample(sorted(texts), min(count, len(texts))))
    with tarfile.open(data / f"fleurs_{source}.tar.gz") as archive:
        for member in archive:
            name = Path(member.name).name  # never trust paths inside the archive
            if member.isfile() and name in wanted:
                raw = archive.extractfile(member).read()
                add(split, "fleurs", Path(name).stem, raw, texts[name], gender=genders[name])


def vivos(split: str, count: int) -> None:
    with tarfile.open(data / "vivos.tar.gz") as archive:
        def read(name: str) -> str:
            return archive.extractfile(name).read().decode("utf-8")

        texts = dict(line.split(" ", 1) for line in read("vivos/test/prompts.txt").splitlines() if line)
        genders = dict(line.split() for line in read("vivos/test/genders.txt").splitlines() if line)
        wanted = set(rng.sample(sorted(texts), count))
        for member in archive:
            key = Path(member.name).stem
            if member.isfile() and "/test/waves/" in member.name and key in wanted:
                speaker = key.split("_")[0]
                add(split, "vivos", key, archive.extractfile(member).read(), texts[key].capitalize(),
                    gender={"m": "male", "f": "female"}.get(genders.get(speaker, ""), ""))


def vimd(split: str, pattern: str, per_region: int) -> None:
    candidates: dict[str, list] = {}
    for path in sorted(data.glob(pattern)):
        columns = ["region", "province_name", "filename", "text", "gender"]
        table = pq.read_table(path, columns=columns).to_pylist()
        for index, row in enumerate(table):
            candidates.setdefault(str(row["region"]), []).append((path, index, row))
    chosen: dict[Path, dict[int, dict]] = {}
    for region, items in sorted(candidates.items()):
        rng.shuffle(items)
        # Alternate genders so that one voice type does not dominate a region.
        queues: dict[str, list] = {}
        for item in items:
            queues.setdefault(str(item[2]["gender"]), []).append(item)
        picked = []
        while len(picked) < per_region and any(queues.values()):
            for queue in queues.values():
                if queue and len(picked) < per_region:
                    picked.append(queue.pop())
        for path, index, row in picked:
            chosen.setdefault(path, {})[index] = row
    for path, wanted in chosen.items():
        audio = pq.read_table(path, columns=["audio"]).column("audio")
        for index, row in wanted.items():
            add(split, "vimd", Path(str(row["filename"])).stem, audio[index].as_py()["bytes"], row["text"],
                gender=str(row["gender"]), region=str(row["region"]), province=str(row["province_name"]))


def noisy(split: str, count: int, snr_db: float) -> None:
    """Mixes a babble of other speakers into a sample of the clean recordings."""
    clean = [row for row in rows if row["split"] == split and row["condition"] == "clean"]
    other = [row for row in rows if row["split"] != split]

    def load(row: dict) -> np.ndarray:
        with wave.open(str(data / row["path"]), "rb") as source:
            frames = source.readframes(source.getnframes())
        return np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0

    for row in rng.sample(clean, count):
        audio = load(row)
        babble = np.zeros_like(audio)
        for voice in rng.sample(other, 4):
            babble += np.resize(load(voice), len(audio))
        power = float(np.mean(audio**2))
        noise = float(np.mean(babble**2)) or 1e-9
        mixed = audio + babble * np.sqrt(power / noise / 10 ** (snr_db / 10))
        name = f"{row['id']}-babble"
        rows.append({**row, "id": name, "condition": "noisy", "path": write(name, mixed)})


fleurs("dev", "dev", 40)
vimd("dev", "vimd_valid.parquet", 20)
fleurs("test", "test", 60)
vivos("test", 60)
vimd("test", "vimd_test_*.parquet", 40)
noisy("test", 60, 10.0)
noisy("dev", 20, 10.0)

with open(data / "manifest.jsonl", "w", encoding="utf-8") as out:
    for row in rows:
        out.write(json.dumps(row, ensure_ascii=False) + "\n")

summary: dict[tuple, int] = {}
for row in rows:
    key = (row["split"], row["dataset"], row["condition"], row.get("region", ""), row.get("gender", ""))
    summary[key] = summary.get(key, 0) + 1
for key, count in sorted(summary.items()):
    print(*key, count)
