# DanmakuCurve Studio 部署指南（Cloudflare 静态前端 + Colab GPU 后端）

DanmakuCurve Studio 采用彻底的前后端分离架构：
- **前端**（`web/`）：纯静态站点，免费部署在 Cloudflare Pages 或 Cloudflare Workers Static Assets。
- **后端**（`api.py`）：标准 FastAPI 服务，可运行在本机、任意云服务器，或免费 Google Colab GPU 实例中并通过 Cloudflare Quick Tunnel 暴露临时 HTTPS 地址。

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

### 方式 B：命令行一键部署（Cloudflare Workers Static Assets）

`web/wrangler.jsonc` 已预置静态资源配置，本地构建后直接发布：

```bash
cd web
npm install
npm run build
npx wrangler deploy
```

---

## 2. 在 Google Colab 一键启动 GPU 后端（零账号 Tunnel）

在 Google Colab 新建笔记本，进入 **Runtime → Change runtime type → T4 GPU**，复制运行下面一个单元格即可启动支持 Qwen 大模型的 FastAPI 后端并获得公开 HTTPS 地址：

```python
# 1) 安装后端依赖与 Qwen LLM 支持（从 GitHub main 拉取最新 api.py）
!pip -q install git+https://github.com/alexxhchen-nu/danmakucurve.git
!pip -q install "fastapi>=0.110" "uvicorn[standard]>=0.29" "python-multipart>=0.0.9" torch transformers accelerate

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

## 3. 连接前端与后端

1. 打开你部署好的 Cloudflare 前端页面。
2. 点击右上角 **未连接后端 / 后端已连接** 按钮，粘贴刚才 Colab 输出的 `https://xxxx.trycloudflare.com`（或本机 `http://127.0.0.1:8000`）。
3. 点击 **测试连接**：看到绿色版本号、延迟与 **GPU 可用** 提示后点击 **保存并应用**。
4. 切到右上角 **研究者模式**，即可在「标注引擎」中选择 **HuggingFace Qwen** 直接调用 Colab GPU 跑软概率情绪曲线。

---

## 4. 本地开发双端联调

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
