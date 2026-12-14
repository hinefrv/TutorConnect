# TutorConnect speech-to-text

Vietnamese speech recognition that runs on this machine: no paid API and no request to Claude. It serves
the chatbot's microphone and the transcripts of recorded lessons.

```
Chat microphone ──► NestJS /speech/transcriptions ──► /transcribe        (answer goes into the chat box)
Lesson recording ──► NestJS queue worker ──────────► /transcribe-file   (NDJSON segments as they are ready)
```

The service listens on 127.0.0.1:8001.

## Install

Requires Python 3.9–3.13 (tested with 3.13 on Windows 11). FFmpeg is **not** needed: PyAV ships its own decoders.

Run from the repository root.

```powershell
# Windows
py -3.13 -m venv apps/stt/.venv
apps/stt/.venv/Scripts/python -m pip install -r apps/stt/requirements.txt
```

```bash
# macOS / Linux
python3 -m venv apps/stt/.venv
apps/stt/.venv/bin/python -m pip install -r apps/stt/requirements.txt
```

## Download the model

```bash
npm run stt:download
```

The default is [`g-group-ai-lab/gipformer-65M-rnnt`](https://huggingface.co/g-group-ai-lab/gipformer-65M-rnnt)
(MIT), run by sherpa-onnx on the CPU. It is fetched once into the Hugging Face cache (`~/.cache/huggingface`,
or `STT_MODEL_DIR`); later starts need no internet. It writes no punctuation.

## Accuracy

Measured 14/12/2026 on an i7-13620H / RTX 4060 laptop. Model chosen on 80 tuning recordings, then reported
on a separate acceptance set of 290 (230 clean from ViMD, VIVOS and FLEURS, 60 of them again with babble
noise at 10 dB). The data is public read or broadcast speech, **not** recordings of real tutoring lessons.

| Model | Device | WER tuning | WER acceptance | CER acceptance |
| --- | --- | --- | --- | --- |
| **gipformer** | CPU | 7.62% | **7.28%** | 5.52% |
| zipformer-30m (non-commercial licence) | CPU | 6.17% | 6.51% | 4.66% |
| large-v3 | GPU | 9.99% | 14.43% | 10.61% |
| phowhisper-large | GPU | 9.87% | 9.88% | 6.45% |
| large-v3-turbo | GPU | 11.60% | 15.49% | 11.10% |
| small (previous default) | GPU | 21.63% | not run | |

Full tables, long-recording measurements and limits: `benchmark/RESULTS.md`. To repeat: `python -I benchmark/prepare.py DATA_DIR`, then `benchmark/run.py` and `benchmark/score.py`.

## Run

```bash
npm run dev:stt      # next to npm run dev:api and npm run dev:web
```

Wait for `Model ready.`, then check <http://127.0.0.1:8001/health>. The service listens on localhost only
and has no authentication of its own: **do not expose its port**. If it is not running, the chatbot still
works with the keyboard and the microphone button reports that voice input is unavailable.

## Configuration

Environment variables of the speech service (set them in the shell that starts it):

| Variable | Default | Meaning |
| --- | --- | --- |
| `STT_MODEL` | `gipformer` | any name listed in `models.py` |
| `STT_DEVICE` | `auto` | `auto`, `cpu` or `cuda` (Whisper models only use the GPU) |
| `STT_COMPUTE_TYPE` | `auto` | for example `int8`, `float16` |
| `STT_MODEL_DIR` | Hugging Face cache | where the model is stored |
| `STT_BEAM_SIZE` | `5` | Whisper models only |
| `STT_CPU_THREADS` | `0` | `0` keeps the library default |
| `STT_PORT` | `8001` | port used by `npm run dev:stt` |
| `STT_MAX_SECONDS` | `60` | longest chat recording |
| `STT_MAX_BYTES` | `5242880` | largest chat upload |
| `STT_MAX_CONCURRENCY` | `1` | chat recordings processed at the same time |
| `STT_QUEUE_SECONDS` | `10` | how long a chat request waits for a free slot |
| `STT_FILE_MAX_BYTES` | `1153433600` | largest lesson file |
| `STT_FILE_CONCURRENCY` | `1` | lesson files processed at the same time |

Lesson files are decoded five minutes at a time, so memory does not grow with length. Between chunks a
file steps aside for anyone using the chat microphone.

Variables of the NestJS API (`apps/api/.env`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `STT_URL` | `http://127.0.0.1:8001` | where this service runs |
| `STT_TIMEOUT_MS` | `90000` | how long the API waits for a transcript |

The browser stops recording at 60 seconds, so raising `STT_MAX_SECONDS` alone has no effect on the chat box.

## Privacy and limits

- Chat audio is held in memory only. A lesson file is written to a temporary file while it is processed and
  removed afterwards. Transcript text is never logged.
- The API accepts 10 transcriptions per minute per client, at most 3 in flight.
- Open to guests, like the chatbot itself.
- Vietnamese only; nothing is translated.
- Browsers allow the microphone only on `https://` or `http://localhost`. To try it from a phone on your
  network you need HTTPS in front of the web app and the API.

## Tests

```bash
cd apps/stt
.venv/Scripts/python -m unittest -v          # set STT_TEST_AUDIO=<vietnamese.wav> for the offline test
npm --workspace apps/api run test -- speech  # from the repository root
```

The offline test blocks every socket while a real recording is transcribed, which shows that
recognition contacts no server at all. The API test checks that a transcription request reaches only the
speech service and never the Anthropic client.
