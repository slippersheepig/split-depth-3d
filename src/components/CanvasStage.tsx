import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eraser,
  Eye,
  Flame,
  Image as ImageIcon,
  Loader2,
  MousePointer,
  Paintbrush,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  BrushTool,
  DeltaMaskData,
  DepthMapData,
  SplitDepthParams,
  ViewMode,
} from '../types';
import {
  buildForegroundLayer,
  compositeSplitDepthScene,
  paintDeltaMaskStroke,
  renderDepthHeatmap,
  type ForegroundLayerResult,
} from '../utils/splitDepthEngine';

export const PREVIEW_MAX_EDGE = 1100;

interface CanvasStageProps {
  sourceImage: HTMLImageElement;
  depthMap: DepthMapData | null;
  isInferring: boolean;
  params: SplitDepthParams;
  onUpdateParams: (patch: Partial<SplitDepthParams>) => void;
  deltaMask: DeltaMaskData;
  onMutateDeltaMask: (
    mutator: (mask: DeltaMaskData) => void,
    commitHistory?: boolean,
  ) => void;
  canUndoMask: boolean;
  hasMaskEdits: boolean;
  onUndoMask: () => void;
  onClearMask: () => void;
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  sourceImage,
  depthMap,
  isInferring,
  params,
  onUpdateParams,
  deltaMask,
  onMutateDeltaMask,
  canUndoMask,
  hasMaskEdits,
  onUndoMask,
  onClearMask,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>('result');
  const [isHoldingCompare, setIsHoldingCompare] = useState(false);
  const [brushTool, setBrushTool] = useState<BrushTool>('move');
  const [brushSize, setBrushSize] = useState<number>(32);

  const [hoveredBar, setHoveredBar] = useState<'left' | 'right' | null>(null);
  const [draggingBar, setDraggingBar] = useState<'left' | 'right' | null>(null);
  const [cursorPos, setCursorPos] = useState<{
    x: number;
    y: number;
    displayR: number;
    visible: boolean;
  }>({ x: 0, y: 0, displayR: 16, visible: false });

  const isPaintingRef = useRef(false);
  const lastPaintNormRef = useRef<{ x: number; y: number } | null>(null);

  // Compute responsive preview canvas dimensions capped at PREVIEW_MAX_EDGE for locked 60fps
  const previewDims = useMemo(() => {
    const natW = sourceImage.naturalWidth || sourceImage.width || 1280;
    const natH = sourceImage.naturalHeight || sourceImage.height || 720;
    const scale = Math.min(1, PREVIEW_MAX_EDGE / Math.max(natW, natH));
    return {
      width: Math.max(16, Math.round(natW * scale)),
      height: Math.max(16, Math.round(natH * scale)),
      naturalWidth: natW,
      naturalHeight: natH,
    };
  }, [sourceImage]);

  // Cache the refined foreground layer so dragging bars / changing shadow / dimming / mode
  // composites purely on GPU 2D Canvas (< 0.5ms/frame) without recalculating pixel masks!
  const foregroundLayer = useMemo<ForegroundLayerResult | null>(() => {
    if (!depthMap) return null;
    return buildForegroundLayer(
      sourceImage,
      previewDims.width,
      previewDims.height,
      depthMap,
      params.threshold,
      params.feather,
      deltaMask,
      PREVIEW_MAX_EDGE,
    );
  }, [
    sourceImage,
    depthMap,
    previewDims.width,
    previewDims.height,
    params.threshold,
    params.feather,
    deltaMask,
  ]);

  // Spacebar press-and-hold shortcut for instant before/after comparison
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !e.repeat &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        setIsHoldingCompare(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsHoldingCompare(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const effectiveView: ViewMode = isHoldingCompare ? 'compare' : viewMode;

  // Main 60fps canvas render effect
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = previewDims;

    if (!depthMap || !foregroundLayer || effectiveView === 'compare') {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(sourceImage, 0, 0, width, height);
      return;
    }

    if (effectiveView === 'depth') {
      renderDepthHeatmap(ctx, depthMap, params.threshold, width, height);
      return;
    }

    compositeSplitDepthScene(
      ctx,
      sourceImage,
      foregroundLayer.canvas,
      params,
      width,
      height,
    );
  }, [
    sourceImage,
    depthMap,
    foregroundLayer,
    params,
    previewDims,
    effectiveView,
  ]);

