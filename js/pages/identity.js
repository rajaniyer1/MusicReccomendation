import { renderNavbar } from '../components/navbar.js';
import { renderFooter } from '../components/footer.js';
import { mountNowPlayingBar } from '../components/player.js';
import { attachSearchSuggest } from '../components/searchSuggest.js';
import { artistCard, railSection } from '../components/cards.js';
import { el } from '../core/dom.js';
import { getIdentity, saveIdentity } from '../core/storage.js';
import { getTopTags } from '../api/lastfm.js';
import { hydrateArtist } from '../core/discovery.js';
import { getArtistRecommendations } from '../core/recommend.js';
import { pickArchetype, scoreEnergy } from '../data/archetypes.js';
import { MOODS } from '../data/moods.js';
import { icon } from '../components/icons.js';
import { observeReveals } from '../components/reveal.js';
import { installErrorBoundary } from '../core/errorBoundary.js';

installErrorBoundary();
renderNavbar('identity');
renderFooter();
mountNowPlayingBar();

const selected = new Map();
const searchInput = document.getElementById('identitySearchInput');
const selectedMount = document.getElementById('identitySelected');
const generateBtn = document.getElementById('generateIdentityBtn');
const hint = document.getElementById('identityHint');

attachSearchSuggest({
  input: searchInput,
  panel: document.getElementById('identitySuggest'),
  onNavigate: ({ kind, id, name }) => {
    if (kind !== 'artist') return;
    addArtist({ id, name });
    searchInput.value = '';
    searchInput.dispatchEvent(new Event('input'));
  },
});

function addArtist(artist) {
  if (selected.has(String(artist.id)) || selected.size >= 8) return;
  selected.set(String(artist.id), artist);
  renderSelected();

  // The typeahead only carries id/name (iTunes' artist-search has no artwork field) —
  // backfill a real thumbnail in the background so the selected chip isn't blank.
  if (!artist.artwork) {
    hydrateArtist(artist.name)
      .then((hydrated) => {
        if (hydrated?.artwork && selected.has(String(artist.id))) {
          selected.set(String(artist.id), { ...artist, artwork: hydrated.artwork });
          renderSelected();
        }
      })
      .catch(() => {});
  }
}

function removeArtist(id) {
  selected.delete(id);
  renderSelected();
}

function renderSelected() {
  selectedMount.replaceChildren(
    ...[...selected.values()].map((a) =>
      el('span', { class: 'identity-selected-chip' }, [
        a.artwork ? el('img', { src: a.artwork, alt: '' }) : null,
        a.name,
        el('button', { 'aria-label': `Remove ${a.name}`, onClick: () => removeArtist(String(a.id)), html: icon('close') }),
      ])
    )
  );
  const count = selected.size;
  generateBtn.disabled = count < 3;
  hint.textContent = count < 3 ? `Pick at least ${3 - count} more artist${3 - count === 1 ? '' : 's'}.` : `${count} artists selected — ready when you are.`;
}

generateBtn.addEventListener('click', () => buildIdentity([...selected.values()]));

document.getElementById('identityPicker').addEventListener('submit', (e) => e.preventDefault());

async function buildIdentity(artists) {
  generateBtn.disabled = true;
  generateBtn.textContent = 'Reading your taste…';

  const [tagLists, hydrated] = await Promise.all([
    Promise.all(artists.map((a) => getTopTags(a.name, 6).catch(() => []))),
    Promise.all(artists.map((a) => hydrateArtist(a.name).catch(() => null))),
  ]);
  const allTags = tagLists.flat().filter(Boolean);
  const tagFreq = new Map();
  allTags.forEach((t) => {
    const key = t.toLowerCase();
    tagFreq.set(key, (tagFreq.get(key) || 0) + 1);
  });
  const topGenres = [...tagFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name]) => name);

  // Without a Last.fm key there are no tags — fall back to each artist's iTunes genre instead.
  const genreFallback = hydrated.filter(Boolean).map((a) => a.genre).filter(Boolean);
  const tagPool = topGenres.length ? topGenres : genreFallback;
  const archetype = pickArchetype(tagPool);
  const energy = scoreEnergy(tagPool);

  const matchedMoods = MOODS.filter((m) => tagPool.some((t) => m.tag.toLowerCase() === t || m.label.toLowerCase().includes(t))).slice(0, 4);
  const fallbackMoods = matchedMoods.length ? matchedMoods : MOODS.slice(0, 3);

  const seedArtist = artists[0];
  const recs = await getArtistRecommendations(seedArtist.name, { limit: 6 }).catch(() => []);

  const result = {
    archetype,
    energy,
    genres: tagPool.slice(0, 6),
    moods: fallbackMoods.map((m) => m.id),
    seedArtists: artists.map((a) => a.name),
  };
  saveIdentity(result);
  renderResult(result, recs);

  generateBtn.disabled = false;
  generateBtn.textContent = 'Reveal my Music Identity';
}

