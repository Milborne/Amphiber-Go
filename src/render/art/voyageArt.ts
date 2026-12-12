import type { CanvasRenderFrameState as Frame } from '../canvasRenderer';

export interface VoyageFrame {
  readonly boss?: Readonly<import('../../game/core/leviathan').Leviathan>;
  readonly form?: number;
  readonly tint?: string;
  readonly zone?: number;
  readonly gateY?: number;
  readonly gateOpen?: boolean;
  readonly phase?: number;
  readonly shield?: boolean;
}

export function drawEvolution(c: CanvasRenderingContext2D, f: Frame) {
  if (f.form === undefined) return;
  c.save();
  c.translate(f.player.x, f.player.y);
  c.rotate(f.player.angle - Math.PI / 2);
  const color = f.tint || '#56ebff';
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = 2;
  const wobble = Math.sin(f.time * 6);
  if (f.form === 0) {
    for (const side of [-1, 1]) {
      c.beginPath();
      c.moveTo(side * 7, -4);
      c.quadraticCurveTo(side * 22, 2, side * (17 + wobble * 3), -16);
      c.stroke();
      c.beginPath();
      c.arc(side * (17 + wobble * 3), -16, 2.6, 0, Math.PI * 2);
      c.fill();
    }
  } else if (f.form === 1) {
    c.fillStyle = color + '44';
    c.beginPath();
    c.arc(0, 0, 17, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    for (let i = 0; i < 8; i++) {
      c.rotate(Math.PI / 4);
      c.beginPath();
      c.arc(0, 14, 2, 0, Math.PI * 2);
      c.fillStyle = '#ffbc75';
      c.fill();
    }
    if (f.shield) {
      c.strokeStyle = '#ffda8eaa';
      c.beginPath();
      c.arc(0, 0, 21 + wobble, 0, Math.PI * 2);
      c.stroke();
    }
  } else {
    for (let i = 9; i > 0; i--) {
      c.globalAlpha = 1 - i * 0.065;
      c.beginPath();
      c.arc(Math.sin(f.time * 8 - i * 0.6) * i, -i * 4, 9 - i * 0.8, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
}

export function drawEnvironment(c: CanvasRenderingContext2D, f: Frame, w: number, h: number) {
  if (f.zone === undefined) return;
  c.save();
  const phase = f.phase ?? 0;
  const tide = Math.sin(phase * 2);
  const color = 'rgb(' + f.palette.wall.join(',') + ')';
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = 1.5;
  for (let i = 0; i < f.slices.length; i += 2) {
    const s = f.slices[i];
    for (const side of [-1, 1]) {
      c.save();
      c.translate(side === 1 ? s.rightX : s.leftX, s.y);
      c.scale(side, 1);
      c.globalAlpha = 0.32;
      c.beginPath();
      switch (f.zone) {
        case 0:
          for (let j = 0; j < 4; j++) {
            c.moveTo(18, 0);
            c.quadraticCurveTo(8, -18, 8 + j * 7, -23 - 11 * Math.sin(i + j));
          }
          break;
        case 1:
          c.moveTo(15, 0);
          c.bezierCurveTo(32, -23, 10 + tide * 22, -48, 14 + tide * 23, -92);
          c.quadraticCurveTo(48, -40, 15, 0);
          c.fill();
          break;
        case 2:
          c.globalAlpha = 0.3 + 0.24 * tide;
          c.moveTo(24, 0);
          c.lineTo(4, -16);
          c.lineTo(22, -20);
          c.lineTo(11, -44);
          if (tide > 0.55) {
            c.moveTo(-12, 0);
            c.lineTo(-12, -50 * tide);
            c.lineTo(-16, -50 * tide + 6);
          }
          break;
        case 3:
          c.arc(23, 0, 10 + 5 * tide, 0, Math.PI * 2);
          break;
        case 4:
          c.moveTo(26, 26);
          c.lineTo(2, -8);
          c.lineTo(19, -49);
          c.lineTo(36, -3);
          c.closePath();
          c.fill();
          c.moveTo(19, -49);
          c.lineTo(26, 26);
          break;
        case 5:
          c.rect(8, -45, 28, 82);
          c.rect(4, -45, 36, 8);
          c.rect(16, -24, 10, 13);
          break;
      }
      c.stroke();
      c.restore();
    }
  }
  if (f.zone === 5 && f.gateY !== undefined && f.gateY >= 0 && f.gateY < h) {
    c.strokeStyle = f.gateOpen ? '#63ffc9' : '#ff866e';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(0, f.gateY);
    c.lineTo(f.gateOpen ? w * 0.08 : w, f.gateY);
    c.moveTo(w, f.gateY);
    c.lineTo(w * 0.92, f.gateY);
    c.stroke();
    c.textAlign = 'center';
    c.font = 'bold 14px system-ui';
    c.fillStyle = '#ffffff';
    c.fillText(f.gateOpen ? '✓ ABIERTA' : '◉  EMITE UN ECO', w / 2, f.gateY - 10);
  }
  c.restore();
}

export function drawLeviathan(
  c: CanvasRenderingContext2D,
  b: Readonly<import('../../game/core/leviathan').Leviathan>,
  w: number,
  h: number
) {
  c.save();
  const y = h * 0.79 + Math.sin(b.elapsed * 2) * 8;
  const glow = b.vulnerable ? '#66ffe0' : '#ff7585';
  if (b.elapsed < 2) {
    c.fillStyle = b.elapsed < 1.65 ? '#ff555538' : '#ff7468aa';
    c.fillRect(b.target - b.width, 0, b.width * 2, h);
    c.strokeStyle = glow;
    c.strokeRect(b.target - b.width, 0, b.width * 2, h);
  }
  c.translate(w / 2, y);
  c.fillStyle = '#15213a';
  c.strokeStyle = glow;
  c.lineWidth = 3;
  c.beginPath();
  c.ellipse(0, 60, Math.min(220, w * 0.46), 115, 0, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  for (const side of [-1, 1]) {
    c.fillStyle = glow;
    c.beginPath();
    c.arc(side * 51, -6, 22, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#050f28';
    c.beginPath();
    c.arc(side * 48, -11, 12, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'white';
    c.beginPath();
    c.arc(side * 45, -16, 4, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = glow;
  c.beginPath();
  c.ellipse(0, 26, 22, b.vulnerable ? 18 : 4, 0, 0, Math.PI * 2);
  c.fill();
  c.font = 'bold 16px system-ui';
  c.textAlign = 'center';
  c.fillStyle = 'white';
  c.fillText('LEVIATÁN  ' + '◆'.repeat(b.health), 0, -94);
  c.fillText(
    b.vulnerable
      ? '¡Suelta el eco cargado!'
      : b.elapsed < 2
        ? 'Esquiva y carga'
        : 'Prepara el siguiente eco',
    0,
    -69
  );
  c.restore();
}

export function drawVariant(
  c: CanvasRenderingContext2D,
  h: Readonly<import('../../game/core/worldGen').JellyfishHazardEntity>,
  light: number
) {
  c.save();
  c.translate(h.x, h.y);
  c.globalAlpha = Math.min(1, light + 0.26);
  const r = h.radius;
  const squid = h.species === 'squid';
  c.fillStyle = squid ? '#a578ff' : h.species === 'urchin' ? '#ff776a' : '#ffbc5e';
  c.strokeStyle = '#fff3de';
  c.lineWidth = 1.5;
  if (h.telegraph > 0) {
    c.beginPath();
    c.arc(0, 0, h.species === 'urchin' ? 27 : 32, 0, Math.PI * 2);
    c.stroke();
  }
  c.beginPath();
  if (h.species === 'urchin') {
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      const len = i % 2 ? r : r * 0.66;
      c.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    }
    c.closePath();
  } else if (squid) {
    c.moveTo(0, -20);
    c.quadraticCurveTo(-23, 0, -11, 11);
    for (let i = 0; i < 3; i++)
      c.quadraticCurveTo(-8 + i * 7, 24 + Math.sin(h.phase + i) * 6, -4 + i * 7, 10);
    c.quadraticCurveTo(21, 0, 0, -20);
  } else c.arc(0, 0, r, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  for (const side of [-1, 1]) {
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(side * r * 0.37, -2, 5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#081020';
    c.beginPath();
    c.arc(side * r * 0.37, -1, 3, 0, Math.PI * 2);
    c.fill();
  }
  if (squid) {
    c.fillStyle = (h.exposed ?? 0) > 0 ? '#ff7091' : '#ffdd88';
    c.beginPath();
    c.arc(28, 22, 5, 0, Math.PI * 2);
    c.fill();
    if (h.exposed) {
      c.font = 'bold 16px system-ui';
      c.fillText('×', 36, 27);
    }
  }
  c.restore();
}
