import { describe, expect, it, vi } from 'vitest';
import { generatePlate } from '../src/engine/plate/generator';
import { renderPlateToCanvas } from '../src/engine/plate/renderer';

function makeMockCanvas() {
  const ctx = {
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    clip: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fillText: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    measureText: vi.fn(() => ({
      width: 240,
      actualBoundingBoxAscent: 52,
      actualBoundingBoxDescent: 2,
    })),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'alphabetic',
  };
  return {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
    ctx,
  };
}

describe('renderPlateToCanvas', () => {
  it('renders GB, ROI, and classic plates using alphabetic bounding-box centering', () => {
    const formats = ['gb-current', 'roi', 'gb-suffix', 'foreign-nl', 'foreign-fr'] as const;
    for (const fmt of formats) {
      const mock = makeMockCanvas();
      const plate = generatePlate({ forceFormat: fmt, isClassic: fmt === 'gb-suffix' });
      const out = renderPlateToCanvas(
        plate,
        'rear',
        mock as unknown as HTMLCanvasElement,
        520,
        112
      );
      expect(out.width).toBe(520);
      expect(out.height).toBe(112);
      expect(mock.ctx.fillText).toHaveBeenCalledWith(plate.text, expect.any(Number), expect.any(Number));
    }
  });

  it('renders every side-band variant, EV green flash, and font-fit scaling', () => {
    const bands = ['none', 'uk-union', 'gb-union', 'gb-eu', 'sco', 'cym', 'irl-eu', 'eu-fr', 'eu-de', 'eu-nl', 'eu-pl', 'eu-es', 'eu-be'] as const;
    for (const sideBand of bands) {
      const mock = makeMockCanvas();
      mock.ctx.measureText = vi.fn(() => ({
        width: 900, // Force font-fit shrinking branch
        actualBoundingBoxAscent: 40,
        actualBoundingBoxDescent: 4,
      }));
      const plate = {
        ...generatePlate({ forceFormat: 'gb-current', isElectric: true }),
        sideBand,
        isElectric: sideBand === 'uk-union' || sideBand === 'gb-eu',
      };
      renderPlateToCanvas(plate, 'front', mock as unknown as HTMLCanvasElement, 520, 112);
      expect(mock.ctx.fillText).toHaveBeenCalled();
    }
  });
});
