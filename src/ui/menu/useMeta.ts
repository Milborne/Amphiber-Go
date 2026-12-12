import { useEffect, useState } from 'react';
import type { GameEngine } from '../../game/runtime/gameEngine';
import type { MetaProfile } from '../../game/meta/metaStore';

/** Subscribes React to the persisted meta profile (settings, progression, collection). */
export function useMeta(engine: GameEngine | null): Readonly<MetaProfile> | null {
  const store = engine?.getMetaStore() ?? null;
  const [profile, setProfile] = useState<Readonly<MetaProfile> | null>(() => store?.get() ?? null);
  useEffect(() => {
    if (!store) {
      setProfile(null);
      return;
    }
    setProfile(store.get());
    return store.subscribe((p) => setProfile(p));
  }, [store]);
  return profile;
}
