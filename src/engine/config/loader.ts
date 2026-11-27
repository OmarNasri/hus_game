/**
 * Config loader: validates the raw JSON files (already read by the caller, so this module is pure and testable),
 * merges content packs and computes the content hash.
 *
 * Input keys are paths relative to config/, e.g. 'market.json' or 'content/tier2/upgrades.json'
 * (a leading '/config/' or './config/' prefix is stripped).
 */
import type { z } from 'zod';
import { KNOWN_MODIFIERS, type GameConfig, type SlotKind } from '../contracts';
import { ConfigError } from './errors';
import { contentHashOf } from './hash';
import * as S from './schema';

/** Raw parsed JSON per file path. */
export type RawConfigFiles = Readonly<Record<string, unknown>>;

/** Result of loading. */
export interface LoadedConfig {
  config: GameConfig;
  /** Deterministic hash of the merged config, stored in saves to detect content changes. */
  contentHash: string;
  /** Non-fatal findings, e.g. unknown file names. */
  warnings: string[];
  /** Tiers for which a content pack folder was found, ascending. */
  packTiers: number[];
}

/** Required files at config/ root: file stem to schema. */
const REQUIRED = {
  sim: S.simSchema, arrivals: S.arrivalsSchema, conditions: S.conditionsSchema, staff: S.staffSchema,
  economy: S.economySchema, strain: S.strainSchema, layout: S.layoutSchema, render: S.renderSchema,
  market: S.marketSchema, rivals: S.rivalsSchema,
} as const;

/** Optional files at config/ root; a missing file uses the default built in {@link defaults}. */
const OPTIONAL = {
  progression: S.progressionSchema, upgrades: S.upgradesSchema, research: S.researchSchema, contracts: S.contractsSchema,
  accreditation: S.accreditationSchema, automation: S.automationSchema, finance: S.financeSchema, hiring: S.hiringSchema,
  wardEvents: S.wardEventsSchema, marketEvents: S.marketEventsSchema, outpatient: S.outpatientSchema,
} as const;

/** Files allowed inside config/content/tier<N>/. */
const PACK_FILES = ['conditions', 'layout', 'upgrades', 'research', 'contracts', 'botOrder'] as const;

/** depthKey packing limit: x + y of any placed point, metres. */
const MAX_DEPTH_SUM_M = 128;

const SLOT_KINDS: readonly SlotKind[] = ['seat', 'triageDesk', 'bay', 'bed', 'imaging', 'pharmacy', 'hdu', 'lab', 'theatre', 'rehab', 'clinicRoom'];

