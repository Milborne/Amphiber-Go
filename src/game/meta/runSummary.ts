/**
 * Per-run statistics collected by the engine and fed into progression (Phase 9).
 */
import type { EvolutionId, GameModeId } from './metaStore';

export interface RunSummary {
  mode: GameModeId;
  evolution: EvolutionId;
  depth: number;
  score: number;
  plankton: number;
  seconds: number;
  pulses: number;
  chargedPulses: number;
  hits: number;
  livesLeft: number;
  secrets: number;
  secretTypes: string[];
  secretsCompleted: number;
  bonuses: number;
  perks: number;
  flowShifts: number;
  abilities: number;
  bestStealth: number;
  stealthPickups: number;
  minibosses: number;
  leviathan: boolean;
  /** Creature families revealed by sonar this run (type → count). */
  revealed: Record<string, number>;
  /** Mode objective reached (expedition finished, time attack completed, …). */
  completed: boolean;
  biomeIdx: number;
}

export function createRunSummary(mode: GameModeId = 'endless', evolution: EvolutionId = 'larva'): RunSummary {
  return {
    mode,
    evolution,
    depth: 0,
    score: 0,
    plankton: 0,
    seconds: 0,
    pulses: 0,
    chargedPulses: 0,
    hits: 0,
    livesLeft: 0,
    secrets: 0,
    secretTypes: [],
    secretsCompleted: 0,
    bonuses: 0,
    perks: 0,
    flowShifts: 0,
    abilities: 0,
    bestStealth: 0,
    stealthPickups: 0,
    minibosses: 0,
    leviathan: false,
    revealed: {},
    completed: false,
    biomeIdx: 0
  };
}
