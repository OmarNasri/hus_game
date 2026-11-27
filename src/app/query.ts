/** URL query options of the app. */
export interface AppQuery {
  /** from ?seed=<uint32>; null when absent or invalid */
  seed: number | null;
  /** ?autostart=1 skips the main menu */
  autostart: boolean;
  /** ?lang=fi|en is handled by the UI (createI18n reads location.search); exposed for tests */
  lang: 'fi' | 'en' | null;
  /** ?headless=1 uses NullAudio */
  headless: boolean;
}

/** Parse location.search. */
export function parseQuery(search: string): AppQuery {
  const p = new URLSearchParams(search);
  const seedRaw = p.get('seed');
  const seedN = seedRaw !== null && /^\d{1,10}$/.test(seedRaw) ? Number(seedRaw) : NaN;
  const lang = p.get('lang');
  return {
    seed: Number.isFinite(seedN) && seedN <= 0xffffffff ? seedN >>> 0 : null,
    autostart: p.get('autostart') === '1',
    lang: lang === 'fi' || lang === 'en' ? lang : null,
    headless: p.get('headless') === '1',
  };
}

/** Random uint32 seed. App layer only (the sim never calls Math.random). */
export function randomSeed(): number {
  return Math.floor(Math.random() * 0x100000000) >>> 0;
}
