export const KEY_PREFIX = {
  requirement: 'REQ',
  request: 'CR',
  deliverable: 'D',
  scopeChange: 'SC',
  issue: 'ISS',
  task: 'T',
  risk: 'RSK',
} as const;
export type KeyKind = keyof typeof KEY_PREFIX;

const WIDTH: Record<KeyKind, number> = {
  requirement: 3,
  request: 3,
  deliverable: 2,
  scopeChange: 3,
  issue: 3,
  task: 3,
  risk: 3,
};

export function formatKey(kind: KeyKind, seq: number): string {
  return `${KEY_PREFIX[kind]}-${String(seq).padStart(WIDTH[kind], '0')}`;
}

/** Parse "REQ-005" -> 5. Returns null for anything malformed or with the wrong prefix. */
export function parseKey(kind: KeyKind, key: string): number | null {
  const m = /^([A-Z]+)-(\d{1,6})$/.exec(key.trim().toUpperCase());
  if (!m || m[1] !== KEY_PREFIX[kind]) return null;
  return Number(m[2]);
}

export const versionLabel = (major: number, minor: number) => `v${major}.${minor}`;
