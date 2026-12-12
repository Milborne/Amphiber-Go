import test from 'node:test';
import assert from 'node:assert/strict';
import { ES } from './es';
import { EN } from './en';
import { ACHIEVEMENTS } from '../../game/content/achievements';
import { COSMETICS } from '../../game/content/cosmetics';
import { BONUS_IDS } from '../../game/content/bonuses';
import { RELICS, SECRET_PLACES } from '../../game/content/secrets';
import { ENEMY_FAMILIES } from '../../game/core/worldGen';
import { MODE_ORDER } from '../../game/content/modes';
import { BOSSES } from '../../game/systems/bosses';
import { MISSION_TEMPLATES } from '../../game/content/missions';

test('M11 I18N: Spanish and English dictionaries have identical keys', () => {
  const es = Object.keys(ES).sort();
  const en = Object.keys(EN).sort();
  assert.deepEqual(es.filter((k) => !(k in EN)), [], 'missing in EN');
  assert.deepEqual(en.filter((k) => !(k in ES)), [], 'missing in ES');
});

test('M11 I18N: every content id has a localized name', () => {
  const need: string[] = [];
  for (const a of ACHIEVEMENTS) need.push(`ach.${a.id}`, `ach.${a.id}.desc`);
  for (const c of COSMETICS) need.push(`cos.${c.id}`);
  for (const b of BONUS_IDS) need.push(`bonus.${b}.name`, `bonus.${b}.desc`);
  for (const p of SECRET_PLACES) need.push(p.nameKey);
  for (const r of RELICS) need.push(`relic.${r}`);
  for (const f of ENEMY_FAMILIES) need.push(`enemy.${f}`, `enemy.${f}.desc`);
  for (const m of MODE_ORDER) need.push(`mode.${m}`, `mode.${m}.desc`);
  for (const b of Object.keys(BOSSES)) need.push(`boss.${b}`);
  for (const m of new Set(MISSION_TEMPLATES.map((t) => t.metric))) need.push(`mission.${m}`);
  for (let i = 0; i < 7; i++) need.push(`biome.${i}`);
  const missing = need.filter((k) => !ES[k] || !EN[k]);
  assert.deepEqual(missing, []);
});
