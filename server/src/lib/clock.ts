/**
 * Single source of "now" for domain writes. Production always uses the real time;
 * the seed script pins it so the fictional history has one coherent timeline
 * without ever rewriting append-only records.
 */
let fixed: Date | null = null;

export function now(): Date {
  return fixed ? new Date(fixed) : new Date();
}

export function setClock(at: Date | string | null): void {
  fixed = at === null ? null : new Date(at);
}
