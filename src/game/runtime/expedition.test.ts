import { createGameEngine } from './gameEngine';
import test from 'node:test';
import assert from 'node:assert/strict';
import { profile, freshProfile } from '../core/campaign';
import { sampleTunnelAtY } from '../core/difficulty';
for (const form of [0, 1, 2]) {
  test('Full 3000 m expedition with form ' + form, () => {
    Object.assign(profile, freshProfile());
    profile.route = 1;
    profile.form = form;
    const e = createGameEngine();
    e.initialize({ viewW: 360, viewH: 740 });
    e.startDive(false);
    const ctl = e.getInputController()!;
    // Steer only through the input controller. No writes to the simulation.
    const zones = new Set<number>();
    for (let t = 0; t < 20000 && e.getMode() === 'playing'; t++) {
      const f = e.getRenderState()!,
        p = f.player;
      zones.add(f.zone!);
      let x = sampleTunnelAtY(f.slices, p.y + 32, 360).centerX;
      for (const h of f.hazards)
        if (h.y > p.y - 5 && h.y < p.y + 68 && Math.abs(h.x - x) < 43) x += h.x >= x ? -41 : 41;
      if (f.boss) {
        x = f.boss.target < 180 ? 280 : 80;
        if (f.boss.elapsed > 1 && f.boss.elapsed < 1.02 && !f.boss.hit)
          ctl.handleKeyDown({ code: 'Space' });
        if (f.boss.vulnerable) ctl.handleKeyUp('Space');
      } else if ((f.gateY ?? -1) > 0 && !f.gateOpen) {
        ctl.handleKeyDown({ code: 'Space' });
        ctl.handleKeyUp('Space');
      }
      ctl.handlePointerMove({ pointerType: 'mouse', pointerId: 1, x: p.x + (x - p.x) * 4, y: 250 });
      e.update(1 / 60);
    }
    assert.equal(zones.size, 6);
    assert.equal(e.getMode(), 'gameover');
    assert.equal(e.getSnapshot().lastRun?.depth, 3000);
    assert.equal(profile.victories, 1);
    e.dispose();
  });
}
