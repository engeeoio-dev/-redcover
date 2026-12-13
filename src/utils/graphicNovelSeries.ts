import { Book } from '../models/types';

export function getGraphicNovelSeriesPath(book: Book): string {
  return book.contentType === 'graphic_novel'
    ? `/graphic-novel-series/${book.id}`
    : `/book/${book.id}`;
}

export function getGraphicNovelSeriesKey(book: Book): string {
  if (book.contentType !== 'graphic_novel') return `book:${book.id}`;
  const explicit = book.seriesId?.trim();
  if (explicit) return `series:${book.authorId}:${explicit}`;
  const title = book.seriesTitle?.trim().toLocaleLowerCase();
  return title ? `series:${book.authorId}:${title}` : `book:${book.id}`;
}

/** Returns one representative per novel series, with its shared title and poster. */
export function collapseGraphicNovelSeries(books: Book[]): Book[] {
  const groups = new Map<string, Book[]>();
  for (const book of books) {
    const key = getGraphicNovelSeriesKey(book);
    const group = groups.get(key) || [];
    group.push(book);
    groups.set(key, group);
  }

  return Array.from(groups.values()).map((group) => {
    const sorted = [...group].sort(
      (a, b) => (a.episodeNumber || Number.MAX_SAFE_INTEGER) - (b.episodeNumber || Number.MAX_SAFE_INTEGER)
    );
    const representative = sorted[0];
    if (representative.contentType !== 'graphic_novel') return representative;
    const mainPoster = sorted.find((book) => book.seriesCoverURL)?.seriesCoverURL || representative.seriesCoverURL || representative.coverURL;
    return {
      ...representative,
      title: representative.seriesTitle?.trim() || representative.title,
      coverURL: mainPoster,
      seriesCoverURL: mainPoster,
      seriesPartsCount: group.length,
    };
  });
}
