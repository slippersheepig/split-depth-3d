import type {
  DeltaMaskData,
  DepthMapData,
  SmartAlignmentResult,
  SplitDepthParams,
} from '../types';

/**
 * Downscales the uploaded source image to a fast inference Blob (longest edge <= maxEdge)
 * while preserving the original high-resolution image on the main thread for final export.
 */
export async function createInferenceBlob(
  source: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  maxEdge = 644,
): Promise<Blob> {
  const srcW =
    source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH =
    source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;

  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
  const targetW = Math.max(16, Math.round(srcW * scale));
  const targetH = Math.max(16, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法初始化 2D Canvas 上下文');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetW, targetH);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('生成推理图片副本失败'));
        }
      },
      'image/jpeg',
      0.94,
    );
  });
}

/**
 * Computes a 256-level grayscale histogram of the normalized depth map.
 */
export function computeDepthHistogram(depthData: Uint8Array): Uint32Array {
  const hist = new Uint32Array(256);
  for (let i = 0; i < depthData.length; i++) {
    hist[depthData[i]]++;
  }
  return hist;
}

/**
 * Computes the percentage (0 - 100) of pixels in front of (or at) the depth threshold.
 */
export function computeForegroundPercentage(
  depthData: Uint8Array,
  threshold: number,
): number {
  if (depthData.length === 0) return 0;
  const clampedT = Math.max(0, Math.min(255, Math.round(threshold)));
  let fgCount = 0;
  for (let i = 0; i < depthData.length; i++) {
    if (depthData[i] >= clampedT) {
      fgCount++;
    }
  }
  return Number(((fgCount / depthData.length) * 100).toFixed(1));
}

/**
 * Section 3.2: Auto-Threshold
 * - Builds 256-bin histogram of depth values (255 = closest, 0 = farthest).
 * - Selects the 85th percentile (closest top 15% pixels).
 * - Fallback protection: if foreground area ratio is abnormal (< 3% or > 45%),
 *   smoothly adjusts T back into a balanced visual foreground range.
 */
export function computeAutoThreshold(depthData: Uint8Array): number {
  const total = depthData.length;
  if (total === 0) return 185;

  const hist = computeDepthHistogram(depthData);
  const targetPixels = total * 0.15;

  let cumulative = 0;
  let threshold = 185;
  for (let d = 255; d >= 0; d--) {
    cumulative += hist[d];
    if (cumulative >= targetPixels) {
      threshold = d;
      break;
    }
  }

  // Evaluate actual foreground ratio at T (depth >= T)
  const ratioAt = (t: number): number => {
    let sum = 0;
    const clamped = Math.max(0, Math.min(255, t));
    for (let d = 255; d >= clamped; d--) {
      sum += hist[d];
    }
    return sum / total;
  };

  let fgRatio = ratioAt(threshold);

  // Guardrail 1: Foreground too tiny (< 3%) -> smoothly lower T toward ~12% coverage
  if (fgRatio < 0.03) {
    let fallbackT = threshold;
    while (fallbackT > 12 && ratioAt(fallbackT) < 0.12) {
      fallbackT--;
    }
    threshold = Math.round(threshold * 0.25 + fallbackT * 0.75);
    if (ratioAt(threshold) < 0.03) {
      threshold = fallbackT;
    }
  }

  // Guardrail 2: Foreground too large (> 45%) -> smoothly raise T toward ~25% coverage
  fgRatio = ratioAt(threshold);
  if (fgRatio > 0.45) {
    let fallbackT = threshold;
    while (fallbackT < 252 && ratioAt(fallbackT) > 0.28) {
      fallbackT++;
    }
    threshold = Math.round(threshold * 0.2 + fallbackT * 0.8);
    if (ratioAt(threshold) > 0.45) {
      threshold = fallbackT;
    }
  }

  return Math.max(12, Math.min(250, threshold));
}

/**
 * Fast bilinear resampling of a single-channel Uint8Array into Float32Array.
 */
