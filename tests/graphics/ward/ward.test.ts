import { describe, expect, it } from 'vitest';
import { MOCK_LAYOUT, MOCK_RENDER } from '../../../src/graphics/dev/mockSnapshot';
import { DepthLayer } from '../../../src/graphics/iso/DepthLayer';
import { depthKey } from '../../../src/graphics/iso/projection';
import { stepToward } from '../../../src/graphics/ward/agentTarget';
import { furnitureSpec, kindColor } from '../../../src/graphics/ward/furniture';
import { FPS_WINDOW, FrameStats } from '../../../src/graphics/ward/stats';
import {
  bandColor, bucket, conditionLetter, fatigueBand, hslToRgb, postColor, roleLetter, stabilityBand, VIGNETTE_ALPHA_CRITICAL,
  VIGNETTE_ALPHA_WARN,
} from '../../../src/graphics/ward/style';
import { vignetteAlpha } from '../../../src/graphics/ward/vignette';
import { corridorLine, overflowQuads } from '../../../src/graphics/floor/overflow';
import { altFactor, roomTint } from '../../../src/graphics/floor/style';

const K = MOCK_RENDER.kindOrder;

describe('vignette', () => {
  it('is zero while ok, never reads a threshold, and grows with strain inside each level', () => {
    expect(vignetteAlpha('ok', 99)).toBe(0);
    expect(vignetteAlpha('warn', 0)).toBeCloseTo(VIGNETTE_ALPHA_WARN[0]);
    expect(vignetteAlpha('warn', 100)).toBeCloseTo(VIGNETTE_ALPHA_WARN[1]);
    expect(vignetteAlpha('critical', 85)).toBeLessThan(vignetteAlpha('critical', 100));
    expect(vignetteAlpha('critical', 100)).toBeCloseTo(VIGNETTE_ALPHA_CRITICAL[1]);
    expect(vignetteAlpha('critical', 100)).toBeGreaterThan(vignetteAlpha('warn', 100));
    expect(vignetteAlpha('warn', 500)).toBeCloseTo(VIGNETTE_ALPHA_WARN[1]);
  });
});

describe('style helpers', () => {
  it('bands and buckets', () => {
    expect(stabilityBand(80)).toBe('good'); expect(stabilityBand(40)).toBe('warn'); expect(stabilityBand(10)).toBe('bad');
    expect(fatigueBand(10)).toBe('good'); expect(fatigueBand(50)).toBe('warn'); expect(fatigueBand(90)).toBe('bad');
    expect(bandColor('good')).not.toBe(bandColor('bad'));
    expect(bucket(0, 20)).toBe(0); expect(bucket(100, 20)).toBe(20); expect(bucket(52, 20)).toBe(10); expect(bucket(-5, 20)).toBe(0);
  });
  it('letters', () => {
    expect(roleLetter('doctor')).toBe('D'); expect(roleLetter('nurse')).toBe('N');
    expect(roleLetter('specialist')).toBe('S'); expect(roleLetter('technician')).toBe('T');
    expect(conditionLetter('infection')).toBe('I'); expect(conditionLetter('')).toBe('?');
  });
  it('post colour: palette override, fallback per zone, stable hue for unknown zones', () => {
    expect(postColor('ward', { 'post.ward': '#102030' })).toBe(0x102030);
    expect(postColor('ward', {})).not.toBe(postColor('emergency', {}));
    expect(postColor('x-zone', {})).toBe(postColor('x-zone', {}));
    expect(hslToRgb(0, 1, 0.5)).toBe(0xff0000);
  });
});

describe('furniture specs', () => {
  const r = { furnitureHeightMeters: 0.8, palette: MOCK_RENDER.palette };
  it('bed is 1 x 2 tiles, bay 2 x 2 with partitions only on back edges', () => {
    const bed = furnitureSpec('bed', r);
    expect([bed.w, bed.d]).toEqual([1, 2]);
    expect(bed.liftM).toBeGreaterThan(0);
    const bay = furnitureSpec('bay', r);
    expect([bay.w, bay.d]).toEqual([2, 2]);
    for (const p of bay.parts) expect(p.y1 <= 1.0 && p.x1 <= 1.0).toBe(true);
    // low partition: lower than a standing agent (2 m) and every part stays inside the footprint
    expect(bay.topM).toBeLessThan(1);
  });
  it('every known and later kind produces a non-empty box set; unknown kinds get a stable colour', () => {
    for (const k of ['seat', 'triageDesk', 'bay', 'bed', 'imaging', 'pharmacy', 'hdu', 'lab', 'theatre', 'rehab', 'clinicRoom']) {
      const s = furnitureSpec(k, r);
      expect(s.parts.length).toBeGreaterThan(0);
      for (const p of s.parts) { expect(p.x1).toBeGreaterThan(p.x0); expect(p.z1).toBeGreaterThan(p.z0); }
    }
    expect(kindColor('lab', {})).toBe(kindColor('lab', {}));
    expect(kindColor('lab', {})).not.toBe(kindColor('theatre', {}));
    expect(kindColor('lab', { 'slot.lab': '#112233' })).toBe(0x112233);
  });
});

