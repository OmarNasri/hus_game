import { describe, expect, it } from 'vitest';
import type { LayoutConfig, RenderConfig } from '../../../src/engine/contracts/config';
import type { Zone } from '../../../src/engine/contracts/types';
import { renderSchema } from '../../../src/engine/config/schema';

const RAW = import.meta.glob('/config/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const load = <T>(name: string): T => JSON.parse(RAW[`/config/${name}`]!) as T;
const render = load<RenderConfig>('render.json');
const ids = new Set(load<LayoutConfig>('layout.json').waypoints.map((w) => w.id));
const ZONES: Zone[] = ['emergency', 'ward', 'diagnostics', 'theatre', 'clinic'];

describe('render.json waypoint config', () => {
  it('has a post waypoint for every zone, all existing in layout.json', () => {
    for (const z of ZONES) expect(ids.has(render.postWaypoints[z]), z).toBe(true);
  });
  it('restWaypoint and corridorWaypoints exist in layout.json', () => {
    expect(ids.has(render.restWaypoint)).toBe(true);
    expect(render.corridorWaypoints.length).toBeGreaterThan(0);
    for (const id of render.corridorWaypoints) expect(ids.has(id), id).toBe(true);
  });
  it('walkSpeedMps is positive', () => expect(render.walkSpeedMps).toBeGreaterThan(0));
  it('schema accepts the keys and requires them', () => {
    expect(renderSchema.safeParse(render).success).toBe(true);
    const { walkSpeedMps: _w, ...rest } = render;
    expect(renderSchema.safeParse(rest).success).toBe(false);
    expect(renderSchema.safeParse({ ...render, postWaypoints: { emergency: 'a' } }).success).toBe(false);
  });
});
