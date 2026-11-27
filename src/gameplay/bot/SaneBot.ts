import type { Behaviour, Bot, BotContext } from './types';

/** Discovered at build time, so later tasks add behaviours by adding a file in `behaviours/`. */
const modules = import.meta.glob<{ behaviour?: Behaviour }>('./behaviours/*.ts', { eager: true });

/** All behaviours sorted by order, then id. */
export function discoverBehaviours(): Behaviour[] {
  const out: Behaviour[] = [];
  for (const m of Object.values(modules)) if (m.behaviour) out.push(m.behaviour);
  return out.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** A sensible player: acuity policy, orders supplies at 30%, balances posts, rests the tired, calls in staff on strain. */
export function createSaneBot(extra: readonly Behaviour[] = []): Bot {
  const list = [...discoverBehaviours(), ...extra].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return { id: 'sane', decide(ctx: BotContext) { for (const b of list) b.run(ctx); } };
}

export const SaneBot: Bot = createSaneBot();
