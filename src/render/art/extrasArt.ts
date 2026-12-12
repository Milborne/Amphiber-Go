/**
 * Procedural art for Phase 4–5 run extras: secret breaches in false walls, fork islands,
 * bonus capsules, secret props (symbols, chests, runes, orbs) and the bubble shield.
 */
import { BONUSES, type BonusId } from '../../game/content/bonuses';
import { SECRET_TYPES, type SecretType } from '../../game/content/secrets';
import { rgbToRgba, type ColorTriple } from './artPrimitives';

export interface RenderSecretEntrance {
  readonly x: number;
  readonly y: number;
  readonly side: -1 | 1;
  readonly type: SecretType;
  readonly reveal: number;
  readonly open: number;
  readonly phase: number;
}

export interface RenderExtraObject {
  readonly kind: 'capsule' | 'orb' | 'symbol' | 'chest' | 'rune';
  readonly x: number;
  readonly y: number;
  readonly bonus: BonusId | null;
  readonly order: number;
  readonly taken: boolean;
  readonly lit: number;
  readonly phase: number;
}

export interface RenderForkIsland {
  readonly x: number;
  readonly y: number;
  readonly halfLen: number;
  readonly r: number;
  readonly reveal: number;
}

export function drawSecretEntrance(ctx: CanvasRenderingContext2D, e: RenderSecretEntrance, time: number): void {
  const rgb = SECRET_TYPES[e.type].rgb;
  // A faint shimmer always betrays the false wall to attentive players
  const shimmer = 0.035 + 0.025 * Math.sin(time * 2.1 + e.phase);
  const vis = Math.max(shimmer, e.reveal);
  const open = e.open > 0;
  ctx.save();
  ctx.translate(e.x, e.y);
  const w = 30 + (open ? 8 * Math.sin(time * 6) : 0);
  const g = ctx.createRadialGradient(0, 0, 2, 0, 0, w * 1.6);
  g.addColorStop(0, rgbToRgba(rgb, 0.85 * vis));
  g.addColorStop(0.5, rgbToRgba(rgb, 0.35 * vis));
  g.addColorStop(1, rgbToRgba(rgb, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.8, w * 1.6, 0, 0, Math.PI * 2);
  ctx.fill();
  if (vis > 0.2) {
    ctx.strokeStyle = rgbToRgba(rgb, vis);
    ctx.lineWidth = 2;
    ctx.setLineDash(open ? [] : [4, 5]);
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.45, w * 1.05, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    if (open) {
      // Arrow hinting "swim in"
      ctx.fillStyle = rgbToRgba([255, 255, 255], 0.8 * vis);
      const dir = e.side;
      ctx.beginPath();
      ctx.moveTo(-dir * 26, -7);
      ctx.lineTo(-dir * 14, 0);
      ctx.lineTo(-dir * 26, 7);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawForkIsland(
  ctx: CanvasRenderingContext2D,
  isl: RenderForkIsland,
  wall: ColorTriple,
  time: number
): void {
  const a = Math.max(0.12, isl.reveal);
  ctx.save();
  ctx.fillStyle = rgbToRgba(wall, 0.35 + 0.55 * a);
  ctx.strokeStyle = rgbToRgba([150, 230, 255], 0.15 + 0.6 * a);
  ctx.lineWidth = 2;
  ctx.beginPath();
  const top = isl.y - isl.halfLen;
  const bottom = isl.y + isl.halfLen;
  ctx.moveTo(isl.x - isl.r, top);
  ctx.arc(isl.x, top, isl.r, Math.PI, 0);
  ctx.lineTo(isl.x + isl.r, bottom);
  ctx.arc(isl.x, bottom, isl.r, 0, Math.PI);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Bioluminescent moss specks
  ctx.fillStyle = rgbToRgba([94, 255, 194], 0.3 * a + 0.1);
  for (let i = 0; i < 4; i++) {
    const yy = top + ((i + 0.5) / 4) * (bottom - top);
    ctx.beginPath();
    ctx.arc(isl.x + Math.sin(time + i * 1.7) * isl.r * 0.5, yy, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Rounded rectangle path that works on canvases without `roundRect` (older WebViews). */
function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arc(x + w - rr, y + rr, rr, -Math.PI / 2, 0);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arc(x + w - rr, y + h - rr, rr, 0, Math.PI / 2);
  ctx.lineTo(x + rr, y + h);
  ctx.arc(x + rr, y + h - rr, rr, Math.PI / 2, Math.PI);
  ctx.lineTo(x, y + rr);
  ctx.arc(x + rr, y + rr, rr, Math.PI, Math.PI * 1.5);
  ctx.closePath();
}

const SYMBOL_GLYPHS = ['◈', '✶', '☽'];

export function drawExtraObject(ctx: CanvasRenderingContext2D, o: RenderExtraObject, time: number): void {
  const bob = Math.sin(time * 2.6 + o.phase) * 3;
  ctx.save();
  ctx.translate(o.x, o.y + bob);
  switch (o.kind) {
    case 'capsule': {
      const def = o.bonus ? BONUSES[o.bonus] : null;
      const rgb = def ? def.rgb : ([255, 255, 255] as const);
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
      g.addColorStop(0, rgbToRgba(rgb, 0.7));
      g.addColorStop(1, rgbToRgba(rgb, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.rotate(Math.sin(time * 1.4 + o.phase) * 0.3);
      ctx.fillStyle = 'rgba(8, 20, 34, 0.85)';
      ctx.strokeStyle = rgbToRgba(rgb, 0.95);
      ctx.lineWidth = 2;
      ctx.beginPath();
      roundRectPath(ctx, -10, -14, 20, 28, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = rgbToRgba(rgb, 1);
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(def ? def.glyph : '?', 0, 1);
      break;
    }
    case 'orb': {
      const pulse = 0.75 + 0.25 * Math.sin(time * 4 + o.phase);
      ctx.fillStyle = `rgba(255, 217, 112, ${(0.25 * pulse).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 246, 204, ${(0.9 * pulse).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'symbol':
    case 'rune': {
      const rgb: ColorTriple = o.kind === 'symbol' ? [255, 217, 112] : [168, 220, 255];
      const active = o.taken ? 1 : 0.45 + 0.4 * o.lit;
      ctx.strokeStyle = rgbToRgba(rgb, active);
      ctx.fillStyle = rgbToRgba(rgb, 0.12 + 0.25 * active);
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2 + time * 0.4;
        const px = Math.cos(ang) * 18;
        const py = Math.sin(ang) * 18;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = rgbToRgba(rgb, Math.min(1, active + 0.2));
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Runes show their order number only when lit by sonar (the puzzle)
      const label = o.kind === 'symbol' ? SYMBOL_GLYPHS[o.order % 3] : o.lit > 0.15 || o.taken ? String(o.order + 1) : '·';
      ctx.fillText(label, 0, 1);
      break;
    }
    case 'chest': {
      const glow = 0.4 + 0.3 * Math.sin(time * 3 + o.phase) + 0.3 * o.lit;
      ctx.fillStyle = 'rgba(60, 36, 22, 0.92)';
      ctx.strokeStyle = `rgba(255, 170, 110, ${Math.min(1, glow).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      roundRectPath(ctx, -16, -11, 32, 22, 4);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-16, -2);
      ctx.lineTo(16, -2);
      ctx.stroke();
      ctx.fillStyle = `rgba(255, 217, 112, ${Math.min(1, glow + 0.2).toFixed(3)})`;
      ctx.fillRect(-3, -5, 6, 7);
      break;
    }
  }
  ctx.restore();
}

export function drawBubbleShield(ctx: CanvasRenderingContext2D, x: number, y: number, count: number, time: number): void {
  ctx.save();
  for (let i = 0; i < count; i++) {
    const r = 24 + i * 5 + Math.sin(time * 3 + i) * 1.5;
    ctx.strokeStyle = `rgba(140, 230, 255, ${(0.55 - i * 0.12).toFixed(3)})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
