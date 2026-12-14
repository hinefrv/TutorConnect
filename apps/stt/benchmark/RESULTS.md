# Vietnamese speech recognition: measured results

Measured 14/12/2026 on Windows 11, i7-13620H (16 threads), 16 GB RAM, RTX 4060 laptop 8 GB.

## Data

Built by `prepare.py` from public corpora: ViMD, VIVOS and FLEURS.

- **Tuning set, 80 recordings.** Used to compare models and settings.
- **Acceptance set, 290 recordings.** 230 clean ones, plus 60 of them again with babble noise at 10 dB SNR.
  Not used for any choice of settings.

Limits of this data, so the numbers are not read as more than they are:

- It is read or broadcast speech, **not** recordings of real tutoring lessons. No two-person dialogue, no
  room echo, no phone held on a desk, few mathematical symbols.
- Some models (PhoWhisper in particular) may have been trained on related material.
- All the FLEURS samples used are male voices; the meaning of ViMD's gender codes is not documented.
- Texts are normalised before scoring (`normalize.py`), so punctuation and capitals are not measured.

## Tuning set (n = 80)

| Model | Device | WER | CER | WER clean | Average / p95 per clip | RTF | RAM / VRAM MB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| zipformer-30m int8 | CPU | 6.17% | 4.14% | 5.72% | 0.39 / 0.77 s | 0.027 | 751 / 0 |
| gipformer int8 | CPU | 7.62% | 5.44% | 6.69% | 0.57 / 1.00 s | 0.041 | 800 / 0 |
| phowhisper-large | GPU | 9.87% | 6.22% | 8.42% | 2.92 / 5.88 s | 0.207 | 3136 / 3692 |
| large-v3 | GPU | 9.99% | 6.34% | 8.46% | 2.09 / 4.00 s | 0.148 | 3136 / 3660 |
| large-v3, no level adjustment | GPU | 10.06% | 6.40% | 8.46% | 2.45 / 5.06 s | 0.173 | 3136 / 3660 |
| large-v3, int8_float16 | GPU | 10.60% | 6.85% | 8.37% | 3.06 / 5.97 s | 0.216 | 3386 / 2124 |
| phowhisper-medium | GPU | 10.67% | 7.13% | 9.04% | 3.00 / 6.93 s | 0.212 | 1649 / 1964 |
| large-v3, beam 8 | GPU | 10.73% | 7.06% | 8.42% | 2.78 / 5.63 s | 0.197 | 3136 / 3788 |
| large-v3-turbo | GPU | 11.60% | 7.38% | 9.66% | 0.94 / 1.45 s | 0.066 | 1760 / 1932 |
| large-v3, domain prompt | GPU | 11.73% | 7.99% | 11.21% | 3.37 / 10.14 s | 0.239 | 3137 / 3660 |
| medium | GPU | 13.08% | 7.75% | 11.52% | 3.60 / 9.35 s | 0.255 | 1649 / 1964 |
| small (previous default) | GPU | 21.63% | 12.14% | 20.25% | 0.86 / 1.93 s | 0.061 | 882 / 780 |

GPU timings were taken while other work ran on the machine, so read them as upper bounds.

## Acceptance set (n = 290)

| Model | WER | CER | WER clean | WER North / Central / South | Average / p95 per clip | RTF |
| --- | --- | --- | --- | --- | --- | --- |
| zipformer-30m int8 | 6.51% | 4.66% | 6.13% | 5.07 / 6.66 / 7.20% | 1.51 / 5.26 s | 0.111 |
| **gipformer int8** | **7.28%** | **5.52%** | **6.62%** | 5.70 / 8.26 / 7.41% | 0.91 / 2.05 s | 0.067 |
| phowhisper-large | 9.88% | 6.45% | 9.24% | 9.04 / 12.60 / 10.35% | 3.86 / 10.99 s | 0.284 |
| large-v3 | 14.43% | 10.61% | 12.37% | 10.20 / 19.65 / 12.69% | 3.48 / 12.07 s | 0.256 |
| large-v3-turbo | 15.49% | 11.10% | 13.31% | 9.74 / 26.22 / 11.61% | 0.92 / 1.50 s | 0.068 |

Regions are those labelled in ViMD (110 recordings).

**Choice: gipformer.** It meets the WER < 10% target, runs on the CPU and is MIT licensed. zipformer-30m is
slightly more accurate but its licence (CC BY-NC-ND 4.0) forbids commercial use. Whisper large-v3 looked
adequate on the tuning set and did not hold up on the acceptance set.

## Long recordings through the real API and queue (gipformer)

Clips from the acceptance set joined with 0.7–2.5 s of silence, encoded as 32 kbit/s Opus, uploaded in parts.

| Length | File | Processing | Peak RAM of the speech service | WER | CER | Segments, in order | Start time offset, median / p95 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 30 min | 6.9 MB | 186 s | 740 MB | 8.85% | 6.95% | 75, yes | 0.27 / 8.8 s |
| 60 min | 13.8 MB | 332 s | 764 MB | 7.91% | 6.04% | 151, yes | 0.34 / 9.9 s |
| 90 min | 20.6 MB | 539 s | 756 MB | 7.67% | 5.80% | 226, yes | 0.28 / 8.8 s |
| 120 min | 27.6 MB | 321 s | 636 MB | 8.12% | 6.12% | 302, yes | 0.37 / 10.3 s |

Processing times vary with what else the machine was doing (the 30–90 minute runs overlapped with the GPU
benchmark). Offsets compare each segment with the nearest clip boundary: half fall within 0.4 s; the large
p95 comes from segments that split or join clips, so it is not a pure timing error.

## Repeating

```bash
python -I benchmark/prepare.py DATA_DIR
python benchmark/run.py DATA_DIR --model gipformer --split test
python benchmark/score.py DATA_DIR test --by region
```
