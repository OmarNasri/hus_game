/** Sim events: feedback only (audio, UI log, VFX), never game logic. Events carry ids and numbers, never display text. */
import type { Alert, DayStats } from './snapshot';
import type { Acuity, CollapseCause, EntityId } from './types';

/** All events the sim can emit. */
export type SimEvent =
  | { type: 'patientArrived'; patientId: EntityId; acuity: Acuity; conditionId: string }
  | { type: 'patientAdmitted'; patientId: EntityId }
  | { type: 'stepStarted' | 'stepCompleted'; patientId: EntityId; stepIndex: number; slotId: string }
  /** income in EUR */
  | { type: 'patientDischarged'; patientId: EntityId; income: number }
  | { type: 'patientDied' | 'patientWalkedOut'; patientId: EntityId }
  | { type: 'staffCalledIn' | 'staffLeft'; staffId: EntityId }
  /** amount in supply units */
  | { type: 'suppliesDelivered'; amount: number }
  | { type: 'alertRaised' | 'alertCleared'; alert: Alert }
  /** fundsAfter in EUR */
  | { type: 'dayEnded'; day: number; stats: DayStats; fundsAfter: number }
  | { type: 'upgradePurchased'; upgradeId: string }
  | { type: 'tierUnlocked'; tier: number }
  | { type: 'staffHired' | 'trainingStarted' | 'trainingCompleted'; staffId: EntityId }
  | { type: 'researchStarted' | 'researchCompleted'; projectId: string }
  | { type: 'contractOffered' | 'contractAccepted' | 'contractCompleted' | 'contractFailed'; contractId: string }
  | { type: 'auditResult'; level: number; passed: boolean }
  | { type: 'wardEventStarted' | 'wardEventEnded'; eventId: string }
  /** loan in EUR */
  | { type: 'loanChanged'; loan: number }
  | { type: 'collapsed'; cause: CollapseCause }
  /** each day end */
  | { type: 'leagueUpdated'; playerRank: number }
  /** player rank moved */
  | { type: 'rankChanged'; from: number; to: number }
  | { type: 'roundEnded'; round: number; playerRank: number; roundsAtTop: number }
  /** also reused for rival stage news with eventId 'stage:<rivalId>:<n>' */
  | { type: 'marketEventStarted' | 'marketEventEnded'; eventId: string }
  | { type: 'won'; day: number; round: number };

/** Discriminant values of SimEvent. */
export type SimEventType = SimEvent['type'];

/** Minimal typed pub/sub bus. */
export interface IEventBus<E> {
  /** Subscribe; returns an unsubscribe function. */
  on(h: (e: E) => void): () => void;
  /** Deliver an event to all current subscribers. */
  emit(e: E): void;
}
