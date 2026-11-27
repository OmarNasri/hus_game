/** Player intent. Queued by the app and applied at the start of the next tick (deterministic and replayable). */
import type { EntityId, Policy, Role, Speed, Zone } from './types';

/** All player commands. Commands from 'purchaseUpgrade' to 'startNextDay' return 'invalidState' until their sim module exists. */
export type Command =
  | { type: 'admit'; patientId: EntityId }
  | { type: 'setPolicy'; policy: Policy }
  | { type: 'setPost'; staffId: EntityId; post: Zone }
  | { type: 'restStaff'; staffId: EntityId }
  /** batches of SupplyBatchSize units each */
  | { type: 'orderSupplies'; batches: number }
  | { type: 'callInStaff'; role: Role }
  | { type: 'setSpeed'; speed: Speed }
  | { type: 'purchaseUpgrade'; upgradeId: string }
  | { type: 'hireStaff'; candidateId: number }
  | { type: 'trainStaff'; staffId: EntityId; programId: string }
  | { type: 'startResearch'; projectId: string }
  | { type: 'respondContract'; contractId: string; accept: boolean }
  /** param unit depends on the rule kind */
  | { type: 'setAutomation'; ruleId: string; enabled: boolean; param?: number }
  /** amount in EUR */
  | { type: 'takeLoan' | 'repayLoan'; amount: number }
  | { type: 'requestEmergencyFunding' }
  /** after the DaySummary screen */
  | { type: 'startNextDay' }
  /** after the Victory screen: status 'won' -> 'running' */
  | { type: 'continueEndless' };

/** Discriminant values of Command. */
export type CommandType = Command['type'];

/** Outcome of validating a command. */
export interface CommandResult {
  readonly ok: boolean;
  /** set when ok is false */
  readonly reason?: 'unknownEntity' | 'notAllowed' | 'insufficientFunds' | 'noSlot' | 'invalidState';
}
