/**
 * Translates raw genre/tag strings into the human, editorial-sounding
 * "why" phrases used across discovery rails ("Similar atmospheric
 * production", "Late-night R&B vibe"...). Falls back to a
 * "Fans of X also enjoy" framing when no tag match is found.
 */
const TAG_PHRASES = [
  [/lo-?fi/i, 'Lo-fi, tape-warm textures'],
  [/chillwave|synthwave/i, 'Dreamy, neon-lit synth work'],
  [/chill|ambient/i, 'Similar atmospheric production'],
  [/r&b|rnb|soul/i, 'Late-night R&B vibe'],
  [/trap/i, 'Heavy trap-influenced production'],
  [/hip hop|rap/i, 'Shares a hip-hop lineage'],
  [/indie/i, 'Same DIY indie spirit'],
  [/alternative/i, 'Kindred alternative sound'],
  [/psychedelic/i, 'Psychedelic, effects-heavy production'],
  [/electronic|edm|house|techno/i, 'Club-ready electronic energy'],
  [/jazz/i, 'Rooted in jazz phrasing'],
  [/folk|singer-songwriter/i, 'Intimate, songwriter-driven'],
  [/pop/i, 'Sharp, hook-forward pop sensibility'],
  [/rock/i, 'Guitar-driven rock energy'],
  [/melancholy|sad/i, 'Similarly melancholic tone'],
  [/summer|tropical/i, 'Bright, warm-weather energy'],
  [/party|dance/i, 'Built for the same dancefloors'],
  [/classic|oldies/i, 'A shared nostalgic era'],
];

export function reasonFromTags(tags = []) {
  for (const [pattern, phrase] of TAG_PHRASES) {
    if (tags.some((t) => pattern.test(t))) return phrase;
  }
  return null;
}

export function reasonForSimilarArtist(baseName, tags = []) {
  return reasonFromTags(tags) || `Fans of ${baseName} also enjoy this`;
}

export function reasonForMood(moodLabel) {
  return `Matches the ${moodLabel} mood`;
}

/**
 * Reason phrases for the multi-signal recommendation engine (core/recommend.js) —
 * each one names the actual signal that surfaced the pick, not a generic phrase.
 */
export function reasonForCollaborator() {
  return 'Frequent collaborator';
}

export function reasonForMoodOverlap(moodLabel) {
  return `Also fits your ${moodLabel} picks`;
}

export function reasonForStrongMatch(seedName) {
  return `Strongly matches ${seedName}'s sound`;
}

export function reasonForTagCorroboration(tag) {
  return `Also tagged ${tag}`;
}

export function reasonForDiscovery() {
  return 'A discovery pick worth trying';
}
