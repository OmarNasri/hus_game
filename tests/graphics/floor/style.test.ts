import { describe, expect, it } from 'vitest';
import { acuityStyle, hash01, parseHex, roomTint, shade } from '../../../src/graphics/floor/style';
import { isRoomUnlocked, planBoundsAtTier } from '../../../src/graphics/floor/planBounds';
import { MOCK_LAYOUT, MOCK_RENDER } from '../../../src/graphics/dev/mockSnapshot';
import { patientPosition, staffPosition, buildSlotPositions } from '../../../src/graphics/iso/entityPosition';
import { mockSnapshot } from '../../../src/graphics/dev/mockSnapshot';

describe('colour helpers', () => {
  it('parseHex', () => {
    expect(parseHex('#ff8000')).toBe(0xff8000);
    expect(parseHex('nope')).toBe(0x888888);
    expect(parseHex(undefined)).toBe(0x888888);
  });
  it('shade clamps', () => {
    expect(shade(0xffffff, 2)).toBe(0xffffff);
    expect(shade(0x808080, 0.5)).toBe(0x404040);
    expect(shade(0x123456, 0)).toBe(0);
  });
  it('hash01 deterministic in [0,1)', () => {
    expect(hash01('ward')).toBe(hash01('ward'));
    expect(hash01('ward')).not.toBe(hash01('triage'));
    expect(hash01('x')).toBeGreaterThanOrEqual(0);
    expect(hash01('x')).toBeLessThan(1);
  });
});

describe('roomTint', () => {
  it('stable per room, varies between rooms, checker parity differs', () => {
    const a = roomTint('ward', '#c9c3b4', false);
    expect(a).toBe(roomTint('ward', '#c9c3b4', false));
    expect(roomTint('ward', '#c9c3b4', true)).not.toBe(a);
    expect(roomTint('triage', '#c9c3b4', false)).not.toBe(a);
  });
});

describe('acuityStyle', () => {
  it('shape and colour by acuity', () => {
    const p = MOCK_RENDER.palette;
    expect(acuityStyle(1, p)).toEqual({ shape: 'triangle', color: 0xd1495b });
    expect(acuityStyle(2, p).shape).toBe('diamond');
    expect(acuityStyle(3, p).shape).toBe('circle');
  });
});

describe('plan bounds', () => {
  it('grow with tier from the layout', () => {
    expect(planBoundsAtTier(MOCK_LAYOUT, 1)).toEqual({ w: 40, h: 24 });
    expect(planBoundsAtTier(MOCK_LAYOUT, 3)).toEqual({ w: 56, h: 24 });
    expect(isRoomUnlocked(MOCK_LAYOUT.rooms[5]!, 2)).toBe(false);
  });
});

describe('entity positions (placeholder rules)', () => {
  const slots = buildSlotPositions(MOCK_LAYOUT);
  const snap = mockSnapshot();
  const out = { x: 0, y: 0 };
  it('patient in a slot stands at the slot', () => {
    patientPosition(snap.patients[0]!, slots, MOCK_LAYOUT, out);
    expect(out).toEqual({ x: 2, y: 3 });
  });
  it('slotless patient queues near the entrance', () => {
    patientPosition(snap.patients[4]!, slots, MOCK_LAYOUT, out);
    expect(out.x).toBeGreaterThanOrEqual(MOCK_LAYOUT.entrance.x);
  });
  it('busy staff stands beside the patient, idle at a waypoint', () => {
    const lookup = (id: number, o: { x: number; y: number }) => (id === 3 ? (o.x = 24, o.y = 4, o) : null);
    staffPosition(snap.staff[0]!, lookup, MOCK_LAYOUT, out);
    expect(out.x).toBeGreaterThan(24);
    staffPosition(snap.staff[2]!, lookup, MOCK_LAYOUT, out);
    expect(MOCK_LAYOUT.waypoints.some((w) => w.x === out.x && w.y === out.y)).toBe(true);
  });
});
