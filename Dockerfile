# syntax=docker/dockerfile:1

# ==============================================================================
# Stage 1: Static Frontend & Offline AI Model Builder
# Runs natively on $BUILDPLATFORM (zero QEMU emulation overhead) because all
# generated web assets (.html, .js, .css, .wasm, .onnx) are architecture-agnostic.
# ==============================================================================
FROM --platform=$BUILDPLATFORM node:alpine AS builder

ARG HF_ENDPOINT=https://huggingface.co
ENV HF_ENDPOINT=${HF_ENDPOINT}

RUN apk add --no-cache curl

WORKDIR /app

# Install dependencies cleanly with npm lockfile cache
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# Copy public static skeleton & scripts first so model/WASM layers cache independently of src/ edits
COPY public ./public
COPY scripts ./scripts
RUN chmod +x scripts/download-model.sh scripts/copy-ort-wasm.mjs \
    && node scripts/copy-ort-wasm.mjs \
    && sh scripts/download-model.sh

# Copy application source & build static production bundle
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build

# ==============================================================================
# Stage 2: Ultra-Lightweight Multi-Platform Nginx Static Runner
# Supports all 8 architectures provided by official nginx:alpine:
# linux/amd64, linux/arm64, linux/arm/v7, linux/arm/v6,
# linux/386, linux/ppc64le, linux/s390x, linux/riscv64
# ==============================================================================
FROM nginx:alpine AS runner

COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
