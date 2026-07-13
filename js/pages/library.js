import { renderNavbar } from '../components/navbar.js';
import { renderFooter } from '../components/footer.js';
import { mountNowPlayingBar } from '../components/player.js';
import { artistCard, albumCard } from '../components/cards.js';
import { el } from '../core/dom.js';
import {
  getFavoriteArtists,
  getFavoriteAlbums,
  getRecentlyViewed,
  getDiscoveryHistory,
  getSearchHistory,
  clearSearchHistory,
  clearAllLibraryData,
} from '../core/storage.js';
import { installErrorBoundary } from '../core/errorBoundary.js';

installErrorBoundary();
renderNavbar('library');
renderFooter();
mountNowPlayingBar();

function emptyRow(text) {
  return el('p', { class: 'text-faint' }, text);
}

function renderFavoriteArtists() {
  const grid = document.getElementById('favArtistsGrid');
  const favorites = getFavoriteArtists();
  if (!favorites.length) return grid.replaceChildren(emptyRow('Artists you save will show up here.'));
  grid.replaceChildren(...favorites.map((a) => artistCard(a)));
}

function renderFavoriteAlbums() {
  const grid = document.getElementById('favAlbumsGrid');
  const favorites = getFavoriteAlbums();
  if (!favorites.length) return grid.replaceChildren(emptyRow('Albums you save will show up here.'));
  grid.replaceChildren(...favorites.map((a) => albumCard(a)));
}

function renderRecentlyViewed() {
  const grid = document.getElementById('recentGrid');
  const recents = getRecentlyViewed();
  if (!recents.length) return grid.replaceChildren(emptyRow('Artists and albums you open will show up here.'));
  grid.replaceChildren(
    ...recents.map((item) =>
      item.type === 'album'
        ? albumCard({ id: item.id, name: item.name, artwork: item.artwork, artistName: item.subtitle })
        : artistCard({ id: item.id, name: item.name, artwork: item.artwork, genre: item.subtitle })
    )
  );
}

function renderDiscoveryHistory() {
  const grid = document.getElementById('discoveryGrid');
  const items = getDiscoveryHistory();
  if (!items.length) {
    return grid.replaceChildren(emptyRow('Recommendations you follow (similar artists, moods, hidden gems) will show up here.'));
  }
  grid.replaceChildren(
    ...items.map((item) =>
      item.type === 'album'
        ? albumCard({ id: item.id, name: item.name, artwork: item.artwork, artistName: item.subtitle }, { reason: item.reason })
        : artistCard({ id: item.id, name: item.name, artwork: item.artwork, genre: item.subtitle }, { reason: item.reason })
    )
  );
}

function renderSearchHistory() {
  const row = document.getElementById('searchHistoryRow');
  const history = getSearchHistory();
  if (!history.length) return row.replaceChildren(emptyRow('Your recent searches will show up here.'));
  row.replaceChildren(
    ...history.map((h) =>
      el('span', { class: 'chip' }, [
        el('a', { href: `search.html?q=${encodeURIComponent(h.term)}` }, h.term),
      ])
    )
  );
}

document.getElementById('clearSearchHistoryBtn').addEventListener('click', () => {
  clearSearchHistory();
  renderSearchHistory();
});

document.getElementById('clearLibraryBtn').addEventListener('click', () => {
  if (!confirm('Clear all saved favorites, history and your Music Identity from this browser?')) return;
  clearAllLibraryData();
  renderFavoriteArtists();
  renderFavoriteAlbums();
  renderRecentlyViewed();
  renderDiscoveryHistory();
  renderSearchHistory();
});

renderFavoriteArtists();
renderFavoriteAlbums();
renderRecentlyViewed();
renderDiscoveryHistory();
renderSearchHistory();
