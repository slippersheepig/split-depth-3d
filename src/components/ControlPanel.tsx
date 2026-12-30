import React from 'react';
import {
  Columns3,
  Download,
  FileArchive,
  Frame,
  RotateCcw,
  Sliders,
  SplitSquareHorizontal,
  Wand2,
} from 'lucide-react';
import {
  DEFAULT_SPLIT_DEPTH_PARAMS,
  type DepthMapData,
  type SplitDepthParams,
  type SplitMode,
} from '../types';

interface ControlPanelProps {
  params: SplitDepthParams;
  onUpdateParams: (patch: Partial<SplitDepthParams>) => void;
  onSmartOptimize: () => void;
  onResetParams: () => void;
  onExportPng: () => void;
  onExportZip: () => void;
  isExportingPng: boolean;
  isExportingZip: boolean;
  foregroundPercent: number;
  depthMap: DepthMapData | null;
  imageSize: { width: number; height: number } | null;
  disabled?: boolean;
}

interface SliderRowProps {
  label: string;
  valueText: string;
  badgeText?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  disabled?: boolean;
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  valueText,
  badgeText,
  min,
  max,
  step,
  value,
  disabled,
  onChange,
}) => (
  <div className={`space-y-1.5 ${disabled ? 'opacity-45' : ''}`}>
    <div className="flex items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-1.5">
        <span className="font-medium text-slate-200">{label}</span>
        {badgeText && (
          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-300">
            {badgeText}
          </span>
        )}
      </div>
      <span className="font-mono text-xs text-slate-300">{valueText}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      className="studio-slider"
    />
  </div>
);

const MODE_OPTIONS: Array<{
  id: SplitMode;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'bars',
    title: '经典双白线',
    subtitle: '可拖拽竖线',
    icon: SplitSquareHorizontal,
  },
  {
    id: 'frame',
    title: '画框破框',
    subtitle: '冲出相框',
    icon: Frame,
  },
  {
    id: 'triptych',
    title: '三图拼接',
    subtitle: '贴吧/朋友圈',
    icon: Columns3,
  },
];

