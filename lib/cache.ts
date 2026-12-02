export interface CachedPage {
  url: string;
  title: string;
  text: string;
  fetchedAt: number;
}

const TTL_MS = 30 * 60 * 1000; // 30 minutes
const pageCache = new Map<string, CachedPage>();

export function getCachedPage(url: string): CachedPage | null {
  const entry = pageCache.get(url);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > TTL_MS) {
    pageCache.delete(url);
    return null;
  }
  return entry;
}

export function setCachedPage(url: string, title: string, text: string): void {
  pageCache.set(url, {
    url,
    title,
    text,
    fetchedAt: Date.now(),
  });
}
