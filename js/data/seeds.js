/**
 * Editorial seed lists — real artist names used to query the live
 * iTunes/Last.fm APIs for homepage rails that those APIs have no
 * dedicated endpoint for (there is no public "trending" or "featured"
 * endpoint on iTunes Search). Every name here resolves to a real
 * artist and every piece of art/bio/stat shown to the user is fetched
 * live — nothing about the artist is hardcoded, only which names to
 * look up.
 */

export const FEATURED_ARTISTS = ['Drake', 'The Weeknd', 'Taylor Swift', 'Travis Scott', 'Kendrick Lamar', 'Bad Bunny'];

export const TRENDING_ARTISTS = [
  'Doja Cat',
  'The Weeknd',
  'Bad Bunny',
  'Olivia Rodrigo',
  'Travis Scott',
  'Dua Lipa',
  'Drake',
  'Ariana Grande',
];

export const NEW_DISCOVERIES = [
  'Steve Lacy',
  'Ravyn Lenae',
  'Clairo',
  'Rex Orange County',
  'Omar Apollo',
  'beabadoobee',
  'Dominic Fike',
  'Joji',
];

export const HIDDEN_GEMS = [
  'Mk.gee',
  'Sudan Archives',
  'Faye Webster',
  'Jordana',
  'Wednesday Campanella',
  'Yves Tumor',
  'DijahSB',
  'Nourished by Time',
];

/**
 * Pool of artists eligible for the homepage's randomized "Featured Albums"
 * rail — one official studio album per artist, reshuffled on every load.
 * Starts with the fixed Featured Artists (kept exactly as specified) plus
 * a wider bench of major artists so the section still feels fresh without
 * ever featuring someone RJMusic hasn't editorially vetted.
 */
export const FEATURED_ALBUM_ARTIST_POOL = [
  ...FEATURED_ARTISTS,
  'Future',
  'Don Toliver',
  'Young Thug',
  'Sabrina Carpenter',
  'Rihanna',
  'Post Malone',
  '21 Savage',
  'J. Cole',
  'Playboi Carti',
  'SZA',
  'A$AP Rocky',
];

export function randomSeedPool() {
  return [
    ...FEATURED_ARTISTS,
    ...TRENDING_ARTISTS,
    ...NEW_DISCOVERIES,
    ...HIDDEN_GEMS,
    'Radiohead',
    'FKA twigs',
    'James Blake',
    'Solange',
    'Daniel Caesar',
    'Mac Miller',
    'Amy Winehouse',
    'Anderson .Paak',
    'Jorja Smith',
    'King Krule',
    'Arctic Monkeys',
    'Beach House',
    'Bon Iver',
    'Playboi Carti',
    'Erykah Badu',
    'D\'Angelo',
  ];
}
