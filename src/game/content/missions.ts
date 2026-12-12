/**
 * Daily and weekly missions (Phase 9). Boards are generated deterministically from the
 * calendar key, so every player gets the same missions on the same day offline.
 */
import type { MissionBoard } from '../meta/metaStore';
import type { RunSummary } from '../meta/runSummary';

export type MissionMetric =
  | 'depth_single'
  | 'depth_total'
  | 'plankton'
  | 'secrets'
  | 'pulses'
  | 'charged'
  | 'bonuses'
  | 'perks'
  | 'runs'
  | 'flow'
  | 'abilities'
  | 'stealth'
  | 'bosses'
  | 'flawless';

export interface MissionTemplate {
  readonly id: string;
  readonly metric: MissionMetric;
  readonly target: number;
  readonly pearls: number;
  readonly xp: number;
  readonly weekly: boolean;
}

const M = (id: string, metric: MissionMetric, target: number, pearls: number, xp: number, weekly = false): MissionTemplate => ({
  id,
  metric,
  target,
  pearls,
  xp,
  weekly
});

export const MISSION_TEMPLATES: readonly MissionTemplate[] = Object.freeze([
  M('d_depth_400', 'depth_single', 400, 10, 60),
  M('d_depth_800', 'depth_single', 800, 15, 90),
  M('d_total_1500', 'depth_total', 1500, 10, 70),
  M('d_plankton_60', 'plankton', 60, 10, 60),
  M('d_secret_1', 'secrets', 1, 15, 80),
  M('d_pulses_40', 'pulses', 40, 8, 50),
  M('d_charged_10', 'charged', 10, 10, 60),
  M('d_bonus_5', 'bonuses', 5, 10, 60),
  M('d_runs_3', 'runs', 3, 8, 50),
  M('d_flow_3', 'flow', 3, 10, 60),
  M('d_ability_5', 'abilities', 5, 10, 60),
  M('d_stealth_6', 'stealth', 6, 12, 70),
  M('w_total_10k', 'depth_total', 10000, 60, 400, true),
  M('w_secrets_6', 'secrets', 6, 60, 400, true),
  M('w_plankton_500', 'plankton', 500, 50, 350, true),
  M('w_perks_15', 'perks', 15, 50, 350, true),
  M('w_boss_2', 'bosses', 2, 70, 450, true),
  M('w_depth_2000', 'depth_single', 2000, 80, 500, true),
  M('w_flawless_600', 'flawless', 600, 70, 450, true)
]);

export function getMissionTemplate(id: string): MissionTemplate | undefined {
  return MISSION_TEMPLATES.find((m) => m.id === id);
}

export function dayKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

/** ISO-like week key (UTC): year + week number. */
export function weekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick(pool: readonly MissionTemplate[], count: number, seed: number): MissionTemplate[] {
  const arr = [...pool];
  let s = seed || 1;
  const out: MissionTemplate[] = [];
  while (out.length < count && arr.length > 0) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out.push(arr.splice(s % arr.length, 1)[0]);
  }
  return out;
}

export function generateBoard(key: string, weekly: boolean): MissionBoard {
  const pool = MISSION_TEMPLATES.filter((m) => m.weekly === weekly);
  const items = pick(pool, weekly ? 3 : 3, hashString(key)).map((t) => ({ id: t.id, progress: 0, claimed: false }));
  return { key, items };
}

/** Ensures the boards match the current day / week, regenerating when they roll over. */
export function refreshBoards(missions: { daily: MissionBoard; weekly: MissionBoard }, now: Date): boolean {
  let changed = false;
  const dk = dayKey(now);
  const wk = weekKey(now);
  if (missions.daily.key !== dk) {
    missions.daily = generateBoard(dk, false);
    changed = true;
  }
  if (missions.weekly.key !== wk) {
    missions.weekly = generateBoard(wk, true);
    changed = true;
  }
  return changed;
}

export function runMetricValue(metric: MissionMetric, run: Readonly<RunSummary>): { value: number; cumulative: boolean } {
  switch (metric) {
    case 'depth_single':
      return { value: run.depth, cumulative: false };
    case 'depth_total':
      return { value: run.depth, cumulative: true };
    case 'plankton':
      return { value: run.plankton, cumulative: true };
    case 'secrets':
      return { value: run.secrets, cumulative: true };
    case 'pulses':
      return { value: run.pulses, cumulative: true };
    case 'charged':
      return { value: run.chargedPulses, cumulative: true };
    case 'bonuses':
      return { value: run.bonuses, cumulative: true };
    case 'perks':
      return { value: run.perks, cumulative: true };
    case 'runs':
      return { value: 1, cumulative: true };
    case 'flow':
      return { value: run.flowShifts, cumulative: true };
    case 'abilities':
      return { value: run.abilities, cumulative: true };
    case 'stealth':
      return { value: run.bestStealth, cumulative: false };
    case 'bosses':
      return { value: run.minibosses + (run.leviathan ? 1 : 0), cumulative: true };
    case 'flawless':
      return { value: run.hits === 0 ? run.depth : 0, cumulative: false };
  }
}

/** Applies a run to a board; returns ids of missions that just reached their target. */
export function applyRunToBoard(board: MissionBoard, run: Readonly<RunSummary>): string[] {
  const done: string[] = [];
  for (const item of board.items) {
    const t = getMissionTemplate(item.id);
    if (!t || item.progress >= t.target) continue;
    const { value, cumulative } = runMetricValue(t.metric, run);
    item.progress = Math.min(t.target, cumulative ? item.progress + value : Math.max(item.progress, value));
    if (item.progress >= t.target) done.push(item.id);
  }
  return done;
}
