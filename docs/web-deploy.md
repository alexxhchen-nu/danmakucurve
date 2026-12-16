# DanmakuCurve Studio 部署指南（Cloudflare 静态前端 + Modal / Colab / 容器后端）

DanmakuCurve Studio 采用清晰的前后端分离设计：
- **前端**（`web/`）：零模型推理依赖的纯静态站点，免费部署在 Cloudflare Pages 或 Cloudflare Workers Static Assets。
- **后端**（`api.py`）：标准 FastAPI 服务，支持通过 `modal_app.py` 开启内存快照无服务器托管、通过 `Dockerfile` 部署到 Hugging Face Spaces 等容器平台，或在免费 Google Colab GPU 实例中通过 Cloudflare Quick Tunnel 暴露临时 HTTPS 地址。

---

## 1. 部署前端到 Cloudflare

### 方式 A：Cloudflare Pages Git 自动部署（推荐）

1. 登录 Cloudflare Dashboard，进入 **Workers & Pages → Create → Pages → Connect to Git**，选择本仓库 `alexxhchen-nu/danmakucurve`。
2. 填写构建配置：
   - **Production branch**：`main`
   - **Root directory**：`web`
   - **Build command**：`npm run build`
   - **Build output directory**：`dist`
3. （可选）如果你已有固定后端域名，在 Environment Variables 中添加 `VITE_API_BASE=https://your-api-domain.com`。留空也可，用户随时可在网页右上角「后端连接」弹窗中填写或切换。
4. 点击 **Save and Deploy**，约 1 分钟获得全球 HTTPS 链接（例如 `https://danmakucurve-studio.pages.dev`）。

### 可选：开启免登录零知识加密短链（`#share=<id>,<key>`）

`web/functions/api/shares/[[id]].ts` 已内置端到端加密分享接口（客户端本地使用 `AES-GCM 256-bit` 加密 + `gzip` 压缩，密钥仅留在 URL `#` 之后）。在 Cloudflare Pages 启用短链只需 1 步绑定：

1. 在 Cloudflare Dashboard 创建任意一个 **R2 Bucket**（推荐，如 `danmakucurve-shares`）或 **KV Namespace**。
2. 进入你的 Pages 项目 **Settings → Functions → Bindings → Add binding**：
   - 若用 R2：添加 Variable name 为 `SHARES_R2` 指向该 Bucket（建议在 R2 Lifecycle 里配置 30 天过期规则）；
   - 若用 KV：添加 Variable name 为 `SHARES_KV` 指向该 Namespace（接口会自动写入 `expirationTtl: 30 天`）。
3. 重新部署后即可在 Studio 点击「分享」一键生成短链；未绑定存储时界面会自动降级提示导出 `.dcurve.json` 快照文件。

### 方式 B：命令行一键部署（Cloudflare Workers Static Assets）

`web/wrangler.jsonc` 已预置静态资源配置，本地构建后直接发布：

```bash
cd web
npm install
npm run build
npx wrangler deploy
```

---

## 2. 部署默认在线后端（Modal 内存快照 / Hugging Face Spaces Docker）

### 方式 A：Modal 无服务器内存快照（推荐，空闲 0 费用 + 1~2 秒冷唤醒）

仓库根目录自带 `modal_app.py`，会在构建阶段固化 `BAAI/bge-small-zh-v1.5` 与 `intfloat/multilingual-e5-small` ONNX 权重，并将预热好的 `jieba` 与句向量实例拍成内存快照：

```bash
pip install modal
modal setup

# 默认：无服务器 CPU 内存快照（已足够跑句向量聚类与打分）
modal deploy modal_app.py

# 可选 1：按秒挂载无服务器显卡（解锁 CUDA 句向量加速 + Qwen2.5 开源大模型，闲置 0 费用）
MODAL_GPU=T4 modal deploy modal_app.py

# 可选 2：预置云端大模型 API Key（访客无需在网页里自填密钥）
modal secret create danmakucurve-llm DANMAKUCURVE_LLM_API_KEY=sk-... DANMAKUCURVE_LLM_API_BASE=https://api.deepseek.com/v1
MODAL_SECRET_NAME=danmakucurve-llm modal deploy modal_app.py

# 可选 3：开启 Modal 代理鉴权锁（仅持有 wk-... 与 ws-... 代理密钥者可调用）
MODAL_REQUIRE_PROXY_AUTH=1 modal deploy modal_app.py
```

