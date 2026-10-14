// Verifies WCAG contrast for the design-token pairs the UI actually uses.
// Usage: npm run check:contrast
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../client/src/styles.css', import.meta.url), 'utf8');
const token = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]]));

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// [foreground, background, minimum ratio, what it is]
const pairs = [
  ['ink', 'canvas', 4.5, 'primary text on canvas'],
  ['ink', 'surface', 4.5, 'primary text on surface'],
  ['ink', 'seafoam', 4.5, 'text on selected surface'],
  ['slate', 'canvas', 4.5, 'secondary text on canvas'],
  ['slate', 'surface', 4.5, 'secondary text on surface'],
  ['slate', 'subtle', 4.5, 'secondary text on subtle fill'],
  ['teal', 'surface', 4.5, 'links on surface'],
  ['teal', 'canvas', 4.5, 'links on canvas'],
  ['surface', 'teal', 4.5, 'primary button label'],
  ['teal-strong', 'seafoam', 4.5, 'active navigation item'],
  ['ok', 'ok-tint', 4.5, 'approved badge'],
  ['warn', 'warn-tint', 4.5, 'proposed / pending badge'],
  ['danger', 'danger-tint', 4.5, 'error / rejected badge'],
  ['info', 'info-tint', 4.5, 'clarification badge'],
  ['await', 'await-tint', 4.5, 'awaiting approval badge'],
  ['neutral', 'neutral-tint', 4.5, 'neutral badge'],
  ['slate', 'await-tint', 4.5, 'secondary text in awaiting band'],
  ['control-border', 'surface', 3, 'input and button borders'],
  ['navy-text', 'navy', 4.5, 'sidebar text (top)'],
  ['navy-text', 'navy-2', 4.5, 'sidebar text (bottom)'],
  ['navy-muted', 'navy-2', 4.5, 'sidebar secondary text'],
  ['teal-bright', 'navy-2', 4.5, 'active sidebar icon and accent'],
  ['surface', 'hero-b', 4.5, 'overview title and figures (lightest gradient stop)'],
  ['navy-text', 'hero-b', 4.5, 'overview body text'],
  ['hero-muted', 'hero-b', 4.5, 'overview labels'],
  ['teal-bright', 'hero-b', 4.5, 'overview eyebrow and milestone date'],
  ['hero-a', 'surface', 4.5, 'primary button on the overview (white button, navy text)'],
  ['cobalt', 'cobalt-tint', 4.5, 'proposed label and badge'],
  ['cobalt', 'surface', 4.5, 'analytical accent on white'],
  ['ink', 'cobalt-tint', 4.5, 'text in proposed cells'],
  ['ink', 'seafoam', 4.5, 'text in approved cells'],
  ['slate', 'seafoam', 4.5, 'secondary text in approved header'],
  ['teal', 'canvas', 4.5, 'links on the workspace'],
  ['warn', 'surface', 4.5, 'pipeline count: pending'],
  ['await', 'surface', 4.5, 'pipeline count: awaiting'],
  ['ok', 'surface', 4.5, 'pipeline count: approved'],
  ['info', 'surface', 4.5, 'pipeline count: clarification'],
  ['danger', 'surface', 4.5, 'pipeline count: rejected'],
];

let failed = 0;
for (const [fg, bg, min, what] of pairs) {
  const r = ratio(token[fg], token[bg]);
  const ok = r >= min;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${r.toFixed(2).padStart(5)} (min ${min})  ${fg} on ${bg}  ${what}`);
}
process.exit(failed ? 1 : 0);
