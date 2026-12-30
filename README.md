# SplitDepth 3D Studio

**全自动白线破框 3D 静态图生成器** —— 纯前端在**访客浏览器本地**运行 `Depth Anything V2 Small (INT8 / WASM)` 单目深度估计模型，服务端零 AI 算力消耗（仅托管静态资源），支持将任意 2D 图片实时转换为强烈裸眼立体感的 **双白线 3D / 画框破框 3D / 三图拼接 3D** 作品。

---

## 核心特性

- **100% 访客本地算力推理（零服务器算力负担）**：基于 `@huggingface/transformers` 在访客浏览器的独立 Web Worker 中通过本地 CPU 的多线程 SIMD WebAssembly 运行 `onnx-community/depth-anything-v2-small`（`wasm` + `q8`），无需显卡驱动支持即可在所有桌面与移动端浏览器稳定运行。
- **多线程自适应**：自动检测 `self.crossOriginIsolated`，隔离环境下启用多线程 WASM 加速；非 HTTPS 环境自动无感降级为单线程，绝不崩溃。
- **100% 静态自托管**：所有 ONNX 模型权重（`/models/`）与 ONNX Runtime WASM 运行时（`/ort/`）均打包在镜像内，运行时零外部第三方 CDN 请求。
- **单次推理，60fps 实时交互**：
  - **自动景深切面**：基于 256 级深度直方图提取 Top 15% 近景切面，内置异常面积占比平滑回调兜底。
  - **边缘贴合去白边**：双线性插值 + 3×3 形态学闭运算消洞 + 原图局部亮度联合引导边缘柔化 + 可调羽化半径。
  - **智能破框避让对齐**：自动检测前景与白线纵向相交率（`< 5%` 时自动向主体内侧偏移 `15%` 主体宽度），支持画布直接拖拽白线或使用 **涂抹突出 (+) / 擦除压后 (-)** 画笔微调。
  - **三种立体模式 & 双导出**：支持导出原图分辨率 `splitdepth-3d.png`，或一键裁切打包 `01_left.png` / `02_center.png` / `03_right.png` 三图拼接 ZIP 包。

---

## 本地开发指南

```bash
# 1. 安装依赖（predev / prebuild 会自动拷贝 ONNX Runtime WASM 文件到 public/ort/）
npm install

# 2. 下载 Depth Anything V2 Small (q8) 模型到 public/models/
sh scripts/download-model.sh

# 3. 启动本地开发服务器
npm run dev

# 4. 生产环境类型检查与打包构建
npm run build
```

---

## VPS 部署指南

容器采用多阶段构建（Stage 1 `node:alpine` 编译打包 + Stage 2 `nginx:alpine` 纯静态托管），VPS 运行内存占用仅 **~15MB**（`128m` 内存限制即可轻松承载高并发访问）。

### 方式一：直接拉取 GitHub Actions 自动构建的镜像（推荐）

代码推送到你的 GitHub 仓库后，GitHub Actions 会自动构建多架构镜像并发布至 GHCR，在 VPS 上直接运行即可：

```bash
docker run -d \
  --name split-depth-3d \
  -p 8080:80 \
  --memory=128m \
  --restart=unless-stopped \
  ghcr.io/<你的GitHub用户名>/<仓库名>:latest
```

### 方式二：使用 Docker Compose 或本地源码构建

```bash
# Docker Compose 一键构建并后台启动
docker compose up -d --build

# 或使用 Docker CLI 构建
docker build -t split-depth-3d:latest .
docker run -d --name split-depth-3d -p 8080:80 --memory=128m --restart=unless-stopped split-depth-3d:latest
```

启动后访问 `http://<VPS_IP>:8080`（生产环境建议配合反向代理开启 HTTPS，以激活浏览器 `SharedArrayBuffer` 多线程 WASM 加速）。

---

## GitHub Actions 多架构构建与依赖自动更新

### 1. 8 架构多平台镜像自动构建 (`.github/workflows/docker-publish.yml`)

Stage 1 使用 `FROM --platform=$BUILDPLATFORM node:alpine` 原生构建架构无关的前端静态产物，Stage 2 基于 `nginx:alpine` 自动打包推送 **全部 8 种 CPU 架构**：

- `linux/amd64`、`linux/arm64`、`linux/arm/v7`、`linux/arm/v6`、`linux/386`、`linux/ppc64le`、`linux/s390x`、`linux/riscv64`

**触发与推送机制**：
- 仅在 `main`/`master` 分支代码更新（含依赖更新合并）、推送 `v*.*.*` 版本标签或手动触发时构建，不做无意义的空转定时重构建。
- 默认使用内置 `GITHUB_TOKEN` 自动推送至 `ghcr.io/<用户名>/<仓库名>`；若在仓库 Secrets 中配置了 `DOCKERHUB_USERNAME` 与 `DOCKERHUB_TOKEN`，将自动同步推送至 Docker Hub。

### 2. 定期自动更新依赖包与漏洞防御

- **定时依赖检测与安全更新工作流 (`.github/workflows/auto-update-deps.yml`)**：
  - 每周一自动检测 npm 依赖更新并执行 `npm audit fix`（亦支持手动触发）。
  - 仅在检测到依赖变更且通过 `copy-ort-wasm`、`tsc --noEmit` 类型检查与 `vite build` 生产构建验证后，才自动创建更新 PR（建议在仓库 `Settings -> Actions -> General` 中勾选 *Allow GitHub Actions to create and approve pull requests*；若未勾选则自动回退为向默认分支提交已验证更新并触发新镜像构建）。
- **原生 Dependabot 漏洞监控 (`.github/dependabot.yml`)** 与 **CI 门禁 (`.github/workflows/ci.yml`)**：
  - 持续监控 `npm`、`docker`、`github-actions` 依赖更新与 GitHub Advisory 安全告警，并在每次 PR/Push 时执行构建校验与 `npm audit --audit-level=high` 审计。
