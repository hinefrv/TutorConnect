"""HTTP wrapper around engine.py. Only the NestJS API is meant to call it."""

import asyncio
import json
import logging
import os
import queue
import tempfile
import threading
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import engine
import text_tools

MAX_BYTES = int(os.getenv("STT_MAX_BYTES", str(5 * 1024 * 1024)))
MAX_CONCURRENCY = max(1, int(os.getenv("STT_MAX_CONCURRENCY", "1")))
QUEUE_SECONDS = float(os.getenv("STT_QUEUE_SECONDS", "10"))

log = logging.getLogger("uvicorn.error")
slots = asyncio.Semaphore(MAX_CONCURRENCY)
DOCUMENT_MAX_BYTES = 15 * 1024 * 1024
FILE_MAX_BYTES = int(os.getenv("STT_FILE_MAX_BYTES", str(1100 * 1024 * 1024)))
file_slots = threading.Semaphore(max(1, int(os.getenv("STT_FILE_CONCURRENCY", "1"))))
stats = {"file_jobs_running": 0, "file_jobs_done": 0, "file_jobs_failed": 0, "last_error": None}


@asynccontextmanager
async def lifespan(_: FastAPI):
    log.info("Loading Whisper model %s (%s, %s)...", engine.MODEL_NAME, engine.DEVICE, engine.COMPUTE_TYPE)
    await run_in_threadpool(engine.get_model)
    log.info("Model ready.")
    yield


app = FastAPI(title="TutorConnect speech-to-text", lifespan=lifespan, docs_url=None, redoc_url=None)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": engine.MODEL_NAME,
        "loaded": engine.model_loaded(),
        "device": engine.device(),
        **stats,
    }


def _work(path: str, start_at: float, max_seconds: float, out: queue.Queue, cancel: threading.Event):
    """Owns the temporary file: it is removed however the job ends."""
    held = False
    try:
        while not (held := file_slots.acquire(timeout=5)):
            if cancel.is_set():
                return
            out.put({"type": "wait"})
        stats["file_jobs_running"] += 1
        events = engine.long_segments(path, start_at, max_seconds)
        try:
            for event in events:
                if cancel.is_set():
                    return
                out.put(event)
            stats["file_jobs_done"] += 1
        finally:
            events.close()
            stats["file_jobs_running"] -= 1
    except engine.AudioError as error:
        stats["file_jobs_failed"] += 1
        stats["last_error"] = error.code
        out.put({"type": "error", "code": error.code})
    except Exception as error:
        stats["file_jobs_failed"] += 1
        stats["last_error"] = type(error).__name__
        log.exception("File transcription failed")
        out.put({"type": "error", "code": "failed"})
    finally:
        if held:
            file_slots.release()
        os.unlink(path)
        out.put(None)


@app.post("/transcribe-file")
async def transcribe_file(request: Request, start_at: float = 0, max_seconds: float = 7200):
    """Long recordings. Answers with one JSON object per line as work proceeds."""
    handle, path = tempfile.mkstemp(prefix="stt-")
    size = 0
    try:
        with os.fdopen(handle, "wb") as file:
            async for chunk in request.stream():
                size += len(chunk)
                if size > FILE_MAX_BYTES:
                    raise HTTPException(413, "too_large")
                file.write(chunk)
        if not size:
            raise HTTPException(422, "no_speech")
    except BaseException:
        os.unlink(path)
        raise

    out: queue.Queue = queue.Queue()
    cancel = threading.Event()
    threading.Thread(
        target=_work, args=(path, start_at, min(max_seconds, 4 * 3600), out, cancel), daemon=True
    ).start()

    async def lines():
        try:
            while True:
                try:
                    event = await run_in_threadpool(out.get, True, 15)
                except queue.Empty:
                    event = {"type": "wait"}
                if event is None:
                    return
                yield json.dumps(event, ensure_ascii=False) + "\n"
        finally:
            cancel.set()

    return StreamingResponse(lines(), media_type="application/x-ndjson")


@app.post("/transcribe")
async def transcribe(request: Request):
    """The body is the raw audio of a chat message; nothing is written to disk."""
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > MAX_BYTES:
            raise HTTPException(413, "too_large")
    if not data:
        raise HTTPException(422, "no_speech")

    try:
        await asyncio.wait_for(slots.acquire(), timeout=QUEUE_SECONDS)
    except asyncio.TimeoutError:
        raise HTTPException(429, "busy") from None
    try:
        result = await run_in_threadpool(engine.transcribe, bytes(data))
    except engine.AudioError as error:
        raise HTTPException(error.status, error.code) from None
    finally:
        slots.release()

    # The transcript itself is private and stays out of the logs.
    log.info("Transcribed %.1fs of %s audio", result["duration"], result["language"])
    return result


class EmbedRequest(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=256)
    kind: Literal["query", "passage"] = "passage"


@app.post("/embed")
async def embed(body: EmbedRequest):
    """Vectors for search, computed here so no text leaves the machine."""
    texts = [text[:4000] for text in body.texts]
    vectors = await run_in_threadpool(text_tools.embed, texts, body.kind)
    return {"model": text_tools.MODEL_ID, "vectors": vectors}


@app.post("/extract-text")
async def extract_text(request: Request):
    """The body is a PDF or DOCX file."""
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > DOCUMENT_MAX_BYTES:
            raise HTTPException(413, "too_large")
    try:
        pages = await run_in_threadpool(text_tools.extract, bytes(data))
    except text_tools.DocumentError as error:
        raise HTTPException(422, str(error)) from None
    return {"pages": pages}
