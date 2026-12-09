import { CommunityEvent } from '@/types';

const SPANISH_STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al',
  'en', 'y', 'e', 'o', 'u', 'que', 'por', 'para', 'con', 'sin', 'sobre',
  'tras', 'ante', 'bajo', 'se', 'su', 'sus', 'es', 'son', 'fue', 'ser',
  'ha', 'han', 'hay', 'mas', 'pero', 'como', 'ya', 'le', 'lo', 'les',
  'me', 'te', 'nos', 'esta', 'este', 'esto', 'estos', 'estas', 'ese', 'esa',
  'entre', 'hasta', 'desde', 'hacia', 'donde', 'cuando', 'quien', 'cual',
]);

/**
 * Extracts normalized meaningful keywords from a headline for similarity/dedup checks.
 */
export function extractTitleKeywords(title: string): string[] {
  const normalized = (title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return [];
  return normalized
    .split(' ')
    .filter((w) => w.length >= 3 && !SPANISH_STOPWORDS.has(w));
}

/**
 * Returns true if two news headlines refer to the same story/event.
 */
export function areTitlesSimilar(titleA: string, titleB: string): boolean {
  const normA = (titleA || '').toLowerCase().trim();
  const normB = (titleB || '').toLowerCase().trim();
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const kwA = extractTitleKeywords(normA);
  const kwB = extractTitleKeywords(normB);
  if (kwA.length === 0 || kwB.length === 0) return false;

  const setA = new Set(kwA);
  const setB = new Set(kwB);
  let overlap = 0;
  for (const w of setA) {
    if (setB.has(w)) overlap++;
  }

  const minSize = Math.min(setA.size, setB.size);
  if (minSize <= 2) return overlap === minSize;
  return overlap >= 4 || overlap / minSize >= 0.55;
}

/**
 * Returns true if the article originates from Reuters / ON MÁS Internacional.
 */
export function isReutersArticle(item: CommunityEvent): boolean {
  const loc = (item.cityName || item.location || '').toLowerCase();
  const full = (item.fullStory || '').toLowerCase();
  const author = (item.author?.name || '').toLowerCase();
  return (
    loc.includes('reuters') ||
    full.includes('portal:reuters') ||
    author.includes('internacional')
  );
}

/**
 * Extracts the source portal slug embedded by the news aggregator (e.g. `elonce`, `ellitoral`).
 */
export function extractPortalId(item: CommunityEvent): string | null {
  const match = (item.fullStory || '').match(/<!--\s*portal:([a-z0-9_-]+)/i);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Interleaves regional items and Reuters items evenly:
 * With 8 regional and 2 Reuters -> `[R, R, R, Reu, R, R, R, Reu, R, R]`.
 */
export function interleaveNewsLists<T>(regional: T[], reuters: T[]): T[] {
  if (reuters.length === 0) return [...regional];
  if (regional.length === 0) return [...reuters];

  const mixed: T[] = [];
  const step = Math.max(2, Math.round(regional.length / (reuters.length + 1)));
  let rIdx = 0;
  let reuIdx = 0;

  while (rIdx < regional.length || reuIdx < reuters.length) {
    for (let k = 0; k < step && rIdx < regional.length; k++) {
      mixed.push(regional[rIdx++]);
    }
    if (reuIdx < reuters.length) {
      mixed.push(reuters[reuIdx++]);
    }
    if (rIdx >= regional.length && reuIdx < reuters.length) {
      while (reuIdx < reuters.length) {
        mixed.push(reuters[reuIdx++]);
      }
    }
  }

  return mixed;
}

/**
 * Curates up to `maxTotal` (default 10) non-duplicate stories:
 * - Capping international/Reuters at `maxReuters` (default 2 of 10 -> 8 regional + 2 international)
 * - Prioritizing distinct regional portals and diverse categories so stories aren't all the same type
 * - Interleaving international stories evenly among regional headlines.
 */
export function curateDailyNewsMix(
  articles: CommunityEvent[],
  maxTotal = 10,
  maxReuters = 2
): CommunityEvent[] {
  if (!articles || articles.length === 0) return [];

  const regionalAll: CommunityEvent[] = [];
  const reutersAll: CommunityEvent[] = [];

  for (const article of articles) {
    if (isReutersArticle(article)) {
      reutersAll.push(article);
    } else {
      regionalAll.push(article);
    }
  }

  const usedIds = new Set<string>();
  const selectedTitles: string[] = [];
  const categoryCounts = new Map<string, number>();

  const isDuplicateInMix = (item: CommunityEvent) => {
    if (usedIds.has(item.id)) return true;
    return selectedTitles.some((t) => areTitlesSimilar(t, item.title));
  };

  const getCategoryKey = (item: CommunityEvent) => (item.category || 'Cultura').trim().toLowerCase();

  const recordPick = (item: CommunityEvent) => {
    usedIds.add(item.id);
    selectedTitles.push(item.title);
    const cat = getCategoryKey(item);
    categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
  };

  // Pick up to `maxReuters` unique international stories, preferring distinct categories
  const reutersSelected: CommunityEvent[] = [];
  for (const maxPerCat of [1, 2, Infinity]) {
    for (const item of reutersAll) {
      if (reutersSelected.length >= maxReuters) break;
      if (isDuplicateInMix(item)) continue;
      const cat = getCategoryKey(item);
      if ((categoryCounts.get(cat) || 0) >= maxPerCat) continue;
      reutersSelected.push(item);
      recordPick(item);
    }
    if (reutersSelected.length >= maxReuters) break;
  }

  const regionalTarget = Math.max(0, maxTotal - reutersSelected.length);
  const regionalSelected: CommunityEvent[] = [];
  const seenPortals = new Set<string>();

  // Multi-pass selection for regional stories:
  // 1) Distinct portal + unseen category (max 1 per category)
  // 2) Distinct portal + balanced category (max 2 per category)
  // 3) Distinct portal (any category)
  // 4) Any remaining regional non-duplicate, preferring underrepresented categories
  const regionalPasses: Array<{ requireNewPortal: boolean; maxPerCategory: number }> = [
    { requireNewPortal: true, maxPerCategory: 1 },
    { requireNewPortal: true, maxPerCategory: 2 },
    { requireNewPortal: true, maxPerCategory: Infinity },
    { requireNewPortal: false, maxPerCategory: 2 },
    { requireNewPortal: false, maxPerCategory: Infinity },
  ];

  for (const pass of regionalPasses) {
    if (regionalSelected.length >= regionalTarget) break;
    for (const item of regionalAll) {
      if (regionalSelected.length >= regionalTarget) break;
      if (isDuplicateInMix(item)) continue;

      const portalId = extractPortalId(item);
      if (pass.requireNewPortal && portalId && seenPortals.has(portalId)) continue;

      const cat = getCategoryKey(item);
      if ((categoryCounts.get(cat) || 0) >= pass.maxPerCategory) continue;

      if (portalId) seenPortals.add(portalId);
      regionalSelected.push(item);
      recordPick(item);
    }
  }

  // Fallback: if total is still below maxTotal, top up from remaining unique Reuters stories
  if (regionalSelected.length + reutersSelected.length < maxTotal) {
    for (const item of reutersAll) {
      if (regionalSelected.length + reutersSelected.length >= maxTotal) break;
      if (isDuplicateInMix(item)) continue;
      reutersSelected.push(item);
      recordPick(item);
    }
  }

  return interleaveNewsLists(regionalSelected, reutersSelected);
}
