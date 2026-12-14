import { ALL_FAULT_IDS } from '../engine';
import type { FaultId } from '../types/rig';

export type FaultProgressStatus =
  | 'unsolved'
  | 'solved_with_hint'
  | 'solved_independent';

export type TrainingProgressMap = Record<FaultId, FaultProgressStatus>;

const PROGRESS_STORAGE_KEY = 'pc-repair-sim-progress-v1';
const AUDIO_STORAGE_KEY = 'pc-repair-sim-audio-v1';

export function createEmptyProgressMap(): TrainingProgressMap {
  const map = {} as TrainingProgressMap;
  for (const id of ALL_FAULT_IDS) {
    map[id] = 'unsolved';
  }
  return map;
}

export function loadTrainingProgress(): TrainingProgressMap {
  // Always start a fresh session on every page load / reload (no accounts, no persistence)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(PROGRESS_STORAGE_KEY);
    } catch {
      // Storage unavailable (private mode / blocked) — ignore gracefully
    }
  }
  return createEmptyProgressMap();
}

export function saveTrainingProgress(_progress: TrainingProgressMap): void {
  // Intentionally no-op: training progress lives only in memory for the current session
  // and resets automatically whenever the page is reloaded.
}

export function recordFaultSolved(
  progress: TrainingProgressMap,
  faultId: FaultId,
  usedHint: boolean,
): TrainingProgressMap {
  const current = progress[faultId] ?? 'unsolved';
  // Never downgrade an independent solve to solved_with_hint
  if (current === 'solved_independent') {
    return progress;
  }
  const nextStatus: FaultProgressStatus = usedHint
    ? 'solved_with_hint'
    : 'solved_independent';
  if (current === nextStatus) {
    return progress;
  }
  return {
    ...progress,
    [faultId]: nextStatus,
  };
}

export function resetTrainingProgress(): TrainingProgressMap {
  const empty = createEmptyProgressMap();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(PROGRESS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return empty;
}

export function getProgressCounts(progress: TrainingProgressMap): {
  total: number;
  solved: number;
  independent: number;
  withHint: number;
} {
  let independent = 0;
  let withHint = 0;
  for (const id of ALL_FAULT_IDS) {
    if (progress[id] === 'solved_independent') independent += 1;
    else if (progress[id] === 'solved_with_hint') withHint += 1;
  }
  return {
    total: ALL_FAULT_IDS.length,
    solved: independent + withHint,
    independent,
    withHint,
  };
}

export function loadAudioEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(AUDIO_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveAudioEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUDIO_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}
