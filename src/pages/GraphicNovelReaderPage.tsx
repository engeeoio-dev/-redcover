import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, MessageCircle, ShieldCheck, X } from 'lucide-react';
import { reauthenticateWithPopup, GoogleAuthProvider } from 'firebase/auth';
import { useRedcover } from '../contexts/RedcoverContext';
import { PdfCanvasReader } from '../components/reader/PdfCanvasReader';
import { ComicPageComments } from '../components/reader/ComicPageComments';
import { googleProvider } from '../services/firebase/firebaseConfig';
import { verifyGoogleAccountAge, VerifiedAgeBand } from '../services/firebase/ageVerificationService';
import { getGraphicNovelSeriesKey } from '../utils/graphicNovelSeries';

const ageRank: Record<VerifiedAgeBand, number> = { under12: 0, '12plus': 12, '16plus': 16, '18plus': 18 };
const ratingRank = { all: 0, '12+': 12, '16+': 16, '18+': 18 } as const;

export const GraphicNovelReaderPage: React.FC = () => {
  const { bookId = '' } = useParams();
  const navigate = useNavigate();
  const { books, booksLoading, currentUser, firebaseUser, theme, addToast, loginWithGoogle, isAdmin } = useRedcover();
  const book = useMemo(() => books.find((item) => item.id === bookId), [books, bookId]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [ageBand, setAgeBand] = useState<VerifiedAgeBand | ''>('');
  const [checkingAge, setCheckingAge] = useState(false);
  const [ageError, setAgeError] = useState('');
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);

  useEffect(() => {
    let active = true;
    if (!firebaseUser) { setAgeBand(''); return; }
    firebaseUser.getIdTokenResult().then(({ claims }) => {
      if (active) setAgeBand(typeof claims.redcoverAgeBand === 'string' ? claims.redcoverAgeBand as VerifiedAgeBand : '');
    }).catch(() => { if (active) setAgeBand(''); });
    return () => { active = false; };
  }, [firebaseUser]);

  useEffect(() => {
    if (!commentsOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCommentsOpen(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleEscape);
    };
  }, [commentsOpen]);

  const verifyAge = async () => {
    if (!firebaseUser) { await loginWithGoogle(); return; }
    setCheckingAge(true); setAgeError('');
    try {
      const credentialResult = await reauthenticateWithPopup(firebaseUser, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(credentialResult);
      const band = await verifyGoogleAccountAge(credential?.accessToken || '');
      await firebaseUser.getIdToken(true);
      setAgeBand(band);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Age verification could not be completed.';
      setAgeError(message);
      addToast('Age verification could not be completed. Check Google birthday permission and try again.', 'error');
    } finally { setCheckingAge(false); }
  };

  if (booksLoading && !book) return <div className="min-h-[50vh] grid place-items-center"><div className="text-center"><div className="mx-auto mb-3 h-8 w-8 rounded-full border-2 border-[#E43136] border-t-transparent animate-spin"/><p className="text-sm text-[#777780]">Loading graphic novel…</p></div></div>;
  if (!book || book.contentType !== 'graphic_novel') return <div className="max-w-lg mx-auto my-16 rounded-2xl border border-[#E8E8EC] dark:border-[#292930] p-8 text-center"><h1 className="font-semibold text-xl">Graphic novel not found</h1><button onClick={() => navigate('/explore')} className="mt-4 text-sm text-[#E43136]">Browse books</button></div>;

  const rating = book.ageRating || 'all';
  const published = book.status === 'published';
  const owner = firebaseUser?.uid === book.authorId;
  const ageAllowed = ratingRank[rating] === 0 || owner || isAdmin || (!!ageBand && ageRank[ageBand] >= ratingRank[rating]);
  const accessDenied = !published && !owner;
  if (accessDenied) return <div className="max-w-lg mx-auto my-16 rounded-2xl border border-[#E8E8EC] dark:border-[#292930] p-8 text-center"><ShieldCheck className="mx-auto text-[#E43136]"/><h1 className="mt-3 font-semibold text-xl">This graphic novel is private</h1><p className="mt-2 text-sm text-[#777780]">Only its author can open an unpublished book.</p><button onClick={() => navigate(-1)} className="mt-4 text-sm text-[#E43136]">Go back</button></div>;

  if (!firebaseUser || !ageAllowed) return <div className="max-w-lg mx-auto my-16 rounded-2xl border border-[#E8E8EC] dark:border-[#292930] p-8 text-center"><ShieldCheck className="mx-auto text-[#E43136]"/><p className="mt-3 text-xs uppercase tracking-wider text-[#E43136]">Age rating · {rating === 'all' ? 'All ages' : rating}</p><h1 className="mt-2 font-semibold text-xl">Verify your age to read</h1><p className="mt-2 text-sm text-[#777780]">Redcover checks your Google account’s birthday. It stores an age band only, not your birth date.</p><button disabled={checkingAge} onClick={() => void verifyAge()} className="mt-5 rounded-xl bg-[#E43136] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{checkingAge ? 'Checking…' : !firebaseUser ? 'Continue with Google' : 'Verify with Google'}</button>{ageError && <p className="mt-3 text-xs text-red-500 break-words">{ageError}</p>}</div>;

  const episodes = books
    .filter((item) =>
      item.status === 'published' &&
      item.contentType === 'graphic_novel' &&
      item.authorId === book.authorId &&
      getGraphicNovelSeriesKey(item) === getGraphicNovelSeriesKey(book)
    )
    .sort((a, b) => (a.episodeNumber || 0) - (b.episodeNumber || 0));

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-[#09090D] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-white">
      {!chromeHidden && (
      <div className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#111116] px-2 py-2 sm:px-4 sm:py-2.5">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button onClick={() => navigate(`/book/${book.id}`, { replace: true })} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/10" aria-label="Back to series details">
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <p className="truncate text-[10px] font-bold uppercase tracking-wider text-[#FF5A60]">{book.seriesTitle || book.title}</p>
            <h1 className="truncate text-sm font-semibold sm:text-base">{book.episodeNumber ? `Part ${book.episodeNumber} · ` : ''}{book.title}</h1>
            <p className="truncate text-[10px] text-white/55 sm:text-xs">
              {book.authorName} · {rating === 'all' ? 'All ages' : rating} · {totalPages || '…'} pages
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {episodes.length > 1 && (
            <label className="flex max-w-[45vw] items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2 text-xs sm:max-w-64 sm:gap-2 sm:px-3">
            <BookOpen size={14} className="shrink-0 text-[#FF5A60]" />
            <select
              value={book.id}
              onChange={(event) => navigate(`/graphic-novel/${event.target.value}`, { replace: true })}
              aria-label="Choose part in this series"
              className="min-h-10 min-w-0 max-w-full bg-transparent py-2 text-[11px] text-white outline-none sm:text-xs [&>option]:text-black"
            >
              {episodes.map((episode) => (
                <option key={episode.id} value={episode.id}>
                  {episode.episodeNumber ? `Episode ${episode.episodeNumber}: ` : ''}{episode.title}
                </option>
              ))}
            </select>
          </label>
          )}
          <button type="button" onClick={() => setCommentsOpen(true)} aria-label="Open page comments" className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 px-2.5 text-xs text-white/75 hover:bg-white/10 sm:px-3">
            <MessageCircle size={15} className="text-[#FF5A60]" /><span className="hidden sm:inline">Page comments</span>
          </button>
        </div>
      </div>
      )}
      <div className="min-h-0 flex-1 overflow-hidden bg-[#09090D]">
        <PdfCanvasReader
          key={book.id}
          bookId={book.id}
          bookTitle={book.title}
          authorName={book.authorName}
          fileURL={book.fileURL}
          chapters={[]}
          initialPage={1}
          readerTheme={theme === 'dark' || theme === 'aurora-dark' || theme === 'aurora' ? 'dark' : 'black'}
          bookmarkedPages={[]}
          onPageChange={(current, total) => { setPage(current); setTotalPages(total); }}
          onTogglePageBookmark={() => {}}
          toolbarHidden={chromeHidden}
          onToolbarHiddenChange={setChromeHidden}
          onRestoreChrome={() => setChromeHidden(false)}
          fullBleed
        />
      </div>
      {commentsOpen && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget) setCommentsOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-label={`Comments for page ${page}`} className="flex h-[min(86dvh,760px)] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#151519] sm:rounded-3xl">
            <header className="flex shrink-0 items-center gap-3 border-b border-white/10 px-4 py-3">
              <div className="min-w-0 flex-1"><h2 className="text-sm font-semibold">Page {page} discussion</h2><p className="text-[11px] text-white/55">Comments stay attached to this page{totalPages ? ` of ${totalPages}` : ''}.</p></div>
              <button type="button" onClick={() => setCommentsOpen(false)} aria-label="Close page comments" className="flex h-10 w-10 items-center justify-center rounded-full text-white/70 hover:bg-white/10"><X size={19}/></button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5"><ComicPageComments bookId={book.id} pageNumber={page} user={currentUser} onAuthRequired={() => void loginWithGoogle()} /></div>
          </section>
        </div>
      )}
    </div>
  );
};
