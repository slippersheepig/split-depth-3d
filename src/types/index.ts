export type SplitMode = 'bars' | 'frame' | 'triptych';

export type ViewMode = 'result' | 'compare' | 'depth';

export type BrushTool = 'move' | 'foreground' | 'background';

export interface SplitDepthParams {
  /** Built-in 3D stereoscopic layout mode */
  mode: SplitMode;
  /** Depth plane cut threshold: 0 (far) - 255 (closest) */
  threshold: number;
  /** Edge feathering radius in px (0 - 10) */
  feather: number;
  /** White bar / frame border / triptych gutter width in % of canvas width (1 - 6) */
  barWidth: number;
  /** Left vertical bar center X in % of canvas width (5 - 95) */
  leftBarPos: number;
  /** Right vertical bar center X in % of canvas width (5 - 95) */
  rightBarPos: number;
  /** White bar drop shadow intensity in % (0 - 100) */
  shadowStrength: number;
  /** Background dimming contrast boost in % (0 - 40) */
  bgDimming: number;
}

export const DEFAULT_SPLIT_DEPTH_PARAMS: SplitDepthParams = {
  mode: 'bars',
  threshold: 185,
  feather: 2.5,
  barWidth: 2.4,
  leftBarPos: 33.3,
  rightBarPos: 66.6,
  shadowStrength: 50,
  bgDimming: 10,
};

export interface DepthMapData {
  /** Normalized depth map: 255 = closest to camera, 0 = farthest */
  data: Uint8Array;
  width: number;
  height: number;
  inferenceMs: number;
}

export interface DeltaMaskData {
  /**
   * Manual brush touch-up mask:
   *  0 = follow AI depth judgment
   * +1 = force foreground (in front of white bars)
   * -1 = force background (behind white bars)
   */
  data: Int8Array;
  width: number;
  height: number;
  version: number;
}

export type ModelLifecycleStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'inferring'
  | 'error';

export interface ModelStatusState {
  status: ModelLifecycleStatus;
  progress: number;
  currentFile: string;
  loadedBytes?: number;
  totalBytes?: number;
  crossOriginIsolated: boolean;
  numThreads: number;
  errorMessage?: string;
}

export interface SmartAlignmentResult {
  threshold: number;
  leftBarPos: number;
  rightBarPos: number;
  foregroundPercent: number;
  adjustedBars: boolean;
}

/* ---------------- Web Worker Message Protocol ---------------- */

export type DepthWorkerRequest =
  | {
      type: 'INIT_MODEL';
    }
  | {
      type: 'INFER_DEPTH';
      requestId: number;
      imageBlob: Blob;
    };

export type DepthWorkerResponse =
  | {
      type: 'RUNTIME_INFO';
      crossOriginIsolated: boolean;
      numThreads: number;
    }
  | {
      type: 'MODEL_PROGRESS';
      phase: string;
      file: string;
      progress: number;
      loaded?: number;
      total?: number;
    }
  | {
      type: 'MODEL_READY';
      crossOriginIsolated: boolean;
      numThreads: number;
    }
  | {
      type: 'DEPTH_RESULT';
      requestId: number;
      width: number;
      height: number;
      depthBuffer: ArrayBuffer;
      inferenceMs: number;
    }
  | {
      type: 'ERROR';
      requestId?: number;
      message: string;
    };