function renderResult(result, recs = []) {
  const section = document.getElementById('identityResult');
  section.hidden = false;
  section.replaceChildren();

  const moods = result.moods.map((id) => MOODS.find((m) => m.id === id)).filter(Boolean);
  const gradient = moods[0]?.gradient || ['#5b3df0', '#1d1145'];

  section.append(
    el(
      'div',
      { class: 'identity-card glass', style: `background: linear-gradient(155deg, ${gradient[0]}22, ${gradient[1]}22)` },
      [
        el('p', { class: 'eyebrow' }, 'Your Music Identity'),
        el('h2', { class: 'identity-card__archetype' }, result.archetype.name),
        el('p', { class: 'body-lg identity-card__desc' }, result.archetype.desc),
      ]
    ),
    el('div', { class: 'identity-metrics' }, [
      el('div', { class: 'identity-metric glass' }, [
        el('div', { class: 'identity-metric__label' }, 'Energy level'),
        el('div', { class: 'energy-meter' }, [el('div', { class: 'energy-meter__fill', style: `width:${result.energy}%` })]),
        el('p', { class: 'text-faint', style: 'margin-top:8px;font-size:0.82rem' }, energyLabel(result.energy)),
      ]),
      el('div', { class: 'identity-metric glass' }, [
        el('div', { class: 'identity-metric__label' }, 'Favorite genres'),
        el('div', { class: 'identity-genre-chips' }, result.genres.map((g) => el('span', { class: 'chip' }, g))),
      ]),
      el('div', { class: 'identity-metric glass' }, [
        el('div', { class: 'identity-metric__label' }, 'Mood profile'),
        el(
          'div',
          { class: 'identity-mood-chips' },
          moods.map((m) => el('a', { class: 'chip', href: `mood.html?mood=${m.id}` }, m.label))
        ),
      ]),
    ]),
    el('div', { class: 'identity-actions' }, [
      el('button', { class: 'btn btn--ghost', onClick: retakeQuiz }, 'Retake the quiz'),
      moods[0]
        ? el('a', { class: 'btn btn--primary', href: `mood.html?mood=${moods[0].id}` }, `Explore ${moods[0].label} picks`)
        : el('a', { class: 'btn btn--primary', href: 'mood.html' }, 'Browse moods'),
    ])
  );

  if (recs.length) {
    const recSection = railSection(
      'Since you like your picks…',
      `Based on ${result.seedArtists[0]}`,
      recs.map(({ artist, reason }) => artistCard(artist, { rail: true, reason }))
    );
    section.append(recSection);
    // railSection()'s content only fades in once observeReveals() has scanned it — without
    // this call it stays permanently at opacity 0, present but invisible.
    observeReveals(section);
  }

  section.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function energyLabel(score) {
  if (score >= 70) return 'High-energy — you gravitate toward music built to move.';
  if (score <= 35) return 'Low-key — you gravitate toward music built to sit with.';
  return 'Balanced — your taste shifts with the moment.';
}

function retakeQuiz() {
  selected.clear();
  renderSelected();
  document.getElementById('identityResult').hidden = true;
  document.getElementById('identityPicker').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------------- Restore saved identity ---------------- */

const saved = getIdentity();
if (saved) {
  Promise.all(saved.seedArtists.slice(0, 6).map((name) => hydrateArtist(name).catch(() => null))).then(() => {
    getArtistRecommendations(saved.seedArtists[0], { limit: 6 })
      .catch(() => [])
      .then((recs) => renderResult(saved, recs));
  });
}
