import type { CSSProperties, ReactNode } from 'react';
import { config, type HouseKey } from '~/porchlight.config';

/**
 * 9 houses in 1 hand. Every edge goes through `line`, which bends it a little,
 * always the same way for the same corner, so the street looks drawn and never
 * moves. Each drawing is 120 wide and stands on y = 124.
 */

const wobble = (n: number) => {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return (s - Math.floor(s) - 0.5) * 2;
};
const r1 = (n: number) => Math.round(n * 10) / 10;

type Point = readonly [number, number];

function line(points: readonly Point[], closed = true, bend = 0.9): string {
  const list = closed ? [...points, points[0]!] : points;
  let d = `M${r1(list[0]![0])} ${r1(list[0]![1])}`;
  for (let i = 1; i < list.length; i++) {
    const [ax, ay] = list[i - 1]!;
    const [bx, by] = list[i]!;
    const size = Math.min(1, Math.hypot(bx - ax, by - ay) / 40) * bend;
    const n = ax * 3.1 + ay * 1.7 + bx + by * 2.3;
    d += `Q${r1((ax + bx) / 2 + wobble(n) * size)} ${r1((ay + by) / 2 + wobble(n + 7) * size)} ${r1(bx)} ${r1(by)}`;
  }
  return closed ? `${d}Z` : d;
}

const box = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y], [x + w, y], [x + w, y + h], [x, y + h]
];

type Tone = 'wall' | 'roof' | 'door' | 'trim' | 'dark' | 'leaf' | 'stone' | 'glass' | 'snow';
const Shape = ({ p, as, soft }: { p: readonly Point[]; as: Tone; soft?: boolean }) => (
  <path d={line(p)} className={`h-${as}${soft ? ' h-soft' : ''}`} />
);
const Stroke = ({ p, w = 1 }: { p: readonly Point[]; w?: number }) => (
  <path d={line(p, false)} className='h-line' strokeWidth={w} />
);

/** Boards, bricks, or shingles: a few thin lines, not a texture. */
const Boards = ({ x, y, w, h, gap = 6 }: { x: number; y: number; w: number; h: number; gap?: number }) => (
  <g className='h-faint'>
    {Array.from({ length: Math.floor((h - 2) / gap) }, (_, i) => {
      const at = y + (i + 1) * gap;
      const cut = Math.abs(wobble(at + x)) * w * 0.25;
      return <path key={at} d={line([[x + 1.5 + (i % 2 ? cut : 0), at], [x + w - 1.5 - (i % 2 ? 0 : cut), at]], false, 0.5)} />;
    })}
  </g>
);

type Life = { lit: number; glow: number };

/** Windows light in order: 1 for each person in the room. */
function windows({ lit, glow }: Life) {
  let n = 0;
  // A plain function, not a component, so a window that lights up is the same
  // element as before and can fade.
  return function draw({ x, y, w = 11, h = 14, round, bars = true }: {
    x: number; y: number; w?: number; h?: number; round?: boolean; bars?: boolean;
  }) {
    const on = n++ < lit;
    const cx = x + w / 2;
    const cy = y + h / 2;
    return (
      <g>
        {round ? (
          <circle cx={cx} cy={cy} r={w / 2} className={on ? 'h-lit' : 'h-glass'} />
        ) : (
          <path d={line(box(x, y, w, h), true, 0.5)} className={on ? 'h-lit' : 'h-glass'} />
        )}
        {bars ? (
          <path d={`M${cx} ${y + 1}V${y + h - 1}M${x + 1} ${r1(y + h * 0.45)}H${x + w - 1}`} className='h-bars' />
        ) : null}
        <circle cx={cx} cy={cy} r={r1(9 + glow * 15)} fill='url(#lamp-glow)' opacity={on ? r1(0.45 + glow * 0.5) : 0} className='h-glow' />
      </g>
    );
  };
}

const Bush = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => (
  <path className='h-leaf' d={`M${x - 9 * s} ${y}c${-3 * s} ${-6 * s} ${3 * s} ${-9 * s} ${6 * s} ${-7 * s}c${2 * s} ${-5 * s} ${9 * s} ${-4 * s} ${9 * s} ${1 * s}c${5 * s} 0 ${5 * s} ${6 * s} ${2 * s} ${6 * s}Z`} />
);
const Smoke = ({ x, y, on }: { x: number; y: number; on: boolean }) =>
  on ? <path className='h-smoke' d={`M${x} ${y}c-4 -5 4 -7 1 -12c-3 -5 4 -6 2 -11`} /> : null;

