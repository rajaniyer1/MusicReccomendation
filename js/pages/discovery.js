import { renderNavbar } from '../components/navbar.js';
import { renderFooter } from '../components/footer.js';
import { mountNowPlayingBar } from '../components/player.js';
import { artistCard, albumCard, skeletonArtistCard, skeletonAlbumCard } from '../components/cards.js';
import { trackRow } from '../components/trackRow.js';
import { el, lazyImage } from '../core/dom.js';
import { getParam, sample } from '../core/utils.js';
import { hydrateArtist } from '../core/discovery.js';
import { getDiscoveryBundle } from '../core/recommend.js';
import { MOODS } from '../data/moods.js';
import { installErrorBoundary } from '../core/errorBoundary.js';

/**
 * The Discovery page — what Search now leads to instead of jumping straight to an artist
 * profile. Recommendations are the primary experience here, not an afterthought: Similar
 * Artists, Albums You May Like, Songs You Should Hear, More From This Artist, Hidden Gems,
 * and Continue Your Music Journey, each with a plain-English reason, before the user ever
 * lands on the full profile.
 */

installErrorBoundary();
renderNavbar('search');
renderFooter();
mountNowPlayingBar();

const artistId = getParam('id');
const artistName = getParam('name');

if (!artistId || !artistName) {
  document.getElementById('discoveryMain').innerHTML = `
    <div class="container section state-panel">
      <h2 class="display-3">No artist selected</h2>
      <p class="text-faint">Head back and search for someone to explore.</p>
      <a href="search.html" class="btn btn--primary" style="margin-top:16px">Search RJMusic</a>
    </div>`;
  throw new Error('Missing artist');
}

document.title = `${artistName} — Discovery — RJMusic`;
document.getElementById('discoveryName').textContent = artistName;
document.getElementById('discoveryMoreTitle').textContent = `More From ${artistName}`;

const profileLink = document.getElementById('discoveryProfileLink');
profileLink.textContent = `View ${artistName}'s full profile →`;
profileLink.href = `artist.html?id=${artistId}&name=${encodeURIComponent(artistName)}`;

const artHead = document.getElementById('discoveryArt');
artHead.append(lazyImage(null, artistName));

boot();

async function boot() {
  const artist = { id: artistId, name: artistName };

  // Search results carry no artwork (iTunes' artist-search endpoint doesn't return any) —
  // backfill it from the artist's own album art, same as every other artist card.
  hydrateArtist(artistName)
    .then((hydrated) => {
      if (!hydrated?.artwork) return;
      const img = lazyImage(hydrated.artwork, artistName);
      img.classList.add('fade-in');
      artHead.replaceChildren(img);
    })
    .catch(() => {});

  const artistsRail = document.getElementById('discoveryArtistsRail');
  const albumsRail = document.getElementById('discoveryAlbumsRail');
  const songsList = document.getElementById('discoverySongsList');
  const moreRail = document.getElementById('discoveryMoreRail');
  const gemsRail = document.getElementById('discoveryGemsRail');
  const journeyGrid = document.getElementById('discoveryJourneyGrid');

  artistsRail.replaceChildren(el('div', { class: 'rail' }, Array.from({ length: 8 }, () => skeletonArtistCard(true))));
  albumsRail.replaceChildren(el('div', { class: 'rail' }, Array.from({ length: 6 }, () => skeletonAlbumCard(true))));
  songsList.replaceChildren(el('p', { class: 'text-faint', style: 'padding:16px' }, 'Finding songs…'));
  moreRail.replaceChildren(el('div', { class: 'rail' }, Array.from({ length: 6 }, () => skeletonAlbumCard(true))));
  gemsRail.replaceChildren(el('div', { class: 'rail' }, Array.from({ length: 6 }, () => skeletonArtistCard(true))));

  const { artistRecs, albumRecs, songRecs, hiddenGems, moreFromArtist, relatedMoods } = await getDiscoveryBundle(artist, 8).catch(
    () => ({ artistRecs: [], albumRecs: [], songRecs: [], hiddenGems: [], moreFromArtist: [], relatedMoods: [] })
  );

  artistsRail.replaceChildren(
    artistRecs.length
      ? el('div', { class: 'rail fade-in' }, artistRecs.map(({ artist: a, reason }) => artistCard(a, { rail: true, reason })))
      : el('p', { class: 'text-faint' }, 'No similar artists found yet.')
  );

  albumsRail.replaceChildren(
    albumRecs.length
      ? el('div', { class: 'rail fade-in' }, albumRecs.map(({ album, reason }) => albumCard(album, { rail: true, reason })))
      : el('p', { class: 'text-faint' }, 'No similar albums found yet.')
  );

  songsList.replaceChildren(
    ...(songRecs.length
      ? songRecs.map(({ track, reason }) =>
          el('div', { class: 'fade-in' }, [trackRow(track, { showArt: true, showAlbum: true }), el('div', { class: 'reason', style: 'padding:0 12px 10px' }, reason)])
        )
      : [el('p', { class: 'text-faint', style: 'padding:16px' }, 'No similar songs found yet.')])
  );

  moreRail.replaceChildren(
    moreFromArtist.length
      ? el('div', { class: 'rail fade-in' }, moreFromArtist.map((album) => albumCard(album, { rail: true })))
      : el('p', { class: 'text-faint' }, `No other releases from ${artistName} found yet.`)
  );

  gemsRail.replaceChildren(
    hiddenGems.length
      ? el('div', { class: 'rail fade-in' }, hiddenGems.map(({ artist: a, reason }) => artistCard(a, { rail: true, reason })))
      : el('p', { class: 'text-faint' }, 'No hidden gems found yet.')
  );

  // "Continue Your Music Journey" always has somewhere to send the user — the moods this
  // artist already fits when RJMusic has that placement, otherwise a sampled set of other
  // moods to explore, so this section is never a dead end just because the specific artist
  // isn't in a curated pool.
  const journeyMoods = relatedMoods.length ? relatedMoods : sample(MOODS, 4);
  journeyGrid.replaceChildren(
    ...journeyMoods.map((mood) =>
      el(
        'a',
        {
          class: 'mood-card fade-in',
          href: `mood.html?mood=${mood.id}`,
          style: `background: linear-gradient(155deg, ${mood.gradient[0]}, ${mood.gradient[1]})`,
        },
        [el('div', { class: 'mood-card__title' }, mood.label), el('div', { class: 'mood-card__desc' }, mood.description)]
      )
    )
  );
}
