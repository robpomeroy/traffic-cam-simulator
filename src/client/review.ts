import { versionedAssetUrl } from '../engine/assets';
import { generatePlate } from '../engine/plate/generator';
import { renderPlateToCanvas } from '../engine/plate/renderer';
import { drawPerspectiveQuad } from '../engine/render/homography';
import { tintSpriteWithMask } from '../engine/render/tinting';
import type { PlateQuad, VehicleDefinition } from '../engine/types';
import { isValidVehicleDefinition, loadExtendedFleet, UK_VEHICLE_CATALOG } from '../engine/vehicles/catalog';

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(src: string): Promise<HTMLImageElement | null> {
  const existing = imageCache.get(src);
  if (existing) return existing;
  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      imageCache.delete(src);
      resolve(null);
    };
    img.src = versionedAssetUrl(src);
  });
  imageCache.set(src, p);
  return p;
}

export async function initReviewPage(): Promise<void> {
  const grid = document.getElementById('review-grid')!;
  const countLabel = document.getElementById('review-count')!;
  const colorSelect = document.getElementById('review-color') as HTMLSelectElement;
  const yawSelect = document.getElementById('review-yaw') as HTMLSelectElement | null;
  const mirrorCheck = document.getElementById('review-mirror') as HTMLInputElement | null;
  const brakesCheck = document.getElementById('review-brakes') as HTMLInputElement;

  const backdrop = await loadImage('/assets/scenes/abbey-road.webp');
  const fleet = await loadExtendedFleet();

  // Also check for optional candidates.json
  let candidates: VehicleDefinition[] = [];
  try {
    const res = await fetch(versionedAssetUrl('/assets/vehicles/candidates.json'));
    if (res.ok) {
      const raw: unknown = await res.json();
      if (Array.isArray(raw)) {
        candidates = raw.filter(isValidVehicleDefinition);
      }
    }
  } catch {
    // Ignore if no candidates.json exists
  }

  const builtInById = new Map(UK_VEHICLE_CATALOG.map((v) => [v.id, v]));
  const combined = new Map<string, { def: VehicleDefinition; source: string }>();
  for (const v of UK_VEHICLE_CATALOG) combined.set(v.id, { def: v, source: 'Built-in Fleet' });
  for (const v of fleet) {
    if (builtInById.get(v.id) !== v) {
      combined.set(v.id, { def: v, source: 'fleet.json' });
    }
  }
  for (const v of candidates) {
    combined.set(v.id, { def: v, source: 'Candidate' });
  }

  const samplePlate = generatePlate({
    now: new Date(),
    forceFormat: 'gb-current',
    isElectric: false,
  });
  const frontPlateCanvas = renderPlateToCanvas(samplePlate, 'front', undefined, 640, 140);
  const rearPlateCanvas = renderPlateToCanvas(samplePlate, 'rear', undefined, 640, 140);

  const items = [...combined.values()];
  countLabel.textContent = `${items.length} vehicle(s) loaded`;

  let renderSeq = 0;

  async function renderAllCards(): Promise<void> {
    const seq = ++renderSeq;
    const colorHex = colorSelect.value;
    const targetYaw = Number(yawSelect?.value ?? 0);
    const mirrorLeft = Boolean(mirrorCheck?.checked);
    const showBrakes = brakesCheck.checked;
    const fragment = document.createDocumentFragment();
    const cards = await Promise.all(
      items.map(async ({ def, source }) => {
        const card = document.createElement('article');
        card.className = 'review-card';

      const header = document.createElement('div');
      header.className = 'card-header';
      const headerBody = document.createElement('div');
      const titleEl = document.createElement('h2');
      titleEl.textContent = String(def.makeModel);

      const metaEl = document.createElement('p');
      metaEl.className = 'card-meta';
      const idCode = document.createElement('code');
      idCode.textContent = String(def.id);
      const sourceStrong = document.createElement('strong');
      sourceStrong.textContent = source;
      const rev = (def as VehicleDefinition & { revision?: string }).revision;
      metaEl.append(
        idCode,
        document.createTextNode(
          ` · ${def.widthMetres}m · ${def.allowRecolor ? 'Recolourable' : 'Fixed colour'} · `
        ),
        sourceStrong,
        ...(rev ? [document.createTextNode(` · rev ${rev}`)] : [])
      );
      headerBody.append(titleEl, metaEl);
      header.appendChild(headerBody);

      if (source === 'Candidate') {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.textContent = 'Copy inspected JSON';
        copyBtn.style.cssText =
          'background:#1e293b;color:#facc15;border:1px solid rgba(250,204,21,0.45);border-radius:0.5rem;padding:0.35rem 0.7rem;cursor:pointer;font-weight:600;';
        copyBtn.addEventListener('click', async () => {
          const payload = JSON.stringify(def, null, 2);
          try {
            if (!navigator.clipboard?.writeText) {
              throw new Error('Clipboard API unavailable');
            }
            await navigator.clipboard.writeText(payload);
            copyBtn.textContent = 'Copied!';
          } catch {
            copyBtn.textContent = 'Copy failed';
            window.prompt('Copy inspected JSON manually:', payload);
          }
          setTimeout(() => {
            copyBtn.textContent = 'Copy inspected JSON';
          }, 1800);
        });
        header.appendChild(copyBtn);
      }

      const previews = document.createElement('div');
      previews.className = 'preview-pair';

      const frontCanvas = document.createElement('canvas');
      frontCanvas.width = 480;
      frontCanvas.height = 300;
      const rearCanvas = document.createElement('canvas');
      rearCanvas.width = 480;
      rearCanvas.height = 300;

      previews.append(frontCanvas, rearCanvas);
      card.append(header, previews);

      const pickAngle = (
        base: VehicleDefinition['front'],
        extras?: VehicleDefinition['frontViews']
      ) => {
        const baseCandidate = { ...base, yawDeg: 0, widthScale: 1 };
        if (targetYaw === 0 || !extras || extras.length === 0) {
          return baseCandidate;
        }
        return [baseCandidate, ...extras].reduce((best, cur) =>
          Math.abs(cur.yawDeg - targetYaw) < Math.abs(best.yawDeg - targetYaw) ? cur : best
        );
      };
      const fAngle = pickAngle(def.front, def.frontViews);
      const rAngle = pickAngle(def.rear, def.rearViews);

      // Load images & draw
      const [fImg, fMask, rImg, rMask, rBrakes] = await Promise.all([
        loadImage(fAngle.src),
        fAngle.paintMaskSrc ? loadImage(fAngle.paintMaskSrc) : Promise.resolve(null),
        loadImage(rAngle.src),
        rAngle.paintMaskSrc ? loadImage(rAngle.paintMaskSrc) : Promise.resolve(null),
        rAngle.brakeOverlaySrc ? loadImage(rAngle.brakeOverlaySrc) : Promise.resolve(null),
      ]);

      if (seq !== renderSeq) return null;
      drawLanePreview(frontCanvas, backdrop, fImg, fMask, null, fAngle.plateQuad, frontPlateCanvas, colorHex, def.allowRecolor, 'front', false, fAngle.yawDeg > 0 && mirrorLeft, fAngle.widthScale ?? 1);
      drawLanePreview(rearCanvas, backdrop, rImg, rMask, rBrakes, rAngle.plateQuad, rearPlateCanvas, colorHex, def.allowRecolor, 'rear', showBrakes, rAngle.yawDeg > 0 && mirrorLeft, rAngle.widthScale ?? 1);
      return card;
      })
    );

    if (seq !== renderSeq) return;
    for (const card of cards) {
      if (card) fragment.appendChild(card);
    }
    grid.replaceChildren(fragment);
  }

  colorSelect.addEventListener('change', () => { renderAllCards(); });
  yawSelect?.addEventListener('change', () => { renderAllCards(); });
  mirrorCheck?.addEventListener('change', () => { renderAllCards(); });
  brakesCheck.addEventListener('change', () => { renderAllCards(); });

  await renderAllCards();
}

