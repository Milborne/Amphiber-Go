/**
 * Procedural boss art (Phase 8): a large bioluminescent creature whose silhouette depends
 * on the boss family, with an armoured shell and a glowing core that opens when exposed.
 */
import type { BossId } from '../../game/systems/bosses';
import { rgbToRgba } from './artPrimitives';

export interface RenderBoss {
  readonly def: { readonly id: BossId; readonly radius: number; readonly rgb: readonly [number, number, number] };
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: number;
  readonly exposed: number;
  readonly telegraph: number;
  readonly hurtFlash: number;
  readonly reveal: number;
  readonly defeated: boolean;
  readonly charging: number;
}

const LIMBS: Record<BossId, { n: number; len: number; wave: number; spikes: boolean }> = {
  coral_warden: { n: 6, len: 0.9, wave: 0.4, spikes: true },
  kelp_strangler: { n: 8, len: 1.6, wave: 1.2, spikes: false },
  magma_maw: { n: 4, len: 0.7, wave: 0.3, spikes: true },
  abyss_watcher: { n: 10, len: 1.2, wave: 0.8, spikes: false },
  prism_hydra: { n: 5, len: 1.4, wave: 0.6, spikes: true },
  iron_kraken: { n: 8, len: 1.5, wave: 1.0, spikes: false },
  leviathan: { n: 12, len: 1.9, wave: 0.9, spikes: true }
};

export function drawBoss(ctx: CanvasRenderingContext2D, b: RenderBoss, time: number): void {
  const R = b.def.radius;
  const rgb = b.def.rgb;
  const vis = Math.max(0.35, b.reveal);
  const limb = LIMBS[b.def.id];
  ctx.save();
  ctx.translate(b.x, b.y);
  if (b.defeated) ctx.globalAlpha = 0.6;

  // Aura
  const aura = ctx.createRadialGradient(0, 0, R * 0.4, 0, 0, R * 2.4);
  aura.addColorStop(0, rgbToRgba(rgb, 0.22 * vis + (b.telegraph > 0 ? 0.2 : 0)));
  aura.addColorStop(1, rgbToRgba(rgb, 0));
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, R * 2.4, 0, Math.PI * 2);
  ctx.fill();

  // Tentacles / limbs
  ctx.strokeStyle = rgbToRgba(rgb, 0.55 * vis);
  ctx.lineCap = 'round';
  for (let i = 0; i < limb.n; i++) {
    const base = (i / limb.n) * Math.PI * 2 + time * 0.15;
    ctx.lineWidth = Math.max(3, R * 0.14);
    ctx.beginPath();
    let px = Math.cos(base) * R * 0.8;
    let py = Math.sin(base) * R * 0.8;
    ctx.moveTo(px, py);
    for (let k = 1; k <= 5; k++) {
      const t = k / 5;
      const ang = base + Math.sin(time * 2 + i + t * 3) * limb.wave * t;
      px = Math.cos(ang) * R * (0.8 + limb.len * t);
      py = Math.sin(ang) * R * (0.8 + limb.len * t);
      ctx.lineTo(px, py);
    }
    ctx.stroke();
    if (limb.spikes) {
      ctx.fillStyle = rgbToRgba(rgb, 0.7 * vis);
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2, R * 0.06), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Armoured shell
  const shell = ctx.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.1, 0, 0, R);
  shell.addColorStop(0, `rgba(30, 50, 70, ${0.95 * vis})`);
  shell.addColorStop(1, `rgba(6, 12, 22, ${0.95 * vis})`);
  ctx.fillStyle = shell;
  ctx.strokeStyle = rgbToRgba(rgb, 0.8 * vis);
  ctx.lineWidth = 3;
  ctx.beginPath();
  const lobes = b.def.id === 'leviathan' ? 9 : 7;
  for (let i = 0; i <= lobes * 2; i++) {
    const a = (i / (lobes * 2)) * Math.PI * 2;
    const rr = R * (i % 2 === 0 ? 1 : 0.86);
    const x = Math.cos(a) * rr;
    const y = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Eyes
  const eyeGlow = b.telegraph > 0 ? 1 : 0.6;
  ctx.fillStyle = `rgba(255, 90, 110, ${eyeGlow * vis})`;
  for (const ex of [-0.38, 0.38]) {
    ctx.beginPath();
    ctx.ellipse(ex * R, -0.3 * R, R * 0.11, R * 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Core (vulnerable when exposed)
  const open = b.exposed > 0 ? 1 : 0.25;
  const pulse = 0.75 + 0.25 * Math.sin(time * 8);
  const core = ctx.createRadialGradient(0, R * 0.15, 0, 0, R * 0.15, R * 0.45);
  core.addColorStop(0, `rgba(255, 255, 255, ${open * pulse})`);
  core.addColorStop(0.4, rgbToRgba(rgb, open * 0.9));
  core.addColorStop(1, rgbToRgba(rgb, 0));
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, R * 0.15, R * 0.45, 0, Math.PI * 2);
  ctx.fill();
  if (b.exposed > 0) {
    ctx.strokeStyle = `rgba(255, 246, 204, ${0.6 + 0.4 * Math.sin(time * 10)})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(0, R * 0.15, R * 0.5, time * 2, time * 2 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (b.hurtFlash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${(b.hurtFlash / 0.3) * 0.5})`;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
