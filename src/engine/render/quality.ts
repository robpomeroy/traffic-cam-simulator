import type { QualityTier } from '../types';

export interface QualitySettings {
  maxDpr: number;
  targetFps: number;
  smoothing: ImageSmoothingQuality;
  antialias: boolean;
}

export const QUALITY_CONFIG: Record<QualityTier, QualitySettings> = {
  low: { maxDpr: 1, targetFps: 30, smoothing: 'low', antialias: false },
  medium: { maxDpr: 1.25, targetFps: 45, smoothing: 'medium', antialias: true },
  high: { maxDpr: 1.75, targetFps: 60, smoothing: 'high', antialias: true },
  ultra: { maxDpr: 2.5, targetFps: 60, smoothing: 'high', antialias: true },
};
