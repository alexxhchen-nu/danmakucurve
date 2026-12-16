FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app:/app/src \
    FASTEMBED_CACHE_PATH=/opt/fastembed_cache \
    DANMAKUCURVE_CACHE_PATH=/tmp/danmakucurve_cache.sqlite \
    DANMAKUCURVE_TRUST_PROXY=1 \
    DANMAKUCURVE_RATE_LIMIT_PER_MIN=30 \
    DANMAKUCURVE_MAX_COMMENTS=20000 \
    PORT=7860

WORKDIR /app

COPY pyproject.toml LICENSE README.md ./
COPY *.py ./
COPY src ./src
COPY taxonomies ./taxonomies
COPY data ./data

RUN pip install --no-cache-dir ".[api,discover]" && \
    python -c "import jieba; from fastembed import TextEmbedding; jieba.initialize(); list(TextEmbedding('BAAI/bge-small-zh-v1.5', cache_dir='/opt/fastembed_cache').embed(['你好'])); list(TextEmbedding('sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2', cache_dir='/opt/fastembed_cache').embed(['hi']))" && \
    chmod -R a+rX /opt/fastembed_cache

EXPOSE 7860

CMD ["sh", "-c", "uvicorn danmakucurve.interfaces.api:app --host 0.0.0.0 --port ${PORT:-7860}"]
