import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { ModelStatusState } from '../types';

interface ModelLoaderProps {
  modelState: ModelStatusState;
  onRetry: () => void;
  variant?: 'header' | 'banner';
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

export const ModelLoader: React.FC<ModelLoaderProps> = ({
  modelState,
  onRetry,
  variant = 'header',
}) => {
  const {
    status,
    progress,
    currentFile,
    loadedBytes,
    totalBytes,
    crossOriginIsolated,
    numThreads,
    errorMessage,
  } = modelState;

  const threadLabel = crossOriginIsolated
    ? `WASM 多线程 (${numThreads} 线程)`
    : 'WASM 单线程兼容';

  if (variant === 'header') {
    if (status === 'ready') {
      return (
        <div className="flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          <span>模型已就绪（本地离线运行）</span>
          <span className="hidden text-emerald-400/70 sm:inline">· {threadLabel}</span>
        </div>
      );
    }

    if (status === 'error') {
      return (
        <button
          type="button"
          onClick={onRetry}
          className="flex items-center gap-1.5 rounded-full border border-rose-500/35 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
          title={errorMessage}
        >
          <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
          <span>模型加载异常 · 点击重试</span>
        </button>
      );
    }

    return (
      <div className="flex items-center gap-2.5 rounded-full border border-sky-500/25 bg-sky-500/10 px-3 py-1 text-xs text-sky-200">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
        <span className="font-medium">
          {status === 'inferring'
            ? '正在进行本地深度推理...'
            : `正在初始化离线模型 ${progress}%`}
        </span>
        {status === 'loading' && currentFile && (
          <span className="hidden max-w-[160px] truncate text-sky-300/70 md:inline">
            ({currentFile})
          </span>
        )}
      </div>
    );
  }

  // Expanded banner view (shown when model is actively loading for the first time or errored)
  if (status === 'ready') {
    return null;
  }

  if (status === 'error') {
    return (
      <div className="mx-auto w-full max-w-2xl rounded-xl border border-rose-500/30 bg-rose-950/35 p-4 text-sm text-rose-200 shadow-lg backdrop-blur">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
            <div>
              <p className="font-semibold text-rose-100">本地离线深度模型加载失败</p>
              <p className="mt-1 text-xs leading-relaxed text-rose-200/85">
                {errorMessage || '未能读取本地 ONNX 模型文件。'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-100 transition hover:bg-rose-500/30"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重新加载
          </button>
        </div>
      </div>
    );
  }

  const sizeInfo =
    loadedBytes && totalBytes
      ? `${formatBytes(loadedBytes)} / ${formatBytes(totalBytes)}`
      : '';

  return (
    <div className="w-full border-b border-white/8 bg-[#10141f]/90 px-4 py-2.5 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <Cpu className="h-3.5 w-3.5 text-sky-400" />
          <span className="font-medium text-slate-200">
            Depth Anything V2 Small (INT8 / WASM)
          </span>
          <span className="text-slate-400">·</span>
          <span className="truncate text-slate-400">
            {currentFile || '正在准备本地推理引擎...'}
          </span>
          {sizeInfo && (
            <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
              ({sizeInfo})
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10 sm:w-48">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-200"
              style={{ width: `${Math.max(4, Math.min(100, progress))}%` }}
            />
          </div>
          <span className="w-9 text-right font-mono text-xs font-semibold text-sky-300">
            {progress}%
          </span>
          <span className="hidden items-center gap-1 text-[11px] text-slate-400 lg:inline-flex">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            零外部请求
          </span>
        </div>
      </div>
    </div>
  );
};
