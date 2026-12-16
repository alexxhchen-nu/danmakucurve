"""Modal Serverless ASGI Deployment for DanmakuCurve FastAPI Backend.

Supports both Serverless CPU Memory Snapshots (default, ~1-2s cold wake) and
on-demand Serverless GPU (`MODAL_GPU=T4` or `L4`, billing $0 when idle, covered
by Modal's $30/month free credits) plus optional Modal Secrets for server-side
LLM API keys.

Usage:
  # 1. Fast Serverless CPU + ONNX Semantic Embeddings (default)
  modal deploy modal_app.py

  # 2. Serverless GPU (attaches T4/L4 GPU per request for CUDA ONNX + Qwen2.5)
  MODAL_GPU=T4 modal deploy modal_app.py

  # 3. Optional server-side API key secret (so visitors don't need their own key)
  modal secret create danmakucurve-llm DANMAKUCURVE_LLM_API_KEY=sk-...
  MODAL_SECRET_NAME=danmakucurve-llm modal deploy modal_app.py
"""
from __future__ import annotations

import os
import sys

import modal

CACHE_DIR = "/opt/fastembed_cache"
HF_CACHE_DIR = "/opt/hf_cache"
REMOTE_APP_DIR = "/app"

MODAL_GPU = os.environ.get("MODAL_GPU", "").strip() or None
MODAL_SECRET_NAME = os.environ.get("MODAL_SECRET_NAME", "").strip()
MODAL_REQUIRE_PROXY_AUTH = os.environ.get("MODAL_REQUIRE_PROXY_AUTH", "").strip().lower() in (
    "1",
    "true",
    "yes",
)

BASE_PACKAGES = [
    "fastapi>=0.110",
    "uvicorn[standard]>=0.29",
    "python-multipart>=0.0.9",
    "matplotlib",
    "requests",
    "jieba",
    "cnsenti",
    "PyYAML>=6.0",
    "numpy",
    "scikit-learn>=1.3",
    "fastembed>=0.3",
    "yt-dlp>=2025.1",
    "youtube-transcript-api>=1.0",
]

GPU_EXTRA_PACKAGES = [
    "onnxruntime-gpu",
    "torch",
    "transformers",
    "accelerate",
]

_img = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install(*(BASE_PACKAGES + (GPU_EXTRA_PACKAGES if MODAL_GPU else [])))
    .env(
        {
            "FASTEMBED_CACHE_PATH": CACHE_DIR,
            "HF_HOME": HF_CACHE_DIR,
            "DANMAKUCURVE_CACHE_PATH": "/tmp/danmakucurve_cache.sqlite",
            "DANMAKUCURVE_TRUST_PROXY": "1",
            "DANMAKUCURVE_RATE_LIMIT_PER_MIN": "30",
            "DANMAKUCURVE_MAX_COMMENTS": "20000",
            "DANMAKUCURVE_CORS_ORIGINS": os.environ.get(
                "DANMAKUCURVE_CORS_ORIGINS",
                "https://danmakucurve-studio.pages.dev,http://localhost:5173,http://127.0.0.1:4173",
            ),
        }
    )
    .run_commands(
        f'python -c "import os; from fastembed import TextEmbedding; '
        f'os.makedirs(\'{CACHE_DIR}\', exist_ok=True); '
        f'list(TextEmbedding(\'BAAI/bge-small-zh-v1.5\', cache_dir=\'{CACHE_DIR}\').embed([\'你好\'])); '
        f'list(TextEmbedding(\'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2\', cache_dir=\'{CACHE_DIR}\').embed([\'hi\']))"'
    )
)

if MODAL_GPU:
    _img = _img.run_commands(
        f'python -c "import os; os.makedirs(\'{HF_CACHE_DIR}\', exist_ok=True); '
        f'from transformers import AutoModelForCausalLM, AutoTokenizer; '
        f'AutoTokenizer.from_pretrained(\'Qwen/Qwen2.5-1.5B-Instruct\'); '
        f'AutoModelForCausalLM.from_pretrained(\'Qwen/Qwen2.5-1.5B-Instruct\')"'
    )

# 将部署时的条件开关同步写入镜像环境，保证远端容器加载 modal_app.py 时与本地依赖数完全一致
_img = _img.env(
    {
        "MODAL_SECRET_NAME": MODAL_SECRET_NAME,
        "MODAL_GPU": MODAL_GPU or "",
        "MODAL_REQUIRE_PROXY_AUTH": "1" if MODAL_REQUIRE_PROXY_AUTH else "0",
        "PYTHONPATH": f"{REMOTE_APP_DIR}:{REMOTE_APP_DIR}/src",
    }
)

image = _img.add_local_dir(
    ".",
    remote_path=REMOTE_APP_DIR,
    copy=True,
    ignore=[
        ".git",
        ".venv",
        "venv",
        "web",
        "output",
        "__pycache__",
        ".pytest_cache",
        "*.sqlite*",
        "*.ipynb",
    ],
)

app = modal.App("danmakucurve-api", image=image)

_cls_kwargs: dict[str, object] = {
    "cpu": 2.0,
    "memory": 8192 if MODAL_GPU else 2048,
    "max_containers": 3,
    "timeout": 300,
    "scaledown_window": 120,
    "enable_memory_snapshot": True,
}
if MODAL_GPU:
    _cls_kwargs["gpu"] = MODAL_GPU
    _cls_kwargs["experimental_options"] = {"enable_gpu_snapshot": True}
if MODAL_SECRET_NAME:
    _cls_kwargs["secrets"] = [modal.Secret.from_name(MODAL_SECRET_NAME)]


@app.cls(**_cls_kwargs)
@modal.concurrent(max_inputs=16)
class DanmakuApiService:
    @modal.enter(snap=True)
    def warm_memory_snapshot(self) -> None:
        src_dir = f"{REMOTE_APP_DIR}/src"
        if src_dir not in sys.path:
            sys.path.insert(0, src_dir)
        if REMOTE_APP_DIR not in sys.path:
            sys.path.insert(0, REMOTE_APP_DIR)
        import jieba
        import api
        import discover

        jieba.initialize()
        discover._load_fastembed_embedder("zh")
        self._asgi_app = api.app

    @modal.asgi_app(requires_proxy_auth=MODAL_REQUIRE_PROXY_AUTH)
    def serve(self):
        if not hasattr(self, "_asgi_app"):
            src_dir = f"{REMOTE_APP_DIR}/src"
            if src_dir not in sys.path:
                sys.path.insert(0, src_dir)
            if REMOTE_APP_DIR not in sys.path:
                sys.path.insert(0, REMOTE_APP_DIR)
            import api

            self._asgi_app = api.app
        return self._asgi_app
