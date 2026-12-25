import type { PlateQuad } from '../types';

/**
 * Draws a source canvas (e.g., 520x112 plate) warped onto an arbitrary 4-corner
 * screen-space quad using a subdivided affine triangle mesh in Canvas2D.
 * Subdividing into 6x2 quads (24 triangles) gives smooth, razor-sharp perspective
 * without needing WebGL shaders.
 */
export function drawPerspectiveQuad(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  quad: PlateQuad,
  cols = 6,
  rows = 2
): void {
  const sw = src.width;
  const sh = src.height;
  if (sw === 0 || sh === 0) return;

  // Fast path: when a distant plate is small on screen, use a single affine transform
  // (mapping TL, TR, BL) instead of 16 clipped triangles so rotation & shear stay exact.
  const topW = Math.hypot(quad.tr[0] - quad.tl[0], quad.tr[1] - quad.tl[1]);
  const botW = Math.hypot(quad.br[0] - quad.bl[0], quad.br[1] - quad.bl[1]);
  if (Math.max(topW, botW) < 40) {
    const m11 = (quad.tr[0] - quad.tl[0]) / sw;
    const m12 = (quad.tr[1] - quad.tl[1]) / sw;
    const m21 = (quad.bl[0] - quad.tl[0]) / sh;
    const m22 = (quad.bl[1] - quad.tl[1]) / sh;
    ctx.save();
    ctx.transform(m11, m12, m21, m22, quad.tl[0], quad.tl[1]);
    ctx.drawImage(src, 0, 0);
    ctx.restore();
    return;
  }

  const bilerp = (u: number, v: number): [number, number] => {
    const topX = quad.tl[0] + (quad.tr[0] - quad.tl[0]) * u;
    const topY = quad.tl[1] + (quad.tr[1] - quad.tl[1]) * u;
    const botX = quad.bl[0] + (quad.br[0] - quad.bl[0]) * u;
    const botY = quad.bl[1] + (quad.br[1] - quad.bl[1]) * u;
    return [topX + (botX - topX) * v, topY + (botY - topY) * v];
  };

  for (let r = 0; r < rows; r++) {
    const v0 = r / rows;
    const v1 = (r + 1) / rows;
    for (let c = 0; c < cols; c++) {
      const u0 = c / cols;
      const u1 = (c + 1) / cols;

      const p00 = bilerp(u0, v0);
      const p10 = bilerp(u1, v0);
      const p11 = bilerp(u1, v1);
      const p01 = bilerp(u0, v1);

      const sx0 = u0 * sw;
      const sy0 = v0 * sh;
      const sx1 = u1 * sw;
      const sy1 = v1 * sh;

      drawTexturedTriangle(ctx, src, sx0, sy0, sx1, sy0, sx1, sy1, p00[0], p00[1], p10[0], p10[1], p11[0], p11[1]);
      drawTexturedTriangle(ctx, src, sx0, sy0, sx1, sy1, sx0, sy1, p00[0], p00[1], p11[0], p11[1], p01[0], p01[1]);
    }
  }
}

function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  sx0: number,
  sy0: number,
  sx1: number,
  sy1: number,
  sx2: number,
  sy2: number,
  dx0: number,
  dy0: number,
  dx1: number,
  dy1: number,
  dx2: number,
  dy2: number
): void {
  ctx.save();
  ctx.beginPath();
  // Slightly expand clip outward from centroid (~0.5px) to eliminate anti-aliased hairline seams
  const cx = (dx0 + dx1 + dx2) / 3;
  const cy = (dy0 + dy1 + dy2) / 3;
  const expand = (x: number, y: number): [number, number] => {
    const vx = x - cx;
    const vy = y - cy;
    const len = Math.hypot(vx, vy) || 1;
    return [x + (vx / len) * 0.5, y + (vy / len) * 0.5];
  };
  const e0 = expand(dx0, dy0);
  const e1 = expand(dx1, dy1);
  const e2 = expand(dx2, dy2);
  ctx.moveTo(e0[0], e0[1]);
  ctx.lineTo(e1[0], e1[1]);
  ctx.lineTo(e2[0], e2[1]);
  ctx.closePath();
  ctx.clip();

  const denom = sx0 * (sy2 - sy1) - sx1 * sy2 + sx2 * sy1 + (sx1 - sx2) * sy0;
  if (Math.abs(denom) < 1e-6) {
    ctx.restore();
    return;
  }

  const m11 = -(sy0 * (dx2 - dx1) - sy1 * dx2 + sy2 * dx1 + (sy1 - sy2) * dx0) / denom;
  const m12 = (sy1 * dy2 + sy0 * (dy1 - dy2) - sy2 * dy1 + (sy2 - sy1) * dy0) / denom;
  const m21 = (sx0 * (dx2 - dx1) - sx1 * dx2 + sx2 * dx1 + (sx1 - sx2) * dx0) / denom;
  const m22 = -(sx1 * dy2 + sx0 * (dy1 - dy2) - sx2 * dy1 + (sx2 - sx1) * dy0) / denom;
  const dx = (sx0 * (sy2 * dx1 - sy1 * dx2) + sy0 * (sx1 * dx2 - sx2 * dx1) + (sx2 * sy1 - sx1 * sy2) * dx0) / denom;
  const dy = (sx0 * (sy2 * dy1 - sy1 * dy2) + sy0 * (sx1 * dy2 - sx2 * dy1) + (sx2 * sy1 - sx1 * sy2) * dy0) / denom;

  ctx.transform(m11, m12, m21, m22, dx, dy);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}
