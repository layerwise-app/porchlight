import type { StarterRoom } from '~/porchlight.config';
import type { Photo } from '~/shared/types';

/** The sample community. Its people and talk are in people.txt and script/. */
export const sampleName = 'Alder Street';
export const samplePlace = 'a made-up neighborhood of 64 people in Duluth, Minnesota';

export const sampleRooms: StarterRoom[] = [
  { slug: 'front-porch', name: 'Front Porch', about: 'Everyday talk. Coffee is on.', house: 'porch' },
  { slug: 'tool-library', name: 'Tool Library', about: '221 items. Write it in the book.', house: 'workshop' },
  { slug: 'garden', name: 'Garden', about: 'Beds, bees, and tomatoes with names.', house: 'greenhouse' },
  { slug: 'lost-and-found', name: 'Lost and Found', about: 'Mittens, keys, and 1 cat.', house: 'hall' },
  { slug: 'snow-crew', name: 'Snow Crew', about: 'Who digs, who needs digging out, and chili.', house: 'garage' },
  { slug: 'kids-and-bikes', name: 'Kids and Bikes', about: 'The bike bus, practice, and lost teeth.', house: 'bungalow' },
  { slug: 'kitchen', name: 'Kitchen', about: 'What is cooking and who is hungry.', house: 'bakery' },
  { slug: 'night-owls', name: 'Night Owls', about: 'For whoever is up at 3 in the morning.', house: 'tower' },
  { slug: 'welcome', name: 'Welcome', about: 'Say hello and ask how things work.', house: 'cottage' }
];

const photo = (name: string, width: number, height: number, alt: string): Photo => ({
  id: name, width, height, alt, src: `/photos/${name}`
});

export const samplePhotos: Record<string, Photo> = {
  hammers: photo('hammers', 1280, 853, '8 old hammers hanging side by side on a steel rack in a dim workshop'),
  'cat-out': photo('cat-out', 1520, 1013, 'An orange tabby cat with a white chin stalking through tall grass'),
  'cat-home': photo('cat-home', 1600, 1067, 'The orange cat curled up asleep on a green beanbag under 3 bright windows'),
  plow: photo('plow', 1600, 1067, 'A curved street of snowy roofs from above, with a small yellow plow clearing the bend'),
  'snow-bike': photo('snow-bike', 1600, 1200, 'A red bicycle with its basket and handlebars buried in fresh snow'),
  sourdough: photo('sourdough', 1600, 1200, 'Hands holding a round, floury sourdough loaf against a dark sweater'),
  muffins: photo('muffins', 1600, 1067, 'A baker in an orange apron holding a tray of 12 golden muffins'),
  chain: photo('chain', 1600, 1067, 'A bicycle chain and gear completely covered in orange rust'),
  cabbages: photo('cabbages', 1600, 1067, 'Large blue-green cabbage leaves filling a garden bed in the sun'),
  'green-bike': photo('green-bike', 1600, 1067, 'A bright green bicycle leaning on a low fence beside a calm gray lake'),
  aurora: photo('aurora', 1600, 2000, 'Red and green northern lights over a dark lake, behind the outline of a dead tree')
};

export const samplePolls: Record<string, { question: string; options: { text: string; votes: number }[] }> = {
  party: {
    question: 'When is the Alder Street block party?',
    options: [
      { text: 'Saturday, June 13', votes: 38 },
      { text: 'Saturday, June 20', votes: 17 },
      { text: 'Sunday, June 21', votes: 9 }
    ]
  }
};
