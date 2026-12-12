/**
 * Shared procedural Canvas 2D cartoon drawing primitives for AMPHIBER-GO (Phase 0.4B).
 *
 * Art direction: "Bioluminescent Storybook Cartoon"
 * - Crisp dark ink outlines + luminous translucent inner fills so silhouettes stay readable
 *   across all four underwater biome palettes and over active sonar waves.
 * - Zero per-frame array/object/closure allocations.
 * - Zero expensive shadowBlur or filter operations.
 * - Uses core Canvas 2D primitives (moveTo, lineTo, quadraticCurveTo, bezierCurveTo, arc, gradients).
 */

export type ColorTriple = readonly [number, number, number];

export interface BiomeArtPalette {
  readonly bgTop?: ColorTriple;
  readonly bgBottom?: ColorTriple;
  readonly wall?: ColorTriple;
  readonly accent?: ColorTriple;
  readonly hazard?: ColorTriple;
  readonly current?: ColorTriple;
}

export const FALLBACK_ART_PALETTE: Readonly<{
  readonly bgTop: ColorTriple;
  readonly bgBottom: ColorTriple;
  readonly wall: ColorTriple;
  readonly accent: ColorTriple;
  readonly hazard: ColorTriple;
  readonly current: ColorTriple;
}> = Object.freeze({
  bgTop: [2, 9, 18] as const,
  bgBottom: [5, 24, 34] as const,
  wall: [56, 242, 255] as const,
  accent: [94, 255, 194] as const,
  hazard: [240, 110, 255] as const,
  current: [82, 232, 255] as const
});

const TWO_PI = Math.PI * 2;
const ELLIPSE_KAPPA = 0.55228475;

