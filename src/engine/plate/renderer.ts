import type { GeneratedPlate, PlateSideBand } from './types';

function drawSideBand(
  ctx: CanvasRenderingContext2D,
  plate: GeneratedPlate,
  bandWidth: number,
  h: number
): boolean {
  const showGreenEv =
    plate.isElectric &&
    plate.countryCode === 'UK' &&
    !plate.isClassic &&
    plate.format !== 'uk-diplomatic';

  if (showGreenEv) {
    ctx.fillStyle = '#15803d';
    ctx.fillRect(0, 0, bandWidth, h);

    if (plate.sideBand === 'uk-union' || plate.sideBand === 'gb-union') {
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(h * 0.24)}px "Arial Narrow", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(plate.sideBand === 'gb-union' ? 'GB' : 'UK', bandWidth / 2, h * 0.72);
    }
    return true;
  }

  if (plate.sideBand === 'none' || plate.isClassic) {
    return false;
  }

  const bandColors: Record<Exclude<PlateSideBand, 'none'>, { bg: string; label: string; isEu: boolean }> = {
    'uk-union': { bg: '#1d4ed8', label: 'UK', isEu: false },
    'gb-union': { bg: '#1d4ed8', label: 'GB', isEu: false },
    'gb-eu': { bg: '#1d4ed8', label: 'GB', isEu: true },
    sco: { bg: '#005eb8', label: 'SCO', isEu: false },
    cym: { bg: '#15803d', label: 'CYM', isEu: false },
    'irl-eu': { bg: '#1d4ed8', label: 'IRL', isEu: true },
    'eu-fr': { bg: '#1d4ed8', label: 'F', isEu: true },
    'eu-de': { bg: '#1d4ed8', label: 'D', isEu: true },
    'eu-nl': { bg: '#1d4ed8', label: 'NL', isEu: true },
    'eu-pl': { bg: '#1d4ed8', label: 'PL', isEu: true },
    'eu-es': { bg: '#1d4ed8', label: 'E', isEu: true },
    'eu-be': { bg: '#1d4ed8', label: 'B', isEu: true },
  };

  const info = bandColors[plate.sideBand];
  ctx.fillStyle = info.bg;
  ctx.fillRect(0, 0, bandWidth, h);

  // Top emblem: EU stars ring or miniature Union/Saltire/Welsh bar
  const cx = bandWidth / 2;
  const cy = h * 0.3;
  if (info.isEu) {
    const r = bandWidth * 0.28;
    ctx.fillStyle = '#facc15';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, Math.max(1.2, h * 0.022), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (plate.sideBand === 'uk-union' || plate.sideBand === 'gb-union') {
    // Simplified crisp Union Flag
    const fw = bandWidth * 0.72;
    const fh = fw * 0.62;
    const fx = cx - fw / 2;
    const fy = cy - fh / 2;
    ctx.fillStyle = '#012169';
    ctx.fillRect(fx, fy, fw, fh);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, h * 0.045);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + fw, fy + fh);
    ctx.moveTo(fx + fw, fy);
    ctx.lineTo(fx, fy + fh);
    ctx.moveTo(cx, fy);
    ctx.lineTo(cx, fy + fh);
    ctx.moveTo(fx, cy);
    ctx.lineTo(fx + fw, cy);
    ctx.stroke();
    ctx.strokeStyle = '#c8102e';
    ctx.lineWidth = Math.max(1.2, h * 0.024);
    ctx.beginPath();
    ctx.moveTo(cx, fy);
    ctx.lineTo(cx, fy + fh);
    ctx.moveTo(fx, cy);
    ctx.lineTo(fx + fw, cy);
    ctx.stroke();
  } else if (plate.sideBand === 'sco') {
    const fw = bandWidth * 0.72;
    const fh = fw * 0.62;
    const fx = cx - fw / 2;
    const fy = cy - fh / 2;
    ctx.fillStyle = '#005eb8';
    ctx.fillRect(fx, fy, fw, fh);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, h * 0.04);
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + fw, fy + fh);
    ctx.moveTo(fx + fw, fy);
    ctx.lineTo(fx, fy + fh);
    ctx.stroke();
  }

  // Country code text
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(h * 0.24)}px "Arial Narrow", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(info.label, cx, h * 0.76);

  return true;
}

/**
 * Renders a crisp, realistic registration plate onto a Canvas2D element.
 */
export function renderPlateToCanvas(
  plate: GeneratedPlate,
  side: 'front' | 'rear',
  targetCanvas?: HTMLCanvasElement,
  width = 520,
  height = 112
): HTMLCanvasElement {
  const canvas = targetCanvas ?? document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const radius = Math.round(height * 0.09);
  const bg = side === 'front' ? plate.frontBg : plate.rearBg;

  ctx.clearRect(0, 0, width, height);

  // Rounded plate clipping path
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, radius);
  ctx.clip();

  // Base plate background
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle top sheen for realism
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, 'rgba(255,255,255,0.16)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.08)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Left side band
  const bandWidth = Math.round(width * 0.115);
  const hasBand = drawSideBand(ctx, plate, bandWidth, height);

  // Main text area
  const textLeft = hasBand ? bandWidth : 0;
  const textAreaWidth = width - textLeft;
  const textCenterX = textLeft + textAreaWidth / 2;

  ctx.fillStyle = plate.textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let mainCenterY = height * 0.5;
  let maxMainHeight = height * 0.72;

  // Optional Irish county name at top
  if (plate.topLabel) {
    const topSize = Math.round(height * 0.14);
    ctx.font = `700 ${topSize}px Arial, sans-serif`;
    ctx.fillText(plate.topLabel, textCenterX, height * 0.17, textAreaWidth * 0.9);
    mainCenterY = height * 0.59;
    maxMainHeight = height * 0.6;
  }

  // Main registration characters
  let fontSize = Math.round(maxMainHeight);
  const fontFamily = '"UKNumberPlate", "PlateCondensed", "Barlow Condensed", "Bahnschrift SemiBold Condensed", "Arial Narrow", "Impact", sans-serif';
  ctx.font = `700 ${fontSize}px ${fontFamily}`;
  // Set alphabetic baseline BEFORE measuring so actualBoundingBoxAscent/Descent are relative to the baseline
  ctx.textBaseline = 'alphabetic';

  const maxAllowedWidth = textAreaWidth * 0.9;
  const initialMetrics = ctx.measureText(plate.text);
  let metrics = initialMetrics;
  if (initialMetrics.width > maxAllowedWidth) {
    fontSize = Math.floor((fontSize * maxAllowedWidth) / initialMetrics.width);
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    metrics = ctx.measureText(plate.text);
  }

  // Optically centre glyphs using actual bounding-box metrics when supported
  const hasBoxMetrics =
    typeof metrics.actualBoundingBoxAscent === 'number' &&
    typeof metrics.actualBoundingBoxDescent === 'number' &&
    metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent > 0;
  if (hasBoxMetrics) {
    const drawY = mainCenterY + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
    ctx.fillText(plate.text, textCenterX, drawY);
  } else {
    ctx.textBaseline = 'middle';
    ctx.fillText(plate.text, textCenterX, mainCenterY);
  }
  ctx.restore();

  // Outer border
  ctx.strokeStyle = plate.isClassic ? 'rgba(255,255,255,0.3)' : 'rgba(15,23,42,0.45)';
  ctx.lineWidth = Math.max(2, Math.round(height * 0.025));
  ctx.beginPath();
  ctx.roundRect(1, 1, width - 2, height - 2, radius);
  ctx.stroke();

  return canvas;
}
