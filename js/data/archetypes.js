/**
 * Music Identity scoring rules. All inputs are real, user-selected
 * favorite artists — these rules just translate the aggregated
 * genre/tag signal from those artists into a fun, readable profile
 * (the same spirit as a "Wrapped"-style personality result), not a
 * factual claim about the artists themselves.
 */
export const ARCHETYPES = [
  { match: /lo-?fi|chill|ambient/i, name: 'The Night Wanderer', desc: 'You move slowly through sound, drawn to texture over tempo.' },
  { match: /trap|drill|hip hop|rap/i, name: 'The Bass Architect', desc: 'Rhythm is your language — you feel a track in your chest first.' },
  { match: /r&b|rnb|soul|neo soul/i, name: 'The Velvet Romantic', desc: 'You chase warmth, harmony, and songs that feel like a slow exhale.' },
  { match: /indie|alternative/i, name: 'The Sonic Wanderer', desc: 'You’d rather find the unreleased demo than the radio hit.' },
  { match: /electronic|house|techno|edm|dance/i, name: 'The Pulse Seeker', desc: 'You live for the build, the drop, and the floor shaking beneath you.' },
  { match: /pop/i, name: 'The Hook Collector', desc: 'A great chorus stops you mid-scroll — melody is everything.' },
  { match: /rock|punk|metal/i, name: 'The Live Wire', desc: 'You want music with teeth — loud, physical, unafraid.' },
  { match: /jazz|classical|instrumental/i, name: 'The Deep Listener', desc: 'You listen with your whole attention, not just your ears.' },
  { match: /folk|singer-songwriter|acoustic/i, name: 'The Storykeeper', desc: 'Lyrics matter most — you want the songwriter’s whole truth.' },
  { match: /psychedelic|experimental/i, name: 'The Explorer', desc: 'Familiar structures bore you; you want sound that bends.' },
];

export const DEFAULT_ARCHETYPE = {
  name: 'The Genre Nomad',
  desc: 'Your taste refuses to sit still — you follow the song, not the scene.',
};

const HIGH_ENERGY = /trap|drill|edm|house|techno|dance|party|punk|metal|drum and bass|hyperpop/i;
const LOW_ENERGY = /lo-?fi|ambient|chill|acoustic|classical|sad|melancholy|instrumental/i;

export function scoreEnergy(tags) {
  let score = 50;
  tags.forEach((t) => {
    if (HIGH_ENERGY.test(t)) score += 8;
    if (LOW_ENERGY.test(t)) score -= 8;
  });
  return Math.max(6, Math.min(96, score));
}

export function pickArchetype(tags) {
  for (const a of ARCHETYPES) {
    if (tags.some((t) => a.match.test(t))) return a;
  }
  return DEFAULT_ARCHETYPE;
}
