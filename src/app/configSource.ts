/** Reads every config JSON at build time (vite glob) and hands the raw files to the loader. */
import { loadGameConfig, type LoadedConfig } from '../engine/config';

const rootFiles = import.meta.glob('/config/*.json', { eager: true, import: 'default' });
const packFiles = import.meta.glob('/config/content/tier*/*.json', { eager: true, import: 'default' });

/** Load and validate the bundled config. Throws ConfigError with file and key on problems. */
export function loadBundledConfig(): LoadedConfig {
  return loadGameConfig({ ...rootFiles, ...packFiles });
}
