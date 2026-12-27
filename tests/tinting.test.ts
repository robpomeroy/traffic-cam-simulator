import { describe, expect, it, vi } from 'vitest';
import { tintSpriteWithMask } from '../src/engine/render/tinting';

describe('tintSpriteWithMask', () => {
  it('returns base image unchanged when recolouring is disabled or colour is silver/white', () => {
    const img = { naturalWidth: 64, naturalHeight: 64 } as HTMLImageElement;
    const mask = { complete: true, naturalWidth: 64, naturalHeight: 64 } as HTMLImageElement;
    expect(tintSpriteWithMask(img, mask, '#dc2626', false)).toBe(img);
    expect(tintSpriteWithMask(img, mask, '#cbd5e1', true)).toBe(img);
    expect(tintSpriteWithMask(img, mask, '#f8fafc', true)).toBe(img);
    expect(tintSpriteWithMask(img, null, '#dc2626', true)).toBe(img);
  });

  it('uses GPU Canvas2D source-in and multiply compositing without getImageData', () => {
    const ops: string[] = [];
    const ctx = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      fillStyle: '',
      get globalCompositeOperation() {
        return ops[ops.length - 1] ?? 'source-over';
      },
      set globalCompositeOperation(v: string) {
        ops.push(v);
      },
      getImageData: vi.fn(() => {
        throw new Error('Must not call CPU getImageData');
      }),
    };
    const canvases: Array<{ width: number; height: number; getContext: () => typeof ctx }> = [];
    vi.stubGlobal('document', {
      createElement: vi.fn(() => {
        const c = { width: 0, height: 0, getContext: () => ctx };
        canvases.push(c);
        return c;
      }),
    });

    const img = { naturalWidth: 100, naturalHeight: 80 } as HTMLImageElement;
    const mask = { complete: true, naturalWidth: 100, naturalHeight: 80 } as HTMLImageElement;
    const result = tintSpriteWithMask(img, mask, '#2563eb', true);

    expect(result).toBe(canvases[0]);
    expect(ops).toContain('source-in');
    expect(ops).toContain('multiply');
    expect(ops).toContain('destination-in');
    expect(ctx.getImageData).not.toHaveBeenCalled();
    // Temporary tint layer must be zeroed immediately
    expect(canvases[1].width).toBe(0);
    expect(canvases[1].height).toBe(0);

    // Null 2D context falls back to base image cleanly
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({ width: 0, height: 0, getContext: () => null })),
    });
    expect(tintSpriteWithMask(img, mask, '#2563eb', true)).toBe(img);
    vi.unstubAllGlobals();
  });
});