function upsampleDepthBilinear(
  src: Uint8Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Float32Array {
  const out = new Float32Array(dstW * dstH);

  const x0Arr = new Int32Array(dstW);
  const x1Arr = new Int32Array(dstW);
  const wxArr = new Float32Array(dstW);

  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let x = 0; x < dstW; x++) {
    const gx = Math.max(0, Math.min(srcW - 1, (x + 0.5) * scaleX - 0.5));
    const ix = Math.floor(gx);
    x0Arr[x] = ix;
    x1Arr[x] = Math.min(srcW - 1, ix + 1);
    wxArr[x] = gx - ix;
  }

  for (let y = 0; y < dstH; y++) {
    const gy = Math.max(0, Math.min(srcH - 1, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(gy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = gy - y0;
    const invWy = 1 - wy;

    const row0 = y0 * srcW;
    const row1 = y1 * srcW;
    const dstRow = y * dstW;

    for (let x = 0; x < dstW; x++) {
      const i0 = x0Arr[x];
      const i1 = x1Arr[x];
      const wx = wxArr[x];
      const invWx = 1 - wx;

      const top = src[row0 + i0] * invWx + src[row0 + i1] * wx;
      const bottom = src[row1 + i0] * invWx + src[row1 + i1] * wx;
      out[dstRow + x] = top * invWy + bottom * wy;
    }
  }

  return out;
}

/**
 * Bilinear resampling of manual brush Int8Array (-1, 0, +1) into [-1, 1] Float32 values.
 */
function sampleDeltaMaskBilinear(
  delta: DeltaMaskData,
  dstW: number,
  dstH: number,
  alphaMask: Uint8Array,
): void {
  const { data: src, width: srcW, height: srcH } = delta;
  const x0Arr = new Int32Array(dstW);
  const x1Arr = new Int32Array(dstW);
  const wxArr = new Float32Array(dstW);

  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let x = 0; x < dstW; x++) {
    const gx = Math.max(0, Math.min(srcW - 1, (x + 0.5) * scaleX - 0.5));
    const ix = Math.floor(gx);
    x0Arr[x] = ix;
    x1Arr[x] = Math.min(srcW - 1, ix + 1);
    wxArr[x] = gx - ix;
  }

  for (let y = 0; y < dstH; y++) {
    const gy = Math.max(0, Math.min(srcH - 1, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(gy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = gy - y0;
    const invWy = 1 - wy;

    const row0 = y0 * srcW;
    const row1 = y1 * srcW;
    const dstRow = y * dstW;

    for (let x = 0; x < dstW; x++) {
      const i0 = x0Arr[x];
      const i1 = x1Arr[x];
      const v00 = src[row0 + i0];
      const v01 = src[row0 + i1];
      const v10 = src[row1 + i0];
      const v11 = src[row1 + i1];

      if ((v00 | v01 | v10 | v11) === 0) continue;

      const wx = wxArr[x];
      const invWx = 1 - wx;
      const top = v00 * invWx + v01 * wx;
      const bottom = v10 * invWx + v11 * wx;
      const dVal = top * invWy + bottom * wy;

      const idx = dstRow + x;
      if (dVal > 0.01) {
        const strength = Math.min(1, dVal * 1.15);
        alphaMask[idx] = Math.round(alphaMask[idx] + (255 - alphaMask[idx]) * strength);
      } else if (dVal < -0.01) {
        const strength = Math.min(1, -dVal * 1.15);
        alphaMask[idx] = Math.round(alphaMask[idx] * (1 - strength));
      }
    }
  }
}

/**
 * Separable 3x3 morphological dilation (max filter).
 */
function dilate3x3(
  src: Uint8Array,
  w: number,
  h: number,
  tmp: Uint8Array,
  dst: Uint8Array,
): void {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    tmp[row] = Math.max(src[row], src[row + Math.min(1, w - 1)]);
    for (let x = 1; x < w - 1; x++) {
      const a = src[row + x - 1];
      const b = src[row + x];
      const c = src[row + x + 1];
      tmp[row + x] = a > b ? (a > c ? a : c) : b > c ? b : c;
    }
    if (w > 1) {
      tmp[row + w - 1] = Math.max(src[row + w - 2], src[row + w - 1]);
    }
  }

  for (let y = 0; y < h; y++) {
    const yPrev = Math.max(0, y - 1) * w;
    const yCurr = y * w;
    const yNext = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const a = tmp[yPrev + x];
      const b = tmp[yCurr + x];
      const c = tmp[yNext + x];
      dst[yCurr + x] = a > b ? (a > c ? a : c) : b > c ? b : c;
    }
  }
}

/**
 * Separable 3x3 morphological erosion (min filter).
 */
function erode3x3(
  src: Uint8Array,
  w: number,
  h: number,
  tmp: Uint8Array,
  dst: Uint8Array,
): void {
  for (let y = 0; y < h; y++) {
    const row = y * w;
    tmp[row] = Math.min(src[row], src[row + Math.min(1, w - 1)]);
    for (let x = 1; x < w - 1; x++) {
      const a = src[row + x - 1];
      const b = src[row + x];
      const c = src[row + x + 1];
      tmp[row + x] = a < b ? (a < c ? a : c) : b < c ? b : c;
    }
    if (w > 1) {
      tmp[row + w - 1] = Math.min(src[row + w - 2], src[row + w - 1]);
    }
  }

  for (let y = 0; y < h; y++) {
    const yPrev = Math.max(0, y - 1) * w;
    const yCurr = y * w;
    const yNext = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const a = tmp[yPrev + x];
      const b = tmp[yCurr + x];
      const c = tmp[yNext + x];
      dst[yCurr + x] = a < b ? (a < c ? a : c) : b < c ? b : c;
    }
  }
}

/**
 * Luma-guided joint bilateral edge refinement along mask boundary pixels.
 * Snaps coarse depth mask transitions to real RGB luminance edges and suppresses white halo fringes.
 */
function refineMaskEdgesWithLuma(
  mask: Uint8Array,
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  tmp: Uint8Array,
): void {
  const n = w * h;
  const luma = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    luma[i] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
  }

  // Precomputed LUT for luminance difference weight exp(-diff / 20) * 256
  const lumaLut = new Uint16Array(256);
  for (let d = 0; d < 256; d++) {
    lumaLut[d] = Math.max(1, Math.round(Math.exp(-d / 20) * 256));
  }

  tmp.set(mask);

  for (let y = 2; y < h - 2; y++) {
    const row = y * w;
    for (let x = 2; x < w - 2; x++) {
      const idx = row + x;
      const centerA = tmp[idx];

      // Quick 4-neighbor check: skip solid interior/exterior regions (>96% of image)
      const nUp = tmp[idx - w];
      const nDown = tmp[idx + w];
      const nLeft = tmp[idx - 1];
      const nRight = tmp[idx + 1];

      const minN = Math.min(centerA, nUp, nDown, nLeft, nRight);
      const maxN = Math.max(centerA, nUp, nDown, nLeft, nRight);
      if (maxN - minN < 8 && (centerA === 0 || centerA === 255)) {
        continue;
      }

      const centerL = luma[idx];
      let weightedSum = 0;
      let weightTotal = 0;

      for (let dy = -2; dy <= 2; dy++) {
        const ny = (y + dy) * w;
        const wy = dy === 0 ? 3 : Math.abs(dy) === 1 ? 2 : 1;
        for (let dx = -2; dx <= 2; dx++) {
          const qIdx = ny + x + dx;
          const wx = dx === 0 ? 3 : Math.abs(dx) === 1 ? 2 : 1;
          const diff = Math.abs(luma[qIdx] - centerL);
          const wJoint = wx * wy * lumaLut[diff];
          weightedSum += tmp[qIdx] * wJoint;
          weightTotal += wJoint;
        }
      }

      let refined = Math.round(weightedSum / weightTotal);
      // Slight inward halo choke on faint outer fringes to prevent white edge bleed
      if (refined > 0 && refined < 96) {
        refined = Math.max(0, Math.round(refined * 0.82 - 4));
      }
      mask[idx] = refined;
    }
  }
}

/**
 * O(1)-per-pixel separable sliding-window box blur pass (horizontal + vertical).
 * Running 2 iterations approximates a smooth Gaussian feather kernel.
 */
function boxBlurPass(
  src: Uint8Array,
  dst: Uint8Array,
  tmp: Uint8Array,
  w: number,
  h: number,
  radius: number,
): void {
  if (radius < 1) {
    dst.set(src);
    return;
  }

  const r = Math.min(radius, Math.min(w, h) - 1);
  if (r < 1) {
    dst.set(src);
    return;
  }
  const windowSize = 2 * r + 1;

  // Horizontal pass: src -> tmp
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = src[row] * (r + 1);
    for (let x = 1; x <= r; x++) {
      sum += src[row + Math.min(w - 1, x)];
    }

    for (let x = 0; x < w; x++) {
      tmp[row + x] = (sum + (windowSize >> 1)) / windowSize;
      const leftIdx = Math.max(0, x - r);
      const rightIdx = Math.min(w - 1, x + r + 1);
      sum += src[row + rightIdx] - src[row + leftIdx];
    }
  }

  // Vertical pass: tmp -> dst
  for (let x = 0; x < w; x++) {
    let sum = tmp[x] * (r + 1);
    for (let y = 1; y <= r; y++) {
      sum += tmp[Math.min(h - 1, y) * w + x];
    }

    for (let y = 0; y < h; y++) {
      dst[y * w + x] = (sum + (windowSize >> 1)) / windowSize;
      const topIdx = Math.max(0, y - r);
      const bottomIdx = Math.min(h - 1, y + r + 1);
      sum += tmp[bottomIdx * w + x] - tmp[topIdx * w + x];
    }
  }
}

