import { describe, expect, it } from 'vitest';
import { actionToCommand, mapKey } from '../../../src/ui/input/keymap';
import { moveFocusIndex, padPresses } from '../../../src/ui/input/gamepad';

describe('mapKey', () => {
  it('maps the documented keys', () => {
    expect(mapKey({ key: ' ' })).toEqual({ type: 'togglePause' });
    expect(mapKey({ key: '1' })).toEqual({ type: 'setSpeed', speed: 1 });
    expect(mapKey({ key: '2' })).toEqual({ type: 'setSpeed', speed: 2 });
    expect(mapKey({ key: '3' })).toEqual({ type: 'setSpeed', speed: 4 });
    expect(mapKey({ key: 'l' })).toEqual({ type: 'toggleLeague' });
    expect(mapKey({ key: 'L' })).toEqual({ type: 'toggleLeague' });
    expect(mapKey({ key: 'f' })).toEqual({ type: 'resetCamera' });
    expect(mapKey({ key: 'a' })).toEqual({ type: 'admit' });
    expect(mapKey({ key: 'Escape' })).toEqual({ type: 'menu' });
  });
  it('Tab cycles patients only on the canvas', () => {
    expect(mapKey({ key: 'Tab' })).toBeNull();
    expect(mapKey({ key: 'Tab', onCanvas: true })).toEqual({ type: 'cycleWaiting', backwards: false });
    expect(mapKey({ key: 'Tab', onCanvas: true, shiftKey: true })).toEqual({ type: 'cycleWaiting', backwards: true });
  });
  it('ignores shift+digit, modifiers, text fields and Space on buttons', () => {
    expect(mapKey({ key: '1', shiftKey: true })).toBeNull();
    expect(mapKey({ key: 'f', ctrlKey: true })).toBeNull();
    expect(mapKey({ key: 'a', inTextField: true })).toBeNull();
    expect(mapKey({ key: ' ', onActivatable: true })).toBeNull();
    expect(mapKey({ key: 'x' })).toBeNull();
  });
});

describe('actionToCommand', () => {
  it('toggles pause using the last running speed', () => {
    expect(actionToCommand({ type: 'togglePause' }, 2, 2)).toEqual({ type: 'setSpeed', speed: 0 });
    expect(actionToCommand({ type: 'togglePause' }, 0, 4)).toEqual({ type: 'setSpeed', speed: 4 });
  });
  it('speed key maps to setSpeed; others are not commands', () => {
    expect(actionToCommand({ type: 'setSpeed', speed: 2 }, 0, 1)).toEqual({ type: 'setSpeed', speed: 2 });
    expect(actionToCommand({ type: 'menu' }, 1, 1)).toBeNull();
  });
});

describe('gamepad helpers', () => {
  it('detects presses on edges only', () => {
    const idle = { buttons: Array(16).fill(false) as boolean[], axes: [0, 0] };
    const a = { buttons: idle.buttons.map((_, i) => i === 0), axes: [0, 0] };
    expect(padPresses(idle, a)).toEqual(['confirm']);
    expect(padPresses(a, a)).toEqual([]);
    expect(padPresses(idle, { ...idle, axes: [0, 0.9] })).toEqual(['down']);
  });
  it('wraps focus', () => {
    expect(moveFocusIndex(2, 3, 'down')).toBe(0);
    expect(moveFocusIndex(0, 3, 'up')).toBe(2);
    expect(moveFocusIndex(-1, 3, 'down')).toBe(0);
    expect(moveFocusIndex(0, 0, 'down')).toBe(-1);
  });
});
