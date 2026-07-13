/**
 * Parses real "feat./featuring/with" credits out of an artist's own
 * track titles to surface genuine collaborators — feeds the Artist page's
 * "If you like X, you'll like…" recommendation rail (collaborators are
 * shown first, ahead of genre/tag-based similarity) so the parsing logic
 * lives in exactly one place.
 */
export function extractCollaborators(songs, selfName) {
  const names = new Set();
  // "feat./featuring/with" must be a non-capturing group — putting the credited-name
  // capture group outside the alternation (as an earlier version of this regex did)
  // means titles matching the *first* branch ("(feat.") never populate match[1] at all.
  const pattern = /[([]?\s*(?:feat\.?|featuring|with)\s+([^()[\]]+)[)\]]?/i;

  songs.forEach((song) => {
    const match = song.name.match(pattern);
    if (!match?.[1]) return;
    match[1]
      .split(/,|&|\band\b/i)
      .map((n) => n.replace(/[)\]]$/, '').trim())
      .filter((n) => n && n.toLowerCase() !== selfName.toLowerCase())
      .forEach((n) => names.add(n));
  });

  return [...names].slice(0, 10);
}
