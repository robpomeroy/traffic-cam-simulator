import { versionedAssetUrl } from '../assets';
import { PlateCanvasPool } from '../plate/platePool';
import type {
  ActiveVehicle,
  PlateQuad,
  QualityTier,
  SceneDefinition,
  VehicleDefinition,
} from '../types';
import { drawPerspectiveQuad } from './homography';
import { QUALITY_CONFIG } from './quality';
import { tintSpriteWithMask } from './tinting';
import { computeLaneReferenceDepth, selectSpriteView } from './yawSelect';

export { QUALITY_CONFIG };

export class SceneCompositor {
  private imageCache = new Map<string, HTMLImageElement>();
  private tintedCache = new Map<string, HTMLCanvasElement>();
  private loadingPromises = new Map<string, Promise<HTMLImageElement>>();
  private failedUrls = new Set<string>();
  private platePool = new PlateCanvasPool();

  constructor(private canvas: HTMLCanvasElement) {}

  public dispose(): void {
    this.platePool.dispose();
    for (const c of this.tintedCache.values()) {
      c.width = 0;
      c.height = 0;
    }
    this.tintedCache.clear();
  }

  public hasBackdropError(scene: SceneDefinition): boolean {
    return this.failedUrls.has(scene.backdropSrc);
  }

  public async preloadSceneAndFleet(
    scene: SceneDefinition,
    fleet: VehicleDefinition[]
  ): Promise<void> {
    const priorityUrls = new Set<string>([scene.backdropSrc]);
    if (scene.occlusionSrc) priorityUrls.add(scene.occlusionSrc);
    const backgroundUrls = new Set<string>();
    const enqueueAngle = (
      target: Set<string>,
      a: { src: string; paintMaskSrc?: string; brakeOverlaySrc?: string }
    ) => {
      target.add(a.src);
      if (a.paintMaskSrc) target.add(a.paintMaskSrc);
      if (a.brakeOverlaySrc) target.add(a.brakeOverlaySrc);
    };
    const isCategoryAllowedInLane = (
      lane: SceneDefinition['lanes'][number],
      category: VehicleDefinition['category']
    ) => !lane.allowedCategories?.length || lane.allowedCategories.includes(category);

    const STARTER_POOL_LIMIT = 18;
    const laneRefDepthM = computeLaneReferenceDepth(scene.camera);
    let loadedVehicles = 0;
    for (const v of fleet) {
      // Skip vehicles whose category cannot spawn in any lane of this scene
      const allowedLanes = scene.lanes.filter((lane) => isCategoryAllowedInLane(lane, v.category));
      if (allowedLanes.length === 0) continue;
      const target = loadedVehicles < STARTER_POOL_LIMIT ? priorityUrls : backgroundUrls;
      loadedVehicles++;
      // Always preload 0° base views as guaranteed fallbacks
      enqueueAngle(target, v.front);
      enqueueAngle(target, v.rear);
      // Only preload yaw views reachable in lanes where this vehicle category can actually spawn
      for (const lane of allowedLanes) {
        const view = selectSpriteView(v, lane.direction, lane.lateralXM, laneRefDepthM, false);
        if (view.angle.yawDeg > 0) enqueueAngle(target, view.angle);
      }
    }
    await Promise.allSettled([...priorityUrls].map((u) => this.loadImage(u)));

    // Trickle-load remaining vehicles in the background so 100+ fleets never block startup
    if (backgroundUrls.size > 0) {
      const queue = [...backgroundUrls];
      const concurrency = 6;
      const worker = async () => {
        while (queue.length > 0) {
          const next = queue.shift();
          if (!next) return;
          try {
            await this.loadImage(next);
          } catch {
            // Failed URL is tracked in failedUrls; ignore and continue queue
          }
        }
      };
      void Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, () => worker()));
    }
  }

  private loadImage(src: string): Promise<HTMLImageElement> {
    const cached = this.imageCache.get(src);
    if (cached && cached.complete) return Promise.resolve(cached);

    const existing = this.loadingPromises.get(src);
    if (existing) return existing;

    const p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this.failedUrls.delete(src);
        this.imageCache.set(src, img);
        this.loadingPromises.delete(src);
        resolve(img);
      };
      img.onerror = (err) => {
        this.failedUrls.add(src);
        this.loadingPromises.delete(src);
        reject(err);
      };
      img.src = versionedAssetUrl(src);
    });
    this.loadingPromises.set(src, p);
    return p;
  }

  private getTintedSprite(
    img: HTMLImageElement,
    maskImg: HTMLImageElement | undefined,
    cacheKey: string,
    colorHex: string,
    allowRecolor: boolean
  ): HTMLImageElement | HTMLCanvasElement {
    if (!allowRecolor || !maskImg || !maskImg.complete || colorHex === '#cbd5e1' || colorHex === '#f8fafc') {
      return img;
    }

    const fullKey = `${cacheKey}:${colorHex}`;
    const existing = this.tintedCache.get(fullKey);
    if (existing) return existing;

    if (this.tintedCache.size > 40) {
      const firstKey = this.tintedCache.keys().next().value;
      if (firstKey) {
        const evicted = this.tintedCache.get(firstKey);
        if (evicted) {
          evicted.width = 0;
          evicted.height = 0;
        }
        this.tintedCache.delete(firstKey);
      }
    }

    const sprite = tintSpriteWithMask(img, maskImg, colorHex, allowRecolor);
    if (sprite instanceof HTMLCanvasElement) {
      this.tintedCache.set(fullKey, sprite);
    }
    return sprite;
  }

  public render(
    scene: SceneDefinition,
    vehicles: ActiveVehicle[],
    quality: QualityTier,
    selectedVehicleUid: number | null,
    drivingSideFlipped: boolean,
    plateScale = 1.35,
    viewport?: { width: number; height: number }
  ): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    const q = QUALITY_CONFIG[quality];
    const vwCss = viewport?.width || this.canvas.clientWidth || 1;
    const vhCss = viewport?.height || this.canvas.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, q.maxDpr);
    const targetW = Math.max(1, Math.round(vwCss * dpr));
    const targetH = Math.max(1, Math.round(vhCss * dpr));

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = q.smoothing;

    const backdrop = this.imageCache.get(scene.backdropSrc);
    const cw = this.canvas.width;
    const ch = this.canvas.height;

    ctx.clearRect(0, 0, cw, ch);

    let drawX = 0;
    let drawY = 0;
    let drawW = cw;
    let drawH = ch;

    if (backdrop && backdrop.complete) {
      const imgAspect = backdrop.naturalWidth / backdrop.naturalHeight;
      const viewAspect = cw / ch;
      if (viewAspect > imgAspect) {
        drawW = cw;
        drawH = cw / imgAspect;
        drawY = (ch - drawH) * 0.5;
      } else {
        drawH = ch;
        drawW = ch * imgAspect;
        drawX = (cw - drawW) * 0.5;
      }

      ctx.save();
      if (drivingSideFlipped) {
        ctx.translate(cw, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(backdrop, cw - drawX - drawW, drawY, drawW, drawH);
      } else {
        ctx.drawImage(backdrop, drawX, drawY, drawW, drawH);
      }
      ctx.restore();
    }

    // Prune exited vehicles from the plate canvas pool
    this.platePool.prune(new Set(vehicles.map((v) => v.uid)));

    // Sort back-to-front by 3D depth (largest depthZM first)
    const sorted = [...vehicles].sort((a, b) => b.depthZM - a.depthZM);
    const laneRefDepthM = computeLaneReferenceDepth(scene.camera);

    for (const v of sorted) {
      if (v.opacity <= 0.01) {
        v.screenRect = { x: 0, y: 0, w: 0, h: 0 };
        continue;
      }

      const view = selectSpriteView(v.def, v.direction, v.lateralXM, laneRefDepthM, v.flipX);
      let angle = view.angle;
      let flipX = view.flipX;
      let cacheKeySuffix = view.cacheKeySuffix;
      let rawImg = this.imageCache.get(angle.src);
      // If an optional yaw sprite failed to load, fall back to the straight-on base view
      if ((!rawImg || !rawImg.complete) && angle.yawDeg > 0) {
        const base = v.direction === 'approaching' ? v.def.front : v.def.rear;
        angle = { ...base, yawDeg: 0, widthScale: 1 };
        flipX = v.flipX;
        cacheKeySuffix = `${v.direction}:0`;
        rawImg = this.imageCache.get(angle.src);
      }
      if (!rawImg || !rawImg.complete) {
        if (!this.failedUrls.has(angle.src)) {
          void this.loadImage(angle.src).catch(() => {});
        }
        v.screenRect = { x: 0, y: 0, w: 0, h: 0 };
        continue;
      }

      const maskImg = angle.paintMaskSrc ? this.imageCache.get(angle.paintMaskSrc) : undefined;
      const sprite = this.getTintedSprite(
        rawImg,
        maskImg,
        `${v.def.id}:${cacheKeySuffix}`,
        v.colorHex,
        v.def.allowRecolor
      );

      const vw = v.widthNorm * drawW * (angle.widthScale ?? 1);
      const vh = vw * (angle.height / angle.width);

      // Shift v.x by (1 - 2*vpX) when the backdrop is mirrored so the vanishing point aligns
      // without re-negating the lane offset that TrafficSimulation already flipped.
      const screenXNorm = drivingSideFlipped ? v.x + (1 - 2 * scene.camera.vpX) : v.x;
      const cx = drawX + screenXNorm * drawW;
      const by = drawY + v.y * drawH;
      // Center sprites on the lane x coordinate to stay aligned with contact shadows and road markings.
      const vx = cx - vw * 0.5;
      const vy = by - vh;

      v.screenRect = {
        x: vx / dpr,
        y: vy / dpr,
        w: vw / dpr,
        h: vh / dpr,
      };

      ctx.save();
      ctx.globalAlpha = v.opacity;

      // Ground contact shadow (tilts along the tyre line for angled multi-yaw sprites so cars never float)
      const yawNorm = Math.min(1, angle.yawDeg / 20);
      const shadowCy = by - vh * (0.015 + yawNorm * 0.055);
      const shadowTiltRad =
        angle.yawDeg > 0 ? ((flipX ? -1 : 1) * angle.yawDeg * 0.42 * Math.PI) / 180 : 0;

      ctx.save();
      ctx.translate(cx, shadowCy);
      if (shadowTiltRad !== 0) ctx.rotate(shadowTiltRad);
      const shadowGrad = ctx.createRadialGradient(0, 0, vw * 0.1, 0, 0, vw * 0.42);
      shadowGrad.addColorStop(0, 'rgba(10, 15, 28, 0.68)');
      shadowGrad.addColorStop(0.65, 'rgba(10, 15, 28, 0.3)');
      shadowGrad.addColorStop(1, 'rgba(10, 15, 28, 0)');
      ctx.fillStyle = shadowGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, vw * 0.42, vh * (angle.yawDeg > 0 ? 0.036 : 0.042), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Subtle dark contact patches directly under left & right tyres for straight-on sprites
      if (angle.yawDeg === 0) {
        ctx.fillStyle = 'rgba(10, 15, 28, 0.55)';
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(cx + side * vw * 0.33, by - vh * 0.01, vw * 0.09, vh * 0.018, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Selection highlight ring
      if (v.uid === selectedVehicleUid) {
        ctx.save();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = Math.max(2, 3 * dpr);
        ctx.setLineDash([8 * dpr, 6 * dpr]);
        ctx.strokeRect(vx - 4 * dpr, vy - 4 * dpr, vw + 8 * dpr, vh + 8 * dpr);
        ctx.restore();
      }

      // Draw vehicle sprite
      ctx.save();
      if (flipX) {
        ctx.translate(vx + vw, vy);
        ctx.scale(-1, 1);
        ctx.drawImage(sprite, 0, 0, vw, vh);
      } else {
        ctx.drawImage(sprite, vx, vy, vw, vh);
      }
      ctx.restore();

      // Pixel-exact taillight brake overlay
      if (v.brakeIntensity > 0.02 && v.direction === 'departing' && angle.brakeOverlaySrc) {
        const brakeImg = this.imageCache.get(angle.brakeOverlaySrc);
        if (brakeImg && brakeImg.complete) {
          ctx.save();
          ctx.globalAlpha = v.opacity * v.brakeIntensity;
          if (flipX) {
            ctx.translate(vx + vw, vy);
            ctx.scale(-1, 1);
            ctx.drawImage(brakeImg, 0, 0, vw, vh);
          } else {
            ctx.drawImage(brakeImg, vx, vy, vw, vh);
          }
          ctx.restore();
        }
      }

      // Perspective-warped number plate (never mirrored!)
      const plateCanvas = this.platePool.getOrRender(v);
      const qDef = angle.plateQuad;

      const mapPt = ([nx, ny]: [number, number]): [number, number] => [
        vx + (flipX ? 1 - nx : nx) * vw,
        vy + ny * vh,
      ];

      const screenQuad: PlateQuad = flipX
        ? {
            tl: mapPt(qDef.tr),
            tr: mapPt(qDef.tl),
            br: mapPt(qDef.bl),
            bl: mapPt(qDef.br),
          }
        : {
            tl: mapPt(qDef.tl),
            tr: mapPt(qDef.tr),
            br: mapPt(qDef.br),
            bl: mapPt(qDef.bl),
          };

      if (plateScale !== 1) {
        const qcx = (screenQuad.tl[0] + screenQuad.tr[0] + screenQuad.br[0] + screenQuad.bl[0]) / 4;
        const qcy = (screenQuad.tl[1] + screenQuad.tr[1] + screenQuad.br[1] + screenQuad.bl[1]) / 4;
        const scalePt = (p: [number, number]): [number, number] => [
          qcx + (p[0] - qcx) * plateScale,
          qcy + (p[1] - qcy) * plateScale,
        ];
        screenQuad.tl = scalePt(screenQuad.tl);
        screenQuad.tr = scalePt(screenQuad.tr);
        screenQuad.br = scalePt(screenQuad.br);
        screenQuad.bl = scalePt(screenQuad.bl);
      }

      if (plateCanvas) {
        drawPerspectiveQuad(ctx, plateCanvas, screenQuad, 4, 2);
      }
      ctx.restore();
    }

    // Optional foreground occlusion layer (e.g. Belisha beacons, lampposts) drawn over vehicles
    if (scene.occlusionSrc) {
      const occ = this.imageCache.get(scene.occlusionSrc);
      if (occ && occ.complete) {
        ctx.save();
        if (drivingSideFlipped) {
          ctx.translate(cw, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(occ, cw - drawX - drawW, drawY, drawW, drawH);
        } else {
          ctx.drawImage(occ, drawX, drawY, drawW, drawH);
        }
        ctx.restore();
      }
    }
  }
}
