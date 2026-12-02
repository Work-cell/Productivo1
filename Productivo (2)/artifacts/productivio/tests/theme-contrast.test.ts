// @vitest-environment node

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Colour contrast is checked here rather than by eye, because "looks fine on my
 * monitor" is not a test and dark mode makes every guess harder.
 *
 * The thresholds are WCAG 2.1 AA for normal text: 4.5:1. These are the
 * text-on-fill pairs the interface actually uses, so a palette edit that
 * quietly makes secondary text unreadable fails the suite.
 */

const css = readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf8');

function tokensInRule(selector: string) {
  const start = css.indexOf(`${selector} {`);
  const end = css.indexOf('}', start);
  const block = css.slice(start, end);
  const found: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) {
    found[match[1]] = match[2].trim();
  }
  return found;
}

const light = tokensInRule(':root');
const dark = tokensInRule('.dark');
const seasonalPalette = (season: string, isDark: boolean) => {
  const seasonTokens = tokensInRule(`${isDark ? '.dark' : ''}[data-palette='${season}']`);
  return {
    background: seasonTokens['season-background'],
    foreground: seasonTokens['season-foreground'],
    card: seasonTokens['season-card'],
    'card-foreground': seasonTokens['season-foreground'],
    secondary: seasonTokens['season-secondary'],
    'secondary-foreground': seasonTokens['season-foreground'],
    muted: seasonTokens['season-secondary'],
    'muted-foreground': seasonTokens['season-muted-foreground'],
    primary: seasonTokens['season-primary'],
    'primary-foreground': seasonTokens['season-primary-foreground'],
    accent: seasonTokens['season-accent'],
    'accent-foreground': seasonTokens['season-accent-foreground'],
    sidebar: seasonTokens['season-sidebar'],
    'sidebar-foreground': seasonTokens['season-foreground'],
    'sidebar-primary': seasonTokens['season-primary'],
    'sidebar-primary-foreground': seasonTokens['season-primary-foreground'],
  };
};

function toRgb(value: string): [number, number, number] {
  if (value.startsWith('#')) {
    let hex = value.slice(1);
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  // hsl(var(--x)) style triples: "218 13% 41%"
  const match = value.match(/([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);
  if (!match) throw new Error(`Unsupported colour value: ${value}`);
  const h = Number(match[1]);
  const s = Number(match[2]) / 100;
  const l = Number(match[3]) / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [
    Math.round(f(0) * 255),
    Math.round(f(8) * 255),
    Math.round(f(4) * 255),
  ];
}

function luminance([r, g, b]: [number, number, number]) {
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: string, b: string) {
  const la = luminance(toRgb(a));
  const lb = luminance(toRgb(b));
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

const PAIRS: Array<[string, string]> = [
  ['background', 'foreground'],
  ['card', 'card-foreground'],
  ['secondary', 'secondary-foreground'],
  ['muted', 'muted-foreground'],
  ['background', 'muted-foreground'],
  ['card', 'muted-foreground'],
  ['secondary', 'muted-foreground'],
  ['sidebar', 'sidebar-foreground'],
  ['tone-danger-bg', 'tone-danger-text'],
  ['tone-danger-bg', 'tone-danger-text-strong'],
  ['tone-success-bg', 'tone-success-text'],
  ['tone-warn-bg', 'tone-warn-text'],
  ['tone-warn-bg-soft', 'tone-warn-text-strong'],
  ['tone-lilac-bg', 'tone-lilac-text'],
  ['tone-coral-bg', 'tone-coral-text'],
  ['event-teal-bg', 'event-teal-text'],
  ['event-coral-bg', 'event-coral-text'],
  ['event-gold-bg', 'event-gold-text'],
  ['event-lilac-bg', 'event-lilac-text'],
];

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme contrast', (_name, palette) => {
  it.each(PAIRS)('%s text on %s meets 4.5:1', (bg, fg) => {
    expect(palette[bg], `missing --${bg}`).toBeDefined();
    expect(palette[fg], `missing --${fg}`).toBeDefined();
    const ratio = contrast(palette[bg], palette[fg]);
    // Reported in the failure message so a regression says how far off it is.
    expect(ratio, `${bg} / ${fg} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each([
  ...(['spring', 'summer', 'autumn', 'winter'] as const).flatMap(season => [
    [`${season} light`, seasonalPalette(season, false)],
    [`${season} dark`, seasonalPalette(season, true)],
  ]),
])('%s palette contrast', (_name, palette) => {
  it.each([
    ['background', 'foreground'],
    ['card', 'card-foreground'],
    ['secondary', 'secondary-foreground'],
    ['muted', 'muted-foreground'],
    ['background', 'muted-foreground'],
    ['card', 'muted-foreground'],
    ['primary', 'primary-foreground'],
    ['accent', 'accent-foreground'],
    ['sidebar', 'sidebar-foreground'],
    ['sidebar-primary', 'sidebar-primary-foreground'],
  ])('%s text on %s meets 4.5:1', (bg, fg) => {
    expect(palette[bg], `missing --${bg}`).toBeDefined();
    expect(palette[fg], `missing --${fg}`).toBeDefined();
    const ratio = contrast(palette[bg], palette[fg]);
    expect(ratio, `${bg} / ${fg} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
  });
});

describe('accent palettes', () => {
  const accents = [...css.matchAll(
    /\[data-accent='([a-z]+)'\]\s*\{\s*--accent-h:\s*(\d+);\s*--accent-s:\s*(\d+)%;\s*--accent-l:\s*(\d+)%;\s*--accent-l-dark:\s*(\d+)%/g,
  )];

  it('lets the selected accent override the root defaults', () => {
    const defaults = css.indexOf(':root {\n  --accent-h:');
    const firstAccent = css.indexOf("[data-accent='teal']");

    expect(defaults).toBeGreaterThanOrEqual(0);
    expect(firstAccent).toBeGreaterThan(defaults);
  });

  it('defines every accent the UI offers', () => {
    const ids = accents.map(match => match[1]);
    expect(ids).toEqual(
      expect.arrayContaining(['teal', 'forest', 'ocean', 'indigo', 'plum', 'rose', 'amber', 'slate']),
    );
    // A duplicated block would silently win over the first.
    expect(new Set(ids).size).toBe(ids.length);
  });

  /**
   * Button text sits directly on the accent. Blue and indigo read far darker
   * than teal at the same HSL lightness, so each accent carries its own
   * lightness values — and each one has to clear 4.5:1 in both themes.
   */
  /* Groups: 1 id, 2 hue, 3 saturation, 4 light lightness, 5 dark lightness. */
  it.each([['light', 4, '42 35% 97%'], ['dark', 5, '220 27% 12%']] as const)(
    '%s accent buttons keep their text readable',
    (theme, lightnessGroup, foreground) => {
      expect(accents.length).toBeGreaterThan(0);
      for (const match of accents) {
        const [, id, h, s] = match;
        const lightness = match[lightnessGroup];
        const ratio = contrast(`${h} ${s}% ${lightness}%`, foreground);
        expect(ratio, `${theme} ${id} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
