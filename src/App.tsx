import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Layers, Sparkles } from 'lucide-react';
import {
  DEFAULT_SPLIT_DEPTH_PARAMS,
  type DeltaMaskData,
  type DepthMapData,
  type DepthWorkerRequest,
  type DepthWorkerResponse,
  type ModelStatusState,
  type SplitDepthParams,
} from './types';
import {
  computeForegroundPercentage,
  createInferenceBlob,
  runOneClickSmartPopout,
} from './utils/splitDepthEngine';
import { exportHighResPng, exportTriptychZip } from './utils/exportHelper';
import { generatePerspectiveDemoFile } from './utils/demoImageGenerator';
import { ModelLoader } from './components/ModelLoader';
import { UploadZone } from './components/UploadZone';
import { CanvasStage, PREVIEW_MAX_EDGE } from './components/CanvasStage';
import { ControlPanel } from './components/ControlPanel';

const DELTA_MASK_MAX_EDGE = 480;
const MAX_UNDO_STEPS = 20;

function createEmptyDeltaMask(aspectWidth: number, aspectHeight: number): DeltaMaskData {
  const scale = Math.min(1, DELTA_MASK_MAX_EDGE / Math.max(aspectWidth, aspectHeight));
  const w = Math.max(32, Math.round(aspectWidth * scale));
  const h = Math.max(32, Math.round(aspectHeight * scale));
  return {
    data: new Int8Array(w * h),
    width: w,
    height: h,
    version: 0,
  };
}