export interface ForegroundLayerResult {
  canvas: HTMLCanvasElement;
  alphaMask: Uint8Array;
  width: number;
  height: number;
}

/**
 * Section 3.3: Builds the refined foreground RGBA layer and Alpha Mask at target (width, height).
 * Includes bilinear depth mapping, 3x3 morphological closing, manual brush Delta Mask overlay,
 * original-image luma-guided edge snapping, and proportional separable Gaussian-like feathering.
 */
export function buildForegroundLayer(
  source: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  targetW: number,
  targetH: number,
  depthMap: DepthMapData,
  threshold: number,
  featherPx: number,
  deltaMask?: DeltaMaskData | null,
  referencePreviewEdge = 1100,
): ForegroundLayerResult {
  const fgCanvas = document.createElement('canvas');
  fgCanvas.width = targetW;
  fgCanvas.height = targetH;

  const ctx = fgCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('无法创建前景遮罩 Canvas');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetW, targetH);

  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const rgba = imgData.data;
  const pixelCount = targetW * targetH;

  // 1. Bilinear upsample depth map & apply soft sub-pixel anti-aliased threshold ramp
  const upsampledDepth = upsampleDepthBilinear(
    depthMap.data,
    depthMap.width,
    depthMap.height,
    targetW,
    targetH,
  );

  const maskA = new Uint8Array(pixelCount);
  const maskB = new Uint8Array(pixelCount);
  const scratch = new Uint8Array(pixelCount);

  const halfRamp = 1.75;
  const lowT = threshold - halfRamp;
  const invSpan = 255 / (2 * halfRamp);

  for (let i = 0; i < pixelCount; i++) {
    const d = upsampledDepth[i];
    if (d <= lowT) {
      maskA[i] = 0;
    } else if (d >= threshold + halfRamp) {
      maskA[i] = 255;
    } else {
      maskA[i] = Math.round((d - lowT) * invSpan);
    }
  }

  // 2. 3x3 Morphological Closing (Dilate -> Erode) to seal small internal holes
  dilate3x3(maskA, targetW, targetH, scratch, maskB);
  erode3x3(maskB, targetW, targetH, scratch, maskA);

  // 3. Apply manual user Delta Mask (-1 = behind bar, +1 = in front of bar)
  if (deltaMask && deltaMask.data.length > 0) {
    sampleDeltaMaskBilinear(deltaMask, targetW, targetH, maskA);
  }

  // 4. Luma-guided joint edge snapping & white-fringe suppression
  if (targetW >= 8 && targetH >= 8) {
    refineMaskEdgesWithLuma(maskA, rgba, targetW, targetH, scratch);
  }

  // 5. Adjustable feather radius scaled proportionally to canvas resolution
  const scaleFactor = Math.max(targetW, targetH) / referencePreviewEdge;
  const scaledRadius = Math.round(Math.max(0, featherPx) * scaleFactor);
  if (scaledRadius >= 1) {
    const passRadius = Math.max(1, Math.round(scaledRadius * 0.65));
    boxBlurPass(maskA, maskB, scratch, targetW, targetH, passRadius);
    boxBlurPass(maskB, maskA, scratch, targetW, targetH, passRadius);
  }

  // 6. Write final alpha channel into foreground ImageData
  for (let i = 0, p = 3; i < pixelCount; i++, p += 4) {
    rgba[p] = maskA[i];
  }
  ctx.putImageData(imgData, 0, 0);

  return {
    canvas: fgCanvas,
    alphaMask: maskA,
    width: targetW,
    height: targetH,
  };
}

