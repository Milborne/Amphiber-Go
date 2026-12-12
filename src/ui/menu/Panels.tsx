import { canToggleFullscreen, enterFullscreen, exitFullscreen } from '../../platform/fullscreen';
import { memo, useState, type ReactNode } from 'react';
import type { GameEngine } from '../../game/runtime/gameEngine';
import type { MetaProfile, MetaSettings } from '../../game/meta/metaStore';
import { ACHIEVEMENTS } from '../../game/content/achievements';
import { COSMETICS, cosmeticsBySlot, isCosmeticOwned, type CosmeticDefinition, type CosmeticSlot } from '../../game/content/cosmetics';
import { getMissionTemplate } from '../../game/content/missions';
import { PASS_TRACK, passProgress } from '../../game/content/pass';
import { RELICS, SECRET_PLACES, SECRET_TYPES } from '../../game/content/secrets';
import { ENEMY_FAMILIES } from '../../game/core/worldGen';
import { claimMission, claimPassLevel, levelFromXp } from '../../game/meta/progression';
import { useT } from '../i18n';

export type PanelId = 'missions' | 'collection' | 'pass' | 'profile' | 'settings';

const rgb = (c: readonly [number, number, number], a = 1) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="sheet-close" onClick={onClose} aria-label={t('ui.close')}>
            ✕
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

