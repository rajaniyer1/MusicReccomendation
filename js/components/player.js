import { icon } from './icons.js';
import { el, lazyImage } from '../core/dom.js';

/**
 * Single shared <audio> element for legal 30-second iTunes preview
 * clips. Only one preview plays at a time across the whole app, with
 * a sticky "now playing" bar so the transport stays reachable no
 * matter where the user scrolls to next.
 */

const audio = new Audio();
audio.preload = 'none';

let current = null; // { id, name, artistName, artwork, previewUrl }
const listeners = new Set();

function notify() {
  listeners.forEach((fn) => fn(current, audio));
}

export function onPlayStateChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function playPreview(track) {
  if (!track?.previewUrl) return;

  if (current?.id === track.id) {
    if (audio.paused) audio.play();
    else audio.pause();
    notify();
    return;
  }

  current = track;
  audio.src = track.previewUrl;
  audio.currentTime = 0;
  audio.play().catch(() => {});
  notify();
}

export function stopPreview() {
  audio.pause();
  audio.currentTime = 0;
  current = null;
  notify();
}

audio.addEventListener('play', notify);
audio.addEventListener('pause', notify);
audio.addEventListener('ended', () => {
  current = null;
  notify();
});
audio.addEventListener('timeupdate', () => {
  window.dispatchEvent(
    new CustomEvent('rjmusic:preview-progress', {
      detail: { id: current?.id, progress: audio.duration ? audio.currentTime / audio.duration : 0 },
    })
  );
});

/** Mounts the sticky now-playing bar. Call once per page. */
export function mountNowPlayingBar() {
  let bar = document.getElementById('nowPlayingBar');
  if (!bar) {
    bar = el('div', { class: 'now-playing', id: 'nowPlayingBar' });
    document.body.append(bar);
  }

  function render() {
    if (!current) {
      bar.classList.remove('is-visible');
      return;
    }
    bar.classList.add('is-visible');
    bar.innerHTML = '';
    bar.append(
      el('div', { class: 'now-playing__art' }, [lazyImage(current.artwork, current.name)]),
      el('div', { class: 'now-playing__meta' }, [
        el('strong', {}, current.name),
        el('span', {}, current.artistName || ''),
      ]),
      el('button', {
        class: 'btn--icon',
        'aria-label': audio.paused ? 'Play' : 'Pause',
        onClick: () => playPreview(current),
        html: icon(audio.paused ? 'play' : 'pause', 'icon'),
      }),
      el('button', { class: 'btn--icon', 'aria-label': 'Close', onClick: stopPreview, html: icon('close') }),
      el('div', { class: 'now-playing__progress', id: 'nowPlayingProgress' })
    );
  }

  onPlayStateChange(render);
  render();

  window.addEventListener('rjmusic:preview-progress', (e) => {
    const fill = document.getElementById('nowPlayingProgress');
    if (fill) fill.style.width = `${(e.detail.progress || 0) * 100}%`;
  });
}
