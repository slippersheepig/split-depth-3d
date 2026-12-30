import JSZip from 'jszip';
import type { DeltaMaskData, DepthMapData, SplitDepthParams } from '../types';
import { buildForegroundLayer, compositeSplitDepthScene } from './splitDepthEngine';

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('PNG 编码失败'));
      }
    }, 'image/png');
  });
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Renders the SplitDepth 3D composite at the original image's full native resolution.
 */
export function renderHighResCompositeCanvas(
  sourceImage: HTMLImageElement,
  depthMap: DepthMapData,
  params: SplitDepthParams,
  deltaMask?: DeltaMaskData | null,
  previewReferenceEdge = 1100,
): HTMLCanvasElement {
  const fullW = sourceImage.naturalWidth || sourceImage.width;
  const fullH = sourceImage.naturalHeight || sourceImage.height;

  const fgLayer = buildForegroundLayer(
    sourceImage,
    fullW,
    fullH,
    depthMap,
    params.threshold,
    params.feather,
    deltaMask,
    previewReferenceEdge,
  );

  const outCanvas = document.createElement('canvas');
  outCanvas.width = fullW;
  outCanvas.height = fullH;

  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法初始化高清导出 Canvas');
  }

  compositeSplitDepthScene(
    ctx,
    sourceImage,
    fgLayer.canvas,
    params,
    fullW,
    fullH,
  );

  return outCanvas;
}

/**
 * Section 4.5: Re-composites at original native resolution and downloads `splitdepth-3d.png`.
 */
export async function exportHighResPng(
  sourceImage: HTMLImageElement,
  depthMap: DepthMapData,
  params: SplitDepthParams,
  deltaMask?: DeltaMaskData | null,
  previewReferenceEdge = 1100,
): Promise<void> {
  const fullCanvas = renderHighResCompositeCanvas(
    sourceImage,
    depthMap,
    params,
    deltaMask,
    previewReferenceEdge,
  );

  const pngBlob = await canvasToPngBlob(fullCanvas);
  triggerBlobDownload(pngBlob, 'splitdepth-3d.png');
}

/**
 * Section 4.5: Slices the full-resolution composite along the two white bar centers
 * (in `bars` mode) or equal 1:1:1 thirds (in `triptych` / `frame` mode) into
 * `01_left.png`, `02_center.png`, `03_right.png` and downloads a ZIP archive
 * tailored for Baidu Tieba & WeChat Moments 3-image layouts.
 */
export async function exportTriptychZip(
  sourceImage: HTMLImageElement,
  depthMap: DepthMapData,
  params: SplitDepthParams,
  deltaMask?: DeltaMaskData | null,
  previewReferenceEdge = 1100,
): Promise<void> {
  const fullCanvas = renderHighResCompositeCanvas(
    sourceImage,
    depthMap,
    params,
    deltaMask,
    previewReferenceEdge,
  );

  const fullW = fullCanvas.width;
  const fullH = fullCanvas.height;

  let cut1: number;
  let cut2: number;

  if (params.mode === 'bars') {
    const sorted = [params.leftBarPos, params.rightBarPos].sort((a, b) => a - b);
    cut1 = Math.max(1, Math.min(fullW - 2, Math.round((sorted[0] / 100) * fullW)));
    cut2 = Math.max(
      cut1 + 1,
      Math.min(fullW - 1, Math.round((sorted[1] / 100) * fullW)),
    );
  } else {
    cut1 = Math.round(fullW / 3);
    cut2 = Math.round((fullW * 2) / 3);
  }

  const slices: Array<{ name: string; sx: number; sw: number }> = [
    { name: '01_left.png', sx: 0, sw: cut1 },
    { name: '02_center.png', sx: cut1, sw: cut2 - cut1 },
    { name: '03_right.png', sx: cut2, sw: fullW - cut2 },
  ];

  const zip = new JSZip();

  for (const slice of slices) {
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = Math.max(1, slice.sw);
    sliceCanvas.height = fullH;
    const sCtx = sliceCanvas.getContext('2d');
    if (!sCtx) {
      throw new Error('无法创建切片 Canvas');
    }
    sCtx.drawImage(
      fullCanvas,
      slice.sx,
      0,
      slice.sw,
      fullH,
      0,
      0,
      slice.sw,
      fullH,
    );
    const blob = await canvasToPngBlob(sliceCanvas);
    zip.file(slice.name, blob);
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  triggerBlobDownload(zipBlob, 'splitdepth-3d-triptych.zip');
}