type Draw = (props: Life & { W: ReturnType<typeof windows> }) => ReactNode;

const drawings: Record<HouseKey, Draw> = {
  porch: ({ W, glow }) => (
    <>
      <Shape p={box(82, 34, 9, 20)} as='stone' />
      <Smoke x={86} y={32} on={glow > 0.5} />
      <Shape p={[[24, 62], [96, 62], [96, 122], [24, 122]]} as='wall' />
      <Shape p={[[60, 24], [100, 62], [20, 62]]} as='wall' />
      <Boards x={26} y={62} w={68} h={24} />
      <path className='h-roof' d={line([[60, 18], [106, 62], [99, 65], [60, 28], [21, 65], [14, 62]])} />
      {W({ x: 53, y: 41, w: 14, h: 16 })}
      {W({ x: 33, y: 67, h: 13 })}{W({ x: 55, y: 67, h: 13 })}{W({ x: 76, y: 67, h: 13 })}
      <Shape p={[[14, 90], [20, 83], [100, 83], [106, 90]]} as='roof' />
      <Shape p={box(54, 96, 12, 24)} as='door' />
      <circle cx={63} cy={109} r={0.9} className='h-dot' />
      {W({ x: 30, y: 97, w: 14, h: 13 })}{W({ x: 76, y: 97, w: 14, h: 13 })}
      {[18, 48, 70, 101].map((x) => <Shape key={x} p={box(x - 1.5, 90, 3, 30)} as='trim' />)}
      <Stroke p={[[18, 110], [48, 110]]} /><Stroke p={[[70, 110], [101, 110]]} />
      {[24, 30, 36, 42, 76, 82, 88, 94].map((x) => <Stroke key={x} p={[[x, 110], [x, 119]]} w={0.7} />)}
      <Shape p={box(12, 119, 96, 5)} as='trim' />
    </>
  ),
  workshop: ({ W }) => (
    <>
      <Shape p={[[20, 122], [20, 66], [30, 44], [60, 28], [90, 44], [100, 66], [100, 122]]} as='wall' />
      <g className='h-faint'>
        {[28, 36, 84, 92].map((x) => <path key={x} d={line([[x, 70], [x, 121]], false, 0.5)} />)}
      </g>
      <path className='h-roof' d={line([[60, 21], [94, 39], [106, 67], [99, 69], [88, 46], [60, 30], [32, 46], [21, 69], [14, 67], [26, 39]])} />
      {W({ x: 52, y: 42, w: 16, h: 14 })}
      <Stroke p={[[60, 21], [60, 11]]} w={1.4} /><Stroke p={[[53, 13], [67, 13]]} w={1.4} />
      <path className='h-dark' d='M52 9h9v5h-9z' />
      <Shape p={box(40, 78, 40, 44)} as='door' />
      <Stroke p={[[60, 78], [60, 122]]} />
      <Stroke p={[[41, 121], [59, 80]]} /><Stroke p={[[79, 121], [61, 80]]} />
      <Stroke p={[[36, 76], [84, 76]]} w={2} />
      {W({ x: 24, y: 84, w: 11, h: 13 })}{W({ x: 85, y: 84, w: 11, h: 13 })}
      {W({ x: 34, y: 60, w: 10, h: 10 })}{W({ x: 76, y: 60, w: 10, h: 10 })}
      <Shape p={[[87, 122], [89, 108], [101, 108], [103, 122]]} as='trim' />
      <Stroke p={[[91, 108], [89, 98]]} w={1.6} /><Stroke p={[[97, 108], [100, 96]]} w={1.6} />
    </>
  ),
  greenhouse: ({ W, lit }) => (
    <>
      <Shape p={box(16, 66, 50, 56)} as='wall' />
      <Boards x={16} y={66} w={50} h={56} gap={7} />
      <Shape p={[[41, 30], [68, 66], [14, 66]]} as='wall' />
      <path className='h-roof' d={line([[41, 23], [74, 67], [67, 70], [41, 34], [15, 70], [8, 67]])} />
      {W({ x: 34, y: 47, w: 14, h: 16 })}
      {W({ x: 22, y: 76, h: 14 })}{W({ x: 49, y: 76, h: 14 })}
      <Shape p={box(35, 96, 13, 26)} as='door' />
      <circle cx={45} cy={110} r={0.9} className='h-dot' />
      <path className={lit > 3 ? 'h-lit h-pane' : 'h-glass h-pane'} d={line([[66, 82], [108, 94], [108, 122], [66, 122]])} />
      {[76, 87, 98].map((x) => <Stroke key={x} p={[[x, 82 + (x - 66) * 0.29], [x, 122]]} w={0.9} />)}
      <Stroke p={[[66, 104], [108, 107]]} w={0.9} />
      <Bush x={76} y={121} s={0.8} /><Bush x={90} y={121} s={1.1} /><Bush x={102} y={121} s={0.7} />
      <Bush x={22} y={123} s={0.9} />
      <path className='h-leaf' d='M12 122c-5 -14 -3 -24 0 -30c4 6 6 18 1 30z' />
    </>
  ),
  hall: ({ W }) => (
    <>
      <Shape p={box(16, 46, 88, 76)} as='wall' />
      <g className='h-faint'>
        {[54, 62, 88, 96].flatMap((y, i) => [20, 44, 68, 88].map((x) => (
          <path key={`${x}-${y}`} d={line([[x + (i % 2) * 5, y], [x + 8 + (i % 2) * 5, y]], false, 0.4)} />
        )))}
      </g>
      <Shape p={[[12, 46], [12, 38], [36, 38], [42, 28], [78, 28], [84, 38], [108, 38], [108, 46]]} as='roof' />
      {/* A clock, not a window: it never lights up. */}
      <circle cx={59.5} cy={37.5} r={6.5} className='h-trim' />
      <Stroke p={[[59.5, 34], [59.5, 38], [62.5, 39]]} w={1.1} />
      {W({ x: 24, y: 55, w: 12, h: 16 })}{W({ x: 43, y: 55, w: 12, h: 16 })}{W({ x: 65, y: 55, w: 12, h: 16 })}{W({ x: 84, y: 55, w: 12, h: 16 })}
      <Shape p={box(12, 78, 96, 4)} as='trim' />
      <Shape p={box(30, 92, 15, 30)} as='door' /><Shape p={box(75, 92, 15, 30)} as='door' />
      <circle cx={42} cy={108} r={0.9} className='h-dot' /><circle cx={78} cy={108} r={0.9} className='h-dot' />
      {W({ x: 52, y: 92, w: 16, h: 15 })}
      <Shape p={box(51, 111, 18, 11)} as='trim' />
      <Stroke p={[[55, 111], [54, 104], [58, 102]]} w={1.3} /><Stroke p={[[64, 111], [66, 103]]} w={1.3} />
      <Stroke p={[[24, 122], [96, 122]]} w={2} />
    </>
  ),
  garage: ({ W }) => (
    <>
      <Shape p={box(14, 58, 44, 64)} as='wall' />
      <Boards x={14} y={58} w={44} h={64} gap={7} />
      <Shape p={[[36, 26], [62, 58], [10, 58]]} as='wall' />
      <path className='h-roof' d={line([[36, 19], [68, 59], [61, 62], [36, 30], [11, 62], [4, 59]])} />
      {W({ x: 29, y: 40, w: 14, h: 16 })}
      {W({ x: 19, y: 67, h: 14 })}{W({ x: 42, y: 67, h: 14 })}
      <Shape p={box(30, 95, 13, 27)} as='door' />
      <Shape p={box(58, 84, 50, 38)} as='wall' />
      <Shape p={[[54, 84], [64, 70], [104, 70], [112, 84]]} as='roof' />
      <Shape p={box(64, 91, 38, 31)} as='trim' />
      {[99, 107, 115].map((y) => <Stroke key={y} p={[[64, y], [102, y]]} w={0.8} />)}
      {W({ x: 69, y: 92, w: 8, h: 6, bars: false })}{W({ x: 79, y: 92, w: 8, h: 6, bars: false })}{W({ x: 89, y: 92, w: 8, h: 6, bars: false })}
      <Stroke p={[[52, 92], [48, 122]]} w={1.6} /><Shape p={[[44, 114], [52, 115], [51, 124], [43, 123]]} as='door' />
      <Stroke p={[[56, 94], [57, 122]]} w={1.6} /><Shape p={[[53, 115], [61, 115], [60, 124], [54, 124]]} as='stone' />
    </>
  ),
  bungalow: ({ W, glow }) => (
    <>
      <Shape p={box(76, 48, 10, 20)} as='stone' />
      <Smoke x={81} y={46} on={glow > 0.5} />
      <Shape p={box(16, 80, 88, 42)} as='wall' />
      <Boards x={16} y={80} w={88} h={42} gap={8} />
      <Shape p={[[30, 56], [90, 56], [112, 82], [8, 82]]} as='roof' />
      <g className='h-faint'><path d={line([[24, 66], [96, 66]], false)} /><path d={line([[17, 74], [104, 74]], false)} /></g>
      <Shape p={[[48, 70], [60, 58], [72, 70], [72, 80], [48, 80]]} as='wall' />
      {W({ x: 23, y: 89, w: 15, h: 16 })}{W({ x: 54, y: 67, w: 12, h: 10 })}{W({ x: 41, y: 90, w: 10, h: 14 })}
      <Shape p={box(56, 92, 13, 30)} as='door' />
      <circle cx={66} cy={108} r={0.9} className='h-dot' />
      {W({ x: 76, y: 90, w: 10, h: 14 })}{W({ x: 90, y: 90, w: 9, h: 14 })}
      <g className='h-bike'>
        <circle cx={82} cy={117} r={6.5} /><circle cx={101} cy={117} r={6.5} />
        <path d='M82 117l6 -9h9l4 9M88 108l5 9h-11M93 117l4 -9M97 108l-1 -3h4M88 108l-1 -2h-3' />
      </g>
    </>
  ),
  bakery: ({ W, glow }) => (
    <>
      <Shape p={box(28, 26, 11, 24)} as='stone' />
      <Smoke x={33} y={24} on={glow > 0.2} />
      <Shape p={box(22, 56, 76, 66)} as='wall' />
      <Shape p={[[22, 56], [40, 34], [80, 34], [98, 56]]} as='roof' />
      <g className='h-faint'><path d={line([[34, 42], [86, 42]], false)} /><path d={line([[28, 49], [92, 49]], false)} /></g>
      {W({ x: 29, y: 61, w: 14, h: 17 })}{W({ x: 54, y: 62, w: 12, h: 15 })}{W({ x: 78, y: 62, w: 12, h: 15 })}
      {W({ x: 29, y: 98, w: 32, h: 16 })}
      <Shape p={box(72, 96, 15, 26)} as='door' />
      <circle cx={75} cy={110} r={0.9} className='h-dot' />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <Shape key={i} as={i % 2 ? 'trim' : 'door'} p={[[25 + i * 10, 83], [35 + i * 10, 83], [36.5 + i * 10.3, 93], [22.5 + i * 10.3 + 3, 93]]} />
      ))}
      <Shape p={box(26, 115, 38, 7)} as='trim' />
    </>
  ),
  tower: ({ W }) => (
    <>
      <Shape p={box(20, 56, 48, 66)} as='wall' />
      <Boards x={20} y={56} w={48} h={66} gap={7} />
      <Shape p={[[16, 57], [24, 38], [64, 38], [70, 57]]} as='roof' />
      <Shape p={box(64, 34, 32, 88)} as='wall' />
      <Shape p={[[80, 2], [101, 35], [59, 35]]} as='roof' />
      <Stroke p={[[80, 3], [80, -5]]} w={1.4} />
      <path className='h-trim' d='M84 -9a5 5 0 1 0 1 8a6 6 0 0 1 -1 -8z' />
      {W({ x: 73, y: 42, w: 14, h: 16 })}
      {W({ x: 74, y: 66, w: 12, h: 15 })}{W({ x: 74, y: 89, w: 12, h: 15 })}
      {W({ x: 27, y: 64, h: 14 })}{W({ x: 47, y: 64, h: 14 })}
      {W({ x: 27, y: 94, w: 11, h: 14 })}
      <Shape p={box(47, 92, 14, 30)} as='door' />
      <circle cx={58} cy={108} r={0.9} className='h-dot' />
      <Shape p={[[43, 91], [54, 82], [65, 91]]} as='roof' />
    </>
  ),
  cottage: ({ W, glow }) => (
    <>
      <Shape p={box(84, 42, 10, 26)} as='stone' />
      <Smoke x={89} y={40} on={glow > 0.4} />
      <Shape p={box(22, 78, 76, 44)} as='wall' />
      <path className='h-roof' d='M10 86C22 70 34 44 60 36C86 44 98 70 110 86C104 90 98 86 92 88C82 91 76 86 60 87C44 86 38 91 28 88C22 86 16 90 10 86Z' />
      <g className='h-faint'><path d='M34 66Q60 56 86 66M26 76Q60 67 94 76' /></g>
      {W({ x: 52, y: 57, w: 16, h: 16, round: true })}
      {W({ x: 29, y: 95, w: 13, h: 14 })}{W({ x: 78, y: 95, w: 13, h: 14 })}
      <path className='h-door' d='M52 122V103Q60 91 68 103V122Z' />
      <circle cx={65} cy={111} r={0.9} className='h-dot' />
      <Bush x={34} y={123} s={0.8} /><Bush x={86} y={123} s={0.8} />
      {[8, 14, 106, 112].map((x) => <Shape key={x} p={[[x - 2, 123], [x - 2, 111], [x, 108], [x + 2, 111], [x + 2, 123]]} as='trim' />)}
      <Stroke p={[[4, 115], [18, 115]]} w={1.4} /><Stroke p={[[102, 115], [116, 115]]} w={1.4} />
    </>
  )
};

