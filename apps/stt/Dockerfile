# Speech-to-text and local embeddings. Models are fetched on first start into
# the mounted cache; audio never leaves this machine.
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY *.py ./
ENV HF_HOME=/models
EXPOSE 8001
CMD ["sh", "-c", "python download_model.py && uvicorn app:app --host 0.0.0.0 --port 8001"]