  // Coordinate helper: client pointer -> normalized [0..1] + display offset
  const getPointerMetrics = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    const normX = Math.max(0, Math.min(1, localX / rect.width));
    const normY = Math.max(0, Math.min(1, localY / rect.height));
    return {
      rect,
      localX,
      localY,
      normX,
      normY,
    };
  }, []);

  // Hit-test white bars in `bars` mode
  const hitTestBar = useCallback(
    (normX: number, rectWidth: number): 'left' | 'right' | null => {
      if (params.mode !== 'bars' || brushTool !== 'move' || effectiveView !== 'result') {
        return null;
      }
      const barHalfNorm = Math.max(0.012, params.barWidth / 200);
      const minPixelHitNorm = 14 / Math.max(1, rectWidth);
      const hitRadius = Math.max(barHalfNorm, minPixelHitNorm);

      const dLeft = Math.abs(normX - params.leftBarPos / 100);
      const dRight = Math.abs(normX - params.rightBarPos / 100);

      if (dLeft <= hitRadius && dLeft <= dRight) return 'left';
      if (dRight <= hitRadius) return 'right';
      return null;
    },
    [
      params.mode,
      params.barWidth,
      params.leftBarPos,
      params.rightBarPos,
      brushTool,
      effectiveView,
    ],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!depthMap || isInferring) return;
    const m = getPointerMetrics(e);
    if (!m) return;

    if (brushTool === 'move') {
      const targetBar = hitTestBar(m.normX, m.rect.width);
      if (targetBar) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDraggingBar(targetBar);
      }
      return;
    }

    // Brush touch-up stroke start (+1 foreground or -1 background)
    e.currentTarget.setPointerCapture(e.pointerId);
    isPaintingRef.current = true;
    lastPaintNormRef.current = { x: m.normX, y: m.normY };

    const normRadius = brushSize / previewDims.width;
    const paintVal: 1 | -1 = brushTool === 'foreground' ? 1 : -1;

    onMutateDeltaMask((mask) => {
      paintDeltaMaskStroke(
        mask,
        m.normX,
        m.normY,
        m.normX,
        m.normY,
        normRadius,
        paintVal,
      );
    }, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const m = getPointerMetrics(e);
    if (!m) return;

    if (brushTool !== 'move') {
      const scaleDisplay = m.rect.width / previewDims.width;
      setCursorPos({
        x: m.localX,
        y: m.localY,
        displayR: Math.max(4, brushSize * scaleDisplay),
        visible: true,
      });
    }

    if (draggingBar) {
      const pct = Number(Math.max(5, Math.min(95, m.normX * 100)).toFixed(1));
      if (draggingBar === 'left') {
        onUpdateParams({ leftBarPos: pct });
      } else {
        onUpdateParams({ rightBarPos: pct });
      }
      return;
    }

    if (isPaintingRef.current && brushTool !== 'move' && depthMap) {
      const prev = lastPaintNormRef.current ?? { x: m.normX, y: m.normY };
      lastPaintNormRef.current = { x: m.normX, y: m.normY };
      const normRadius = brushSize / previewDims.width;
      const paintVal: 1 | -1 = brushTool === 'foreground' ? 1 : -1;

      onMutateDeltaMask((mask) => {
        paintDeltaMaskStroke(
          mask,
          prev.x,
          prev.y,
          m.normX,
          m.normY,
          normRadius,
          paintVal,
        );
      }, false);
      return;
    }

    if (brushTool === 'move') {
      setHoveredBar(hitTestBar(m.normX, m.rect.width));
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDraggingBar(null);
    isPaintingRef.current = false;
    lastPaintNormRef.current = null;
  };

  const canvasCursorClass = useMemo(() => {
    if (brushTool !== 'move') return 'cursor-none';
    if (draggingBar || hoveredBar) return 'cursor-ew-resize';
    return 'cursor-default';
  }, [brushTool, draggingBar, hoveredBar]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      {/* Top Interactive Canvas Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#0e121c]/95 px-3 py-2 sm:px-4">
        {/* View Mode Switcher */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-white/10 bg-[#090c13] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('result')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                effectiveView === 'result'
                  ? 'bg-sky-500 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              3D 成品
            </button>

            <button
              type="button"
              onClick={() =>
                setViewMode((v) => (v === 'compare' ? 'result' : 'compare'))
              }
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                viewMode === 'compare' && !isHoldingCompare
                  ? 'bg-sky-500 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5" />
              原图对比
            </button>

            <button
              type="button"
              disabled={!depthMap}
              onClick={() => setViewMode('depth')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                effectiveView === 'depth'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              AI 深度热力图
            </button>
          </div>

          {/* Press-and-hold quick compare button */}
          <button
            type="button"
            onPointerDown={() => setIsHoldingCompare(true)}
            onPointerUp={() => setIsHoldingCompare(false)}
            onPointerLeave={() => setIsHoldingCompare(false)}
            onPointerCancel={() => setIsHoldingCompare(false)}
            className={` select-none rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              isHoldingCompare
                ? 'border-sky-400 bg-sky-500/25 text-sky-200'
                : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
            title="按住鼠标或按住空格键对比原图"
          >
            按住对比 (Space)
          </button>
        </div>

        {/* Manual Brush Touch-up Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/10 bg-[#090c13] p-0.5">
            <button
              type="button"
              onClick={() => setBrushTool('move')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                brushTool === 'move'
                  ? 'bg-white/15 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="直接拖拽画布白线调整位置"
            >
              <MousePointer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">拖拽白线</span>
            </button>

            <button
              type="button"
              disabled={!depthMap}
              onClick={() => {
                setViewMode('result');
                setBrushTool('foreground');
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                brushTool === 'foreground'
                  ? 'bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="强制将涂抹区域置于白线前方（破框突出）"
            >
              <Paintbrush className="h-3.5 w-3.5" />
              涂抹突出 (+)
            </button>

            <button
              type="button"
              disabled={!depthMap}
              onClick={() => {
                setViewMode('result');
                setBrushTool('background');
              }}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                brushTool === 'background'
                  ? 'bg-rose-500/25 text-rose-300 ring-1 ring-rose-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="强制将涂抹区域压在白线后方"
            >
              <Eraser className="h-3.5 w-3.5" />
              擦除压后 (-)
            </button>
          </div>

          {brushTool !== 'move' && (
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
              <span className="text-[11px] text-slate-400">笔刷</span>
              <input
                type="range"
                min={8}
                max={110}
                step={2}
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
                className="studio-slider w-20"
              />
              <span className="w-8 font-mono text-[11px] text-slate-300">
                {brushSize}px
              </span>
            </div>
          )}

          <button
            type="button"
            disabled={!canUndoMask}
            onClick={onUndoMask}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-xs text-slate-300 transition hover:bg-white/10 disabled:opacity-35"
            title="撤销上一步画笔修补"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={!hasMaskEdits}
            onClick={onClearMask}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 transition hover:border-rose-500/35 hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-35"
            title="清空所有手动修补遮罩"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden md:inline">清空修补</span>
          </button>
        </div>
      </div>

      {/* Center Studio Viewport */}
      <div className="studio-checkerboard relative flex flex-1 items-center justify-center overflow-auto p-3 sm:p-6">
        <div className="relative inline-flex max-h-full max-w-full items-center justify-center rounded-lg shadow-[0_24px_70px_rgba(0,0,0,0.75)] ring-1 ring-white/12">
          <canvas
            ref={canvasRef}
            width={previewDims.width}
            height={previewDims.height}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUpOrCancel}
            onPointerCancel={handlePointerUpOrCancel}
            onPointerLeave={() => {
              setHoveredBar(null);
              setCursorPos((prev) => ({ ...prev, visible: false }));
            }}
            className={`block max-h-[calc(100vh-190px)] max-w-full touch-none rounded-lg object-contain select-none ${canvasCursorClass}`}
          />

          {/* Live Brush Cursor Ring */}
          {brushTool !== 'move' && cursorPos.visible && !isInferring && (
            <div
              className={`pointer-events-none absolute rounded-full border-2 shadow-[0_0_0_1px_rgba(0,0,0,0.65)] ${
                brushTool === 'foreground'
                  ? 'border-emerald-400 bg-emerald-400/15'
                  : 'border-rose-400 bg-rose-400/15'
              }`}
              style={{
                width: `${cursorPos.displayR * 2}px`,
                height: `${cursorPos.displayR * 2}px`,
                left: `${cursorPos.x - cursorPos.displayR}px`,
                top: `${cursorPos.y - cursorPos.displayR}px`,
              }}
            />
          )}

          {/* Active Bar Drag / Hover Pill Indicator */}
          {params.mode === 'bars' &&
            brushTool === 'move' &&
            effectiveView === 'result' &&
            (draggingBar || hoveredBar) && (
              <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full border border-sky-400/40 bg-slate-950/85 px-3 py-1 font-mono text-xs font-medium text-sky-300 shadow-lg backdrop-blur">
                {(draggingBar ?? hoveredBar) === 'left'
                  ? `左白线位置: ${params.leftBarPos.toFixed(1)}%`
                  : `右白线位置: ${params.rightBarPos.toFixed(1)}%`}
              </div>
            )}

          {/* View Mode Floating Badge */}
          {effectiveView !== 'result' && !isInferring && (
            <div className="pointer-events-none absolute bottom-3 left-3 rounded-full border border-white/15 bg-slate-950/80 px-3 py-1 text-xs font-medium text-slate-200 backdrop-blur">
              {effectiveView === 'compare'
                ? '原始 2D 图片预览'
                : 'AI 深度热力图 · 青色亮线 = 当前切面阈值'}
            </div>
          )}

          {/* AI Inference Loading Overlay */}
          {isInferring && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-lg bg-slate-950/70 backdrop-blur-sm">
              <div className="flex items-center gap-2.5 rounded-2xl border border-sky-400/30 bg-slate-900/90 px-5 py-3.5 shadow-2xl">
                <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
                <div>
                  <p className="text-sm font-semibold text-slate-100">
                    正在提取单目 3D 景深图...
                  </p>
                  <p className="text-xs text-slate-400">
                    单图仅需推理一次，完成后支持 60fps 实时调节
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
