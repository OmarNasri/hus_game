/** Commands the core itself owns, and the full list of command types (for completeness checks). */
import type { Command, CommandResult, CommandType, Policy, Speed } from '../../../engine/contracts';
import type { SimState } from './state';

const ALL: Record<CommandType, true> = {
  admit: true, setPolicy: true, setPost: true, restStaff: true, orderSupplies: true, callInStaff: true, setSpeed: true,
  purchaseUpgrade: true, hireStaff: true, trainStaff: true, startResearch: true, respondContract: true, setAutomation: true,
  takeLoan: true, repayLoan: true, requestEmergencyFunding: true, startNextDay: true, continueEndless: true,
};
/** Every Command['type'] (compile-time exhaustive). */
export const ALL_COMMAND_TYPES: readonly CommandType[] = Object.keys(ALL) as CommandType[];

/** Command types the core handles itself. */
export const CORE_COMMANDS: readonly CommandType[] = ['setSpeed', 'setPolicy'];

/** Day-flow commands the core owns (not in CORE_COMMANDS so unhandledCommands keeps listing them for module-less setups). */
export const LIFECYCLE_COMMANDS: readonly CommandType[] = ['startNextDay', 'continueEndless'];

const SPEEDS: readonly Speed[] = [0, 1, 2, 4];
const POLICIES: readonly Policy[] = ['manual', 'fifo', 'acuity'];

export const OK: CommandResult = { ok: true };
export const invalidState: CommandResult = { ok: false, reason: 'invalidState' };
export const notAllowed: CommandResult = { ok: false, reason: 'notAllowed' };

/** Validates a core command. */
export function validateCore(cmd: Command): CommandResult {
  if (cmd.type === 'setSpeed') return SPEEDS.includes(cmd.speed) ? OK : notAllowed;
  if (cmd.type === 'setPolicy') return POLICIES.includes(cmd.policy) ? OK : notAllowed;
  return invalidState;
}

/** Applies a validated core command. */
export function applyCore(cmd: Command, state: SimState): void {
  if (cmd.type === 'setSpeed') state.speed = cmd.speed;
  else if (cmd.type === 'setPolicy') state.policy = cmd.policy;
}

/** Validates startNextDay (only while the sim waits at a day end) and continueEndless (only after a win). */
export function validateLifecycle(cmd: Command, state: SimState): CommandResult {
  if (cmd.type === 'startNextDay') return state.status === 'running' && state.awaitingNextDay ? OK : invalidState;
  if (cmd.type === 'continueEndless') return state.status === 'won' ? OK : invalidState;
  return invalidState;
}

/** Applies a validated lifecycle command. startNextDay resumes at speed 1; continueEndless marks the win as taken. */
export function applyLifecycle(cmd: Command, state: SimState): void {
  if (cmd.type === 'startNextDay') { state.awaitingNextDay = false; state.speed = 1; }
  else if (cmd.type === 'continueEndless') { state.status = 'running'; state.market.hasWon = true; }
}
