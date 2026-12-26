/**
 * What sample neighbors say back. Written by hand and picked by simple rules:
 * a word in your message, else the next line for the room. Nothing is written
 * by a machine, and the page says so.
 */

type Line = { who: string; text: string };
type Rule = Line & { when: RegExp };

const rules: Rule[] = [
  { when: /\b(speaker|sound|music|playlist|pa system)\b/i, who: 'bea', text: 'Yes! Thank you. Ben, you can color in the cell.' },
  { when: /\b(speaker|sound|music|playlist|pa system)\b/i, who: 'ben', text: "It's green now. The whole row is green. I'm fine." },
  { when: /\bpickle\b/i, who: 'ren', text: 'he says hi. he says it by standing on my keyboard' },
  { when: /\b(gerald|raccoon)\b/i, who: 'gus', text: "don't say his name, he can hear it" },
  { when: /\bshelf\b/i, who: 'wal', text: 'good' },
  { when: /\bstarter|sourdough\b/i, who: 'thu', text: '50 g flour, 50 g water, once a day. Name it. It behaves better.' },
  { when: /\b(coffee)\b/i, who: 'ing', text: "The pot is still warm. I won't tell Paolo which half." },
  { when: /\btomato/i, who: 'jun', text: 'You can have a seedling! I have 1 without a name!!' },
  { when: /\b(snow|winter)\b/i, who: 'tom', text: 'we do not say that word until november' },
  { when: /\b(10 ?mm|socket)\b/i, who: 'wal', text: 'dont' },
  { when: /\bhotdish|casserole\b/i, who: 'eth', text: "Careful, dear. You've only been here since October." },
  { when: /\b(hello|hi|hey|good (morning|afternoon|evening))\b/i, who: 'ola', text: 'Hi Robin! 👋' },
  { when: /\b(thanks|thank you)\b/i, who: 'ann', text: 'Any time!' }
];

const rooms: Record<string, Line[]> = {
  'front-porch': [
    { who: 'kei', text: "Reading this out loud to 23 kids on a bus, they'd like you to know they agree" },
    { who: 'lou', text: 'Well put. - Lou' },
    { who: 'max', text: 'Seconded' },
    { who: 'eth', text: 'I was just saying that.' }
  ],
  'tool-library': [
    { who: 'wal', text: 'yep' },
    { who: 'yas', text: 'From Walt, that is a speech' },
    { who: 'gus', text: 'he likes you' }
  ],
  garden: [
    { who: 'jun', text: 'I LOVE this!' },
    { who: 'may', text: 'Fine. But wait until June' }
  ],
  'lost-and-found': [
    { who: 'nor', text: "I'll keep an eye out on the route" },
    { who: 'sof', text: 'Look low and look dark. Works for cats and keys' }
  ],
  'snow-crew': [
    { who: 'tom', text: 'who turned the light on in here. it is MAY' },
    { who: 'liv', text: "I'm here. I'm always here" }
  ],
  'kids-and-bikes': [
    { who: 'yas', text: 'Bring it Saturday, we will sort it out' },
    { who: 'sam', text: 'reading this with 1 eye open. yes to all of it' }
  ],
  kitchen: [
    { who: 'bru', text: 'come by 52 and say that with your mouth full' },
    { who: 'may', text: "That's a good idea, and I'm hungry now" },
    { who: 'ros', text: 'With lime!' }
  ],
  'night-owls': [
    { who: 'mar', text: 'you should be asleep. so should I. hi' },
    { who: 'hug', text: 'Winnipeg agrees with you.' }
  ],
  welcome: [
    { who: 'bea', text: "Good to see you here, Robin. Ask anything." },
    { who: 'wil', text: 'I was new too. it gets loud and then you like it' }
  ],
  bea: [
    { who: 'bea', text: "Perfect. I'll put it on the list." },
    { who: 'bea', text: 'You are officially on a committee now. Sorry!' }
  ],
  wal: [
    { who: 'wal', text: 'ok' },
    { who: 'wal', text: 'thursday still good' }
  ],
  'mar,jo,pri': [
    { who: 'jo', text: 'this is the best chat' },
    { who: 'pri', text: '1 hand typing: yes' },
    { who: 'mar', text: '❤️' }
  ]
};

const otherwise: Line[] = [
  { who: 'osk', text: 'Come to the sauna and we will discuss it.' },
  { who: 'cat', text: 'I read that. I liked it.' }
];

const used = new Set<string>();
const pick = (list: Line[]) => list.filter((l) => !used.has(l.text));

export function repliesTo(room: string, text: string, inside: string[]): Line[] {
  const direct = !(room in rooms) || inside.length > 0;
  const allowed = (l: Line) => !direct || inside.includes(l.who);
  const matched = pick(rules.filter((r) => r.when.test(text))).filter(allowed);
  const next = pick(rooms[room] ?? []).filter(allowed);
  const spare = direct
    ? inside.map((who) => ({ who, text: 'Ha! Tell me more when I see you.' })).filter((l) => !used.has(l.text))
    : pick(otherwise);
  const chosen = [...matched.slice(0, 2), ...next].slice(0, matched.length > 1 ? 2 : 1);
  const out = chosen.length ? chosen : spare.slice(0, 1);
  for (const l of out) used.add(l.text);
  return out;
}

/** Lines that arrive by themselves while you look around. Seconds from the start. */
export const arrivals: { at: number; room: string; who: string; text: string }[] = [
  { at: 6, room: 'front-porch', who: 'jun', text: "Max, there's a second pie. She always makes a second pie." },
  { at: 14, room: 'kitchen', who: 'may', text: 'Bowl. Bruno. My bowl.' },
  { at: 24, room: 'front-porch', who: 'eth', text: 'June.' },
  { at: 33, room: 'front-porch', who: 'max', text: 'WHERE' },
  { at: 47, room: 'kitchen', who: 'bru', text: 'washing it. with love' },
  { at: 62, room: 'tool-library', who: 'gus', text: 'walt is there a brick library' },
  { at: 71, room: 'tool-library', who: 'wal', text: 'no' },
  { at: 84, room: 'front-porch', who: 'abe', text: 'The odds on Gerald have shortened to 3 to 1.' },
  { at: 101, room: 'kids-and-bikes', who: 'kei', text: "Back on the bus. 23 out of 23. I'm a genius" },
  { at: 118, room: 'garden', who: 'jun', text: 'Will, what are we NAMING the radish?' },
  { at: 131, room: 'garden', who: 'wil', text: 'Gerald' },
  { at: 142, room: 'front-porch', who: 'ing', text: 'I have made a fresh pot. All Paolo.' }
];
