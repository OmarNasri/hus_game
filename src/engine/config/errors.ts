/** Thrown when a config file is missing, malformed or inconsistent. The message always names the file and the key path. */
export class ConfigError extends Error {
  constructor(
    /** file path relative to config/, e.g. 'market.json' or 'content/tier2/upgrades.json' */
    readonly file: string,
    /** dotted key path inside the file ('' = whole file) */
    readonly keyPath: string,
    detail: string,
  ) {
    super(`config/${file}${keyPath ? ` at "${keyPath}"` : ''}: ${detail}`);
    this.name = 'ConfigError';
  }
}
