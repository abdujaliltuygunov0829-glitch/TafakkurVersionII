// =============================================================================
// Project TAFAKKUR — Deterministic Round 1 Position Assigner
// Pure function; Cloudflare Workers compatible.
// =============================================================================

import type { DebatePosition } from '../../../shared/types/domain.js';

export type PositionAssignmentMethod =
  | 'balanced_history'
  | 'configured'
  | 'deterministic_seed';

export interface AssignPositionInput {
  readonly method: PositionAssignmentMethod;
  readonly historyCounts?: Readonly<Record<DebatePosition, number>>;
  readonly configuredPosition?: DebatePosition;
  readonly seed?: string;
}

/**
 * Deterministic FNV-1a 32-bit hash for reproducible tie-breaking without crypto I/O.
 */
function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function positionFromSeed(seed: string): DebatePosition {
  return fnv1a32(seed) % 2 === 0 ? 'POSITION_A' : 'POSITION_B';
}

export function assignRound1Position(input: AssignPositionInput): DebatePosition {
  if (input.method === 'configured') {
    if (!input.configuredPosition) {
      throw new Error(
        'configuredPosition is required when method is "configured".',
      );
    }
    return input.configuredPosition;
  }

  if (input.method === 'balanced_history') {
    const countA = input.historyCounts?.POSITION_A ?? 0;
    const countB = input.historyCounts?.POSITION_B ?? 0;

    if (countA < countB) return 'POSITION_A';
    if (countB < countA) return 'POSITION_B';

    return positionFromSeed(input.seed ?? 'default-seed');
  }

  // deterministic_seed
  if (!input.seed) {
    throw new Error('seed is required when method is "deterministic_seed".');
  }
  return positionFromSeed(input.seed);
}
