/**
 * Shared GPU-accelerated Canvas2D sprite tinting using compositing modes
 * (no synchronous getImageData/putImageData CPU pixel loops).
 */
export function tintSpriteWithMask(
  img: HTMLImageElement,
  maskImg: HTMLImageElement | null | undefined,
  colorHex: string,
  allowRecolor: boolean
): HTMLImageElement | HTMLCanvasElement {
  if (!allowRecolor || !maskImg || !maskImg.complete || colorHex === '#cbd5e1' || colorHex === '#f8fafc') {
    return img;
  }

  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (w <= 0 || h <= 0) return img;

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d');
  if (!octx) return img;

  // Build tinted paint layer masked strictly to the body-paint alpha mask
  const tintLayer = document.createElement('canvas');
  tintLayer.width = w;
  tintLayer.height = h;
  const tctx = tintLayer.getContext('2d');
  if (!tctx) {
    out.width = 0;
    out.height = 0;
    return img;
  }

  tctx.drawImage(maskImg, 0, 0, w, h);
  tctx.globalCompositeOperation = 'source-in';
  tctx.fillStyle = colorHex;
  tctx.fillRect(0, 0, w, h);

  // Composite base vehicle + multiplied tint layer, then clip strictly back to base alpha
  // so anti-aliased mask edges never bleed coloured fringes onto transparent pixels.
  octx.drawImage(img, 0, 0, w, h);
  octx.globalCompositeOperation = 'multiply';
  octx.drawImage(tintLayer, 0, 0, w, h);
  octx.globalCompositeOperation = 'destination-in';
  octx.drawImage(img, 0, 0, w, h);
  octx.globalCompositeOperation = 'source-over';

  // Immediately release temporary mask layer backing store
  tintLayer.width = 0;
  tintLayer.height = 0;

  return out;
}
