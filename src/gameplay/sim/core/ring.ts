/** Appends to a bounded history, dropping the oldest entries beyond max. */
export function pushBounded<T>(arr: T[], item: T, max: number): void {
  arr.push(item);
  const over = arr.length - Math.max(1, Math.floor(max));
  if (over > 0) arr.splice(0, over);
}
