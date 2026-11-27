import { describe, expect, it } from 'vitest';
import { IllegalTransitionError } from '../../src/engine/core';
import {
  GAME_STATE_TABLE, createGameStateMachine, mergePending, screenForState, stateForEvent, type GameState,
} from '../../src/app/states/gameState';

const ALL = Object.keys(GAME_STATE_TABLE) as GameState[];

describe('game state table', () => {
  it('has every state as a key and only known targets', () => {
    for (const s of ALL) for (const t of GAME_STATE_TABLE[s]) expect(ALL).toContain(t);
  });

  it('starts in Boot and follows the happy path', () => {
    const sm = createGameStateMachine();
    expect(sm.state).toBe('Boot');
    for (const to of ['MainMenu', 'Playing', 'Paused', 'Playing', 'DaySummary', 'Playing', 'Victory', 'Playing', 'GameOver', 'MainMenu'] as const) {
      sm.transition(to);
      expect(sm.state).toBe(to);
    }
  });

  it('Victory continues to Playing or returns to MainMenu, nothing else', () => {
    expect([...GAME_STATE_TABLE.Victory].sort()).toEqual(['MainMenu', 'Playing']);
  });

  it('rejects illegal transitions', () => {
    const sm = createGameStateMachine();
    expect(() => sm.transition('Playing')).toThrow(IllegalTransitionError);
    sm.transition('MainMenu');
    expect(sm.can('Paused')).toBe(false);
    expect(sm.can('GameOver')).toBe(false);
    expect(() => sm.transition('DaySummary')).toThrow(IllegalTransitionError);
  });

  it('nothing but Boot is entered from nowhere', () => {
    for (const s of ALL) expect(GAME_STATE_TABLE[s]).not.toContain('Boot');
  });

  it('maps states to screens', () => {
    expect(screenForState('MainMenu')).toBe('menu');
    expect(screenForState('Paused')).toBe('paused');
    expect(screenForState('DaySummary')).toBe('daySummary');
    expect(screenForState('GameOver')).toBe('gameOver');
    expect(screenForState('Victory')).toBe('victory');
    expect(screenForState('Playing')).toBeNull();
  });

  it('maps sim events to states and merges by priority', () => {
    expect(stateForEvent({ type: 'collapsed', cause: 'debt' })).toBe('GameOver');
    expect(stateForEvent({ type: 'won', day: 1, round: 1 })).toBe('Victory');
    expect(stateForEvent({ type: 'suppliesDelivered', amount: 1 })).toBeNull();
    expect(mergePending('DaySummary', 'GameOver')).toBe('GameOver');
    expect(mergePending('GameOver', 'DaySummary')).toBe('GameOver');
    expect(mergePending('Victory', 'DaySummary')).toBe('Victory');
    expect(mergePending(null, 'DaySummary')).toBe('DaySummary');
    expect(mergePending('Victory', null)).toBe('Victory');
  });
});
