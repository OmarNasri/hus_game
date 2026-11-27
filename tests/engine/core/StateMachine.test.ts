import { describe, expect, it } from 'vitest';
import { IllegalTransitionError, StateMachine } from '../../../src/engine/core';

type S = 'Boot' | 'MainMenu' | 'Playing' | 'Paused' | 'DaySummary' | 'GameOver' | 'Victory';
const table = {
  Boot: ['MainMenu'], MainMenu: ['Playing'], Playing: ['Paused', 'DaySummary', 'GameOver', 'Victory'],
  Paused: ['Playing'], DaySummary: ['Playing'], GameOver: ['MainMenu'], Victory: ['Playing', 'MainMenu'],
} as const;

describe('StateMachine', () => {
  it('follows legal transitions and notifies', () => {
    const m = new StateMachine<S>('Boot', table);
    const log: string[] = [];
    const off = m.onChange((to, from) => log.push(`${from}>${to}`));
    m.transition('MainMenu'); m.transition('Playing'); m.transition('Paused');
    expect(m.state).toBe('Paused');
    off();
    m.transition('Playing');
    expect(log).toEqual(['Boot>MainMenu', 'MainMenu>Playing', 'Playing>Paused']);
  });
  it('throws on illegal transitions and keeps state', () => {
    const m = new StateMachine<S>('Boot', table);
    expect(m.can('Playing')).toBe(false);
    expect(() => m.transition('Playing')).toThrow(IllegalTransitionError);
    expect(m.state).toBe('Boot');
  });
  it('supports victory -> continue and game over -> menu', () => {
    const m = new StateMachine<S>('Playing', table);
    m.transition('Victory'); m.transition('Playing'); m.transition('GameOver'); m.transition('MainMenu');
    expect(m.state).toBe('MainMenu');
  });
  it('rejects an unknown initial state', () => {
    expect(() => new StateMachine<S>('Nope' as S, table)).toThrow();
  });
});
