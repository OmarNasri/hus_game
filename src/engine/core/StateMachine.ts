/** Thrown when a transition is not in the table. */
export class IllegalTransitionError extends Error {
  constructor(readonly from: string, readonly to: string) {
    super(`Illegal state transition: ${from} -> ${to}`);
    this.name = 'IllegalTransitionError';
  }
}

/** Allowed targets per state. Every state must be a key (use [] for terminal states). */
export type TransitionTable<S extends string> = { readonly [K in S]: readonly S[] };

/** Simple table-driven finite state machine. */
export class StateMachine<S extends string> {
  private cur: S;
  private listeners: ReadonlyArray<(to: S, from: S) => void> = [];

  constructor(initial: S, private readonly table: TransitionTable<S>) {
    if (!(initial in table)) throw new Error(`StateMachine: unknown initial state ${initial}`);
    this.cur = initial;
  }

  /** Current state. */
  get state(): S {
    return this.cur;
  }

  /** True if moving from the current state to `to` is allowed. */
  can(to: S): boolean {
    return this.table[this.cur].includes(to);
  }

  /** Move to `to`; throws IllegalTransitionError if not allowed (state unchanged). Listeners run after the change. */
  transition(to: S): void {
    if (!this.can(to)) throw new IllegalTransitionError(this.cur, to);
    const from = this.cur;
    this.cur = to;
    const ls = this.listeners;
    for (let i = 0; i < ls.length; i++) ls[i]!(to, from);
  }

  /** Subscribe to state changes; returns unsubscribe. */
  onChange(fn: (to: S, from: S) => void): () => void {
    this.listeners = [...this.listeners, fn];
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }
}
