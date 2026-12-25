import { describe, expect, it, vi } from 'vitest';
import { drawPerspectiveQuad } from '../src/engine/render/homography';
import type { PlateQuad } from '../src/engine/types';

function makeMockCtx() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    clip: vi.fn(),
    transform: vi.fn(),
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

describe('drawPerspectiveQuad', () => {
  it('skips drawing when source canvas has zero dimensions', () => {
    const ctx = makeMockCtx();
    const empty = { width: 0, height: 0 } as HTMLCanvasElement;
    const quad: PlateQuad = { tl: [0, 0], tr: [100, 0], br: [100, 20], bl: [0, 20] };
    drawPerspectiveQuad(ctx, empty, quad);
    expect(ctx.drawImage).not.toHaveBeenCalled();
  });

  it('uses single affine transform fast path for small distant plates (<40px)', () => {
    const ctx = makeMockCtx();
    const src = { width: 640, height: 140 } as HTMLCanvasElement;
    const quad: PlateQuad = { tl: [10, 12], tr: [34, 10], br: [34, 18], bl: [10, 20] };
    drawPerspectiveQuad(ctx, src, quad, 4, 2);
    expect(ctx.transform).toHaveBeenCalledTimes(1);
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
    expect(ctx.clip).not.toHaveBeenCalled();
  });

  it('subdivides and clips triangles for large plates (>=40px)', () => {
    const ctx = makeMockCtx();
    const src = { width: 640, height: 140 } as HTMLCanvasElement;
    const quad: PlateQuad = { tl: [10, 10], tr: [210, 10], br: [210, 54], bl: [10, 54] };
    drawPerspectiveQuad(ctx, src, quad, 4, 2);
    // 4 cols * 2 rows * 2 triangles = 16 clipped triangle draws
    expect(ctx.drawImage).toHaveBeenCalledTimes(16);
    expect(ctx.clip).toHaveBeenCalledTimes(16);
  });
});
