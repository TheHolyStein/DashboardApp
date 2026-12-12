export type Kind = 'clear' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm' | 'wind';

const EN: Record<Kind, string> = {
  clear: 'A bright, honey-coloured sort of day.',
  cloudy: 'Rather grey, but nothing to fuss about.',
  fog: 'A soft, woolly mist. Mind the path.',
  drizzle: 'A little drizzle, just for the flowers.',
  rain: 'Rain: a good day for staying in.',
  snow: 'Snow! Everything has gone quiet and white.',
  storm: 'A rumbling sort of sky. Hold on to your hat.',
  wind: 'Blustery. Hold on to your balloon.',
};

const DE: Record<Kind, string> = {
  clear: 'Ein heller, honiggelber Tag.',
  cloudy: 'Ziemlich grau, aber kein Grund zur Aufregung.',
  fog: 'Weicher Nebel. Gib auf den Weg acht.',
  drizzle: 'Ein bisschen Nieselregen, nur für die Blumen.',
  rain: 'Regen: ein guter Tag zum Drinnenbleiben.',
  snow: 'Schnee! Alles ist still und weiß geworden.',
  storm: 'Der Himmel grollt. Halt deinen Hut fest.',
  wind: 'Stürmisch. Halt deinen Ballon fest.',
};

/** The weather in a sentence from the storybook, in the reader's language. */
export const voice = (kind: Kind, locale: string): string => (locale.toLowerCase().startsWith('de') ? DE : EN)[kind];