/**
 * Section 3.4: Smart Bar Alignment & Anti-Failure Occlusion Detection.
 * Ensures at least one white bar intersects >= 5% of canvas height with the foreground mask.
 * If neither bar intersects (e.g. subject isolated in the center), shifts the closer bar
 * inward by 15% of subject horizontal span to guarantee a dramatic 3D occlusion break.
 */
export function computeSmartBarPositions(
  mask: Uint8Array,
  width: number,
  height: number,
  barWidthPct: number,
  defaultLeftPct = 33.3,
  defaultRightPct = 66.6,
): { leftBarPos: number; rightBarPos: number; adjusted: boolean } {
  let leftPos = defaultLeftPct;
  let rightPos = defaultRightPct;

  if (width === 0 || height === 0 || mask.length === 0) {
    return { leftBarPos: leftPos, rightBarPos: rightPos, adjusted: false };
  }

  const colFgCounts = new Uint32Array(width);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[row + x] >= 128) {
        colFgCounts[x]++;
      }
    }
  }

  const minValidColPixels = Math.max(2, Math.floor(height * 0.015));
  let xMin = -1;
  let xMax = -1;
  for (let x = 0; x < width; x++) {
    if (colFgCounts[x] >= minValidColPixels) {
      if (xMin === -1) xMin = x;
      xMax = x;
    }
  }

  // Fallback if foreground is very thin vertically
  if (xMin === -1) {
    for (let x = 0; x < width; x++) {
      if (colFgCounts[x] > 0) {
        if (xMin === -1) xMin = x;
        xMax = x;
      }
    }
  }

  if (xMin === -1 || xMax <= xMin) {
    return { leftBarPos: leftPos, rightBarPos: rightPos, adjusted: false };
  }

  // Helper: computes vertical row intersection fraction [0..1] for a bar centered at posPct
  const barIntersectionRatio = (posPct: number): number => {
    const centerPx = (posPct / 100) * width;
    const halfBarPx = Math.max(1, ((barWidthPct / 100) * width) / 2);
    const startX = Math.max(0, Math.floor(centerPx - halfBarPx));
    const endX = Math.min(width - 1, Math.ceil(centerPx + halfBarPx));

    let intersectingRows = 0;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = startX; x <= endX; x++) {
        if (mask[row + x] >= 128) {
          intersectingRows++;
          break;
        }
      }
    }
    return intersectingRows / height;
  };

  const minIntersection = 0.05; // 5% of canvas height per specification
  const leftOverlap = barIntersectionRatio(leftPos);
  const rightOverlap = barIntersectionRatio(rightPos);

  if (leftOverlap >= minIntersection || rightOverlap >= minIntersection) {
    return { leftBarPos: leftPos, rightBarPos: rightPos, adjusted: false };
  }

  // Neither bar intersects >= 5%: shift the closer bar 15% of subject width inward
  const xMinPct = (xMin / width) * 100;
  const xMaxPct = (xMax / width) * 100;
  const subjectWidthPct = Math.max(4, xMaxPct - xMinPct);
  const inwardOffsetPct = subjectWidthPct * 0.15;

  const distToInterval = (pos: number): number => {
    if (pos < xMinPct) return xMinPct - pos;
    if (pos > xMaxPct) return pos - xMaxPct;
    return 0;
  };

  const distLeft = distToInterval(leftPos);
  const distRight = distToInterval(rightPos);

  // Peak foreground column inside [xMin, xMax] as ultimate anchor fallback
  let peakX = Math.round((xMin + xMax) / 2);
  let peakCount = 0;
  for (let x = xMin; x <= xMax; x++) {
    if (colFgCounts[x] > peakCount) {
      peakCount = colFgCounts[x];
      peakX = x;
    }
  }
  const peakPct = (peakX / width) * 100;

  if (distLeft <= distRight) {
    let candidate =
      leftPos <= xMinPct ? xMinPct + inwardOffsetPct : xMaxPct - inwardOffsetPct;
    if (barIntersectionRatio(candidate) < minIntersection) {
      candidate = peakPct;
    }
    leftPos = Math.max(5, Math.min(90, Number(candidate.toFixed(1))));
    if (leftPos >= rightPos - 5) {
      rightPos = Math.min(95, Number((leftPos + 18).toFixed(1)));
    }
  } else {
    let candidate =
      rightPos >= xMaxPct ? xMaxPct - inwardOffsetPct : xMinPct + inwardOffsetPct;
    if (barIntersectionRatio(candidate) < minIntersection) {
      candidate = peakPct;
    }
    rightPos = Math.max(10, Math.min(95, Number(candidate.toFixed(1))));
    if (rightPos <= leftPos + 5) {
      leftPos = Math.max(5, Number((rightPos - 18).toFixed(1)));
    }
  }

  return {
    leftBarPos: leftPos,
    rightBarPos: rightPos,
    adjusted: true,
  };
}

