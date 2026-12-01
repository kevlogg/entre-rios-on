import { CommunityEvent } from '@/types';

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
 * Interleaves regional items and Reuters items in a balanced 2:1 cadence:
 * `[R, R, Reu, R, R, Reu, R, R, Reu, R]` so international cables never cluster at the top.
 */
export function interleaveNewsLists<T>(regional: T[], reuters: T[]): T[] {
  const mixed: T[] = [];
  let rIdx = 0;
  let reuIdx = 0;

  while (rIdx < regional.length || reuIdx < reuters.length) {
    for (let k = 0; k < 2 && rIdx < regional.length; k++) {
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
 * Curates up to `maxTotal` stories capping Reuters at `maxReuters` (default 3 of 10),
 * prioritizing distinct regional portals without repetition, and returns them interleaved.
 */
export function curateDailyNewsMix(
  articles: CommunityEvent[],
  maxTotal = 10,
  maxReuters = 3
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

  const reutersSelected = reutersAll.slice(0, maxReuters);
  const regionalTarget = Math.max(0, maxTotal - reutersSelected.length);

  // First pass: pick at most 1 latest article per distinct portalId (manual notes without portalId are kept)
  const regionalSelected: CommunityEvent[] = [];
  const usedIds = new Set<string>();
  const seenPortals = new Set<string>();

  for (const item of regionalAll) {
    if (regionalSelected.length >= regionalTarget) break;
    const portalId = extractPortalId(item);
    if (portalId) {
      if (seenPortals.has(portalId)) continue;
      seenPortals.add(portalId);
    }
    regionalSelected.push(item);
    usedIds.add(item.id);
  }

  // Second pass: fill any remaining regional slots with newer regional items if fewer than target portals exist
  for (const item of regionalAll) {
    if (regionalSelected.length >= regionalTarget) break;
    if (usedIds.has(item.id)) continue;
    regionalSelected.push(item);
    usedIds.add(item.id);
  }

  // Fallback: if total is still below maxTotal, top up from remaining Reuters stories
  if (regionalSelected.length + reutersSelected.length < maxTotal) {
    for (const item of reutersAll.slice(reutersSelected.length)) {
      if (regionalSelected.length + reutersSelected.length >= maxTotal) break;
      reutersSelected.push(item);
    }
  }

  return interleaveNewsLists(regionalSelected, reutersSelected);
}
