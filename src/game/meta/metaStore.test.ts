import test from 'node:test';
import assert from 'node:assert/strict';
import { META_BACKUP_KEY, META_STORAGE_KEY, MetaStore, normalizeMetaProfile } from './metaStore';
import { MemoryStorage } from '../../test/helpers';

test('META: defaults, clamping and invalid-field recovery keep valid progress', () => {
  const p = normalizeMetaProfile({
    settings: { sensitivity: 99, deadzone: -4, locale: 'fr', handedness: 'left' },
    account: { xp: 1200, pearls: 'x' },
    selection: { evolution: 'phantom' },
    unlocks: { evolutions: ['phantom'] }
  });
  assert.equal(p.settings.sensitivity, 3);
  assert.equal(p.settings.deadzone, 0);
  assert.equal(p.settings.locale, 'es');
  assert.equal(p.settings.handedness, 'left');
  assert.equal(p.account.xp, 1200);
  assert.equal(p.account.pearls, 0);
  assert.deepEqual(p.unlocks.evolutions, ['larva', 'phantom']);
  assert.equal(p.selection.evolution, 'phantom');
});

test('META: debounced writes persist primary + backup and recover from a corrupt primary', () => {
  const storage = new MemoryStorage();
  const store = new MetaStore({ storage, debounceMs: 10_000 });
  store.update((d) => {
    d.account.xp = 500;
  });
  assert.equal(storage.getItem(META_STORAGE_KEY), null, 'write is deferred');
  store.flush();
  assert.ok(storage.getItem(META_STORAGE_KEY));
  assert.equal(storage.getItem(META_BACKUP_KEY), storage.getItem(META_STORAGE_KEY));
  storage.setItem(META_STORAGE_KEY, '{corrupt');
  const reloaded = new MetaStore({ storage });
  assert.equal(reloaded.get().account.xp, 500);
  store.dispose();
  reloaded.dispose();
});