/**
 * Convenience all-in-one Smart Pop-out analyzer used on initial inference and "一键智能破框".
 */
export function runOneClickSmartPopout(
  depthMap: DepthMapData,
  barWidthPct: number,
  deltaMask?: DeltaMaskData | null,
): SmartAlignmentResult {
  const threshold = computeAutoThreshold(depthMap.data);
  const foregroundPercent = computeForegroundPercentage(depthMap.data, threshold);

  // Build quick mask at depthMap native size to evaluate horizontal bar alignment cleanly
  const quickMask = new Uint8Array(depthMap.data.length);
  for (let i = 0; i < depthMap.data.length; i++) {
    quickMask[i] = depthMap.data[i] >= threshold ? 255 : 0;
  }
  if (deltaMask && deltaMask.data.length > 0) {
    sampleDeltaMaskBilinear(deltaMask, depthMap.width, depthMap.height, quickMask);
  }

  const alignment = computeSmartBarPositions(
    quickMask,
    depthMap.width,
    depthMap.height,
    barWidthPct,
    33.3,
    66.6,
  );

  return {
    threshold,
    leftBarPos: alignment.leftBarPos,
    rightBarPos: alignment.rightBarPos,
    foregroundPercent,
    adjustedBars: alignment.adjusted,
  };
}

