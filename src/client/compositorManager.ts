import { SceneCompositor } from '../engine/render/compositor';
import type { ThreeSceneCompositor } from '../engine/render/threeCompositor';
import { SCENES } from '../engine/traffic/scenes';
import type { SimulatorSettings, VehicleDefinition } from '../engine/types';

export type ThreeCompositorModule = typeof import('../engine/render/threeCompositor');

export interface CompositorManagerOptions {
  canvas2d: HTMLCanvasElement;
  canvas3d: HTMLCanvasElement;
  backdropImg: HTMLImageElement;
  getSettings: () => SimulatorSettings;
  getActiveFleet: () => VehicleDefinition[];
  onFallbackTo2d: (webglPermanent: boolean) => void;
  onCanvas3dReplaced: (freshCanvas: HTMLCanvasElement) => void;
  onAsyncReady: () => void;
  threeLoader?: () => Promise<ThreeCompositorModule>;
}

export class CompositorManager {
  private compositor2d: SceneCompositor;
  private compositor3d: ThreeSceneCompositor | null = null;
  private threeModule: ThreeCompositorModule | null = null;
  private threeLoadingPromise: Promise<ThreeCompositorModule | null> | null = null;
  private webglUnavailable = false;
  private renderModeSeq = 0;
  private canvas3d: HTMLCanvasElement;
  private ro: ResizeObserver | null = null;
  private canvasSizeCache = new WeakMap<HTMLCanvasElement, { width: number; height: number }>();
  private readonly threeLoader: () => Promise<ThreeCompositorModule>;

  constructor(private opts: CompositorManagerOptions) {
    this.canvas3d = opts.canvas3d;
    this.compositor2d = new SceneCompositor(opts.canvas2d);
    this.threeLoader = opts.threeLoader ?? (() => import('../engine/render/threeCompositor'));

    this.ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            for (const entry of entries) {
              if (entry.target instanceof HTMLCanvasElement) {
                this.canvasSizeCache.set(entry.target, {
                  width: entry.contentRect.width,
                  height: entry.contentRect.height,
                });
              }
            }
          })
        : null;
    this.ro?.observe(opts.canvas2d);
    this.ro?.observe(this.canvas3d);
  }

  public isWebglUnavailable(): boolean {
    return this.webglUnavailable;
  }

  public getCanvas3d(): HTMLCanvasElement {
    return this.canvas3d;
  }

  public getActiveCanvas(): HTMLCanvasElement {
    return this.opts.getSettings().renderMode === '3d' && !this.webglUnavailable
      ? this.canvas3d
      : this.opts.canvas2d;
  }

  public getViewportSize(canvas: HTMLCanvasElement): { width: number; height: number } {
    const cached = this.canvasSizeCache.get(canvas);
    return {
      width: cached?.width ?? canvas.clientWidth,
      height: cached?.height ?? canvas.clientHeight,
    };
  }

  private fallbackTo2d(permanent: boolean): void {
    if (permanent) this.webglUnavailable = true;
    const settings = this.opts.getSettings();
    settings.renderMode = '2.5d';
    this.opts.onFallbackTo2d(permanent);
    void this.compositor2d.preloadSceneAndFleet(
      SCENES[settings.sceneId],
      this.opts.getActiveFleet()
    );
  }

  public loadThreeModule(): Promise<ThreeCompositorModule | null> {
    if (this.threeModule) return Promise.resolve(this.threeModule);
    if (this.threeLoadingPromise) return this.threeLoadingPromise;
    this.threeLoadingPromise = this.threeLoader()
      .then((mod) => {
        this.threeModule = mod;
        return mod;
      })
      .catch(() => {
        // Transient network/chunk error: allow retry rather than permanently locking out WebGL
        this.threeLoadingPromise = null;
        this.fallbackTo2d(false);
        return null;
      });
    return this.threeLoadingPromise;
  }

  public disposeCompositor3d(): void {
    if (!this.compositor3d) return;
    this.compositor3d.dispose();
    this.compositor3d = null;
    // forceContextLoss() permanently poisons the canvas's WebGL context, so replace it with a fresh element
    const oldCanvas = this.canvas3d;
    const freshCanvas = oldCanvas.cloneNode(false) as HTMLCanvasElement;
    oldCanvas.replaceWith(freshCanvas);
    this.canvas3d = freshCanvas;
    this.ro?.unobserve(oldCanvas);
    this.ro?.observe(freshCanvas);
    this.opts.onCanvas3dReplaced(freshCanvas);
  }

  public recreateCanvas3dIfNeeded(): void {
    const settings = this.opts.getSettings();
    const desiredAntialias = this.threeModule
      ? this.threeModule.QUALITY_CONFIG[settings.quality].antialias
      : settings.quality !== 'low';
    if (this.compositor3d && this.compositor3d.antialiasEnabled !== desiredAntialias) {
      this.disposeCompositor3d();
    }
  }

  private ensureCompositor3dSync(): ThreeSceneCompositor | null {
    if (!this.threeModule || this.webglUnavailable) return null;
    this.recreateCanvas3dIfNeeded();
    if (!this.compositor3d) {
      try {
        this.compositor3d = new this.threeModule.ThreeSceneCompositor(
          this.canvas3d,
          this.opts.backdropImg,
          this.opts.getSettings().quality
        );
      } catch {
        this.fallbackTo2d(true);
        return null;
      }
    }
    return this.compositor3d;
  }

  public getActiveCompositor(): ThreeSceneCompositor | SceneCompositor {
    const settings = this.opts.getSettings();
    if (settings.renderMode === '3d' && !this.webglUnavailable) {
      const comp3d = this.ensureCompositor3dSync();
      if (comp3d) return comp3d;
      void this.loadThreeModule().then((mod) => {
        const cur = this.opts.getSettings();
        if (mod && cur.renderMode === '3d' && !this.webglUnavailable) {
          const ready = this.ensureCompositor3dSync();
          if (ready) {
            void ready.preloadSceneAndFleet(SCENES[cur.sceneId], this.opts.getActiveFleet());
            this.opts.onAsyncReady();
          }
        }
      });
    }
    return this.compositor2d;
  }

  public async resolveActiveCompositor(): Promise<ThreeSceneCompositor | SceneCompositor> {
    if (this.opts.getSettings().renderMode === '3d' && !this.webglUnavailable) {
      await this.loadThreeModule();
      const comp3d = this.ensureCompositor3dSync();
      if (comp3d) return comp3d;
    }
    return this.compositor2d;
  }

  public async switchRenderMode(requested: '2.5d' | '3d'): Promise<void> {
    if (requested === '3d' && this.webglUnavailable) return;
    const modeSeq = ++this.renderModeSeq;
    const settings = this.opts.getSettings();
    settings.renderMode = requested;
    if (requested === '2.5d') {
      this.disposeCompositor3d();
    } else {
      this.compositor2d.dispose();
    }
    const comp = await this.resolveActiveCompositor();
    if (modeSeq !== this.renderModeSeq) return;
    this.opts.onAsyncReady();
    await comp.preloadSceneAndFleet(SCENES[settings.sceneId], this.opts.getActiveFleet());
  }

  public dispose(): void {
    this.ro?.disconnect();
    this.ro = null;
    this.compositor2d.dispose();
    this.compositor3d?.dispose();
    this.compositor3d = null;
  }
}
