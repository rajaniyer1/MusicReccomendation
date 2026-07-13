import { el, lazyImage } from '../core/dom.js';
import { icon } from './icons.js';
import { formatDuration } from '../core/utils.js';
import { playPreview, onPlayStateChange } from './player.js';

/**
 * A single track line — used in album tracklists, artist top songs,
 * and song search results. Shows index (or art) by default, reveals
 * a play button on hover/playing when a legal 30s preview exists.
 */
export function trackRow(track, { index = null, showArt = false, showAlbum = false } = {}) {
  const row = el('div', { class: `track-row ${track.previewUrl ? '' : 'is-disabled'}`.trim() });

  const leading = el('div', { class: `track-row__leading ${showArt ? 'has-art' : ''}`.trim() });
  if (showArt) leading.append(lazyImage(track.artwork, track.name));
  else leading.append(el('span', { class: 'track-row__index' }, index !== null ? String(index) : ''));

  const playBtn = el('button', {
    class: 'track-row__play',
    'aria-label': `Play preview of ${track.name}`,
    html: icon('play'),
    onClick: (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (track.previewUrl) playPreview(track);
    },
  });
  leading.append(playBtn);

  const progressFill = el('div', { class: 'track-row__progress-fill' });
  const titleLine = el('div', { class: 'track-row__title-line' }, [
    el('strong', {}, track.name),
    // Explicit is a real, factual attribute of the release — shown whenever iTunes marks
    // the track that way, never hidden or treated as something to prefer away from.
    track.explicit ? el('span', { class: 'track-row__explicit', title: 'Explicit' }, 'E') : null,
  ]);
  const info = el('div', { class: 'track-row__info' }, [
    titleLine,
    el('span', {}, showAlbum ? track.albumName || track.artistName || '' : track.artistName || ''),
    track.previewUrl ? el('div', { class: 'track-row__progress' }, [progressFill]) : null,
  ]);

  row.append(leading, info, el('span', { class: 'track-row__duration' }, formatDuration(track.duration)));

  if (track.previewUrl) {
    row.style.cursor = 'pointer';
    row.addEventListener('click', () => playPreview(track));
  }

  onPlayStateChange((current, audio) => {
    const isPlaying = current?.id === track.id && !audio.paused;
    row.classList.toggle('is-playing', isPlaying);
    playBtn.innerHTML = icon(isPlaying ? 'pause' : 'play');
    if (current?.id !== track.id) progressFill.style.width = '0%';
  });

  window.addEventListener('rjmusic:preview-progress', (e) => {
    if (e.detail.id !== track.id) return;
    progressFill.style.width = `${(e.detail.progress || 0) * 100}%`;
  });

  return row;
}
