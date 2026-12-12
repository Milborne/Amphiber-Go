import type { CreatureEntity, HazardEntity } from '../../game/core/worldGen';
import { SENTINEL_HALF_ANGLE, SENTINEL_RANGE } from '../../game/systems/creatures';
import { clamp01, drawBiolumHalo, drawCartoonEye, rgbToRgba, traceEllipsePath, type ColorTriple } from './artPrimitives';

const TWO_PI = Math.PI * 2;
const INK = 'rgba(4,10,22,0.92)';

export interface CreaturePalette {
  readonly hazard: ColorTriple;
  readonly accent: ColorTriple;
}

function eye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  vis: number,
  gx = 0,
  gy = 0,
  lid = 0,
  iris = 'rgba(255,90,140,1)'
): void {
  drawCartoonEye(ctx, x, y, r, r * 1.05, gx, gy, 0.55, lid, 0, INK, iris, 'rgba(10,20,40,1)', vis);
}

function body(ctx: CanvasRenderingContext2D, fill: string, stroke: string, lw: number): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.stroke();
}

/**
 * Faint pair of glints betraying a creature hidden in the dark ("barely perceptible eyes").
 * Drawn only while visibility is below the readable threshold.
 */
export function drawLurkingEyes(
  ctx: CanvasRenderingContext2D,
  h: Readonly<HazardEntity>,
  vis: number,
  time: number
): void {
  if (vis > 0.28) return;
  const blink = Math.sin(time * 1.7 + h.phase * 3) > 0.94 ? 0.2 : 1;
  const a = clamp01(0.05 + vis * 1.4) * blink;
  if (a < 0.02) return;
  const sep = Math.max(3, h.radius * 0.32);
  ctx.fillStyle = `rgba(255,236,200,${a.toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(h.x - sep, h.y - h.radius * 0.15, 1.3, 0, TWO_PI);
  ctx.arc(h.x + sep, h.y - h.radius * 0.15, 1.3, 0, TWO_PI);
  ctx.fill();
}

/** Only the angler's lure (drawn alone while the body is hidden in the dark). */
export function drawAnglerLure(ctx: CanvasRenderingContext2D, h: Readonly<CreatureEntity>, time: number, strength = 1): void {
  const lureX = h.x + Math.cos(h.angle) * (h.radius + 6);
  const lureY = h.y - h.radius - 10 + Math.sin(time * 3 + h.phase) * 3;
  drawBiolumHalo(ctx, lureX, lureY, 1, 12, [255, 232, 145], 0.4 * strength, 0.12 * strength);
  ctx.fillStyle = `rgba(255,246,204,${(0.7 * strength).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(lureX, lureY, 2.2, 0, TWO_PI);
  ctx.fill();
}

/** Renders any extended creature family at its exact gameplay coordinates. */
export function drawCreature(
  ctx: CanvasRenderingContext2D,
  h: Readonly<CreatureEntity>,
  visibility: number,
  palette: CreaturePalette,
  time: number
): void {
  const vis = clamp01(visibility);
  if (vis <= 0.02) return;
  const stunned = h.stun !== undefined && h.stun > 0;
  const tele = h.telegraph > 0;
  const hue = palette.hazard;
  ctx.save();
  ctx.translate(h.x, h.y);
  if (stunned) ctx.rotate(Math.sin(time * 10) * 0.12);
  if (tele) ctx.translate(Math.sin(time * 70) * 1.4, 0);
  const rim = rgbToRgba(hue, vis * 0.95);
  const fill = rgbToRgba(hue, vis * 0.22);

  switch (h.type) {
    case 'angler': {
      const lureX = Math.cos(h.angle) * (h.radius + 6);
      const lureY = -h.radius - 10 + Math.sin(time * 3 + h.phase) * 3;
      // Lure is ALWAYS faintly visible — it imitates plankton (the trap)
      drawBiolumHalo(ctx, lureX, lureY, 1, 14, [255, 232, 145], 0.55, 0.18);
      ctx.fillStyle = 'rgba(255,246,204,0.85)';
      ctx.beginPath();
      ctx.arc(lureX, lureY, 2.6, 0, TWO_PI);
      ctx.fill();
      ctx.strokeStyle = rgbToRgba(hue, vis * 0.6);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -h.radius * 0.6);
      ctx.quadraticCurveTo(lureX * 0.4, -h.radius - 14, lureX, lureY);
      ctx.stroke();
      traceEllipsePath(ctx, 0, 0, h.radius * 1.1, h.radius * 0.85);
      body(ctx, fill, rim, 2);
      // Jaw full of teeth
      ctx.strokeStyle = `rgba(255,255,255,${(vis * 0.9).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const open = h.state === 'attack' ? 6 : tele ? 4 : 2;
      for (let i = -3; i <= 3; i++) {
        const x = i * 3.4;
        ctx.moveTo(x - 1.6, h.radius * 0.25);
        ctx.lineTo(x, h.radius * 0.25 + open);
        ctx.lineTo(x + 1.6, h.radius * 0.25);
      }
      ctx.stroke();
      eye(ctx, -4, -4, 3.6, vis, 0, 0.3, tele ? 0 : 0.35);
      break;
    }
    case 'eel': {
      const dir = -h.side;
      ctx.translate(h.homeX - h.x, 0);
      // burrow hole
      ctx.fillStyle = `rgba(0,0,0,${(0.5 * vis + 0.1).toFixed(3)})`;
      traceEllipsePath(ctx, 0, 0, 7, 12);
      ctx.fill();
      const len = Math.max(6, h.extend);
      ctx.strokeStyle = rgbToRgba(hue, vis * 0.95);
      ctx.lineWidth = h.radius * 1.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      const segs = 8;
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        ctx.lineTo(dir * len * t, Math.sin(time * 9 + t * 6) * 4 * t);
      }
      ctx.stroke();
      ctx.strokeStyle = fill;
      ctx.lineWidth = h.radius * 0.7;
      ctx.stroke();
      const hx = dir * len;
      const hy = Math.sin(time * 9 + 6) * 4;
      eye(ctx, hx - dir * 2, hy - 3, 2.8, vis, dir * 0.5, 0, tele ? 0 : 0.2, 'rgba(255,220,80,1)');
      break;
    }
    case 'puffer': {
      const r = h.radius;
      ctx.beginPath();
      const spikes = 16;
      for (let i = 0; i <= spikes * 2; i++) {
        const a = (i / (spikes * 2)) * TWO_PI;
        const rr = i % 2 === 0 ? r + h.extend * 7 : r;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      body(ctx, rgbToRgba([255, 214, 120], vis * 0.24), rgbToRgba([255, 214, 120], vis * 0.95), 1.8);
      eye(ctx, -r * 0.35, -r * 0.2, Math.max(2.6, r * 0.22), vis, 0, 0, h.extend > 0.5 ? 0 : 0.3, 'rgba(80,200,255,1)');
      eye(ctx, r * 0.35, -r * 0.2, Math.max(2.6, r * 0.22), vis, 0, 0, h.extend > 0.5 ? 0 : 0.3, 'rgba(80,200,255,1)');
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, r * 0.35, r * 0.18 + h.extend * 2, 0, TWO_PI);
      ctx.stroke();
      break;
    }
    case 'squid': {
      const r = h.radius;
      const ang = Math.atan2(h.vy, h.vx) + Math.PI / 2;
      ctx.rotate(h.state === 'flee' ? ang : Math.sin(time) * 0.2);
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.4);
      ctx.quadraticCurveTo(r, -r * 0.4, r * 0.7, r * 0.5);
      ctx.lineTo(-r * 0.7, r * 0.5);
      ctx.quadraticCurveTo(-r, -r * 0.4, 0, -r * 1.4);
      ctx.closePath();
      body(ctx, fill, rim, 1.8);
      ctx.strokeStyle = rgbToRgba(hue, vis * 0.7);
      ctx.lineWidth = 1.4;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 3, r * 0.5);
        ctx.quadraticCurveTo(i * 4 + Math.sin(time * 6 + i) * 4, r * 1.2, i * 3.5, r * 1.8);
        ctx.stroke();
      }
      eye(ctx, -4, 0, 3, vis, 0, 0, 0, 'rgba(255,160,60,1)');
      eye(ctx, 4, 0, 3, vis, 0, 0, 0, 'rgba(255,160,60,1)');
      break;
    }
    case 'shrimp': {
      const r = h.radius;
      ctx.rotate(h.side < 0 ? 0 : Math.PI);
      traceEllipsePath(ctx, 0, 0, r * 1.1, r * 0.7);
      body(ctx, rgbToRgba([255, 150, 110], vis * 0.25), rgbToRgba([255, 150, 110], vis * 0.95), 1.6);
      // Oversized snapping claw
      const snap = tele ? 0.2 + Math.sin(time * 40) * 0.2 : 0.5;
      ctx.beginPath();
      ctx.arc(r * 1.3, 0, r * 0.75, -snap, Math.PI + snap, true);
      body(ctx, rgbToRgba([255, 190, 120], vis * 0.3), rgbToRgba([255, 190, 120], vis), 1.6);
      eye(ctx, r * 0.3, -r * 0.5, 2.4, vis, 0.4, 0, 0, 'rgba(60,220,255,1)');
      break;
    }
    case 'ray': {
      const r = h.radius;
      const flap = Math.sin(time * 3 + h.phase) * 0.25;
      ctx.rotate(h.angle === 0 ? 0 : Math.PI);
      ctx.beginPath();
      ctx.moveTo(r * 0.9, 0);
      ctx.quadraticCurveTo(0, -r * (0.9 + flap), -r * 1.5, -r * 0.2);
      ctx.quadraticCurveTo(-r * 0.6, 0, -r * 1.5, r * 0.2);
      ctx.quadraticCurveTo(0, r * (0.9 - flap), r * 0.9, 0);
      ctx.closePath();
      body(ctx, fill, rim, 1.8);
      ctx.strokeStyle = rim;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-r * 1.3, 0);
      ctx.quadraticCurveTo(-r * 2.2, Math.sin(time * 4) * 6, -r * 3, 0);
      ctx.stroke();
      eye(ctx, r * 0.35, -r * 0.2, 2.6, vis, 0.3, 0, 0.25, 'rgba(120,255,200,1)');
      break;
    }
    case 'stalker': {
      const r = h.radius;
      ctx.rotate(h.angle);
      ctx.beginPath();
      ctx.moveTo(r * 1.5, 0);
      ctx.quadraticCurveTo(r * 0.4, -r, -r * 1.2, -r * 0.3);
      ctx.lineTo(-r * 1.8, -r * 0.8);
      ctx.lineTo(-r * 1.5, 0);
      ctx.lineTo(-r * 1.8, r * 0.8);
      ctx.lineTo(-r * 1.2, r * 0.3);
      ctx.quadraticCurveTo(r * 0.4, r, r * 1.5, 0);
      ctx.closePath();
      body(ctx, rgbToRgba([40, 10, 30], 0.4 * vis + 0.05), rgbToRgba(hue, vis), 2);
      const anger = Math.min(1, h.aggression / 4);
      ctx.fillStyle = `rgba(255,${Math.round(60 + 140 * (1 - anger))},60,${Math.min(1, vis + 0.15).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(r * 0.8, -r * 0.25, 2.4 + anger * 1.2, 0, TWO_PI);
      ctx.fill();
      break;
    }
    case 'wraith': {
      const r = h.radius;
      const intangible = h.reveal >= 0.25;
      const a = intangible ? vis * 0.35 : vis;
      ctx.globalAlpha = Math.max(0.05, a);
      ctx.beginPath();
      const pts = 7;
      for (let i = 0; i <= pts; i++) {
        const ang = (i / pts) * TWO_PI;
        const rr = r * (0.75 + 0.35 * ((i % 2) + Math.sin(time * 2 + i) * 0.2));
        const px = Math.cos(ang) * rr;
        const py = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      body(ctx, 'rgba(180,240,255,0.18)', 'rgba(200,250,255,0.95)', 1.6);
      ctx.fillStyle = intangible ? 'rgba(200,250,255,0.6)' : 'rgba(255,80,160,0.95)';
      ctx.beginPath();
      ctx.arc(-4, -2, 2, 0, TWO_PI);
      ctx.arc(4, -2, 2, 0, TWO_PI);
      ctx.fill();
      ctx.globalAlpha = 1;
      break;
    }
    case 'sentinel': {
      const r = h.radius;
      // Detection cone (visible light beam: the only part readable in the dark)
      if (!stunned) {
        ctx.save();
        ctx.rotate(h.extend);
        const coneAlpha = tele ? 0.28 : 0.1;
        const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, SENTINEL_RANGE);
        grad.addColorStop(0, `rgba(255,${tele ? 60 : 210},${tele ? 60 : 120},${coneAlpha})`);
        grad.addColorStop(1, 'rgba(255,210,120,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, SENTINEL_RANGE, -SENTINEL_HALF_ANGLE, SENTINEL_HALF_ANGLE);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TWO_PI + Math.PI / 6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      body(ctx, rgbToRgba([255, 196, 96], vis * 0.2), rgbToRgba([255, 196, 96], vis), 2);
      ctx.fillStyle = stunned ? 'rgba(120,140,160,0.8)' : tele ? 'rgba(255,60,60,1)' : 'rgba(255,214,120,0.95)';
      ctx.beginPath();
      ctx.arc(Math.cos(h.extend) * 4, Math.sin(h.extend) * 4, 3.6, 0, TWO_PI);
      ctx.fill();
      break;
    }
  }

  if (stunned) {
    ctx.fillStyle = `rgba(255,236,140,${(0.8 * vis).toFixed(3)})`;
    for (let i = 0; i < 3; i++) {
      const a = time * 4 + (i / 3) * TWO_PI;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * h.radius, -h.radius - 4 + Math.sin(a) * 3, 1.8, 0, TWO_PI);
      ctx.fill();
    }
  }
  ctx.restore();
}
