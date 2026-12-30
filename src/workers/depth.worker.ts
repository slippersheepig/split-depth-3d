/// <reference lib="webworker" />

import {
  env,
  pipeline,
  RawImage,
  type DepthEstimationPipeline,
  type ProgressInfo,
} from '@huggingface/transformers';
import type { DepthWorkerRequest, DepthWorkerResponse } from '../types';

declare const self: DedicatedWorkerGlobalScope;

const MODEL_ID = 'onnx-community/depth-anything-v2-small';

// 1. Strictly enforce 100% offline local self-hosted model & WASM loading
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
env.remoteHost = '';

// 2. Thread-safe adaptive WASM configuration (never force WebGPU for q8)
const isCrossOriginIsolated =
  typeof self !== 'undefined' && self.crossOriginIsolated === true;
const resolvedThreads = isCrossOriginIsolated
  ? Math.min(self.navigator?.hardwareConcurrency || 4, 4)
  : 1;

if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = '/ort/';
  env.backends.onnx.wasm.numThreads = resolvedThreads;
  env.backends.onnx.wasm.simd = true;
  env.backends.onnx.wasm.proxy = false;
}

function postToMain(
  message: DepthWorkerResponse,
  transfer: Transferable[] = [],
): void {
  self.postMessage(message, transfer);
}

// Report runtime thread mode immediately when Worker boots
postToMain({
  type: 'RUNTIME_INFO',
  crossOriginIsolated: isCrossOriginIsolated,
  numThreads: resolvedThreads,
});

let estimatorPromise: Promise<DepthEstimationPipeline> | null = null;
const fileProgressMap = new Map<string, { loaded: number; total: number }>();

function handleProgressCallback(info: ProgressInfo): void {
  const file = 'file' in info && typeof info.file === 'string' ? info.file : MODEL_ID;

  if (info.status === 'progress') {
    const loaded = typeof info.loaded === 'number' ? info.loaded : 0;
    const total = typeof info.total === 'number' && info.total > 0 ? info.total : Math.max(loaded, 1);
    fileProgressMap.set(file, { loaded, total });

    let aggLoaded = 0;
    let aggTotal = 0;
    for (const entry of fileProgressMap.values()) {
      aggLoaded += entry.loaded;
      aggTotal += entry.total;
    }

    const overallPct =
      aggTotal > 0
        ? Math.min(99, Math.round((aggLoaded / aggTotal) * 100))
        : Math.min(99, Math.round(info.progress ?? 0));

    postToMain({
      type: 'MODEL_PROGRESS',
      phase: info.status,
      file,
      progress: overallPct,
      loaded: aggLoaded,
      total: aggTotal,
    });
  } else if (info.status === 'initiate' || info.status === 'download') {
    postToMain({
      type: 'MODEL_PROGRESS',
      phase: info.status,
      file,
      progress: fileProgressMap.size === 0 ? 5 : 15,
    });
  } else if (info.status === 'done') {
    postToMain({
      type: 'MODEL_PROGRESS',
      phase: 'done',
      file,
      progress: 96,
    });
  } else if (info.status === 'ready') {
    postToMain({
      type: 'MODEL_READY',
      crossOriginIsolated: isCrossOriginIsolated,
      numThreads: resolvedThreads,
    });
  }
}

async function getDepthEstimator(): Promise<DepthEstimationPipeline> {
  if (!estimatorPromise) {
    estimatorPromise = (async () => {
      try {
        const instance = await pipeline('depth-estimation', MODEL_ID, {
          device: 'wasm',
          dtype: 'q8',
          progress_callback: handleProgressCallback,
        });

        postToMain({
          type: 'MODEL_READY',
          crossOriginIsolated: isCrossOriginIsolated,
          numThreads: resolvedThreads,
        });

        return instance;
      } catch (err) {
        estimatorPromise = null;
        throw err;
      }
    })();
  }
  return estimatorPromise;
}

function formatErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (
    raw.includes('404') ||
    raw.includes('Could not locate file') ||
    raw.includes('Unexpected token') ||
    raw.includes('Failed to fetch')
  ) {
    return `离线模型文件未就绪（${raw}）。请先执行 sh scripts/download-model.sh 下载模型至 public/models/。`;
  }
  return raw;
}

self.addEventListener('message', async (event: MessageEvent<DepthWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'INIT_MODEL') {
    try {
      await getDepthEstimator();
    } catch (err) {
      postToMain({
        type: 'ERROR',
        message: formatErrorMessage(err),
      });
    }
    return;
  }

  if (msg.type === 'INFER_DEPTH') {
    const { requestId, imageBlob } = msg;
    try {
      const estimator = await getDepthEstimator();
      const startTime = performance.now();

      const rawImage = await RawImage.fromBlob(imageBlob);
      const output = await estimator(rawImage);
      const singleResult = Array.isArray(output) ? output[0] : output;

      const { predicted_depth: predTensor, depth: depthImage } = singleResult;
      const width = depthImage.width;
      const height = depthImage.height;
      const pixelCount = width * height;

      // Normalize directly from raw float32 predicted_depth tensor when available
      // to preserve full 8-bit dynamic range (255 = closest, 0 = farthest).
      const depthData = new Uint8Array(pixelCount);

      if (predTensor && predTensor.data instanceof Float32Array && predTensor.data.length === pixelCount) {
        const floats = predTensor.data;
        let minVal = Infinity;
        let maxVal = -Infinity;
        for (let i = 0; i < pixelCount; i++) {
          const v = floats[i];
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
        }
        const span = maxVal - minVal;
        if (span > 1e-6) {
          const invSpan = 255 / span;
          for (let i = 0; i < pixelCount; i++) {
            depthData[i] = Math.max(
              0,
              Math.min(255, Math.round((floats[i] - minVal) * invSpan)),
            );
          }
        } else {
          depthData.fill(128);
        }
      } else {
        // Fallback to single-channel RawImage data
        const channels = depthImage.channels || 1;
        const rawBytes = depthImage.data;
        for (let i = 0; i < pixelCount; i++) {
          depthData[i] = rawBytes[i * channels];
        }
      }

      const inferenceMs = Math.round(performance.now() - startTime);

      // Zero-copy Transferable ArrayBuffer back to main thread
      postToMain(
        {
          type: 'DEPTH_RESULT',
          requestId,
          width,
          height,
          depthBuffer: depthData.buffer,
          inferenceMs,
        },
        [depthData.buffer],
      );
    } catch (err) {
      postToMain({
        type: 'ERROR',
        requestId,
        message: formatErrorMessage(err),
      });
    }
  }
});