function drawLanePreview(
  canvas: HTMLCanvasElement,
  backdrop: HTMLImageElement | null,
  spriteImg: HTMLImageElement | null,
  maskImg: HTMLImageElement | null,
  brakeImg: HTMLImageElement | null,
  plateQuadDef: PlateQuad,
  plateCanvas: HTMLCanvasElement,
  colorHex: string,
  allowRecolor: boolean,
  side: 'front' | 'rear',
  showBrakes: boolean,
  flipX = false,
  widthScale = 1
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const cw = canvas.width;
  const ch = canvas.height;
  ctx.clearRect(0, 0, cw, ch);

  if (backdrop) {
    // Crop Abbey Road right lane (front) or left lane (rear)
    const sx = side === 'front' ? 920 : 280;
    const sy = 420;
    const sw = 720;
    const sh = 450;
    ctx.drawImage(backdrop, sx, sy, sw, sh, 0, 0, cw, ch);
  } else {
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 0, cw, ch);
  }

  if (!spriteImg) {
    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText('Missing sprite', 20, 40);
    return;
  }

  const tinted = tintSpriteWithMask(spriteImg, maskImg, colorHex, allowRecolor);
  const maxW = cw * 0.88;
  const maxH = ch * 0.8;
  const refW = cw * 0.56;
  const refH = ch * 0.72;
  const baseScale = Math.min(refW / spriteImg.naturalWidth, refH / spriteImg.naturalHeight);
  const desiredW = spriteImg.naturalWidth * baseScale * widthScale;
  const desiredH = desiredW * (spriteImg.naturalHeight / spriteImg.naturalWidth);
  // Fit cleanly inside the preview canvas while preserving the un-clamped widthScale ratio whenever room allows
  const fit = Math.min(1, maxW / desiredW, maxH / desiredH);
  const vw = desiredW * fit;
  const vh = desiredH * fit;
  const vx = cw / 2 - vw * 0.5;
  const by = ch * 0.88;
  const vy = by - vh;

  // Tight ground contact shadow
  ctx.save();
  const grad = ctx.createRadialGradient(cw / 2, by - vh * 0.015, vw * 0.1, cw / 2, by - vh * 0.015, vw * 0.43);
  grad.addColorStop(0, 'rgba(10, 15, 28, 0.72)');
  grad.addColorStop(0.65, 'rgba(10, 15, 28, 0.35)');
  grad.addColorStop(1, 'rgba(10, 15, 28, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(cw / 2, by - vh * 0.012, vw * 0.43, vh * 0.042, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  if (flipX) {
    ctx.translate(vx + vw, vy);
    ctx.scale(-1, 1);
    ctx.drawImage(tinted, 0, 0, vw, vh);
  } else {
    ctx.drawImage(tinted, vx, vy, vw, vh);
  }
  ctx.restore();

  if (showBrakes && brakeImg) {
    ctx.save();
    if (flipX) {
      ctx.translate(vx + vw, vy);
      ctx.scale(-1, 1);
      ctx.drawImage(brakeImg, 0, 0, vw, vh);
    } else {
      ctx.drawImage(brakeImg, vx, vy, vw, vh);
    }
    ctx.restore();
  }

  const mapPt = ([nx, ny]: [number, number]): [number, number] => [
    vx + (flipX ? 1 - nx : nx) * vw,
    vy + ny * vh,
  ];
  const quad: PlateQuad = flipX
    ? {
        tl: mapPt(plateQuadDef.tr),
        tr: mapPt(plateQuadDef.tl),
        br: mapPt(plateQuadDef.bl),
        bl: mapPt(plateQuadDef.br),
      }
    : {
        tl: mapPt(plateQuadDef.tl),
        tr: mapPt(plateQuadDef.tr),
        br: mapPt(plateQuadDef.br),
        bl: mapPt(plateQuadDef.bl),
      };
  drawPerspectiveQuad(ctx, plateCanvas, quad, 4, 2);

  // Label badge
  ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
  ctx.fillRect(10, 10, 74, 24);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.fillText(side.toUpperCase(), 22, 26);
}