describe('depth sorting while agents walk diagonally past furniture', () => {
  // scripted walk from the NW to the SE of a bed at (8,8) occupying 1x2; the agent must draw behind the bed while
  // north-west of its centre (smaller x+y) and in front once past it.
  const bed = { x: 8, y: 8 };
  const bedKey = depthKey(bed, K.furniture, 1);
  it('agent order flips exactly when x+y passes the furniture centre', () => {
    let flips = 0;
    let prevFront = false;
    const pos = { x: 4, y: 4 };
    for (let i = 0; i < 400; i++) {
      stepToward(pos, 12, 12, 0.02);
      const front = depthKey(pos, K.agent, 7) > bedKey;
      if (i > 0 && front !== prevFront) flips++;
      prevFront = front;
      expect(front).toBe(pos.x + pos.y > 16 - 1e-9 && !(Math.abs(pos.x + pos.y - 16) < 1e-9));
    }
    expect(flips).toBe(1);
  });
  it('an occupant at the bed centre sorts in front of the bed (kind order breaks the tie)', () => {
    expect(depthKey(bed, K.agent, 3)).toBeGreaterThan(bedKey);
  });
  it('DepthLayer re-sorts only when a key changed', () => {
    const host = { children: [] as string[], addChild(n: string) { this.children.push(n); }, removeChild(n: string) { this.children.splice(this.children.indexOf(n), 1); }, setChildIndex(n: string, i: number) { this.children.splice(this.children.indexOf(n), 1); this.children.splice(i, 0, n); } };
    const layer = new DepthLayer<string>(host);
    layer.add('bed', bedKey);
    layer.add('agent', depthKey({ x: 5, y: 5 }, K.agent, 1));
    layer.sort();
    const n = layer.sortCount;
    layer.setKey('agent', depthKey({ x: 5, y: 5 }, K.agent, 1)); // unchanged
    expect(layer.sort()).toBe(false);
    layer.setKey('agent', depthKey({ x: 9, y: 9 }, K.agent, 1));
    expect(layer.sort()).toBe(true);
    expect(layer.sortCount).toBe(n + 1);
    expect(host.children).toEqual(['bed', 'agent']);
  });
});

describe('overflow strip and floorAlt', () => {
  it('quads follow the corridor waypoints and cover the queue rows', () => {
    const line = corridorLine(MOCK_LAYOUT, ['wp-c1', 'wp-c2', 'missing']);
    expect(line).toEqual([4, 11, 20, 11]);
    const q = overflowQuads(line);
    expect(q).toHaveLength(1);
    const ys = [q[0]![1]!, q[0]![3]!, q[0]![5]!, q[0]![7]!];
    expect(Math.min(...ys)).toBeLessThan(11);
    expect(Math.max(...ys)).toBeGreaterThan(11.9); // the second queue row (y + 0.9) is inside the strip
  });
  it('palette.floorAlt drives the alternate tile tint', () => {
    const real = { floor: '#c9ced6', floorAlt: '#bcc2cc' };
    const f = altFactor(real);
    expect(f).toBeLessThan(1);
    expect(roomTint('ward', real.floor, true, f)).not.toBe(roomTint('ward', real.floor, false, f));
    expect(altFactor({ floor: '#c9ced6' })).toBeGreaterThan(1); // fallback keeps a visible checker
  });
});

describe('frame stats', () => {
  it('counts wrapped GL draws per frame, averages FPS, and detach restores the context', () => {
    let calls = 0;
    const gl = { drawElements: () => { calls++; }, drawArrays: () => { calls++; } } as unknown as WebGL2RenderingContext;
    const orig = gl.drawElements;
    const st = new FrameStats();
    st.attach(gl);
    st.beginFrame();
    for (let i = 0; i < 5; i++) gl.drawElements(4, 0, 0, 0);
    gl.drawArrays(4, 0, 3);
    st.endFrame(1 / 60);
    expect(st.drawCalls).toBe(6);
    expect(calls).toBe(6);
    for (let i = 0; i < FPS_WINDOW; i++) st.endFrame(1 / 30);
    expect(st.fps).toBeCloseTo(30);
    st.detach();
    expect(gl.drawElements).toBe(orig);
  });
});