/** The letter goes in when something new is for you, and the flag goes up. */
const Mailbox = ({ mail }: { mail: boolean }) => (
  <g transform='translate(-7 0)' className={mail ? 'h-mail' : undefined}>
    <Stroke p={[[8, 124], [8, 108]]} w={2.4} />
    <path className='h-dark' d='M1 108v-6q0 -4 4 -4h8q4 0 4 4v6z' />
    {mail ? (
      <>
        <path className='h-letter' d='M-6 95l11 -2.5l2 8l-11 2.5z' />
        <path className='h-line' strokeWidth={0.8} d='M-6 95l6.6 3.6l4.4 -6.1' />
        <path className='h-flag' d='M15 101v-10h5v4h-3.5v6z' />
      </>
    ) : (
      <path className='h-flag h-down' d='M12 103h7v2.5h-7z' />
    )}
  </g>
);

export type HouseProps = {
  house: HouseKey;
  /** People in the room. Each lights a window. */
  lit: number;
  /** Talk in the last hour, from 0 to 1. */
  glow: number;
  /** Nothing happened here today. */
  dark: boolean;
  mail?: boolean;
  mailbox?: boolean;
};

export function House({ house, lit, glow, dark, mail = false, mailbox = true }: HouseProps) {
  const colors = config.houses[house];
  const W = windows({ lit, glow });
  return (
    <svg
      viewBox='-14 -12 134 140'
      aria-hidden
      className='house'
      data-dark={dark || undefined}
      style={{ '--wall': colors.wall, '--roof': colors.roof, '--door': colors.door } as CSSProperties}
    >
      <ellipse cx={60} cy={124} rx={r1(40 + glow * 22)} ry={r1(5 + glow * 5)} fill='url(#lamp-glow)' opacity={lit ? r1(0.35 + glow * 0.6) : 0} className='h-glow' />
      {drawings[house]({ lit, glow, W })}
      {mailbox ? <Mailbox mail={mail} /> : null}
    </svg>
  );
}

/** The gradient that every window shares. Put it on the page once. */
export const HouseInk = () => (
  <svg width='0' height='0' className='absolute' aria-hidden>
    <radialGradient id='lamp-glow'>
      <stop offset='0' stopColor='var(--lamp)' stopOpacity='0.85' />
      <stop offset='0.45' stopColor='var(--lamp)' stopOpacity='0.3' />
      <stop offset='1' stopColor='var(--lamp)' stopOpacity='0' />
    </radialGradient>
  </svg>
);
