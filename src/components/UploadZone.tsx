import React, { useRef, useState } from 'react';
import {
  ClipboardPaste,
  ImagePlus,
  Layers,
  Shield,
  Sparkles,
  Upload,
} from 'lucide-react';

interface UploadZoneProps {
  onSelectFile: (file: File) => void;
  onLoadDemo: () => void;
  isGeneratingDemo?: boolean;
}

export const UploadZone: React.FC<UploadZoneProps> = ({
  onSelectFile,
  onLoadDemo,
  isGeneratingDemo = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (files: FileList | null | undefined) => {
    if (!files || files.length === 0) return;
    const imageFile = Array.from(files).find((f) => f.type.startsWith('image/'));
    if (imageFile) {
      onSelectFile(imageFile);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  return (
    <div className="flex h-full w-full flex-col items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-2xl">
        {/* Main Dropzone Card */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={`group relative cursor-pointer overflow-hidden rounded-2xl border-2 border-dashed p-8 text-center transition-all duration-200 sm:p-12 ${
            isDragging
              ? 'border-sky-400 bg-sky-500/10 shadow-[0_0_40px_rgba(56,189,248,0.18)]'
              : 'border-white/15 bg-[#111521]/85 hover:border-sky-400/60 hover:bg-[#141928]'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/avif,image/bmp,image/gif"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-sky-400/25 bg-gradient-to-br from-sky-500/20 to-indigo-500/15 shadow-inner transition-transform duration-200 group-hover:scale-105">
            <ImagePlus className="h-8 w-8 text-sky-400" />
          </div>

          <h2 className="text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl">
            拖入任意 2D 图片，一键生成裸眼破框 3D
          </h2>
          <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-slate-400">
            点击选择本地图片、拖拽文件到此处，或直接按{' '}
            <kbd className="rounded border border-white/15 bg-white/8 px-1.5 py-0.5 font-mono text-xs text-slate-200">
              Ctrl + V
            </kbd>{' '}
            粘贴剪贴板截图
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition group-hover:bg-sky-400">
              <Upload className="h-4 w-4" />
              选择本地图片
            </span>

            <button
              type="button"
              disabled={isGeneratingDemo}
              onClick={(e) => {
                e.stopPropagation();
                onLoadDemo();
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/6 px-5 py-2.5 text-sm font-medium text-slate-100 transition hover:border-sky-400/45 hover:bg-white/12 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4 text-amber-400" />
              {isGeneratingDemo ? '正在生成演示图...' : '加载强透视演示图'}
            </button>
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5 text-emerald-400" />
              浏览器本地推理 · 图片永不上传服务器
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              双白线 / 画框破框 / 贴吧朋友圈三图拼接
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ClipboardPaste className="h-3.5 w-3.5 text-indigo-400" />
              支持 PNG · JPG · WebP
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
