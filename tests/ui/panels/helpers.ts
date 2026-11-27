import type { PatientView, StaffView } from '../../../src/engine/contracts';
export function patient(id: number, over: Partial<PatientView> = {}): PatientView {
  return { id, conditionId: 'infection', acuity: 3, phase: 'waiting', stability: 80, waitedMin: 10, stepIndex: -1, stepProgress: 0, slotId: null, staffIds: [], ...over };
}
export function staff(id: number, over: Partial<StaffView> = {}): StaffView {
  return { id, name: `Name${id}`, role: 'nurse', post: 'ward', state: 'idle', fatigue: 10, patientId: null, temporary: false, shiftEndsInMin: null, skillLevel: 1, specialty: null, wagePerDay: 100, trainingEndsDay: null, ...over };
}

