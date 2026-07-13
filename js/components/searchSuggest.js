import { searchAll } from '../api/itunes.js';
import { debounce, escapeHtml } from '../core/utils.js';
import { addSearchHistory } from '../core/storage.js';

/**
 * Attaches live typeahead suggestions to a search <input>, rendering
 * grouped artist/album/song results into a dropdown panel. Used by
 * both the homepage hero search and the dedicated search page.
 */
export function attachSearchSuggest({ input, clearBtn, panel, onNavigate }) {
  let activeIndex = -1;
  let items = [];

  function close() {
    panel.classList.remove('is-open');
    panel.innerHTML = '';
    items = [];
    activeIndex = -1;
  }

  function renderGroup(label, list, kind) {
    if (!list.length) return '';
    const rows = list
      .slice(0, 4)
      .map((item) => {
        const isArtist = kind === 'artist';
        const img = isArtist ? '' : item.artwork;
        const initial = escapeHtml((item.name || '?').charAt(0));
        return `
          <div class="search-suggest__item" data-kind="${kind}" data-id="${item.id}" data-name="${escapeHtml(item.name)}">
            <div class="search-suggest__thumb ${isArtist ? 'is-round' : ''}">
              ${img ? `<img src="${img}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover" />` : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:var(--text-faint);font-weight:600">${initial}</div>`}
            </div>
            <div class="search-suggest__meta">
              <strong>${escapeHtml(item.name)}</strong>
              <span>${escapeHtml(kind === 'song' || kind === 'album' ? item.artistName || '' : item.genre || 'Artist')}</span>
            </div>
          </div>`;
      })
      .join('');
    return `<div class="search-suggest__group-label">${label}</div>${rows}`;
  }

  const run = debounce(async (term) => {
    if (!term.trim()) return close();
    let artists = [], albums = [], songs = [];
    try {
      ({ artists, albums, songs } = await searchAll(term, 4));
    } catch {
      // searchAll degrades individual failures to [] internally and shouldn't throw,
      // but a dropdown is low-stakes real estate — on any unexpected error, just
      // close quietly rather than leave a stale or broken-looking panel open.
      return close();
    }
    items = [
      ...artists.map((a) => ({ ...a, kind: 'artist' })),
      ...albums.map((a) => ({ ...a, kind: 'album' })),
      ...songs.map((a) => ({ ...a, kind: 'song' })),
    ];
    if (!items.length) {
      panel.innerHTML = `<div class="search-suggest__item"><div class="search-suggest__meta"><strong>No results</strong><span>Try a different search</span></div></div>`;
      panel.classList.add('is-open');
      return;
    }
    panel.innerHTML =
      renderGroup('Artists', artists, 'artist') + renderGroup('Albums', albums, 'album') + renderGroup('Songs', songs, 'song');
    panel.classList.add('is-open');
    activeIndex = -1;
  }, 260);

  input.addEventListener('input', () => {
    clearBtn?.classList.toggle('is-visible', Boolean(input.value));
    run(input.value);
  });

  input.addEventListener('focus', () => {
    if (input.value.trim()) run(input.value);
  });

  input.addEventListener('keydown', (e) => {
    const rows = [...panel.querySelectorAll('.search-suggest__item[data-id]')];
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeIndex = Math.min(activeIndex + 1, rows.length - 1);
      rows.forEach((r, i) => r.classList.toggle('is-active', i === activeIndex));
      rows[activeIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIndex = Math.max(activeIndex - 1, 0);
      rows.forEach((r, i) => r.classList.toggle('is-active', i === activeIndex));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && rows[activeIndex]) {
        rows[activeIndex].click();
      } else if (input.value.trim()) {
        addSearchHistory(input.value);
        window.location.href = `search.html?q=${encodeURIComponent(input.value.trim())}`;
      }
    } else if (e.key === 'Escape') {
      close();
      input.blur();
    }
  });

  clearBtn?.addEventListener('click', () => {
    input.value = '';
    clearBtn.classList.remove('is-visible');
    close();
    input.focus();
  });

  panel.addEventListener('click', (e) => {
    const row = e.target.closest('.search-suggest__item[data-id]');
    if (!row) return;
    const { kind, id, name } = row.dataset;
    addSearchHistory(input.value || name);
    if (onNavigate) return onNavigate({ kind, id, name });
    if (kind === 'artist') {
      // Picking an artist here is a "search" moment too — lead with the Discovery page's
      // recommendations instead of jumping straight to the profile page.
      window.location.href = `discovery.html?id=${id}&name=${encodeURIComponent(name)}`;
    } else if (kind === 'album') window.location.href = `album.html?id=${id}`;
    else window.location.href = `search.html?q=${encodeURIComponent(name)}`;
  });

  document.addEventListener('click', (e) => {
    if (!panel.contains(e.target) && e.target !== input) close();
  });

  return { close };
}
