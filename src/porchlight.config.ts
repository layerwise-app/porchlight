/**
 * Porchlight: everything you change to make this your own community.
 * After editing `colors`, `fonts`, or `radius`, run `pnpm theme`, which writes
 * them into src/styles/design-system.css.
 */

/**
 * This address becomes the owner once it is confirmed. Only the server uses it,
 * so it stays apart from `config`, which the browser gets too.
 */
export const ownerEmail = 'owner@example.com';

export type HouseKey =
  | 'porch'
  | 'workshop'
  | 'greenhouse'
  | 'hall'
  | 'garage'
  | 'bungalow'
  | 'bakery'
  | 'tower'
  | 'cottage';

/** `wall`, `roof`, and `door` are daytime colors. Evening is mixed from them.
    Keep yellow for the windows, so a light is easy to see. */
export type House = {
  label: string;
  wall: string;
  roof: string;
  door: string;
};

export type Palette = {
  background: string;
  surface: string;
  raised: string;
  text: string;
  quiet: string;
  line: string;
  action: string;
  actionText: string;
  brick: string;
  lamp: string;
  lampText: string;
  danger: string;
  skyTop: string;
  skyLow: string;
  hill: string;
  ground: string;
  ink: string;
  glass: string;
};

export type StarterRoom = {
  slug: string;
  name: string;
  about: string;
  house: HouseKey;
};

export type PorchlightConfig = {
  community: {
    name: string;
    tagline: string;
    /** Days and dates are shown in each person's own time zone. */
    locale: string;
  };
  join: { openToAnyone: boolean };
  colors: { evening: Palette; day: Palette };
  fonts: { names: string; messages: string; packages: string[] };
  radius: string;
  houses: Record<HouseKey, House>;
  /** Rooms made the first time the owner signs in. The first is Welcome. */
  rooms: StarterRoom[];
  reactions: string[];
  limits: {
    people: number;
    messageLength: number;
    messagesPerMinute: number;
    editMinutes: number;
    groupSize: number;
    photosPerMessage: number;
    photoBytes: number;
    pollChoices: number;
    emailsPerDay: number;
    signUpsPerHour: number;
    signInsPerQuarterHour: number;
    invitationTriesPerHour: number;
    /** How long the change log is kept. An older cursor reloads the page. */
    logHours: number;
    /** More changes than this at once also reloads, which costs less. */
    changesPerAnswer: number;
  };
  polling: {
    /** Seconds between requests, from a lively room to a silent one. */
    steps: number[];
    /** Quiet seconds before each next step. */
    stepAfter: number;
    /** How often a person here is written to the database. */
    heartbeat: number;
    /** A person not heard from for this long has left. */
    goneAfter: number;
  };
  catchUp: {
    /** Fold a room after this many hours away... */
    hoursAway: number;
    /** ...when at least this many messages are new. */
    minMessages: number;
    /** Keep this many of the most answered and most reacted messages. */
    top: number;
    /** A message needs this many replies and reactions to count as one. */
    minScore: number;
  };
};

export const config: PorchlightConfig = {
  community: {
    name: 'Porchlight',
    tagline: 'Chat rooms for people who live near each other',
    locale: 'en-US'
  },
  join: { openToAnyone: false },
  colors: {
    evening: {
      background: '#14241f',
      surface: '#1a2d27',
      raised: '#223a32',
      text: '#f3ead8',
      quiet: '#abb9aa',
      line: '#33493f',
      action: '#f2c15f',
      actionText: '#1b2a22',
      brick: '#ec9474',
      lamp: '#f6c766',
      lampText: '#2a2110',
      danger: '#ff9c84',
      skyTop: '#0f1f1c',
      skyLow: '#3a4a3f',
      hill: '#1b332b',
      ground: '#101c18',
      ink: '#0b1512',
      glass: '#22332f'
    },
    day: {
      background: '#f6f8f4',
      surface: '#ffffff',
      raised: '#e8eee6',
      text: '#16302a',
      quiet: '#526860',
      line: '#cfdad0',
      action: '#1f5446',
      actionText: '#ffffff',
      brick: '#a3401f',
      lamp: '#f0b429',
      lampText: '#2a2110',
      danger: '#a62b17',
      skyTop: '#bcdbe4',
      skyLow: '#f3efdc',
      hill: '#a5c4b0',
      ground: '#dbe3d3',
      ink: '#20372f',
      glass: '#8fb0b6'
    }
  },
  fonts: {
    names: "'Vollkorn Variable', Georgia, serif",
    messages: "'Atkinson Hyperlegible Next Variable', Verdana, sans-serif",
    packages: [
      '@fontsource-variable/vollkorn',
      '@fontsource-variable/atkinson-hyperlegible-next'
    ]
  },
  radius: '0.25rem',
  houses: {
    porch: {
      label: 'House with a deep porch',
      wall: '#dfe5d8',
      roof: '#3f5d52',
      door: '#a8432a'
    },
    workshop: {
      label: 'Barn workshop',
      wall: '#a8482d',
      roof: '#4b4a45',
      door: '#e6dcc6'
    },
    greenhouse: {
      label: 'House with a greenhouse',
      wall: '#7f9c74',
      roof: '#2f5144',
      door: '#a8432a'
    },
    hall: {
      label: 'Brick house with 2 doors',
      wall: '#b55c40',
      roof: '#5a3a30',
      door: '#24483d'
    },
    garage: {
      label: 'House with a plow garage',
      wall: '#7898a0',
      roof: '#3d4f55',
      door: '#efe6d2'
    },
    bungalow: {
      label: 'Low bungalow',
      wall: '#5b8a83',
      roof: '#7a4630',
      door: '#efe6d2'
    },
    bakery: {
      label: 'House with a striped awning',
      wall: '#ead9bd',
      roof: '#8c4a35',
      door: '#8c3b26'
    },
    tower: {
      label: 'Tall house with a tower',
      wall: '#5f7383',
      roof: '#2e3b47',
      door: '#b0523a'
    },
    cottage: {
      label: 'Cottage with an arched door',
      wall: '#f0e8d4',
      roof: '#2f6153',
      door: '#c2542f'
    }
  },
  rooms: [
    {
      slug: 'welcome',
      name: 'Welcome',
      about: 'Say hello and ask how things work.',
      house: 'cottage'
    },
    {
      slug: 'front-porch',
      name: 'Front Porch',
      about: 'Everyday talk. Start here if you are not sure.',
      house: 'porch'
    }
  ],
  reactions: ['👍', '❤️', '😂', '🎉', '👀', '🙏'],
  limits: {
    people: 300,
    messageLength: 4000,
    messagesPerMinute: 20,
    editMinutes: 15,
    groupSize: 8,
    photosPerMessage: 4,
    photoBytes: 10 * 1024 * 1024,
    pollChoices: 8,
    emailsPerDay: 100,
    signUpsPerHour: 10,
    signInsPerQuarterHour: 20,
    invitationTriesPerHour: 40,
    logHours: 24,
    changesPerAnswer: 400
  },
  polling: {
    steps: [1.5, 3, 6, 10, 15],
    stepAfter: 30,
    heartbeat: 45,
    goneAfter: 75
  },
  catchUp: { hoursAway: 18, minMessages: 12, top: 4, minScore: 3 }
};
