import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOME_THEMES,
  MUSIC_THEMES,
  MusicEngine,
  chordTones,
  selectMusicTheme,
  stepDuration
} from './musicEngine';
import { FakeAudioContext } from '../test/fakeAudio';

test('M6 MUSIC: theme BPMs follow the design table', () => {
  const expected: Record<string, number> = {
    menu: 70, reef: 85, kelp: 100, rift: 120, abyss: 95, crystal: 110, city: 130, surge: 150, secret: 75, leviathan: 160
  };
  for (const [id, bpm] of Object.entries(expected)) assert.equal(MUSIC_THEMES[id as keyof typeof MUSIC_THEMES].bpm, bpm, id);
  for (const t of Object.values(MUSIC_THEMES)) {
    for (const pat of [t.kick, t.snare, t.hat, t.bass, t.arp]) assert.equal(pat.length, 16, `${t.id} pattern length`);
  }
  assert.equal(BIOME_THEMES.length, 7);
});

test('M6 MUSIC: theme selection priority boss > secret > surge > biome, menu outside dives', () => {
  const base = { mode: 'playing', biomeIdx: 2, inSecret: false, flowEvent: 'none', boss: false };
  assert.equal(selectMusicTheme(base), 'rift');
  assert.equal(selectMusicTheme({ ...base, flowEvent: 'surge' }), 'surge');
  assert.equal(selectMusicTheme({ ...base, flowEvent: 'surge', inSecret: true }), 'secret');
  assert.equal(selectMusicTheme({ ...base, inSecret: true, boss: true }), 'leviathan');
  assert.equal(selectMusicTheme({ ...base, mode: 'title' }), 'menu');
  assert.equal(selectMusicTheme({ ...base, biomeIdx: 99 }), 'leviathan');
});

test('M6 MUSIC: chord tones stay in key and steps are 16ths', () => {
  const th = MUSIC_THEMES.reef;
  for (let bar = 0; bar < 8; bar++) {
    for (const m of chordTones(th, bar)) {
      const pc = (((m - th.root) % 12) + 12) % 12;
      assert.ok(th.scale.includes(pc), `bar ${bar} tone ${m}`);
    }
  }
  assert.ok(Math.abs(stepDuration(120) - 0.125) < 1e-9);
});

test('M6 MUSIC: scheduler plays notes in time, quantizes theme changes to the bar and ducks', () => {
  const ctx = new FakeAudioContext();
  const m = new MusicEngine();
  assert.equal(m.attach(ctx), true);
  m.setTheme('kelp');
  for (let i = 0; i < 120; i++) {
    ctx.currentTime += 1 / 60;
    m.update();
  }
  const n = m.getStats().scheduledNotes;
  assert.ok(n > 20, `notes scheduled (${n})`);
  const times = ctx.started.map((s) => s.t);
  assert.ok(Math.max(...times) <= ctx.currentTime + 0.2, 'look-ahead stays short');
  m.setTheme('rift');
  assert.equal(m.getTheme(), 'rift', 'pending theme reported');
  assert.equal(m.getStats().theme, 'kelp', 'still playing until the bar line');
  for (let i = 0; i < 180; i++) {
    ctx.currentTime += 1 / 60;
    m.update();
  }
  assert.equal(m.getStats().theme, 'rift');
  m.duck(0.5, 0.5); // must not throw
  m.setDanger(1);
  m.setBossPhase(3);
  m.playStinger('victory');
  m.dispose();
  assert.equal(m.isAttached(), false);
});

test('M6 MUSIC: suspended or missing context never throws or schedules', () => {
  const m = new MusicEngine();
  m.setTheme('menu');
  m.update();
  assert.equal(m.attach(null), false);
  const ctx = new FakeAudioContext();
  ctx.state = 'suspended';
  m.attach(ctx);
  m.update();
  assert.equal(m.getStats().scheduledNotes, 0);
});

test('M6 MUSIC: engine attaches music after unlock and follows biome / secret state', async () => {
  const { createGameEngine } = await import('../game/runtime/gameEngine');
  const { SaveManager } = await import('../platform/saveManager');
  const { SoundEngine } = await import('./soundEngine');
  const { MetaStore } = await import('../game/meta/metaStore');
  const { MemoryStorage } = await import('../test/helpers');
  const storage = new MemoryStorage();
  const ctx = new FakeAudioContext();
  const engine = createGameEngine({
    now: () => 0,
    createSaveManager: () => new SaveManager({ storage }),
    createSoundEngine: (o) => new SoundEngine({ ...o, createAudioContext: () => ctx }),
    createMetaStore: () => new MetaStore({ storage, debounceMs: 0 })
  });
  engine.initialize({ viewW: 400, viewH: 800 });
  engine.update(1 / 60);
  assert.equal(engine.music.isAttached(), false, 'no audio before a user gesture');
  engine.startDive(true, 99);
  engine.update(1 / 60);
  assert.equal(engine.music.isAttached(), true);
  assert.equal(engine.music.getTheme(), 'reef');
  engine.extras.enterSecret('coral_cave', 'cave');
  engine.update(1 / 60);
  assert.equal(engine.music.getTheme(), 'secret');
  engine.setBossMusic(true, 2);
  engine.update(1 / 60);
  assert.equal(engine.music.getTheme(), 'leviathan');
  engine.dispose();
});
