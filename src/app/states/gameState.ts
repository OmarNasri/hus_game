/** App-level game states and their (pure, unit-tested) transition rules. */
import { StateMachine, type TransitionTable } from '../../engine/core';
import type { SimEvent, UiScreen } from '../../engine/contracts';

/** Top-level application state. */
export type GameState = 'Boot' | 'MainMenu' | 'Playing' | 'Paused' | 'DaySummary' | 'GameOver' | 'Victory';

/** Allowed transitions. Victory goes to Playing on "continue endless" or to MainMenu. */
export const GAME_STATE_TABLE: TransitionTable<GameState> = {
  Boot: ['MainMenu'],
  MainMenu: ['Playing'],
  Playing: ['Paused', 'DaySummary', 'GameOver', 'Victory', 'MainMenu'],
  Paused: ['Playing', 'MainMenu'],
  DaySummary: ['Playing', 'MainMenu'],
  GameOver: ['MainMenu', 'Playing'],
  Victory: ['Playing', 'MainMenu'],
};

/** Create the state machine, starting in Boot. */
export function createGameStateMachine(): StateMachine<GameState> {
  return new StateMachine<GameState>('Boot', GAME_STATE_TABLE);
}

/** States in which the loop advances the simulation. */
export function isSimRunning(s: GameState): boolean {
  return s === 'Playing';
}

/** The overlay screen that belongs to a state (null = no overlay). */
export function screenForState(s: GameState): UiScreen | null {
  switch (s) {
    case 'MainMenu': return 'menu';
    case 'Paused': return 'paused';
    case 'DaySummary': return 'daySummary';
    case 'GameOver': return 'gameOver';
    case 'Victory': return 'victory';
    default: return null;
  }
}

const PRIORITY: Partial<Record<GameState, number>> = { DaySummary: 1, Victory: 2, GameOver: 3 };

/** The state a sim event asks for, or null. dayEnded gives DaySummary, collapsed gives GameOver, won gives Victory. */
export function stateForEvent(e: SimEvent): GameState | null {
  switch (e.type) {
    case 'dayEnded': return 'DaySummary';
    case 'collapsed': return 'GameOver';
    case 'won': return 'Victory';
    default: return null;
  }
}

/** Of two pending requests (several events may come from one tick) keep the more important: GameOver > Victory > DaySummary. */
export function mergePending(a: GameState | null, b: GameState | null): GameState | null {
  if (a === null) return b;
  if (b === null) return a;
  return (PRIORITY[b] ?? 0) > (PRIORITY[a] ?? 0) ? b : a;
}