/**
 * Section 3.5: Three-Layer SplitDepth Canvas Compositor
 * 1. Bottom Layer: Original 2D image (+ optional subtle background dimming contrast boost)
 * 2. Middle Layer: White bars / white frame / 1:1:1 triptych white dividers (+ physical shadow)
 * 3. Top Layer: Refined foreground Alpha Mask image occluding the middle white lines
 */
export function compositeSplitDepthScene(
  ctx: CanvasRenderingContext2D,
  sourceImage: HTMLImageElement | HTMLCanvasElement | ImageBitmap,
  foregroundCanvas: HTMLCanvasElement,
  params: SplitDepthParams,
  width: number,
  height: number,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // --- Layer 1: Bottom original 2D image + optional background dimming ---
  ctx.drawImage(sourceImage, 0, 0, width, height);

  if (params.bgDimming > 0) {
    ctx.save();
    ctx.fillStyle = `rgba(6, 9, 16, ${(params.bgDimming / 100).toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // --- Layer 2: Middle White Bars / Frame / Triptych Layer ---
  const shadowRatio = Math.max(0, Math.min(1, params.shadowStrength / 100));
  const shadowAlpha = Number((0.35 * shadowRatio).toFixed(3));
  const shadowBlurPx = Math.max(2, Math.round(width * 0.014 * shadowRatio));
  const barThicknessPx = Math.max(2, (params.barWidth / 100) * width);

  ctx.save();

  if (params.mode === 'bars') {
    if (shadowAlpha > 0.005) {
      ctx.shadowColor = `rgba(0, 0, 0, ${shadowAlpha})`;
      ctx.shadowBlur = shadowBlurPx;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, Math.round(width * 0.002));
    }
    ctx.fillStyle = '#ffffff';

    const leftX = (params.leftBarPos / 100) * width - barThicknessPx / 2;
    const rightX = (params.rightBarPos / 100) * width - barThicknessPx / 2;

    ctx.fillRect(leftX, 0, barThicknessPx, height);
    ctx.fillRect(rightX, 0, barThicknessPx, height);
  } else if (params.mode === 'frame') {
    const minSide = Math.min(width, height);
    const inset = Math.round(minSide * 0.07); // 7% inset per 6%-8% spec
    const borderPx = Math.max(4, Math.round((params.barWidth / 100) * minSide * 0.85));

    // Dim the outer margin outside the white frame so the popped foreground bursts into space
    const outerDimAlpha = Math.min(0.75, 0.38 + (params.bgDimming / 100) * 0.8);
    ctx.fillStyle = `rgba(7, 10, 17, ${outerDimAlpha.toFixed(3)})`;
    // Top, bottom, left, right outer strips
    ctx.fillRect(0, 0, width, inset);
    ctx.fillRect(0, height - inset, width, inset);
    ctx.fillRect(0, inset, inset, height - inset * 2);
    ctx.fillRect(width - inset, inset, inset, height - inset * 2);

    // Draw crisp white rectangular picture frame border using evenodd path
    if (shadowAlpha > 0.005) {
      ctx.shadowColor = `rgba(0, 0, 0, ${shadowAlpha})`;
      ctx.shadowBlur = shadowBlurPx;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.max(1, Math.round(minSide * 0.004));
    }

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.rect(inset, inset, width - inset * 2, height - inset * 2);
    ctx.rect(
      inset + borderPx,
      inset + borderPx,
      Math.max(1, width - (inset + borderPx) * 2),
      Math.max(1, height - (inset + borderPx) * 2),
    );
    ctx.fill('evenodd');
  } else if (params.mode === 'triptych') {
    // 1:1:1 three-card layout with crisp white gutters at 1/3 and 2/3
    if (shadowAlpha > 0.005) {
      ctx.shadowColor = `rgba(0, 0, 0, ${shadowAlpha})`;
      ctx.shadowBlur = shadowBlurPx;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }
    ctx.fillStyle = '#ffffff';

    const split1 = width / 3 - barThicknessPx / 2;
    const split2 = (width * 2) / 3 - barThicknessPx / 2;

    ctx.fillRect(split1, 0, barThicknessPx, height);
    ctx.fillRect(split2, 0, barThicknessPx, height);
  }

  ctx.restore();

  // --- Layer 3: Top Foreground Masked Layer ---
  ctx.drawImage(foregroundCanvas, 0, 0, width, height);
}

/**
 * Precomputed 256-entry scientific Inferno/Turbo-inspired perceptual colormap LUT
 * for X-Ray Depth Heatmap inspection mode.
 */
const HEATMAP_LUT: Uint8Array = (() => {
  const lut = new Uint8Array(256 * 3);
  const stops: Array<[number, number, number, number]> = [
    [0, 12, 16, 44],
    [45, 36, 52, 138],
    [95, 16, 145, 192],
    [145, 46, 204, 132],
    [190, 245, 186, 42],
    [228, 244, 88, 38],
    [255, 255, 246, 196],
  ];

  for (let i = 0; i < 256; i++) {
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let j = 0; j < stops.length - 1; j++) {
      if (i >= stops[j][0] && i <= stops[j + 1][0]) {
        s0 = stops[j];
        s1 = stops[j + 1];
        break;
      }
    }
    const span = Math.max(1, s1[0] - s0[0]);
    const t = (i - s0[0]) / span;
    lut[i * 3] = Math.round(s0[1] + (s1[1] - s0[1]) * t);
    lut[i * 3 + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * t);
    lut[i * 3 + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * t);
  }
  return lut;
})();

/**
 * Renders the AI X-Ray Depth Heatmap onto the target canvas, highlighting the active
 * depth plane cut threshold contour so users can inspect depth slicing intuitively.
 */
export function renderDepthHeatmap(
  ctx: CanvasRenderingContext2D,
  depthMap: DepthMapData,
  threshold: number,
  width: number,
  height: number,
): void {
  const upsampled = upsampleDepthBilinear(
    depthMap.data,
    depthMap.width,
    depthMap.height,
    width,
    height,
  );

  const imgData = ctx.createImageData(width, height);
  const out = imgData.data;

  for (let i = 0, p = 0; i < upsampled.length; i++, p += 4) {
    const d = Math.max(0, Math.min(255, Math.round(upsampled[i])));
    // Highlight the active threshold slice contour in bright electric cyan
    if (Math.abs(upsampled[i] - threshold) <= 1.2) {
      out[p] = 56;
      out[p + 1] = 242;
      out[p + 2] = 255;
      out[p + 3] = 255;
    } else {
      const cIdx = d * 3;
      out[p] = HEATMAP_LUT[cIdx];
      out[p + 1] = HEATMAP_LUT[cIdx + 1];
      out[p + 2] = HEATMAP_LUT[cIdx + 2];
      out[p + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Applies a continuous circular brush stroke between (x0, y0) and (x1, y1) in normalized [0..1]
 * canvas coordinates onto the manual DeltaMaskData (+1 foreground or -1 background).
 */
export function paintDeltaMaskStroke(
  deltaMask: DeltaMaskData,
  normX0: number,
  normY0: number,
  normX1: number,
  normY1: number,
  normRadiusX: number,
  value: 1 | -1,
): void {
  const { data, width, height } = deltaMask;
  const x0 = normX0 * width;
  const y0 = normY0 * height;
  const x1 = normX1 * width;
  const y1 = normY1 * height;

  const radiusPx = Math.max(1.5, normRadiusX * width);
  const rSq = radiusPx * radiusPx;

  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist / Math.max(1, radiusPx * 0.35)));

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;

    const minX = Math.max(0, Math.floor(cx - radiusPx));
    const maxX = Math.min(width - 1, Math.ceil(cx + radiusPx));
    const minY = Math.max(0, Math.floor(cy - radiusPx));
    const maxY = Math.min(height - 1, Math.ceil(cy + radiusPx));

    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      const dySq = dy * dy;
      const row = y * width;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        if (dx * dx + dySq <= rSq) {
          data[row + x] = value;
        }
      }
    }
  }

  deltaMask.version += 1;
}
