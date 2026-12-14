"""Local text models and readers: embeddings and document text. Nothing leaves the machine."""

import io
import os
import re
import threading
import zipfile
from xml.etree import ElementTree

import numpy as np
from huggingface_hub import hf_hub_download

# Pinned, so the same text always gives the same vector.
REPO = "intfloat/multilingual-e5-small"
REVISION = "614241f622f53c4eeff9890bdc4f31cfecc418b3"
MODEL_FILE = os.getenv("EMBED_MODEL_FILE", "onnx/model_qint8_avx512_vnni.onnx")
MODEL_ID = f"e5-small@{REVISION[:8]}:{os.path.basename(MODEL_FILE)}"
MAX_TOKENS = 512
BATCH = 16
MAX_PAGES = 300
MAX_DOCUMENT_CHARS = 600_000
MAX_XML_BYTES = 20 * 1024 * 1024

_lock = threading.Lock()
_session = None
_tokenizer = None


def _load():
    global _session, _tokenizer
    with _lock:
        if _session is None:
            import onnxruntime
            from tokenizers import Tokenizer

            model = hf_hub_download(REPO, MODEL_FILE, revision=REVISION)
            tokenizer = Tokenizer.from_file(hf_hub_download(REPO, "onnx/tokenizer.json", revision=REVISION))
            tokenizer.enable_truncation(MAX_TOKENS)
            tokenizer.enable_padding(pad_id=1, pad_token="<pad>")
            _tokenizer = tokenizer
            _session = onnxruntime.InferenceSession(model, providers=["CPUExecutionProvider"])
    return _session, _tokenizer


def embed(texts: list[str], kind: str) -> list[list[float]]:
    """Unit vectors. `kind` is "query" or "passage", as the model was trained."""
    session, tokenizer = _load()
    wanted = {item.name for item in session.get_inputs()}
    vectors: list[list[float]] = []
    for start in range(0, len(texts), BATCH):
        encoded = tokenizer.encode_batch([f"{kind}: {text}" for text in texts[start : start + BATCH]])
        ids = np.array([item.ids for item in encoded], dtype=np.int64)
        mask = np.array([item.attention_mask for item in encoded], dtype=np.int64)
        feed = {"input_ids": ids, "attention_mask": mask, "token_type_ids": np.zeros_like(ids)}
        hidden = session.run(None, {key: value for key, value in feed.items() if key in wanted})[0]
        weights = mask[..., None].astype(np.float32)
        pooled = (hidden * weights).sum(axis=1) / weights.sum(axis=1)
        pooled /= np.linalg.norm(pooled, axis=1, keepdims=True)
        vectors.extend([[round(float(x), 6) for x in row] for row in pooled])
    return vectors


class DocumentError(Exception):
    pass


def _docx(data: bytes) -> list[str]:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        info = archive.getinfo("word/document.xml")
        if info.file_size > MAX_XML_BYTES:
            raise DocumentError("too_large")
        xml = archive.read(info)
    # A document from a stranger gets no entity definitions.
    if b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:
        raise DocumentError("unreadable")
    namespace = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    paragraphs = []
    for paragraph in ElementTree.fromstring(xml).iter(f"{namespace}p"):
        text = "".join(node.text or "" for node in paragraph.iter(f"{namespace}t"))
        if text.strip():
            paragraphs.append(text)
    return ["\n".join(paragraphs)]


def _pdf(data: bytes) -> list[str]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    return [(page.extract_text() or "") for page in reader.pages[:MAX_PAGES]]


def extract(data: bytes) -> list[str]:
    """Text of a PDF (one entry per page) or a DOCX (one entry)."""
    try:
        if data.startswith(b"%PDF"):
            pages = _pdf(data)
        elif data.startswith(b"PK"):
            pages = _docx(data)
        else:
            raise DocumentError("unsupported")
    except DocumentError:
        raise
    except Exception as error:
        raise DocumentError("unreadable") from error
    total, result = 0, []
    for page in pages:
        page = re.sub(r"[ \t]+", " ", page).strip()[: MAX_DOCUMENT_CHARS - total]
        total += len(page)
        result.append(page)
    return result
