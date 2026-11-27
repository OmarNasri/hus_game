/** Thrown by restore() when a save cannot be loaded (bad JSON, newer version, unknown ids). */
export class SimRestoreError extends Error {
  readonly code: 'corrupt' | 'tooNew' | 'unknownId' | 'migrationFailed';
  constructor(code: SimRestoreError['code'], message: string) {
    super(message);
    this.name = 'SimRestoreError';
    this.code = code;
  }
}
