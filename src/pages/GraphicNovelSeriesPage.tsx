import React, { useMemo } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Layers, Pencil } from 'lucide-react';
import { useRedcover } from '../contexts/RedcoverContext';
import { BookCover } from '../components/common/UIPrimitives';
import { getGraphicNovelSeriesKey } from '../utils/graphicNovelSeries';

export const GraphicNovelSeriesPage: React.FC = () => {
  const { bookId = '' } = useParams();
  const { books, booksLoading, currentUser } = useRedcover();
  const book = useMemo(() => books.find((item) => item.id === bookId), [books, bookId]);
  const isOwner = Boolean(book && currentUser?.uid === book.authorId);
  const parts = useMemo(() => {
    if (!book || book.contentType !== 'graphic_novel') return [];
    return books
      .filter(
        (item) =>
          item.contentType === 'graphic_novel' &&
          item.authorId === book.authorId &&
          getGraphicNovelSeriesKey(item) === getGraphicNovelSeriesKey(book) &&
          (item.status === 'published' || (isOwner && item.id === book.id))
      )
      .sort(
        (a, b) =>
          (a.episodeNumber || Number.MAX_SAFE_INTEGER) -
          (b.episodeNumber || Number.MAX_SAFE_INTEGER)
      );
  }, [books, book, isOwner]);

  if (booksLoading && !book) {
    return (
      <div className="grid min-h-[50vh] place-items-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#E43136] border-t-transparent" />
      </div>
    );
  }

  if (!book) return <Navigate to="/explore" replace />;
  if (book.contentType !== 'graphic_novel') {
    return <Navigate to={`/book/${book.id}`} replace />;
  }
  if (book.status !== 'published' && !isOwner) return <Navigate to="/explore" replace />;

  const seriesTitle = book.seriesTitle?.trim() || book.title;
  const poster =
    parts.find((part) => part.seriesCoverURL)?.seriesCoverURL ||
    book.seriesCoverURL ||
    parts.find((part) => part.coverURL)?.coverURL ||
    book.coverURL;
  const posterBook = { ...book, title: seriesTitle, coverURL: poster, seriesCoverURL: poster };
  const firstPart = parts[0] || book;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-3 py-5 sm:px-6 sm:py-8">
      <Link
        to="/explore"
        className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-xs font-semibold text-[#777780] transition-colors hover:bg-black/5 hover:text-[#E43136] dark:hover:bg-white/5"
      >
        <ArrowLeft className="h-4 w-4" />
        Explore Redcover
      </Link>

      <section className="overflow-hidden rounded-3xl border border-[#DDDDE3] bg-white shadow-sm dark:border-[#2C2C35] dark:bg-[#16161A]">
        <div className="grid gap-6 bg-gradient-to-br from-[#FFF3F4] via-white to-[#F7F1F1] p-4 dark:from-[#241417] dark:via-[#16161A] dark:to-[#111116] sm:gap-9 sm:p-8 lg:grid-cols-[minmax(220px,300px)_1fr] lg:items-center lg:p-10">
          <div className="mx-auto w-40 shrink-0 sm:w-56 lg:w-full">
            <BookCover book={posterBook} size="lg" className="w-full shadow-2xl" />
          </div>

          <div className="min-w-0">
            <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-[#E43136]/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[#E43136]">
              <Layers className="h-3.5 w-3.5" />
              Graphic novel series
            </div>
            <h1 className="font-display text-3xl font-bold leading-tight text-[#202020] dark:text-white sm:text-4xl lg:text-5xl">
              {seriesTitle}
            </h1>
            <p className="mt-3 text-xs font-medium text-[#777780] dark:text-[#A4A4AE]">
              {parts.length} {parts.length === 1 ? 'part' : 'parts'} · By{' '}
              <Link
                to={`/profile/${book.authorId}`}
                className="font-semibold text-[#E43136] hover:underline"
              >
                {book.authorName}
              </Link>
            </p>
            {(book.shortDescription || book.description) && (
              <p className="mt-5 max-w-3xl whitespace-pre-line text-sm leading-relaxed text-[#45454E] dark:text-[#D2D2DA] sm:text-base">
                {book.shortDescription || book.description}
              </p>
            )}
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Link
                to={`/graphic-novel/${firstPart.id}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#E43136] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#B9272D]"
              >
                <BookOpen className="h-4 w-4" />
                Start reading
              </Link>
              {isOwner && (
                <Link
                  to={`/create?edit=${encodeURIComponent(book.id)}`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#DDDDE3] px-4 text-xs font-semibold text-[#45454E] transition-colors hover:border-[#E43136] dark:border-[#3A3A45] dark:text-[#E6E6EB]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Manage series poster
                </Link>
              )}
            </div>
          </div>
        </div>

        <div className="border-t border-[#EEEEF2] p-4 dark:border-[#2C2C35] sm:p-7">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#E43136]">
                The collection
              </p>
              <h2 className="mt-1 font-display text-xl font-bold text-[#202020] dark:text-white sm:text-2xl">
                Parts & episodes
              </h2>
            </div>
            <span className="shrink-0 text-[11px] text-[#777780] dark:text-[#A4A4AE]">
              {parts.length} total
            </span>
          </div>

          <ol className="grid gap-3 lg:grid-cols-2">
            {parts.map((part, index) => (
              <li
                key={part.id}
                className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#EEEEF2] bg-[#FAFAFB] p-3 dark:border-[#2C2C35] dark:bg-[#111116] sm:gap-4 sm:p-4"
              >
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#E43136]/10 font-display text-lg font-bold text-[#E43136]">
                  {part.episodeNumber || index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#E43136]">
                    Part {part.episodeNumber || index + 1}
                  </p>
                  <Link
                    to={`/book/${part.id}?part=details`}
                    className="mt-0.5 block truncate text-sm font-semibold text-[#202020] hover:text-[#E43136] dark:text-white"
                  >
                    {part.title}
                  </Link>
                  <p className="mt-1 truncate text-[11px] text-[#777780] dark:text-[#A4A4AE]">
                    {part.ageRating === '18+' ? 'Adults only · 18+' : part.ageRating || 'All ages'}
                  </p>
                </div>
                <Link
                  to={`/graphic-novel/${part.id}`}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#E43136] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#B9272D]"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Read
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
};