部署完成后复制终端打印的 `https://<workspace>--danmakucurve-api-danmakuapiservice-serve.modal.run`，填入 Cloudflare Pages 环境变量 `VITE_API_BASE`（或在网页右上角连接弹窗中保存）即可。

### 方式 B：标准 Docker 容器（适配 Render / Railway / Fly.io / Cloud Run / Zeabur / Hugging Face Spaces）

仓库根目录自带 `Dockerfile`（默认监听 `7860` 端口并自动读取平台注入的 `PORT` 环境变量），除 Modal 外可直接部署到任意支持 Docker 的云平台或自有服务器：

```bash
docker build -t danmakucurve .
docker run -p 8000:8000 -e PORT=8000 -e DANMAKUCURVE_CORS_ORIGINS="https://danmakucurve-studio.pages.dev" danmakucurve
```

部署完成后，复制平台分配的公网 HTTPS 地址，打开 Studio 顶部连接按钮 →「后端服务」，粘贴地址即可直连（头部状态胶囊会自动识别并显示为 `Render` / `Railway` / `Cloud Run` / `Fly.io` / `HF Spaces` / `Zeabur` 或自定义域名）；若服务前置了鉴权网关，可在下方「后端访问密钥（可选）」填入对应 Bearer Token（仅存页面内存）。

---

## 3. 在 Google Colab 一键启动 GPU 后端（零账号 Tunnel）

在 Google Colab 新建笔记本，进入 **Runtime → Change runtime type → T4 GPU**，复制运行下面一个单元格即可启动支持 Qwen 大模型的 FastAPI 后端并获得公开 HTTPS 地址：

```python
# 1) 安装后端依赖、CUDA 句向量语义发现 (FastEmbed) 与 Qwen LLM 支持
!pip -q install "git+https://github.com/alexxhchen-nu/danmakucurve.git#egg=danmakucurve[api,discover,llm]" onnxruntime-gpu

# 2) 下载免注册的 Cloudflare Quick Tunnel 客户端
!wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared
!chmod +x /usr/local/bin/cloudflared

# 3) 后台启动 FastAPI 并打印公网 HTTPS 地址
import os, re, subprocess, time

os.environ["DANMAKUCURVE_CORS_ORIGINS"] = "*"
api_proc = subprocess.Popen(
    ["python", "-m", "uvicorn", "api:app", "--host", "0.0.0.0", "--port", "8000"],
    stdout=open("/tmp/dc_api.log", "w"),
    stderr=subprocess.STDOUT,
)
time.sleep(3)

tunnel_proc = subprocess.Popen(
    ["cloudflared", "tunnel", "--url", "http://127.0.0.1:8000", "--no-autoupdate"],
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT,
    text=True,
)

for line in tunnel_proc.stdout:
    m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", line)
    if m:
        print("\n✅ DanmakuCurve GPU 后端已就绪！复制下面地址粘贴到网页右上角「后端连接」：")
        print(m.group(0))
        break
```

---

## 4. 连接前端与后端

1. 打开你部署好的 Cloudflare 前端页面。
2. 点击右上角 **演示模式 · 连接后端 / 后端已连接** 按钮，粘贴刚才 Modal、Hugging Face 或 Colab 输出的 HTTPS 地址（或本机 `http://127.0.0.1:8000`）。
3. 点击 **测试连接**：看到绿色版本号、延迟与可用后端列表后点击 **保存并启用**。
4. 展开左侧栏底部的 **更多分析设置**，即可切换分类模板、分段秒数以及词表、语义向量或大模型打分方式；生成默认曲线后也可直接点击图表上方的 **按本视频弹幕自动细分**。

---

## 5. 本地开发双端联调

```bash
# 终端 1：启动 FastAPI 后端（默认 8000 端口）
python api.py --host 127.0.0.1 --port 8000 --reload

# 终端 2：启动 Vite 前端热更新（自动代理 /api -> 127.0.0.1:8000）
cd web && npm run dev
```

安全提示：公开部署后端时，建议通过环境变量收紧 CORS 白名单，例如：

```bash
export DANMAKUCURVE_CORS_ORIGINS="https://danmakucurve-studio.pages.dev"
```