function Tabs<T extends string>({ tabs, value, onChange }: { tabs: readonly { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((tb) => (
        <button key={tb.id} type="button" role="tab" aria-selected={value === tb.id} className={value === tb.id ? 'tab on' : 'tab'} onClick={() => onChange(tb.id)}>
          {tb.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- missions */

function MissionsPanel({ meta, engine }: { meta: Readonly<MetaProfile>; engine: GameEngine }) {
  const t = useT();
  const claim = (id: string) => engine.getMetaStore()?.update((p) => void claimMission(p, id), true);
  const board = (title: string, items: MetaProfile['missions']['daily']['items']) => (
    <section className="mission-board">
      <h3>{title}</h3>
      {items.length === 0 && <p className="muted">{t('missions.none')}</p>}
      {items.map((m) => {
        const tpl = getMissionTemplate(m.id);
        if (!tpl) return null;
        const done = m.progress >= tpl.target;
        return (
          <div key={m.id} className={`mission${done ? ' done' : ''}${m.claimed ? ' claimed' : ''}`}>
            <div className="mission-text">
              <div className="mission-title">{t(`mission.${tpl.metric}`, { n: tpl.target })}</div>
              <div className="bar">
                <span style={{ width: `${Math.min(100, (m.progress / tpl.target) * 100)}%` }} />
              </div>
              <div className="mission-meta">
                {Math.floor(m.progress)}/{tpl.target} · +{tpl.pearls} ◆ · +{tpl.xp} XP
              </div>
            </div>
            <button type="button" className="btn-small" disabled={!done || m.claimed} onClick={() => claim(m.id)}>
              {m.claimed ? t('missions.claimed') : t('missions.claim')}
            </button>
          </div>
        );
      })}
    </section>
  );
  return (
    <>
      {board(t('missions.daily'), meta.missions.daily.items)}
      {board(t('missions.weekly'), meta.missions.weekly.items)}
    </>
  );
}

/* ---------------------------------------------------------------- collection */

type CollectionTab = 'bestiary' | 'secrets' | 'relics' | 'achievements' | 'wardrobe';

function CollectionPanel({ meta, engine }: { meta: Readonly<MetaProfile>; engine: GameEngine }) {
  const t = useT();
  const [tab, setTab] = useState<CollectionTab>('bestiary');
  const [slot, setSlot] = useState<CosmeticSlot>('skin');
  const level = levelFromXp(meta.account.xp).level;
  const ownInput = { level, unlocked: meta.unlocks.cosmetics, achievements: meta.achievements, relics: meta.relics.length };
  const equip = (c: CosmeticDefinition) =>
    engine.getMetaStore()?.update((p) => {
      if (!isCosmeticOwned(c, ownInput)) return;
      // Items earned by level / achievement / relics are recorded as unlocked so the saved
      // selection survives profile validation (which only trusts the unlock list)
      if (!p.unlocks.cosmetics.includes(c.id)) p.unlocks.cosmetics.push(c.id);
      p.selection[c.slot] = c.id;
    }, true);
  const buy = (c: CosmeticDefinition) =>
    engine.getMetaStore()?.update((p) => {
      if (c.source.kind !== 'pearls' || p.account.pearls < c.source.price || p.unlocks.cosmetics.includes(c.id)) return;
      p.account.pearls -= c.source.price;
      p.unlocks.cosmetics.push(c.id);
    }, true);
  const sourceLabel = (c: CosmeticDefinition) => {
    const s = c.source;
    switch (s.kind) {
      case 'level':
        return t('cos.src.level', { n: s.level });
      case 'pearls':
        return `${s.price} ◆`;
      case 'achievement':
        return t('cos.src.achievement', { name: t(`ach.${s.id}`) });
      case 'pass':
        return t(s.premium ? 'cos.src.passPremium' : 'cos.src.pass', { n: s.level });
      case 'pack':
        return t('cos.src.pack');
      case 'relics':
        return t('cos.src.relics', { n: s.count });
      default:
        return '';
    }
  };
  return (
    <>
      <Tabs
        tabs={[
          { id: 'bestiary', label: t('col.bestiary') },
          { id: 'secrets', label: t('col.secrets') },
          { id: 'relics', label: t('col.relics') },
          { id: 'achievements', label: t('col.achievements') },
          { id: 'wardrobe', label: t('col.wardrobe') }
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'bestiary' && (
        <div className="grid-cards">
          {ENEMY_FAMILIES.map((f) => {
            const b = meta.bestiary[f];
            const known = !!b && b.revealed > 0;
            return (
              <div key={f} className={`card${known ? '' : ' locked'}`}>
                <div className="card-title">{known ? t(`enemy.${f}`) : '???'}</div>
                <div className="card-sub">{known ? t(`enemy.${f}.desc`) : t('col.unknownCreature')}</div>
                {known && <div className="card-meta">{t(b.revealed === 1 ? 'col.revealed.one' : 'col.revealed', { n: b.revealed })}</div>}
              </div>
            );
          })}
        </div>
      )}
      {tab === 'secrets' && (
        <>
          <p className="muted">{t('col.secretsCount', { n: Object.keys(meta.secrets).length, total: SECRET_PLACES.length })}</p>
          <div className="grid-cards">
            {SECRET_PLACES.map((p) => {
              const rec = meta.secrets[p.id];
              return (
                <div key={p.id} className={`card${rec ? '' : ' locked'}`} style={rec ? { borderColor: rgb(SECRET_TYPES[p.type].rgb, 0.6) } : undefined}>
                  <div className="card-title">{rec ? t(p.nameKey) : '???'}</div>
                  <div className="card-sub">{t(`secret.type.${p.type}`)} · {t(`biome.${p.biome}`)}</div>
                  {rec && <div className="card-meta">{t(rec.found === 1 ? 'col.visits.one' : 'col.visits', { n: rec.found })}</div>}
                </div>
              );
            })}
          </div>
        </>
      )}
      {tab === 'relics' && (
        <div className="grid-cards">
          {RELICS.map((r) => (
            <div key={r} className={`card${meta.relics.includes(r) ? '' : ' locked'}`}>
              <div className="card-title">{meta.relics.includes(r) ? t(`relic.${r}`) : '???'}</div>
            </div>
          ))}
        </div>
      )}
      {tab === 'achievements' && (
        <>
          <p className="muted">{t('col.achCount', { n: Object.keys(meta.achievements).length, total: ACHIEVEMENTS.length })}</p>
          <div className="ach-list">
            {ACHIEVEMENTS.map((a) => {
              const got = meta.achievements[a.id] !== undefined;
              return (
                <div key={a.id} className={`ach${got ? ' got' : ''}`}>
                  <span className="ach-icon" aria-hidden="true">{got ? '★' : '☆'}</span>
                  <div>
                    <div className="ach-title">{t(`ach.${a.id}`)}</div>
                    <div className="ach-desc">{t(`ach.${a.id}.desc`)}</div>
                  </div>
                  <span className="ach-reward">+{a.pearls} ◆</span>
                </div>
              );
            })}
          </div>
        </>
      )}
      {tab === 'wardrobe' && (
        <>
          <Tabs
            tabs={[
              { id: 'skin' as const, label: t('cos.slot.skin') },
              { id: 'hat' as const, label: t('cos.slot.hat') },
              { id: 'trail' as const, label: t('cos.slot.trail') }
            ]}
            value={slot}
            onChange={setSlot}
          />
          <p className="muted">
            {t('cos.owned', { n: COSMETICS.filter((c) => isCosmeticOwned(c, ownInput)).length, total: COSMETICS.length })} · {meta.account.pearls} ◆
          </p>
          <div className="grid-cards">
            {cosmeticsBySlot(slot).map((c) => {
              const owned = isCosmeticOwned(c, ownInput);
              const equipped = meta.selection[c.slot] === c.id;
              const canBuy = !owned && c.source.kind === 'pearls' && meta.account.pearls >= c.source.price;
              return (
                <div key={c.id} className={`card cosmetic${owned ? '' : ' locked'}${equipped ? ' equipped' : ''}`}>
                  <span className="swatch" style={{ background: rgb(c.rgb) }} aria-hidden="true" />
                  <div className="card-title">{t(`cos.${c.id}`)}</div>
                  <div className="card-sub">{owned ? (equipped ? t('cos.equipped') : t('cos.ownedOne')) : sourceLabel(c)}</div>
                  {owned && !equipped && (
                    <button type="button" className="btn-small" onClick={() => equip(c)}>
                      {t('cos.equip')}
                    </button>
                  )}
                  {canBuy && (
                    <button type="button" className="btn-small" onClick={() => buy(c)}>
                      {t('cos.buy')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <p className="muted small">{t('cos.noPayToWin')}</p>
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- pass */

function PassPanel({ meta, engine, onBuyPremium }: { meta: Readonly<MetaProfile>; engine: GameEngine; onBuyPremium?: () => void }) {
  const t = useT();
  const prog = passProgress(meta.pass.xp);
  const claim = (level: number, premium: boolean) => engine.getMetaStore()?.update((p) => void claimPassLevel(p, level, premium), true);
  const label = (r: (typeof PASS_TRACK)[number]['free']) => (r.kind === 'pearls' ? `${r.amount} ◆` : t(`cos.${r.id}`));
  return (
    <>
      <div className="pass-head">
        <div>
          {t('pass.season', { n: meta.pass.season })} · {t('pass.level', { n: prog.level })}
        </div>
        <div className="bar">
          <span style={{ width: `${(prog.into / prog.need) * 100}%` }} />
        </div>
        {!meta.pass.premium && onBuyPremium && (
          <button type="button" className="btn-small gold" onClick={onBuyPremium}>
            {t('pass.unlockPremium')}
          </button>
        )}
      </div>
      <div className="pass-track">
        {PASS_TRACK.map((lv) => {
          const reached = prog.level >= lv.level;
          const fc = meta.pass.claimedFree.includes(lv.level);
          const pc = meta.pass.claimedPremium.includes(lv.level);
          return (
            <div key={lv.level} className={`pass-row${reached ? ' reached' : ''}`}>
              <span className="pass-lv">{lv.level}</span>
              <button type="button" className="pass-cell" disabled={!reached || fc} onClick={() => claim(lv.level, false)}>
                {fc ? '✓ ' : ''}
                {label(lv.free)}
              </button>
              <button type="button" className="pass-cell premium" disabled={!reached || pc || !meta.pass.premium} onClick={() => claim(lv.level, true)}>
                {pc ? '✓ ' : meta.pass.premium ? '' : '🔒 '}
                {label(lv.premium)}
              </button>
            </div>
          );
        })}
      </div>
      <p className="muted small">{t('pass.note')}</p>
    </>
  );
}

/* ---------------------------------------------------------------- profile */

function ProfilePanel({ meta }: { meta: Readonly<MetaProfile> }) {
  const t = useT();
  const lv = levelFromXp(meta.account.xp);
  const s = meta.stats;
  const rows: Array<[string, string | number]> = [
    [t('stat.runs'), s.runs],
    [t('stat.totalDepth'), `${s.totalDepth} m`],
    [t('stat.bestDepth'), `${Math.max(...Object.values(meta.modeRecords).map((r) => r.bestDepth))} m`],
    [t('stat.plankton'), s.totalPlankton],
    [t('stat.pulses'), s.pulses],
    [t('stat.charged'), s.chargedPulses],
    [t('stat.secrets'), s.secretsEntered],
    [t('stat.bosses'), s.bossesDefeated],
    [t('stat.leviathan'), s.leviathanDefeated],
    [t('stat.bonuses'), s.bonusesCollected],
    [t('stat.bestStealth'), `×${s.bestStealth}`],
    [t('stat.time'), `${Math.floor(s.playSeconds / 60)} min`]
  ];
  return (
    <>
      <div className="profile-head">
        <div className="profile-level">{lv.level}</div>
        <div className="profile-xp">
          <div>{t('profile.level', { n: lv.level })}</div>
          <div className="bar">
            <span style={{ width: `${(lv.into / lv.need) * 100}%` }} />
          </div>
          <div className="muted small">
            {lv.into}/{lv.need} XP · {meta.account.pearls} ◆
          </div>
        </div>
      </div>
      <h3>{t('profile.records')}</h3>
      <div className="stat-grid">
        {(Object.keys(meta.modeRecords) as Array<keyof MetaProfile['modeRecords']>).map((m) => (
          <div key={m} className="stat">
            <span>{t(`mode.${m}`)}</span>
            <strong>
              {meta.modeRecords[m].bestScore} · {meta.modeRecords[m].bestDepth} m
            </strong>
          </div>
        ))}
      </div>
      <h3>{t('profile.stats')}</h3>
      <div className="stat-grid">
        {rows.map(([k, v]) => (
          <div key={k} className="stat">
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- settings */

function SettingsPanel({ meta, engine, onPrivacy, onRestore }: { meta: Readonly<MetaProfile>; engine: GameEngine; onPrivacy?: () => void; onRestore?: () => void }) {
  const t = useT();
  const st = meta.settings;
  const set = (patch: Partial<MetaSettings>) => engine.updateSettings(patch);
  const range = (key: 'sensitivity' | 'deadzone' | 'musicVolume' | 'sfxVolume', min: number, max: number, step: number, fmt: (v: number) => string) => (
    <label className="set-row">
      <span>{t(`set.${key}`)}</span>
      <input type="range" min={min} max={max} step={step} value={st[key]} onChange={(e) => set({ [key]: Number(e.target.value) } as Partial<MetaSettings>)} />
      <output>{fmt(st[key])}</output>
    </label>
  );
  const toggle = (key: 'vibration' | 'showControlZone' | 'reducedFlashes' | 'screenShake' | 'fullscreen') => (
    <label className="set-row toggle">
      <span>{t(`set.${key}`)}</span>
      <input
        type="checkbox"
        checked={st[key]}
        onChange={(e) => {
          const on = e.target.checked;
          if (key === 'fullscreen') (on ? enterFullscreen : exitFullscreen)();
          set({ [key]: on } as Partial<MetaSettings>);
        }}
      />
    </label>
  );
  const choice = <K extends 'locale' | 'handedness' | 'quality'>(key: K, options: readonly MetaSettings[K][]) => (
    <div className="set-row">
      <span>{t(`set.${key}`)}</span>
      <div className="seg">
        {options.map((o) => (
          <button key={String(o)} type="button" className={st[key] === o ? 'on' : ''} onClick={() => set({ [key]: o } as Partial<MetaSettings>)}>
            {t(`set.${key}.${String(o)}`)}
          </button>
        ))}
      </div>
    </div>
  );
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <>
      <h3>{t('set.controls')}</h3>
      {range('sensitivity', 0.5, 3, 0.1, (v) => `${v.toFixed(1)}×`)}
      {range('deadzone', 0, 24, 1, (v) => `${v}px`)}
      {choice('handedness', ['right', 'left'])}
      {toggle('showControlZone')}
      {toggle('vibration')}
      <h3>{t('set.audio')}</h3>
      {range('musicVolume', 0, 1, 0.05, pct)}
      {range('sfxVolume', 0, 1, 0.05, pct)}
      <h3>{t('set.display')}</h3>
      {choice('quality', ['auto', 'high', 'low'])}
      {toggle('reducedFlashes')}
      {toggle('screenShake')}
      {canToggleFullscreen() && toggle('fullscreen')}
      {choice('locale', ['es', 'en'])}
      <h3>{t('set.account')}</h3>
      <div className="set-actions">
        {onPrivacy && (
          <button type="button" className="btn-small" onClick={onPrivacy}>
            {t('set.privacy')}
          </button>
        )}
        {onRestore && (
          <button type="button" className="btn-small" onClick={onRestore}>
            {t('set.restore')}
          </button>
        )}
        <button
          type="button"
          className="btn-small danger"
          onClick={() => {
            if (typeof window === 'undefined' || window.confirm(t('set.resetConfirm'))) engine.getMetaStore()?.reset();
          }}
        >
          {t('set.reset')}
        </button>
      </div>
      <p className="muted small">{t('set.controlsHelp')}</p>
    </>
  );
}

export interface MenuPanelsProps {
  readonly panel: PanelId | null;
  readonly meta: Readonly<MetaProfile> | null;
  readonly engine: GameEngine | null;
  readonly onClose: () => void;
  readonly onBuyPremium?: () => void;
  readonly onPrivacy?: () => void;
  readonly onRestore?: () => void;
}

export const MenuPanels = memo(function MenuPanels({ panel, meta, engine, onClose, onBuyPremium, onPrivacy, onRestore }: MenuPanelsProps) {
  const t = useT();
  if (!panel || !meta || !engine) return null;
  return (
    <Sheet title={t(`menu.${panel}`)} onClose={onClose}>
      {panel === 'missions' && <MissionsPanel meta={meta} engine={engine} />}
      {panel === 'collection' && <CollectionPanel meta={meta} engine={engine} />}
      {panel === 'pass' && <PassPanel meta={meta} engine={engine} onBuyPremium={onBuyPremium} />}
      {panel === 'profile' && <ProfilePanel meta={meta} />}
      {panel === 'settings' && <SettingsPanel meta={meta} engine={engine} onPrivacy={onPrivacy} onRestore={onRestore} />}
    </Sheet>
  );
});