export const ControlPanel: React.FC<ControlPanelProps> = ({
  params,
  onUpdateParams,
  onSmartOptimize,
  onResetParams,
  onExportPng,
  onExportZip,
  isExportingPng,
  isExportingZip,
  foregroundPercent,
  depthMap,
  imageSize,
  disabled = false,
}) => {
  return (
    <aside className="flex w-full shrink-0 flex-col border-t border-white/8 bg-[#10141f] lg:h-full lg:w-[350px] lg:border-t-0 lg:border-l xl:w-[372px]">
      <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
        {/* Section 1: 3D Mode Selection */}
        <div>
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
              立体破框模式
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {MODE_OPTIONS.map((item) => {
              const Icon = item.icon;
              const active = params.mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onUpdateParams({ mode: item.id })}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2.5 text-center transition disabled:opacity-45 ${
                    active
                      ? 'border-sky-400/60 bg-sky-500/15 text-sky-200 shadow-[0_0_20px_rgba(56,189,248,0.12)]'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/20 hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-sky-400' : 'text-slate-400'}`}
                  />
                  <span className="text-xs font-semibold">{item.title}</span>
                  <span className="text-[10px] text-slate-400">{item.subtitle}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* One-Click Smart Pop-out Button */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled || !depthMap}
            onClick={onSmartOptimize}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-sky-400/35 bg-gradient-to-r from-sky-500/20 via-cyan-500/20 to-indigo-500/20 px-4 py-2.5 text-xs font-semibold text-sky-200 shadow-sm transition hover:border-sky-400/60 hover:from-sky-500/30 hover:to-indigo-500/30 disabled:opacity-40"
          >
            <Wand2 className="h-4 w-4 text-sky-300" />
            一键智能破框（自动景深 + 避让对齐）
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={onResetParams}
            className="inline-flex items-center justify-center rounded-xl border border-white/10 bg-white/5 p-2.5 text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
            title="恢复默认参数"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>

        {/* Section 2: Real-time Parameter Sliders */}
        <div className="space-y-4 rounded-xl border border-white/8 bg-[#0b0e17]/75 p-4">
          <div className="flex items-center gap-1.5 border-b border-white/8 pb-2.5 text-xs font-semibold text-slate-300">
            <Sliders className="h-3.5 w-3.5 text-sky-400" />
            <span>景深与边缘微调</span>
          </div>

          <SliderRow
            label="突出深度切面"
            valueText={`${params.threshold} / 255`}
            badgeText={depthMap ? `前景 ${foregroundPercent.toFixed(1)}%` : undefined}
            min={0}
            max={255}
            step={1}
            value={params.threshold}
            disabled={disabled || !depthMap}
            onChange={(threshold) => onUpdateParams({ threshold })}
          />

          <SliderRow
            label="边缘羽化"
            valueText={`${params.feather.toFixed(1)} px`}
            min={0}
            max={10}
            step={0.5}
            value={params.feather}
            disabled={disabled || !depthMap}
            onChange={(feather) => onUpdateParams({ feather })}
          />

          <SliderRow
            label="背景微暗对比"
            valueText={`${params.bgDimming}%`}
            min={0}
            max={40}
            step={1}
            value={params.bgDimming}
            disabled={disabled || !depthMap}
            onChange={(bgDimming) => onUpdateParams({ bgDimming })}
          />
        </div>

        {/* Section 3: White Bar / Frame Geometry Sliders */}
        <div className="space-y-4 rounded-xl border border-white/8 bg-[#0b0e17]/75 p-4">
          <div className="flex items-center justify-between border-b border-white/8 pb-2.5 text-xs font-semibold text-slate-300">
            <span>
              {params.mode === 'frame'
                ? '白框与投影控制'
                : params.mode === 'triptych'
                  ? '拼接白缝与投影'
                  : '白线位置与投影'}
            </span>
            {params.mode !== 'bars' && (
              <span className="text-[11px] font-normal text-slate-400">
                {params.mode === 'triptych' ? '1:1:1 等宽锁定' : '四周 7% 内缩'}
              </span>
            )}
          </div>

          <SliderRow
            label={params.mode === 'frame' ? '相框边线粗细' : '白线粗细'}
            valueText={`${params.barWidth.toFixed(1)}%`}
            min={1}
            max={6}
            step={0.1}
            value={params.barWidth}
            disabled={disabled || !depthMap}
            onChange={(barWidth) => onUpdateParams({ barWidth })}
          />

          <SliderRow
            label="左线位置"
            valueText={`${params.leftBarPos.toFixed(1)}%`}
            min={5}
            max={95}
            step={0.1}
            value={params.leftBarPos}
            disabled={disabled || !depthMap || params.mode !== 'bars'}
            onChange={(leftBarPos) => onUpdateParams({ leftBarPos })}
          />

          <SliderRow
            label="右线位置"
            valueText={`${params.rightBarPos.toFixed(1)}%`}
            min={5}
            max={95}
            step={0.1}
            value={params.rightBarPos}
            disabled={disabled || !depthMap || params.mode !== 'bars'}
            onChange={(rightBarPos) => onUpdateParams({ rightBarPos })}
          />

          <SliderRow
            label="白线投影强度"
            valueText={`${params.shadowStrength}%`}
            min={0}
            max={100}
            step={1}
            value={params.shadowStrength}
            disabled={disabled || !depthMap}
            onChange={(shadowStrength) => onUpdateParams({ shadowStrength })}
          />

          {params.mode === 'bars' && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={disabled || !depthMap}
                onClick={() =>
                  onUpdateParams({
                    leftBarPos: DEFAULT_SPLIT_DEPTH_PARAMS.leftBarPos,
                    rightBarPos: DEFAULT_SPLIT_DEPTH_PARAMS.rightBarPos,
                  })
                }
                className="text-[11px] text-sky-400/85 transition hover:text-sky-300 disabled:opacity-40"
              >
                重置为黄金三分线 (33.3% / 66.6%)
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Export Dock */}
      <div className="space-y-2.5 border-t border-white/8 bg-[#0c1019] p-4">
        <button
          type="button"
          disabled={disabled || !depthMap || isExportingPng}
          onClick={onExportPng}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 disabled:opacity-40"
        >
          <Download className="h-4 w-4" />
          {isExportingPng ? '正在合成原图分辨率...' : '导出高清成品图 (PNG)'}
        </button>

        <button
          type="button"
          disabled={disabled || !depthMap || isExportingZip}
          onClick={onExportZip}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/6 px-4 py-2.5 text-xs font-medium text-slate-100 transition hover:border-sky-400/40 hover:bg-white/12 disabled:opacity-40"
        >
          <FileArchive className="h-4 w-4 text-amber-400" />
          {isExportingZip
            ? '正在切片打包 ZIP...'
            : '导出三图拼接包 (贴吧/朋友圈 ZIP)'}
        </button>

        {imageSize && (
          <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
            <span>
              原图分辨率: {imageSize.width} × {imageSize.height}
            </span>
            {depthMap && <span>推理耗时: {depthMap.inferenceMs} ms</span>}
          </div>
        )}
      </div>
    </aside>
  );
};
