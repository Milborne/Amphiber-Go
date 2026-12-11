import type { HazardReaction, HazardReactionInput } from './types';

export function reactHazardToPulse(
  hazard: HazardReactionInput,
  pulseX: number,
  pulseY: number,
  isCharged: boolean
): HazardReaction | null {
  const dx = pulseX - hazard.x;
  const dy = pulseY - hazard.y;
  const dist = Math.hypot(dx, dy) || 1;

  if (hazard.type === 'jellyfish') {
    // Jellyfish are drawn toward the origin of the sonar ping
    return {
      alert: 1,
      telegraph: 0.32,
      targetX: pulseX,
      targetY: pulseY,
      agitation: isCharged ? 1.45 : 1.0
    };
  }

  if (hazard.type === 'sleeper') {
    // Sleeping fish wake up and prepare to dart perpendicular/toward noise
    const dashDirX = dx / dist;
    const dashDirY = (dy / dist) * 0.65;
    const mag = Math.hypot(dashDirX, dashDirY) || 1;
    return {
      awake: true,
      telegraph: 0.44,
      dashVx: (dashDirX / mag) * (isCharged ? 275 : 225),
      dashVy: (dashDirY / mag) * (isCharged ? 165 : 130)
    };
  }

  if (hazard.type === 'coral') {
    // Screeching coral prepares to emit a secondary acoustic wave
    if ((hazard.cooldown ?? 0) <= 0) {
      return {
        triggered: true,
        telegraph: 0.22,
        cooldown: 4.5
      };
    }
  }

  return null;
}