function normalise(path: string): string {
  return path.replace(/^\.?\/?(?:.*\/)?config\//, '').replace(/^\.\//, '');
}

function parse<T extends z.ZodType>(file: string, schema: T, raw: unknown): z.infer<T> {
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  const first = r.error.issues[0];
  const extra = r.error.issues.length > 1 ? ` (+${r.error.issues.length - 1} more problems)` : '';
  const path = first ? first.path.map(String).join('.') : '';
  throw new ConfigError(file, path, `${first?.message ?? 'invalid'}${extra}`);
}

/** Tracks which file defined each id, to report duplicates across packs. */
class IdRegistry {
  private readonly seen = new Map<string, string>();
  constructor(private readonly kind: string) {}
  add(id: string, file: string, keyPath: string): void {
    const prev = this.seen.get(id);
    if (prev !== undefined) throw new ConfigError(file, keyPath, `duplicate ${this.kind} id "${id}" (also defined in config/${prev})`);
    this.seen.set(id, file);
  }
  has(id: string): boolean { return this.seen.has(id); }
}

function checkModifiers(file: string, keyPath: string, eff: Record<string, number>): void {
  for (const key of Object.keys(eff)) {
    const [base, suffix] = key.split(':') as [string, string | undefined];
    const known = (KNOWN_MODIFIERS as readonly string[]).includes(base);
    const suffixOk = suffix === undefined || (base === 'stepDurationMult' && (SLOT_KINDS as readonly string[]).includes(suffix));
    if (!known || !suffixOk) throw new ConfigError(file, `${keyPath}.${key}`, `unknown modifier id "${key}"`);
  }
}

function defaults(cfg: { sim: GameConfig['sim']; economy: GameConfig['economy']; layout: GameConfig['layout'] }): Pick<GameConfig, keyof typeof OPTIONAL> {
  const zeros6 = [0, 0, 0, 0, 0, 0];
  return {
    progression: {
      tiers: [{
        tier: 1, nameKey: 'tier.1', minReputation: 0, requiredUpgradeIds: [], planWidthM: 40, planHeightM: 24,
        debtLimit: cfg.sim.debtLimit, dailyGrant: cfg.economy.dailyGrant, arrivalMult: 1,
      }],
    },
    upgrades: [], research: [], contracts: [],
    accreditation: { levels: [] },
    automation: { rules: [] },
    finance: { loanLimitByTier: zeros6, interestPctPerDay: 0, emergencyFundingAmountByTier: zeros6, emergencyCooldownDays: 30, emergencyReputationCost: 0 },
    hiring: { poolSize: 0, refreshDays: 7, skillWageMult: [1, 1, 1, 1, 1], hireCostWageMult: 1, trainingPrograms: [], quitRiskPerDayAtLowWellbeing: 0 },
    wardEvents: [], marketEvents: [],
    outpatient: { referralsPerDayByTier: zeros6, waitTargetDays: 14, appointmentSlotMin: 30, priorityBelowEmergency: true },
  };
}

/** Load, validate, merge and hash. Throws {@link ConfigError} on the first problem. */
export function loadGameConfig(rawFiles: RawConfigFiles): LoadedConfig {
  const files = new Map<string, unknown>();
  for (const [k, v] of Object.entries(rawFiles)) files.set(normalise(k), v);
  const warnings: string[] = [];
  const used = new Set<string>();

  const take = (name: string): unknown => { used.add(name); return files.get(name); };

  // 1. root files
  const root: Record<string, unknown> = {};
  for (const [stem, schema] of Object.entries(REQUIRED)) {
    const file = `${stem}.json`;
    const raw = take(file);
    if (raw === undefined) throw new ConfigError(file, '', 'required file is missing');
    root[stem] = parse(file, schema, raw);
  }
  const base = root as unknown as Pick<GameConfig, keyof typeof REQUIRED>;
  const def = defaults(base);
  for (const [stem, schema] of Object.entries(OPTIONAL)) {
    const file = `${stem}.json`;
    const raw = take(file);
    root[stem] = raw === undefined ? (def as Record<string, unknown>)[stem] : parse(file, schema, raw);
  }

  // 2. content packs
  const packTiers = new Set<number>();
  const packFiles: { tier: number; name: string; file: string }[] = [];
  for (const key of files.keys()) {
    const m = /^content\/tier(\d+)\/([^/]+)\.json$/.exec(key);
    if (!m) continue;
    const tierN = Number(m[1]);
    const name = m[2] as string;
    if (!(PACK_FILES as readonly string[]).includes(name)) {
      warnings.push(`config/${key}: unknown content pack file "${name}" ignored`);
      used.add(key);
      continue;
    }
    packFiles.push({ tier: tierN, name, file: key });
    packTiers.add(tierN);
  }
  packFiles.sort((a, b) => a.tier - b.tier || a.file.localeCompare(b.file));

  const cfg = root as unknown as GameConfig & { botOrder: string[] };
  cfg.botOrder = [];
  const condFile = new Map<string, string>();
  cfg.conditions.forEach((c) => condFile.set(c.id, 'conditions.json'));
  const roomIds = new IdRegistry('room');
  const slotIds = new IdRegistry('slot');
  const wpIds = new IdRegistry('waypoint');
  cfg.layout.rooms.forEach((r, i) => roomIds.add(r.id, 'layout.json', `rooms.${i}.id`));
  cfg.layout.slots.forEach((r, i) => slotIds.add(r.id, 'layout.json', `slots.${i}.id`));
  cfg.layout.waypoints.forEach((r, i) => wpIds.add(r.id, 'layout.json', `waypoints.${i}.id`));
  const condIds = new IdRegistry('condition');
  cfg.conditions.forEach((c, i) => condIds.add(c.id, 'conditions.json', `${i}.id`));
  const progIds = new IdRegistry('upgrade/research');
  cfg.upgrades.forEach((u, i) => progIds.add(u.id, 'upgrades.json', `${i}.id`));
  cfg.research.forEach((u, i) => progIds.add(u.id, 'research.json', `${i}.id`));
  const contractIds = new IdRegistry('contract');
  cfg.contracts.forEach((u, i) => contractIds.add(u.id, 'contracts.json', `${i}.id`));

  for (const { name, file } of packFiles) {
    const raw = take(file);
    switch (name) {
      case 'conditions': {
        const list = parse(file, S.conditionsSchema, raw);
        list.forEach((c, i) => condIds.add(c.id, file, `${i}.id`));
        cfg.conditions.push(...(list as GameConfig['conditions']));
        break;
      }
      case 'layout': {
        const p = parse(file, S.layoutPackSchema, raw);
        p.rooms.forEach((r, i) => roomIds.add(r.id, file, `rooms.${i}.id`));
        p.slots.forEach((r, i) => slotIds.add(r.id, file, `slots.${i}.id`));
        p.waypoints.forEach((r, i) => wpIds.add(r.id, file, `waypoints.${i}.id`));
        cfg.layout.rooms.push(...p.rooms);
        cfg.layout.slots.push(...(p.slots as GameConfig['layout']['slots']));
        cfg.layout.waypoints.push(...p.waypoints);
        break;
      }
      case 'upgrades': {
        const list = parse(file, S.upgradesSchema, raw);
        list.forEach((u, i) => progIds.add(u.id, file, `${i}.id`));
        cfg.upgrades.push(...(list as GameConfig['upgrades']));
        break;
      }
      case 'research': {
        const list = parse(file, S.researchSchema, raw);
        list.forEach((u, i) => progIds.add(u.id, file, `${i}.id`));
        cfg.research.push(...list);
        break;
      }
      case 'contracts': {
        const list = parse(file, S.contractsSchema, raw);
        list.forEach((u, i) => contractIds.add(u.id, file, `${i}.id`));
        cfg.contracts.push(...(list as GameConfig['contracts']));
        break;
      }
      case 'botOrder':
        cfg.botOrder.push(...parse(file, S.botOrderSchema, raw));
        break;
    }
  }

  for (const key of files.keys()) if (!used.has(key)) warnings.push(`config/${key}: unknown file ignored`);

  // 3. semantic checks
  validate(cfg, condIds, roomIds, slotIds, progIds);

  const contentHash = contentHashOf(cfg);
  return { config: cfg, contentHash, warnings, packTiers: [...packTiers].sort((a, b) => a - b) };
}

function validate(cfg: GameConfig, condIds: IdRegistry, roomIds: IdRegistry, slotIds: IdRegistry, progIds: IdRegistry): void {
  const m = cfg.market;
  const sum = Object.values(m.weights).reduce((a, b) => a + b, 0);
  if (Math.abs(sum - 100) > 1e-6) throw new ConfigError('market.json', 'weights', `weights must sum to 100 (they sum to ${sum})`);

  if (cfg.render.zoomMin >= cfg.render.zoomMax) throw new ConfigError('render.json', 'zoomMin', 'must be smaller than zoomMax');
  if (cfg.render.palette['background'] === undefined) throw new ConfigError('render.json', 'palette.background', 'required palette entry is missing');
  if (cfg.strain.warnAt >= cfg.strain.criticalAt) throw new ConfigError('strain.json', 'warnAt', 'must be smaller than criticalAt');

  const rivalIds = new Set<string>();
  cfg.rivals.forEach((r, i) => {
    if (rivalIds.has(r.id)) throw new ConfigError('rivals.json', `${i}.id`, `duplicate rival id "${r.id}"`);
    rivalIds.add(r.id);
    if (r.stages[0]?.fromDay !== 1) throw new ConfigError('rivals.json', `${i}.stages.0.fromDay`, 'first stage must start on day 1');
    for (let s = 1; s < r.stages.length; s++) {
      if ((r.stages[s]?.fromDay ?? 0) <= (r.stages[s - 1]?.fromDay ?? 0)) {
        throw new ConfigError('rivals.json', `${i}.stages.${s}.fromDay`, 'stages must be sorted by strictly increasing fromDay');
      }
    }
  });

  cfg.layout.slots.forEach((s, i) => {
    if (!roomIds.has(s.roomId)) throw new ConfigError('layout.json', `slots.${i}.roomId`, `unknown room "${s.roomId}"`);
  });

  // depthKey packing limit: every placed point must satisfy x + y <= MAX_DEPTH_SUM_M
  const depthOk = (file: string, key: string, x: number, y: number): void => {
    if (x + y > MAX_DEPTH_SUM_M) throw new ConfigError(file, key, `x + y = ${x + y} exceeds the depthKey packing limit of ${MAX_DEPTH_SUM_M} m`);
  };
  cfg.layout.rooms.forEach((r, i) => {
    depthOk('layout.json', `rooms.${i}`, r.x, r.y);
    depthOk('layout.json', `rooms.${i} (far corner)`, r.x + r.w, r.y + r.h);
  });
  cfg.layout.slots.forEach((s, i) => depthOk('layout.json', `slots.${i}`, s.x, s.y));
  cfg.layout.waypoints.forEach((w, i) => depthOk('layout.json', `waypoints.${i}`, w.x, w.y));
  depthOk('layout.json', 'entrance', cfg.layout.entrance.x, cfg.layout.entrance.y);

  // render waypoint ids must resolve to layout waypoints
  const wpSet = new Set(cfg.layout.waypoints.map((w) => w.id));
  const wpNeed = (key: string, v: string): void => {
    if (!wpSet.has(v)) throw new ConfigError('render.json', key, `unknown layout waypoint "${v}"`);
  };
  for (const [zone, wp] of Object.entries(cfg.render.postWaypoints)) wpNeed(`postWaypoints.${zone}`, wp);
  wpNeed('restWaypoint', cfg.render.restWaypoint);
  cfg.render.corridorWaypoints.forEach((w, i) => wpNeed(`corridorWaypoints.${i}`, w));

  const specialties = new Set<string>();
  for (const c of cfg.conditions) for (const st of c.steps) for (const sf of st.staff) if (sf.specialty) specialties.add(sf.specialty);
  for (const p of cfg.hiring.trainingPrograms) if (p.specialtyId) specialties.add(p.specialtyId);

  const need = (ok: boolean, file: string, key: string, what: string, v: string): void => {
    if (!ok) throw new ConfigError(file, key, `unknown ${what} "${v}"`);
  };
  cfg.upgrades.forEach((u, i) => {
    const f = 'upgrades.json';
    u.requires.forEach((r, j) => need(cfg.upgrades.some((x) => x.id === r), f, `${i}.requires.${j}`, 'upgrade', r));
    u.unlocks.conditionIds?.forEach((c, j) => need(condIds.has(c), f, `${i}.unlocks.conditionIds.${j}`, 'condition', c));
    u.unlocks.roomIds?.forEach((c, j) => need(roomIds.has(c), f, `${i}.unlocks.roomIds.${j}`, 'room', c));
    u.unlocks.slotIds?.forEach((c, j) => need(slotIds.has(c), f, `${i}.unlocks.slotIds.${j}`, 'slot', c));
    u.unlocks.specialtyIds?.forEach((c, j) => need(specialties.has(c), f, `${i}.unlocks.specialtyIds.${j}`, 'specialty', c));
    checkModifiers(f, `${i}.effects`, u.effects);
  });
  cfg.research.forEach((r, i) => {
    const f = 'research.json';
    r.requires.forEach((x, j) => need(progIds.has(x), f, `${i}.requires.${j}`, 'research or upgrade', x));
    r.unlocks.conditionIds?.forEach((c, j) => need(condIds.has(c), f, `${i}.unlocks.conditionIds.${j}`, 'condition', c));
    r.unlocks.upgradeIds?.forEach((c, j) => need(cfg.upgrades.some((x) => x.id === c), f, `${i}.unlocks.upgradeIds.${j}`, 'upgrade', c));
    checkModifiers(f, `${i}.effects`, r.effects);
  });
  cfg.progression.tiers.forEach((t, i) => {
    t.requiredUpgradeIds.forEach((x, j) => need(cfg.upgrades.some((u) => u.id === x), 'progression.json', `tiers.${i}.requiredUpgradeIds.${j}`, 'upgrade', x));
  });
  cfg.accreditation.levels.forEach((l, i) => {
    l.requiredUpgradeIds.forEach((x, j) => need(cfg.upgrades.some((u) => u.id === x), 'accreditation.json', `levels.${i}.requiredUpgradeIds.${j}`, 'upgrade', x));
    checkModifiers('accreditation.json', `levels.${i}.rewardEffects`, l.rewardEffects);
  });
  cfg.automation.rules.forEach((r, i) => {
    if (r.unlockedBy !== null) need(progIds.has(r.unlockedBy), 'automation.json', `rules.${i}.unlockedBy`, 'upgrade or research', r.unlockedBy);
  });
  cfg.wardEvents.forEach((e, i) => checkModifiers('wardEvents.json', `${i}.effects`, e.effects));
  cfg.marketEvents.forEach((e, i) => {
    checkModifiers('marketEvents.json', `${i}.effects`, e.effects);
    if (e.targetRivalId !== undefined) need(cfg.rivals.some((r) => r.id === e.targetRivalId), 'marketEvents.json', `${i}.targetRivalId`, 'rival', e.targetRivalId);
  });
  cfg.botOrder.forEach((x, i) => need(progIds.has(x), 'content/**/botOrder.json', `${i}`, 'upgrade or research', x));
}