export const App: React.FC = () => {
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  const [modelState, setModelState] = useState<ModelStatusState>({
    status: 'loading',
    progress: 0,
    currentFile: '正在启动本地推理线程...',
    crossOriginIsolated:
      typeof window !== 'undefined' && window.crossOriginIsolated === true,
    numThreads: 1,
  });

  const [sourceImage, setSourceImage] = useState<HTMLImageElement | null>(null);
  const [depthMap, setDepthMap] = useState<DepthMapData | null>(null);
  const [isInferring, setIsInferring] = useState<boolean>(false);
  const [isGeneratingDemo, setIsGeneratingDemo] = useState<boolean>(false);

  const [params, setParams] = useState<SplitDepthParams>(DEFAULT_SPLIT_DEPTH_PARAMS);
  const [deltaMask, setDeltaMask] = useState<DeltaMaskData>(() =>
    createEmptyDeltaMask(1280, 853),
  );
  const [maskUndoStack, setMaskUndoStack] = useState<Int8Array[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [isGlobalDragOver, setIsGlobalDragOver] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // Spawn dedicated ES Module Web Worker for local Depth Anything V2 inference
  const initWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
    }

    const worker = new Worker(
      new URL('./workers/depth.worker.ts', import.meta.url),
      { type: 'module' },
    );
    workerRef.current = worker;

    setModelState((prev) => ({
      ...prev,
      status: 'loading',
      progress: 2,
      currentFile: '准备加载本地模型...',
      errorMessage: undefined,
    }));

    worker.onmessage = (event: MessageEvent<DepthWorkerResponse>) => {
      const msg = event.data;
      if (!msg) return;

      switch (msg.type) {
        case 'RUNTIME_INFO': {
          setModelState((prev) => ({
            ...prev,
            crossOriginIsolated: msg.crossOriginIsolated,
            numThreads: msg.numThreads,
          }));
          break;
        }
        case 'MODEL_PROGRESS': {
          setModelState((prev) => ({
            ...prev,
            status: prev.status === 'ready' ? 'ready' : 'loading',
            progress: Math.max(prev.progress, msg.progress),
            currentFile: msg.file,
            loadedBytes: msg.loaded ?? prev.loadedBytes,
            totalBytes: msg.total ?? prev.totalBytes,
          }));
          break;
        }
        case 'MODEL_READY': {
          setModelState((prev) => ({
            ...prev,
            status: 'ready',
            progress: 100,
            currentFile: 'onnx/model_quantized.onnx',
            crossOriginIsolated: msg.crossOriginIsolated,
            numThreads: msg.numThreads,
            errorMessage: undefined,
          }));
          break;
        }
        case 'DEPTH_RESULT': {
          if (msg.requestId !== requestIdRef.current) {
            return; // Ignore stale inference result if user quickly uploaded another photo
          }
          const data = new Uint8Array(msg.depthBuffer);
          const nextDepth: DepthMapData = {
            data,
            width: msg.width,
            height: msg.height,
            inferenceMs: msg.inferenceMs,
          };

          const smart = runOneClickSmartPopout(
            nextDepth,
            DEFAULT_SPLIT_DEPTH_PARAMS.barWidth,
          );

          setDepthMap(nextDepth);
          setIsInferring(false);
          setModelState((prev) => ({ ...prev, status: 'ready', progress: 100 }));

          setParams((prev) => ({
            ...prev,
            threshold: smart.threshold,
            leftBarPos: smart.leftBarPos,
            rightBarPos: smart.rightBarPos,
          }));

          if (smart.adjustedBars) {
            showToast('已自动对齐白线位置以确保最佳立体破框遮挡效果');
          }
          break;
        }
        case 'ERROR': {
          if (msg.requestId === undefined || msg.requestId === requestIdRef.current) {
            setIsInferring(false);
            setModelState((prev) => ({
              ...prev,
              status: 'error',
              errorMessage: msg.message,
            }));
          }
          break;
        }
      }
    };

    worker.onerror = (err) => {
      setIsInferring(false);
      setModelState((prev) => ({
        ...prev,
        status: 'error',
        errorMessage: err.message || 'Web Worker 初始化失败',
      }));
    };

    const initMsg: DepthWorkerRequest = { type: 'INIT_MODEL' };
    worker.postMessage(initMsg);
  }, [showToast]);

  useEffect(() => {
    initWorker();
    return () => {
      workerRef.current?.terminate();
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
    };
  }, [initWorker]);

  // Process newly uploaded/pasted image: single Worker inference, cached for 60fps UI edits
  const loadImageFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        showToast('请选择有效的图片文件 (PNG / JPG / WebP)');
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.decoding = 'async';

      try {
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('图片解码失败，请更换图片重试'));
          img.src = objectUrl;
        });
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        showToast(err instanceof Error ? err.message : '图片加载失败');
        return;
      }

      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
      activeObjectUrlRef.current = objectUrl;

      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;

      setSourceImage(img);
      setDepthMap(null);
      setDeltaMask(createEmptyDeltaMask(natW, natH));
      setMaskUndoStack([]);
      setIsInferring(true);

      try {
        const inferenceBlob = await createInferenceBlob(img, 644);
        const nextReqId = requestIdRef.current + 1;
        requestIdRef.current = nextReqId;

        if (!workerRef.current) {
          initWorker();
        }
        const inferMsg: DepthWorkerRequest = {
          type: 'INFER_DEPTH',
          requestId: nextReqId,
          imageBlob: inferenceBlob,
        };
        workerRef.current?.postMessage(inferMsg);
      } catch (err) {
        setIsInferring(false);
        showToast(err instanceof Error ? err.message : '推理预处理失败');
      }
    },
    [initWorker, showToast],
  );

  // Global Ctrl+V / Cmd+V clipboard image paste listener
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void loadImageFile(file);
            showToast('已从剪贴板导入图片');
            break;
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [loadImageFile, showToast]);

  const handleLoadDemo = useCallback(async () => {
    setIsGeneratingDemo(true);
    try {
      const demoFile = await generatePerspectiveDemoFile();
      await loadImageFile(demoFile);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '演示图生成失败');
    } finally {
      setIsGeneratingDemo(false);
    }
  }, [loadImageFile, showToast]);

  const handleUpdateParams = useCallback((patch: Partial<SplitDepthParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSmartOptimize = useCallback(() => {
    if (!depthMap) return;
    const smart = runOneClickSmartPopout(depthMap, params.barWidth, deltaMask);
    setParams((prev) => ({
      ...prev,
      threshold: smart.threshold,
      leftBarPos: smart.leftBarPos,
      rightBarPos: smart.rightBarPos,
    }));
    showToast(
      smart.adjustedBars
        ? `智能破框完成：深度切面 ${smart.threshold}，白线已自动偏移对齐主体`
        : `智能破框完成：深度切面 ${smart.threshold}（前景占比 ${smart.foregroundPercent}%）`,
    );
  }, [depthMap, params.barWidth, deltaMask, showToast]);

  const handleResetParams = useCallback(() => {
    if (depthMap) {
      const smart = runOneClickSmartPopout(
        depthMap,
        DEFAULT_SPLIT_DEPTH_PARAMS.barWidth,
        deltaMask,
      );
      setParams({
        ...DEFAULT_SPLIT_DEPTH_PARAMS,
        threshold: smart.threshold,
        leftBarPos: smart.leftBarPos,
        rightBarPos: smart.rightBarPos,
      });
    } else {
      setParams(DEFAULT_SPLIT_DEPTH_PARAMS);
    }
    showToast('已恢复默认参数');
  }, [depthMap, deltaMask, showToast]);

  // Delta Mask painting & undo management
  const handleMutateDeltaMask = useCallback(
    (mutator: (mask: DeltaMaskData) => void, commitHistory = false) => {
      setDeltaMask((prev) => {
        if (commitHistory) {
          const snapshot = new Int8Array(prev.data);
          setMaskUndoStack((stack) => [...stack.slice(-(MAX_UNDO_STEPS - 1)), snapshot]);
        }
        const next: DeltaMaskData = {
          data: new Int8Array(prev.data),
          width: prev.width,
          height: prev.height,
          version: prev.version + 1,
        };
        mutator(next);
        return next;
      });
    },
    [],
  );

  const handleUndoMask = useCallback(() => {
    setMaskUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previousData = stack[stack.length - 1];
      setDeltaMask((prev) => ({
        ...prev,
        data: new Int8Array(previousData),
        version: prev.version + 1,
      }));
      return stack.slice(0, -1);
    });
  }, []);

  const handleClearMask = useCallback(() => {
    setMaskUndoStack((stack) => [
      ...stack.slice(-(MAX_UNDO_STEPS - 1)),
      new Int8Array(deltaMask.data),
    ]);
    setDeltaMask((prev) => ({
      ...prev,
      data: new Int8Array(prev.width * prev.height),
      version: prev.version + 1,
    }));
    showToast('已清空所有画笔手动修补');
  }, [deltaMask.data, showToast]);

  const hasMaskEdits = useMemo(() => {
    for (let i = 0; i < deltaMask.data.length; i++) {
      if (deltaMask.data[i] !== 0) return true;
    }
    return false;
  }, [deltaMask]);

  const foregroundPercent = useMemo(() => {
    if (!depthMap) return 0;
    return computeForegroundPercentage(depthMap.data, params.threshold);
  }, [depthMap, params.threshold]);

  const handleExportPng = useCallback(async () => {
    if (!sourceImage || !depthMap) return;
    setIsExportingPng(true);
    try {
      await new Promise((r) => window.setTimeout(r, 20));
      await exportHighResPng(
        sourceImage,
        depthMap,
        params,
        deltaMask,
        PREVIEW_MAX_EDGE,
      );
      showToast('高清成品图 splitdepth-3d.png 导出成功');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出 PNG 失败');
    } finally {
      setIsExportingPng(false);
    }
  }, [sourceImage, depthMap, params, deltaMask, showToast]);

  const handleExportZip = useCallback(async () => {
    if (!sourceImage || !depthMap) return;
    setIsExportingZip(true);
    try {
      await new Promise((r) => window.setTimeout(r, 20));
      await exportTriptychZip(
        sourceImage,
        depthMap,
        params,
        deltaMask,
        PREVIEW_MAX_EDGE,
      );
      showToast('三图拼接压缩包导出成功（含 01_left / 02_center / 03_right）');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出 ZIP 失败');
    } finally {
      setIsExportingZip(false);
    }
  }, [sourceImage, depthMap, params, deltaMask, showToast]);

  const imageSize = useMemo(() => {
    if (!sourceImage) return null;
    return {
      width: sourceImage.naturalWidth || sourceImage.width,
      height: sourceImage.naturalHeight || sourceImage.height,
    };
  }, [sourceImage]);

  return (
    <div
      className="flex min-h-screen flex-col bg-[#090b10] text-slate-100 lg:h-screen lg:overflow-hidden"
      onDragOver={(e) => {
        if (sourceImage) {
          e.preventDefault();
          setIsGlobalDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsGlobalDragOver(false);
        }
      }}
      onDrop={(e) => {
        if (sourceImage) {
          e.preventDefault();
          setIsGlobalDragOver(false);
          const dropped = Array.from(e.dataTransfer.files).find((f) =>
            f.type.startsWith('image/'),
          );
          if (dropped) {
            void loadImageFile(dropped);
          }
        }
      }}
    >
      {/* Top Studio Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/8 bg-[#0d111a] px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-400 to-indigo-500 text-slate-950 shadow-md shadow-sky-500/20">
            <Layers className="h-4 w-4 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-white sm:text-base">
                SplitDepth 3D Studio
              </h1>
              <span className="hidden rounded border border-sky-400/25 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 sm:inline">
                离线本地 AI
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <ModelLoader
            modelState={modelState}
            onRetry={initWorker}
            variant="header"
          />

          {sourceImage && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/avif,image/bmp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void loadImageFile(file);
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                onClick={() => void handleLoadDemo()}
                disabled={isGeneratingDemo || isInferring}
                className="hidden items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 md:inline-flex"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                演示图
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                更换图片
              </button>
            </>
          )}
        </div>
      </header>

      {/* Model First-Load Progress Bar / Error Banner */}
      <ModelLoader
        modelState={modelState}
        onRetry={initWorker}
        variant="banner"
      />

      {/* Main Studio Workspace */}
      <main className="relative flex flex-1 flex-col overflow-hidden lg:flex-row">
        {!sourceImage ? (
          <div className="flex flex-1 items-center justify-center overflow-y-auto">
            <UploadZone
              onSelectFile={(file) => void loadImageFile(file)}
              onLoadDemo={() => void handleLoadDemo()}
              isGeneratingDemo={isGeneratingDemo}
            />
          </div>
        ) : (
          <>
            <div className="flex min-h-[420px] flex-1 flex-col overflow-hidden">
              <CanvasStage
                sourceImage={sourceImage}
                depthMap={depthMap}
                isInferring={isInferring}
                params={params}
                onUpdateParams={handleUpdateParams}
                deltaMask={deltaMask}
                onMutateDeltaMask={handleMutateDeltaMask}
                canUndoMask={maskUndoStack.length > 0}
                hasMaskEdits={hasMaskEdits}
                onUndoMask={handleUndoMask}
                onClearMask={handleClearMask}
              />
            </div>

            <ControlPanel
              params={params}
              onUpdateParams={handleUpdateParams}
              onSmartOptimize={handleSmartOptimize}
              onResetParams={handleResetParams}
              onExportPng={() => void handleExportPng()}
              onExportZip={() => void handleExportZip()}
              isExportingPng={isExportingPng}
              isExportingZip={isExportingZip}
              foregroundPercent={foregroundPercent}
              depthMap={depthMap}
              imageSize={imageSize}
              disabled={isInferring}
            />
          </>
        )}

        {/* Global Drag-Over Overlay when replacing an existing image */}
        {isGlobalDragOver && sourceImage && (
          <div
            onDragLeave={() => setIsGlobalDragOver(false)}
            className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm"
          >
            <div className="rounded-2xl border-2 border-dashed border-sky-400 bg-sky-500/15 px-10 py-8 text-center shadow-2xl">
              <ImagePlus className="mx-auto mb-2 h-10 w-10 text-sky-400" />
              <p className="text-base font-semibold text-white">
                松开鼠标切换为新图片
              </p>
            </div>
          </div>
        )}

        {/* Non-intrusive Studio Toast */}
        {toastMessage && (
          <div className="pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-slate-900/95 px-4 py-2 text-xs font-medium text-slate-100 shadow-2xl backdrop-blur">
            {toastMessage}
          </div>
        )}
      </main>
    </div>
  );
};

export default App;
