# SplitDepth 3D Studio

[![Docker Multi-Arch](https://github.com/slippersheepig/split-depth-3d/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/slippersheepig/split-depth-3d/actions/workflows/docker-publish.yml)
[![CI Verification](https://github.com/slippersheepig/split-depth-3d/actions/workflows/ci.yml/badge.svg)](https://github.com/slippersheepig/split-depth-3d/actions/workflows/ci.yml)

**全自动白线破框 3D 静态图生成器** —— 纯前端在浏览器本地运行 **Depth Anything V2 Small (INT8 / WASM)** 单目深度估计模型，将任意普通 2D 图片实时转换为具有强烈裸眼立体感的 **双白线 3D / 画框破框 3D / 三图拼接 3D** 图片。

服务端仅托管纯静态资源（**零后端 GPU/CPU 算力消耗**，容器运行内存仅约 **15 MB**），所有图像推理与合成 100% 在访客本地设备完成，图片永不上传服务器。

---

## 功能亮点

- **纯本地 AI 景深推理（零隐私泄露、零服务端算力）**
  - 在独立 Web Worker 中通过 WebAssembly (`wasm` + `q8`) 运行 `onnx-community/depth-anything-v2-small`，无需独立显卡，跨桌面与移动端浏览器 100% 兼容。
  - 自动检测 `crossOriginIsolated` 状态：HTTPS / 本地环境下自动开启多线程 SIMD WASM 加速；非隔离环境下无感降级为单线程运行。
- **100% 离线自托管**
  - 模型权重（`/models/`）与 ONNX Runtime WASM 运行时（`/ort/`）全部内置打包，浏览器运行时不依赖 Hugging Face 或任何外部第三方 CDN。
- **单次推理，60fps 实时交互工作台**
  - **三种立体破框模式**：`经典双白线`（支持画布直接拖拽白线）、`画框破框`（主体冲出相框边缘）、`三图拼接`（1:1:1 并排白缝卡片）。
  - **一键智能破框**：基于 256 级深度直方图自动定位 Top 15% 近景切面，并自动检测前景与白线的纵向遮挡率（未相交时自动偏移对齐主体）。
  - **精细边缘与画笔修补**：双线性深度插值 + 3×3 形态学闭运算消洞 + 原图亮度联合引导去白边 + 可调羽化；内置 `涂抹突出 (+)` / `擦除压后 (-)` 画笔与多步撤销。
  - **多视图透视对比**：支持 `3D 成品`、`原图对比`（支持按住 `Space` 键快速对比）与 `AI 深度热力图`（含实时切面等高线高亮）。
- **无损高清导出**
  - **高清成品图 (`PNG`)**：按原图真实分辨率重新合成并导出 `splitdepth-3d.png`。
  - **三图拼接切片包 (`ZIP`)**：一键精准裁切并打包 `01_left.png`、`02_center.png`、`03_right.png`，直接适配朋友圈、贴吧等三图并排排版。

---

## 快速部署（Docker）

官方镜像已通过 GitHub Actions 自动构建并发布至 GHCR，原生支持 **8 种 CPU 架构**：
`linux/amd64` · `linux/arm64` · `linux/arm/v7` · `linux/arm/v6` · `linux/386` · `linux/ppc64le` · `linux/s390x` · `linux/riscv64`

### 方式一：Docker 一行命令启动

```bash
docker run -d \
  --name split-depth-3d \
  -p 8080:80 \
  --memory=128m \
  --restart=unless-stopped \
  ghcr.io/slippersheepig/split-depth-3d:latest
```

### 方式二：Docker Compose 部署

新建 `docker-compose.yml`：

```yaml
services:
  split-depth-3d:
    image: ghcr.io/slippersheepig/split-depth-3d:latest
    container_name: split-depth-3d
    ports:
      - "8080:80"
    mem_limit: 128m
    restart: unless-stopped
```

启动服务：

```bash
docker compose up -d
```

启动后访问 `http://<服务器IP>:8080`。

> **HTTPS 与多线程加速提示**：浏览器仅在安全上下文（`https://` 或 `localhost`）且响应头包含 `Cross-Origin-Opener-Policy: same-origin` 与 `Cross-Origin-Embedder-Policy: require-corp` 时开放 `SharedArrayBuffer` 多线程 WASM。容器内 Nginx 已默认配好上述响应头，外层接入 Caddy / Nginx 反向代理开启 HTTPS 后即可自动激活多线程推理（未开启 HTTPS 时亦会自动降级为单线程正常工作）。

---

## 本地开发与源码构建

### 环境要求

- Node.js `>= 20.19.0`
- `curl` 或 `wget`（用于拉取离线 ONNX 模型文件）

### 本地运行

```bash
# 1. 克隆仓库
git clone https://github.com/slippersheepig/split-depth-3d.git
cd split-depth-3d

# 2. 安装依赖（构建前会自动将 onnxruntime-web WASM 拷贝至 public/ort/）
npm install

# 3. 下载离线模型文件至 public/models/
sh scripts/download-model.sh

# 4. 启动本地开发服务器
npm run dev
```

### 从源码构建镜像

```bash
# 生产静态打包验证（输出至 dist/）
npm run build

# 本地构建 Docker 镜像
docker build -t split-depth-3d:local .
```

---

## 技术栈与目录结构

- **前端框架**：React 18 + TypeScript + Vite + Tailwind CSS
- **端侧推理**：`@huggingface/transformers` + ONNX Runtime Web (`wasm` + `INT8`)
- **深度模型**：[Depth Anything V2 Small](https://huggingface.co/onnx-community/depth-anything-v2-small)
- **容器托管**：Multi-stage Docker (`node:alpine` -> `nginx:alpine`)

```text
split-depth-3d/
├── Dockerfile                  # 多阶段跨平台构建配置
├── docker-compose.yml          # 容器编排示例（128MB 内存限制）
├── nginx.conf                  # WASM/ONNX MIME、COOP/COEP 隔离头、Gzip 与强缓存配置
├── scripts/
│   ├── copy-ort-wasm.mjs       # 拷贝本地 ONNX Runtime WASM 运行时至 public/ort/
│   └── download-model.sh       # 下载离线 Depth Anything V2 Small (q8) 模型文件
└── src/
    ├── workers/
    │   └── depth.worker.ts     # 独立离线深度推理 Web Worker
    ├── utils/
    │   ├── splitDepthEngine.ts # 自动分位阈值、形态学+亮度引导边缘优化、智能对齐与三层合成
    │   ├── exportHelper.ts     # 原图分辨率 PNG 导出 & 三图拼接 ZIP 切片打包
    │   └── demoImageGenerator.ts # 内置程序化强透视 3D 演示图生成器
    └── components/
        ├── UploadZone.tsx      # 拖拽 / 点击 / Ctrl+V 粘贴上传与演示入口
        ├── CanvasStage.tsx     # 60fps 实时画布、白线拖拽、画笔修补与多视图切换
        ├── ControlPanel.tsx    # 立体模式与景深/白线/阴影参数微调面板
        └── ModelLoader.tsx     # 离线模型加载进度与线程模式状态提示
```
