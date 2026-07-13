import { el, lazyImage } from '../core/dom.js';
import { observeReveals } from './reveal.js';

/**
 * Interactive animated career timeline used on the Artist Story
 * section. Each entry is a real, dated event derived from the
 * artist's actual discography (and bio milestones when Last.fm data
 * is available) — nothing here is invented.
 */
export function renderTimeline(container, entries) {
  if (!entries.length) {
    container.append(el('p', { class: 'text-faint' }, 'Not enough dated history to build a timeline yet.'));
    return;
  }

  const track = el('div', { class: 'timeline' });

  entries.forEach((entry, i) => {
    const item = el('div', { class: `timeline__item reveal ${i % 2 === 0 ? 'is-left' : 'is-right'}` });
    const card = el('div', { class: 'timeline__card glass' }, [
      entry.tag ? el('span', { class: 'badge' }, entry.tag) : null,
      el('div', { class: 'timeline__year' }, entry.year),
      el('h3', { class: 'timeline__title' }, entry.title),
      entry.subtitle ? el('p', { class: 'timeline__subtitle text-faint' }, entry.subtitle) : null,
      entry.description ? el('p', { class: 'timeline__desc text-dim' }, entry.description) : null,
    ]);

    const dot = el('div', { class: 'timeline__dot' });
    const media = entry.image
      ? el('div', { class: 'timeline__media' }, [lazyImage(entry.image, entry.title)])
      : null;

    item.append(media, dot, card);
    track.append(item);
  });

  container.append(track);
  observeReveals(container);
}
