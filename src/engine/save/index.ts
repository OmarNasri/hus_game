/** Save/load core (T-036). App wiring lives in src/app. */
export { LocalSaveStore, nextAutosaveSlot, isSlotId, ALL_SLOTS, AUTO_SLOTS, KEY_PREFIX, INDEX_KEY } from './LocalSaveStore';
export type { LocalSaveStoreOptions } from './LocalSaveStore';
export { makeEnvelope, readAndMigrate, labelOf, canMigrate, isValidEnvelope, MIGRATIONS } from './envelope';
export type { EnvelopeMeta, EnvelopeMigration } from './envelope';
export { restoreFromEnvelope, classifyRestoreError } from './restore';
export type { RestoreResult, RestoreFailure } from './restore';
export { MemoryStorage, getLocalStorage, classifyStorageError } from './storage';
export type { KeyValueStorage, StorageFailure } from './storage';
