/** Dev-only mock layout, render config and snapshot for the renderer skeleton (no sim needed). */
import type { GameConfig, LayoutConfig, RenderConfig } from '../../engine/contracts/config';
import type { PatientView, SlotView, StaffView, WorldSnapshot } from '../../engine/contracts/snapshot';

export const MOCK_RENDER: RenderConfig = {
  tileWidthPx: 64, tileHeightPx: 32, elevationPxPerMeter: 24,
  zoomMin: 0.35, zoomMax: 2, panSpeedPxPerSec: 600, wheelZoomStep: 1.1, fitPaddingPx: 24,
  wallHeightMeters: 1.2, furnitureHeightMeters: 0.6,
  kindOrder: { floor: 0, furniture: 1, agent: 2, overlay: 3 },
  moveTweenSec: 0.25,
  postWaypoints: { emergency: 'wp-emergency', ward: 'wp-ward', diagnostics: 'wp-ward', theatre: 'wp-ward', clinic: 'wp-ward' },
  restWaypoint: 'wp-staff-room', corridorWaypoints: ['wp-c1', 'wp-c2'], walkSpeedMps: 4,
  palette: {
    floor: '#c9c3b4', wall: '#8f9aa3', background: '#2b3138', label: '#2b3138', selection: '#ffd166',
    acuity1: '#d1495b', acuity2: '#edae49', acuity3: '#66a182', doctor: '#2e86ab', nurse: '#7bb274',
  },
};

export const MOCK_LAYOUT: LayoutConfig = {
  rooms: [
    { id: 'waiting', x: 0, y: 0, w: 12, h: 10, labelKey: 'room.waiting', unlockTier: 1 },
    { id: 'triage', x: 12, y: 0, w: 8, h: 10, labelKey: 'room.triage', unlockTier: 1 },
    { id: 'emergency', x: 20, y: 0, w: 20, h: 10, labelKey: 'room.emergency', unlockTier: 1 },
    { id: 'ward', x: 0, y: 10, w: 28, h: 14, labelKey: 'room.ward', unlockTier: 1 },
    { id: 'staffroom', x: 28, y: 10, w: 12, h: 14, labelKey: 'room.staffroom', unlockTier: 1 },
    { id: 'imaging', x: 40, y: 0, w: 16, h: 12, labelKey: 'room.imaging', unlockTier: 3 },
  ],
  slots: [
    { id: 'seat-1', kind: 'seat', roomId: 'waiting', x: 2, y: 3, unlockTier: 1 },
    { id: 'seat-2', kind: 'seat', roomId: 'waiting', x: 4, y: 3, unlockTier: 1 },
    { id: 'seat-3', kind: 'seat', roomId: 'waiting', x: 6, y: 3, unlockTier: 1 },
    { id: 'triage-1', kind: 'triageDesk', roomId: 'triage', x: 15, y: 4, unlockTier: 1 },
    { id: 'bay-1', kind: 'bay', roomId: 'emergency', x: 24, y: 4, unlockTier: 1 },
    { id: 'bay-2', kind: 'bay', roomId: 'emergency', x: 30, y: 4, unlockTier: 1 },
    { id: 'bed-1', kind: 'bed', roomId: 'ward', x: 4, y: 14, unlockTier: 1 },
    { id: 'bed-2', kind: 'bed', roomId: 'ward', x: 8, y: 14, unlockTier: 1 },
  ],
  entrance: { x: 1, y: 8 },
  waypoints: [
    { id: 'wp-1', x: 12, y: 12 }, { id: 'wp-2', x: 26, y: 8 }, { id: 'wp-3', x: 20, y: 16 },
    { id: 'wp-emergency', x: 26, y: 8 }, { id: 'wp-ward', x: 12, y: 12 }, { id: 'wp-staff-room', x: 34, y: 16 },
    { id: 'wp-c1', x: 4, y: 11 }, { id: 'wp-c2', x: 20, y: 11 },
  ],
};

/** What PixiRenderer.init actually reads from GameConfig. */
export function mockGameConfig(): GameConfig {
  return { render: MOCK_RENDER, layout: MOCK_LAYOUT } as unknown as GameConfig;
}

export const MOCK_STRINGS: Record<string, string> = {
  'room.waiting': 'Waiting room', 'room.triage': 'Triage', 'room.emergency': 'Emergency',
  'room.ward': 'Ward', 'room.staffroom': 'Staff room', 'room.imaging': 'Imaging',
};

export function mockTranslate(key: string): string { return MOCK_STRINGS[key] ?? key; }

function slot(id: string, occupantId: number | null): SlotView {
  const s = MOCK_LAYOUT.slots.find((x) => x.id === id);
  if (!s) throw new Error(`mock slot ${id}`);
  return { id, kind: s.kind, roomId: s.roomId, x: s.x, y: s.y, occupantId, covered: true, locked: false };
}

function patient(id: number, acuity: 1 | 2 | 3, slotId: string | null): PatientView {
  return {
    id, conditionId: 'minor-injury', acuity, phase: slotId ? 'treating' : 'waiting', stability: 80, waitedMin: 0,
    stepIndex: slotId ? 0 : -1, stepProgress: 0, slotId, staffIds: [],
  };
}

function staff(id: number, role: 'doctor' | 'nurse', patientId: number | null): StaffView {
  return {
    id, name: `Staff ${id}`, role, post: role === 'doctor' ? 'emergency' : 'ward', state: patientId ? 'busy' : 'idle',
    fatigue: 10, patientId, temporary: false, shiftEndsInMin: null, skillLevel: 1, specialty: null, wagePerDay: 100,
    trainingEndsDay: null,
  };
}

/** Minimal snapshot: only the fields the renderer reads are meaningful; the rest is cast. */
export function mockSnapshot(tier = 1): WorldSnapshot {
  const patients = [
    patient(1, 3, 'seat-1'), patient(2, 2, 'seat-2'), patient(3, 1, 'bay-1'), patient(4, 3, 'bed-1'), patient(5, 2, null),
  ];
  const slots = MOCK_LAYOUT.slots.map((s) => {
    const p = patients.find((x) => x.slotId === s.id);
    return slot(s.id, p ? p.id : null);
  });
  return {
    tick: 0, tier, speed: 1, strain: 0, strainLevel: 'ok', patients, slots,
    staff: [staff(101, 'doctor', 3), staff(102, 'nurse', 4), staff(103, 'nurse', null)],
  } as unknown as WorldSnapshot;
}
