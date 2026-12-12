import { SaveManager, type KeyValueStorage } from '../platform/saveManager';
import { SoundEngine } from '../audio/soundEngine';
import { MetaStore } from '../game/meta/metaStore';
import { createGameEngine, type GameEngine } from '../game/runtime/gameEngine';

export class MemoryStorage implements KeyValueStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

export function seededRandom(seed = 1337): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface EngineHarness {
  engine: GameEngine;
  storage: MemoryStorage;
  meta: MetaStore;
}

/** Creates an initialized engine with in-memory persistence and silent audio. */
export function createTestEngine(viewW = 720, viewH = 1280, seed = 7): EngineHarness {
  const storage = new MemoryStorage();
  const meta = new MetaStore({ storage, debounceMs: 0 });
  const engine = createGameEngine({
    random: seededRandom(seed),
    now: () => 0,
    createSaveManager: () => new SaveManager({ storage }),
    createSoundEngine: (opts) => new SoundEngine({ ...opts, createAudioContext: () => null }),
    createMetaStore: () => meta
  });
  engine.initialize({ viewW, viewH });
  return { engine, storage, meta };
}

export function stepFrames(engine: GameEngine, frames: number, dt = 1 / 60): void {
  for (let i = 0; i < frames; i++) engine.update(dt);
}