export function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function clampRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function lerpScalar(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function safeColorTriple(
  color: ColorTriple | undefined | null,
  fallback: ColorTriple
): ColorTriple {
  if (
    color &&
    color.length >= 3 &&
    Number.isFinite(color[0]) &&
    Number.isFinite(color[1]) &&
    Number.isFinite(color[2])
  ) {
    return color;
  }
  return fallback;
}

/**
 * Formats an RGB triple + alpha into a Canvas rgba(...) string with zero intermediate allocations.
 */
export function rgbToRgba(rgb: ColorTriple, alpha: number): string {
  const a = clamp01(alpha);
  const r = Math.round(clampRange(rgb[0], 0, 255));
  const g = Math.round(clampRange(rgb[1], 0, 255));
  const b = Math.round(clampRange(rgb[2], 0, 255));
  return `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

/**
 * Blends two RGB triples by factor `t` (0..1) and returns an rgba(...) string without allocating arrays.
 */
export function blendRgbRgba(
  a: ColorTriple,
  b: ColorTriple,
  t: number,
  alpha: number
): string {
  const k = clamp01(t);
  const r = Math.round(clampRange(a[0] + (b[0] - a[0]) * k, 0, 255));
  const g = Math.round(clampRange(a[1] + (b[1] - a[1]) * k, 0, 255));
  const bl = Math.round(clampRange(a[2] + (b[2] - a[2]) * k, 0, 255));
  return `rgba(${r},${g},${bl},${clamp01(alpha).toFixed(3)})`;
}

/**
 * Traces a smooth closed ellipse using 4 cubic Bezier segments so stroke widths remain uniform
 * and no non-standard ellipse API is required.
 */
export function traceEllipsePath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number
): void {
  const safeRx = Math.max(0.1, rx);
  const safeRy = Math.max(0.1, ry);
  const kx = safeRx * ELLIPSE_KAPPA;
  const ky = safeRy * ELLIPSE_KAPPA;

  ctx.beginPath();
  ctx.moveTo(cx, cy - safeRy);
  ctx.bezierCurveTo(cx + kx, cy - safeRy, cx + safeRx, cy - ky, cx + safeRx, cy);
  ctx.bezierCurveTo(cx + safeRx, cy + ky, cx + kx, cy + safeRy, cx, cy + safeRy);
  ctx.bezierCurveTo(cx - kx, cy + safeRy, cx - safeRx, cy + ky, cx - safeRx, cy);
  ctx.bezierCurveTo(cx - safeRx, cy - ky, cx - kx, cy - safeRy, cx, cy - safeRy);
  ctx.closePath();
}

/**
 * Draws a restrained, smooth radial bioluminescent halo behind a character or hazard
 * without washing out its cartoon silhouette outline.
 */
export function drawBiolumHalo(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  innerRadius: number,
  outerRadius: number,
  rgb: ColorTriple,
  coreAlpha: number,
  midAlpha: number
): void {
  const safeOuter = Math.max(2, outerRadius);
  const safeInner = Math.max(0.5, Math.min(innerRadius, safeOuter - 1));
  const grad = ctx.createRadialGradient(x, y, safeInner, x, y, safeOuter);
  grad.addColorStop(0, rgbToRgba(rgb, coreAlpha));
  grad.addColorStop(0.5, rgbToRgba(rgb, midAlpha));
  grad.addColorStop(1, rgbToRgba(rgb, 0));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, safeOuter, 0, TWO_PI);
  ctx.fill();
}

/**
 * Draws a smooth waving strand (cilia, tentacle, or fin filament) with an optional luminous tip bead.
 */
export function drawWavingStrand(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cpx: number,
  cpy: number,
  x1: number,
  y1: number,
  lineWidth: number,
  strokeStyle: string,
  tipRadius: number,
  tipFillStyle?: string
): void {
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cpx, cpy, x1, y1);
  ctx.stroke();

  if (tipRadius > 0 && tipFillStyle) {
    ctx.fillStyle = tipFillStyle;
    ctx.beginPath();
    ctx.arc(x1, y1, tipRadius, 0, TWO_PI);
    ctx.fill();
  }
}

/**
 * Draws an expressive storybook cartoon eye:
 * - High-contrast luminous white sclera with crisp dark ink outline
 * - Colored iris halo + deep pupil shifted by gaze offsets
 * - Dual glossy catchlight dots for instant readability at mobile scale
 * - Optional top/bottom eyelid drapes for smug, sleepy, nervous, or blinking states
 */
export function drawCartoonEye(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  gazeX: number,
  gazeY: number,
  pupilScale: number,
  lidTopRatio: number,
  lidBottomRatio: number,
  outlineColor: string,
  irisColor: string,
  lidColor: string,
  alpha: number
): void {
  const safeAlpha = clamp01(alpha);
  if (safeAlpha <= 0.01) return;

  const safeRx = Math.max(1.2, rx);
  const safeRy = Math.max(1.2, ry);
  const topLid = clampRange(lidTopRatio, 0, 0.95);
  const botLid = clampRange(lidBottomRatio, 0, 0.75);

  // Full blink / closed-lid fast path (clean smiling/relaxed arc)
  if (topLid + botLid >= 0.92) {
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = Math.max(1.4, safeRx * 0.36);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - safeRx * 0.85, cy + safeRy * 0.08);
    ctx.quadraticCurveTo(cx, cy + safeRy * 0.45, cx + safeRx * 0.85, cy + safeRy * 0.08);
    ctx.stroke();
    return;
  }

  // 1. Bright sclera fill
  traceEllipsePath(ctx, cx, cy, safeRx, safeRy);
  ctx.fillStyle = `rgba(248,254,255,${safeAlpha.toFixed(3)})`;
  ctx.fill();

  // 2. Iris & pupil clamped safely inside the visible eye opening
  const maxShiftX = safeRx * 0.34;
  const maxShiftY = safeRy * 0.30;
  const px = cx + clampRange(gazeX, -1, 1) * maxShiftX;
  const py = cy + clampRange(gazeY, -1, 1) * maxShiftY + (topLid - botLid) * safeRy * 0.18;

  const basePupilR = Math.min(safeRx, safeRy) * clampRange(pupilScale, 0.22, 0.72);
  const irisR = basePupilR * 1.24;

  // Soft colored iris ring
  ctx.fillStyle = irisColor;
  ctx.beginPath();
  ctx.arc(px, py, irisR, 0, TWO_PI);
  ctx.fill();

  // Deep dark pupil core
  ctx.fillStyle = `rgba(8,20,38,${safeAlpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(px, py, basePupilR, 0, TWO_PI);
  ctx.fill();

  // Primary & secondary specular catchlights
  const glintR = Math.max(0.65, basePupilR * 0.42);
  ctx.fillStyle = `rgba(255,255,255,${safeAlpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(px - basePupilR * 0.36, py - basePupilR * 0.38, glintR, 0, TWO_PI);
  ctx.fill();

  if (basePupilR >= 1.5) {
    ctx.beginPath();
    ctx.arc(px + basePupilR * 0.34, py + basePupilR * 0.36, glintR * 0.48, 0, TWO_PI);
    ctx.fill();
  }

  // 3. Optional upper eyelid drape (smug, sleepy, nervous)
  if (topLid > 0.04) {
    const lidY = cy - safeRy + topLid * safeRy * 1.75;
    ctx.fillStyle = lidColor;
    ctx.beginPath();
    ctx.moveTo(cx - safeRx * 1.02, cy - safeRy * 0.05);
    ctx.quadraticCurveTo(cx, cy - safeRy * 1.38, cx + safeRx * 1.02, cy - safeRy * 0.05);
    ctx.quadraticCurveTo(cx, lidY + safeRy * 0.22, cx - safeRx * 1.02, cy - safeRy * 0.05);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = Math.max(1.15, safeRx * 0.28);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - safeRx * 0.96, lidY - safeRy * 0.06);
    ctx.quadraticCurveTo(cx, lidY + safeRy * 0.22, cx + safeRx * 0.96, lidY - safeRy * 0.06);
    ctx.stroke();
  }

  // 4. Optional lower eyelid puff (puffing cheeks / happy squint)
  if (botLid > 0.04) {
    const lidY = cy + safeRy - botLid * safeRy * 1.35;
    ctx.fillStyle = lidColor;
    ctx.beginPath();
    ctx.moveTo(cx - safeRx * 0.98, cy + safeRy * 0.25);
    ctx.quadraticCurveTo(cx, cy + safeRy * 1.35, cx + safeRx * 0.98, cy + safeRy * 0.25);
    ctx.quadraticCurveTo(cx, lidY - safeRy * 0.12, cx - safeRx * 0.98, cy + safeRy * 0.25);
    ctx.closePath();
    ctx.fill();
  }

  // 5. Crisp dark cartoon outer eye rim
  traceEllipsePath(ctx, cx, cy, safeRx, safeRy);
  ctx.strokeStyle = outlineColor;
  ctx.lineWidth = Math.max(1.15, safeRx * 0.30);
  ctx.stroke();
}

/**
 * Draws a spinning cartoon spiral dizzy eye for collision/bonk states.
 */
export function drawSpiralEye(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rotation: number,
  outlineColor: string,
  alpha: number
): void {
  const safeAlpha = clamp01(alpha);
  const r = Math.max(1.8, radius);

  ctx.fillStyle = `rgba(255,248,252,${safeAlpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TWO_PI);
  ctx.fill();

  ctx.strokeStyle = outlineColor;
  ctx.lineWidth = Math.max(1.1, r * 0.28);
  ctx.stroke();

  // Compact 14-point Archimedean spiral inside sclera
  ctx.beginPath();
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = rotation + t * Math.PI * 3.2;
    const rad = t * (r * 0.76);
    const sx = cx + Math.cos(ang) * rad;
    const sy = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.lineWidth = Math.max(1.0, r * 0.26);
  ctx.lineCap = 'round';
  ctx.stroke();
}

/**
 * Draws a soft cartoon cheek blush ellipse.
 */
export function drawCheekBlush(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fillStyle: string
): void {
  traceEllipsePath(ctx, cx, cy, rx, ry);
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

/**
 * Draws a compact 4-point cartoon sparkle star (for bonked dizzy orbits).
 */
export function drawCartoonStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  rotation: number,
  fillStyle: string,
  strokeStyle: string
): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const ang = rotation + (i * Math.PI) / 4;
    const x = cx + Math.cos(ang) * r;
    const y = cy + Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 0.85;
  ctx.stroke();
}

/**
 * Draws a tiny cartoon sweat/bubble droplet beside the face for startled or blind-nervous states.
 */
export function drawSweatDrop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  alpha: number
): void {
  const s = Math.max(0.4, scale);
  const a = clamp01(alpha);
  if (a <= 0.02) return;

  ctx.beginPath();
  ctx.moveTo(x, y - 3.6 * s);
  ctx.bezierCurveTo(x + 2.5 * s, y - 0.3 * s, x + 2.4 * s, y + 2.6 * s, x, y + 2.8 * s);
  ctx.bezierCurveTo(x - 2.4 * s, y + 2.6 * s, x - 2.5 * s, y - 0.3 * s, x, y - 3.6 * s);
  ctx.closePath();
  ctx.fillStyle = `rgba(176,244,255,${(a * 0.92).toFixed(3)})`;
  ctx.fill();
  ctx.strokeStyle = `rgba(9,32,52,${(a * 0.9).toFixed(3)})`;
  ctx.lineWidth = 0.9 * s;
  ctx.stroke();

  ctx.fillStyle = `rgba(255,255,255,${(a * 0.9).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(x - 0.65 * s, y + 0.7 * s, 0.65 * s, 0, TWO_PI);
  ctx.fill();
}
