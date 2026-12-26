import { readFileSync, writeFileSync } from 'node:fs';
import { config } from '../src/porchlight.config.ts';

// Writes the colors, fonts, and radius from src/porchlight.config.ts into
// src/styles/design-system.css. Run it with `pnpm theme` after changing them.
// `pnpm theme --check` only says whether the file is up to date.

const file = new URL('../src/styles/design-system.css', import.meta.url);
const { colors, fonts, radius } = config;

const tokens = (c) => `
  --background: ${c.background};
  --foreground: ${c.text};
  --card: ${c.surface};
  --card-foreground: ${c.text};
  --popover: ${c.surface};
  --popover-foreground: ${c.text};
  --primary: ${c.action};
  --primary-foreground: ${c.actionText};
  --secondary: ${c.raised};
  --secondary-foreground: ${c.text};
  --muted: ${c.raised};
  --muted-foreground: ${c.quiet};
  --accent: ${c.raised};
  --accent-foreground: ${c.text};
  --destructive: ${c.danger};
  --border: ${c.line};
  --input: ${c.quiet};
  --ring: ${c.brick};
  --brick: ${c.brick};
  --lamp: ${c.lamp};
  --lamp-foreground: ${c.lampText};
  --sky-top: ${c.skyTop};
  --sky-low: ${c.skyLow};
  --hill: ${c.hill};
  --ground: ${c.ground};
  --ink: ${c.ink};
  --glass: ${c.glass};
  --chart-1: ${c.lamp};
  --chart-2: ${c.brick};
  --chart-3: ${c.quiet};
  --chart-4: ${c.action};
  --chart-5: ${c.glass};
  --sidebar: ${c.surface};
  --sidebar-foreground: ${c.text};
  --sidebar-primary: ${c.action};
  --sidebar-primary-foreground: ${c.actionText};
  --sidebar-accent: ${c.raised};
  --sidebar-accent-foreground: ${c.text};
  --sidebar-border: ${c.line};
  --sidebar-ring: ${c.brick};`;

const css = `/*
 * Design system: colors, fonts, spacing, radius, and shadows for this project.
 * Written by \`pnpm theme\` from src/porchlight.config.ts. Change them there.
 *
 * Light mode is the street by day. Dark mode is the same street in the evening.
 */

${fonts.packages.map((p) => `@import '${p}';`).join('\n')}

:root {
  --font-body: ${fonts.messages};
  --font-display: ${fonts.names};
  --font-code: ui-monospace, SFMono-Regular, Menlo, monospace;
  --font-size: 1rem;
  --font-weight-body: 400;
  --font-weight-heading: 600;
  --letter-spacing: 0em;
  --radius: ${radius};
  --spacing: 0.25rem;${tokens(colors.day)}
}

.dark {${tokens(colors.evening)}
}
`;

if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== css) {
    console.error('design-system.css is out of date. Run `pnpm theme`.');
    process.exit(1);
  }
} else {
  writeFileSync(file, css);
  console.log('Wrote src/styles/design-system.css');
}
