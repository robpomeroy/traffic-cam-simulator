import type { ActiveVehicle } from '../types';
import { renderPlateToCanvas } from './renderer';

export const PLATE_CANVAS_WIDTH = 640;
export const PLATE_CANVAS_HEIGHT = 140;

/**
 * Bounded pool of reusable Canvas2D registration plate surfaces owned by a
 * compositor so domain simulation code stays DOM-free and iPadOS Safari
 * does not churn backing stores on every vehicle spawn/exit.
 */
export class PlateCanvasPool {
  private active = new Map<number, HTMLCanvasElement>();
  private freePool: HTMLCanvasElement[] = [];

  constructor(private readonly maxFree = 16) {}

  public getOrRender(v: ActiveVehicle): HTMLCanvasElement {
    const existing = this.active.get(v.uid);
    if (existing) return existing;

    const canvas = this.freePool.pop() ?? document.createElement('canvas');
    const side = v.direction === 'approaching' ? 'front' : 'rear';
    renderPlateToCanvas(v.plate, side, canvas, PLATE_CANVAS_WIDTH, PLATE_CANVAS_HEIGHT);
    this.active.set(v.uid, canvas);
    return canvas;
  }

  public prune(activeUids: Set<number>): void {
    for (const [uid, canvas] of this.active.entries()) {
      if (activeUids.has(uid)) continue;
      this.active.delete(uid);
      if (this.freePool.length < this.maxFree) {
        this.freePool.push(canvas);
      } else {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  }

  public get activeCount(): number {
    return this.active.size;
  }

  public get freeCount(): number {
    return this.freePool.length;
  }

  public dispose(): void {
    for (const canvas of this.active.values()) {
      canvas.width = 0;
      canvas.height = 0;
    }
    this.active.clear();
    for (const canvas of this.freePool) {
      canvas.width = 0;
      canvas.height = 0;
    }
    this.freePool.length = 0;
  }
}
