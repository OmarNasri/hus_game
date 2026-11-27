import type { Bot } from './types';

/** Does nothing: manual policy, no orders, no staff moves. (The runner still passes the day-end pause.) */
export const IdleBot: Bot = { id: 'idle', decide() { /* intentionally empty */ } };
