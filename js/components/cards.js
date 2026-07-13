import { el, lazyImage } from '../core/dom.js';
import { addRecentlyViewed, addDiscoveryHistory } from '../core/storage.js';
import { icon } from './icons.js';

export function artistCard(artist, { rail = false, reason = null, href = null } = {}) {
  const card = el('a', {
    class: `card artist-card ${rail ? 'card--rail' : ''}`.trim(),
    // `href` lets a search-flow caller point at the Discovery page instead of straight to
    // the artist profile — a plain anchor override, not a click-handler, so it stays
    // keyboard/middle-click/screen-reader friendly.
    href: href || `artist.html?id=${artist.id}&name=${encodeURIComponent(artist.name)}`,
  });

  const art = el('div', { class: 'artist-card__art' }, [lazyImage(artist.artwork, artist.name)]);
  card.append(art);
  card.append(el('div', { class: 'artist-card__name' }, artist.name));
  if (artist.genre) card.append(el('div', { class: 'artist-card__meta' }, artist.genre));
  // The reason text is wrapped in its own span (not a bare text node) so it can be
  // truncated independently of the fixed-size icon beside it — a long reason ("Strongly
  // matches Drake's sound") would otherwise wrap to a second line and overlap the next
  // card in a rail instead of ending in an ellipsis.
  if (reason) card.append(el('div', { class: 'reason' }, [el('span', { class: 'reason__icon', html: icon('sparkle') }), el('span', { class: 'reason__text' }, reason)]));

  card.addEventListener('click', () => {
    const entry = { type: 'artist', id: artist.id, name: artist.name, artwork: artist.artwork, subtitle: artist.genre };
    addRecentlyViewed(entry);
    // A card carries a "reason" only on discovery surfaces (similar artists, moods, hidden gems) —
    // that's what distinguishes a recommendation click from an ordinary browse/search click.
    if (reason) addDiscoveryHistory({ ...entry, reason });
  });

  return card;
}

export function albumCard(album, { rail = false, reason = null } = {}) {
  const card = el('a', {
    class: `card album-card ${rail ? 'card--rail' : ''}`.trim(),
    href: `album.html?id=${album.id}`,
  });

  const art = el('div', { class: 'album-card__art' }, [lazyImage(album.artwork, album.name)]);
  card.append(art);
  card.append(el('div', { class: 'album-card__title' }, album.name));
  card.append(el('div', { class: 'album-card__subtitle' }, album.artistName));
  if (reason) card.append(el('div', { class: 'reason' }, [el('span', { class: 'reason__icon', html: icon('sparkle') }), el('span', { class: 'reason__text' }, reason)]));

  card.addEventListener('click', () => {
    const entry = { type: 'album', id: album.id, name: album.name, artwork: album.artwork, subtitle: album.artistName };
    addRecentlyViewed(entry);
    if (reason) addDiscoveryHistory({ ...entry, reason });
  });

  return card;
}

export function skeletonArtistCard(rail = false) {
  return el('div', { class: `card artist-card ${rail ? 'card--rail' : ''}`.trim() }, [
    el('div', { class: 'skeleton skeleton--circle artist-card__art' }),
    el('div', { class: 'skeleton skeleton--text', style: 'width:70%;margin-inline:auto' }),
  ]);
}

export function skeletonAlbumCard(rail = false) {
  return el('div', { class: `card album-card ${rail ? 'card--rail' : ''}`.trim() }, [
    el('div', { class: 'skeleton album-card__art' }),
    el('div', { class: 'skeleton skeleton--text', style: 'width:80%' }),
    el('div', { class: 'skeleton skeleton--text', style: 'width:50%' }),
  ]);
}

export function railSection(title, subtitle, nodes, { emptyText = 'Nothing to show yet.' } = {}) {
  const section = el('section', { class: 'section section--tight reveal' });
  const head = el('div', { class: 'section__head' }, [
    el('div', { class: 'section__title' }, [
      el('h2', { class: 'display-3' }, title),
      subtitle ? el('p', { class: 'text-faint' }, subtitle) : null,
    ]),
  ]);
  section.append(head);

  if (!nodes.length) {
    section.append(el('p', { class: 'text-faint' }, emptyText));
  } else {
    section.append(el('div', { class: 'rail' }, nodes));
  }
  return section;
}

/**
 * The skeleton counterpart to railSection() — same title/subtitle/layout, shimmer cards
 * standing in for the real ones so a recommendation rail's heading and shape appear
 * immediately instead of the whole section staying blank until its (often several-second)
 * network round-trip resolves. Callers replace this section's content in place once real
 * data arrives (see artist.js/album.js), so the section header never jumps around.
 */
export function skeletonRailSection(title, subtitle, { count = 6, kind = 'artist' } = {}) {
  const section = el('section', { class: 'section section--tight' });
  const head = el('div', { class: 'section__head' }, [
    el('div', { class: 'section__title' }, [
      el('h2', { class: 'display-3' }, title),
      subtitle ? el('p', { class: 'text-faint' }, subtitle) : null,
    ]),
  ]);
  section.append(
    head,
    el('div', { class: 'rail' }, Array.from({ length: count }, () => (kind === 'album' ? skeletonAlbumCard(true) : skeletonArtistCard(true))))
  );
  return section;
}
