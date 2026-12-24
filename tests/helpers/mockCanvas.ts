import { vi } from 'vitest';

export interface MockCanvasContext {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  globalAlpha: number;
  globalCompositeOperation: string;
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality: string;
  font: string;
  textAlign: string;
  textBaseline: string;
  save: ReturnType<typeof vi.fn>;
  restore: ReturnType<typeof vi.fn>;
  translate: ReturnType<typeof vi.fn>;
  scale: ReturnType<typeof vi.fn>;
  rotate: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  closePath: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  lineTo: ReturnType<typeof vi.fn>;
  arcTo: ReturnType<typeof vi.fn>;
  arc: ReturnType<typeof vi.fn>;
  roundRect: ReturnType<typeof vi.fn>;
  ellipse: ReturnType<typeof vi.fn>;
  clip: ReturnType<typeof vi.fn>;
  fill: ReturnType<typeof vi.fn>;
  stroke: ReturnType<typeof vi.fn>;
  fillRect: ReturnType<typeof vi.fn>;
  strokeRect: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  drawImage: ReturnType<typeof vi.fn>;
  setLineDash: ReturnType<typeof vi.fn>;
  setTransform: ReturnType<typeof vi.fn>;
  transform: ReturnType<typeof vi.fn>;
  createRadialGradient: ReturnType<typeof vi.fn>;
  createLinearGradient: ReturnType<typeof vi.fn>;
  measureText: ReturnType<typeof vi.fn>;
  fillText: ReturnType<typeof vi.fn>;
}

export function createMockContext2d(): MockCanvasContext {
  const grad = { addColorStop: vi.fn() };
  return {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arcTo: vi.fn(),
    arc: vi.fn(),
    roundRect: vi.fn(),
    ellipse: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    setLineDash: vi.fn(),
    setTransform: vi.fn(),
    transform: vi.fn(),
    createRadialGradient: vi.fn(() => grad),
    createLinearGradient: vi.fn(() => grad),
    measureText: vi.fn((text: string) => ({
      width: text.length * 10,
      actualBoundingBoxAscent: 30,
      actualBoundingBoxDescent: 4,
    })),
    fillText: vi.fn(),
  };
}

export function installCanvasGetContextMock(ctx?: MockCanvasContext): MockCanvasContext {
  const mockCtx = ctx ?? createMockContext2d();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    ((type: string) => (type === '2d' ? mockCtx : null)) as unknown as typeof HTMLCanvasElement.prototype.getContext
  );
  return mockCtx;
}

export interface MockImageOptions {
  shouldFail?: (src: string) => boolean;
  naturalWidth?: number;
  naturalHeight?: number;
}

export function installMockImage(options: MockImageOptions = {}) {
  const created: Array<{
    src: string;
    complete: boolean;
    naturalWidth: number;
    naturalHeight: number;
    decoding: string;
    onload: (() => void) | null;
    onerror: ((err: Event) => void) | null;
  }> = [];

  class MockImage {
    private _src = '';
    complete = false;
    naturalWidth = options.naturalWidth ?? 1920;
    naturalHeight = options.naturalHeight ?? 1080;
    decoding = 'auto';
    onload: (() => void) | null = null;
    onerror: ((err: Event) => void) | null = null;

    constructor() {
      created.push(this as unknown as (typeof created)[number]);
    }

    get src(): string {
      return this._src;
    }

    set src(value: string) {
      this._src = value;
      queueMicrotask(() => {
        if (options.shouldFail?.(value)) {
          this.complete = false;
          this.onerror?.(new Event('error'));
        } else {
          this.complete = true;
          this.onload?.();
        }
      });
    }
  }

  vi.stubGlobal('Image', MockImage);
  return created;
}
