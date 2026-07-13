import { CONFIG } from '../config.js';
import { cached } from './cache.js';
import { throttledFetch } from './throttle.js';

/**
 * Wikipedia/Wikidata enrichment layer — biography prose, career milestones,
 * achievements and (when available) a real artist photo. No key required;
 * both APIs are free, public and CORS-enabled. Used purely as a background
 * enrichment step: everything here is optional and the page already looks
 * complete without it.
 */

async function restGet(title) {
  const url = `${CONFIG.WIKIPEDIA_REST_URL}/page/summary/${encodeURIComponent(title)}`;
  const res = await throttledFetch(url);
  if (!res.ok) return null;
  return res.json();
}

async function actionGet(params) {
  const url = new URL(CONFIG.WIKIPEDIA_BASE_URL);
  url.searchParams.set('format', 'json');
  url.searchParams.set('origin', '*'); // enables anonymous CORS on the MediaWiki API
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await throttledFetch(url.toString());
  if (!res.ok) return null;
  return res.json();
}

/** Finds the most likely Wikipedia page title for an artist via opensearch (which ranks
 *  well-known entities first), skipping disambiguation pages. */
async function resolveTitle(name) {
  const data = await actionGet({ action: 'opensearch', search: name, limit: 4, namespace: 0 }).catch(() => null);
  const titles = data?.[1] || [];
  return titles.length ? titles : [name];
}

function looksLikeMusicPage(summary) {
  if (!summary || summary.type === 'disambiguation') return false;
  const desc = (summary.description || '').toLowerCase();
  const extract = (summary.extract || '').toLowerCase();
  // Guard against opensearch's top hit being an unrelated same-name entry (a place, a
  // film, a different profession entirely) rather than the musician we're looking for.
  if (/\b(singer|rapper|musician|songwriter|band|producer|dj|artist|group)\b/.test(desc)) return true;
  return /\b(album|single|record label|billboard|grammy|rapper|singer|musician|songwriter)\b/.test(extract);
}

/**
 * Resolves an artist's Wikipedia summary — preferring an exact MusicBrainz-sourced
 * title when the caller has one (guaranteed correct), falling back to opensearch with
 * a music-relevance sanity check otherwise.
 */
export async function findArtistSummary(name, { knownTitle = null } = {}) {
  if (!name?.trim()) return null;

  return cached(
    'wiki-summary',
    { name, knownTitle },
    async () => {
      if (knownTitle) {
        const summary = await restGet(knownTitle);
        if (summary && summary.type !== 'disambiguation') return normalizeSummary(summary);
      }

      const candidates = await resolveTitle(name);
      for (const title of candidates.slice(0, 3)) {
        const summary = await restGet(title);
        if (looksLikeMusicPage(summary)) return normalizeSummary(summary);
      }
      return null;
    },
    { longTtl: true }
  );
}

function normalizeSummary(summary) {
  return {
    title: summary.title,
    extract: summary.extract || null,
    description: summary.description || null,
    image: summary.originalimage?.source || summary.thumbnail?.source || null,
    wikidataId: summary.wikibase_item || null,
    url: summary.content_urls?.desktop?.page || null,
  };
}

const YEAR_SENTENCE_PATTERN = /[^.!?]*\b(19[5-9]\d|20[0-4]\d)\b[^.!?]*[.!?]/g;
const ACHIEVEMENT_PATTERN = /\b(grammy|billboard|platinum|gold[- ]certified|number[- ]one|no\.\s?1|award|chart-topping|multi-platinum|diamond certification|hall of fame)\b/i;

/**
 * Fetches the full plain-text article (not just the summary) and mines it for
 * dated sentences (career milestones) and award/chart-mention sentences
 * (achievements) — real text pulled verbatim from the article, never invented.
 */
export async function getArtistMilestones(title) {
  if (!title) return { milestones: [], achievements: [] };

  return cached(
    'wiki-extract',
    { title },
    async () => {
      const data = await actionGet({
        action: 'query',
        prop: 'extracts',
        explaintext: 1,
        exsectionformat: 'plain',
        titles: title,
      }).catch(() => null);

      const pages = data?.query?.pages;
      const text = pages ? Object.values(pages)[0]?.extract : null;
      if (!text) return { milestones: [], achievements: [] };

      const trimmed = text.slice(0, 8000);
      const sentences = [...trimmed.matchAll(YEAR_SENTENCE_PATTERN)].map((m) => ({
        year: m[1],
        text: m[0].trim().replace(/\s+/g, ' '),
      }));

      const seen = new Set();
      const milestones = sentences.filter((s) => {
        const key = s.year + s.text.slice(0, 40);
        if (seen.has(key) || s.text.length < 25 || s.text.length > 280) return false;
        seen.add(key);
        return true;
      });

      const achievements = [...new Set(sentences.filter((s) => ACHIEVEMENT_PATTERN.test(s.text)).map((s) => s.text))];

      return { milestones: milestones.slice(0, 12), achievements: achievements.slice(0, 4) };
    },
    { longTtl: true }
  );
}

/**
 * Real "influenced by" relationships from Wikidata (property P737) — resolved
 * only when we already have a QID (from MusicBrainz's curated Wikidata link or
 * the Wikipedia summary's wikibase_item), so this never depends on a fuzzy
 * name search. Gracefully returns an empty list if the property is absent.
 */
export async function getWikidataInfluences(qid) {
  if (!qid) return [];

  return cached(
    'wikidata-influences',
    { qid },
    async () => {
      const entityUrl = `https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`;
      const res = await throttledFetch(entityUrl).catch(() => null);
      if (!res?.ok) return [];
      const data = await res.json().catch(() => null);
      const claims = data?.entities?.[qid]?.claims?.P737;
      if (!claims?.length) return [];

      const ids = claims.map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean).slice(0, 6);
      if (!ids.length) return [];

      const labelsUrl = new URL(CONFIG.WIKIDATA_BASE_URL);
      labelsUrl.searchParams.set('action', 'wbgetentities');
      labelsUrl.searchParams.set('ids', ids.join('|'));
      labelsUrl.searchParams.set('props', 'labels');
      labelsUrl.searchParams.set('languages', 'en');
      labelsUrl.searchParams.set('format', 'json');
      labelsUrl.searchParams.set('origin', '*');

      const labelsRes = await throttledFetch(labelsUrl.toString()).catch(() => null);
      if (!labelsRes?.ok) return [];
      const labelsData = await labelsRes.json().catch(() => null);
      const entities = labelsData?.entities || {};
      return ids.map((id) => entities[id]?.labels?.en?.value).filter(Boolean);
    },
    { longTtl: true }
  );
}
