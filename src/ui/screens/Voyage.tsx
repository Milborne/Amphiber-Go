import { useState } from 'react';
import { BIOMES } from '../../game/core/biomes';
import {
  profile,
  routes,
  forms,
  coatings,
  saveProfile,
  seasonLevel,
  routeSeed,
  hints
} from '../../game/core/campaign';
import type { HudSnapshot } from '../../game/runtime/contracts';

export function Voyage() {
  const [tab, setTab] = useState(false);
  const [, refresh] = useState(0);
  const choose = (key: 'form' | 'tint' | 'route', value: number) => {
    profile[key] = value;
    saveProfile();
    refresh((v) => v + 1);
  };
  const level = seasonLevel(profile.xp);
  return (
    <div className="voyage">
      <div className="voyage-tabs">
        <button aria-pressed={!tab} onClick={() => setTab(false)}>
          Inmersión
        </button>
        <button aria-pressed={tab} onClick={() => setTab(true)}>
          Pase · Nv. {level}
        </button>
      </div>
      {tab ? (
        <div className="collection">
          <strong>Mareas de luz · {level}/30</strong>
          <progress value={Math.min(3000, profile.xp)} max={3000} />
          <p>+50 pts por nivel · Un color cada 5 niveles</p>
          <div className="swatches">
            {coatings.map((color, i) => (
              <button
                key={color}
                disabled={i * 5 > level}
                aria-label={'Color de nivel ' + i * 5}
                aria-pressed={profile.tint === i}
                style={{ color }}
                onClick={() => choose('tint', i)}
              >
                {i * 5 > level ? i * 5 : '●'}
              </button>
            ))}
          </div>
          <p>
            {profile.xp} XP · {profile.victories} expediciones completas
          </p>
          <div className="atlas">
            {BIOMES.map((b, i) => (
              <span key={b.id} title={hints[i]}>
                {profile.discovered & (1 << i) ? '◆ ' + b.name : '◇ ' + b.minDepth + ' m'}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <>
          <select
            aria-label="Modo de juego"
            value={profile.route}
            onChange={(e) => choose('route', +e.target.value)}
          >
            {routes.map(([name], i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
          <p>{routes[profile.route][1]}</p>
          {profile.route === 2 && (
            <p>Marca semanal · {profile.week === routeSeed(2) ? profile.weeklyBest : 0} pts</p>
          )}
          {profile.route === 4 && (
            <p>
              {profile.daily === routeSeed(4)
                ? 'Bono diario recibido'
                : 'Primer éxito del día · +100 XP'}
            </p>
          )}
          <div className="forms">
            {forms.map(([name], i) => (
              <button key={name} aria-pressed={profile.form === i} onClick={() => choose('form', i)}>
                {name}
              </button>
            ))}
          </div>
          <p>
            <b>{forms[profile.form][1]}</b> · {forms[profile.form][2]}
          </p>
        </>
      )}
    </div>
  );
}

export function Objective({ snapshot: s }: { snapshot: HudSnapshot }) {
  if (s.mode !== 'playing' || s.boss) return null;
  const goal = [
    '∞',
    s.depth + ' / 3000 m · ' + (s.planktonCount % 5) + '/5 ♥',
    120 - (s.seconds ?? 0) + ' s',
    s.planktonCount + ' / 15 plancton',
    s.depth + ' / 1000 m'
  ][profile.route];
  return (
    <div className="objective">
      {goal} · {s.isCharging ? forms[profile.form][1] : hints[s.biomeIndex]}
    </div>
  );
}
